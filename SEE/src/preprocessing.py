"""
preprocessing.py
----------------
Lighting-robust frame preprocessing.

Why this exists:
Your EL project's Haar cascade failed under different lighting because Haar features
are raw intensity-gradient comparisons that shift heavily with contrast/exposure.
MediaPipe Face Mesh is already far more robust (CNN-based, trained on diverse
conditions), but it still degrades under: very low light, strong backlight/glare,
and motion blur. This module normalizes the frame BEFORE it hits MediaPipe, and
also flags frames that are too poor quality to trust at all (so the decision engine
holds its last state instead of reacting to garbage).
"""

import cv2
import numpy as np
from dataclasses import dataclass


@dataclass
class FrameQuality:
    mean_brightness: float
    blur_score: float          # Laplacian variance; low = blurry
    is_usable: bool
    reason: str = ""


class LightingNormalizer:
    """
    Applies CLAHE (adaptive histogram equalization) on the luminance channel
    and adaptive gamma correction based on how dark/bright the frame currently is.
    Both are computed cheaply enough to run every frame at webcam/phone-cam framerates.
    """

    def __init__(
        self,
        clahe_clip_limit: float = 2.0,
        clahe_grid_size: tuple = (8, 8),
        target_mean_brightness: float = 120.0,   # 0-255 scale, mid-gray target
        min_brightness: float = 15.0,             # below this -> frame unusable (near black)
        max_brightness: float = 245.0,            # above this -> frame unusable (blown out)
        min_blur_score: float = 25.0,              # below this -> frame too blurry to trust
    ):
        self.clahe = cv2.createCLAHE(clipLimit=clahe_clip_limit, tileGridSize=clahe_grid_size)
        self.target_mean_brightness = target_mean_brightness
        self.min_brightness = min_brightness
        self.max_brightness = max_brightness
        self.min_blur_score = min_blur_score

    def _auto_gamma(self, gray: np.ndarray) -> np.ndarray:
        mean_val = float(np.mean(gray)) + 1e-6
        # output = 255*(input/255)^p. For x in (0,1), p<1 raises the value (brightens),
        # p>1 lowers it (darkens). Solve p so current mean maps to target_mean_brightness.
        p = np.log(self.target_mean_brightness / 255.0 + 1e-6) / np.log(mean_val / 255.0 + 1e-6)
        p = float(np.clip(p, 0.35, 2.5))  # keep corrections sane, avoid extreme artifacts
        table = ((np.arange(256) / 255.0) ** p) * 255.0
        table = table.astype(np.uint8)
        return cv2.LUT(gray, table)

    def assess_quality(self, bgr_frame: np.ndarray) -> FrameQuality:
        gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
        mean_brightness = float(np.mean(gray))
        blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())

        if mean_brightness < self.min_brightness:
            return FrameQuality(mean_brightness, blur_score, False, "too dark")
        if mean_brightness > self.max_brightness:
            return FrameQuality(mean_brightness, blur_score, False, "overexposed")
        if blur_score < self.min_blur_score:
            return FrameQuality(mean_brightness, blur_score, False, "too blurry / motion blur")
        return FrameQuality(mean_brightness, blur_score, True, "ok")

    def normalize(self, bgr_frame: np.ndarray) -> np.ndarray:
        """
        Returns a lighting-normalized BGR frame ready for MediaPipe.
        Pipeline: BGR -> LAB -> gamma-correct L channel -> CLAHE on L -> merge -> BGR
        """
        lab = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2LAB)
        l_channel, a_channel, b_channel = cv2.split(lab)

        l_gamma = self._auto_gamma(l_channel)
        l_clahe = self.clahe.apply(l_gamma)

        merged = cv2.merge((l_clahe, a_channel, b_channel))
        normalized_bgr = cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)
        return normalized_bgr


if __name__ == "__main__":
    # Quick self-test with a synthetic dark frame to confirm brightening works.
    dark_frame = (np.random.rand(240, 320, 3) * 40).astype(np.uint8)  # simulate low light
    normalizer = LightingNormalizer()

    q_before = normalizer.assess_quality(dark_frame)
    normalized = normalizer.normalize(dark_frame)
    q_after = normalizer.assess_quality(normalized)

    print(f"Before: mean_brightness={q_before.mean_brightness:.1f} usable={q_before.is_usable} ({q_before.reason})")
    print(f"After : mean_brightness={q_after.mean_brightness:.1f} usable={q_after.is_usable} ({q_after.reason})")
