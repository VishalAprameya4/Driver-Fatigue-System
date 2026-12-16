"""
temporal.py
-----------
This is the module that answers your actual question: "how do we detect sleep
patterns, not just eyes-closed-right-now, and how do we tell a mirror-check
apart from a drowsy head nod?"

Every classifier here works on a TIME WINDOW of recent feature values, not a
single frame. That's the core idea: a single frame is ambiguous (a blink and a
microsleep look identical for the first 150ms), but the pattern over 1-3
seconds is not.
"""

from collections import deque
from dataclasses import dataclass, field
import time
import numpy as np


@dataclass
class TemporalState:
    perclos: float = 0.0                 # % of window with eyes closed
    blink_rate_per_min: float = 0.0
    is_microsleep: bool = False           # eye closure sustained beyond blink duration
    is_yawning: bool = False
    yawn_count_window: int = 0
    is_looking_away: bool = False         # brief glance, not penalized as fatigue
    is_drowsy_head_nod: bool = False      # sustained droop + snap-back correction
    face_lost_duration_s: float = 0.0


class RollingWindow:
    """Fixed-time-duration buffer of (timestamp, value) pairs."""

    def __init__(self, duration_s: float):
        self.duration_s = duration_s
        self.buffer = deque()

    def push(self, value, ts=None):
        ts = ts if ts is not None else time.time()
        self.buffer.append((ts, value))
        self._trim(ts)

    def _trim(self, now):
        while self.buffer and (now - self.buffer[0][0]) > self.duration_s:
            self.buffer.popleft()

    def values(self):
        return [v for _, v in self.buffer]

    def timestamps(self):
        return [t for t, _ in self.buffer]

    def __len__(self):
        return len(self.buffer)


class TemporalAnalyzer:
    """
    Consumes one FaceFeatures reading per frame and maintains all the rolling
    windows + event classifiers needed for fatigue pattern detection.

    Thresholds below are reasonable starting points from DMS literature; you
    WILL want to tune ear_closed_threshold per-driver via a short calibration
    (look at camera with eyes open/closed for a few seconds at trip start).
    """

    def __init__(
        self,
        perclos_window_s: float = 75.0,       # standard PERCLOS window is 60-90s
        ear_closed_threshold: float = 0.20,    # calibrate per driver; placeholder default
        microsleep_min_duration_s: float = 0.5,  # closures longer than a blink
        mar_yawn_threshold: float = 0.55,
        yawn_min_duration_s: float = 2.0,
        yawn_max_duration_s: float = 8.0,
        lookaway_yaw_threshold_deg: float = 35.0,
        lookaway_max_duration_s: float = 2.5,   # beyond this, treat as distraction not "glance"
        head_nod_pitch_threshold_deg: float = 15.0,
        head_nod_min_duration_s: float = 0.8,
        head_nod_snapback_deg_per_s: float = 40.0,
    ):
        self.perclos_window = RollingWindow(perclos_window_s)
        self.blink_events = RollingWindow(60.0)   # for blink rate per minute
        self.ear_closed_threshold = ear_closed_threshold
        self.microsleep_min_duration_s = microsleep_min_duration_s

        self.mar_history = RollingWindow(yawn_max_duration_s + 2.0)
        self.mar_yawn_threshold = mar_yawn_threshold
        self.yawn_min_duration_s = yawn_min_duration_s
        self.yawn_max_duration_s = yawn_max_duration_s
        self.yawn_count_window = RollingWindow(600.0)  # yawns per 10 min

        self.yaw_history = RollingWindow(5.0)
        self.pitch_history = RollingWindow(3.0)
        self.lookaway_yaw_threshold_deg = lookaway_yaw_threshold_deg
        self.lookaway_max_duration_s = lookaway_max_duration_s
        self.head_nod_pitch_threshold_deg = head_nod_pitch_threshold_deg
        self.head_nod_min_duration_s = head_nod_min_duration_s
        self.head_nod_snapback_deg_per_s = head_nod_snapback_deg_per_s

        self._eye_closed_since = None
        self._face_lost_since = None
        self._high_yaw_since = None
        self._current_yawn_start = None

    def update(self, ear: float, mar: float, yaw: float, pitch: float, face_valid: bool, ts=None) -> TemporalState:
        ts = ts if ts is not None else time.time()
        state = TemporalState()

        # ---- Face lost tracking (driver turned far away / occluded / bad frame) ----
        if not face_valid:
            self._face_lost_since = self._face_lost_since or ts
            state.face_lost_duration_s = ts - self._face_lost_since
            # Nothing else to update this frame without valid landmarks.
            return state
        else:
            self._face_lost_since = None

        # ---- EAR -> PERCLOS + blink vs microsleep ----
        eyes_closed = ear < self.ear_closed_threshold
        self.perclos_window.push(1 if eyes_closed else 0, ts)
        vals = self.perclos_window.values()
        state.perclos = (sum(vals) / len(vals)) * 100.0 if vals else 0.0

        if eyes_closed:
            self._eye_closed_since = self._eye_closed_since or ts
            closed_duration = ts - self._eye_closed_since
            if closed_duration >= self.microsleep_min_duration_s:
                state.is_microsleep = True
        else:
            if self._eye_closed_since is not None:
                closed_duration = ts - self._eye_closed_since
                # A completed closure shorter than the microsleep threshold = a blink.
                if closed_duration < self.microsleep_min_duration_s:
                    self.blink_events.push(1, ts)
            self._eye_closed_since = None

        blink_vals = self.blink_events.values()
        state.blink_rate_per_min = len(blink_vals)  # window is already 60s

        # ---- MAR -> yawn detection (shape-based, not just "mouth open") ----
        self.mar_history.push(mar, ts)
        is_open = mar > self.mar_yawn_threshold
        if is_open:
            self._current_yawn_start = self._current_yawn_start or ts
            duration = ts - self._current_yawn_start
            # Yawns are slow and sustained; rapid talk/laughter won't hold this long
            # continuously above threshold in the same open-phase.
            if self.yawn_min_duration_s <= duration <= self.yawn_max_duration_s:
                state.is_yawning = True
        else:
            if self._current_yawn_start is not None:
                duration = ts - self._current_yawn_start
                if self.yawn_min_duration_s <= duration <= self.yawn_max_duration_s:
                    self.yawn_count_window.push(1, ts)
            self._current_yawn_start = None
        state.yawn_count_window = len(self.yawn_count_window.values())

        # ---- Head pose -> look-away vs drowsy head-nod ----
        self.yaw_history.push(yaw, ts)
        self.pitch_history.push(pitch, ts)

        high_yaw = abs(yaw) > self.lookaway_yaw_threshold_deg
        if high_yaw:
            self._high_yaw_since = self._high_yaw_since or ts
            yaw_duration = ts - self._high_yaw_since
            # Brief high-yaw with eyes tracking normally = a glance (mirror/road check).
            # Only flag as "looking away" (distraction, not fatigue) if sustained.
            if yaw_duration > self.lookaway_max_duration_s:
                state.is_looking_away = True
        else:
            self._high_yaw_since = None

        state.is_drowsy_head_nod = self._detect_head_nod(ts)

        return state

    def _detect_head_nod(self, ts) -> bool:
        """
        Drowsy head-nod signature: pitch droops past threshold, sustained
        (not a quick nod "yes"), THEN snaps back up fast. That snap-back is the
        distinguishing feature vs. a driver deliberately looking down briefly
        (e.g. at the dashboard), which recovers slowly and smoothly.
        """
        pitches = self.pitch_history.values()
        times = self.pitch_history.timestamps()
        if len(pitches) < 4:
            return False

        max_pitch = max(pitches)
        if max_pitch < self.head_nod_pitch_threshold_deg:
            return False

        # Duration spent above threshold in this window
        above = [t for t, p in zip(times, pitches) if p > self.head_nod_pitch_threshold_deg]
        if not above:
            return False
        sustained = (max(above) - min(above)) >= self.head_nod_min_duration_s

        # Recovery rate: how fast pitch dropped from its peak back down
        peak_idx = int(np.argmax(pitches))
        if peak_idx < len(pitches) - 1:
            dt = times[-1] - times[peak_idx]
            dp = pitches[peak_idx] - pitches[-1]
            recovery_rate = (dp / dt) if dt > 1e-3 else 0.0
        else:
            recovery_rate = 0.0

        snapped_back = recovery_rate > self.head_nod_snapback_deg_per_s
        return sustained and snapped_back


