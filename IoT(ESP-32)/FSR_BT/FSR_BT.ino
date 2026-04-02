#include "BluetoothSerial.h"

BluetoothSerial SerialBT;

#define FSR_PIN 34

const int samples = 10;
int buffer[samples];
int index = 0;

void setup() {
  Serial.begin(115200);
  SerialBT.begin("Drowsiness_Device"); 
}

void loop() {

  int reading = analogRead(FSR_PIN);

  buffer[index] = reading;
  index = (index + 1) % samples;

  int sum = 0;
  for(int i=0;i<samples;i++){
    sum += buffer[i];
  }

  int filteredValue = sum / samples;

  Serial.println(filteredValue);
  SerialBT.println("FSR:" + String(filteredValue));

  delay(100);
}