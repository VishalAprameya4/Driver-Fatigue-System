#include <Wire.h>
#include <MPU6050.h>

#define IR_SENSOR 27
#define BUZZER 13

MPU6050 mpu;

const int WOBBLE_THRESHOLD = 17000;

enum AlertMode
{
  SAFE,
  WARNING,
  CRITICAL
};

AlertMode currentMode = SAFE;

unsigned long lastReport = 0;
unsigned long lastToggle = 0;
bool beepState = false;

void setMode(AlertMode mode)
{
  if (mode == currentMode)
    return;

  currentMode = mode;

  noTone(BUZZER);
  digitalWrite(BUZZER, LOW);

  beepState = false;
  lastToggle = millis();
}

void setup()
{
  Serial.begin(115200);

  pinMode(IR_SENSOR, INPUT);
  pinMode(BUZZER, OUTPUT);

  Wire.begin(21, 22);
  mpu.initialize();

  noTone(BUZZER);

  Serial.println("ESP32 READY");
}

void loop()
{
  // ===============================
  // Receive commands from Python
  // ===============================

  if (Serial.available())
  {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();

    if (cmd == "SAFE")
      setMode(SAFE);

    else if (cmd == "WARN")
      setMode(WARNING);

    else if (cmd == "CRIT")
      setMode(CRITICAL);
  }

  // ===============================
  // Read IR (for debugging only)
  // ===============================

  bool actualIR =
      (digitalRead(IR_SENSOR) == LOW);

  // Force driver present for Python
  bool driverPresent = true;

  // ===============================
  // MPU6050
  // ===============================

  int16_t ax, ay, az;

  mpu.getAcceleration(&ax, &ay, &az);

  int rawMotion = max(abs(ax), abs(ay));

  int wobbleScore = 0;

  if (rawMotion > WOBBLE_THRESHOLD)
  {
    wobbleScore = map(
        rawMotion,
        WOBBLE_THRESHOLD,
        32767,
        0,
        100);

    wobbleScore = constrain(wobbleScore, 0, 100);
  }

  // ===============================
  // Send status every 100 ms
  // ===============================

  if (millis() - lastReport >= 100)
  {


    Serial.printf("IR=1,MPU=%d\n", wobbleScore);


    lastReport = millis();
  }

  // ===============================
  // Buzzer
  // ===============================

  switch (currentMode)
  {
  case SAFE:

    noTone(BUZZER);
    break;

  case WARNING:

    if (millis() - lastToggle >= 250)
    {
      lastToggle = millis();

      beepState = !beepState;

      if (beepState)
        tone(BUZZER, 800);
      else
        noTone(BUZZER);
    }

    break;

  case CRITICAL:

    tone(BUZZER, 1200);
    break;
  }

  delay(20);
}