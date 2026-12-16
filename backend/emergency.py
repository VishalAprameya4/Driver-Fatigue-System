"""
emergency.py
------------
Automated Emergency Communication (eCall / SOS) Manager.

Safety & Testing Rules:
- Never fires on a brief blink or transient closure; requires persistent
  unresponsiveness followed by a 10-second abortable voice + buzzer countdown.
- Police / 112 dispatch is ALWAYS simulated in UI/logs during demonstrations.
- Real automated communication targets only a configured test/family contact
  via Telegram Bot API and/or Twilio Voice/SMS API.
"""

from dataclasses import dataclass, asdict, field
from datetime import datetime, timezone
from enum import Enum
import html
import threading
import time
from typing import Optional
import requests


BLOCKED_PUBLIC_EMERGENCY_NUMBERS = {"100", "101", "102", "108", "112", "911", "999", "000"}


class SosState(str, Enum):
    IDLE = "IDLE"
    COUNTDOWN = "COUNTDOWN"
    DISPATCHED = "DISPATCHED"
    ABORTED = "ABORTED"


@dataclass
class EmergencyStatus:
    state: str = SosState.IDLE.value
    countdown_remaining_s: float = 0.0
    countdown_total_s: float = 10.0
    incident_id: Optional[str] = None
    dispatched_at_iso: Optional[str] = None
    simulated_112_status: str = "STANDBY"
    telegram_status: str = "STANDBY"
    twilio_status: str = "STANDBY"
    location_label: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    telegram_configured: bool = False
    twilio_configured: bool = False
    emergency_contact_name: str = ""
    dispatch_log: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


