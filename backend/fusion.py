"""
fusion.py
---------
Multi-sensor fusion and fault-tolerant 5-state + DEGRADED risk classifier:
  NO_DRIVER, SAFE, CAUTION, WARNING, CRITICAL, DEGRADED
"""

from dataclasses import dataclass, field
from enum import Enum
import time
from typing import Optional


class DriverRiskState(str, Enum):
    NO_DRIVER = "NO_DRIVER"
    SAFE = "SAFE"
    CAUTION = "CAUTION"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"
    DEGRADED = "DEGRADED"


@dataclass
class FusionInputs:
    perclos: float                  # 0-100 (%)
    avg_blink_duration_ms: float    # ms
    is_eyes_closed: bool
    eye_closed_duration_s: float
    is_microsleep: bool
    is_yawning: bool
    yawn_count_window: int
    is_eye_rubbing: bool
    eye_rub_count_window: int
    is_looking_away: bool
    is_drowsy_head_nod: bool
    is_side_head_tilt: bool
    face_valid: bool
    face_lost_duration_s: float
    camera_open: bool
    camera_usable: bool
    camera_fault_reason: str
    ir_present: bool | None
    uno_connected: bool
    uno_ever_connected: bool
    mpu_healthy: bool
    mpu_wobble_score: float         # 0-100 physical agitation
    questionnaire_risk: float       # 0-100 from pre-drive KSS


@dataclass
class FactorContribution:
    factor: str
    value: float
    weight: float
    contribution: float
    detail: str


@dataclass
class FusionResult:
    score: float
    state: DriverRiskState
    driver_present: bool
    ir_fault: bool
    camera_fault: bool
    serial_fault: bool
    mpu_fault: bool
    persistent_critical_s: float
    contributing_factors: list[dict] = field(default_factory=list)
    alert_messages: list[str] = field(default_factory=list)
    sleep_assist: bool = False


WEIGHTS = {
    "perclos": 0.35,
    "blink_duration": 0.10,
    "yawn": 0.15,
    "eye_rub": 0.10,
    "head_pose": 0.15,
    "mpu_wobble": 0.05,
    "questionnaire": 0.10,
}

BLINK_MAX_S = 0.25  # shorter closures are ordinary blinks, not caution
CAUTION_THRESHOLD = 25.0
WARNING_THRESHOLD = 50.0
CRITICAL_THRESHOLD = 75.0
ESCALATE_DWELL_S = 2.5
DEESCALATE_DWELL_S = 6.0
SLEEP_ASSIST_S = 2.0
SLEEP_EMERGENCY_S = 5.0
SLEEP_FACE_LOST_S = 5.0


