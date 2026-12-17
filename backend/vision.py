"""
vision.py
---------
Computer vision feature extraction (MediaPipe FaceMesh + Hands), corrected 3D head pose,
eye-rubbing proximity detection, and annotated MJPEG frame renderer.
"""

from dataclasses import dataclass
import math
import logging
import time
import threading
from typing import Optional
import cv2
import numpy as np

from preprocessing import LightingNormalizer, FrameQuality

try:
    import mediapipe as mp
except ImportError:  # pragma: no cover
    mp = None

logger = logging.getLogger(__name__)

# 6-point EAR landmarks (MediaPipe 478-point mesh)
RIGHT_EYE = [33, 160, 158, 133, 153, 144]
LEFT_EYE = [362, 385, 387, 263, 373, 380]

# Mouth inner landmarks for MAR
MOUTH_LEFT_CORNER = 61
MOUTH_RIGHT_CORNER = 291
MOUTH_TOP_INNER = 13
MOUTH_BOTTOM_INNER = 14

# Hand landmarks checked against eye centers for eye-rubbing (thumb tip, index tip, middle tip, ring tip, middle MCP)
HAND_EYE_CHECK_INDICES = [4, 8, 12, 16, 9]

# OpenCV camera-aligned 3D face model (+X right, +Y down, +Z into scene)
# Verified: neutral looking forward yields pitch=0, yaw=0, roll=0; nodding down yields +pitch.
HEAD_POSE_LANDMARKS = [1, 152, 33, 263, 61, 291]
HEAD_POSE_MODEL_3D = np.array([
    (0.0, 0.0, 0.0),        # nose tip
    (0.0, 63.6, 12.5),      # chin (+Y down)
    (-43.3, -32.7, 26.0),   # right-side/left-image eye outer corner
    (43.3, -32.7, 26.0),    # left-side/right-image eye outer corner
    (-28.9, 28.9, 24.1),    # mouth corner
    (28.9, 28.9, 24.1),     # mouth corner
], dtype=np.float64)


@dataclass
class VisionFeatures:
    ear: float = 0.0
    left_ear: float = 0.0
    right_ear: float = 0.0
    mar: float = 0.0
    yaw: float = 0.0
    pitch: float = 0.0
    roll: float = 0.0
    face_detected: bool = False
    hand_near_eye: bool = False
    face_quality_pct: float = 0.0
    valid: bool = False


def _dist(a, b) -> float:
    return float(math.hypot(a[0] - b[0], a[1] - b[1]))


def _lm_xy(landmarks, idx: int, w: int, h: int) -> tuple[float, float]:
    lm = landmarks[idx]
    return (lm.x * w, lm.y * h)


def compute_ear(landmarks, indices: list[int], w: int, h: int) -> float:
    p1, p2, p3, p4, p5, p6 = [_lm_xy(landmarks, i, w, h) for i in indices]
    vertical = _dist(p2, p6) + _dist(p3, p5)
    horizontal = 2.0 * _dist(p1, p4)
    return (vertical / horizontal) if horizontal > 1e-6 else 0.0


def compute_mar(landmarks, w: int, h: int) -> float:
    top = _lm_xy(landmarks, MOUTH_TOP_INNER, w, h)
    bottom = _lm_xy(landmarks, MOUTH_BOTTOM_INNER, w, h)
    left = _lm_xy(landmarks, MOUTH_LEFT_CORNER, w, h)
    right = _lm_xy(landmarks, MOUTH_RIGHT_CORNER, w, h)
    horizontal = _dist(left, right)
    return (_dist(top, bottom) / horizontal) if horizontal > 1e-6 else 0.0


