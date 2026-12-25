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
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from blackbox import BlackBoxRecorder
from calibration import DriverCalibrator
from emergency import EmergencyManager, SosState
from exotel_voice import ExotelVoice, TRIAL_SMS_BODY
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


def test_sos_calls_both_recipients_and_reports_partial_failure():
    emergency = EmergencyManager(
        countdown_s=1,
        twilio_account_sid="AC_mock",
        twilio_auth_token="mock_token",
        twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222",
        driver_phone_number="+1 (555) 000-3333",
    )

    def post(url, **kwargs):
        rejected = url.endswith("/Calls.json") and kwargs["data"]["To"] == "+15550002222"
        return MagicMock(ok=not rejected, status_code=403 if rejected else 201)

    with patch("emergency.threading.Thread") as workers, patch("emergency.requests.post", side_effect=post) as mocked:
        inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                      fatigue_score=90, vehicle_speed_kmh=0)
        assert emergency.step(**inputs, ts=100).state == SosState.COUNTDOWN.value
        workers.assert_not_called()
        assert emergency.step(**inputs, ts=101).state == SosState.DISPATCHED.value
        assert workers.call_count == 3
        # Edits made after dispatch apply to the next incident.
        emergency.update_config({"driver_phone_number": "+15550004444"})
        for worker in workers.call_args_list:
            worker.kwargs["target"](*worker.kwargs["args"])
        state = emergency.step(**inputs, ts=102)

    by_destination = {
        (call.args[0].rsplit("/", 1)[-1], call.kwargs["data"]["To"]): call.kwargs["data"]
        for call in mocked.call_args_list
    }
    assert set(by_destination) == {
        ("Calls.json", "+15550002222"),
        ("Calls.json", "+15550003333"),
        ("Messages.json", "+15550002222"),
    }
    assert "has fallen asleep" in by_destination[("Calls.json", "+15550002222")]["Twiml"]
    assert "check the dashboard" in by_destination[("Calls.json", "+15550003333")]["Twiml"]
    assert state.contact_call_status == "FAILED (403)"
    assert state.driver_call_status == "REQUESTED"
    assert state.contact_sms_status == "REQUESTED"


@pytest.mark.parametrize(("driver_number", "driver_status", "voice_destinations"), [
    ("+1 (555) 000-2222", "SHARED_NUMBER", {"+15550002222"}),
    ("112", "BLOCKED_PUBLIC_NUMBER", {"+15550002222"}),
    ("+15550003333", "SENDING", {"+15550002222", "+15550003333"}),
])
def test_demo_sos_uses_test_messages_and_only_calls_valid_unique_numbers(
    driver_number, driver_status, voice_destinations
):
    emergency = EmergencyManager(
        countdown_s=1,
        twilio_account_sid="AC_mock",
        twilio_auth_token="mock_token",
        twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222",
        driver_phone_number=driver_number,
    )
    with patch("emergency.threading.Thread") as workers:
        inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                      fatigue_score=90, vehicle_speed_kmh=0)
        assert emergency.step(**inputs, ts=100, is_demo=True).incident_id.startswith("DEMO-")
        state = emergency.step(**inputs, ts=101)
    assert state.driver_call_status == driver_status
    messages = [worker.kwargs["args"][2] for worker in workers.call_args_list]
    assert {data["To"] for data in messages if "Twiml" in data} == voice_destinations
    assert all("test" in (data.get("Twiml") or data["Body"]).lower() for data in messages)
    assert not emergency.send_test_alert()["ok"]


def test_sos_config_masks_both_numbers_and_rejects_invalid_updates():
    emergency = EmergencyManager(
        twilio_account_sid="AC_mock",
        twilio_auth_token="mock_token",
        twilio_from_number="+15550001111",
    )
    emergency.update_config({"emergency_contact_number": "+15550002222", "driver_phone_number": "+15550003333"})
    with pytest.raises(ValueError):
        emergency.update_config({"driver_phone_number": "999", "emergency_contact_name": "Changed"})
    safe = emergency.get_config_safe()
    assert safe["driver_phone_masked"].endswith("3333")
    assert safe["emergency_contact_masked"].endswith("2222")
    assert safe["driver_call_configured"] and safe["contact_call_configured"]
    assert safe["emergency_contact_name"] != "Changed"
    assert "mock_token" not in str(safe)
    emergency.update_config({"driver_phone_number": None})
    assert not emergency.get_config_safe()["driver_call_configured"]


