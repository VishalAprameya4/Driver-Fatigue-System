"""
hardware_serial.py
------------------
Bidirectional USB Serial interface to the Arduino Uno CPS Node.

Features:
- Auto-discovers Arduino Uno / CH340 / USB-UART ports on Windows and Linux.
- Handles Arduino Uno DTR reset delay (waits for UNO_READY handshake).
- Parses 20 Hz 6-axis MPU6050 telemetry with optional legacy IR data.
- Runs a complementary filter for smooth continuous steering roll/pitch angles
  plus zero-offset calibration, deadzone, and EMA smoothing.
- Measures real round-trip communication latency via PING/PONG.
- Monitors serial watchdog timeout and MPU6050 I2C health.
"""

from dataclasses import dataclass
import math
import threading
import time
from typing import Optional

try:
    import serial
    from serial.tools import list_ports
except ImportError:  # pragma: no cover
    serial = None
    list_ports = None


@dataclass
class HardwareTelemetry:
    uno_connected: bool = False
    port_name: str = "DISCONNECTED"
    ir_present: Optional[bool] = None
    mpu_healthy: bool = False
    steering_input: float = 0.0     # -1.0 (left) .. +1.0 (right), from MPU tilt/virtual fallback
    mpu_roll_deg: float = 0.0       # calibrated roll angle
    mpu_pitch_deg: float = 0.0      # calibrated pitch angle
    raw_roll_deg: float = 0.0
    raw_pitch_deg: float = 0.0
    ax_g: float = 0.0
    ay_g: float = 0.0
    az_g: float = 1.0
    gx_dps: float = 0.0
    gy_dps: float = 0.0
    gz_dps: float = 0.0
    wobble_score: float = 0.0       # 0-100 dynamic agitation score
    serial_rtt_ms: Optional[float] = None
    packet_age_ms: Optional[float] = None
    packets_rx: int = 0
    buzzer_mode: str = "SAFE"
    virtual_steer_active: bool = False
    fault_reason: str = ""


