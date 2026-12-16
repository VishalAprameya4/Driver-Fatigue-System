"""
features.py
-----------
Turns raw MediaPipe Face Mesh landmarks into the three signals the decision
engine cares about: EAR (eye closure), MAR (mouth opening / yawn), and head
pose (yaw/pitch/roll).

Landmark indices below refer to MediaPipe's 468-point face mesh (478 with
refine_landmarks=True for iris). These are the standard index sets used across
most EAR/MAR/head-pose implementations.
"""

from dataclasses import dataclass
import numpy as np
import cv2

# ---- Eye landmark indices (6-point EAR model, dlib-style) ----
RIGHT_EYE = [33, 160, 158, 133, 153, 144]   # p1 corner, p2, p3, p4 corner, p5, p6
LEFT_EYE = [362, 385, 387, 263, 373, 380]

# ---- Mouth landmarks for MAR ----
MOUTH_LEFT_CORNER = 61
MOUTH_RIGHT_CORNER = 291
MOUTH_TOP_INNER = 13
MOUTH_BOTTOM_INNER = 14

# ---- Head pose reference points (2D indices + matching approximate 3D model, mm) ----
# Order: nose tip, chin, left eye outer corner, right eye outer corner, left mouth corner, right mouth corner
HEAD_POSE_LANDMARKS = [1, 152, 33, 263, 61, 291]
HEAD_POSE_MODEL_3D = np.array([
    (0.0, 0.0, 0.0),        # nose tip
    (0.0, -63.6, -12.5),    # chin
    (-43.3, 32.7, -26.0),   # left eye outer corner
    (43.3, 32.7, -26.0),    # right eye outer corner
    (-28.9, -28.9, -24.1),  # left mouth corner
    (28.9, -28.9, -24.1),   # right mouth corner
], dtype=np.float64)


@dataclass
class FaceFeatures:
    ear: float              # 0 (closed) .. ~0.35 (open), varies by person
    mar: float               # higher = mouth more open
    yaw: float               # degrees, + = turned toward one side
    pitch: float             # degrees, + = looking down
    roll: float               # degrees, head tilt
    valid: bool = True


def _dist(a, b):
    return float(np.linalg.norm(np.array(a) - np.array(b)))


def _landmark_xy(landmarks, idx, frame_w, frame_h):
    lm = landmarks[idx]
    return (lm.x * frame_w, lm.y * frame_h)


def compute_ear(landmarks, eye_indices, frame_w, frame_h) -> float:
    p1, p2, p3, p4, p5, p6 = [_landmark_xy(landmarks, i, frame_w, frame_h) for i in eye_indices]
    vertical = _dist(p2, p6) + _dist(p3, p5)
    horizontal = 2.0 * _dist(p1, p4)
    if horizontal < 1e-6:
        return 0.0
    return vertical / horizontal


def compute_mar(landmarks, frame_w, frame_h) -> float:
    top = _landmark_xy(landmarks, MOUTH_TOP_INNER, frame_w, frame_h)
    bottom = _landmark_xy(landmarks, MOUTH_BOTTOM_INNER, frame_w, frame_h)
    left = _landmark_xy(landmarks, MOUTH_LEFT_CORNER, frame_w, frame_h)
    right = _landmark_xy(landmarks, MOUTH_RIGHT_CORNER, frame_w, frame_h)
    horizontal = _dist(left, right)
    if horizontal < 1e-6:
        return 0.0
    return _dist(top, bottom) / horizontal


