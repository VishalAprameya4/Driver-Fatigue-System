"""
blackbox.py
-----------
Black-box trip recorder writing timestamped telemetry rows and event transitions
to JSONL with CSV / JSON export and post-trip summary analytics.
"""

import csv
from datetime import datetime
import io
import json
from pathlib import Path
import threading
import time
from typing import Optional

from config import LOGS_DIR


CSV_FIELDS = [
    "timestamp",
    "iso_time",
    "event_type",
    "risk_state",
    "control_mode",
    "fatigue_score",
    "ear",
    "mar",
    "perclos",
    "blink_rate_per_min",
    "last_blink_duration_ms",
    "yawn_count",
    "eye_rub_count",
    "head_yaw",
    "head_pitch",
    "head_roll",
    "mpu_steer",
    "mpu_roll_deg",
    "ir_present",
    "speed_kmh",
    "lane",
    "sos_state",
    "contact_call_status",
    "driver_call_status",
    "recovery_phase",
    "cv_latency_ms",
    "serial_rtt_ms",
    "faults",
]


class BlackBoxRecorder:
    def __init__(self, logs_dir: Path = LOGS_DIR, sample_interval_s: float = 0.5):
        self.logs_dir = logs_dir
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        self.sample_interval_s = sample_interval_s
        self._lock = threading.Lock()
        self.start_new_trip()

    def start_new_trip(self) -> None:
        with self._lock:
            self.trip_id = datetime.now().strftime("trip_%Y%m%d_%H%M%S")
            self.log_path = self.logs_dir / f"{self.trip_id}.jsonl"
            self.started_at = time.time()
            self._last_sample_ts = 0.0
            self._prev_risk = None
            self._prev_mode = None
            self._prev_sos = None
            self._prev_call_statuses = None
            self._prev_recovery = None

            self.records: list[dict] = []
            self.fatigue_history: list[dict] = []
            self.timeline: list[dict] = []
            self.stats = {
                "max_fatigue_score": 0.0,
                "score_sum": 0.0,
                "score_count": 0,
                "lka_interventions": 0,
                "safe_park_events": 0,
                "sos_dispatches": 0,
                "recovery_verifications": 0,
                "sensor_faults": 0,
            }
            self._append_timeline_locked("Trip recording initialized", "INFO")

    def _append_timeline_locked(self, event: str, level: str) -> None:
        self.timeline.append({
            "timestamp": time.time(),
            "time_str": datetime.now().strftime("%H:%M:%S"),
            "event": event,
            "type": level,
        })
        if len(self.timeline) > 80:
            self.timeline = self.timeline[-80:]

    def log_event(self, event: str, level: str = "INFO") -> None:
        with self._lock:
            self._append_timeline_locked(event, level)

    def record_tick(self, payload: dict) -> None:
        now = payload["timestamp"]
        risk = payload["driver_state"]
        mode = payload["vehicle"]["control_mode"]
        sos = payload["emergency"]["state"]
        rec_phase = payload["recovery"]["phase"]

        with self._lock:
            score = float(payload["fatigue_score"])
            self.stats["max_fatigue_score"] = max(self.stats["max_fatigue_score"], score)
            self.stats["score_sum"] += score
            self.stats["score_count"] += 1

            transitions = []
            if self._prev_risk != risk:
                transitions.append(f"Risk -> {risk}")
                level = "CRITICAL" if risk in ("CRITICAL", "DEGRADED") else ("WARNING" if risk == "WARNING" else ("CAUTION" if risk == "CAUTION" else "INFO"))
                self._append_timeline_locked(f"Driver risk state: {risk} (score {score:.0f})", level)
                if risk == "DEGRADED":
                    self.stats["sensor_faults"] += 1
            if self._prev_mode != mode:
                transitions.append(f"Control -> {mode}")
                if mode == "ASSISTED_LKA":
                    self.stats["lka_interventions"] += 1
                    self._append_timeline_locked("Lane-Keeping Assist & Speed Cap engaged", "WARNING")
                elif mode in ("SAFE_PARK_SCAN", "SAFE_PARK_MERGE"):
                    if self._prev_mode not in ("SAFE_PARK_SCAN", "SAFE_PARK_MERGE"):
                        self.stats["safe_park_events"] += 1
                        self._append_timeline_locked("Autonomous Safe Roadside Parking initiated", "CRITICAL")
                elif mode == "PARKED_SAFE":
                    self._append_timeline_locked("Vehicle safely parked on roadside shoulder", "CRITICAL")
            if self._prev_sos != sos:
                transitions.append(f"SOS -> {sos}")
                incident_id = payload["emergency"].get("incident_id") or ""
                test_run = incident_id.startswith(("TEST-", "DEMO-"))
                label = "Test SOS" if test_run else "Emergency SOS"
                level = "INFO" if test_run else "CRITICAL"
                if sos == "COUNTDOWN":
                    self._append_timeline_locked(f"{label} countdown started", level)
                elif sos == "DISPATCHED":
                    self.stats["sos_dispatches"] += 1
                    self._append_timeline_locked(f"{label} activated", level)
                elif sos == "ABORTED":
                    self._append_timeline_locked("Emergency SOS aborted by driver", "INFO")
            call_statuses = tuple(payload["emergency"].get(key) for key in ("contact_call_status", "driver_call_status"))
            if self._prev_call_statuses != call_statuses:
                for label, status in zip(("Emergency contact call", "Driver call"), call_statuses):
                    if status and status != "STANDBY":
                        transitions.append(f"{label} -> {status}")
                self._prev_call_statuses = call_statuses
            if self._prev_recovery != rec_phase and payload["recovery"]["manual_release_pulse"]:
                self.stats["recovery_verifications"] += 1
                self._append_timeline_locked("Driver alertness verified — manual control restored", "INFO")

            self._prev_risk = risk
            self._prev_mode = mode
            self._prev_sos = sos
            self._prev_recovery = rec_phase

            should_sample = bool(transitions) or ((now - self._last_sample_ts) >= self.sample_interval_s)
            if not should_sample:
                return
            self._last_sample_ts = now

            if not self.fatigue_history or (now - self.fatigue_history[-1]["timestamp"]) >= 1.0:
                self.fatigue_history.append({
                    "timestamp": now,
                    "score": round(score, 1),
                    "speed": payload["vehicle"]["speed_kmh"],
                })
                if len(self.fatigue_history) > 180:
                    self.fatigue_history = self.fatigue_history[-180:]

            faults = []
            if payload["sensors"]["camera_fault"]:
                faults.append("CAMERA")
            if payload["sensors"]["serial_fault"]:
                faults.append("UNO_SERIAL")
            if payload["sensors"]["mpu_fault"]:
                faults.append("MPU6050")
            if payload["sensors"]["ir_fault"]:
                faults.append("IR")

            row = {
                "timestamp": round(now, 3),
                "iso_time": datetime.fromtimestamp(now).isoformat(timespec="milliseconds"),
                "event_type": "; ".join(transitions) if transitions else "TELEMETRY",
                "risk_state": risk,
                "control_mode": mode,
                "fatigue_score": score,
                "ear": payload["metrics"]["ear"],
                "mar": payload["metrics"]["mar"],
                "perclos": payload["metrics"]["perclos"],
                "blink_rate_per_min": payload["metrics"]["blink_rate"],
                "last_blink_duration_ms": payload["metrics"]["blink_duration_ms"],
                "yawn_count": payload["metrics"]["yawn_count"],
                "eye_rub_count": payload["metrics"]["eye_rub_count"],
                "head_yaw": payload["metrics"]["head_yaw"],
                "head_pitch": payload["metrics"]["head_pitch"],
                "head_roll": payload["metrics"]["head_roll"],
                "mpu_steer": payload["sensors"]["steering_input"],
                "mpu_roll_deg": payload["sensors"]["mpu_roll_deg"],
                "ir_present": payload["sensors"]["ir_present"],
                "speed_kmh": payload["vehicle"]["speed_kmh"],
                "lane": payload["vehicle"]["current_lane"],
                "sos_state": sos,
                "contact_call_status": call_statuses[0],
                "driver_call_status": call_statuses[1],
                "recovery_phase": rec_phase,
                "cv_latency_ms": payload["latency"]["cv_ms"],
                "serial_rtt_ms": payload["latency"]["serial_rtt_ms"],
                "faults": ",".join(faults),
            }
            self.records.append(row)
            if len(self.records) > 5000:
                self.records = self.records[-5000:]

            try:
                with open(self.log_path, "a", encoding="utf-8") as f:
                    f.write(json.dumps(row) + "\n")
            except Exception:
                pass

    def get_recent_history(self) -> tuple[list[dict], list[dict]]:
        with self._lock:
            return list(self.fatigue_history), list(self.timeline)

    def get_summary(self, temporal_counts: Optional[dict] = None) -> dict:
        with self._lock:
            cnt = max(1, self.stats["score_count"])
            avg_score = round(self.stats["score_sum"] / cnt, 1)
            return {
                "trip_id": self.trip_id,
                "duration_s": round(time.time() - self.started_at, 1),
                "total_samples": len(self.records),
                "max_fatigue_score": round(self.stats["max_fatigue_score"], 1),
                "avg_fatigue_score": avg_score,
                "lka_interventions": self.stats["lka_interventions"],
                "safe_park_events": self.stats["safe_park_events"],
                "sos_dispatches": self.stats["sos_dispatches"],
                "recovery_verifications": self.stats["recovery_verifications"],
                "sensor_faults": self.stats["sensor_faults"],
                "microsleep_events": (temporal_counts or {}).get("microsleep_count_session", 0),
                "yawn_events": (temporal_counts or {}).get("yawn_count_window", 0),
                "eye_rub_events": (temporal_counts or {}).get("eye_rub_count_window", 0),
                "log_file": str(self.log_path.name),
                "recent_events": list(reversed(self.timeline[-25:])),
            }

    def export_csv(self) -> str:
        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=CSV_FIELDS)
        writer.writeheader()
        with self._lock:
            for row in self.records:
                writer.writerow({k: row.get(k, "") for k in CSV_FIELDS})
        return buf.getvalue()

    def export_json(self, temporal_counts: Optional[dict] = None) -> str:
        summary = self.get_summary(temporal_counts)
        with self._lock:
            data = {
                "summary": summary,
                "timeline": self.timeline,
                "records": self.records,
            }
        return json.dumps(data, indent=2)