class HardwareSerialManager:
    MODE_TO_CMD = {
        "SAFE": "CMD:SAFE",
        "CAUTION": "CMD:CAUT",
        "WARNING": "CMD:WARN",
        "CRITICAL": "CMD:CRIT",
        "EMERGENCY": "CMD:EMG",
    }

    def __init__(
        self,
        port: str = "AUTO",
        baud: int = 115200,
        timeout_s: float = 1.5,
        deadzone_deg: float = 3.0,
        max_steer_deg: float = 35.0,
        ema_alpha: float = 0.30,
        invert_steer: bool = False,
    ):
        self.configured_port = port
        self.baud = baud
        self.timeout_s = timeout_s
        self.deadzone_deg = deadzone_deg
        self.max_steer_deg = max_steer_deg
        self.ema_alpha = ema_alpha
        self.invert_steer = invert_steer

        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._conn = None

        # Complementary filter & calibration state
        self._filter_roll = 0.0
        self._filter_pitch = 0.0
        self._filter_initialized = False
        self._auto_zero_done = False
        self._zero_roll = 0.0
        self._zero_pitch = 0.0
        self._smoothed_steer = 0.0
        self._wobble_ema = 0.0
        self._last_sample_ts = None

        # Watchdog & ping state
        self._last_rx_ts = 0.0
        self._port_opened_ts = 0.0
        self._ever_connected = False
        self._last_ping_ts = 0.0
        self._ping_seq = 0
        self._pending_pings: dict[str, float] = {}
        self._desired_mode = "SAFE"
        self._last_sent_mode = None
        self._last_mode_send_ts = 0.0
        self._pending_commands: list[str] = []

        # Virtual steering fallback (when Uno not attached during software demos)
        self._virtual_steer: Optional[float] = None

        self._state = HardwareTelemetry()

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run_loop, name="UnoSerialThread", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread:
            self._thread.join(timeout=1.5)
        self._close_serial()

    def set_mode(self, mode: str) -> None:
        normalized = mode.upper()
        if normalized not in self.MODE_TO_CMD:
            normalized = "SAFE"
        with self._lock:
            self._desired_mode = normalized

    def _capture_steering_zero(self) -> None:
        self._zero_roll = self._filter_roll
        self._zero_pitch = self._filter_pitch
        self._smoothed_steer = 0.0
        self._state.steering_input = 0.0
        self._state.mpu_roll_deg = 0.0
        self._state.mpu_pitch_deg = 0.0
        self._auto_zero_done = True

    def calibrate_zero(self) -> Optional[dict]:
        with self._lock:
            if (
                self._conn is None
                or not self._state.mpu_healthy
                or self._last_sample_ts is None
                or time.time() - self._last_sample_ts > self.timeout_s
            ):
                return None
            self._capture_steering_zero()
            self._pending_commands.append("CMD:CAL")
            return {"zero_roll": round(self._zero_roll, 2), "zero_pitch": round(self._zero_pitch, 2)}

    def set_virtual_steering(self, steer: Optional[float]) -> None:
        with self._lock:
            if steer is None:
                self._virtual_steer = None
            else:
                self._virtual_steer = max(-1.0, min(1.0, float(steer)))

    def get_telemetry(self, now: Optional[float] = None) -> HardwareTelemetry:
        ts_now = now if now is not None else time.time()
        with self._lock:
            age_ms = ((ts_now - self._last_rx_ts) * 1000.0) if self._last_rx_ts > 0 else None
            connected = self._conn is not None and age_ms is not None and (age_ms / 1000.0) <= self.timeout_s
            self._state.uno_connected = connected
            self._state.packet_age_ms = round(age_ms, 1) if age_ms is not None else None

            if not connected:
                if self._ever_connected:
                    self._state.fault_reason = "Arduino Uno serial heartbeat timeout"
                else:
                    self._state.fault_reason = "Arduino Uno not detected on USB serial"
                self._state.mpu_healthy = False
                if self._virtual_steer is not None:
                    self._state.steering_input = self._virtual_steer
                    self._state.virtual_steer_active = True
                else:
                    self._state.steering_input = 0.0
                    self._state.virtual_steer_active = False
            else:
                self._state.virtual_steer_active = False
                if not self._state.mpu_healthy:
                    self._state.fault_reason = "MPU6050 I2C read failure on Arduino Uno"
                    self._state.steering_input = 0.0
                    if self._virtual_steer is not None:
                        self._state.steering_input = self._virtual_steer
                        self._state.virtual_steer_active = True
                else:
                    self._state.fault_reason = ""

            return HardwareTelemetry(**self._state.__dict__)

    def _discover_port(self) -> Optional[str]:
        if serial is None or list_ports is None:
            return None
        if self.configured_port and self.configured_port.upper() != "AUTO":
            return self.configured_port

        candidates = list(list_ports.comports())
        preferred = []
        fallback = []
        keywords = ("arduino", "uno", "ch340", "cp210", "usb serial", "usb-serial", "ttyacm", "ttyusb")
        for p in candidates:
            dev = p.device or ""
            desc = f"{p.description or ''} {p.manufacturer or ''} {dev}".lower()
            if "bluetooth" in desc or dev.startswith("/dev/ttyS"):
                continue
            if any(k in desc for k in keywords):
                preferred.append(dev)
            elif dev.startswith("COM") or "tty" in dev:
                fallback.append(dev)
        return preferred[0] if preferred else (fallback[0] if fallback else None)

    def _close_serial(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except Exception:
                pass
            self._conn = None

    def _open_serial(self) -> bool:
        if serial is None:
            return False
        port = self._discover_port()
        if not port:
            return False
        try:
            self._conn = serial.Serial(port, self.baud, timeout=0.1, write_timeout=0.2)
            with self._lock:
                self._port_opened_ts = time.time()
                self._last_rx_ts = 0.0
                self._last_sample_ts = None
                self._filter_initialized = False
                self._smoothed_steer = 0.0
                self._state.mpu_healthy = False
                self._state.serial_rtt_ms = None
                self._pending_pings.clear()
                self._last_sent_mode = None
            # Arduino Uno resets on DTR open; wait briefly for UNO_READY
            deadline = time.time() + 2.5
            while time.time() < deadline and not self._stop_event.is_set():
                line = self._conn.readline().decode("utf-8", errors="ignore").strip()
                if line == "UNO_READY" or line.startswith("TEL,"):
                    with self._lock:
                        self._state.port_name = port
                    if line.startswith("TEL,"):
                        self.ingest_line(line)
                    return True
            # Accept port even if boot text scrolled past, wait for TEL
            with self._lock:
                self._state.port_name = port
            return True
        except Exception:
            self._close_serial()
            return False

    def _send_line(self, text: str) -> None:
        if self._conn is None:
            return
        try:
            self._conn.write((text + "\n").encode("ascii"))
        except Exception:
            self._close_serial()

    def _run_loop(self) -> None:
        while not self._stop_event.is_set():
            if self._conn is None:
                if not self._open_serial():
                    time.sleep(1.2)
                    continue

            now = time.time()
            # Read any incoming telemetry lines
            try:
                while self._conn is not None and self._conn.in_waiting > 0:
                    raw = self._conn.readline().decode("utf-8", errors="ignore").strip()
                    if raw:
                        self.ingest_line(raw, now=time.time())
            except Exception:
                self._close_serial()
                continue

            # Send pending one-shot commands & mode updates
            to_send = []
            with self._lock:
                if self._pending_commands:
                    to_send.extend(self._pending_commands)
                    self._pending_commands.clear()
                desired = self._desired_mode
                if desired != self._last_sent_mode or (now - self._last_mode_send_ts) >= 0.5:
                    to_send.append(self.MODE_TO_CMD[desired])
                    self._last_sent_mode = desired
                    self._last_mode_send_ts = now
                    self._state.buzzer_mode = desired

                if now - self._last_ping_ts >= 1.0:
                    self._ping_seq += 1
                    token = str(self._ping_seq)
                    self._pending_pings[token] = now
                    # prune stale pings
                    self._pending_pings = {k: v for k, v in self._pending_pings.items() if now - v < 5.0}
                    self._last_ping_ts = now
                    to_send.append(f"PING:{token}")

            for cmd in to_send:
                self._send_line(cmd)

            # Watchdog reconnect if stalled
            with self._lock:
                last_activity = self._last_rx_ts or self._port_opened_ts
                stalled = now - last_activity > self.timeout_s * 2.5
            if stalled:
                self._close_serial()
                time.sleep(0.5)
            else:
                time.sleep(0.015)

    def ingest_line(self, line: str, now: Optional[float] = None) -> None:
        """
        Parses a single serial line from Arduino Uno.
        Public for deterministic unit testing without physical hardware.
        """
        ts = now if now is not None else time.time()

        if line.startswith("PONG:"):
            token = line[5:].strip()
            with self._lock:
                sent_at = self._pending_pings.pop(token, None)
                if sent_at is not None:
                    self._state.serial_rtt_ms = round((ts - sent_at) * 1000.0, 1)
            return

        if not line.startswith("TEL,"):
            return

        parts = line.split(",")
        if len(parts) < 10:
            return

        try:
            _seq = int(parts[1])
            ir_value = int(parts[2])
            ir_present = None if ir_value == -1 else ir_value == 1
            mpu_ok = int(parts[3]) == 1
            ax_raw, ay_raw, az_raw = int(parts[4]), int(parts[5]), int(parts[6])
            gx_raw, gy_raw, gz_raw = int(parts[7]), int(parts[8]), int(parts[9])
        except ValueError:
            return

        ax_g = ax_raw / 16384.0
        ay_g = ay_raw / 16384.0
        az_g = az_raw / 16384.0
        gx_dps = gx_raw / 131.0
        gy_dps = gy_raw / 131.0
        gz_dps = gz_raw / 131.0

        with self._lock:
            self._last_rx_ts = ts
            self._ever_connected = True
            self._state.packets_rx += 1
            self._state.ir_present = ir_present
            self._state.mpu_healthy = mpu_ok
            self._state.ax_g = round(ax_g, 3)
            self._state.ay_g = round(ay_g, 3)
            self._state.az_g = round(az_g, 3)
            self._state.gx_dps = round(gx_dps, 2)
            self._state.gy_dps = round(gy_dps, 2)
            self._state.gz_dps = round(gz_dps, 2)

            if mpu_ok:
                dt = 0.05 if self._last_sample_ts is None else max(0.005, min(0.2, ts - self._last_sample_ts))
                self._last_sample_ts = ts

                roll_acc = math.degrees(math.atan2(ay_g, az_g))
                pitch_acc = math.degrees(math.atan2(-ax_g, math.sqrt(ay_g * ay_g + az_g * az_g) + 1e-6))

                if not self._filter_initialized:
                    self._filter_roll = roll_acc
                    self._filter_pitch = pitch_acc
                    self._filter_initialized = True
                else:
                    predicted_roll = self._filter_roll + gx_dps * dt
                    roll_error = math.remainder(roll_acc - predicted_roll, 360.0)
                    self._filter_roll = math.remainder(predicted_roll + 0.04 * roll_error, 360.0)
                    self._filter_pitch = 0.96 * (self._filter_pitch + gy_dps * dt) + 0.04 * pitch_acc

                if ir_present is None and not self._auto_zero_done:
                    self._capture_steering_zero()

                cal_roll = math.remainder(self._filter_roll - self._zero_roll, 360.0)
                cal_pitch = self._filter_pitch - self._zero_pitch

                self._state.raw_roll_deg = round(self._filter_roll, 2)
                self._state.raw_pitch_deg = round(self._filter_pitch, 2)
                self._state.mpu_roll_deg = round(cal_roll, 2)
                self._state.mpu_pitch_deg = round(cal_pitch, 2)

                # Deadzone + proportional steering mapping [-1, +1]
                if abs(cal_roll) <= self.deadzone_deg:
                    target_steer = 0.0
                else:
                    sign = 1.0 if cal_roll > 0 else -1.0
                    effective = abs(cal_roll) - self.deadzone_deg
                    span = max(5.0, self.max_steer_deg - self.deadzone_deg)
                    target_steer = sign * min(1.0, effective / span)

                if self.invert_steer:
                    target_steer = -target_steer

                self._smoothed_steer = (
                    self.ema_alpha * target_steer + (1.0 - self.ema_alpha) * self._smoothed_steer
                )
                self._state.steering_input = round(self._smoothed_steer, 3)

                # Wobble/agitation score from angular rate + dynamic linear accel deviation from 1g
                g_mag = math.sqrt(ax_g * ax_g + ay_g * ay_g + az_g * az_g)
                linear_jerk = abs(g_mag - 1.0) * 100.0
                gyro_mag = math.sqrt(gx_dps * gx_dps + gy_dps * gy_dps + gz_dps * gz_dps)
                instant_wobble = min(100.0, linear_jerk * 0.8 + max(0.0, gyro_mag - 12.0) * 0.45)
                self._wobble_ema = 0.25 * instant_wobble + 0.75 * self._wobble_ema
                self._state.wobble_score = round(self._wobble_ema, 1)
