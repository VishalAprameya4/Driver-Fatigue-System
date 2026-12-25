"""
emergency.py
------------
Automated Emergency Communication (eCall / SOS) Manager.

Safety & Testing Rules:
- Never fires on a brief blink or transient closure; requires persistent
  unresponsiveness followed by a 10-second abortable voice + buzzer countdown.
- Police / 112 dispatch is ALWAYS simulated in UI/logs during demonstrations.
- Real notifications use the selected voice provider and configured Telegram chat.
"""

from dataclasses import dataclass, asdict, field, replace
from datetime import datetime, timezone
from enum import Enum
import html
import re
import threading
import time
from typing import Optional
import requests
from exotel_voice import ExotelVoice, GPS_MAP_URL


BLOCKED_PUBLIC_EMERGENCY_NUMBERS = {"100", "101", "102", "108", "112", "911", "999", "000"}
GPS_MAX_AGE_S = 60
DELIVERY_CHANNELS = {
    "contact_call_status": "Emergency contact call",
    "driver_call_status": "Driver call",
    "contact_sms_status": "Emergency contact SMS",
}


def _recipient(number: str) -> tuple[str, str]:
    normalized = re.sub(r"[\s().-]", "", number)
    if not normalized:
        return normalized, "NOT_CONFIGURED"
    if normalized.lstrip("+") in BLOCKED_PUBLIC_EMERGENCY_NUMBERS:
        return normalized, "BLOCKED_PUBLIC_NUMBER"
    if not re.fullmatch(r"\+[1-9][0-9]{6,14}", normalized):
        return normalized, "INVALID_NUMBER"
    return normalized, "READY"


