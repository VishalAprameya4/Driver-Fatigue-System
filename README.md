# SEE — Cyber-Physical Driver Safety System with Autonomous Safe-Parking & Emergency Intervention

A rebuilt, closed-loop **Cyber-Physical System (CPS)** combining **Arduino Uno** physical sensing/actuation, real-time computer vision, a **3D Highway Digital Twin**, autonomous **Safe Roadside Parking**, closed-loop driver recovery verification, fault tolerance, and automated emergency dispatch.

*(Original prototype files in `CODE/`, `SEE/`, and root `main.py` are preserved untouched.)*

---

## 1. Hardware Wiring (Arduino Uno)

Flash `firmware/uno_cps_node/uno_cps_node.ino` to your **Arduino Uno** via Arduino IDE (no external MPU6050 library required—uses built-in `Wire.h`).

| Component | Arduino Uno Pin | Notes |
|---|---|---|
| **MPU6050 VCC** | `5V` | Or `3.3V` if module lacks onboard regulator |
| **MPU6050 GND** | `GND` | Common ground |
| **MPU6050 SDA** | `A4` | Hardware I2C SDA |
| **MPU6050 SCL** | `A5` | Hardware I2C SCL |
| **IR Sensor OUT** | `D2` | Active-LOW (`IR_ACTIVE_LOW = 1`, 300 ms debounced) |
| **Buzzer (+)** | `D8` | Avoids D13 bootloader reset blink chirps |
| **Buzzer (-)** | `GND` | |
| **Laptop Webcam** | USB | Captured by OpenCV + MediaPipe |

---

## 2. Running the System

### One-Click Launch (Recommended)
- **Windows:** Double-click **[LAUNCH_SEE_CPS.bat](LAUNCH_SEE_CPS.bat)** in File Explorer. It automatically sets up dependencies if needed, launches the FastAPI backend and React/3D frontend, waits for both to come online, and opens `http://localhost:5173` directly in your browser.
- **Linux / WSL:** Run `bash LAUNCH_SEE_CPS.sh` (or `./LAUNCH_SEE_CPS.sh`).

### Manual Two-Terminal Launch
### Terminal 1 — FastAPI Backend + CV + Arduino Serial Bridge
- **Windows PowerShell:**
  ```powershell
  .\start_backend.ps1
  ```
- **Linux / WSL:**
  ```bash
  bash start_backend.sh
  ```
Backend exposes:
- WebSocket Telemetry (20 Hz): `ws://127.0.0.1:8000/ws/telemetry`
- Live Annotated MJPEG Stream: `http://127.0.0.1:8000/video_feed`
- Black-Box Export: `/api/trip/summary` & `/api/trip/export?format=csv|json`

### Terminal 2 — React + Three.js 3D Dashboard
- **Windows PowerShell:**
  ```powershell
  .\start_frontend.ps1
  ```
- **Linux / WSL:**
  ```bash
  bash start_frontend.sh
  ```
Open `http://localhost:5173`.

---

## 3. Emergency Communication Setup (Optional)

Copy `backend/.env.example` to `backend/.env` (or use the **SOS Setup** button in the dashboard header):
- **Telegram Bot API (Free):** Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
- **Twilio Voice / SMS (Test Contact Only):** Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and `EMERGENCY_CONTACT_NUMBER`.
- **Safety Guarantee:** Police/112 dispatch is strictly **simulated** on the dashboard during demos; public emergency shortcodes (`100`, `112`, `911`, `999`) are explicitly blocked in code.

---

## 4. Key CPS Capabilities Implemented

1. **Physical MPU6050 Steering Control**: 20 Hz complementary-filtered roll angle + zero calibration + deadzone + EMA smoothing controls the 3D ego car directly (fatigue never injects artificial wobble).
2. **3D Highway Digital Twin**: 3-lane highway + emergency shoulder, dynamic NPC traffic, forward AEB radar, side merge-gap radar, steering wheel HUD, speedometer, brake & hazard lights, and side-by-side live MJPEG camera feed.
3. **Autonomous Safe Roadside Parking**: Persistent `CRITICAL` fatigue engages hazard lights, slows down, scans right-lane traffic clearances (yielding if blocked), merges lane-by-lane to the roadside shoulder, and brakes smoothly to `0 km/h` (`PARKED_SAFE`).
4. **Closed-Loop Driver Response Verification**: Intervention latches until the driver sustains `4.0 s` of alert eye/pose checks **and** clicks **Resume Manual Control**.
5. **Automated eCall / SOS**: Persistent unresponsiveness starts a `10 s` voice + buzzer countdown before triggering simulated 112 dispatch + configured Telegram/Twilio alerts with GPS location.
6. **Adaptive Calibration & Fault Tolerance**: 8 s startup calibration (EAR, MAR, head pose, MPU zero), IR+vision presence consensus, camera/serial watchdogs (`DEGRADED` mode), real `PING/PONG` RTT latency, and CSV/JSON black-box trip export.
