"""
config.py
---------
Central configuration and environment loader for the SEE CPS backend.
Loads optional overrides from backend/.env without requiring external packages.
"""

from dataclasses import dataclass, field
from pathlib import Path
import os
from exotel_voice import ExotelVoice

BACKEND_DIR = Path(__file__).resolve().parent
LOGS_DIR = BACKEND_DIR / "logs"
LOGS_DIR.mkdir(parents=True, exist_ok=True)


def _load_dotenv(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


_load_dotenv(BACKEND_DIR / ".env")


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


@dataclass
class Settings:
    # Server
    host: str = os.getenv("SEE_HOST", "127.0.0.1")
    port: int = int(os.getenv("SEE_PORT", "8000"))

    # Camera
    camera_index: int = int(os.getenv("SEE_CAMERA_INDEX", "0"))
    camera_width: int = int(os.getenv("SEE_CAMERA_WIDTH", "960"))
    camera_height: int = int(os.getenv("SEE_CAMERA_HEIGHT", "540"))
    loop_hz: float = float(os.getenv("SEE_LOOP_HZ", "25.0"))

    # Arduino Uno Serial
    serial_port: str = os.getenv("SEE_SERIAL_PORT", "AUTO")
    serial_baud: int = int(os.getenv("SEE_SERIAL_BAUD", "115200"))
    serial_timeout_s: float = 1.5
    camera_fault_timeout_s: float = 2.0

    # Steering / MPU6050
    mpu_deadzone_deg: float = 3.0
    mpu_max_steer_deg: float = 35.0
    mpu_ema_alpha: float = 0.30
    mpu_invert_steer: bool = _env_bool("SEE_MPU_INVERT", False)

    # Vehicle Simulation
    cruise_speed_kmh: float = 82.0
    warning_speed_cap_kmh: float = 50.0
    degraded_speed_cap_kmh: float = 42.0
    lane_width_m: float = 3.6
    shoulder_x_m: float = 7.4

    # Emergency / SOS (Simulated 112 + Real Telegram/Twilio)
    simulate_police_112: bool = True
    unresponsive_trigger_s: float = 4.0
    sos_countdown_s: float = 10.0

    telegram_bot_token: str = os.getenv("TELEGRAM_BOT_TOKEN", "")
    telegram_chat_id: str = os.getenv("TELEGRAM_CHAT_ID", "")

    twilio_account_sid: str = os.getenv("TWILIO_ACCOUNT_SID", "")
    twilio_auth_token: str = os.getenv("TWILIO_AUTH_TOKEN", "")
    twilio_from_number: str = os.getenv("TWILIO_FROM_NUMBER", "")
    # Speak the real emergency message on Twilio test and demo calls too.
    sos_full_alert_on_tests: bool = _env_bool("SOS_FULL_ALERT_ON_TESTS", False)
    sos_voice_provider: str = os.getenv("SOS_VOICE_PROVIDER", "twilio")
    exotel_voice: ExotelVoice = field(default_factory=lambda: ExotelVoice(
        account_sid=os.getenv("EXOTEL_ACCOUNT_SID", ""),
        api_key=os.getenv("EXOTEL_API_KEY", ""),
        api_token=os.getenv("EXOTEL_API_TOKEN", ""),
        from_number=os.getenv("EXOTEL_FROM_NUMBER", ""),
        region=os.getenv("EXOTEL_REGION", "mumbai"),
        flow_id=os.getenv("EXOTEL_FLOW_ID", ""),
        test_flow_id=os.getenv("EXOTEL_TEST_FLOW_ID", ""),
        sms_trial=os.getenv("EXOTEL_SMS_TRIAL", "off"),
        sms_sender=os.getenv("EXOTEL_SMS_SENDER", ""),
        sms_entity_id=os.getenv("EXOTEL_SMS_ENTITY_ID", ""),
        sms_template_id=os.getenv("EXOTEL_SMS_TEMPLATE_ID", ""),
        sms_body=os.getenv("EXOTEL_SMS_BODY", ""),
    ))
    emergency_contact_number: str = os.getenv("EMERGENCY_CONTACT_NUMBER", "")
    emergency_contact_name: str = os.getenv("EMERGENCY_CONTACT_NAME", "Emergency Contact")
    driver_phone_number: str = os.getenv("DRIVER_PHONE_NUMBER", "")
    driver_name: str = os.getenv("SEE_DRIVER_NAME", "Driver #1")
    vehicle_id: str = os.getenv("SEE_VEHICLE_ID", "SEE-HIL-01")
    fallback_location_label: str = os.getenv("SEE_LOCATION_LABEL", "NH-48 Highway Corridor (Demo GPS)")

    # Recovery Verification
    recovery_hold_seconds: float = 4.0


settings = Settings()