def _masked_phone(number: str) -> str:
    normalized, status = _recipient(number)
    return f"•••• {normalized[-4:]}" if status == "READY" else ""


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
    contact_call_status: str = "STANDBY"
    driver_call_status: str = "STANDBY"
    contact_sms_status: str = "STANDBY"
    location_label: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    telegram_configured: bool = False
    twilio_configured: bool = False
    voice_provider: str = "twilio"
    emergency_contact_name: str = ""
    driver_name: str = ""
    contact_call_configured: bool = False
    driver_call_configured: bool = False
    contact_sms_configured: bool = False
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
        driver_phone_number: str = "",
        voice_provider: str = "twilio",
        exotel: ExotelVoice = ExotelVoice(),
    ):
        self.unresponsive_trigger_s = unresponsive_trigger_s
        self.countdown_s = countdown_s
        self.telegram_bot_token = telegram_bot_token
        self.telegram_chat_id = telegram_chat_id
        self.twilio_account_sid = twilio_account_sid
        self.twilio_auth_token = twilio_auth_token
        self.twilio_from_number = twilio_from_number
        self.voice_provider = voice_provider.strip().lower()
        if self.voice_provider not in ("twilio", "exotel"):
            raise ValueError("SOS_VOICE_PROVIDER must be either twilio or exotel.")
        self.exotel = exotel
        self.emergency_contact_number = emergency_contact_number
        self.emergency_contact_name = emergency_contact_name
        self.driver_name = driver_name
        self.driver_phone_number = driver_phone_number
        self.vehicle_id = vehicle_id
        self.fallback_location_label = fallback_location_label
        self.location_label = "Location unavailable"
        self.latitude: Optional[float] = None
        self.longitude: Optional[float] = None
        self._location_captured_at = 0.0
        self._dispatched_location: Optional[tuple[str, Optional[float], Optional[float]]] = None

        self._lock = threading.Lock()
        self.state = SosState.IDLE
        self._countdown_started_at = 0.0
        self._countdown_is_demo = False
        self._rearmed = False
        self._manual_test_open = False
        self._aborted_cooldown_until = 0.0
        self.incident_id: Optional[str] = None
        self.dispatched_at_iso: Optional[str] = None
        self.simulated_112_status = "STANDBY"
        self.telegram_status = "STANDBY"
        self._delivery_statuses = dict.fromkeys(DELIVERY_CHANNELS, "STANDBY")
        self._dispatched_voice_provider = None
        self._dispatch_token = None
        self.dispatch_log: list[str] = []

    def reset(self) -> None:
        with self._lock:
            self.state = SosState.IDLE
            self._countdown_started_at = 0.0
            self._countdown_is_demo = False
            self._rearmed = False
            self._manual_test_open = False
            self._aborted_cooldown_until = 0.0
            self.incident_id = None
            self.dispatched_at_iso = None
            self.simulated_112_status = "STANDBY"
            self.telegram_status = "STANDBY"
            self._delivery_statuses = dict.fromkeys(DELIVERY_CHANNELS, "STANDBY")
            self._dispatched_voice_provider = None
            self._dispatched_location = None
            self._dispatch_token = None
            self.dispatch_log.clear()

    def rearm(self) -> None:
        """Let a new episode start its own SOS while the last notice stays visible."""
        with self._lock:
            if self.state == SosState.DISPATCHED:
                self._rearmed = True

    def update_location(
        self, lat: Optional[float], lon: Optional[float], label: Optional[str] = None,
        *, captured_at_ms: Optional[float] = None,
    ) -> None:
        if (
            type(lat) not in (int, float) or not -90 <= lat <= 90
            or type(lon) not in (int, float) or not -180 <= lon <= 180
        ):
            raise ValueError("Enter valid GPS coordinates.")
        received_at = time.time()
        captured_at = received_at
        if captured_at_ms is not None:
            if type(captured_at_ms) not in (int, float) or not 0 < captured_at_ms <= (received_at + 30) * 1000:
                raise ValueError("Enter a valid GPS timestamp.")
            captured_at = min(captured_at_ms / 1000, received_at)
        with self._lock:
            if captured_at < self._location_captured_at:
                return
            self.latitude = lat
            self.longitude = lon
            self.location_label = label if isinstance(label, str) and label else f"{lat:.5f}, {lon:.5f}"
            self._location_captured_at = captured_at

    def _current_location(self) -> tuple[str, Optional[float], Optional[float]]:
        if time.time() - self._location_captured_at <= GPS_MAX_AGE_S:
            return self.location_label, self.latitude, self.longitude
        return "Location unavailable", None, None

    def update_config(self, cfg: dict) -> None:
        if not isinstance(cfg, dict):
            raise ValueError("SOS settings must be provided as an object.")
        changes = {}
        for attr in (
            "telegram_bot_token",
            "telegram_chat_id",
            "twilio_account_sid",
            "twilio_auth_token",
            "twilio_from_number",
            "emergency_contact_name",
        ):
            if cfg.get(attr) is not None and (value := str(cfg[attr]).strip()):
                changes[attr] = value

        for attr, label in (
            ("emergency_contact_number", "Emergency contact"),
            ("driver_phone_number", "Driver phone"),
        ):
            if attr not in cfg:
                continue
            if cfg[attr] is None:
                changes[attr] = ""
            elif str(cfg[attr]).strip():
                number, status = _recipient(str(cfg[attr]))
                if status != "READY":
                    raise ValueError(f"{label} needs a private phone number starting with + and the country code.")
                changes[attr] = number

        if "twilio_from_number" in changes:
            number, status = _recipient(changes["twilio_from_number"])
            if status != "READY":
                raise ValueError("Twilio caller ID needs a phone number starting with + and the country code.")
            changes["twilio_from_number"] = number

        if "voice_provider" in cfg:
            provider = str(cfg["voice_provider"]).strip().lower()
            if provider not in ("twilio", "exotel"):
                raise ValueError("Choose Exotel or Twilio as the SOS call provider.")
            changes["voice_provider"] = provider

        exotel_changes = {
            name: str(cfg[f"exotel_{name}"]).strip()
            for name in ExotelVoice.__dataclass_fields__
            if cfg.get(f"exotel_{name}") is not None and str(cfg[f"exotel_{name}"]).strip()
        }
        with self._lock:
            if exotel_changes:
                exotel = replace(self.exotel, **exotel_changes)
                exotel.validate()
                self.exotel = exotel
            for attr, value in changes.items():
                setattr(self, attr, value)

    def _twilio_ready(self) -> bool:
        return bool(self.twilio_account_sid and self.twilio_auth_token and _recipient(self.twilio_from_number)[1] == "READY")

    def _voice_ready(self, *, is_test: bool = False) -> bool:
        if self.voice_provider == "exotel":
            return self.exotel.ready(is_test=is_test)
        return self._twilio_ready()

    @property
    def twilio_status(self) -> str:
        if self._dispatched_voice_provider != "twilio":
            return "STANDBY"
        statuses = self._delivery_statuses.values()
        if "SENDING" in statuses:
            return "CALLING"
        if "REQUESTED" in statuses:
            return "DISPATCHED"
        if all(status == "STANDBY" for status in statuses):
            return "STANDBY"
        if all(status == "NOT_CONFIGURED" for status in statuses):
            return "NOT_CONFIGURED (SIMULATED)"
        return "FAILED"

    def get_config_safe(self) -> dict:
        with self._lock:
            ready = self._voice_ready()
            contact_masked = _masked_phone(self.emergency_contact_number)
            driver_masked = _masked_phone(self.driver_phone_number)
            return {
                "telegram_configured": bool(self.telegram_bot_token and self.telegram_chat_id),
                "telegram_chat_id": self.telegram_chat_id,
                "twilio_configured": self.voice_provider == "twilio" and ready and bool(contact_masked or driver_masked),
                "twilio_ready": self._twilio_ready(),
                "voice_provider": self.voice_provider,
                "exotel_ready": self.exotel.ready(is_test=False),
                "exotel_test_ready": self.exotel.ready(is_test=True),
                "exotel_region": self.exotel.region,
                "exotel_account_sid": self.exotel.account_sid,
                "exotel_from_number": self.exotel.from_number,
                "exotel_flow_id": self.exotel.flow_id,
                "exotel_test_flow_id": self.exotel.test_flow_id,
                "exotel_sms_trial": self.exotel.sms_trial,
                "exotel_sms_sender": self.exotel.sms_sender,
                "exotel_sms_entity_id": self.exotel.sms_entity_id,
                "exotel_sms_template_id": self.exotel.sms_template_id,
                "exotel_sms_body": self.exotel.sms_body,
                "exotel_sms_ready": self.exotel.sms_ready(is_test=False),
                "exotel_test_sms_ready": self.exotel.sms_ready(is_test=True),
                "contact_call_configured": ready and bool(contact_masked),
                "driver_call_configured": ready and bool(driver_masked),
                "emergency_contact_name": self.emergency_contact_name,
                "emergency_contact_masked": contact_masked,
                "driver_name": self.driver_name,
                "driver_phone_masked": driver_masked,
                "twilio_from_number": self.twilio_from_number,
                "location_label": self._current_location()[0],
            }

    def send_test_alert(self, *, contact_only: bool = False) -> dict:
        with self._lock:
            if self.state in (SosState.COUNTDOWN, SosState.DISPATCHED):
                return {"ok": False, "message": "Close the current SOS before sending a test."}
            if self.voice_provider == "exotel" and not (
                self._voice_ready(is_test=True)
                or (self.exotel.sms_ready(is_test=True) and _recipient(self.emergency_contact_number)[1] == "READY")
            ):
                return {"ok": False, "message": "Configure the Exotel test greeting or enable trial SMS before sending a test."}
            self.incident_id = f"TEST-{datetime.now().strftime('%H%M%S')}"
            if contact_only and _recipient(self.emergency_contact_number)[1] != "READY":
                return {"ok": False, "message": "Add a valid emergency contact before sending a contact-only test."}
            self._trigger_dispatch_locked(
                fatigue_score=85.0, speed_kmh=0.0, parked_safely=True, is_test=True, contact_only=contact_only
            )
            self._manual_test_open = True
            return {
                "ok": True,
                "message": "Test SOS started. See the call status for each recipient.",
            }

    def cancel(self, reason: str = "Driver cancelled / verified response", ts: Optional[float] = None, *, demo_only: bool = False) -> bool:
        now = ts if ts is not None else time.time()
        with self._lock:
            if demo_only and (self.state != SosState.COUNTDOWN or not self._countdown_is_demo):
                return False
            if self.state in (SosState.COUNTDOWN, SosState.DISPATCHED):
                previous_state = self.state
                self.state = SosState.ABORTED
                self._aborted_cooldown_until = now + 8.0
                action = "SOS notice closed" if previous_state == SosState.DISPATCHED else "SOS aborted"
                self.dispatch_log.append(f"[{self._utc_hms()}] {action}: {reason}")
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
        is_demo: bool = False,
    ) -> EmergencyStatus:
        now = ts if ts is not None else time.time()

        with self._lock:
            # Return ABORTED to IDLE after cooldown
            if self.state == SosState.ABORTED and now >= self._aborted_cooldown_until:
                self.state = SosState.IDLE

            # Trigger countdown only on persistent unresponsiveness (never brief blinks)
            # A manual test notice must not block the SOS for a later sleep episode.
            if self._manual_test_open and self.state == SosState.DISPATCHED and persistent_critical_s <= 0.0:
                self._rearmed = True
            can_start = self.state == SosState.IDLE or (
                self.state == SosState.DISPATCHED and self._rearmed and now >= self._aborted_cooldown_until
            )
            if can_start and not driver_responsive:
                if persistent_critical_s >= self.unresponsive_trigger_s or (parked_safely and persistent_critical_s >= 2.0):
                    self.state = SosState.COUNTDOWN
                    self._rearmed = False
                    self._manual_test_open = False
                    self._countdown_started_at = now
                    self._countdown_is_demo = is_demo
                    prefix = "DEMO" if is_demo else "SOS"
                    self.incident_id = f"{prefix}-{datetime.now().strftime('%Y%m%d-%H%M%S')}"
                    self.dispatch_log.append(
                        f"[{self._utc_hms()}] Persistent unresponsiveness "
                        f"({persistent_critical_s:.1f}s). SOS countdown started ({self.countdown_s:g}s)."
                    )

            remaining = 0.0
            if self.state == SosState.COUNTDOWN:
                elapsed = now - self._countdown_started_at
                remaining = max(0.0, self.countdown_s - elapsed)
                if remaining <= 0.0 and parked_safely:
                    self._trigger_dispatch_locked(
                        fatigue_score, vehicle_speed_kmh, parked_safely, is_test=self._countdown_is_demo
                    )

            voice_ready = self._voice_ready(is_test=self._countdown_is_demo)
            contact_configured = _recipient(self.emergency_contact_number)[1] == "READY"
            driver_configured = _recipient(self.driver_phone_number)[1] == "READY"
            provider = self._dispatched_voice_provider if self.state == SosState.DISPATCHED else self.voice_provider
            if self.state == SosState.DISPATCHED and self._dispatched_location is not None:
                location_label, latitude, longitude = self._dispatched_location
            elif self._countdown_is_demo:
                location_label, latitude, longitude = self.fallback_location_label, None, None
            else:
                location_label, latitude, longitude = self._current_location()
            return EmergencyStatus(
                state=self.state.value,
                countdown_remaining_s=round(remaining, 1),
                countdown_total_s=self.countdown_s,
                incident_id=self.incident_id,
                dispatched_at_iso=self.dispatched_at_iso,
                simulated_112_status=self.simulated_112_status,
                telegram_status=self.telegram_status,
                twilio_status=self.twilio_status,
                location_label=location_label,
                latitude=latitude,
                longitude=longitude,
                telegram_configured=bool(self.telegram_bot_token and self.telegram_chat_id),
                twilio_configured=provider == "twilio" and self._twilio_ready() and (contact_configured or driver_configured),
                voice_provider=provider,
                contact_call_configured=voice_ready and contact_configured,
                driver_call_configured=voice_ready and driver_configured,
                contact_sms_configured=contact_configured and (
                    self.exotel.sms_ready(is_test=self._countdown_is_demo) if provider == "exotel" else self._twilio_ready()
                ),
                emergency_contact_name=self.emergency_contact_name,
                driver_name=self.driver_name,
                dispatch_log=list(self.dispatch_log[-10:]),
                **self._delivery_statuses,
            )

    def _trigger_dispatch_locked(
        self, fatigue_score: float, speed_kmh: float, parked_safely: bool, is_test: bool = False, contact_only: bool = False
    ) -> None:
        self._dispatch_token = token = object()
        self._dispatched_voice_provider = self.voice_provider
        self.state = SosState.DISPATCHED
        self.dispatched_at_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.simulated_112_status = "SIMULATED_112_DISPATCHED"

        self._dispatched_location = (
            (self.fallback_location_label, None, None) if is_test else self._current_location()
        )
        loc_str, latitude, longitude = self._dispatched_location
        gps_query = f"{latitude:.6f},{longitude:.6f}" if latitude is not None and longitude is not None else ""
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
            "maps_url": GPS_MAP_URL + gps_query if gps_query else "",
            "is_test": is_test,
        }

        if contact_only:
            self.telegram_status = "SKIPPED"
        elif self.telegram_bot_token and self.telegram_chat_id:
            self.telegram_status = "SENDING"
            threading.Thread(
                target=self._send_telegram,
                args=(payload, self.telegram_bot_token, self.telegram_chat_id, token),
                daemon=True,
            ).start()
        else:
            self.telegram_status = "NOT_CONFIGURED (SIMULATED)"
            self.dispatch_log.append(f"[{self._utc_hms()}] Telegram Bot not configured — simulated contact alert")

        if self.voice_provider == "exotel":
            self._dispatch_exotel_locked(is_test=is_test, gps_query=gps_query, token=token, contact_only=contact_only)
        else:
            self._dispatch_twilio_locked(payload, token, contact_only=contact_only)

    def _send_telegram(self, payload: dict, bot_token: str, chat_id: str, token: object) -> None:
        location_text = "\n".join(filter(None, (payload["location"], payload["maps_url"])))
        text = (
            f"🚨 *SEE DRIVER EMERGENCY ALERT* ({payload['incident_id']})\n"
            f"• *Driver:* {payload['driver']} ({payload['vehicle']})\n"
            "• *Status:* Possible sleep detected. Driver did not respond to the alert.\n"
            f"• *Fatigue Score:* {payload['fatigue_score']}/100\n"
            f"• *Vehicle:* {payload['park_text']}\n"
            f"• *Location:* {location_text}\n"
            f"• *Time:* {payload['timestamp']}"
        )
        if payload["is_test"]:
            text = f"SEE test alert ({payload['incident_id']}). No action is needed."
        url = f"https://api.telegram.org/bot{bot_token}/sendMessage"
        try:
            resp = requests.post(
                url,
                json={"chat_id": chat_id, "text": text, "parse_mode": "Markdown"},
                timeout=8.0,
            )
            with self._lock:
                if self._dispatch_token is not token:
                    return
                if resp.ok:
                    self.telegram_status = "SENT"
                    self.dispatch_log.append(f"[{self._utc_hms()}] Telegram emergency alert sent to configured chat")
                else:
                    self.telegram_status = f"FAILED ({resp.status_code})"
                    self.dispatch_log.append(f"[{self._utc_hms()}] Telegram dispatch failed: HTTP {resp.status_code}")
        except requests.RequestException:
            with self._lock:
                if self._dispatch_token is not token:
                    return
                self.telegram_status = "ERROR"
                self.dispatch_log.append(f"[{self._utc_hms()}] Telegram request failed")

    def _dispatch_twilio_locked(self, payload: dict, token: object, *, contact_only: bool = False) -> None:
        contact, contact_status = _recipient(self.emergency_contact_number)
        driver, driver_status = _recipient(self.driver_phone_number)
        caller, _ = _recipient(self.twilio_from_number)
        if payload["is_test"]:
            contact_message = driver_message = "This is a test call from S E E. No action is needed."
            sms = f"SEE test alert ({payload['incident_id']}). No action is needed."
        else:
            location = (
                f"Last reported GPS: {payload['location']}" if payload["maps_url"] else payload["location"]
            )
            contact_message = (
                "This is an urgent alert from S E E Driver Safety. "
                f"The system detected signs that {payload['driver']} may have fallen asleep at the wheel "
                "and did not respond to the alert. If it is safe to do so, please check on the driver right away. "
                f"Vehicle {payload['vehicle']}. {payload['park_text']}. {location}."
            )
            driver_message = (
                "This is S E E, your driver safety system. We detected signs you may have fallen asleep at the wheel. "
                "If you are able to respond safely, check the dashboard."
            )
            sms = (
                f"SEE emergency alert ({payload['incident_id']}): {payload['driver']} may have fallen asleep "
                f"and did not respond. Score {payload['fatigue_score']}/100. {payload['park_text']}. "
                f"{location} {payload['maps_url']}"
            ).rstrip()

        base = f"https://api.twilio.com/2010-04-01/Accounts/{self.twilio_account_sid}"
        auth = (self.twilio_account_sid, self.twilio_auth_token)
        ready = self._twilio_ready()
        channels = (
            ("contact_call_status", contact, contact_status, "Calls", {"Twiml": self._voice_message(contact_message)}),
            ("driver_call_status", driver, driver_status, "Calls", {"Twiml": self._voice_message(driver_message)}),
            ("contact_sms_status", contact, contact_status, "Messages", {"Body": sms}),
        )
        for channel, recipient, status, resource, message in channels:
            if contact_only and channel == "driver_call_status":
                status = "SKIPPED"
            elif status == "READY":
                if not ready:
                    status = "NOT_CONFIGURED"
                elif channel == "driver_call_status" and driver == contact:
                    status = "SHARED_NUMBER"
                else:
                    status = "SENDING"
            self._delivery_statuses[channel] = status
            if status == "SENDING":
                self._queue_delivery(
                    channel, f"{base}/{resource}.json", {"To": recipient, "From": caller, **message}, auth, token
                )
            elif status in {"BLOCKED_PUBLIC_NUMBER", "INVALID_NUMBER"}:
                self.dispatch_log.append(f"[{self._utc_hms()}] {DELIVERY_CHANNELS[channel]} skipped: {status}")

    def _dispatch_exotel_locked(
        self, *, is_test: bool, gps_query: str, token: object, contact_only: bool = False,
    ) -> None:
        ready = self.exotel.ready(is_test=is_test)
        contact, contact_status = _recipient(self.emergency_contact_number)
        driver, driver_status = _recipient(self.driver_phone_number)
        for channel, recipient, status in (
            ("contact_call_status", contact, contact_status),
            ("driver_call_status", driver, driver_status),
        ):
            if contact_only and channel == "driver_call_status":
                status = "SKIPPED"
            elif status == "READY":
                if not ready:
                    status = "NOT_CONFIGURED"
                elif channel == "driver_call_status" and driver == contact:
                    status = "SHARED_NUMBER"
                else:
                    status = "SENDING"
            self._delivery_statuses[channel] = status
            if status == "SENDING":
                url, data, auth = self.exotel.request(recipient, is_test=is_test)
                self._queue_delivery(channel, url, data, auth, token, exotel=True)
            elif status in {"BLOCKED_PUBLIC_NUMBER", "INVALID_NUMBER"}:
                self.dispatch_log.append(f"[{self._utc_hms()}] {DELIVERY_CHANNELS[channel]} skipped: {status}")

        sms_status = contact_status
        if sms_status == "READY":
            if not self.exotel.sms_ready(is_test=is_test):
                sms_status = "NOT_CONFIGURED"
            elif not is_test and self.exotel.sms_uses_gps and not gps_query:
                sms_status = "LOCATION_UNAVAILABLE"
            else:
                sms_status = "SENDING"
        self._delivery_statuses["contact_sms_status"] = sms_status
        if sms_status == "SENDING":
            url, data, auth = self.exotel.sms_request(contact, is_test=is_test, gps_query=gps_query)
            self._queue_delivery("contact_sms_status", url, data, auth, token, exotel=True)

    def _queue_delivery(self, channel, url, data, auth, token, *, exotel=False) -> None:
        threading.Thread(
            target=self._send_delivery,
            args=(channel, url, data, auth, token),
            kwargs={"exotel": exotel},
            daemon=True,
        ).start()

    @staticmethod
    def _voice_message(message: str) -> str:
        return f"<Response><Say>{html.escape(message)}</Say></Response>"

    def _send_delivery(
        self, channel: str, url: str, data: dict, auth: tuple[str, str], token: object, *, exotel: bool = False
    ) -> None:
        with self._lock:
            if self._dispatch_token is not token:
                return
        try:
            response = requests.post(url, data=data, auth=auth, timeout=10.0, allow_redirects=False)
            status = f"FAILED ({response.status_code})"
            if 200 <= response.status_code < 300:
                status = "REQUESTED"
                if exotel:
                    body = response.json()
                    key = "SMSMessage" if channel == "contact_sms_status" else "Call"
                    receipt = body.get(key) if isinstance(body, dict) else None
                    if not isinstance(receipt, dict) or not receipt.get("Sid"):
                        status = "UNCONFIRMED"
                    elif receipt.get("Status") in ("failed", "failed-dnd", "canceled", "cancelled"):
                        status = "FAILED"
        except (requests.RequestException, ValueError):
            status = "ERROR"
        with self._lock:
            if self._dispatch_token is token:
                self._delivery_statuses[channel] = status
                self.dispatch_log.append(f"[{self._utc_hms()}] {DELIVERY_CHANNELS[channel]}: {status}")

    @staticmethod
    def _utc_hms() -> str:
        return datetime.now().strftime("%H:%M:%S")
