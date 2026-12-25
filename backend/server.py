"""
server.py
---------
FastAPI + WebSocket + MJPEG real-time orchestration server for the SEE CPS System.

Run with:
    uvicorn server:app --host 127.0.0.1 --port 8000
"""

import asyncio
from contextlib import asynccontextmanager
from dataclasses import asdict
import json
import logging
import re
import threading
import time
from typing import Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse

from blackbox import BlackBoxRecorder
from calibration import DriverCalibrator
from config import settings
from emergency import EmergencyManager, SosState
from fusion import DriverRiskState, FusionEngine, FusionInputs
from hardware_serial import HardwareSerialManager
from recovery import RecoveryManager
from temporal import TemporalAnalyzer
from vehicle_sim import HighwayVehicleSimulator
from vision import VisionProcessor

logger = logging.getLogger(__name__)


class CpsOrchestrator:
    def __init__(self, start_hardware: bool = True):
        self.start_hardware = start_hardware
        self.serial_mgr = HardwareSerialManager(
            port=settings.serial_port,
            baud=settings.serial_baud,
            timeout_s=settings.serial_timeout_s,
            deadzone_deg=settings.mpu_deadzone_deg,
            max_steer_deg=settings.mpu_max_steer_deg,
            ema_alpha=settings.mpu_ema_alpha,
            invert_steer=settings.mpu_invert_steer,
        )
        self.vision: Optional[VisionProcessor] = None
        self.calibrator = DriverCalibrator(duration_s=8.0)
        self.temporal = TemporalAnalyzer()
        self.fusion = FusionEngine(camera_fault_timeout_s=settings.camera_fault_timeout_s)
        self.vehicle = HighwayVehicleSimulator(
            cruise_speed_kmh=settings.cruise_speed_kmh,
            warning_speed_cap_kmh=settings.warning_speed_cap_kmh,
            degraded_speed_cap_kmh=settings.degraded_speed_cap_kmh,
        )
        self.recovery = RecoveryManager(required_alert_s=settings.recovery_hold_seconds)
        self.emergency = EmergencyManager(
            unresponsive_trigger_s=settings.unresponsive_trigger_s,
            countdown_s=settings.sos_countdown_s,
            telegram_bot_token=settings.telegram_bot_token,
            telegram_chat_id=settings.telegram_chat_id,
            full_alert_on_tests=settings.sos_full_alert_on_tests,
            twilio_account_sid=settings.twilio_account_sid,
            twilio_auth_token=settings.twilio_auth_token,
            twilio_from_number=settings.twilio_from_number,
            voice_provider=settings.sos_voice_provider,
            exotel=settings.exotel_voice,
            emergency_contact_number=settings.emergency_contact_number,
            emergency_contact_name=settings.emergency_contact_name,
            driver_phone_number=settings.driver_phone_number,
            driver_name=settings.driver_name,
            vehicle_id=settings.vehicle_id,
            fallback_location_label=settings.fallback_location_label,
        )
        self.blackbox = BlackBoxRecorder()

        self.questionnaire_kss = 3         # 1-9 Karolinska Sleepiness Scale
        self.questionnaire_risk = 15.0     # 0-100 mapped risk
        self.demo_sleep_override = False   # Optional software demo override to force sleep test
        self.virtual_driver_mode = False   # Optional no-webcam virtual awake driver mode
        self.trip_start = time.time()

        self._lock = threading.Lock()
        self._lifecycle_lock = threading.Lock()
        self._sos_cycle_lock = threading.Lock()
        self._trip_revision = 0
        self._stop_event = threading.Event()
        self._worker_thread: Optional[threading.Thread] = None
        self._latest_state: dict = {}
        self._last_temporal_counts: dict = {}

    def start(self) -> None:
        with self._lifecycle_lock:
            if self._worker_thread and self._worker_thread.is_alive():
                return
            if self.start_hardware:
                self.vision = VisionProcessor(
                    camera_index=settings.camera_index,
                    width=settings.camera_width,
                    height=settings.camera_height,
                )
                self.serial_mgr.set_mode("SAFE")
                self.serial_mgr.start()
            self.trip_start = time.time()
            self.blackbox.start_new_trip()
            self._stop_event.clear()
            self._worker_thread = threading.Thread(target=self._loop, name="CpsMainLoop", daemon=True)
            self._worker_thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._worker_thread:
            self._worker_thread.join(timeout=2.0)
        self.serial_mgr.stop()
        if self.vision is not None:
            self.vision.release()

    def handle_command(self, cmd: dict) -> dict:
        action = str(cmd.get("action", "")).strip()
        if action == "start_session":
            try:
                self.start()
            except Exception:
                logger.exception("Could not start the monitoring session")
                return {"ok": False, "message": "Could not start monitoring. Check the backend console and retry."}
            return {"ok": True, "message": "Monitoring started"}

        if not self._worker_thread or not self._worker_thread.is_alive():
            return {"ok": False, "message": "Start monitoring first"}

        if action == "center_steering":
            mpu_zero = self.serial_mgr.calibrate_zero()
            if mpu_zero is None:
                return {"ok": False, "message": "Connect a working MPU6050 before centering steering"}
            return {"ok": True, "message": "Steering centered", "mpu_zero": mpu_zero}

        if action == "start_calibration":
            self.calibrator.start()
            mpu_zero = self.serial_mgr.calibrate_zero()
            self.blackbox.log_event("Started 8s driver baseline", "INFO")
            return {"ok": True, "message": "Calibration started", "mpu_zero": mpu_zero}

        if action == "cancel_calibration":
            self.calibrator.cancel()
            return {"ok": True, "message": "Calibration cancelled"}

        if action == "set_questionnaire":
            kss = int(cmd.get("kss", 3))
            hours_slept = float(cmd.get("hours_slept", 7.0))
            kss = max(1, min(9, kss))
            sleep_penalty = max(0.0, (7.0 - hours_slept) * 12.0)
            risk = min(100.0, ((kss - 1) / 8.0) * 70.0 + sleep_penalty)
            self.questionnaire_kss = kss
            self.questionnaire_risk = round(risk, 1)
            self.blackbox.log_event(f"Pre-drive KSS={kss}/9 ({hours_slept:.1f}h sleep -> {self.questionnaire_risk}% risk)", "INFO")
            return {"ok": True, "kss": kss, "risk": self.questionnaire_risk}

        if action == "acknowledge_recovery":
            with self._sos_cycle_lock:
                if self.vehicle.parking_in_progress or self.emergency.state == SosState.COUNTDOWN:
                    return {"ok": False, "message": "Wait for safe parking and the pending SOS request"}
                ok, msg = self.recovery.acknowledge()
                if ok:
                    self.emergency.rearm()
                    self.demo_sleep_override = False
                    self.blackbox.log_event(msg, "INFO")
                return {"ok": ok, "message": msg}

        if action == "cancel_sos":
            ok = self.emergency.cancel("User pressed Cancel SOS")
            cleared_sleep = False
            if self.demo_sleep_override:
                self.demo_sleep_override = False
                cleared_sleep = True
            if ok:
                self.blackbox.log_event("Emergency SOS cancelled by user", "WARNING")
            msg = "SOS cancelled & sleep demo cleared" if cleared_sleep else ("SOS cancelled" if ok else "No active SOS")
            return {"ok": ok or cleared_sleep, "message": msg}

        if action == "set_virtual_steer":
            steer = cmd.get("steer")
            self.serial_mgr.set_virtual_steering(float(steer) if steer is not None else None)
            return {"ok": True}

        if action == "set_demo_sleep":
            enabled = bool(cmd.get("enabled", False))
            with self._sos_cycle_lock:
                self.demo_sleep_override = enabled
                if not enabled:
                    self.emergency.cancel("Sleep demo stopped", demo_only=True)
            self.blackbox.log_event(
                "Demo Sleep Simulation ENABLED" if enabled else "Demo Sleep Simulation CLEARED",
                "CRITICAL" if enabled else "INFO",
            )
            return {"ok": True, "demo_sleep_override": enabled, "message": "Sleep simulation ON" if enabled else "Sleep simulation OFF"}

        if action == "set_virtual_driver":
            enabled = bool(cmd.get("enabled", False))
            self.virtual_driver_mode = enabled
            self.blackbox.log_event(
                "Virtual Awake Driver (No-Cam Mode) ENABLED" if enabled else "Virtual Awake Driver DISABLED",
                "INFO",
            )
            return {"ok": True, "virtual_driver_mode": enabled, "message": "Virtual driver ON (No-Cam)" if enabled else "Virtual driver OFF"}

        if action == "reset_calibration":
            self.calibrator = DriverCalibrator(duration_s=8.0)
            self.temporal.apply_calibration(0.20, 0.52, 0.0, 0.0, 0.0)
            self.blackbox.log_event("Driver calibration reset to factory defaults", "INFO")
            return {"ok": True, "message": "Calibration reset to defaults"}

        if action == "test_emergency_alert":
            res = self.emergency.send_test_alert(contact_only=cmd.get("contact_only") is True)
            if res["ok"]:
                self.blackbox.log_event("Manual SOS test dispatch executed", "WARNING")
            return res

        if action == "spawn_traffic_scenario":
            scenario = str(cmd.get("scenario", "clear_traffic"))
            msg = self.vehicle.spawn_scenario(scenario)
            self.blackbox.log_event(msg, "INFO")
            return {"ok": True, "message": msg}

        if action == "toggle_normalized_view":
            if self.vision is not None:
                self.vision.show_normalized = not self.vision.show_normalized
                state_str = "ON" if self.vision.show_normalized else "OFF"
                return {"ok": True, "show_normalized": self.vision.show_normalized, "message": f"CLAHE View {state_str}"}
            return {"ok": False, "message": "Camera pipeline unavailable"}

        if action == "update_location":
            try:
                self.emergency.update_location(
                    cmd.get("lat"), cmd.get("lon"), cmd.get("label"), captured_at_ms=cmd.get("captured_at_ms")
                )
            except ValueError as exc:
                return {"ok": False, "message": str(exc)}
            return {"ok": True}

        if action == "update_emergency_config":
            try:
                self.emergency.update_config(cmd.get("config", {}))
            except ValueError as exc:
                return {"ok": False, "message": str(exc)}
            self.blackbox.log_event("Updated emergency communication settings", "INFO")
            return {"ok": True, "message": "Emergency configuration saved"}

        if action == "reset_trip":
            with self._sos_cycle_lock:
                self._trip_revision += 1
                self.demo_sleep_override = False
                self.virtual_driver_mode = False
                self.calibrator.cancel()
                self.questionnaire_kss = 3
                self.questionnaire_risk = 15.0
                self.serial_mgr.set_virtual_steering(0.0)
                self.serial_mgr.set_mode("SAFE")
                self.recovery.reset()
                self.emergency.reset()
                self.vehicle.reset()
                self.temporal = TemporalAnalyzer()
                if self.calibrator.profile.calibrated:
                    p = self.calibrator.profile
                    self.temporal.apply_calibration(
                        p.ear_closed_threshold, p.mar_yawn_threshold, p.neutral_yaw, p.neutral_pitch, p.neutral_roll
                    )
                self.fusion = FusionEngine(camera_fault_timeout_s=settings.camera_fault_timeout_s)
                self.trip_start = time.time()
                self.blackbox.start_new_trip()
                return {"ok": True, "message": "Trip and SOS reset"}

        return {"ok": False, "message": f"Unknown action: {action}"}

    def _loop(self) -> None:
        target_dt = 1.0 / max(5.0, settings.loop_hz)
        prev_ts = time.time()
        fps_ema = settings.loop_hz
        previous_eye_source = None

        while not self._stop_event.is_set():
            t_start = time.time()
            trip_revision = self._trip_revision
            demo_sleep = self.demo_sleep_override
            tick_interval = t_start - prev_ts
            dt = max(0.01, min(0.15, tick_interval))
            prev_ts = t_start

            # 1. Capture & CV Feature Extraction
            raw = normalized = quality = face_lms = None
            hand_lms = []
            if self.vision is not None:
                raw, normalized, quality, features, face_lms, hand_lms = self.vision.read_and_process()
                camera_open = self.vision.camera_open
            else:
                from vision import VisionFeatures
                from preprocessing import FrameQuality
                features = VisionFeatures(ear=0.29, mar=0.14, face_detected=True, face_quality_pct=95.0, valid=True)
                quality = FrameQuality(130.0, 140.0, True, "ok")
                camera_open = True

            # Optional explicit demo sleep or virtual awake driver overrides
            eye_source = "camera" if self.vision is not None else "synthetic"
            if demo_sleep:
                eye_source = "demo"
                features.ear = 0.08
                features.pitch = 0.0
                features.face_detected = True
                features.valid = True
                camera_open = True
                if quality is None or not quality.is_usable:
                    from preprocessing import FrameQuality
                    quality = FrameQuality(120.0, 120.0, True, "Demo sleep simulation")
            elif self.virtual_driver_mode and (not camera_open or not features.valid):
                eye_source = "virtual_driver"
                features.ear = 0.30
                features.mar = 0.14
                features.yaw = 0.0
                features.pitch = 0.0
                features.roll = 0.0
                features.face_detected = True
                features.face_quality_pct = 96.0
                features.valid = True
                camera_open = True
                from preprocessing import FrameQuality
                quality = FrameQuality(132.0, 145.0, True, "Virtual Driver Active")

            # 2. Startup Calibration step
            cal_profile = self.calibrator.step(
                features.ear, features.mar, features.yaw, features.pitch, features.roll, features.valid, ts=t_start
            )
            if cal_profile is not None and cal_profile.calibrated:
                self.temporal.apply_calibration(
                    cal_profile.ear_closed_threshold,
                    cal_profile.mar_yawn_threshold,
                    cal_profile.neutral_yaw,
                    cal_profile.neutral_pitch,
                    cal_profile.neutral_roll,
                )
                self.blackbox.log_event(
                    f"Calibration complete (EAR thresh={cal_profile.ear_closed_threshold:.3f})", "INFO"
                )

            # 3. Temporal Behavioral Analysis
            if eye_source != previous_eye_source:
                self.temporal.reset_eye_closure()
                self.fusion.reset_sleep_assist()
                previous_eye_source = eye_source
            t_state = self.temporal.update(
                ear=features.ear,
                mar=features.mar,
                yaw=features.yaw,
                pitch=features.pitch,
                roll=features.roll,
                hand_near_eye=features.hand_near_eye,
                face_valid=features.valid,
                ts=t_start,
            )

            # 4. Read Physical Hardware (Arduino Uno + MPU6050)
            hw = self.serial_mgr.get_telemetry()

            # 5. Multi-Sensor Fusion & Fault Tolerance
            fusion_res = self.fusion.evaluate(
                FusionInputs(
                    perclos=t_state.perclos,
                    avg_blink_duration_ms=t_state.avg_blink_duration_ms,
                    is_eyes_closed=t_state.is_eyes_closed,
                    eye_closed_duration_s=t_state.eye_closed_duration_s,
                    is_microsleep=t_state.is_microsleep,
                    is_yawning=t_state.is_yawning,
                    yawn_count_window=t_state.yawn_count_window,
                    is_eye_rubbing=t_state.is_eye_rubbing,
                    eye_rub_count_window=t_state.eye_rub_count_window,
                    is_looking_away=t_state.is_looking_away,
                    is_drowsy_head_nod=t_state.is_drowsy_head_nod,
                    is_side_head_tilt=t_state.is_side_head_tilt,
                    face_valid=features.valid,
                    face_lost_duration_s=t_state.face_lost_duration_s,
                    camera_open=camera_open,
                    camera_usable=bool(quality and quality.is_usable),
                    camera_fault_reason=quality.reason if quality else "Camera disconnected",
                    ir_present=hw.ir_present,
                    uno_connected=hw.uno_connected,
                    uno_ever_connected=self.serial_mgr._ever_connected,
                    mpu_healthy=hw.mpu_healthy,
                    mpu_wobble_score=hw.wobble_score,
                    questionnaire_risk=self.questionnaire_risk,
                ),
                ts=t_start,
            )

            # 6. Closed-Loop Recovery State Machine
            rec_status = self.recovery.update(
                risk_state=fusion_res.state,
                face_valid=features.valid and eye_source == "camera",
                is_eyes_closed=t_state.is_eyes_closed,
                eye_closed_s=t_state.eye_closed_duration_s,
                is_microsleep=t_state.is_microsleep,
                is_yawning=t_state.is_yawning,
                is_drowsy_head_nod=t_state.is_drowsy_head_nod,
                rel_yaw_deg=t_state.rel_yaw,
                parked_safely=self.vehicle.parked_safely,
                ts=t_start,
            )

            # 7. Vehicle Physics & Safe Roadside Parking Controller
            veh_state = self.vehicle.step(
                dt=dt,
                risk_state=fusion_res.state,
                physical_steer=hw.steering_input,
                persistent_critical_s=fusion_res.persistent_critical_s,
                intervention_latched=rec_status.intervention_latched,
                allow_manual_release=rec_status.manual_release_pulse,
                sleep_assist=fusion_res.sleep_assist,
            )

            # 8. Emergency SOS Manager
            driver_responsive = (
                eye_source == "camera"
                and features.valid
                and rec_status.sustained_alert_s >= rec_status.required_alert_s
            )
            with self._sos_cycle_lock:
                if trip_revision != self._trip_revision or demo_sleep != self.demo_sleep_override:
                    continue
                sos_status = self.emergency.step(
                    persistent_critical_s=fusion_res.persistent_critical_s if eye_source in ("camera", "demo") else 0.0,
                    parked_safely=veh_state.parked_safely,
                    driver_responsive=driver_responsive,
                    fatigue_score=fusion_res.score,
                    vehicle_speed_kmh=veh_state.speed_kmh,
                    ts=t_start,
                    is_demo=demo_sleep,
                )
                if rec_status.can_acknowledge and (veh_state.safe_park_active or sos_status.state == "COUNTDOWN"):
                    rec_status.can_acknowledge = False
                    rec_status.message = "Alertness verified. Waiting for safe parking and the pending SOS request."

            # 9. Only confirmed sustained sleep sounds the physical buzzer.
            self.serial_mgr.set_mode("CRITICAL" if fusion_res.persistent_critical_s > 0 else "SAFE")

            # 10. Update Annotated MJPEG Stream
            if self.vision is not None:
                self.vision.update_annotated_jpeg(
                    raw=raw,
                    normalized=normalized,
                    quality=quality,
                    features=features,
                    face_lms=face_lms,
                    hand_lms_list=hand_lms,
                    risk_state=fusion_res.state.value,
                    control_mode=veh_state.control_mode,
                    fatigue_score=fusion_res.score,
                    calibration_progress=self.calibrator.progress(t_start),
                )

            proc_ms = round((time.time() - t_start) * 1000.0, 1)
            inst_fps = 1.0 / max(0.005, tick_interval)
            fps_ema = 0.15 * inst_fps + 0.85 * fps_ema

            fatigue_hist, timeline = self.blackbox.get_recent_history()
            payload = {
                "timestamp": t_start,
                "session_active": True,
                "trip_duration_s": round(t_start - self.trip_start, 1),
                "driver_state": fusion_res.state.value,
                "fatigue_score": fusion_res.score,
                "demo_sleep_override": self.demo_sleep_override,
                "virtual_driver_mode": self.virtual_driver_mode,
                "questionnaire": {
                    "kss": self.questionnaire_kss,
                    "risk": self.questionnaire_risk,
                },
                "calibration": {
                    **self.calibrator.profile.to_dict(),
                    "active": self.calibrator.active,
                    "progress": self.calibrator.progress(t_start),
                },
                "driver": {
                    "present": fusion_res.driver_present,
                    "face_detected": features.face_detected,
                    "eyes_closed": t_state.is_eyes_closed,
                    "normal_blink": t_state.normal_blink_pulse,
                    "long_blink": t_state.is_long_blink,
                    "microsleep": t_state.is_microsleep,
                    "yawning": t_state.is_yawning,
                    "eye_rub": t_state.is_eye_rubbing,
                    "looking_away": t_state.is_looking_away,
                    "head_nod": t_state.is_drowsy_head_nod,
                    "side_tilt": t_state.is_side_head_tilt,
                },
                "metrics": {
                    "ear": round(features.ear, 3),
                    "mar": round(features.mar, 3),
                    "perclos": t_state.perclos,
                    "blink_rate": t_state.blink_rate_per_min,
                    "blink_duration_ms": t_state.last_blink_duration_ms,
                    "avg_blink_duration_ms": t_state.avg_blink_duration_ms,
                    "yawn_count": t_state.yawn_count_window,
                    "eye_rub_count": t_state.eye_rub_count_window,
                    "microsleep_count": t_state.microsleep_count_session,
                    "head_yaw": t_state.rel_yaw,
                    "head_pitch": t_state.rel_pitch,
                    "head_roll": t_state.rel_roll,
                    "brightness": round(quality.mean_brightness, 1) if quality else 0.0,
                    "blur_score": round(quality.blur_score, 1) if quality else 0.0,
                    "face_quality": features.face_quality_pct,
                },
                "sensors": {
                    "camera_active": camera_open,
                    "camera_usable": bool(quality and quality.is_usable),
                    "camera_fault": fusion_res.camera_fault,
                    "camera_reason": quality.reason if quality else "Disconnected",
                    "uno_connected": hw.uno_connected,
                    "port_name": hw.port_name,
                    "serial_fault": fusion_res.serial_fault,
                    "mpu_healthy": hw.mpu_healthy,
                    "mpu_fault": fusion_res.mpu_fault,
                    "ir_present": hw.ir_present,
                    "ir_fault": fusion_res.ir_fault,
                    "steering_input": hw.steering_input,
                    "mpu_roll_deg": hw.mpu_roll_deg,
                    "mpu_pitch_deg": hw.mpu_pitch_deg,
                    "ax_g": hw.ax_g,
                    "ay_g": hw.ay_g,
                    "az_g": hw.az_g,
                    "gx_dps": hw.gx_dps,
                    "gy_dps": hw.gy_dps,
                    "gz_dps": hw.gz_dps,
                    "wobble_score": hw.wobble_score,
                    "buzzer_mode": hw.buzzer_mode,
                    "virtual_steer_active": hw.virtual_steer_active,
                    "show_normalized": bool(self.vision and self.vision.show_normalized),
                    "fps": round(fps_ema, 1),
                },
                "latency": {
                    "cv_ms": proc_ms,
                    "serial_rtt_ms": hw.serial_rtt_ms,
                    "packet_age_ms": hw.packet_age_ms,
                },
                "vehicle": asdict(veh_state),
                "recovery": rec_status.to_dict(),
                "emergency": sos_status.to_dict(),
                "contributing_factors": fusion_res.contributing_factors,
                "active_alerts": fusion_res.alert_messages,
                "fatigue_history": fatigue_hist,
                "timeline": timeline,
            }

            self.blackbox.record_tick(payload)
            with self._lock:
                self._latest_state = payload
                self._last_temporal_counts = {
                    "microsleep_count_session": t_state.microsleep_count_session,
                    "yawn_count_window": t_state.yawn_count_window,
                    "eye_rub_count_window": t_state.eye_rub_count_window,
                }

            elapsed = time.time() - t_start
            sleep_for = target_dt - elapsed
            if sleep_for > 0:
                time.sleep(sleep_for)

    def get_state(self) -> dict:
        with self._lock:
            return dict(self._latest_state) if self._latest_state else {"timestamp": time.time(), "session_active": False}

    def get_summary(self) -> dict:
        with self._lock:
            counts = dict(self._last_temporal_counts)
        return self.blackbox.get_summary(counts)

    def export_trip(self, fmt: str) -> tuple[str, str, str]:
        with self._lock:
            counts = dict(self._last_temporal_counts)
        trip_id = self.blackbox.trip_id
        if fmt == "csv":
            return self.blackbox.export_csv(), "text/csv", f"{trip_id}.csv"
        return self.blackbox.export_json(counts), "application/json", f"{trip_id}.json"