@pytest.mark.parametrize(("is_test", "flow_id", "region", "api_host"), [
    (False, "100", "mumbai", "api.in.exotel.com"),
    (True, "200", "singapore", "api.exotel.com"),
])
def test_exotel_requests_two_calls_with_the_selected_greeting(is_test, flow_id, region, api_host):
    emergency = EmergencyManager(
        countdown_s=1,
        voice_provider="exotel",
        exotel=ExotelVoice("mock-account", "mock-key", "mock-token", "02255550101", region, "100", "200"),
        twilio_account_sid="AC_mock",
        twilio_auth_token="never-used",
        twilio_from_number="+15550001111",
        emergency_contact_number="+919000000101",
        driver_phone_number="+919000000202",
    )
    inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                  fatigue_score=90, vehicle_speed_kmh=0)
    with patch("emergency.threading.Thread") as workers, patch("emergency.requests.post") as calls:
        calls.return_value = MagicMock(status_code=200)
        calls.return_value.json.return_value = {"Call": {"Sid": "mock-call"}}
        if is_test:
            assert emergency.send_test_alert()["ok"]
        else:
            emergency.step(**inputs, ts=100)
            workers.assert_not_called()
            emergency.step(**inputs, ts=101)
        assert workers.call_count == 2
        for worker in workers.call_args_list:
            worker.kwargs["target"](*worker.kwargs["args"], **worker.kwargs["kwargs"])
        state = emergency.step(**inputs, ts=102)

    assert {call.kwargs["data"]["From"] for call in calls.call_args_list} == {"+919000000101", "+919000000202"}
    for call in calls.call_args_list:
        assert call.args[0] == f"https://{api_host}/v1/Accounts/mock-account/Calls/connect.json"
        assert call.kwargs["auth"] == ("mock-key", "mock-token")
        assert call.kwargs["allow_redirects"] is False
        assert call.kwargs["data"]["CallerId"] == "02255550101"
        assert call.kwargs["data"]["CallType"] == "trans"
        assert call.kwargs["data"]["Url"].endswith(f"/exoml/start_voice/{flow_id}")
        assert "To" not in call.kwargs["data"]
    assert state.voice_provider == "exotel"
    assert state.contact_call_status == state.driver_call_status == "REQUESTED"
    assert not state.contact_sms_configured
    safe = emergency.get_config_safe()
    assert safe["exotel_ready"] and safe["exotel_test_ready"]
    assert "mock-token" not in str(safe) and "mock-key" not in str(safe)


def test_exotel_never_falls_back_to_a_live_greeting_for_test_calls():
    emergency = EmergencyManager(
        countdown_s=1,
        voice_provider="exotel",
        exotel=ExotelVoice("mock-account", "mock-key", "mock-token", "02255550101", flow_id="100"),
        emergency_contact_number="+919000000101",
        driver_phone_number="+919000000202",
    )
    inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                  fatigue_score=90, vehicle_speed_kmh=0)
    with patch("emergency.threading.Thread") as workers:
        assert not emergency.send_test_alert()["ok"]
        assert emergency.step(**inputs, ts=100, is_demo=True).incident_id.startswith("DEMO-")
        status = emergency.step(**inputs, ts=101)
        workers.assert_not_called()
    assert status.contact_call_status == status.driver_call_status == "NOT_CONFIGURED"
    with pytest.raises(ValueError, match="different Exotel flows"):
        emergency.update_config({"exotel_test_flow_id": "100"})
    assert not emergency.get_config_safe()["exotel_test_ready"]


@pytest.mark.parametrize("is_test", (True, False))
def test_exotel_sends_the_correct_sms_to_the_emergency_contact(is_test):
    emergency = EmergencyManager(
        countdown_s=1,
        voice_provider="exotel",
        exotel=ExotelVoice(
            account_sid="mock-account",
            api_key="mock-key",
            api_token="mock-token",
            sms_trial="on",
            sms_sender="SEEAPP",
            sms_entity_id="1234567890",
            sms_template_id="9876543210",
            sms_body="SEE driver fatigue alert. Please check the driver.",
        ),
        emergency_contact_number="+919000000101",
        driver_phone_number="+919000000202",
    )
    inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                  fatigue_score=90, vehicle_speed_kmh=0)
    with patch("emergency.threading.Thread") as workers, patch("emergency.requests.post") as calls:
        calls.return_value = MagicMock(status_code=200)
        calls.return_value.json.return_value = {"SMSMessage": {"Sid": "mock-sms", "Status": "queued"}}
        if is_test:
            assert emergency.send_test_alert()["ok"]
        else:
            emergency.step(**inputs, ts=100)
            emergency.step(**inputs, ts=101)
        worker = workers.call_args
        assert workers.call_count == 1
        worker.kwargs["target"](*worker.kwargs["args"], **worker.kwargs["kwargs"])
        state = emergency.step(**inputs, ts=102)

    assert calls.call_args.args[0] == "https://api.in.exotel.com/v1/Accounts/mock-account/Sms/send.json"
    data = calls.call_args.kwargs["data"]
    assert data["To"] == "+919000000101"
    if is_test:
        assert data == {"From": "EXOSMS", "To": "+919000000101", "Body": TRIAL_SMS_BODY}
    else:
        assert data["From"] == "SEEAPP"
        assert data["DltEntityId"] == "1234567890"
        assert data["DltTemplateId"] == "9876543210"
        assert data["Body"] == "SEE driver fatigue alert. Please check the driver."
    assert state.contact_sms_status == "REQUESTED"
    assert state.driver_call_status == "NOT_CONFIGURED"


