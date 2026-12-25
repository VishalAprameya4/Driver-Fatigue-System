"""
recovery.py
-----------
Closed-loop driver response verification & intervention recovery state machine.

Key CPS safety guarantee:
Once safety intervention engages (WARNING / CRITICAL / SAFE_PARK), simply opening
eyes for a frame NEVER immediately returns manual control. The driver must
demonstrate sustained alertness (default 4.0 s) AND provide intentional
acknowledgement before control smoothly releases back to MANUAL.
"""

from dataclasses import dataclass, asdict
from enum import Enum
import time
from typing import Optional

from fusion import DriverRiskState


class RecoveryPhase(str, Enum):
    NONE = "NONE"
    INTERVENED = "INTERVENED"
    VERIFYING_ALERTNESS = "VERIFYING_ALERTNESS"
    AWAITING_ACK = "AWAITING_ACK"


@dataclass
class RecoveryStatus:
    intervention_latched: bool = False
    phase: str = RecoveryPhase.NONE.value
    sustained_alert_s: float = 0.0
    required_alert_s: float = 4.0
    progress_pct: float = 0.0
    can_acknowledge: bool = False
    message: str = "Normal manual control"
    manual_release_pulse: bool = False

    def to_dict(self) -> dict:
        return asdict(self)


BLINK_MAX_S = 0.25  # matches the long-blink threshold in temporal.py


class RecoveryManager:
    def __init__(self, required_alert_s: float = 4.0):
        self.required_alert_s = required_alert_s
        self.latched = False
        self.phase = RecoveryPhase.NONE
        self.sustained_alert_s = 0.0
        self._last_ts: Optional[float] = None
        self._release_next = False

    def reset(self) -> None:
        self.latched = False
        self.phase = RecoveryPhase.NONE
        self.sustained_alert_s = 0.0
        self._last_ts = None
        self._release_next = False

    def acknowledge(self) -> tuple[bool, str]:
        if not self.latched:
            return False, "No active intervention to clear"
        if self.phase != RecoveryPhase.AWAITING_ACK:
            return False, f"Alertness not yet verified ({self.sustained_alert_s:.1f}/{self.required_alert_s:.1f}s)"
        self.latched = False
        self.phase = RecoveryPhase.NONE
        self.sustained_alert_s = 0.0
        self._release_next = True
        return True, "Driver response verified — manual control restored"

    def update(
        self,
        risk_state: DriverRiskState,
        face_valid: bool,
        is_eyes_closed: bool,
        is_microsleep: bool,
        is_yawning: bool,
        is_drowsy_head_nod: bool,
        rel_yaw_deg: float,
        parked_safely: bool,
        eye_closed_s: Optional[float] = None,
        ts: Optional[float] = None,
    ) -> RecoveryStatus:
        now = ts if ts is not None else time.time()
        dt = 0.04 if self._last_ts is None else max(0.0, min(0.25, now - self._last_ts))
        self._last_ts = now

        release_pulse = self._release_next
        self._release_next = False

        if risk_state in (DriverRiskState.WARNING, DriverRiskState.CRITICAL) or (parked_safely and not release_pulse):
            self.latched = True

        if not self.latched:
            self.phase = RecoveryPhase.NONE
            self.sustained_alert_s = 0.0
            return RecoveryStatus(
                intervention_latched=False,
                phase=self.phase.value,
                sustained_alert_s=0.0,
                required_alert_s=self.required_alert_s,
                progress_pct=0.0,
                can_acknowledge=False,
                message="Normal manual control",
                manual_release_pulse=release_pulse,
            )

        driver_alert_frame = (
            risk_state not in (DriverRiskState.NO_DRIVER, DriverRiskState.DEGRADED)
            and face_valid
            and not is_eyes_closed
            and not is_microsleep
            and not is_yawning
            and not is_drowsy_head_nod
            and abs(rel_yaw_deg) < 28.0
        )

        # An ordinary blink pauses the check; only a longer closure restarts it.
        blinking = (
            is_eyes_closed and not is_microsleep and self.sustained_alert_s > 0.0
            and eye_closed_s is not None and eye_closed_s < BLINK_MAX_S
        )

        if blinking:
            msg = f"Verifying sustained alertness ({self.sustained_alert_s:.1f}s / {self.required_alert_s:.1f}s)"
        elif is_microsleep or is_eyes_closed:
            self.sustained_alert_s = 0.0
            self.phase = RecoveryPhase.INTERVENED
            msg = "Autonomous safety intervention active — driver unresponsive / eyes closed"
        elif driver_alert_frame:
            self.sustained_alert_s = min(self.required_alert_s, self.sustained_alert_s + dt)
            if self.sustained_alert_s >= self.required_alert_s and risk_state in (
                DriverRiskState.WARNING, DriverRiskState.CRITICAL
            ):
                self.phase = RecoveryPhase.VERIFYING_ALERTNESS
                msg = "Alertness verified. Waiting for the warning to clear"
            elif self.sustained_alert_s >= self.required_alert_s:
                self.phase = RecoveryPhase.AWAITING_ACK
                msg = "Sustained alertness verified — click Resume Manual Control"
            else:
                self.phase = RecoveryPhase.VERIFYING_ALERTNESS
                msg = f"Verifying sustained alertness ({self.sustained_alert_s:.1f}s / {self.required_alert_s:.1f}s)"
        else:
            self.sustained_alert_s = 0.0
            self.phase = RecoveryPhase.INTERVENED
            msg = "Driver fatigued or looking away — manual control locked"

        pct = round((self.sustained_alert_s / self.required_alert_s) * 100.0, 1)
        return RecoveryStatus(
            intervention_latched=True,
            phase=self.phase.value,
            sustained_alert_s=round(self.sustained_alert_s, 2),
            required_alert_s=self.required_alert_s,
            progress_pct=pct,
            can_acknowledge=(self.phase == RecoveryPhase.AWAITING_ACK),
            message=msg,
            manual_release_pulse=release_pulse,
        )