orchestrator = CpsOrchestrator(start_hardware=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        yield
    finally:
        orchestrator.stop()


# Only pages served from this laptop may read the API or send commands.
LOCAL_ORIGIN = r"https?://(localhost|127\.0\.0\.1)(:\d+)?"

app = FastAPI(title="SEE Cyber-Physical Driver Safety API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=LOCAL_ORIGIN,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def api_health():
    return {"status": "ok", "timestamp": time.time()}


@app.get("/api/state")
def api_state():
    return JSONResponse(orchestrator.get_state())


@app.post("/api/command")
def api_command(payload: dict):
    return JSONResponse(orchestrator.handle_command(payload))


@app.get("/api/trip/summary")
def api_trip_summary():
    return JSONResponse(orchestrator.get_summary())


@app.get("/api/emergency/config")
def api_emergency_config():
    return JSONResponse(orchestrator.emergency.get_config_safe())


@app.get("/api/trip/export")
def api_trip_export(format: str = Query("csv", pattern="^(csv|json)$")):
    content, media_type, filename = orchestrator.export_trip(format)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/video_feed")
def video_feed():
    def generate():
        while True:
            if orchestrator.vision is not None:
                jpg = orchestrator.vision.get_latest_jpeg()
            else:
                jpg = b""
            if jpg:
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n\r\n" + jpg + b"\r\n"
                )
            time.sleep(0.04)

    return StreamingResponse(generate(), media_type="multipart/x-mixed-replace; boundary=frame")


@app.websocket("/ws/telemetry")
async def websocket_telemetry(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and not re.fullmatch(LOCAL_ORIGIN, origin):
        await ws.close(code=1008)
        return
    await ws.accept()

    async def reader():
        try:
            while True:
                msg = await ws.receive_text()
                try:
                    cmd = json.loads(msg)
                    if isinstance(cmd, dict) and "action" in cmd:
                        orchestrator.handle_command(cmd)
                except Exception:
                    pass
        except WebSocketDisconnect:
            pass
        except Exception:
            pass

    reader_task = asyncio.create_task(reader())
    try:
        while True:
            state = orchestrator.get_state()
            if state:
                await ws.send_json(state)
            await asyncio.sleep(0.05)  # 20 Hz real-time telemetry
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        reader_task.cancel()