@pytest.mark.parametrize(("is_test", "fix_age_s", "expected_status"), [
    (False, 5, "SENDING"),
    (False, 120, "LOCATION_UNAVAILABLE"),
    (False, None, "LOCATION_UNAVAILABLE"),
    (True, 5, "SENDING"),
])
def test_exotel_location_sms_uses_a_fresh_fix_only_during_live_sos(is_test, fix_age_s, expected_status):
    emergency = EmergencyManager(
        countdown_s=1,
        voice_provider="exotel",
        exotel=ExotelVoice(
            account_sid="mock-account",
            api_key="mock-key",
            api_token="mock-token",
            sms_trial="on",
            sms_sender="SEEAPP",
            sms_entity_id="1234567890",
            sms_template_id="9876543210",
            sms_body="Driver may have fallen asleep. Last GPS: https://maps.google.com/?q={#var#} - SEE",
        ),
        emergency_contact_number="+919000000101",
        driver_phone_number="+919000000202",
    )
    inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False,
                  fatigue_score=90, vehicle_speed_kmh=0)
    with patch("emergency.time.time", return_value=1000), patch.object(emergency, "_queue_delivery") as queue:
        if fix_age_s is not None:
            captured_at_ms = (1000 - fix_age_s) * 1000
            emergency.update_location(12.123456, -77.654321, captured_at_ms=captured_at_ms)
            emergency.update_location(1, 2, captured_at_ms=captured_at_ms - 1000)
        with pytest.raises(ValueError, match="valid GPS coordinates"):
            emergency.update_location(95, 0)
        if is_test:
            assert emergency.send_test_alert()["ok"]
        else:
            emergency.step(**inputs, ts=1000)
            emergency.step(**inputs, ts=1001)
        emergency.update_location(3, 4)
        state = emergency.step(**inputs, ts=1002)

    assert state.contact_sms_status == expected_status
    if expected_status == "LOCATION_UNAVAILABLE":
        queue.assert_not_called()
        assert state.location_label == "Location unavailable"
        return
    channel, _, data, *_ = queue.call_args.args
    queue.assert_called_once()
    assert channel == "contact_sms_status"
    assert data["To"] == "+919000000101"
    if is_test:
        assert data["Body"] == TRIAL_SMS_BODY
        assert state.latitude is None
    else:
        assert data["Body"] == "Driver may have fallen asleep. Last GPS: https://maps.google.com/?q=12.123456,-77.654321 - SEE"
        assert state.latitude == 12.123456


def test_contact_only_test_skips_driver_and_telegram():
    emergency = EmergencyManager(
        voice_provider="exotel",
        exotel=ExotelVoice("mock-account", "mock-key", "mock-token", "02255550101",
                          test_flow_id="200", sms_trial="on"),
        telegram_bot_token="unused",
        telegram_chat_id="unused",
        emergency_contact_number="+919000000101",
        driver_phone_number="+919000000202",
    )
    with patch("emergency.threading.Thread") as workers:
        assert emergency.send_test_alert(contact_only=True)["ok"]
    assert workers.call_count == 2
    assert [worker.kwargs["args"][0] for worker in workers.call_args_list] == [
        "contact_call_status", "contact_sms_status",
    ]
    assert emergency.telegram_status == "SKIPPED"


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


def test_mpu_only_steering_centers_at_startup_and_can_be_recentered():
    mgr = HardwareSerialManager(ema_alpha=1.0)
    mgr._conn = MagicMock()
    start = 1000.0

    mgr.ingest_line("TEL,1,-1,0,0,0,0,0,0,0,0,0", now=start)
    assert mgr.calibrate_zero() is None
    mgr.ingest_line("TEL,2,-1,1,0,8192,14189,0,0,0,0,0", now=start + 0.05)
    initial = mgr.get_telemetry(now=start + 0.05)
    assert initial.ir_present is None
    assert initial.raw_roll_deg == 30.0
    assert initial.steering_input == 0.0

    for seq in range(3, 40):
        mgr.ingest_line(f"TEL,{seq},-1,1,0,14189,8192,0,0,0,0,0", now=start + seq * 0.05)
    now = start + 2.0
    assert mgr.get_telemetry(now=now).steering_input > 0.5
    with patch("hardware_serial.time.time", return_value=now):
        assert mgr.calibrate_zero() is not None
    assert mgr.get_telemetry(now=now).steering_input == 0.0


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


