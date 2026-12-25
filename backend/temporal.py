"""
temporal.py
-----------
Rolling-window behavioral fatigue classifier:
- PERCLOS (%)
- Blink rate (/min), last/avg blink duration (ms), long blinks
- Microsleep detection (with continuous closure duration)
- Yawn detection & 10-min count
- Eye-rubbing detection (hand proximity sustained >= 0.7 s)
- Look-away vs brief mirror-glance filtering
- Drowsy head-nod (droop + snapback OR sustained deep slump) & side head tilt
- Graceful short-dropout hold so single blurry frames never wipe live metrics.
"""

from collections import deque
from dataclasses import dataclass
import time
from typing import Optional
import numpy as np


@dataclass
class TemporalState:
    perclos: float = 0.0
    blink_rate_per_min: float = 0.0
    last_blink_duration_ms: float = 0.0
    avg_blink_duration_ms: float = 0.0
    is_eyes_closed: bool = False
    eye_closed_duration_s: float = 0.0
    is_long_blink: bool = False
    is_microsleep: bool = False
    microsleep_count_session: int = 0
    is_yawning: bool = False
    yawn_count_window: int = 0
    is_eye_rubbing: bool = False
    eye_rub_count_window: int = 0
    is_looking_away: bool = False
    is_drowsy_head_nod: bool = False
    is_side_head_tilt: bool = False
    rel_yaw: float = 0.0
    rel_pitch: float = 0.0
    rel_roll: float = 0.0
    face_lost_duration_s: float = 0.0
    normal_blink_pulse: bool = False


class RollingWindow:
    def __init__(self, duration_s: float):
        self.duration_s = duration_s
        self.buffer: deque[tuple[float, float]] = deque()

    def push(self, value: float, ts: float) -> None:
        self.buffer.append((ts, value))
        self._trim(ts)

    def _trim(self, now: float) -> None:
        while self.buffer and (now - self.buffer[0][0]) > self.duration_s:
            self.buffer.popleft()

    def values(self) -> list[float]:
        return [v for _, v in self.buffer]

    def timestamps(self) -> list[float]:
        return [t for t, _ in self.buffer]


