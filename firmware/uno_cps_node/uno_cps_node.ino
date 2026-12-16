/*
 * uno_cps_node.ino
 * ----------------
 * Arduino Uno Cyber-Physical Sensing & Actuation Node for SEE Driver Safety System.
 *
 * Hardware Connections (Arduino Uno):
 *   - MPU6050 IMU (I2C): VCC -> 5V (or 3.3V if module lacks regulator), GND -> GND,
 *                        SDA -> A4, SCL -> A5
 *   - IR Proximity Sensor: VCC -> 5V, GND -> GND, OUT -> D2 (configurable below)
 *   - Buzzer: + -> D8, - -> GND (using D8 avoids D13 bootloader reset chirps)
 *
 * Serial Protocol (115200 baud, newline-delimited, zero heap String allocation):
 *   Boot:
 *     UNO_READY
 *   Outgoing Telemetry (20 Hz / every 50 ms):
 *     TEL,<seq>,<ir_debounced>,<mpu_ok>,<ax>,<ay>,<az>,<gx>,<gy>,<gz>,<mode_code>,<last_ack>
 *   Incoming Commands from Python:
 *     CMD:SAFE      -> Buzzer OFF (mode 0)
 *     CMD:CAUT      -> Short double chime on entry, then OFF (mode 1)
 *     CMD:WARN      -> Intermittent 250 ms beep @ 850 Hz (mode 2)
 *     CMD:CRIT      -> Continuous tone @ 1200 Hz (mode 3)
 *     CMD:EMG       -> Urgent dual-tone siren @ 1400/950 Hz (mode 4)
 *     CMD:CAL       -> Reply ACK:CAL (Python zeroes steering baseline)
 *     PING:<token>  -> Immediately replies PONG:<token> for RTT latency measurement
 */

#include <Wire.h>

// ── Pin Configuration ──────────────────────────────────────────────────────────
#define IR_PIN          2
#define IR_ACTIVE_LOW   1       // Most obstacle IR modules output LOW when object/driver detected
#define BUZZER_PIN      8

// ── MPU6050 I2C Registers ──────────────────────────────────────────────────────
#define MPU_ADDR_PRIMARY    0x68
#define MPU_ADDR_SECONDARY  0x69
#define REG_PWR_MGMT_1      0x6B
#define REG_CONFIG          0x1A
#define REG_GYRO_CONFIG     0x1B
#define REG_ACCEL_CONFIG    0x1C
#define REG_ACCEL_XOUT_H    0x3B
#define REG_WHO_AM_I        0x75

// ── Timing Constants ───────────────────────────────────────────────────────────
const unsigned long SAMPLE_INTERVAL_MS   = 20;   // 50 Hz sensor sampling
const unsigned long TELEMETRY_INTERVAL_MS = 50;  // 20 Hz serial output
const unsigned long IR_DEBOUNCE_MS       = 300;  // 300 ms debounce stability window

// ── Alert Modes ────────────────────────────────────────────────────────────────
enum AlertMode {
  MODE_SAFE      = 0,
  MODE_CAUTION   = 1,
  MODE_WARNING   = 2,
  MODE_CRITICAL  = 3,
  MODE_EMERGENCY = 4
};

AlertMode currentMode = MODE_SAFE;
uint8_t mpuAddr = MPU_ADDR_PRIMARY;
bool mpuOk = false;

// Raw IMU readings
int16_t ax = 0, ay = 0, az = 0;
int16_t gx = 0, gy = 0, gz = 0;

// Debounced IR state
bool irRawPrev = false;
bool irDebounced = false;
unsigned long irChangeMs = 0;

// Telemetry & Buzzer timers
unsigned long lastSampleMs = 0;
unsigned long lastTelemetryMs = 0;
unsigned long lastToneToggleMs = 0;
unsigned long cautionStartMs = 0;
uint8_t cautionStep = 0;
bool tonePhase = false;
uint32_t seqCounter = 0;
uint8_t lastAck = 0;