def test_closure_survives_ear_jitter_but_not_a_camera_gap():
    def observe(analyzer, ts, ear, face_valid=True):
        return analyzer.update(ear, 0.14, 0.0, 0.0, 0.0, False, face_valid, ts=ts)

    analyzer = TemporalAnalyzer()
    observe(analyzer, 10.0, 0.17)
    assert not observe(analyzer, 10.12, 0.30).is_microsleep
    observe(analyzer, 10.2, 0.17)
    observe(analyzer, 10.4, 0.21)
    observe(analyzer, 10.6, 0.18)
    assert observe(analyzer, 10.66, 0.21).is_microsleep
    assert not observe(analyzer, 10.7, 0, face_valid=False).is_microsleep
    assert not observe(analyzer, 11.2, 0.17).is_microsleep


def test_pong_cannot_keep_stale_steering_alive():
    mgr = HardwareSerialManager()
    mgr._conn = MagicMock()
    mgr.ingest_line("TEL,1,-1,1,0,0,16384,0,0,0,0,0", now=1000.0)
    mgr._pending_pings["9"] = 1001.9
    mgr.ingest_line("PONG:9", now=1002.0)
    state = mgr.get_telemetry(now=1002.0)
    assert state.serial_rtt_ms == 100.0
    assert state.uno_connected is False
    assert state.steering_input == 0.0


def test_pending_sos_requires_explicit_cancellation():
    emergency = EmergencyManager(unresponsive_trigger_s=4.0, countdown_s=5.0)
    params = dict(parked_safely=False, fatigue_score=85.0, vehicle_speed_kmh=28.0)
    status = emergency.step(5.0, driver_responsive=False, ts=100.0, **params)
    assert status.state == SosState.COUNTDOWN.value
    status = emergency.step(0.0, driver_responsive=True, ts=104.0, **params)
    assert status.state == SosState.COUNTDOWN.value
    assert emergency.cancel("Driver pressed Cancel SOS", ts=104.1)
    status = emergency.step(0.0, driver_responsive=True, ts=105.0, **params)
    assert status.state == SosState.ABORTED.value


def test_exotel_demo_dispatches_again_after_reset_and_stops_when_cancelled():
    emergency = EmergencyManager(
        voice_provider="exotel",
        exotel=ExotelVoice(account_sid="example", api_key="key", api_token="token",
                          from_number="0123456789", flow_id="1000", test_flow_id="2000"),
        emergency_contact_number="+15550002222",
        countdown_s=10.0,
    )
    params = dict(parked_safely=False, fatigue_score=85.0, vehicle_speed_kmh=28.0, is_demo=True)
    with patch("emergency.threading.Thread") as workers:
        for start in (100.0, 120.0):
            assert emergency.step(5.0, driver_responsive=False, ts=start, **params).state == "COUNTDOWN"
            status = emergency.step(0.0, driver_responsive=True, ts=start + 10.0, **params)
            assert status.state == "COUNTDOWN"
            assert status.countdown_remaining_s == 0.0
            parked = {**params, "parked_safely": True, "vehicle_speed_kmh": 0.0}
            status = emergency.step(0.0, driver_responsive=True, ts=start + 11.0, **parked)
            assert status.state == "DISPATCHED"
            assert status.incident_id.startswith("DEMO-")
            assert status.contact_call_status == "SENDING"
            emergency.reset()
        assert workers.call_count == 2
        assert all(call.kwargs["args"][2]["Url"].endswith("/2000") for call in workers.call_args_list)
        emergency.step(5.0, driver_responsive=False, ts=140.0, **params)
        assert emergency.cancel("Sleep demo stopped", ts=141.0, demo_only=True)
        emergency.step(0.0, driver_responsive=False, ts=151.0, **params)
        assert workers.call_count == 2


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


