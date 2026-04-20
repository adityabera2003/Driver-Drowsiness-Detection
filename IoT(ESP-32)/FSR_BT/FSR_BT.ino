#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>

#define FSR_PIN 34

#define SERVICE_UUID "12345678-1234-1234-1234-123456789abc"
#define CHARACTERISTIC_UUID "abcd1234-5678-1234-5678-123456789abc"

// ================= CONFIG =================
const int SERIAL_BAUD = 115200;
const int WINDOW_SIZE = 30;

const int HAND_THRESHOLD = 20;       // detect hand presence
const int HAND_OFF_DELAY = 1500;     // ms (important fix)
const int DEBUG_INTERVAL = 500;      // ms, keeps Serial Monitor visibly alive

const float DROP_THRESHOLD = 25.0;
const float VAR_THRESHOLD = 45.0;

// ================= STATE =================
int window[WINDOW_SIZE];
int indexPtr = 0;
int count = 0;

float baseline = 0;
bool baselineSet = false;

bool handOn = false;

float smoothed = 0;
float lastStable = 0;

unsigned long handOffStart = 0;
unsigned long lastDebugPrint = 0;

BLECharacteristic* characteristic;
bool connected = false;

// ================= BLE =================
class Callbacks : public BLEServerCallbacks {
  void onConnect(BLEServer*) { connected = true; }
  void onDisconnect(BLEServer*) {
    connected = false;
    BLEDevice::startAdvertising();
  }
};

// ================= WINDOW =================
void addToWindow(int val) {
  window[indexPtr] = val;
  indexPtr = (indexPtr + 1) % WINDOW_SIZE;
  if (count < WINDOW_SIZE) count++;
}

void resetWindow() {
  indexPtr = 0;
  count = 0;
}

void getStats(int &minV, int &maxV, float &avg) {
  minV = window[0];
  maxV = window[0];
  long sum = 0;

  for (int i = 0; i < count; i++) {
    int v = window[i];
    sum += v;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }

  avg = (float)sum / count;
}

// ================= FATIGUE SCORE =================
int computeFatigue(float drop, float varPercent) {
  int score = 0;

  score += min((int)(drop * 2), 60);

  if (varPercent > 20) {
    score += min((int)(varPercent - 20), 40);
  }

  if (score > 100) score = 100;
  return score;
}

// ================= SETUP =================
void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(1000);
  Serial.println();
  Serial.println("SafeDrive booting...");
  Serial.println("Serial OK. Set Serial Monitor baud to 115200.");

  pinMode(FSR_PIN, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(FSR_PIN, ADC_11db);

  Serial.println("Starting BLE...");
  BLEDevice::init("SafeDrive");

  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new Callbacks());

  BLEService* service = server->createService(SERVICE_UUID);

  characteristic = service->createCharacteristic(
    CHARACTERISTIC_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );

  characteristic->addDescriptor(new BLE2902());

  service->start();
  BLEAdvertising* advertising = BLEDevice::getAdvertising();
  advertising->addServiceUUID(SERVICE_UUID);
  advertising->setScanResponse(true);
  advertising->setMinPreferred(0x06);
  advertising->setMaxPreferred(0x12);
  advertising->start();

  Serial.println("SafeDrive Ready. Waiting for grip input...");
}

// ================= LOOP =================
void loop() {

  int raw = analogRead(FSR_PIN);

  // Smooth signal
  smoothed = 0.8 * smoothed + 0.2 * raw;
  int val = (int)smoothed;

  // ================= HAND DETECTION (FIXED) =================
  if (val < HAND_THRESHOLD) {

    if (handOffStart == 0) {
      handOffStart = millis();  // start timer
    }

    // confirm hand off only after delay
    if (millis() - handOffStart > HAND_OFF_DELAY) {
      if (handOn) {
        Serial.println("Hands OFF (confirmed)");
      }
      handOn = false;
      resetWindow();
      baselineSet = false;

      if (millis() - lastDebugPrint >= DEBUG_INTERVAL) {
        lastDebugPrint = millis();
        Serial.print("No hand detected | Raw:");
        Serial.print(raw);
        Serial.print(" Smoothed:");
        Serial.println(val);
      }

      delay(50);
      return;
    }

  } else {
    // reset timer if hand comes back
    handOffStart = 0;

    if (!handOn) {
      handOn = true;
      resetWindow();
      baselineSet = false;
      Serial.println("Hand detected - Calibrating...");
    }
  }

  // ================= WINDOW =================
  addToWindow(val);

  if (count < WINDOW_SIZE) {
    Serial.print("Calibrating ");
    Serial.println(count);
    delay(50);
    return;
  }

  int minV, maxV;
  float avg;

  getStats(minV, maxV, avg);

  // ================= BASELINE =================
  if (!baselineSet) {
    baseline = avg;
    lastStable = avg;
    baselineSet = true;

    // Prevent weak calibration
    if (baseline < 300) {
      Serial.println("Grip too weak - recalibrate!");
      baselineSet = false;
      resetWindow();
      return;
    }

    Serial.print("Baseline set: ");
    Serial.println(baseline);
  }

  // ================= FEATURES =================
  float variation = maxV - minV;
  if (variation < 80) variation = 0;

  float varPercent = (variation / avg) * 100.0;

  float drop = 0;
  if (avg < baseline) {
    drop = ((baseline - avg) / baseline) * 100.0;
  }

  bool weakGripNow = (val < baseline * 0.4);

  // ================= DROWSINESS =================
  bool isDrowsy = false;
  String reason = "";

  if (drop > DROP_THRESHOLD) {
    isDrowsy = true;
    reason = "Weak grip";
  }
  else if (weakGripNow && drop > 10.0) {
    isDrowsy = true;
    reason = "Weak holding";
  }
  else if (varPercent > VAR_THRESHOLD && drop > 10.0) {
    isDrowsy = true;
    reason = "Unstable grip";
  }

  // ================= FATIGUE =================
  int fatigue = computeFatigue(drop, varPercent);

  // ================= OUTPUT =================
  Serial.print(isDrowsy ? "DROWSY " : "ALERT ");
  Serial.print("Grip:");
  Serial.print(val);

  Serial.print(" Avg:");
  Serial.print(avg, 0);

  Serial.print(" Drop:");
  Serial.print(drop, 1);

  Serial.print("% Var:");
  Serial.print(varPercent, 1);

  Serial.print("% Score:");
  Serial.print(fatigue);

  if (isDrowsy) {
    Serial.print(" | ");
    Serial.print(reason);
  }

  Serial.print(" | ");
  Serial.println(isDrowsy ? "DROWSY" : "ALERT");

  // ================= UPDATE STABLE =================
  if (abs(val - lastStable) < 50) {
    lastStable = 0.7 * lastStable + 0.3 * val;
  }

  // ================= BLE =================
  if (connected) {
    String payload = String(val) + "," +
                     String(avg, 0) + "," +
                     String(drop, 1) + "," +
                     String(varPercent, 1) + "," +
                     String(fatigue) + "," +
                     String(isDrowsy ? 1 : 0) + "," +
                     String(handOn ? 1 : 0);

    characteristic->setValue(payload.c_str());
    characteristic->notify();
  }

  delay(100);
}