// Fixed serial receive buffer (avoids AVR String fragmentation)
char rxBuf[36];
uint8_t rxLen = 0;

// ── MPU6050 Direct I2C Helpers ─────────────────────────────────────────────────
bool probeMpuAddress(uint8_t addr) {
  Wire.beginTransmission(addr);
  return (Wire.endTransmission() == 0);
}

bool writeMpuRegister(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(mpuAddr);
  Wire.write(reg);
  Wire.write(val);
  return (Wire.endTransmission() == 0);
}

bool initMPU() {
  if (probeMpuAddress(MPU_ADDR_PRIMARY)) {
    mpuAddr = MPU_ADDR_PRIMARY;
  } else if (probeMpuAddress(MPU_ADDR_SECONDARY)) {
    mpuAddr = MPU_ADDR_SECONDARY;
  } else {
    return false;
  }

  // Verify chip responds on WHO_AM_I
  Wire.beginTransmission(mpuAddr);
  Wire.write(REG_WHO_AM_I);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)mpuAddr, 1) != 1) return false;
  uint8_t who = Wire.read();
  if (who == 0x00 || who == 0xFF) return false;

  // Wake device, set DLPF ~44 Hz, gyro +-250 dps, accel +-2g
  if (!writeMpuRegister(REG_PWR_MGMT_1, 0x00)) return false;
  delay(20);
  writeMpuRegister(REG_CONFIG, 0x03);
  writeMpuRegister(REG_GYRO_CONFIG, 0x00);
  writeMpuRegister(REG_ACCEL_CONFIG, 0x00);
  return true;
}

bool readMPU() {
  Wire.beginTransmission(mpuAddr);
  Wire.write(REG_ACCEL_XOUT_H);
  if (Wire.endTransmission(false) != 0) {
    return false;
  }
  if (Wire.requestFrom((int)mpuAddr, 14) != 14) {
    return false;
  }

  ax = (int16_t)((Wire.read() << 8) | Wire.read());
  ay = (int16_t)((Wire.read() << 8) | Wire.read());
  az = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t tempRaw = (int16_t)((Wire.read() << 8) | Wire.read());
  (void)tempRaw;
  gx = (int16_t)((Wire.read() << 8) | Wire.read());
  gy = (int16_t)((Wire.read() << 8) | Wire.read());
  gz = (int16_t)((Wire.read() << 8) | Wire.read());
  return true;
}

// ── Buzzer Control ─────────────────────────────────────────────────────────────
void setAlertMode(AlertMode nextMode) {
  if (nextMode == currentMode) return;
  currentMode = nextMode;
  noTone(BUZZER_PIN);
  digitalWrite(BUZZER_PIN, LOW);
  tonePhase = false;
  lastToneToggleMs = millis();
  cautionStartMs = millis();
  cautionStep = 0;

  if (currentMode == MODE_CAUTION) {
    tone(BUZZER_PIN, 920);
    cautionStep = 1;
  } else if (currentMode == MODE_WARNING) {
    tone(BUZZER_PIN, 850);
    tonePhase = true;
  } else if (currentMode == MODE_CRITICAL) {
    tone(BUZZER_PIN, 1200);
  } else if (currentMode == MODE_EMERGENCY) {
    tone(BUZZER_PIN, 1400);
    tonePhase = true;
  }
}

void updateBuzzer(unsigned long now) {
  switch (currentMode) {
    case MODE_SAFE:
      noTone(BUZZER_PIN);
      break;

    case MODE_CAUTION:
      // Two brief gentle chirps on entry, then silent
      if (cautionStep == 1 && (now - cautionStartMs >= 110)) {
        noTone(BUZZER_PIN);
        cautionStep = 2;
      } else if (cautionStep == 2 && (now - cautionStartMs >= 200)) {
        tone(BUZZER_PIN, 920);
        cautionStep = 3;
      } else if (cautionStep == 3 && (now - cautionStartMs >= 310)) {
        noTone(BUZZER_PIN);
        cautionStep = 4;
      }
      break;

    case MODE_WARNING:
      if (now - lastToneToggleMs >= 250) {
        lastToneToggleMs = now;
        tonePhase = !tonePhase;
        if (tonePhase) tone(BUZZER_PIN, 850);
        else noTone(BUZZER_PIN);
      }
      break;

    case MODE_CRITICAL:
      // Continuous alert tone
      tone(BUZZER_PIN, 1200);
      break;

    case MODE_EMERGENCY:
      if (now - lastToneToggleMs >= 180) {
        lastToneToggleMs = now;
        tonePhase = !tonePhase;
        tone(BUZZER_PIN, tonePhase ? 1400 : 950);
      }
      break;
  }
}

