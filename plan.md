# SEE — Cyber-Physical Driver Safety System with Autonomous Safe-Parking & Emergency Intervention

## Implementation Plan & System Architecture

> **Goal:** Rebuild and evolve the existing SEE prototype from a passive drowsiness monitor into a unified, closed-loop **Cyber-Physical System (CPS)** featuring physical sensing & actuation on an **Arduino Uno**, real-time computer vision, adaptive driver modeling, a **3D Highway Digital Twin with Autonomous Roadside Safe-Parking**, closed-loop recovery verification, automated emergency communication, fault tolerance, and black-box telemetry.

---

## 1. Hardware Stack & Physical Setup (Fixed — No New Purchases)

| Component | Role in CPS | Arduino Uno Wiring / Interface |
|---|---|---|
| **Arduino Uno** *(replaces ESP32)* | Real-time sensor acquisition, serial telemetry, physical buzzer actuation | USB Serial (`115200` baud, hardware UART) |
| **MPU6050 (6-axis IMU)** | Physical steering controller (continuous roll/tilt + gyro yaw/roll rates + accel) | I2C: `SDA -> A4`, `SCL -> A5`, `VCC -> 5V/3.3V`, `GND -> GND` |
| **IR Proximity Sensor** | Driver seat/presence sensing (debounced & fused with vision) | Digital Input: `OUT -> D2` (configurable) |
| **Active/Passive Buzzer** | Physical acoustic actuator (CAUTION chime, WARNING intermittent, CRITICAL/SOS continuous) | Digital/Timer Output: `+ -> D8`, `- -> GND` |
| **Laptop Webcam** | Facial & hand landmark capture for CV fatigue/attention monitoring | USB / OS camera (`cv2.VideoCapture`) |

### Important Arduino Uno Firmware Constraints
1. **No `Serial.printf` & No Heap `String` Churn:** ATmega328P has only **2 KB SRAM**. All serial formatting uses fixed-size `char` buffers and `Serial.print()` / `snprintf()`.
2. **DTR Auto-Reset Handshake:** Opening USB serial from Python resets the Uno (~1.5–2.0 s bootloader delay). The firmware emits `UNO_READY` on boot; the Python serial manager waits for this handshake before streaming or counting watchdog timeouts.
3. **Lightweight Sampling:** Sample MPU6050 & IR at 50 Hz (`20 ms` loop), debounce IR over `300 ms`, transmit compact telemetry lines at 20 Hz (`50 ms`), and run non-blocking `millis()` buzzer state patterns.

---

## 2. Clean Rebuild Architecture

Rather than patching mismatched schemas and stubbed scripts across old files, we will perform a **clean modular rebuild** (retaining only the proven CV math formulas from `preprocessing.py`, `features.py`, and `temporal.py`, plus the dark HUD visual theme from `SEE/Dashboard`).

