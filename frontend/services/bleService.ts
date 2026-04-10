import { PermissionsAndroid, Platform } from "react-native";
import {
  BleError,
  BleManager,
  Device,
  State,
  Subscription,
} from "react-native-ble-plx";

const SERVICE_UUID = "12345678-1234-1234-1234-123456789abc";
const CHARACTERISTIC_UUID = "abcd1234-5678-1234-5678-123456789abc";
const TARGET_DEVICE_NAME = "SafeDrive";

export type BleDriverState = "ALERT" | "DROWSY" | "UNKNOWN";

export type BleTelemetry = {
  averageGrip: number;
  dropPercent: number;
  fatigueScore: number;
  fsrValue: number;
  handOn: boolean;
  isDrowsy: boolean;
  deltaValue: number;
  state: BleDriverState;
  variationPercent: number;
  raw: string;
};

type EncodedCharacteristic = {
  value: string | null;
};

function decodeBase64(value: string) {
  if (typeof globalThis.atob === "function") {
    return globalThis.atob(value);
  }

  throw new Error("Base64 decoder is not available in this runtime.");
}

function parseNumericValue(value: string | undefined) {
  const parsed = Number.parseFloat((value ?? "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseBlePayload(payload: string): BleTelemetry {
  const parts = payload.split(",");

  if (parts.length >= 7 && !payload.includes(":")) {
    const [
      rawGrip,
      rawAverageGrip,
      rawDropPercent,
      rawVariationPercent,
      rawFatigueScore,
      rawIsDrowsy,
      rawHandOn,
    ] = parts;

    const fsrValue = parseNumericValue(rawGrip);
    const averageGrip = parseNumericValue(rawAverageGrip);
    const dropPercent = parseNumericValue(rawDropPercent);
    const variationPercent = parseNumericValue(rawVariationPercent);
    const fatigueScore = parseNumericValue(rawFatigueScore);
    const isDrowsyFlag = parseNumericValue(rawIsDrowsy);
    const handOnFlag = parseNumericValue(rawHandOn);

    if (
      fsrValue === null ||
      averageGrip === null ||
      dropPercent === null ||
      variationPercent === null ||
      fatigueScore === null ||
      isDrowsyFlag === null ||
      handOnFlag === null
    ) {
      throw new Error(`Invalid BLE payload: ${payload}`);
    }

    const isDrowsy = isDrowsyFlag === 1;

    return {
      averageGrip,
      dropPercent,
      fatigueScore,
      fsrValue,
      handOn: handOnFlag === 1,
      isDrowsy,
      deltaValue: dropPercent,
      state: isDrowsy ? "DROWSY" : "ALERT",
      variationPercent,
      raw: payload,
    };
  }

  const mapped = Object.fromEntries(
    parts.map((part) => {
      const [key, ...rest] = part.split(":");
      return [key?.trim().toUpperCase() ?? "", rest.join(":").trim()];
    }),
  );

  const fsrValue = parseNumericValue(mapped.FSR);
  const deltaValue = parseNumericValue(mapped.DELTA);
  const normalizedState = (mapped.STATE ?? "").trim().toUpperCase();

  if (fsrValue === null || deltaValue === null) {
    throw new Error(`Invalid BLE payload: ${payload}`);
  }

  return {
    averageGrip: fsrValue,
    dropPercent: deltaValue,
    fatigueScore: normalizedState === "DROWSY" ? 100 : 0,
    fsrValue,
    handOn: true,
    isDrowsy: normalizedState === "DROWSY",
    deltaValue,
    state:
      normalizedState === "ALERT" || normalizedState === "DROWSY"
        ? normalizedState
        : "UNKNOWN",
    variationPercent: 0,
    raw: payload,
  };
}

class SafeDriveBleService {
  private manager = new BleManager();
  private connectedDevice: Device | null = null;
  private notificationSubscription: Subscription | null = null;

  async requestPermissions() {
    if (Platform.OS !== "android") {
      return true;
    }

    if (Platform.Version >= 31) {
      const result = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]);

      return Object.values(result).every(
        (status) => status === PermissionsAndroid.RESULTS.GRANTED,
      );
    }

    const locationStatus = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );

    return locationStatus === PermissionsAndroid.RESULTS.GRANTED;
  }

  async waitForPoweredOn() {
    const currentState = await this.manager.state();
    if (currentState === State.PoweredOn) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const subscription = this.manager.onStateChange((nextState) => {
        if (nextState === State.PoweredOn) {
          subscription.remove();
          resolve();
        }
      }, true);

      setTimeout(() => {
        subscription.remove();
        reject(new Error("Bluetooth is not powered on."));
      }, 10000);
    });
  }

  async scanAndConnect() {
    await this.disconnect();
    await this.waitForPoweredOn();

    return new Promise<Device>((resolve, reject) => {
      let settled = false;

      const finish = (callback: () => void) => {
        if (settled) {
          return;
        }

        settled = true;
        this.stopScan();
        callback();
      };

      this.manager.startDeviceScan(
        null,
        { allowDuplicates: false },
        async (error: BleError | null, device: Device | null) => {
          if (error) {
            finish(() => reject(new Error(error.message)));
            return;
          }

          if (!device?.name || device.name !== TARGET_DEVICE_NAME) {
            return;
          }

          try {
            const connected = await device.connect();
            await connected.discoverAllServicesAndCharacteristics();
            this.connectedDevice = connected;
            finish(() => resolve(connected));
          } catch (connectError) {
            const message =
              connectError instanceof Error
                ? connectError.message
                : "Unable to connect to SafeDrive.";
            finish(() => reject(new Error(message)));
          }
        },
      );

      setTimeout(() => {
        finish(() =>
          reject(new Error("SafeDrive device not found. Make sure BLE is enabled.")),
        );
      }, 12000);
    });
  }

  subscribeToTelemetry(
    onTelemetry: (telemetry: BleTelemetry) => void,
    onError: (message: string) => void,
  ) {
    if (!this.connectedDevice) {
      throw new Error("No BLE device connected.");
    }

    this.notificationSubscription?.remove();

    this.notificationSubscription = this.connectedDevice.monitorCharacteristicForService(
      SERVICE_UUID,
      CHARACTERISTIC_UUID,
      (error, characteristic) => {
        if (error) {
          onError(error.message);
          return;
        }

        try {
          const encoded = characteristic as EncodedCharacteristic | null;
          if (!encoded?.value) {
            return;
          }

          const payload = decodeBase64(encoded.value);
          onTelemetry(parseBlePayload(payload));
        } catch (parseError) {
          const message =
            parseError instanceof Error
              ? parseError.message
              : "Failed to parse BLE telemetry.";
          onError(message);
        }
      },
    );

    return () => {
      this.notificationSubscription?.remove();
      this.notificationSubscription = null;
    };
  }

  stopScan() {
    this.manager.stopDeviceScan();
  }

  async disconnect() {
    this.stopScan();
    this.notificationSubscription?.remove();
    this.notificationSubscription = null;

    if (!this.connectedDevice) {
      return;
    }

    try {
      await this.connectedDevice.cancelConnection();
    } catch {
      // Ignore disconnect failures when the peripheral is already gone.
    } finally {
      this.connectedDevice = null;
    }
  }

  destroy() {
    this.disconnect();
    this.manager.destroy();
  }
}

export const bleService = new SafeDriveBleService();
export { CHARACTERISTIC_UUID, SERVICE_UUID, TARGET_DEVICE_NAME };