class TemporalAnalyzer:
    def __init__(
        self,
        perclos_window_s: float = 65.0,
        ear_closed_threshold: float = 0.20,
        long_blink_min_s: float = 0.25,
        microsleep_min_s: float = 0.45,
        mar_yawn_threshold: float = 0.52,
        yawn_min_s: float = 2.0,
        yawn_max_s: float = 8.5,
        eye_rub_min_s: float = 0.70,
        lookaway_yaw_deg: float = 32.0,
        lookaway_max_s: float = 2.5,
        head_nod_pitch_deg: float = 14.0,
        head_nod_min_s: float = 0.7,
        head_nod_snapback_dps: float = 35.0,
        deep_slump_pitch_deg: float = 22.0,
        deep_slump_min_s: float = 1.2,
        side_tilt_roll_deg: float = 22.0,
        side_tilt_min_s: float = 1.5,
    ):
        self.ear_closed_threshold = ear_closed_threshold
        self.long_blink_min_s = long_blink_min_s
        self.microsleep_min_s = microsleep_min_s
        self.mar_yawn_threshold = mar_yawn_threshold
        self.yawn_min_s = yawn_min_s
        self.yawn_max_s = yawn_max_s
        self.eye_rub_min_s = eye_rub_min_s
        self.lookaway_yaw_deg = lookaway_yaw_deg
        self.lookaway_max_s = lookaway_max_s
        self.head_nod_pitch_deg = head_nod_pitch_deg
        self.head_nod_min_s = head_nod_min_s
        self.head_nod_snapback_dps = head_nod_snapback_dps
        self.deep_slump_pitch_deg = deep_slump_pitch_deg
        self.deep_slump_min_s = deep_slump_min_s
        self.side_tilt_roll_deg = side_tilt_roll_deg
        self.side_tilt_min_s = side_tilt_min_s

        # Calibrated neutral head offsets
        self.neutral_yaw = 0.0
        self.neutral_pitch = 0.0
        self.neutral_roll = 0.0

        self.perclos_window = RollingWindow(perclos_window_s)
        self.blink_durations_window = RollingWindow(60.0)
        self.yawn_count_window = RollingWindow(600.0)
        self.eye_rub_count_window = RollingWindow(600.0)
        self.pitch_history = RollingWindow(3.2)

        self._eye_closed_since = None
        self._microsleep_counted_this_closure = False
        self._microsleep_count_session = 0
        self._last_blink_ms = 0.0
        self._last_blink_ts = 0.0

        self._yawn_start = None
        self._yawn_counted = False
        self._eye_rub_start = None
        self._eye_rub_counted = False
        self._high_yaw_since = None
        self._deep_pitch_since = None
        self._side_tilt_since = None
        self._face_lost_since = None
        self._last_valid_state = TemporalState()
        self._last_valid_ts = None

    def reset_eye_closure(self) -> None:
        self._eye_closed_since = None
        self._microsleep_counted_this_closure = False

    def apply_calibration(
        self,
        ear_closed_threshold: float,
        mar_yawn_threshold: float,
        neutral_yaw: float,
        neutral_pitch: float,
        neutral_roll: float,
    ) -> None:
        self.ear_closed_threshold = ear_closed_threshold
        self.mar_yawn_threshold = mar_yawn_threshold
        self.neutral_yaw = neutral_yaw
        self.neutral_pitch = neutral_pitch
        self.neutral_roll = neutral_roll

    def update(
        self,
        ear: float,
        mar: float,
        yaw: float,
        pitch: float,
        roll: float,
        hand_near_eye: bool,
        face_valid: bool,
        ts: Optional[float] = None,
    ) -> TemporalState:
        now = ts if ts is not None else time.time()

        if not face_valid:
            if self._face_lost_since is None:
                self._face_lost_since = now
            lost_s = now - self._face_lost_since
            # Preserve prior rolling metrics during brief dropouts (<1.5s)
            if lost_s < 1.5:
                held = TemporalState(**self._last_valid_state.__dict__)
                held.face_lost_duration_s = round(lost_s, 2)
                held.normal_blink_pulse = False
                held.is_microsleep = False
                held.is_eyes_closed = False
                held.is_long_blink = False
                held.eye_closed_duration_s = 0.0
                return held
            # Longer loss clears instantaneous flags while keeping session counters
            return TemporalState(
                perclos=self._last_valid_state.perclos,
                blink_rate_per_min=len(self.blink_durations_window.values()),
                last_blink_duration_ms=self._last_blink_ms,
                avg_blink_duration_ms=self._avg_blink_ms(),
                microsleep_count_session=self._microsleep_count_session,
                yawn_count_window=len(self.yawn_count_window.values()),
                eye_rub_count_window=len(self.eye_rub_count_window.values()),
                face_lost_duration_s=round(lost_s, 2),
            )

        if self._last_valid_ts is not None:
            gap = now - self._last_valid_ts
            if gap > 0.30:
                self.reset_eye_closure()
                self._yawn_start = self._eye_rub_start = None
                self._yawn_counted = self._eye_rub_counted = False
                self._high_yaw_since = self._deep_pitch_since = self._side_tilt_since = None
                self.pitch_history.buffer.clear()
            elif self._face_lost_since is not None and self._eye_closed_since is not None:
                self._eye_closed_since += gap
        self._last_valid_ts = now
        self._face_lost_since = None
        state = TemporalState(microsleep_count_session=self._microsleep_count_session)

        rel_yaw = yaw - self.neutral_yaw
        rel_pitch = pitch - self.neutral_pitch
        rel_roll = roll - self.neutral_roll
        state.rel_yaw = round(rel_yaw, 1)
        state.rel_pitch = round(rel_pitch, 1)
        state.rel_roll = round(rel_roll, 1)

        # ── Eye closure -> PERCLOS, Blink Duration, Long Blink, Microsleep ──
        # A slightly higher reopening threshold prevents jitter from restarting the timer.
        eye_threshold = self.ear_closed_threshold + (0.02 if self._eye_closed_since is not None else 0.0)
        eyes_closed = ear < eye_threshold
        state.is_eyes_closed = eyes_closed
        self.perclos_window.push(1.0 if eyes_closed else 0.0, now)
        pvals = self.perclos_window.values()
        state.perclos = round((sum(pvals) / len(pvals)) * 100.0, 1) if pvals else 0.0

        if eyes_closed:
            if self._eye_closed_since is None:
                self._eye_closed_since = now
            closed_s = now - self._eye_closed_since
            state.eye_closed_duration_s = round(closed_s, 2)
            if closed_s >= self.microsleep_min_s:
                state.is_microsleep = True
                if not self._microsleep_counted_this_closure:
                    self._microsleep_counted_this_closure = True
                    self._microsleep_count_session += 1
                    state.microsleep_count_session = self._microsleep_count_session
            elif closed_s >= self.long_blink_min_s:
                state.is_long_blink = True
        else:
            if self._eye_closed_since is not None:
                closed_s = now - self._eye_closed_since
                if 0.05 <= closed_s < self.microsleep_min_s:
                    self._last_blink_ms = round(closed_s * 1000.0, 1)
                    self._last_blink_ts = now
                    self.blink_durations_window.push(self._last_blink_ms, now)
            self._eye_closed_since = None
            self._microsleep_counted_this_closure = False

        blink_list = self.blink_durations_window.values()
        state.blink_rate_per_min = len(blink_list)
        state.last_blink_duration_ms = self._last_blink_ms
        state.avg_blink_duration_ms = self._avg_blink_ms()
        state.normal_blink_pulse = (now - self._last_blink_ts) < 0.5

        # ── MAR -> Yawn detection ──
        if mar > self.mar_yawn_threshold:
            self._yawn_start = self._yawn_start or now
            y_dur = now - self._yawn_start
            if self.yawn_min_s <= y_dur <= self.yawn_max_s:
                state.is_yawning = True
                if not self._yawn_counted:
                    self._yawn_counted = True
                    self.yawn_count_window.push(1.0, now)
        else:
            self._yawn_start = None
            self._yawn_counted = False
        self.yawn_count_window._trim(now)
        state.yawn_count_window = len(self.yawn_count_window.values())

        # ── Hand proximity -> Eye Rubbing ──
        if hand_near_eye:
            self._eye_rub_start = self._eye_rub_start or now
            if (now - self._eye_rub_start) >= self.eye_rub_min_s:
                state.is_eye_rubbing = True
                if not self._eye_rub_counted:
                    self._eye_rub_counted = True
                    self.eye_rub_count_window.push(1.0, now)
        else:
            self._eye_rub_start = None
            self._eye_rub_counted = False
        self.eye_rub_count_window._trim(now)
        state.eye_rub_count_window = len(self.eye_rub_count_window.values())

        # ── Head Pose -> Look-away, Drowsy Head-Nod, Side Tilt ──
        if abs(rel_yaw) > self.lookaway_yaw_deg:
            self._high_yaw_since = self._high_yaw_since or now
            if (now - self._high_yaw_since) > self.lookaway_max_s:
                state.is_looking_away = True
        else:
            self._high_yaw_since = None

        if abs(rel_roll) > self.side_tilt_roll_deg:
            self._side_tilt_since = self._side_tilt_since or now
            if (now - self._side_tilt_since) >= self.side_tilt_min_s:
                state.is_side_head_tilt = True
        else:
            self._side_tilt_since = None

        if rel_pitch > self.deep_slump_pitch_deg:
            self._deep_pitch_since = self._deep_pitch_since or now
        else:
            self._deep_pitch_since = None

        self.pitch_history.push(rel_pitch, now)
        deep_slump = self._deep_pitch_since is not None and (now - self._deep_pitch_since) >= self.deep_slump_min_s
        state.is_drowsy_head_nod = deep_slump or self._detect_head_nod_snapback()

        self._last_valid_state = state
        return state

    def _avg_blink_ms(self) -> float:
        vals = self.blink_durations_window.values()
        return round(float(sum(vals) / len(vals)), 1) if vals else 0.0

    def _detect_head_nod_snapback(self) -> bool:
        pitches = self.pitch_history.values()
        times = self.pitch_history.timestamps()
        if len(pitches) < 4:
            return False

        if max(pitches) < self.head_nod_pitch_deg:
            return False

        above = [t for t, p in zip(times, pitches) if p > self.head_nod_pitch_deg]
        if not above or (max(above) - min(above)) < self.head_nod_min_s:
            return False

        peak_idx = int(np.argmax(pitches))
        if peak_idx >= len(pitches) - 1:
            return False
        dt = times[-1] - times[peak_idx]
        if dt <= 1e-3:
            return False
        recovery_rate = (pitches[peak_idx] - pitches[-1]) / dt
        return recovery_rate > self.head_nod_snapback_dps