```text
IDEA LAB EL/
├── firmware/
│   └── uno_cps_node/
│       └── uno_cps_node.ino        # Arduino Uno firmware (MPU6050 + IR + Buzzer + Ping/Pong)
├── backend/
│   ├── requirements.txt            # fastapi, uvicorn, websockets, pyserial, opencv, mediapipe, numpy, requests, twilio
│   ├── config.py                   # Thresholds, Twilio/Telegram env config, serial/camera settings
│   ├── hardware_serial.py          # PySerial Uno driver, DTR handshake, Ping/Pong RTT, watchdog, MPU calibration/EMA
│   ├── preprocessing.py            # LAB auto-gamma + CLAHE + frame quality gate (brightness/blur)
│   ├── vision.py                   # MediaPipe FaceMesh (478 pts) + Hands (eye-rub) + EAR/MAR/head-pose + MJPEG annotator
│   ├── calibration.py              # 8s startup adaptive calibration (personal EAR, MAR, neutral pose, MPU zero)
│   ├── temporal.py                 # Rolling windows: PERCLOS, blink rate & duration, microsleep, yawn, look-away, head-nod, eye-rub
│   ├── fusion.py                   # 5-state risk engine (NO_DRIVER, SAFE, CAUTION, WARNING, CRITICAL) + DEGRADED fault mode
│   ├── vehicle_sim.py              # Simulated highway, multi-lane traffic, collision avoidance, & Safe Roadside Parking controller
│   ├── recovery.py                 # Closed-loop intervention, escalation, safe-park state machine & sustained recovery verification
│   ├── emergency.py                # Unresponsiveness timer, 10s SOS countdown, simulated 112 console + Telegram/Twilio dispatch
│   ├── blackbox.py                 # Timestamped session recorder (JSONL) + CSV/JSON export + post-trip summary
│   └── server.py                   # FastAPI app: /ws/telemetry (20 Hz), /video_feed (MJPEG), /api/* control endpoints
├── frontend/                       # Rebuilt React + Vite + Tailwind + Three.js / React Three Fiber dashboard
│   ├── vite.config.js              # Proxy /api, /ws, /video_feed -> FastAPI (127.0.0.1:8000)
│   └── src/
│       ├── hooks/useTelemetrySocket.js
│       ├── components/
│       │   ├── HighwaySim3D.jsx    # Primary 3D highway, ego car, traffic, radar clearance, safe-parking visuals, HUD
│       │   ├── CameraFeedPanel.jsx # Live annotated MJPEG feed + frame quality + calibration trigger
│       │   ├── ControlStateBar.jsx # Hybrid CPS mode badge (MANUAL/ASSISTED/SAFE_PARK/PARKED/RECOVERY/DEGRADED)
│       │   ├── RecoveryModal.jsx   # Sustained alertness progress bar + deliberate driver acknowledgement button
│       │   ├── EmergencyModal.jsx  # 10s abortable SOS countdown + Simulated 112 + Telegram/Twilio status
│       │   ├── CalibrationModal.jsx# Guided 8s startup calibration (EAR/MAR/Head/MPU)
│       │   ├── QuestionnaireModal.jsx # Pre-drive Karolinska Sleepiness Scale (KSS) input
│       │   ├── FatigueGauge.jsx    # 0–100 score gauge
│       │   ├── MetricsGrid.jsx     # EAR, MAR, PERCLOS, Blink Rate & Duration, Yawns, Head Pose, MPU Tilt
│       │   ├── SensorHealth.jsx    # Camera, Uno Serial, MPU6050, IR Consensus, Comm & CV Latency (ms)
│       │   ├── DecisionExplainer.jsx
│       │   ├── FatigueTrendChart.jsx
│       │   ├── EventTimeline.jsx
│       │   └── TripAnalysisModal.jsx # Post-trip summary & CSV/JSON black-box export
└── plan.md
```

*(Existing `CODE/`, `SEE/` folders remain untouched until verified replacement or can be archived/replaced cleanly as phases proceed.)*

---

## 3. Core Features & Detailed Technical Design

### Feature 1: Real-Time 3D Highway Simulation (Three.js + React Three Fiber)
- **Visual Environment:**
  - 3-lane main carriageway + dashed lane markings + solid edge lines + paved **emergency roadside shoulder** (with periodic safe-parking layby/shoulder markers) + guardrails + streetlamps + procedural horizon/sky.
  - **Ego Vehicle:** Detailed 3D car model with rotating wheels, steerable front wheels, working brake lights, headlights, animated amber **hazard lights** (both left/right blinkers), and projected **lane-keeping / radar safety arcs** when assisted or parking.
  - **Traffic Simulation:** Dynamic NPC vehicles cruising across the 3 lanes with realistic relative speeds, brake lights when slowing, and safe spacing.
- **In-Scene HUD Overlay:**
  - Digital **Speedometer (`km/h`)**, **Gear/Drive Mode (`MANUAL` / `ASSISTED` / `SAFE-PARK` / `PARKED`)**, animated **Steering Wheel angle**, **Hazard indicator**, and **MPU6050 physical tilt bar**.
- **Side-by-Side Live Camera Feed:**
  - Live annotated MJPEG stream (`/video_feed`) showing tracked eye, mouth, head-pose, and hand landmarks alongside the 3D scene.
- **Strict Sensor-Driven Behavior:**
  - Fatigue score **never** adds synthetic wobble to the car. Vehicle lateral movement is driven strictly by the physical MPU6050 steering input (or autonomous controller during `WARNING`/`CRITICAL`/`SAFE_PARK`).

