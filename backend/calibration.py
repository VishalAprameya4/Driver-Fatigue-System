"""
calibration.py
--------------
Adaptive per-driver startup calibration (personal EAR, MAR, neutral head pose,
and MPU6050 steering zero-offset).
"""

from dataclasses import dataclass, asdict
import time
from typing import Optional
import numpy as np


@dataclass
class CalibrationProfile:
    calibrated: bool = False
    baseline_ear: float = 0.28
    ear_closed_threshold: float = 0.20
    baseline_mar: float = 0.14
    mar_yawn_threshold: float = 0.52
    neutral_yaw: float = 0.0
    neutral_pitch: float = 0.0
    neutral_roll: float = 0.0
    samples_collected: int = 0
    quality_note: str = "Using default thresholds (uncalibrated)"

    def to_dict(self) -> dict:
        return asdict(self)


class DriverCalibrator:
    def __init__(self, duration_s: float = 8.0):
        self.duration_s = duration_s
        self.active = False
        self.started_at = 0.0
        self.profile = CalibrationProfile()
        self._ear_samples: list[float] = []
        self._mar_samples: list[float] = []
        self._yaw_samples: list[float] = []
        self._pitch_samples: list[float] = []
        self._roll_samples: list[float] = []

    def start(self, ts: Optional[float] = None) -> None:
        now = ts if ts is not None else time.time()
        self.active = True
        self.started_at = now
        self._ear_samples.clear()
        self._mar_samples.clear()
        self._yaw_samples.clear()
        self._pitch_samples.clear()
        self._roll_samples.clear()

    def cancel(self) -> None:
        self.active = False

    def progress(self, ts: Optional[float] = None) -> Optional[float]:
        if not self.active:
            return None
        now = ts if ts is not None else time.time()
        return float(np.clip((now - self.started_at) / self.duration_s, 0.0, 1.0))

    def step(
        self,
        ear: float,
        mar: float,
        yaw: float,
        pitch: float,
        roll: float,
        face_valid: bool,
        ts: Optional[float] = None,
    ) -> Optional[CalibrationProfile]:
        """
        Records a frame during calibration. Returns finished CalibrationProfile
        on completion, otherwise None.
        """
        if not self.active:
            return None

        now = ts if ts is not None else time.time()
        if face_valid and ear > 0.05:
            self._ear_samples.append(ear)
            self._mar_samples.append(mar)
            self._yaw_samples.append(yaw)
            self._pitch_samples.append(pitch)
            self._roll_samples.append(roll)

        if (now - self.started_at) < self.duration_s:
            return None

        self.active = False
        n = len(self._ear_samples)
        if n < 15:
            self.profile = CalibrationProfile(
                calibrated=False,
                samples_collected=n,
                quality_note="Calibration incomplete (insufficient valid face frames) — keeping defaults",
            )
            return self.profile

        # Use upper 75% of EAR samples so natural blinks during calibration don't skew open-eye baseline
        ear_arr = np.sort(np.array(self._ear_samples, dtype=np.float64))
        open_slice = ear_arr[len(ear_arr) // 4 :]
        baseline_ear = float(np.median(open_slice))
        ear_thresh = float(np.clip(baseline_ear * 0.72, 0.14, 0.27))

        baseline_mar = float(np.median(self._mar_samples))
        mar_thresh = float(np.clip(max(0.48, baseline_mar + 0.30), 0.45, 0.68))

        self.profile = CalibrationProfile(
            calibrated=True,
            baseline_ear=round(baseline_ear, 3),
            ear_closed_threshold=round(ear_thresh, 3),
            baseline_mar=round(baseline_mar, 3),
            mar_yawn_threshold=round(mar_thresh, 3),
            neutral_yaw=round(float(np.median(self._yaw_samples)), 2),
            neutral_pitch=round(float(np.median(self._pitch_samples)), 2),
            neutral_roll=round(float(np.median(self._roll_samples)), 2),
            samples_collected=n,
            quality_note=f"Calibrated cleanly ({n} frames)",
        )
        return self.profile
