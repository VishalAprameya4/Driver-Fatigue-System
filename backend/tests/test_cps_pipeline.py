"""
Comprehensive unit and closed-loop integration tests for the SEE CPS backend.
Run from backend/:
    pytest -v tests/test_cps_pipeline.py
"""

from pathlib import Path
import sys
import types
from unittest.mock import MagicMock, patch
import cv2
import numpy as np

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from blackbox import BlackBoxRecorder
from calibration import DriverCalibrator
from emergency import EmergencyManager, SosState
from fusion import DriverRiskState, FusionEngine, FusionInputs
from hardware_serial import HardwareSerialManager
from preprocessing import LightingNormalizer
from recovery import RecoveryManager, RecoveryPhase
from temporal import TemporalAnalyzer
from vehicle_sim import ControlMode, HighwayVehicleSimulator
from vision import (
    HEAD_POSE_MODEL_3D,
    compute_ear,
    compute_head_pose,
    detect_hand_near_eye,
)


class FakeLM:
    def __init__(self, x: float, y: float):
        self.x = x
        self.y = y
        self.z = 0.0


def test_arduino_uno_serial_parsing_and_steering():
    mgr = HardwareSerialManager(deadzone_deg=3.0, max_steer_deg=35.0, ema_alpha=1.0)
    mgr._conn = MagicMock()
    t0 = 1000.0
    # Neutral level IMU (az = +1g = 16384)
    mgr.ingest_line("TEL,1,1,1,0,0,16384,0,0,0,0,1", now=t0)
    tel = mgr.get_telemetry(now=t0 + 0.02)
    assert tel.uno_connected is True
    assert tel.ir_present is True
    assert tel.mpu_healthy is True
    assert abs(tel.steering_input) < 0.05

    # Simulate physical right tilt (~25 deg roll: ay = sin(25)*16384, az = cos(25)*16384)
    ay = int(np.sin(np.radians(25.0)) * 16384)
    az = int(np.cos(np.radians(25.0)) * 16384)
    for i in range(1, 30):
        mgr.ingest_line(f"TEL,{i+1},1,1,0,{ay},{az},0,0,0,0,1", now=t0 + i * 0.05)
    tel_right = mgr.get_telemetry(now=t0 + 1.5)
    assert tel_right.steering_input > 0.35

    # MPU6050 I2C fault flag -> mpu_healthy False
    mgr.ingest_line("TEL,40,1,0,0,0,0,0,0,0,0,1", now=t0 + 2.0)
    assert mgr.get_telemetry(now=t0 + 2.01).mpu_healthy is False

    # PING / PONG latency calculation
    mgr._pending_pings["42"] = t0 + 2.1
    mgr.ingest_line("PONG:42", now=t0 + 2.118)
    assert abs(mgr.get_telemetry(now=t0 + 2.12).serial_rtt_ms - 18.0) < 0.5

    # Serial watchdog timeout after 2.0s silence
    assert mgr.get_telemetry(now=t0 + 4.5).uno_connected is False


def test_head_pose_orientation_ear_and_eye_rub():
    w, h = 640, 480
    K = np.array([[w, 0, w / 2], [0, w, h / 2], [0, 0, 1]], dtype=np.float64)

    # Project neutral face + 20 deg downward nod
    for deg_x, expected_pitch in [(0.0, 0.0), (20.0, 20.0)]:
        R, _ = cv2.Rodrigues(np.array([np.radians(deg_x), 0.0, 0.0]))
        pts3 = (R @ HEAD_POSE_MODEL_3D.T).T + np.array([0.0, 0.0, 500.0])
        img = (K @ pts3.T).T
        img = img[:, :2] / img[:, 2:3]
        lms = [FakeLM(0.5, 0.5) for _ in range(478)]
        for idx, (px, py) in zip([1, 152, 33, 263, 61, 291], img):
            lms[idx] = FakeLM(float(px / w), float(py / h))
        yaw, pitch, roll = compute_head_pose(lms, w, h)
        assert abs(pitch - expected_pitch) < 1.5
        assert abs(yaw) < 1.5
        assert abs(roll) < 1.5

    # EAR open vs closed + hand near eye
    lms = [FakeLM(0.5, 0.5) for _ in range(478)]
    lms[33] = FakeLM(0.35, 0.40)
    lms[133] = FakeLM(0.42, 0.40)
    lms[159] = FakeLM(0.385, 0.385)
    lms[145] = FakeLM(0.385, 0.415)
    lms[362] = FakeLM(0.58, 0.40)
    lms[263] = FakeLM(0.65, 0.40)
    lms[386] = FakeLM(0.615, 0.385)
    lms[374] = FakeLM(0.615, 0.415)
    lms[160] = FakeLM(0.37, 0.38)
    lms[158] = FakeLM(0.40, 0.38)
    lms[153] = FakeLM(0.40, 0.42)
    lms[144] = FakeLM(0.37, 0.42)
    ear_open = compute_ear(lms, [33, 160, 158, 133, 153, 144], w, h)
    assert ear_open > 0.3

    hand = [FakeLM(0.1, 0.9) for _ in range(21)]
    hand[8] = FakeLM(0.39, 0.40)  # index tip right over right eye
    assert detect_hand_near_eye(lms, [hand], w, h) is True