### Feature 2: Physical Steering Control (Arduino Uno + MPU6050)
- **Serial Telemetry Format (20 Hz):**
  - Uno sends: `TEL,<seq>,<ir_debounced>,<ax>,<ay>,<az>,<gx>,<gy>,<gz>,<last_cmd_ack>`
  - Python computes roll/tilt angle via complementary filter (or fused accel+gyro), applies startup zero-offset, configurable deadzone (`±3°`), and exponential smoothing (EMA) to yield `steering_input ∈ [-1.0, +1.0]` and `wobble_intensity ∈ [0, 100]`.
- **Fallback for Software-Only Testing:** When Arduino Uno is unplugged, UI offers an optional *Sim Steering (A/D keys or slider)* toggle while clearly marking hardware status as `OFFLINE / DEGRADED`.

### Feature 3: Autonomous Safety Intervention & Safe Roadside Parking System
Hybrid control authority across risk levels:

| Risk State | Buzzer (Uno) | Dashboard / Voice | Vehicle Control Behavior |
|---|---|---|---|
| **`NO_DRIVER`** | Off | Neutral standby | Vehicle parked (`0 km/h`), monitoring paused |
| **`SAFE`** | Off | Green HUD | **`MANUAL`**: Full driver MPU steering + cruise speed (`80 km/h` target) |
| **`CAUTION`** | Short single chime | Amber HUD + Web Speech voice prompt | **`MANUAL`**: Driver retains full control; subtle lane-edge warning |
| **`WARNING`** | Intermittent (`250 ms` beep) | Orange HUD + voice warning | **`ASSISTED`**: Adaptive speed cap (`55 km/h`) + **Lane-Keeping Assist (LKA)** gently counter-steers back toward lane center if drifting |
| **`CRITICAL` (Initial)** | Continuous (`1200 Hz`) | Red alert + urgent voice | **`AUTONOMOUS_BRAKE`**: Takes steering authority, centers lane, controlled deceleration (`45 -> 25 km/h`), continuous forward collision check |
| **`CRITICAL` (Persistent Sleep)** | Continuous / SOS pattern | Emergency Pull-Over active | **`SAFE_PARK`**: Executes autonomous roadside parking maneuver (see below) |

#### Autonomous Safe Roadside Parking Algorithm (`vehicle_sim.py`)
When full sleep / persistent critical fatigue (`>= 2.5 s` unrecovered `CRITICAL`) triggers:
1. **Engage Hazard Lights & Speed Reduction:** Activate dual hazard blinkers; decelerate smoothly toward safe merge speed (`25–30 km/h`).
2. **Traffic & Gap Scanning:** For each step toward the rightmost lane and shoulder, query simulated NPC vehicles' longitudinal distance (`Δz`) and relative velocity in the target right lane:
   - Require forward clearance `> 18 m` and rear clearance `> 14 m` (or gap opening at safe relative speed).
   - If blocked by adjacent traffic, **hold lane and adjust speed** (yield smoothly) until the lane is clear—visible in 3D via amber/red radar clearance arcs.
3. **Sequential Lane-by-Lane Merge:** Smoothly steer (`pure-pursuit / proportional lateral controller`) one lane right at a time until reaching the **emergency roadside shoulder** (`lane_index = SHOULDER`).
4. **Final Alignment & Stop:** Straighten heading parallel to road edge, brake smoothly to `0 km/h`, enter `PARKED_SAFE`, keep hazard lights blinking, and hold vehicle stationary until recovery verification passes.
5. **Continuous Collision Avoidance:** Active in `MANUAL`, `ASSISTED`, and `AUTONOMOUS` modes—if an NPC vehicle ahead is within safe stopping distance, automatic emergency braking (AEB) reduces speed to prevent rear-end collisions.

### Feature 4: Automatic Emergency Communication (eCall / SOS)
- **Trigger Condition:** Only triggers if the driver remains **persistently unresponsive** after autonomous intervention / safe parking (e.g., eyes closed / head drooped / no response for `>= 4.0 s` after `CRITICAL` escalation—never on a single brief closure).
- **Stage 1 — 10-Second Abortable Countdown:**
  - Loud continuous/sweeping buzzer on Arduino Uno + Web Speech announcement: *"Emergency stop active. Driver unresponsive. Contacting emergency contact in 10 seconds. Respond or press Cancel."*
  - Driver can abort via Dashboard **Cancel SOS** button OR completing **Recovery Verification**.
