#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>

#define FSR_PIN 34
#define SERVICE_UUID "12345678-1234-1234-1234-123456789abc"
#define CHARACTERISTIC_UUID "abcd1234-5678-1234-5678-123456789abc"

constexpr size_t WINDOW_SIZE = 25;
constexpr float DROWSY_DELTA_THRESHOLD = 11.2f;
constexpr unsigned long DETECTION_INTERVAL_MS = 200;

int fsrWindow[WINDOW_SIZE] = {0};
size_t windowIndex = 0;
size_t windowCount = 0;
unsigned long lastDetectionAt = 0;

BLECharacteristic* pCharacteristic = nullptr;
bool deviceConnected = false;

class MyServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    deviceConnected = true;
  }

  void onDisconnect(BLEServer* pServer) override {
    deviceConnected = false;
    BLEDevice::startAdvertising();
  }
};

void addReadingToWindow(int reading) {
  fsrWindow[windowIndex] = reading;
  windowIndex = (windowIndex + 1) % WINDOW_SIZE;

  if (windowCount < WINDOW_SIZE) {
    windowCount += 1;
  }
}

void computeWindowStats(int& minForce, int& maxForce) {
  minForce = fsrWindow[0];
  maxForce = fsrWindow[0];

  for (size_t index = 1; index < windowCount; index += 1) {
    const int reading = fsrWindow[index];

    if (reading < minForce) {
      minForce = reading;
    }

    if (reading > maxForce) {
      maxForce = reading;
    }
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);

  BLEDevice::init("SafeDrive");

  BLEServer* pServer = BLEDevice::createServer();
  pServer->setCallbacks(new MyServerCallbacks());

  BLEService* pService = pServer->createService(SERVICE_UUID);

  pCharacteristic = pService->createCharacteristic(
    CHARACTERISTIC_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  pCharacteristic->addDescriptor(new BLE2902());

  pService->start();
  BLEDevice::getAdvertising()->start();

  Serial.println("SafeDrive BLE Started...");
}

void loop() {
  const unsigned long now = millis();

  if (now - lastDetectionAt < DETECTION_INTERVAL_MS) {
    delay(5);
    return;
  }

  lastDetectionAt = now;

  const int rawValue = analogRead(FSR_PIN);
  addReadingToWindow(rawValue);

  if (windowCount == 0) {
    return;
  }

  int minForce = 0;
  int maxForce = 0;
  computeWindowStats(minForce, maxForce);

  const float deltaForce = static_cast<float>(maxForce - minForce);
  const bool isDrowsy = deltaForce > DROWSY_DELTA_THRESHOLD;
  const char* state = isDrowsy ? "DROWSY" : "ALERT";

  Serial.print("Raw: ");
  Serial.print(rawValue);
  Serial.print(" | Delta: ");
  Serial.print(deltaForce, 1);
  Serial.print(" | State: ");
  Serial.println(state);

  if (deviceConnected) {
    String payload = "FSR:" + String(rawValue) +
      ",DELTA:" + String(deltaForce, 1) +
      ",STATE:" + String(state);

    pCharacteristic->setValue(payload.c_str());
    pCharacteristic->notify();
  }
}
