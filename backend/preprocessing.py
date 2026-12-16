"""
preprocessing.py
----------------
Lighting-robust frame preprocessing (LAB auto-gamma + CLAHE) and frame quality gate.
"""

from dataclasses import dataclass
import cv2
import numpy as np


@dataclass
class FrameQuality:
    mean_brightness: float
    blur_score: float
    is_usable: bool
    reason: str = "ok"


class LightingNormalizer:
    def __init__(
        self,
        clahe_clip_limit: float = 2.0,
        clahe_grid_size: tuple = (8, 8),
        target_mean_brightness: float = 122.0,
        min_brightness: float = 14.0,
        max_brightness: float = 246.0,
        min_blur_score: float = 22.0,
    ):
        self.clahe = cv2.createCLAHE(clipLimit=clahe_clip_limit, tileGridSize=clahe_grid_size)
        self.target_mean_brightness = target_mean_brightness
        self.min_brightness = min_brightness
        self.max_brightness = max_brightness
        self.min_blur_score = min_blur_score

    def _auto_gamma(self, gray: np.ndarray) -> np.ndarray:
        mean_val = float(np.mean(gray)) + 1e-6
        p = np.log(self.target_mean_brightness / 255.0 + 1e-6) / np.log(mean_val / 255.0 + 1e-6)
        p = float(np.clip(p, 0.35, 2.5))
        table = (((np.arange(256) / 255.0) ** p) * 255.0).astype(np.uint8)
        return cv2.LUT(gray, table)

    def assess_quality(self, bgr_frame: np.ndarray) -> FrameQuality:
        gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
        mean_brightness = float(np.mean(gray))
        blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        if mean_brightness < self.min_brightness:
            return FrameQuality(mean_brightness, blur_score, False, "Camera obstructed / too dark")
        if mean_brightness > self.max_brightness:
            return FrameQuality(mean_brightness, blur_score, False, "Severe glare / overexposed")
        if blur_score < self.min_blur_score:
            return FrameQuality(mean_brightness, blur_score, False, "Severe motion blur")
        return FrameQuality(mean_brightness, blur_score, True, "ok")

    def normalize(self, bgr_frame: np.ndarray) -> np.ndarray:
        lab = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2LAB)
        l_channel, a_channel, b_channel = cv2.split(lab)
        l_gamma = self._auto_gamma(l_channel)
        l_clahe = self.clahe.apply(l_gamma)
        merged = cv2.merge((l_clahe, a_channel, b_channel))
        return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)
