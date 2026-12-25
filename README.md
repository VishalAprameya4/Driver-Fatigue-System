# SEE — Cyber-Physical Driver Safety System with Autonomous Safe-Parking & Emergency Intervention

A rebuilt, closed-loop **Cyber-Physical System (CPS)** combining **Arduino Uno** physical sensing/actuation, real-time computer vision, a **3D Highway Digital Twin**, autonomous **Safe Roadside Parking**, closed-loop driver recovery verification, fault tolerance, and automated emergency dispatch.

The Uno sketch is also available in `CODE/CODE.ino`.

---

## 1. Hardware Wiring (Arduino Uno)

Flash `firmware/uno_cps_node/uno_cps_node.ino` to your **Arduino Uno** via Arduino IDE (no external MPU6050 library required—uses built-in `Wire.h`).

| Component | Arduino Uno Pin | Notes |
|---|---|---|
| **MPU6050 VCC** | `5V` | Or `3.3V` if module lacks onboard regulator |
| **MPU6050 GND** | `GND` | Common ground |
| **MPU6050 SDA** | `A4` | Hardware I2C SDA |
| **MPU6050 SCL** | `A5` | Hardware I2C SCL |
| **Buzzer (+)** | `D8` | Avoids D13 bootloader reset blink chirps |
| **Buzzer (-)** | `GND` | |
| **Laptop Webcam** | USB | Captured by OpenCV + MediaPipe |

---

Hold the steering unit still in its intended straight-ahead position when pressing **Start monitoring**. The software uses the first healthy MPU6050 reading as the steering center. After moving or remounting the sensor, open **Setup** in the dashboard and select **Centre steering** while holding it still at the new center. Steering uses roll around the MPU6050’s X axis. If left and right are reversed, set `SEE_MPU_INVERT=1` in `backend/.env` and restart the backend.

## 2. Running the System

Install **64-bit Python 3.11**, **Node.js 22 LTS** (includes npm), and **Git**. For the physical hardware on Windows, use the Windows launcher so the backend can access the laptop webcam and Arduino COM port. Use Arduino IDE to upload the Uno sketch if the board needs flashing.

The GitHub repository is private. Clone it using a GitHub account with access:

```bash
git clone https://github.com/VishalAprameya4/Driver-Fatigue-System.git
cd Driver-Fatigue-System
```

The Windows launcher installs the Python and npm dependencies. For an explicit install from the repository root in PowerShell:

```powershell
py -3.11 -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci --prefix frontend
```