def test_calibration_and_temporal_dropout_hold():
    cal = DriverCalibrator(duration_s=2.0)
    t0 = 100.0
    cal.start(ts=t0)
    for i in range(20):
        # Include 2 blink frames (low EAR) to verify median uses open-eye top 75%
        ear = 0.12 if i in (5, 6) else 0.31
        res = cal.step(ear=ear, mar=0.14, yaw=1.0, pitch=2.0, roll=0.5, face_valid=True, ts=t0 + i * 0.11)
    assert res is not None and res.calibrated is True
    assert 0.21 <= res.ear_closed_threshold <= 0.24

    temporal = TemporalAnalyzer(ear_closed_threshold=res.ear_closed_threshold)
    # Build up closure
    s = None
    for i in range(8):
        s = temporal.update(ear=0.10, mar=0.14, yaw=1.0, pitch=2.0, roll=0.5, hand_near_eye=False, face_valid=True, ts=t0 + 5 + i * 0.1)
    assert s.is_microsleep is True
    assert s.perclos == 100.0

    # Brief single-frame blur dropout (<1.5s) should NOT zero out PERCLOS
    s_drop = temporal.update(ear=0.0, mar=0.0, yaw=0.0, pitch=0.0, roll=0.0, hand_near_eye=False, face_valid=False, ts=t0 + 5.9)
    assert s_drop.perclos > 50.0


def test_fusion_fault_tolerance_and_ir_consensus():
    engine = FusionEngine(camera_fault_timeout_s=2.0)
    t0 = 200.0
    # IR says absent (0), camera clearly sees valid awake face -> IR fault flagged, stays SAFE
    for dt in [0.0, 1.0, 2.2]:
        res = engine.evaluate(
            FusionInputs(
                perclos=2.0, avg_blink_duration_ms=140.0, is_eyes_closed=False, eye_closed_duration_s=0.0,
                is_microsleep=False, is_yawning=False, yawn_count_window=0, is_eye_rubbing=False,
                eye_rub_count_window=0, is_looking_away=False, is_drowsy_head_nod=False,
                is_side_head_tilt=False, face_valid=True, face_lost_duration_s=0.0,
                camera_open=True, camera_usable=True, camera_fault_reason="ok",
                ir_present=False, uno_connected=True, uno_ever_connected=True,
                mpu_healthy=True, mpu_wobble_score=5.0, questionnaire_risk=10.0,
            ),
            ts=t0 + dt,
        )
    assert res.ir_fault is True
    assert res.driver_present is True
    assert res.state == DriverRiskState.SAFE

    # Camera covered for > 2.0s -> DEGRADED (never SAFE)
    for dt in [3.0, 4.0, 5.2]:
        res_cam = engine.evaluate(
            FusionInputs(
                perclos=2.0, avg_blink_duration_ms=140.0, is_eyes_closed=False, eye_closed_duration_s=0.0,
                is_microsleep=False, is_yawning=False, yawn_count_window=0, is_eye_rubbing=False,
                eye_rub_count_window=0, is_looking_away=False, is_drowsy_head_nod=False,
                is_side_head_tilt=False, face_valid=False, face_lost_duration_s=dt - 2.5,
                camera_open=True, camera_usable=False, camera_fault_reason="Camera obstructed / too dark",
                ir_present=True, uno_connected=True, uno_ever_connected=True,
                mpu_healthy=True, mpu_wobble_score=5.0, questionnaire_risk=10.0,
            ),
            ts=t0 + dt,
        )
    assert res_cam.camera_fault is True
    assert res_cam.state == DriverRiskState.DEGRADED