class EmergencyManager:
    def __init__(
        self,
        unresponsive_trigger_s: float = 4.0,
        countdown_s: float = 10.0,
        telegram_bot_token: str = "",
        telegram_chat_id: str = "",
        twilio_account_sid: str = "",
        twilio_auth_token: str = "",
        twilio_from_number: str = "",
        emergency_contact_number: str = "",
        emergency_contact_name: str = "Emergency Contact",
        driver_name: str = "Driver #1",
        vehicle_id: str = "SEE-HIL-01",
        fallback_location_label: str = "NH-48 Highway Corridor (Demo GPS)",
    ):
        self.unresponsive_trigger_s = unresponsive_trigger_s
        self.countdown_s = countdown_s
        self.telegram_bot_token = telegram_bot_token
        self.telegram_chat_id = telegram_chat_id
        self.twilio_account_sid = twilio_account_sid
        self.twilio_auth_token = twilio_auth_token
        self.twilio_from_number = twilio_from_number
        self.emergency_contact_number = emergency_contact_number
        self.emergency_contact_name = emergency_contact_name
        self.driver_name = driver_name
        self.vehicle_id = vehicle_id
        self.location_label = fallback_location_label
        self.latitude: Optional[float] = None
        self.longitude: Optional[float] = None

        self._lock = threading.Lock()
        self.state = SosState.IDLE
        self._countdown_started_at = 0.0
        self._aborted_cooldown_until = 0.0
        self.incident_id: Optional[str] = None
        self.dispatched_at_iso: Optional[str] = None
        self.simulated_112_status = "STANDBY"
        self.telegram_status = "STANDBY"
        self.twilio_status = "STANDBY"
        self.dispatch_log: list[str] = []

    def reset(self) -> None:
        with self._lock:
            self.state = SosState.IDLE
            self._countdown_started_at = 0.0
            self._aborted_cooldown_until = 0.0
            self.incident_id = None
            self.dispatched_at_iso = None
            self.simulated_112_status = "STANDBY"
            self.telegram_status = "STANDBY"
            self.twilio_status = "STANDBY"
            self.dispatch_log.clear()

    def update_location(self, lat: Optional[float], lon: Optional[float], label: Optional[str] = None) -> None:
        with self._lock:
            self.latitude = lat
            self.longitude = lon
            if label:
                self.location_label = label
            elif lat is not None and lon is not None:
                self.location_label = f"{lat:.5f}, {lon:.5f}"

    def update_config(self, cfg: dict) -> None:
        with self._lock:
            for attr in (
                "telegram_bot_token",
                "telegram_chat_id",
                "twilio_account_sid",
                "twilio_auth_token",
                "twilio_from_number",
                "emergency_contact_number",
                "emergency_contact_name",
            ):
                if attr in cfg and cfg[attr] is not None and str(cfg[attr]).strip() != "":
                    setattr(self, attr, str(cfg[attr]).strip())

    def get_config_safe(self) -> dict:
        with self._lock:
            num = self.emergency_contact_number
            masked_num = f"***{num[-4:]}" if len(num) >= 4 else ""
            return {
                "telegram_configured": bool(self.telegram_bot_token and self.telegram_chat_id),
                "telegram_chat_id": self.telegram_chat_id,
                "twilio_configured": bool(
                    self.twilio_account_sid
                    and self.twilio_auth_token
                    and self.twilio_from_number
                    and self.emergency_contact_number
                ),
                "emergency_contact_name": self.emergency_contact_name,
                "emergency_contact_masked": masked_num,
                "twilio_from_number": self.twilio_from_number,
                "location_label": self.location_label,
            }

    def send_test_alert(self) -> dict:
        with self._lock:
            self.incident_id = f"TEST-{datetime.now().strftime('%H%M%S')}"
            self._trigger_dispatch_locked(fatigue_score=85.0, speed_kmh=0.0, parked_safely=True)
            return {
                "ok": True,
                "message": f"Test dispatch triggered ({self.incident_id}): Telegram={self.telegram_status}, Twilio={self.twilio_status}",
            }

    def cancel(self, reason: str = "Driver cancelled / verified response", ts: Optional[float] = None) -> bool:
        now = ts if ts is not None else time.time()
        with self._lock:
            if self.state in (SosState.COUNTDOWN, SosState.DISPATCHED):
                self.state = SosState.ABORTED
                self._aborted_cooldown_until = now + 8.0
                self.dispatch_log.append(f"[{self._utc_hms()}] SOS aborted: {reason}")
                return True
            return False

    def step(
        self,
        persistent_critical_s: float,
        parked_safely: bool,
        driver_responsive: bool,
        fatigue_score: float,
        vehicle_speed_kmh: float,
        ts: Optional[float] = None,
    ) -> EmergencyStatus:
        now = ts if ts is not None else time.time()

        with self._lock:
            # Return ABORTED to IDLE after cooldown
            if self.state == SosState.ABORTED and now >= self._aborted_cooldown_until:
                self.state = SosState.IDLE

            # Trigger countdown only on persistent unresponsiveness (never brief blinks)
            if self.state == SosState.IDLE and not driver_responsive:
                if persistent_critical_s >= self.unresponsive_trigger_s or (parked_safely and persistent_critical_s >= 2.0):
                    self.state = SosState.COUNTDOWN
                    self._countdown_started_at = now
                    self.incident_id = f"SOS-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
                    self.dispatch_log.append(
                        f"[{self._utc_hms()}] Persistent unresponsiveness ({persistent_critical_s:.1f}s) — 10s SOS countdown started"
                    )

            remaining = 0.0
            if self.state == SosState.COUNTDOWN:
                elapsed = now - self._countdown_started_at
                remaining = max(0.0, self.countdown_s - elapsed)
                if remaining <= 0.0:
                    self._trigger_dispatch_locked(fatigue_score, vehicle_speed_kmh, parked_safely)

            return EmergencyStatus(
                state=self.state.value,
                countdown_remaining_s=round(remaining, 1),
                countdown_total_s=self.countdown_s,
                incident_id=self.incident_id,
                dispatched_at_iso=self.dispatched_at_iso,
                simulated_112_status=self.simulated_112_status,
                telegram_status=self.telegram_status,
                twilio_status=self.twilio_status,
                location_label=self.location_label,
                latitude=self.latitude,
                longitude=self.longitude,
                telegram_configured=bool(self.telegram_bot_token and self.telegram_chat_id),
                twilio_configured=bool(
                    self.twilio_account_sid
                    and self.twilio_auth_token
                    and self.twilio_from_number
                    and self.emergency_contact_number
                ),
                emergency_contact_name=self.emergency_contact_name,
                dispatch_log=list(self.dispatch_log[-10:]),
            )

    def _trigger_dispatch_locked(self, fatigue_score: float, speed_kmh: float, parked_safely: bool) -> None:
        self.state = SosState.DISPATCHED
        self.dispatched_at_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.simulated_112_status = "SIMULATED_112_DISPATCHED"

        loc_str = self.location_label
        maps_url = (
            f"https://maps.google.com/?q={self.latitude:.6f},{self.longitude:.6f}"
            if (self.latitude is not None and self.longitude is not None)
            else "GPS unavailable (Demo Mode)"
        )
        park_text = "Parked safely on roadside shoulder (0 km/h)" if parked_safely else f"Autonomous safe-park active ({speed_kmh:.0f} km/h)"

        self.dispatch_log.append(
            f"[{self._utc_hms()}] SIMULATED 112/Highway Patrol Alert logged ({self.incident_id})"
        )

        payload = {
            "incident_id": self.incident_id,
            "timestamp": self.dispatched_at_iso,
            "driver": self.driver_name,
            "vehicle": self.vehicle_id,
            "fatigue_score": round(fatigue_score, 1),
            "park_text": park_text,
            "location": loc_str,
            "maps_url": maps_url,
        }

        if self.telegram_bot_token and self.telegram_chat_id:
            self.telegram_status = "SENDING"
            threading.Thread(target=self._send_telegram, args=(payload,), daemon=True).start()
        else:
            self.telegram_status = "NOT_CONFIGURED (SIMULATED)"
            self.dispatch_log.append(f"[{self._utc_hms()}] Telegram Bot not configured — simulated contact alert")

        if (
            self.twilio_account_sid
            and self.twilio_auth_token
            and self.twilio_from_number
            and self.emergency_contact_number
        ):
            self.twilio_status = "CALLING"
            threading.Thread(target=self._send_twilio, args=(payload,), daemon=True).start()
        else:
            self.twilio_status = "NOT_CONFIGURED (SIMULATED)"
            self.dispatch_log.append(f"[{self._utc_hms()}] Twilio Voice/SMS not configured — simulated contact call")

    def _send_telegram(self, payload: dict) -> None:
        text = (
            f"🚨 *SEE DRIVER EMERGENCY ALERT* ({payload['incident_id']})\n"
            f"• *Driver:* {payload['driver']} ({payload['vehicle']})\n"
            f"• *Status:* Unresponsive / Deep Sleep Detected\n"
            f"• *Fatigue Score:* {payload['fatigue_score']}/100\n"
            f"• *Vehicle:* {payload['park_text']}\n"
            f"• *Location:* {payload['location']}\n"
            f"• *Map:* {payload['maps_url']}\n"
            f"• *Time:* {payload['timestamp']}"
        )
        url = f"https://api.telegram.org/bot{self.telegram_bot_token}/sendMessage"
        try:
            resp = requests.post(
                url,
                json={"chat_id": self.telegram_chat_id, "text": text, "parse_mode": "Markdown"},
                timeout=8.0,
            )
            with self._lock:
                if resp.ok:
                    self.telegram_status = "SENT"
                    self.dispatch_log.append(f"[{self._utc_hms()}] Telegram emergency alert sent to configured chat")
                else:
                    self.telegram_status = f"FAILED ({resp.status_code})"
                    self.dispatch_log.append(f"[{self._utc_hms()}] Telegram dispatch failed: HTTP {resp.status_code}")
        except Exception as exc:
            with self._lock:
                self.telegram_status = "ERROR"
                self.dispatch_log.append(f"[{self._utc_hms()}] Telegram error: {exc}")

    def _send_twilio(self, payload: dict) -> None:
        cleaned = "".join(ch for ch in self.emergency_contact_number if ch.isdigit())
        if cleaned in BLOCKED_PUBLIC_EMERGENCY_NUMBERS or len(cleaned) < 7:
            with self._lock:
                self.twilio_status = "BLOCKED_PUBLIC_NUMBER"
                self.dispatch_log.append(
                    f"[{self._utc_hms()}] Safety block: refused Twilio call to public emergency number"
                )
            return

        spoken = html.escape(
            f"Automated safety alert from S E E Driver System. "
            f"Driver {payload['driver']} in vehicle {payload['vehicle']} is unresponsive. "
            f"The vehicle has initiated autonomous safe parking. Location: {payload['location']}."
        )
        twiml = f"<Response><Say voice='alice'>{spoken}</Say></Response>"
        base = f"https://api.twilio.com/2010-04-01/Accounts/{self.twilio_account_sid}"
        auth = (self.twilio_account_sid, self.twilio_auth_token)

        try:
            call_resp = requests.post(
                f"{base}/Calls.json",
                data={
                    "To": self.emergency_contact_number,
                    "From": self.twilio_from_number,
                    "Twiml": twiml,
                },
                auth=auth,
                timeout=10.0,
            )
            sms_resp = requests.post(
                f"{base}/Messages.json",
                data={
                    "To": self.emergency_contact_number,
                    "From": self.twilio_from_number,
                    "Body": (
                        f"SEE EMERGENCY ({payload['incident_id']}): {payload['driver']} unresponsive. "
                        f"Score {payload['fatigue_score']}/100. {payload['park_text']}. "
                        f"Loc: {payload['location']} {payload['maps_url']}"
                    ),
                },
                auth=auth,
                timeout=10.0,
            )
            with self._lock:
                if call_resp.ok or sms_resp.ok:
                    self.twilio_status = "DISPATCHED"
                    self.dispatch_log.append(
                        f"[{self._utc_hms()}] Twilio Voice/SMS triggered to {self.emergency_contact_name}"
                    )
                else:
                    self.twilio_status = f"FAILED ({call_resp.status_code}/{sms_resp.status_code})"
                    self.dispatch_log.append(
                        f"[{self._utc_hms()}] Twilio dispatch failed: {call_resp.status_code}"
                    )
        except Exception as exc:
            with self._lock:
                self.twilio_status = "ERROR"
                self.dispatch_log.append(f"[{self._utc_hms()}] Twilio error: {exc}")

    @staticmethod
    def _utc_hms() -> str:
        return datetime.now().strftime("%H:%M:%S")