- **Stage 2 — Dispatch Execution (`emergency.py`):**
  - **Simulated 112 / Police Dispatch Console (Demo-Safe):** Always simulated on the dashboard (never contacts real police/112). Logs incident ID, timestamp, driver fatigue snapshot, vehicle parked coordinates, and displays live dispatch status (`SIMULATED 112 DISPATCHED`).
  - **Real Configurable Contact Alert:**
    - **Telegram Bot API** *(primary zero-cost channel)*: Sends formatted emergency alert with timestamp, fatigue score, microsleep duration, vehicle status (`Parked Safely on Shoulder`), and Google Maps link from browser Geolocation API via `https://api.telegram.org/bot<TOKEN>/sendMessage`.
    - **Twilio Voice / SMS API** *(optional real phone call/SMS)*: Using `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and a configured **verified test contact** (`EMERGENCY_CONTACT_NUMBER`), places an automated TwiML voice call speaking the emergency message + SMS summary. (Gracefully logs `"credentials not configured"` and runs in simulation mode if env vars are absent.)

### Feature 5: Closed-Loop Driver Response Verification (`recovery.py`)
Opening the eyes for a moment **never** immediately restores manual driving once `WARNING`/`CRITICAL`/`SAFE_PARK` has engaged.
- **Hybrid Intervention & Recovery State Machine:**
  - `MANUAL` → `ASSISTED` → `AUTONOMOUS_BRAKE` → `SAFE_PARK` → `PARKED_SAFE` → `EMERGENCY_COUNTDOWN` → `SOS_DISPATCHED`
  - Any intervened state (`ASSISTED` / `PARKED_SAFE` / `EMERGENCY_COUNTDOWN` / `SOS_DISPATCHED`) can only return to `MANUAL` via **`RECOVERY_VERIFICATION`**:
    1. **Sustained Alertness Check (4.0 s continuous):** `face_valid == True`, `EAR >= adaptive_open_threshold`, `PERCLOS` trending down, no yawning/eye-rubbing/head-nod, upright neutral head pose. Dashboard shows a live `0% -> 100%` alertness stability bar.
    2. **Intentional Driver Acknowledgement:** Once 4.0 s stability is met, driver must explicitly confirm readiness via **Dashboard "Resume Manual Control" button** (and optionally a deliberate steering/head confirmation) before control smoothly ramps back to `MANUAL`.

### Feature 6: Adaptive Driver Calibration & Enhanced CV Metrics
- **8-Second Startup Calibration (`calibration.py`):**
  - Guided 3-step prompt in UI (`Look straight ahead with eyes open` -> `Blink naturally` -> `Hold steering wheel centered`):
    - Personal `EAR_open` median → `ear_closed_threshold = 0.72 * EAR_open` (clamped safely).
    - Personal `MAR_rest` → `mar_yawn_threshold = max(0.50, MAR_rest + 0.30)`.
    - Neutral head pose offsets (`yaw_0`, `pitch_0`, `roll_0`) correcting the coordinate-frame inversion bug from the old `features.py`.
    - MPU6050 zero-tilt baseline (`roll_0`).
- **Complete Behavioral Feature Set:**
  - `EAR`, `MAR`, `PERCLOS` (rolling 60–75 s), `blink_rate_per_min`, **`blink_duration_ms`** (last & rolling average), `long_blink` (`250–500 ms`), `microsleep` (`>= 500 ms`), `yawn_detection` (`2–8 s` sustained high MAR), **`eye_rubbing`** (MediaPipe Hands index/middle/wrist proximity to eye landmarks `>= 0.8 s`), `head_nod` (relative pitch droop + snapback), `looking_away` (`|yaw| > 35°` for `> 2.5 s`).

### Feature 7: Fault Tolerance & System Reliability
- **IR + Vision + MPU Presence Consensus:**
  - Debounced IR (`0/1`) + FaceMesh presence + MPU micro-motion vote together:
    - If `IR == 1` OR `face_valid == True` → driver present.
    - If `IR == 0` while `face_valid == True` for `> 2 s` → flag `IR_FAULT` warning on Sensor Health without falsely dropping to `NO_DRIVER`.
    - Both absent for `> 3 s` → `NO_DRIVER`.
- **Watchdogs & `DEGRADED` Mode:**
  - **Camera Watchdog:** Frame grab failure or unusable quality (`too dark` / `overexposed` / `blurry`) for `> 2.0 s` transitions system to `DEGRADED` (never displays `SAFE`; holds safe state or triggers caution).
  - **Serial Watchdog:** Missing Uno packets for `> 1.5 s` marks `arduino_uno: OFFLINE`, disables physical steering/buzzer guarantees, enters `DEGRADED` (with explicit UI alert and software keyboard steering fallback).
- **Live Latency Telemetry:**
  - `cv_latency_ms` (frame capture + MediaPipe + fusion time per loop), `serial_rtt_ms` (`PING/PONG` round-trip to Arduino Uno), and `ws_fps`.

### Feature 8: FastAPI + WebSockets + MJPEG + Unified Dashboard
- **Real-Time Transport:** FastAPI WebSocket `/ws/telemetry` pushing unified state at 20 Hz + accepting bidirectional JSON commands (`start_calibration`, `set_questionnaire`, `acknowledge_recovery`, `cancel_sos`, `reset_trip`, `toggle_sim_mode`, `inject_fault_test`).
- **MJPEG Stream:** `/video_feed` streaming annotated frames (eye/mouth/hand landmarks, head pose axes, quality & state overlay).
- **Unified Dashboard Layout:**
  - **Top Bar:** System title, Trip Timer, Risk Badge (`NO DRIVER` / `SAFE` / `CAUTION` / `WARNING` / `CRITICAL` / `DEGRADED`), Control Mode Badge (`MANUAL` / `ASSISTED` / `SAFE-PARK` / `PARKED` / `RECOVERY`), quick action buttons (`Calibrate`, `Pre-Drive KSS`, `Trip Log / Export`).
  - **Primary Centerpiece (Wide):** **3D Highway Simulation** (`HighwaySim3D`) with embedded Speedometer, Steering Wheel, Lane/Parking HUD, and Hazard status.
  - **Side Panels:** Live Annotated Camera Feed + Behaviour Flags + Fatigue Score Gauge + Live Metrics Grid + Sensor Health & Latency Card.
  - **Bottom Section:** Active Alert Banner + Decision Factors Explainer + Fatigue Trend Chart + Event Timeline.

### Feature 9: Black-Box Event Recording & Post-Trip Analysis (`blackbox.py`)
- Automatically creates a session log (`backend/logs/trip_<timestamp>.jsonl`) recording:
  - Sampled telemetry ticks (e.g., 2 Hz summary rows + instant rows on every state/intervention/SOS/fault transition).
  - Fields: `timestamp`, `fatigue_score`, `risk_state`, `control_mode`, `ear`, `mar`, `perclos`, `blink_duration_ms`, `yawn_count`, `eye_rub`, `head_nod`, `mpu_steer`, `ego_speed_kmh`, `ego_lane`, `ir_present`, `fault_flags`, `event_type`, `driver_response`.
- **Export & Analysis:**
  - `/api/trip/summary`: computes trip duration, max/avg fatigue score, counts of microsleeps, yawns, eye rubs, LKA assists, safe-park events, SOS triggers, and sensor faults.
  - `/api/trip/export?format=csv` and `?format=json` downloadable directly from the Dashboard **Trip Analysis Modal**.

---

## 4. Phased Implementation Roadmap

### Phase 1 — Arduino Uno Firmware, Serial Bridge, FastAPI & MJPEG Stream
1. Write `firmware/uno_cps_node/uno_cps_node.ino` for Arduino Uno (MPU6050 I2C `A4/A5`, debounced IR `D2`, non-blocking buzzer `D8`, `UNO_READY`, `TEL,...` @ 20 Hz, `CMD:...`, `PING/PONG`).
2. Build `backend/hardware_serial.py` (DTR reset handling, auto-port scan, `PING/PONG` RTT, complementary tilt filter, deadzone/EMA smoothing).
3. Build `backend/preprocessing.py` & `backend/vision.py` (fix 3D head-pose coordinate axes, add MediaPipe Hands eye-rubbing detection, JPEG frame buffer for MJPEG).
4. Build `backend/server.py` (FastAPI + `/ws/telemetry` + `/video_feed` + `/api/*`) and verify live Uno + webcam + browser connectivity.

### Phase 2 — 3D Highway Digital Twin & Physical Steering
1. Set up `frontend/` (Vite + React 18 + Tailwind + `three`, `@react-three/fiber`, `@react-three/drei`, `recharts`, `lucide-react`).
2. Implement `backend/vehicle_sim.py` (ego kinematics driven strictly by physical MPU6050 steering, 3-lane highway + emergency shoulder, scrolling NPC traffic).
3. Build `HighwaySim3D.jsx` with 3D road, ego car, wheels/lights/hazards, NPC cars, chase/cockpit camera toggle, speedometer, and steering HUD.
4. Wire `useTelemetrySocket.js` and verify zero-lag MPU6050 physical steering in the 3D scene.

### Phase 3 — Autonomous Intervention, Collision Avoidance & Safe Roadside Parking
1. Implement `backend/temporal.py` & `backend/fusion.py` (5 risk states + `DEGRADED` mode, blink duration, eye-rub, PERCLOS, yawning, head nod).
2. Extend `backend/vehicle_sim.py` with:
   - `WARNING`: speed limiter + Lane-Keeping Assist (LKA).
   - `CRITICAL`: autonomous braking + **Safe Roadside Parking** (traffic gap scan + radar clearance + lane-by-lane merge to shoulder + hazard lights + `PARKED_SAFE`).
   - Continuous Forward Collision Avoidance (AEB).
3. Render radar clearance arcs, LKA lane guides, hazard blinkers, and autonomous takeover badges in `HighwaySim3D.jsx`.

### Phase 4 — Closed-Loop Recovery Verification & Automated Emergency Communication
1. Implement `backend/recovery.py` (hybrid intervention/recovery state machine enforcing 4 s sustained alertness + deliberate driver acknowledgement before returning `MANUAL` control).
2. Implement `backend/emergency.py` (persistent unresponsiveness detection -> 10 s voice/buzzer countdown -> Simulated 112 Dispatch Console + real Telegram Bot API & Twilio Voice/SMS integration with browser geolocation).
3. Build `RecoveryModal.jsx` and `EmergencyModal.jsx` with Web Speech API voice alerts.

### Phase 5 — Adaptive Calibration, Fault Tolerance, Black-Box Recording & Verification
1. Implement `backend/calibration.py` & `CalibrationModal.jsx` (8 s personal EAR, MAR, head pose, MPU zero calibration) + `QuestionnaireModal.jsx` (KSS score).
2. Add IR+Vision consensus, camera/serial watchdogs, `DEGRADED` mode, and live latency metrics (`SensorHealth.jsx`).
3. Implement `backend/blackbox.py` & `TripAnalysisModal.jsx` (JSONL recording + CSV/JSON export + post-trip stats).
4. Run automated unit/integration tests across all Python modules (simulating full lifecycle `SAFE -> CAUTION -> WARNING -> CRITICAL -> SAFE_PARK -> PARKED_SAFE -> EMERGENCY_COUNTDOWN -> SOS_DISPATCHED -> RECOVERY_VERIFICATION -> SAFE`), build frontend (`npm run build`), and validate end-to-end.

---

## 5. Verification Checklist (Post-Implementation)
- [ ] **Arduino Uno Hardware Test:** Verify `UNO_READY` boot handshake, 20 Hz MPU6050 steering telemetry, debounced IR pin `D2`, `PING/PONG` RTT, and all 4 buzzer modes on `D8`.
- [ ] **CV & Calibration Test:** Verify 8 s calibration adapts EAR/MAR/head-pose thresholds, head-pose pitch/roll are centered near `0°`, and eye-rub + blink duration trigger accurately.
- [ ] **3D Simulation & Safe-Parking Test:** Verify physical MPU tilt steers smoothly; `WARNING` engages LKA + speed cap; sustained `CRITICAL` scans traffic, yields to blocking NPCs, merges to shoulder, activates hazards, and parks at `0 km/h`.
- [ ] **Recovery & SOS Test:** Verify opening eyes briefly does NOT release autonomous hold; 4 s sustained alertness + UI acknowledgement restores `MANUAL`; unresponsiveness triggers 10 s countdown -> simulated 112 + Telegram/Twilio dispatch.
- [ ] **Fault-Tolerance & Black-Box Test:** Unplug camera or Uno mid-run and confirm transition to `DEGRADED` mode (never `SAFE`); export CSV & JSON trip logs and verify event integrity.