def test_closed_loop_safe_parking_recovery_and_emergency():
    sim = HighwayVehicleSimulator()
    recovery = RecoveryManager(required_alert_s=4.0)
    emergency = EmergencyManager(
        unresponsive_trigger_s=4.0,
        countdown_s=5.0,
        telegram_bot_token="fake_token",
        telegram_chat_id="12345",
        twilio_account_sid="AC_fake",
        twilio_auth_token="auth_fake",
        twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222",
    )

    t = 500.0
    dt = 0.05

    # 1. Spawn a right-lane blocker first and confirm physical steering works in SAFE
    sim.spawn_scenario("right_lane_blocker")
    v = sim.step(dt, DriverRiskState.SAFE, physical_steer=0.4, persistent_critical_s=0.0, intervention_latched=False, allow_manual_release=False)
    assert v.control_mode == ControlMode.MANUAL.value
    assert v.x_m > 0.0

    # Reset ego to center lane & place blocker right beside ego in lane 2
    sim.reset()
    sim.spawn_scenario("right_lane_blocker")

    # 2. Persistent CRITICAL -> Safe-Park scans, waits if blocked, merges to shoulder (x=7.4), stops at 0 km/h
    saw_scan_or_merge = False
    for step in range(400):
        t += dt
        rec = recovery.update(
            DriverRiskState.CRITICAL, face_valid=True, is_eyes_closed=True, is_microsleep=True,
            is_yawning=False, is_drowsy_head_nod=True, rel_yaw_deg=0.0, parked_safely=sim.parked_safely, ts=t
        )
        v = sim.step(
            dt, DriverRiskState.CRITICAL, physical_steer=-0.8, persistent_critical_s=2.5 + step * dt,
            intervention_latched=rec.intervention_latched, allow_manual_release=rec.manual_release_pulse
        )
        if v.control_mode in (ControlMode.SAFE_PARK_SCAN.value, ControlMode.SAFE_PARK_MERGE.value):
            saw_scan_or_merge = True
        sos = emergency.step(
            persistent_critical_s=2.5 + step * dt, parked_safely=v.parked_safely,
            driver_responsive=False, fatigue_score=95.0, vehicle_speed_kmh=v.speed_kmh, ts=t
        )
    assert saw_scan_or_merge is True
    assert v.parked_safely is True
    assert v.control_mode == ControlMode.PARKED_SAFE.value
    assert v.speed_kmh == 0.0
    assert v.hazard_lights is True
    assert abs(v.x_m - 7.4) < 0.35

    # Verify SOS countdown -> DISPATCHED with mocked Telegram & Twilio HTTP calls
    with patch("emergency.requests.post") as mock_post:
        mock_post.return_value = MagicMock(ok=True, status_code=200)
        # Step through countdown
        for _ in range(130):
            t += dt
            sos = emergency.step(
                persistent_critical_s=15.0, parked_safely=True, driver_responsive=False,
                fatigue_score=96.0, vehicle_speed_kmh=0.0, ts=t
            )
        assert sos.state == SosState.DISPATCHED.value
        assert sos.simulated_112_status == "SIMULATED_112_DISPATCHED"

    # 3. Driver opens eyes briefly (0.5s) -> MUST NOT restore manual control
    for _ in range(10):
        t += dt
        rec = recovery.update(
            DriverRiskState.SAFE, face_valid=True, is_eyes_closed=False, is_microsleep=False,
            is_yawning=False, is_drowsy_head_nod=False, rel_yaw_deg=0.0, parked_safely=sim.parked_safely, ts=t
        )
    assert rec.phase == RecoveryPhase.VERIFYING_ALERTNESS.value
    assert rec.can_acknowledge is False
    ok_early, _ = recovery.acknowledge()
    assert ok_early is False

    # 4. Driver sustains alertness for 4.0s -> AWAITING_ACK -> explicit acknowledge restores MANUAL
    for _ in range(85):
        t += dt
        rec = recovery.update(
            DriverRiskState.SAFE, face_valid=True, is_eyes_closed=False, is_microsleep=False,
            is_yawning=False, is_drowsy_head_nod=False, rel_yaw_deg=0.0, parked_safely=sim.parked_safely, ts=t
        )
    assert rec.phase == RecoveryPhase.AWAITING_ACK.value
    assert rec.can_acknowledge is True

    ok_ack, _ = recovery.acknowledge()
    assert ok_ack is True
    rec_after = recovery.update(
        DriverRiskState.SAFE, face_valid=True, is_eyes_closed=False, is_microsleep=False,
        is_yawning=False, is_drowsy_head_nod=False, rel_yaw_deg=0.0, parked_safely=sim.parked_safely, ts=t + dt
    )
    v_after = sim.step(
        dt, DriverRiskState.SAFE, physical_steer=0.0, persistent_critical_s=0.0,
        intervention_latched=rec_after.intervention_latched, allow_manual_release=rec_after.manual_release_pulse
    )
    assert v_after.control_mode == ControlMode.MANUAL.value