def compute_head_pose(landmarks, frame_w, frame_h):
    """
    Returns (yaw, pitch, roll) in degrees using solvePnP against a generic
    3D face model. Camera intrinsics are approximated from frame size since
    we don't have a calibrated phone-camera matrix (good enough for relative
    angle tracking, which is all the decision engine needs).
    """
    image_points = np.array(
        [_landmark_xy(landmarks, i, frame_w, frame_h) for i in HEAD_POSE_LANDMARKS],
        dtype=np.float64,
    )

    focal_length = frame_w
    center = (frame_w / 2, frame_h / 2)
    camera_matrix = np.array([
        [focal_length, 0, center[0]],
        [0, focal_length, center[1]],
        [0, 0, 1],
    ], dtype=np.float64)
    dist_coeffs = np.zeros((4, 1))  # assume no lens distortion

    success, rotation_vec, _ = cv2.solvePnP(
        HEAD_POSE_MODEL_3D, image_points, camera_matrix, dist_coeffs,
        flags=cv2.SOLVEPNP_ITERATIVE,
    )
    if not success:
        return 0.0, 0.0, 0.0

    rotation_mat, _ = cv2.Rodrigues(rotation_vec)
    sy = np.sqrt(rotation_mat[0, 0] ** 2 + rotation_mat[1, 0] ** 2)
    singular = sy < 1e-6

    if not singular:
        pitch = np.arctan2(rotation_mat[2, 1], rotation_mat[2, 2])
        yaw = np.arctan2(-rotation_mat[2, 0], sy)
        roll = np.arctan2(rotation_mat[1, 0], rotation_mat[0, 0])
    else:
        pitch = np.arctan2(-rotation_mat[1, 2], rotation_mat[1, 1])
        yaw = np.arctan2(-rotation_mat[2, 0], sy)
        roll = 0.0

    return np.degrees(yaw), np.degrees(pitch), np.degrees(roll)


def extract_features(face_landmarks, frame_w, frame_h) -> FaceFeatures:
    """
    face_landmarks: the .landmark list from a single MediaPipe FaceMesh result
    (i.e. results.multi_face_landmarks[0].landmark)
    """
    if face_landmarks is None:
        return FaceFeatures(ear=0.0, mar=0.0, yaw=0.0, pitch=0.0, roll=0.0, valid=False)

    right_ear = compute_ear(face_landmarks, RIGHT_EYE, frame_w, frame_h)
    left_ear = compute_ear(face_landmarks, LEFT_EYE, frame_w, frame_h)
    ear = (right_ear + left_ear) / 2.0

    mar = compute_mar(face_landmarks, frame_w, frame_h)
    yaw, pitch, roll = compute_head_pose(face_landmarks, frame_w, frame_h)

    return FaceFeatures(ear=ear, mar=mar, yaw=yaw, pitch=pitch, roll=roll, valid=True)


if __name__ == "__main__":
    # Self-test with a synthetic "landmark list" standing in for a MediaPipe result,
    # so we can sanity check the math without needing an actual camera frame.
    class FakeLandmark:
        def __init__(self, x, y):
            self.x, self.y, self.z = x, y, 0.0

    # Build a fake 468-point list; only the indices we use need to be meaningful.
    fake = [FakeLandmark(0.5, 0.5) for _ in range(478)]

    # Simulate an OPEN right eye: horizontal corners far apart, vertical pairs far apart.
    fake[33] = FakeLandmark(0.30, 0.40)   # p1 left corner
    fake[160] = FakeLandmark(0.32, 0.35)  # p2
    fake[158] = FakeLandmark(0.34, 0.35)  # p3
    fake[133] = FakeLandmark(0.38, 0.40)  # p4 right corner
    fake[153] = FakeLandmark(0.34, 0.45)  # p5
    fake[144] = FakeLandmark(0.32, 0.45)  # p6

    ear_open = compute_ear(fake, RIGHT_EYE, frame_w=640, frame_h=480)

    # Simulate a CLOSED right eye: vertical pairs collapse toward each other.
    fake[160] = FakeLandmark(0.32, 0.398)
    fake[158] = FakeLandmark(0.34, 0.398)
    fake[153] = FakeLandmark(0.34, 0.402)
    fake[144] = FakeLandmark(0.32, 0.402)
    ear_closed = compute_ear(fake, RIGHT_EYE, frame_w=640, frame_h=480)

    print(f"EAR open eye:   {ear_open:.3f}")
    print(f"EAR closed eye: {ear_closed:.3f}")
    assert ear_open > ear_closed, "EAR should drop when eye closes"
    print("EAR sanity check passed: open > closed")