// ── Serial Command Handler ─────────────────────────────────────────────────────
void processLine(const char* line) {
  if (strncmp(line, "PING:", 5) == 0) {
    Serial.print("PONG:");
    Serial.println(line + 5);
    return;
  }

  if (strcmp(line, "CMD:SAFE") == 0) {
    setAlertMode(MODE_SAFE);
    lastAck = 1;
  } else if (strcmp(line, "CMD:CAUT") == 0) {
    setAlertMode(MODE_CAUTION);
    lastAck = 2;
  } else if (strcmp(line, "CMD:WARN") == 0) {
    setAlertMode(MODE_WARNING);
    lastAck = 3;
  } else if (strcmp(line, "CMD:CRIT") == 0) {
    setAlertMode(MODE_CRITICAL);
    lastAck = 4;
  } else if (strcmp(line, "CMD:EMG") == 0) {
    setAlertMode(MODE_EMERGENCY);
    lastAck = 5;
  } else if (strcmp(line, "CMD:CAL") == 0) {
    Serial.println("ACK:CAL");
    lastAck = 6;
  }
}

void pollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      rxBuf[rxLen] = '\0';
      if (rxLen > 0) {
        processLine(rxBuf);
      }
      rxLen = 0;
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = c;
    }
  }
}

// ── Arduino Setup & Loop ───────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  pinMode(IR_PIN, INPUT_PULLUP);
  pinMode(BUZZER_PIN, OUTPUT);
  noTone(BUZZER_PIN);
  digitalWrite(BUZZER_PIN, LOW);

  Wire.begin();
  Wire.setClock(400000);
  #if defined(WIRE_HAS_TIMEOUT)
    Wire.setWireTimeout(3000, true);
  #endif

  mpuOk = initMPU();
  bool irInit = (digitalRead(IR_PIN) == (IR_ACTIVE_LOW ? LOW : HIGH));
  irRawPrev = irInit;
  irDebounced = irInit;
  irChangeMs = millis();

  Serial.println("UNO_READY");
}

void loop() {
  unsigned long now = millis();

  pollSerial();
  updateBuzzer(now);

  // Sample sensors at 50 Hz
  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;

    // 1. Debounced IR check
    bool irNow = (digitalRead(IR_PIN) == (IR_ACTIVE_LOW ? LOW : HIGH));
    if (irNow != irRawPrev) {
      irRawPrev = irNow;
      irChangeMs = now;
    } else if ((now - irChangeMs) >= IR_DEBOUNCE_MS) {
      irDebounced = irNow;
    }

    // 2. MPU6050 read + automatic I2C recovery if reconnected
    if (!readMPU()) {
      mpuOk = false;
      static unsigned long lastRetryMs = 0;
      if (now - lastRetryMs >= 1000) {
        lastRetryMs = now;
        mpuOk = initMPU();
      }
    } else {
      mpuOk = true;
    }
  }

  // Stream telemetry at 20 Hz
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;
    seqCounter++;

    char outBuf[96];
    snprintf(
      outBuf, sizeof(outBuf),
      "TEL,%lu,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d",
      (unsigned long)seqCounter,
      irDebounced ? 1 : 0,
      mpuOk ? 1 : 0,
      ax, ay, az,
      gx, gy, gz,
      (int)currentMode,
      (int)lastAck
    );
    Serial.println(outBuf);
  }
}