def test_live_eye_closure_drives_quiet_takeover_then_parking_and_phone_call():
    from preprocessing import FrameQuality
    from server import CpsOrchestrator
    from vision import VisionFeatures

    system = CpsOrchestrator(start_hardware=False)
    system.emergency = EmergencyManager(
        countdown_s=10,
        twilio_account_sid="AC_mock",
        twilio_auth_token="mock_token",
        twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222",
    )
    system.vision = MagicMock(camera_open=True)
    frames = [(step / 20, 0.10 if step < 55 or 80 <= step < 260 else 0.30) for step in range(520)]
    snapshots = []
    clock = types.SimpleNamespace(now=1000.0)
    fake_time = types.SimpleNamespace(time=lambda: clock.now)

    def advance(_seconds):
        if len(snapshots) == len(frames):
            system._stop_event.set()
        else:
            clock.now = 1000.0 + frames[len(snapshots)][0]

    fake_time.sleep = advance
    quality = FrameQuality(120.0, 100.0, True, "ok")

    def frame():
        seconds, ear = frames[len(snapshots)]
        tracked = not 2.30 <= seconds < 2.75
        return None, None, quality, VisionFeatures(ear=ear, valid=tracked, face_detected=tracked), None, []

    def record(payload):
        snapshots.append((payload, system.serial_mgr._desired_mode))

    system.vision.read_and_process.side_effect = frame
    system.blackbox.record_tick = record
    with (
        patch("server.time", fake_time),
        patch("emergency.threading.Thread") as workers,
        patch("emergency.requests.post", return_value=MagicMock(ok=True, status_code=201)) as post,
    ):
        system._loop()
        workers.assert_called()
        for worker in workers.call_args_list:
            worker.kwargs["target"](*worker.kwargs["args"])

    early, buzzer = snapshots[44]
    assert early["vehicle"]["control_mode"] == "SLEEP_ASSIST"
    assert early["emergency"]["state"] == "IDLE"
    assert early["recovery"]["intervention_latched"] is False
    assert buzzer == "SAFE"
    assert snapshots[54][0]["vehicle"]["control_mode"] == "SLEEP_ASSIST"
    resumed, buzzer = snapshots[56]
    assert resumed["vehicle"]["control_mode"] == "MANUAL"
    assert buzzer == "SAFE"
    assert all(mode == "SAFE" for _, mode in snapshots[:180])
    assert snapshots[179][0]["emergency"]["state"] == "IDLE"

    critical, buzzer = next((state, mode) for state, mode in snapshots if state["emergency"]["state"] == "COUNTDOWN")
    assert critical["timestamp"] == pytest.approx(1009.0, abs=0.06)
    assert critical["vehicle"]["safe_park_active"]
    assert critical["vehicle"]["hazard_lights"]
    assert critical["emergency"]["incident_id"].startswith("SOS-")
    assert buzzer == "CRITICAL"
    assert snapshots[-1][0]["vehicle"]["parked_safely"]
    assert snapshots[379][0]["emergency"]["state"] == "COUNTDOWN"
    assert snapshots[-1][0]["emergency"]["state"] == "DISPATCHED"
    assert next(state for state, _ in snapshots if state["emergency"]["state"] == "DISPATCHED")["vehicle"]["parked_safely"]
    calls = [request for request in post.call_args_list if request.args[0].endswith("/Calls.json")]
    assert len(calls) == 1
    assert calls[0].kwargs["data"]["To"] == "+15550002222"
    assert "has fallen asleep" in calls[0].kwargs["data"]["Twiml"]


def test_sleep_assist_finishes_centering_after_eyes_reopen():
    from vehicle_sim import LANE_CENTERS, NpcVehicle

    sim = HighwayVehicleSimulator()
    sim.ego_x = 1.95  # Between centre and right lanes, marginally closer to the blocked right lane.
    sim.npcs = [NpcVehicle("blocker", 2, LANE_CENTERS[2], 12.0, 72.0, "truck", "#fff")]
    state = sim.step(0.05, DriverRiskState.CAUTION, 1.0, 0.0, False, False, sleep_assist=True)
    assert state.control_mode == ControlMode.SLEEP_ASSIST.value
    assert state.target_lane == 1

    state = sim.step(0.05, DriverRiskState.SAFE, 1.0, 0.0, False, False)
    assert state.control_mode == ControlMode.SLEEP_ASSIST.value
    assert state.target_lane == 1
    for _ in range(200):
        state = sim.step(0.05, DriverRiskState.SAFE, 0.0, 0.0, False, False)
        if state.control_mode == ControlMode.MANUAL.value:
            break
    assert state.control_mode == ControlMode.MANUAL.value
    assert abs(state.x_m - LANE_CENTERS[1]) <= 0.15
    assert not state.safe_park_active


@pytest.mark.parametrize("scenario", ["rear_approach", "stopped_ahead", "side_by_side"])
def test_traffic_does_not_intersect_ego(scenario):
    from vehicle_sim import BUMPER_GAP_M, EGO_HALF_LENGTH_M, NpcVehicle, VEHICLE_SIDE_GAP_M

    sim = HighwayVehicleSimulator()
    steer = 0.0
    if scenario == "rear_approach":
        traffic = NpcVehicle("rear", 1, 0.0, -12.0, 125.0, "sedan", "#fff")
    elif scenario == "stopped_ahead":
        traffic = NpcVehicle("front", 1, 0.0, 7.1, 0.0, "truck", "#fff")
    else:
        traffic = NpcVehicle("side", 2, 3.6, 0.0, 82.0, "suv", "#fff")
        sim.ego_speed_kmh = 82.0
        steer = 1.0
    sim.npcs = [traffic]
    gap = EGO_HALF_LENGTH_M + traffic.half_length + BUMPER_GAP_M
    for _ in range(80):
        sim.step(0.1, DriverRiskState.SAFE, steer, 0.0, False, False)
        assert abs(traffic.x - sim.ego_x) >= VEHICLE_SIDE_GAP_M or abs(traffic.rel_z) >= gap - 1e-6

    if scenario == "rear_approach":
        assert -45.0 < traffic.rel_z <= -gap
        assert traffic.speed_kmh == pytest.approx(sim.ego_speed_kmh, abs=6.0)
    elif scenario == "stopped_ahead":
        assert traffic.rel_z == pytest.approx(gap)
        assert sim.ego_speed_kmh == pytest.approx(0.0)
    else:
        assert sim.ego_x > 0.0
        assert traffic.x - sim.ego_x >= VEHICLE_SIDE_GAP_M