SOS provider credentials and phone numbers must be configured on each laptop. Git does not include `backend/.env`. See [Emergency Communication Setup](#3-emergency-communication-setup-optional).

### One-Click Launch (Recommended)
- **Windows:** Double-click **[LAUNCH_SEE_CPS.bat](LAUNCH_SEE_CPS.bat)** in File Explorer. It automatically sets up dependencies if needed, launches the FastAPI backend and React/3D frontend, waits for both to come online, and opens the dashboard in its own Chrome or Edge window on the fastest graphics chip in the laptop.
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
The backend accepts connections from this laptop only. Backend exposes:
- WebSocket Telemetry (20 Hz): `ws://127.0.0.1:8000/ws/telemetry`
- Live Annotated MJPEG Stream: `http://127.0.0.1:8000/video_feed`
- Black-Box Export: `/api/trip/summary` & `/api/trip/export?format=csv|json`

### Dashboard

The 3D scene fills the screen. Speed, road and driver numbers sit along the bottom, and one line at the top says what the car is correcting. Everything else is in the **Demo**, **Driver**, **Trip**, **SOS** and **Setup** panels. Press `V` to change camera, drag to look around, and double-click to reset the view.

**Graphics modes** (under **Setup → Graphics**). None of them draws below 1080 lines; only lighting and scenery detail change:

| Mode | Use it on | What changes |
|---|---|---|
| High | NVIDIA or AMD graphics card | Screen's own resolution, full lighting, reflections and shadows |
| Balanced | Built-in graphics | 1080p, real shadows, simpler lighting |
| CPU | No usable graphics chip | 1080p, basic lighting, no live shadows |

The launcher picks the fast graphics chip by itself. If you open `http://localhost:5173` in your normal browser instead, set that browser to **High performance** in Windows under **Settings → System → Display → Graphics**. Close other programs that use the graphics card, such as local AI models, before a demo: they take the same power and memory. For a manual launch at full speed, run `npm run build` and then `npm run preview` in `frontend`. Asset licences are in `frontend/public/assets/CREDITS.md`.

### Terminal 2 — React + Three.js 3D Dashboard
- **Windows PowerShell:**
  ```powershell
  .\start_frontend.ps1
  ```
- **Linux / WSL:**
  ```bash
  bash start_frontend.sh
  ```
Open `http://localhost:5173` and select **Start monitoring**. The camera, Arduino serial link, simulation and automatic alerts stay idle until then.

---

## 3. Emergency Communication Setup (Optional)

Open **SOS** in the dashboard to configure the current session, or copy `backend/.env.example` to `backend/.env` to load settings at startup.

- **Exotel calls:** Choose **Exotel** under **Provider**, or set `SOS_VOICE_PROVIDER=exotel`. Under **Exotel connection**, enter the account region, account SID, API key, API token, and your ExoPhone caller ID. Obtain the credentials in the Exotel dashboard under **Settings → API Settings**. Exotel trials can only dial numbers verified on the account. [Exotel setup](https://developer.exotel.com/docs/getting-started/quickstart-first-call)
- **Exotel call flows:** In App Bazaar, publish two flows, each with **Greeting → Hangup**. When the recipient answers a live SOS, play “Hello. This is an emergency call from [driver name]’s driver safety system. The system detected signs that [driver name] may have fallen asleep at the wheel. The driver did not respond to the alert. If it is safe to do so, please check on the driver right away.” To preview the same message in the test flow, start with “This is a test. No action is needed. Here is the emergency message.” Paste the numeric IDs in **Live greeting flow ID** and **Test greeting flow ID**. The sleep demo and manual tests use the test flow. [Exotel Greeting applet](https://docs.exotel.com/business-phone-system/greeting-applet) · [Call flow API](https://developer.exotel.com/docs/voice-v1/api-reference/connect-to-flow)
- **Exotel SMS:** Turn on **Use Exotel’s default trial SMS on tests** to send Exotel’s fixed test message to the verified emergency contact. Live SOS texts require the approved sender, DLT entity ID, template ID, and exact approved message body. To include a map link, use `https://maps.google.com/?q={#var#}` in the approved template. Give the dashboard location access on the driver’s device so a recent fix is available at dispatch. A GPS template is skipped when a recent fix is unavailable. [Exotel SMS API](https://developer.exotel.com/docs/sms-api/api-reference/send-sms) · [Exotel trial SMS](https://docs.exotel.com/messaging-apis/how-to-create-and-send-sms-on-your-exotel-trial-account)
- **Twilio calls:** Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM_NUMBER`. Use `EMERGENCY_CONTACT_NUMBER` and `DRIVER_PHONE_NUMBER` for the two recipients, both with a leading `+` and country code. Use numbers whose owners have agreed to receive the alerts. The emergency contact also receives an SMS request.
- **Telegram:** Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` to enable alerts in a chat.
- **Testing:** **Save and send test alerts** can ring the configured phones. The sleep demo also identifies its notifications as a test. With Twilio, set `SOS_FULL_ALERT_ON_TESTS=on` to hear the real emergency message instead; use it only when the contact knows a demo is running. The dashboard shows each call request separately. Accepted requests may still be unanswered or fail later.
- **112 / patrol:** Public emergency dispatch is simulated. The system blocks public emergency shortcodes from outgoing requests.

---

## 4. Bench Checks

- Calibrate with eyes open and look straight ahead. With usable tracking, close your eyes for about 2 s to verify quiet autopilot. Reopen them before 5 s to verify that quiet autopilot finishes centering in a safe lane, then returns manual steering without an SOS. For a sustained closure of about 5 s, verify the continuous buzzer, simulated roadside parking and the SOS countdown at the top of the screen. The configured call is requested once the 10 s countdown ends and the car has stopped on the shoulder. Reopening the eyes does not cancel an armed SOS. The explicit Cancel SOS button remains available. The sleep demo keeps counting until the demo is stopped, cancelled, or reset. Verifying alertness and clicking **Resume driving** re-arms SOS for the next episode. For another demo run, use **Reset trip** in the **Trip** panel, then **Put the driver to sleep** in the **Demo** panel. Use the sleep demo for a test-labelled call to a configured contact. Camera and serial faults show on the dashboard without sounding the Uno buzzer.
- Disconnect the Uno to verify steering returns to neutral and the dashboard reports degraded mode. Reconnect it and verify that steering resumes. If the mount shifted, select **Centre steering** in **Setup** again. Upload the updated sketch to enable the buzzer command timeout.
- Cover or disconnect the camera to verify the dashboard reports degraded mode. Uncover or reconnect it and confirm the live feed recovers. Use the test/demo SOS flow for bench runs.

## 5. Key CPS Capabilities Implemented

1. **Physical MPU6050 Steering Control**: 20 Hz complementary-filtered roll angle + zero calibration + deadzone + EMA smoothing controls the 3D ego car directly (fatigue never injects artificial wobble).
2. **3D Highway Digital Twin**: 3-lane highway + emergency shoulder, dynamic NPC traffic, forward AEB radar, side merge-gap radar, steering wheel HUD, speedometer, brake & hazard lights, and side-by-side live MJPEG camera feed.
3. **Autonomous Safe Roadside Parking**: Five seconds of confirmed eye closure engages the continuous buzzer and hazard lights, slows down, scans right-lane traffic clearances (yielding if blocked), merges lane-by-lane to the roadside shoulder, and brakes smoothly to `0 km/h` (`PARKED_SAFE`).
4. **Closed-Loop Driver Response Verification**: After sustained sleep, parking remains latched until the driver sustains `4.0 s` of alert eye/pose checks **and** clicks **Resume Manual Control**.
5. **Automated eCall / SOS**: Sustained sleep starts a `10 s` countdown, then requests configured Exotel or Twilio calls and optional Telegram notifications. Public 112 dispatch is simulated.
6. **Adaptive Calibration & Fault Tolerance**: 8 s driver baseline (EAR, MAR, head pose), MPU steering centering, webcam-based driver presence, camera/serial watchdogs (`DEGRADED` mode), real `PING/PONG` RTT latency, and CSV/JSON black-box trip export.
