"""
face_tracker.py
---------------
Wraps DroidCam capture + lighting normalization + MediaPipe Face Mesh into one
class. This is what main.py calls every frame.

DroidCam setup note: run DroidCam Client, note the port it gives you, and open
it as a normal cv2.VideoCapture. If DroidCam exposes itself as a regular USB
webcam device on your OS, cv2.VideoCapture(0) or (1) will find it - check
`ls /dev/video*` on Linux or Device Manager on Windows to find its index.
"""

import cv2
import mediapipe as mp
from preprocessing import LightingNormalizer


class FaceTracker:
    def __init__(self, camera_index: int = 0, max_num_faces: int = 1):
        self.cap = cv2.VideoCapture(camera_index)
        if not self.cap.isOpened():
            raise RuntimeError(
                f"Could not open camera index {camera_index}. "
                "If using DroidCam, confirm the client is running and check the correct index."
            )

        self.normalizer = LightingNormalizer()

        self.mp_face_mesh = mp.solutions.face_mesh
        self.face_mesh = self.mp_face_mesh.FaceMesh(
            max_num_faces=max_num_faces,
            refine_landmarks=True,   # adds iris landmarks - helps eye-state accuracy
            min_detection_confidence=0.5,
            min_tracking_confidence=0.5,
        )

    def read(self):
        """
        Returns (raw_frame, normalized_frame, landmarks_or_None, quality).
        landmarks_or_None is the .landmark list ready for features.extract_features().
        """
        ok, frame = self.cap.read()
        if not ok:
            return None, None, None, None

        quality = self.normalizer.assess_quality(frame)
        normalized = self.normalizer.normalize(frame) if quality.is_usable else frame

        rgb = cv2.cvtColor(normalized, cv2.COLOR_BGR2RGB)
        results = self.face_mesh.process(rgb)

        landmarks = None
        if results.multi_face_landmarks:
            landmarks = results.multi_face_landmarks[0].landmark

        return frame, normalized, landmarks, quality

    def release(self):
        self.cap.release()
        self.face_mesh.close()


if __name__ == "__main__":
    # This will only succeed if a camera is actually attached - not runnable in
    # this sandbox, but this is exactly what you'll run on your laptop with
    # DroidCam active. Left here as the real entry point for that test.
    tracker = FaceTracker(camera_index=0)
    print("Camera opened. Press Ctrl+C to stop.")
    try:
        while True:
            raw, normalized, landmarks, quality = tracker.read()
            if raw is None:
                print("Frame grab failed.")
                break
            status = "FACE OK" if landmarks else "NO FACE"
            print(f"brightness={quality.mean_brightness:.0f} blur={quality.blur_score:.0f} usable={quality.is_usable} -> {status}")
    except KeyboardInterrupt:
        pass
    finally:
        tracker.release()