@pytest.mark.parametrize("scenario", [None, "right_lane_blocker", "slow_ahead"])
def test_traffic_brakes_naturally_during_emergency_parking(scenario):
    from vehicle_sim import EGO_HALF_LENGTH_M

    sim = HighwayVehicleSimulator()
    for _ in range(120):
        sim.step(0.05, DriverRiskState.SAFE, 0.0, 0.0, False, False)
    if scenario:
        sim.spawn_scenario(scenario)
    before = {}
    for step in range(900):
        sim.step(0.05, DriverRiskState.CRITICAL, 0.0, step * 0.05, True, False)
        for npc in sim.npcs:
            z, speed = before.get(npc.id, (npc.rel_z, npc.speed_kmh))
            if abs(npc.rel_z - z) < 8.0:  # Not a vehicle re-entering far away.
                assert (speed - npc.speed_kmh) / 3.6 / 0.05 < 9.0
            if npc.rel_z < 0.0 and abs(npc.x - sim.ego_x) < 1.9:
                assert -npc.rel_z - npc.half_length - EGO_HALF_LENGTH_M > 3.0
        before = {npc.id: (npc.rel_z, npc.speed_kmh) for npc in sim.npcs}
    assert sim.parked_safely


def test_adjacent_traffic_can_pass_ego_without_braking():
    from vehicle_sim import NpcVehicle

    sim = HighwayVehicleSimulator()
    traffic = NpcVehicle("passing", 0, -3.6, -12.0, 110.0, "sedan", "#fff")
    sim.npcs = [traffic]
    for _ in range(60):
        sim.step(0.1, DriverRiskState.SAFE, 0.0, 0.0, False, False)
    assert traffic.rel_z > 20.0
    assert traffic.speed_kmh == pytest.approx(110.0)
    assert not traffic.braking