def test_blackbox_recording_and_export(tmp_path):
    bb = BlackBoxRecorder(logs_dir=tmp_path, sample_interval_s=0.0)
    sample_payload = {
        "timestamp": 1700000000.0,
        "driver_state": "SAFE",
        "fatigue_score": 12.0,
        "metrics": {
            "ear": 0.30, "mar": 0.14, "perclos": 2.0, "blink_rate": 14,
            "blink_duration_ms": 140.0, "yawn_count": 0, "eye_rub_count": 0,
            "head_yaw": 0.0, "head_pitch": 1.0, "head_roll": 0.0,
        },
        "sensors": {
            "steering_input": 0.0, "mpu_roll_deg": 0.2, "ir_present": True,
            "camera_fault": False, "serial_fault": False, "mpu_fault": False, "ir_fault": False,
        },
        "vehicle": {"control_mode": "MANUAL", "speed_kmh": 80.0, "current_lane": 1},
        "emergency": {"state": "IDLE"},
        "recovery": {"phase": "NONE", "manual_release_pulse": False},
        "latency": {"cv_ms": 18.0, "serial_rtt_ms": 7.5},
    }
    bb.record_tick(sample_payload)
    csv_out = bb.export_csv()
    json_out = bb.export_json({"microsleep_count_session": 0, "yawn_count_window": 0, "eye_rub_count_window": 0})
    assert "risk_state" in csv_out
    assert "MANUAL" in csv_out
    assert '"summary"' in json_out


def test_fastapi_endpoints_and_websocket():
    from fastapi.testclient import TestClient
    import server

    server.orchestrator.start_hardware = False
    with TestClient(server.app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        cmd_r = client.post("/api/command", json={"action": "set_questionnaire", "kss": 7, "hours_slept": 4.5})
        assert cmd_r.status_code == 200
        assert cmd_r.json()["risk"] > 50.0

        sum_r = client.get("/api/trip/summary")
        assert sum_r.status_code == 200

        exp_r = client.get("/api/trip/export?format=csv")
        assert exp_r.status_code == 200
        assert "risk_state" in exp_r.text

        with client.websocket_connect("/ws/telemetry") as ws:
            msg = ws.receive_json()
            assert "driver_state" in msg
            assert "vehicle" in msg
            assert "sensors" in msg

        # Verify all new dashboard action endpoints
        assert client.get("/api/emergency/config").status_code == 200
        assert client.post("/api/command", json={"action": "set_virtual_driver", "enabled": True}).json()["virtual_driver_mode"] is True
        assert client.post("/api/command", json={"action": "set_demo_sleep", "enabled": True}).json()["demo_sleep_override"] is True
        assert client.post("/api/command", json={"action": "spawn_traffic_scenario", "scenario": "slow_ahead"}).json()["ok"] is True
        assert client.post("/api/command", json={"action": "test_emergency_alert"}).json()["ok"] is True
        assert client.post("/api/command", json={"action": "cancel_sos"}).json()["ok"] is True
        assert client.post("/api/command", json={"action": "reset_calibration"}).json()["ok"] is True
        reset_res = client.post("/api/command", json={"action": "reset_trip"}).json()
        assert reset_res["ok"] is True
        assert server.orchestrator.demo_sleep_override is False
        assert server.orchestrator.questionnaire_kss == 3