class FusionEngine:
    def __init__(self, camera_fault_timeout_s: float = 2.0):
        self.camera_fault_timeout_s = camera_fault_timeout_s
        self.current_state = DriverRiskState.NO_DRIVER
        self._pending_state: Optional[DriverRiskState] = None
        self._pending_since: Optional[float] = None
        self._sleep_assist = False
        self._last_closure_s = 0.0
        self._camera_bad_since: Optional[float] = None
        self._ir_disagree_since: Optional[float] = None
        self._no_driver_since: Optional[float] = None

    def reset_sleep_assist(self) -> None:
        self._sleep_assist = False
        self._last_closure_s = 0.0

    def _compute_subscores(self, inp: FusionInputs) -> tuple[dict[str, float], dict[str, tuple[float, str]]]:
        perclos_score = min(100.0, inp.perclos * 2.2)
        blink_dur_score = min(100.0, max(0.0, (inp.avg_blink_duration_ms - 180.0) * 0.45))
        yawn_score = min(100.0, inp.yawn_count_window * 18.0 + (35.0 if inp.is_yawning else 0.0))
        eye_rub_score = min(100.0, inp.eye_rub_count_window * 25.0 + (45.0 if inp.is_eye_rubbing else 0.0))
        head_pose_score = 100.0 if inp.is_drowsy_head_nod else (65.0 if inp.is_side_head_tilt else 0.0)
        mpu_score = min(100.0, max(0.0, inp.mpu_wobble_score))
        kss_score = min(100.0, max(0.0, inp.questionnaire_risk))

        sub = {
            "perclos": perclos_score,
            "blink_duration": blink_dur_score,
            "yawn": yawn_score,
            "eye_rub": eye_rub_score,
            "head_pose": head_pose_score,
            "mpu_wobble": mpu_score,
            "questionnaire": kss_score,
        }
        meta = {
            "perclos": (round(inp.perclos, 1), f"PERCLOS {inp.perclos:.1f}%"),
            "blink_duration": (round(inp.avg_blink_duration_ms, 0), f"Avg blink {inp.avg_blink_duration_ms:.0f} ms"),
            "yawn": (float(inp.yawn_count_window), f"{inp.yawn_count_window} yawns (10m)"),
            "eye_rub": (float(inp.eye_rub_count_window), f"{inp.eye_rub_count_window} eye-rubs (10m)"),
            "head_pose": (head_pose_score, "Drowsy head nod" if inp.is_drowsy_head_nod else ("Side head tilt" if inp.is_side_head_tilt else "Normal pose")),
            "mpu_wobble": (round(inp.mpu_wobble_score, 1), f"MPU agitation {inp.mpu_wobble_score:.0f}/100"),
            "questionnaire": (round(inp.questionnaire_risk, 0), f"Pre-drive KSS risk {inp.questionnaire_risk:.0f}%"),
        }
        return sub, meta

    def evaluate(self, inp: FusionInputs, ts: Optional[float] = None) -> FusionResult:
        now = ts if ts is not None else time.time()

        # ── 1. Fault Tolerance & Presence Consensus ──
        camera_bad = (not inp.camera_open) or (not inp.camera_usable)
        if camera_bad:
            self._camera_bad_since = self._camera_bad_since or now
        else:
            self._camera_bad_since = None
        camera_fault = (
            self._camera_bad_since is not None
            and (now - self._camera_bad_since) >= self.camera_fault_timeout_s
        )

        serial_fault = inp.uno_ever_connected and (not inp.uno_connected)
        mpu_fault = inp.uno_connected and (not inp.mpu_healthy)

        # IR sensor vs Camera FaceMesh consensus
        if inp.face_valid and inp.ir_present is False:
            self._ir_disagree_since = self._ir_disagree_since or now
        else:
            self._ir_disagree_since = None
        ir_fault = (
            self._ir_disagree_since is not None
            and (now - self._ir_disagree_since) >= 2.0
        )

        vision_present = inp.face_valid or (inp.face_lost_duration_s < 2.5 and inp.camera_open)
        driver_present = bool(inp.ir_present) or vision_present

        # Camera fault forces DEGRADED (never falsely report SAFE when blind)
        if camera_fault:
            self.current_state = DriverRiskState.DEGRADED
            self._pending_state = None
            return FusionResult(
                score=0.0,
                state=DriverRiskState.DEGRADED,
                driver_present=driver_present,
                ir_fault=ir_fault,
                camera_fault=True,
                serial_fault=serial_fault,
                mpu_fault=mpu_fault,
                persistent_critical_s=0.0,
                sleep_assist=self._sleep_assist,
                contributing_factors=[{
                    "factor": "Camera Fault",
                    "value": 0.0,
                    "weight": 1.0,
                    "contribution": 0.0,
                    "detail": inp.camera_fault_reason or "Camera unavailable",
                }],
                alert_messages=[f"DEGRADED MODE: {inp.camera_fault_reason or 'Camera signal lost'}"],
            )

        # A driver who slumps out of view after confirmed eye closure is still
        # asleep, not absent. Only a tracked face with open eyes clears this.
        sleep_face_lost = (
            self._sleep_assist
            and not inp.face_valid
            and inp.face_lost_duration_s >= SLEEP_FACE_LOST_S
        )

        if not driver_present and not sleep_face_lost:
            self._no_driver_since = self._no_driver_since or now
            if (now - self._no_driver_since) >= 2.5 or self.current_state == DriverRiskState.NO_DRIVER:
                self.current_state = DriverRiskState.NO_DRIVER
                self._pending_state = None
                self._sleep_assist = False
                return FusionResult(
                    score=0.0,
                    state=DriverRiskState.NO_DRIVER,
                    driver_present=False,
                    ir_fault=False,
                    camera_fault=False,
                    serial_fault=serial_fault,
                    mpu_fault=mpu_fault,
                    persistent_critical_s=0.0,
                    alert_messages=["No driver detected — monitoring standby"],
                )
        else:
            self._no_driver_since = None
            if self.current_state == DriverRiskState.NO_DRIVER:
                self.current_state = DriverRiskState.SAFE

        # If serial dropped mid-trip, keep evaluating CV fatigue if worse, else DEGRADED
        sub_scores, meta = self._compute_subscores(inp)
        composite = sum(sub_scores[k] * WEIGHTS[k] for k in WEIGHTS)

        factors = []
        for k in WEIGHTS:
            contrib = sub_scores[k] * WEIGHTS[k]
            raw_val, detail = meta[k]
            factors.append({
                "factor": k.replace("_", " ").title(),
                "value": raw_val,
                "weight": WEIGHTS[k],
                "contribution": round(contrib, 1),
                "detail": detail,
            })
        factors.sort(key=lambda f: f["contribution"], reverse=True)

        alerts: list[str] = []
        if ir_fault:
            alerts.append("IR proximity sensor fault (overridden by vision consensus)")
        if serial_fault:
            alerts.append("Arduino Uno heartbeat lost — running degraded mode")
        elif mpu_fault:
            alerts.append("MPU6050 I2C fault on Arduino Uno")
        if inp.is_looking_away:
            alerts.append("Sustained look-away distraction detected")
        if inp.is_yawning:
            alerts.append("Active yawning detected")
        if inp.is_eye_rubbing:
            alerts.append("Eye-rubbing fatigue gesture detected")
        if inp.is_drowsy_head_nod:
            alerts.append("Drowsy head-nod / slump detected")

        # Separate temporary steering takeover from confirmed sustained sleep.
        closure_s = inp.eye_closed_duration_s if inp.face_valid and inp.is_eyes_closed else 0.0
        if inp.face_valid:
            self._sleep_assist = inp.is_eyes_closed and (self._sleep_assist or closure_s >= SLEEP_ASSIST_S)
            self._last_closure_s = closure_s
        elif sleep_face_lost:
            closure_s = self._last_closure_s + inp.face_lost_duration_s
        sustained_sleep = closure_s >= SLEEP_EMERGENCY_S
        head_nod_critical = inp.face_valid and not inp.is_eyes_closed and inp.is_drowsy_head_nod and composite >= 35.0

        if sustained_sleep or head_nod_critical:
            self.current_state = DriverRiskState.CRITICAL
            self._pending_state = None
            composite = max(composite, CRITICAL_THRESHOLD)
            if sustained_sleep:
                alerts.insert(0, "Sustained sleep · pulling over")
        elif closure_s >= BLINK_MAX_S or self._sleep_assist:
            self.current_state = DriverRiskState.DEGRADED if serial_fault or mpu_fault else DriverRiskState.CAUTION
            self._pending_state = None
            if self._sleep_assist:
                alerts.insert(0, "Autopilot · centering in a safe lane")
        else:
            target = self._score_to_state(composite)
            if (serial_fault or mpu_fault) and target in (DriverRiskState.SAFE, DriverRiskState.CAUTION):
                self.current_state = DriverRiskState.DEGRADED
                self._pending_state = None
            else:
                self._apply_hysteresis(target, now)

        return FusionResult(
            score=round(min(100.0, composite), 1),
            state=self.current_state,
            driver_present=driver_present,
            ir_fault=ir_fault,
            camera_fault=camera_fault,
            serial_fault=serial_fault,
            mpu_fault=mpu_fault,
            persistent_critical_s=closure_s if sustained_sleep else 0.0,
            sleep_assist=self._sleep_assist,
            contributing_factors=factors,
            alert_messages=alerts,
        )

    @staticmethod
    def _score_to_state(score: float) -> DriverRiskState:
        if score >= CRITICAL_THRESHOLD:
            return DriverRiskState.CRITICAL
        if score >= WARNING_THRESHOLD:
            return DriverRiskState.WARNING
        if score >= CAUTION_THRESHOLD:
            return DriverRiskState.CAUTION
        return DriverRiskState.SAFE

    def _apply_hysteresis(self, target: DriverRiskState, now: float) -> None:
        order = {
            DriverRiskState.NO_DRIVER: 0,
            DriverRiskState.SAFE: 1,
            DriverRiskState.DEGRADED: 2,
            DriverRiskState.CAUTION: 2,
            DriverRiskState.WARNING: 3,
            DriverRiskState.CRITICAL: 4,
        }
        if self.current_state == DriverRiskState.DEGRADED and target != DriverRiskState.CRITICAL:
            self.current_state = target
            self._pending_state = None
            self._pending_since = None
            return

        if target == self.current_state:
            self._pending_state = None
            self._pending_since = None
            return

        if self._pending_state != target:
            self._pending_state = target
            self._pending_since = now
            return

        escalating = order[target] > order[self.current_state]
        dwell = ESCALATE_DWELL_S if escalating else DEESCALATE_DWELL_S
        if (now - self._pending_since) >= dwell:
            self.current_state = target
            self._pending_state = None
            self._pending_since = None
