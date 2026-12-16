"""
fusion.py
---------
Combines EAR/PERCLOS, MAR/yawn, head-pose events, IR presence, MPU wobble,
and the pre-drive questionnaire into one SAFE / WARNING / CRITICAL state.

Two deliberate design choices, both aimed at your "no single feature should
trigger fatigue unless it's a strong event" requirement:

1. WEIGHTED SUB-SCORES, not a chain of if/else rules on raw features. Each
   signal contributes a normalized 0-100 score; PERCLOS carries the most
   weight because it's the strongest literature-backed fatigue predictor.
2. HYSTERESIS + DWELL TIME on the output state. The engine must see an
   elevated score for a minimum dwell period before escalating, and the
   score must drop for a minimum period before de-escalating. This stops
   the state from flickering SAFE/WARNING/SAFE on borderline frames.

The one exception to "no single feature triggers alone": a strong-enough
single event (e.g. a genuine microsleep, EAR near zero for >1.5s) can jump
straight to CRITICAL regardless of the composite score, because that's not
a noisy signal - a real microsleep is an unambiguous safety event.
"""

from dataclasses import dataclass, field
from enum import Enum
import time


class DriverState(Enum):
    SAFE = "SAFE"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


@dataclass
class FusionInputs:
    perclos: float                  # 0-100 (%)
    is_microsleep: bool
    is_yawning: bool
    yawn_count_window: int          # yawns in last 10 min
    is_looking_away: bool           # sustained distraction (not fatigue signal itself)
    is_drowsy_head_nod: bool
    ir_driver_present: bool
    mpu_wobble_score: float         # 0-100, pre-normalized by your ESP32/Python bridge
    questionnaire_risk: float       # 0-100, from pre-drive questionnaire


@dataclass
class FusionResult:
    score: float
    state: DriverState
    contributing_factors: list = field(default_factory=list)


# Weights sum to 1.0. PERCLOS dominates because it's the most validated
# single fatigue predictor; everything else corroborates or adjusts it.
WEIGHTS = {
    "perclos": 0.40,
    "yawn_frequency": 0.15,
    "head_nod": 0.15,
    "mpu_wobble": 0.15,
    "questionnaire": 0.15,
}

WARNING_SCORE_THRESHOLD = 40.0
CRITICAL_SCORE_THRESHOLD = 70.0
ESCALATE_DWELL_S = 4.0     # must sustain elevated score this long before escalating
DEESCALATE_DWELL_S = 8.0    # score must be back down this long before de-escalating