if __name__ == "__main__":
    # Simulate a microsleep: EAR stays below threshold for 900ms (a blink would be <500ms).
    analyzer = TemporalAnalyzer(ear_closed_threshold=0.20, microsleep_min_duration_s=0.5)
    t0 = time.time()

    print("-- Simulating a normal blink (200ms) --")
    for i, dt in enumerate([0.0, 0.1, 0.2]):
        ear = 0.10 if dt < 0.2 else 0.30  # closed for 2 frames, then open
        s = analyzer.update(ear=ear, mar=0.1, yaw=0.0, pitch=0.0, face_valid=True, ts=t0 + dt)
    print(f"is_microsleep after blink: {s.is_microsleep} (expected False)")

    print("-- Simulating a microsleep (900ms) --")
    for dt in [1.0, 1.3, 1.6, 1.9]:
        s = analyzer.update(ear=0.10, mar=0.1, yaw=0.0, pitch=0.0, face_valid=True, ts=t0 + dt)
    print(f"is_microsleep mid-closure: {s.is_microsleep} (expected True)")

    print("-- Simulating a brief mirror-check glance (yaw=45deg for 1s) --")
    analyzer2 = TemporalAnalyzer()
    t1 = time.time()
    for dt in [0.0, 0.5, 1.0]:
        s2 = analyzer2.update(ear=0.30, mar=0.1, yaw=45.0, pitch=0.0, face_valid=True, ts=t1 + dt)
    print(f"is_looking_away after 1s glance: {s2.is_looking_away} (expected False, under 2.5s threshold)")
    for dt in [1.5, 2.0, 2.8, 3.2]:
        s2 = analyzer2.update(ear=0.30, mar=0.1, yaw=45.0, pitch=0.0, face_valid=True, ts=t1 + dt)
    print(f"is_looking_away after 3.2s sustained: {s2.is_looking_away} (expected True)")