def test_closed_loop_safe_parking_recovery_and_emergency():
    sim = HighwayVehicleSimulator()
    recovery = RecoveryManager(required_alert_s=4.0)
    emergency = EmergencyManager(
        unresponsive_trigger_s=4.0,
        countdown_s=5.0,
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

    # Complete the countdown with no outbound providers configured.
    for _ in range(130):
        t += dt
        sos = emergency.step(
            persistent_critical_s=15.0, parked_safely=True, driver_responsive=False,
            fatigue_score=96.0, vehicle_speed_kmh=0.0, ts=t
        )
    assert sos.state == SosState.DISPATCHED.value
    assert sos.simulated_112_status == "SIMULATED_112_DISPATCHED"
    assert sos.driver_call_status == "NOT_CONFIGURED"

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


def test_fastapi_endpoints_and_websocket(monkeypatch):
    from fastapi.testclient import TestClient
    import server

    orchestrator = server.CpsOrchestrator(start_hardware=False)
    orchestrator.emergency = EmergencyManager()
    monkeypatch.setattr(server, "orchestrator", orchestrator)
    with TestClient(server.app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        assert r.json()["status"] == "ok"

        assert client.get("/api/state").json()["session_active"] is False
        assert orchestrator._worker_thread is None
        with client.websocket_connect("/ws/telemetry") as ws:
            assert ws.receive_json()["session_active"] is False
        assert not client.post("/api/command", json={"action": "set_demo_sleep", "enabled": True}).json()["ok"]
        assert client.post("/api/command", json={"action": "start_session"}).json()["ok"]
        worker = orchestrator._worker_thread
        assert client.post("/api/command", json={"action": "start_session"}).json()["ok"]
        assert orchestrator._worker_thread is worker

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
            if not msg["session_active"]:
                msg = ws.receive_json()
            assert msg["session_active"] is True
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


def _fusion_inputs(state, face_valid):
    return FusionInputs(
        perclos=state.perclos, avg_blink_duration_ms=state.avg_blink_duration_ms,
        is_eyes_closed=state.is_eyes_closed, eye_closed_duration_s=state.eye_closed_duration_s,
        is_microsleep=state.is_microsleep, is_yawning=False, yawn_count_window=0, is_eye_rubbing=False,
        eye_rub_count_window=0, is_looking_away=False, is_drowsy_head_nod=False, is_side_head_tilt=False,
        face_valid=face_valid, face_lost_duration_s=state.face_lost_duration_s, camera_open=True,
        camera_usable=True, camera_fault_reason="ok", ir_present=None, uno_connected=True,
        uno_ever_connected=True, mpu_healthy=True, mpu_wobble_score=0.0, questionnaire_risk=15.0,
    )


@pytest.mark.parametrize("closed_s, override_ends, parks", [(3.0, False, True), (0.0, False, False), (3.0, True, False)])
def test_slumping_out_of_view_while_asleep_still_parks_and_starts_sos(closed_s, override_ends, parks):
    temporal, fusion, sim, emergency = TemporalAnalyzer(), FusionEngine(), HighwayVehicleSimulator(), EmergencyManager()
    result = vehicle = sos = None
    for tick in range(1000):
        elapsed = tick * 0.04
        face = elapsed < 2.0 + closed_s
        ear = 0.30 if elapsed < 2.0 else 0.08
        if override_ends and result is not None and result.sleep_assist and not face:
            fusion.reset_sleep_assist()  # The server does this when the sleep demo stops.
        state = temporal.update(ear, 0.14, 0, 0, 0, False, face, ts=100.0 + elapsed)
        result = fusion.evaluate(_fusion_inputs(state, face), ts=100.0 + elapsed)
        vehicle = sim.step(0.04, result.state, 0.0, result.persistent_critical_s, False, False, result.sleep_assist)
        sos = emergency.step(result.persistent_critical_s, vehicle.parked_safely, False, result.score,
                             vehicle.speed_kmh, ts=100.0 + elapsed)
    if parks:
        assert result.state == DriverRiskState.CRITICAL
        assert vehicle.parked_safely and vehicle.hazard_lights
        assert sos.state == "DISPATCHED"
    else:
        assert result.state == DriverRiskState.NO_DRIVER
        assert vehicle.control_mode == ControlMode.PARKED_STANDBY.value
        assert sos.state == "IDLE"


def test_sos_rearms_after_verified_recovery_or_manual_test():
    emergency = EmergencyManager(countdown_s=5.0)
    awake = dict(persistent_critical_s=0.0, parked_safely=True, driver_responsive=True, fatigue_score=10.0, vehicle_speed_kmh=0.0)
    asleep = {**awake, "persistent_critical_s": 6.0, "driver_responsive": False}
    emergency.step(**asleep, ts=100.0)
    assert emergency.step(**asleep, ts=106.0).state == "DISPATCHED"
    # The same episode never dispatches twice.
    assert emergency.step(**asleep, ts=130.0).state == "DISPATCHED"
    emergency.rearm()
    assert emergency.step(**awake, ts=140.0).state == "DISPATCHED"
    assert emergency.step(**asleep, ts=150.0).state == "COUNTDOWN"

    emergency.reset()
    assert emergency.send_test_alert()["ok"]
    assert emergency.step(**awake, ts=200.0).state == "DISPATCHED"
    status = emergency.step(**asleep, ts=201.0)
    assert status.state == "COUNTDOWN"
    assert status.incident_id.startswith("SOS-")


def test_resume_manual_control_rearms_sos():
    from server import CpsOrchestrator

    system = CpsOrchestrator(start_hardware=False)
    system._worker_thread = MagicMock()
    system.emergency = EmergencyManager()
    system.emergency.state = SosState.DISPATCHED
    system.recovery.latched = True
    system.recovery.phase = RecoveryPhase.AWAITING_ACK
    assert system.handle_command({"action": "acknowledge_recovery"})["ok"]
    status = system.emergency.step(6.0, True, False, 90.0, 0.0, ts=100.0)
    assert status.state == "COUNTDOWN"


def test_resuming_from_shoulder_moves_smoothly_back_to_driving_lanes():
    from vehicle_sim import LANE_CENTERS, MANUAL_RIGHT_LIMIT

    sim = HighwayVehicleSimulator()
    sim.npcs = []
    sim.ego_x, sim.ego_speed_kmh = LANE_CENTERS[3], 0.0
    sim.parked_safely = sim._safe_park_latched = True
    previous = sim.ego_x
    for tick in range(300):
        state = sim.step(0.04, DriverRiskState.SAFE, 1.0, 0.0, False, tick == 0)
        assert state.control_mode == ControlMode.MANUAL.value
        assert abs(sim.ego_x - previous) < 0.15
        previous = sim.ego_x
    assert sim.ego_x <= MANUAL_RIGHT_LIMIT


def test_api_rejects_other_websites(monkeypatch):
    from fastapi.testclient import TestClient
    from starlette.websockets import WebSocketDisconnect
    import server

    monkeypatch.setattr(server, "orchestrator", server.CpsOrchestrator(start_hardware=False))
    with TestClient(server.app) as client:
        for origin, allowed in (("http://localhost:5173", True), ("http://127.0.0.1:5173", True), ("https://evil.example", False)):
            headers = {"Origin": origin}
            response = client.get("/api/state", headers=headers)
            assert (response.headers.get("access-control-allow-origin") == origin) is allowed
            if allowed:
                with client.websocket_connect("/ws/telemetry", headers=headers) as ws:
                    assert ws.receive_json()["session_active"] is False
            else:
                with pytest.raises(WebSocketDisconnect):
                    with client.websocket_connect("/ws/telemetry", headers=headers):
                        pass
        # Commands sent as a "simple" cross-site form post are not accepted.
        blocked = client.post("/api/command", content='{"action":"start_session"}',
                              headers={"Origin": "https://evil.example", "Content-Type": "text/plain"})
        assert blocked.status_code == 422


def test_ordinary_blinks_do_not_restart_recovery_or_raise_caution():
    rm = RecoveryManager(required_alert_s=4.0)

    def step(t, closed_s=0.0):
        return rm.update(
            DriverRiskState.SAFE, face_valid=True, is_eyes_closed=closed_s > 0, is_microsleep=False,
            is_yawning=False, is_drowsy_head_nod=False, rel_yaw_deg=0.0, parked_safely=True,
            eye_closed_s=closed_s, ts=t,
        )

    t, status = 100.0, None
    for i in range(130):  # 5.2 s with a 120 ms blink every 2 s
        t += 0.04
        status = step(t, closed_s=0.04 * (i % 50 - 46) if i % 50 > 46 else 0.0)
    assert status.can_acknowledge

    status = step(t + 0.04, closed_s=0.3)
    assert not status.can_acknowledge
    assert status.sustained_alert_s == 0.0


@pytest.mark.parametrize(("status_code", "body", "expected"), [
    (403, {"RestException": {"Status": 403, "Message": "Not allowed for +911234567890", "Code": 1}}, "Not allowed for [number]. The calling account"),
    (403, {"RestException": [{"StatusCode": 403, "Message": "Trial ended"}]}, "Trial ended. The calling account"),
    (401, None, "Check the API key"),
    (500, None, ""),
])
def test_refused_call_explains_why(status_code, body, expected):
    emergency = EmergencyManager(
        voice_provider="exotel",
        exotel=ExotelVoice("mock-account", "mock-key", "mock-token", "02255550101", "singapore", "100", "200"),
        emergency_contact_number="+15550002222",
    )
    response = MagicMock(status_code=status_code)
    response.json.side_effect = None if body else ValueError("no body")
    response.json.return_value = body
    with patch("emergency.threading.Thread") as workers, patch("emergency.requests.post", return_value=response):
        assert emergency.send_test_alert()["ok"]
        for worker in workers.call_args_list:
            worker.kwargs["target"](*worker.kwargs["args"], **(worker.kwargs.get("kwargs") or {}))
    state = emergency.step(persistent_critical_s=0, parked_safely=False, driver_responsive=True, fatigue_score=0, vehicle_speed_kmh=80)
    assert state.contact_call_status == f"FAILED ({status_code})"
    assert state.call_error.startswith(f"Emergency contact call: {expected}" if expected else "") and "911234567890" not in str(state.to_dict())
    assert bool(state.call_error) == bool(expected)


def test_twilio_trial_calls_use_a_url_without_personal_details():
    emergency = EmergencyManager(
        countdown_s=1, twilio_account_sid="AC_mock", twilio_auth_token="mock_token", twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222", driver_phone_number="+15550003333", driver_name="Private Name",
    )
    trial_error = {"code": 0, "message": "Invalid or disallowed parameters provided - trial accounts have limited parameter access"}

    def post(url, **kwargs):
        rejected = "Twiml" in kwargs["data"]
        response = MagicMock(status_code=400 if rejected else 201)
        response.json.return_value = trial_error if rejected else {}
        return response

    inputs = dict(persistent_critical_s=10, parked_safely=True, driver_responsive=False, fatigue_score=90, vehicle_speed_kmh=0)
    with patch("emergency.threading.Thread") as workers, patch("emergency.requests.post", side_effect=post) as mocked:
        emergency.step(**inputs, ts=100)
        emergency.step(**inputs, ts=101)
        for worker in workers.call_args_list:
            worker.kwargs["target"](*worker.kwargs["args"], **(worker.kwargs.get("kwargs") or {}))
        state = emergency.step(**inputs, ts=102)
    retries = [c.kwargs["data"] for c in mocked.call_args_list if "Url" in c.kwargs["data"]]
    assert {d["To"] for d in retries} == {"+15550002222", "+15550003333"}
    assert all(d["Url"].startswith("https://twimlets.com/echo?Twiml=%3CResponse%3E") and "Private" not in d["Url"] for d in retries)
    assert (state.contact_call_status, state.driver_call_status, state.call_error) == ("REQUESTED", "REQUESTED", "")


@pytest.mark.parametrize("full_alert", [True, False])
def test_test_calls_speak_the_real_alert_only_when_chosen(full_alert):
    emergency = EmergencyManager(
        twilio_account_sid="AC_mock", twilio_auth_token="mock_token", twilio_from_number="+15550001111",
        emergency_contact_number="+15550002222", full_alert_on_tests=full_alert,
    )
    with patch("emergency.threading.Thread") as workers:
        emergency.send_test_alert()
    call = next(w.kwargs for w in workers.call_args_list if w.kwargs["args"][0] == "contact_call_status")
    for text in (call["args"][2]["Twiml"], call["kwargs"]["trial_message"]):
        assert ("fallen asleep" in text and "parked safely" in text) is full_alert
        assert ("test call" in text) is not full_alert