class FusionEngine:
    def __init__(self):
        self.current_state = DriverState.SAFE
        self._pending_state = None
        self._pending_since = None
        self._microsleep_hold_until = 0.0

    def _sub_scores(self, inp: FusionInputs):
        perclos_score = min(inp.perclos * 2.0, 100.0)  # PERCLOS > 50% is already severe
        yawn_score = min(inp.yawn_count_window * 15.0, 100.0)  # 6+ yawns/10min -> maxed
        head_nod_score = 100.0 if inp.is_drowsy_head_nod else 0.0
        mpu_score = min(inp.mpu_wobble_score, 100.0)
        questionnaire_score = min(inp.questionnaire_risk, 100.0)
        return {
            "perclos": perclos_score,
            "yawn_frequency": yawn_score,
            "head_nod": head_nod_score,
            "mpu_wobble": mpu_score,
            "questionnaire": questionnaire_score,
        }

    def evaluate(self, inp: FusionInputs, ts=None) -> FusionResult:
        ts = ts if ts is not None else time.time()

        # IR presence is a gate, not a fatigue signal: no driver -> no fatigue judgment.
        if not inp.ir_driver_present:
            self.current_state = DriverState.SAFE
            self._pending_state = None
            return FusionResult(score=0.0, state=DriverState.SAFE,
                                 contributing_factors=["driver not detected by IR - fatigue monitoring paused"])

        sub_scores = self._sub_scores(inp)
        composite = sum(sub_scores[k] * WEIGHTS[k] for k in WEIGHTS)

        factors = [f"{k}={v:.0f}" for k, v in sub_scores.items() if v > 30]

        # Strong single-event override: a genuine microsleep is unambiguous, skip dwell delay.
        if inp.is_microsleep:
            self._microsleep_hold_until = ts + 6.0  # hold CRITICAL briefly even if it clears next frame
            factors.insert(0, "microsleep detected (>0.5s eye closure)")

        if ts < self._microsleep_hold_until:
            self.current_state = DriverState.CRITICAL
            return FusionResult(score=max(composite, CRITICAL_SCORE_THRESHOLD), state=self.current_state,
                                 contributing_factors=factors)

        target_state = self._score_to_state(composite)
        self._apply_hysteresis(target_state, ts)

        # Distraction (sustained look-away) is reported alongside state but doesn't
        # by itself escalate fatigue state - it's a different risk category.
        if inp.is_looking_away:
            factors.append("sustained look-away (distraction, tracked separately from fatigue score)")

        return FusionResult(score=composite, state=self.current_state, contributing_factors=factors)

    @staticmethod
    def _score_to_state(score: float) -> DriverState:
        if score >= CRITICAL_SCORE_THRESHOLD:
            return DriverState.CRITICAL
        if score >= WARNING_SCORE_THRESHOLD:
            return DriverState.WARNING
        return DriverState.SAFE

    def _apply_hysteresis(self, target_state: DriverState, ts: float):
        state_order = {DriverState.SAFE: 0, DriverState.WARNING: 1, DriverState.CRITICAL: 2}
        escalating = state_order[target_state] > state_order[self.current_state]
        deescalating = state_order[target_state] < state_order[self.current_state]

        if target_state == self.current_state:
            self._pending_state = None
            self._pending_since = None
            return

        if self._pending_state != target_state:
            self._pending_state = target_state
            self._pending_since = ts
            return

        dwell_required = ESCALATE_DWELL_S if escalating else DEESCALATE_DWELL_S
        if (ts - self._pending_since) >= dwell_required:
            self.current_state = target_state
            self._pending_state = None
            self._pending_since = None


if __name__ == "__main__":
    engine = FusionEngine()
    t0 = time.time()

    print("-- Borderline score, brief spike, should NOT escalate (dwell not met) --")
    spike_inputs = FusionInputs(perclos=30, is_microsleep=False, is_yawning=False,
                                 yawn_count_window=1, is_looking_away=False, is_drowsy_head_nod=False,
                                 ir_driver_present=True, mpu_wobble_score=20, questionnaire_risk=20)
    r = engine.evaluate(spike_inputs, ts=t0)
    r = engine.evaluate(spike_inputs, ts=t0 + 1.0)
    print(f"score={r.score:.1f} state={r.state.value} (expect SAFE, score under 40)")

    print("-- Sustained high PERCLOS + yawning + questionnaire risk over dwell period --")
    bad_inputs = FusionInputs(perclos=45, is_microsleep=False, is_yawning=True,
                               yawn_count_window=4, is_looking_away=False, is_drowsy_head_nod=True,
                               ir_driver_present=True, mpu_wobble_score=40, questionnaire_risk=60)
    for dt in [2, 4, 6, 8]:
        r = engine.evaluate(bad_inputs, ts=t0 + dt)
    print(f"score={r.score:.1f} state={r.state.value} (expect WARNING or CRITICAL after sustained dwell)")
    print(f"factors: {r.contributing_factors}")

    print("-- Single strong event: microsleep overrides dwell, jumps to CRITICAL immediately --")
    engine2 = FusionEngine()
    microsleep_inputs = FusionInputs(perclos=10, is_microsleep=True, is_yawning=False,
                                      yawn_count_window=0, is_looking_away=False, is_drowsy_head_nod=False,
                                      ir_driver_present=True, mpu_wobble_score=5, questionnaire_risk=10)
    r2 = engine2.evaluate(microsleep_inputs, ts=t0)
    print(f"score={r2.score:.1f} state={r2.state.value} (expect CRITICAL immediately)")