def compute_head_pose(landmarks, w: int, h: int) -> tuple[float, float, float]:
    image_points = np.array(
        [_lm_xy(landmarks, i, w, h) for i in HEAD_POSE_LANDMARKS],
        dtype=np.float64,
    )
    focal_length = float(w)
    camera_matrix = np.array([
        [focal_length, 0.0, w / 2.0],
        [0.0, focal_length, h / 2.0],
        [0.0, 0.0, 1.0],
    ], dtype=np.float64)
    dist_coeffs = np.zeros((4, 1), dtype=np.float64)

    ok, rvec, _ = cv2.solvePnP(
        HEAD_POSE_MODEL_3D, image_points, camera_matrix, dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not ok:
        return 0.0, 0.0, 0.0

    rot_mat, _ = cv2.Rodrigues(rvec)
    angles, _, _, _, _, _ = cv2.RQDecomp3x3(rot_mat)
    pitch = float(angles[0])
    yaw = float(angles[1])
    roll = float(angles[2])
    return yaw, pitch, roll


def detect_hand_near_eye(face_landmarks, hand_landmarks_list, w: int, h: int) -> bool:
    if face_landmarks is None or not hand_landmarks_list:
        return False

    r_outer = _lm_xy(face_landmarks, 33, w, h)
    l_outer = _lm_xy(face_landmarks, 263, w, h)
    iod = _dist(r_outer, l_outer)
    if iod < 10.0:
        return False

    right_eye_center = (
        (_lm_xy(face_landmarks, 33, w, h)[0] + _lm_xy(face_landmarks, 133, w, h)[0]) * 0.5,
        (_lm_xy(face_landmarks, 159, w, h)[1] + _lm_xy(face_landmarks, 145, w, h)[1]) * 0.5,
    )
    left_eye_center = (
        (_lm_xy(face_landmarks, 362, w, h)[0] + _lm_xy(face_landmarks, 263, w, h)[0]) * 0.5,
        (_lm_xy(face_landmarks, 386, w, h)[1] + _lm_xy(face_landmarks, 374, w, h)[1]) * 0.5,
    )

    threshold_px = 0.55 * iod
    for hand in hand_landmarks_list:
        hlm = hand.landmark if hasattr(hand, "landmark") else hand
        for idx in HAND_EYE_CHECK_INDICES:
            pt = _lm_xy(hlm, idx, w, h)
            if min(_dist(pt, right_eye_center), _dist(pt, left_eye_center)) <= threshold_px:
                return True
    return False


def extract_features_from_landmarks(
    face_landmarks,
    hand_landmarks_list,
    w: int,
    h: int,
    quality: Optional[FrameQuality] = None,
) -> VisionFeatures:
    if face_landmarks is None:
        return VisionFeatures(face_detected=False, valid=False, face_quality_pct=0.0)

    r_ear = compute_ear(face_landmarks, RIGHT_EYE, w, h)
    l_ear = compute_ear(face_landmarks, LEFT_EYE, w, h)
    ear = (r_ear + l_ear) * 0.5
    mar = compute_mar(face_landmarks, w, h)
    yaw, pitch, roll = compute_head_pose(face_landmarks, w, h)
    hand_near_eye = detect_hand_near_eye(face_landmarks, hand_landmarks_list, w, h)

    # Rough perceptual quality confidence score (0-100)
    qual_pct = 90.0
    if quality is not None:
        blur_factor = min(1.0, quality.blur_score / 120.0)
        bright_dist = abs(quality.mean_brightness - 125.0) / 125.0
        bright_factor = max(0.3, 1.0 - bright_dist * 0.6)
        qual_pct = round(100.0 * (0.65 * blur_factor + 0.35 * bright_factor), 1)

    return VisionFeatures(
        ear=ear,
        left_ear=l_ear,
        right_ear=r_ear,
        mar=mar,
        yaw=yaw,
        pitch=pitch,
        roll=roll,
        face_detected=True,
        hand_near_eye=hand_near_eye,
        face_quality_pct=qual_pct,
        valid=True,
    )


class VisionProcessor:
    def __init__(self, camera_index: int = 0, width: int = 960, height: int = 540):
        self.camera_index = camera_index
        self.width = width
        self.height = height
        self.normalizer = LightingNormalizer()
        self.cap: Optional[cv2.VideoCapture] = None
        self.camera_open = False
        self._last_reopen_attempt = 0.0
        self._frame_lock = threading.Lock()
        self._latest_jpeg: Optional[bytes] = None
        self.show_normalized = False

        self.face_mesh = None
        self.hands = None
        if mp is not None and hasattr(mp, "solutions"):
            try:
                self.face_mesh = mp.solutions.face_mesh.FaceMesh(
                    max_num_faces=1,
                    refine_landmarks=True,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5,
                )
                self.hands = mp.solutions.hands.Hands(
                    max_num_hands=2,
                    min_detection_confidence=0.5,
                    min_tracking_confidence=0.5,
                )
            except (RuntimeError, ValueError, OSError):
                logger.exception("Could not initialize MediaPipe tracking")

        self._open_camera()

    def _open_camera(self) -> bool:
        try:
            cap = cv2.VideoCapture(self.camera_index)
            if cap.isOpened():
                cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
                cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                self.cap = cap
                self.camera_open = True
                return True
            cap.release()
        except Exception:
            pass
        self.camera_open = False
        self.cap = None
        return False

    def read_and_process(self) -> tuple[Optional[np.ndarray], Optional[np.ndarray], Optional[FrameQuality], VisionFeatures, object, list]:
        now = time.monotonic()

        if self.cap is None or not self.cap.isOpened():
            if now - self._last_reopen_attempt >= 2.5:
                if self.cap is not None:
                    self.cap.release()
                    self.cap = None
                self._last_reopen_attempt = now
                self._open_camera()
            if self.cap is None:
                return None, None, None, VisionFeatures(), None, []

        try:
            ok, raw = self.cap.read()
        except cv2.error:
            ok, raw = False, None
        if not ok or raw is None or raw.size == 0:
            self._last_reopen_attempt = now
            self.camera_open = False
            try:
                self.cap.release()
            except Exception:
                pass
            self.cap = None
            return None, None, None, VisionFeatures(), None, []

        self.camera_open = True
        quality = self.normalizer.assess_quality(raw)
        normalized = self.normalizer.normalize(raw) if quality.is_usable else raw

        face_lms = None
        hand_lms_list = []

        if self.face_mesh is None:
            quality.is_usable = False
            quality.reason = "Face tracking unavailable"

        if quality.is_usable:
            rgb = cv2.cvtColor(normalized, cv2.COLOR_BGR2RGB)
            try:
                fm_res = self.face_mesh.process(rgb)
            except (RuntimeError, ValueError, cv2.error):
                logger.debug("Face tracking failed for a camera frame", exc_info=True)
                quality.is_usable = False
                quality.reason = "Face tracking error"
                return raw, normalized, quality, VisionFeatures(), None, []
            if fm_res.multi_face_landmarks:
                face_lms = fm_res.multi_face_landmarks[0].landmark

            if self.hands is not None and face_lms is not None:
                try:
                    hd_res = self.hands.process(rgb)
                    hand_lms_list = hd_res.multi_hand_landmarks or []
                except (RuntimeError, ValueError, cv2.error):
                    logger.debug("Hand tracking failed for a camera frame", exc_info=True)

        features = extract_features_from_landmarks(
            face_lms, hand_lms_list, raw.shape[1], raw.shape[0], quality=quality
        )
        return raw, normalized, quality, features, face_lms, hand_lms_list

    def update_annotated_jpeg(
        self,
        raw: Optional[np.ndarray],
        normalized: Optional[np.ndarray],
        quality: Optional[FrameQuality],
        features: VisionFeatures,
        face_lms,
        hand_lms_list: list,
        risk_state: str,
        control_mode: str,
        fatigue_score: float,
        calibration_progress: Optional[float] = None,
    ) -> None:
        if raw is None:
            canvas = self._render_offline_frame("CAMERA OFFLINE / DISCONNECTED", "Attempting automatic reconnect...")
        else:
            frame = (normalized if (self.show_normalized and normalized is not None) else raw).copy()
            h, w = frame.shape[:2]

            # Draw face landmarks
            if face_lms is not None:
                for idx in RIGHT_EYE + LEFT_EYE:
                    pt = _lm_xy(face_lms, idx, w, h)
                    cv2.circle(frame, (int(pt[0]), int(pt[1])), 2, (135, 255, 0), -1)
                for idx in [MOUTH_LEFT_CORNER, MOUTH_RIGHT_CORNER, MOUTH_TOP_INNER, MOUTH_BOTTOM_INNER]:
                    pt = _lm_xy(face_lms, idx, w, h)
                    cv2.circle(frame, (int(pt[0]), int(pt[1])), 2, (255, 212, 0), -1)
                for idx in HEAD_POSE_LANDMARKS:
                    pt = _lm_xy(face_lms, idx, w, h)
                    cv2.circle(frame, (int(pt[0]), int(pt[1])), 3, (0, 212, 255), -1)

            # Draw hand landmarks when present
            for hand in hand_lms_list:
                hlm = hand.landmark if hasattr(hand, "landmark") else hand
                color = (0, 80, 255) if features.hand_near_eye else (255, 180, 0)
                for idx in HAND_EYE_CHECK_INDICES:
                    pt = _lm_xy(hlm, idx, w, h)
                    cv2.circle(frame, (int(pt[0]), int(pt[1])), 4, color, -1)

            # Top HUD banner
            overlay = frame.copy()
            cv2.rectangle(overlay, (0, 0), (w, 42), (10, 14, 28), -1)
            frame = cv2.addWeighted(overlay, 0.72, frame, 0.28, 0)

            state_colors = {
                "NO_DRIVER": (160, 175, 190),
                "SAFE": (135, 255, 0),
                "CAUTION": (11, 158, 245),
                "WARNING": (22, 115, 249),
                "CRITICAL": (68, 68, 239),
                "DEGRADED": (0, 165, 255),
            }
            sc = state_colors.get(risk_state, (255, 255, 255))
            cv2.putText(frame, f"{risk_state} | {control_mode}", (12, 27),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.62, sc, 2, cv2.LINE_AA)
            cv2.putText(frame, f"SCORE: {fatigue_score:.0f}", (w - 145, 27),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.62, sc, 2, cv2.LINE_AA)

            # Bottom metric strip
            overlay2 = frame.copy()
            cv2.rectangle(overlay2, (0, h - 32), (w, h), (10, 14, 28), -1)
            frame = cv2.addWeighted(overlay2, 0.70, frame, 0.30, 0)
            q_str = quality.reason if (quality and not quality.is_usable) else f"EAR:{features.ear:.2f} MAR:{features.mar:.2f} P:{features.pitch:.0f} Y:{features.yaw:.0f}"
            cv2.putText(frame, q_str, (12, h - 10),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.48, (220, 235, 250), 1, cv2.LINE_AA)

            if calibration_progress is not None:
                bar_w = int((w - 40) * max(0.0, min(1.0, calibration_progress)))
                cv2.rectangle(frame, (20, 52), (w - 20, 74), (20, 30, 50), -1)
                cv2.rectangle(frame, (20, 52), (20 + bar_w, 74), (255, 212, 0), -1)
                cv2.putText(frame, f"CALIBRATING BASELINE... {int(calibration_progress * 100)}%",
                            (28, 68), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (10, 15, 25), 2, cv2.LINE_AA)

            canvas = frame

        ok, buf = cv2.imencode(".jpg", canvas, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
        if ok:
            with self._frame_lock:
                self._latest_jpeg = buf.tobytes()

    def _render_offline_frame(self, title: str, subtitle: str) -> np.ndarray:
        frame = np.zeros((360, 640, 3), dtype=np.uint8)
        frame[:] = (16, 12, 8)
        cv2.putText(frame, title, (70, 170), cv2.FONT_HERSHEY_SIMPLEX, 0.85, (68, 68, 239), 2, cv2.LINE_AA)
        cv2.putText(frame, subtitle, (130, 210), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (180, 200, 220), 1, cv2.LINE_AA)
        return frame

    def get_latest_jpeg(self) -> bytes:
        with self._frame_lock:
            if self._latest_jpeg is not None:
                return self._latest_jpeg
        offline = self._render_offline_frame("INITIALIZING CAMERA...", "Waiting for video stream")
        _, buf = cv2.imencode(".jpg", offline)
        return buf.tobytes()

    def release(self) -> None:
        if self.cap is not None:
            try:
                self.cap.release()
            except Exception:
                pass
        if self.face_mesh is not None:
            self.face_mesh.close()
        if self.hands is not None:
            self.hands.close()
