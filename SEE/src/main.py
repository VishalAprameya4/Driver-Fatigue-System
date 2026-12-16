"""
main.py
-------
The full loop: camera -> preprocessing -> Face Mesh -> EAR/MAR/head pose ->
temporal pattern analysis -> fusion decision engine -> JSON for the dashboard
-> command to ESP32 over serial.

Run this on your laptop with DroidCam active. The IR/MPU serial reading and
the ESP32 command-sending are stubbed as clearly marked hooks - wire them to
your existing tested serial protocol (SAFE/WARN/CRIT).
"""

import json
import time
import argparse
import cv2

from face_tracker import FaceTracker
from features import extract_features
from temporal import TemporalAnalyzer
from fusion import FusionEngine, FusionInputs, DriverState
from visualization import draw_landmarks, draw_overlay_panel

JSON_OUTPUT_PATH = "dashboard_state.json"


# ---------------------------------------------------------------------------
# STUBS - replace these with your existing, already-tested ESP32 serial code.
# ---------------------------------------------------------------------------
def read_ir_mpu_from_serial():
    """
    Replace with your existing pyserial read of the ESP32's continuous
    IR/MPU status lines. Must return (ir_driver_present: bool, mpu_wobble_score: float 0-100).
    """
    return True, 10.0  # placeholder: driver present, low wobble


def send_state_to_esp32(state: DriverState):
    """
    Replace with your existing pyserial write of SAFE / WARN / CRIT.
    """
    command = {"SAFE": "SAFE", "WARNING": "WARN", "CRITICAL": "CRIT"}[state.value]
    # serial_conn.write(command.encode())
    pass


def get_questionnaire_risk_score():
    """
    Replace with the value collected once at trip start from the dashboard's
    pre-drive questionnaire (e.g. hours slept, self-rated alertness -> 0-100 risk).
    """
    return 20.0  # placeholder


# ---------------------------------------------------------------------------

def write_dashboard_json(payload: dict, path: str = JSON_OUTPUT_PATH):
    import numpy as np

    def convert(obj):
        if isinstance(obj, dict):
            return {k: convert(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [convert(v) for v in obj]
        if isinstance(obj, np.bool_):
            return bool(obj)
        if isinstance(obj, np.integer):
            return int(obj)
        if isinstance(obj, np.floating):
            return float(obj)
        return obj

    with open(path, "w") as f:
        json.dump(convert(payload), f, indent=2)


def run(camera_index: int = 0, headless_test: bool = False, show_window: bool = True):
    tracker = FaceTracker(camera_index=camera_index)
    analyzer = TemporalAnalyzer()
    engine = FusionEngine()
    questionnaire_risk = get_questionnaire_risk_score()

    trip_start = time.time()
    alert_history = []
    show_normalized = False  # toggle with 'n' to see the lighting-corrected frame instead

    try:
        while True:
            raw, normalized, landmarks, quality = tracker.read()
            if raw is None:
                print("Frame grab failed - check camera connection / DroidCam.")
                break

            frame_h, frame_w = raw.shape[:2]
            face_valid = landmarks is not None and quality.is_usable

            features = extract_features(landmarks, frame_w, frame_h) if face_valid else extract_features(None, 0, 0)
            temporal_state = analyzer.update(
                ear=features.ear, mar=features.mar, yaw=features.yaw, pitch=features.pitch,
                face_valid=face_valid,
            )

            ir_present, mpu_score = read_ir_mpu_from_serial()

            fusion_inputs = FusionInputs(
                perclos=temporal_state.perclos,
                is_microsleep=temporal_state.is_microsleep,
                is_yawning=temporal_state.is_yawning,
                yawn_count_window=temporal_state.yawn_count_window,
                is_looking_away=temporal_state.is_looking_away,
                is_drowsy_head_nod=temporal_state.is_drowsy_head_nod,
                ir_driver_present=ir_present,
                mpu_wobble_score=mpu_score,
                questionnaire_risk=questionnaire_risk,
            )
            result = engine.evaluate(fusion_inputs)

            send_state_to_esp32(result.state)

            if result.state != DriverState.SAFE:
                alert_history.append({
                    "timestamp": time.time(),
                    "state": result.state.value,
                    "factors": result.contributing_factors,
                })

            payload = {
                "timestamp": time.time(),
                "frame_quality": {
                    "brightness": quality.mean_brightness,
                    "blur_score": quality.blur_score,
                    "usable": quality.is_usable,
                },
                "features": {
                    "ear": round(features.ear, 3),
                    "mar": round(features.mar, 3),
                    "yaw": round(features.yaw, 1),
                    "pitch": round(features.pitch, 1),
                    "roll": round(features.roll, 1),
                },
                "temporal": {
                    "perclos": round(temporal_state.perclos, 1),
                    "blink_rate_per_min": temporal_state.blink_rate_per_min,
                    "is_microsleep": temporal_state.is_microsleep,
                    "is_yawning": temporal_state.is_yawning,
                    "yawn_count_10min": temporal_state.yawn_count_window,
                    "is_looking_away": temporal_state.is_looking_away,
                    "is_drowsy_head_nod": temporal_state.is_drowsy_head_nod,
                },
                "ir_presence": ir_present,
                "mpu_wobble_score": mpu_score,
                "fatigue_score": round(result.score, 1),
                "state": result.state.value,
                "contributing_factors": result.contributing_factors,
                "trip_duration_s": round(time.time() - trip_start, 1),
                "alert_history": alert_history[-50:],  # keep JSON small; last 50 alerts
            }
            write_dashboard_json(payload)

            if show_window:
                base = normalized if show_normalized else raw
                display_frame = base.copy()
                display_frame = draw_landmarks(display_frame, landmarks, frame_w, frame_h)
                display_frame = draw_overlay_panel(
                    display_frame, features, temporal_state, result, quality, face_valid
                )
                hint = "'q'/ESC quit  |  'n' toggle normalized view (currently: %s)" % (
                    "ON" if show_normalized else "OFF"
                )
                cv2.putText(display_frame, hint, (10, frame_h - 10),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1, cv2.LINE_AA)
                cv2.imshow("Driver Fatigue Monitor", display_frame)

                key = cv2.waitKey(1) & 0xFF
                if key == ord('q') or key == 27:  # ESC
                    break
                elif key == ord('n'):
                    show_normalized = not show_normalized

            if headless_test:
                print(json.dumps(payload, indent=2))
                break

    finally:
        tracker.release()
        if show_window:
            cv2.destroyAllWindows()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--camera-index", type=int, default=0)
    parser.add_argument("--headless-test", action="store_true",
                         help="Run ONE iteration, print JSON, no window. For quick debugging.")
    parser.add_argument("--no-window", action="store_true",
                         help="Run continuously (writing JSON every frame) without opening a display window.")
    args = parser.parse_args()
    run(
        camera_index=args.camera_index,
        headless_test=args.headless_test,
        show_window=not (args.headless_test or args.no_window),
    )