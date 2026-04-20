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
const SCAN_TIMEOUT_MS = 15000;
const REQUEST_MTU = 185;

export type PermissionResult = {
  granted: boolean;
  permanentlyDenied: boolean;
};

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

  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  let buffer = 0;
  let bits = 0;

  for (const char of value.replace(/=+$/, "")) {
    const index = alphabet.indexOf(char);
    if (index < 0) {
      continue;
    }

    buffer = (buffer << 6) | index;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }

  return output;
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
  private disconnectSubscription: Subscription | null = null;

  async requestPermissions(): Promise<PermissionResult> {
    if (Platform.OS !== "android") {
      return { granted: true, permanentlyDenied: false };
    }

    const { RESULTS } = PermissionsAndroid;

    if (Platform.Version >= 31) {
      const result = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]);

      const statuses = Object.values(result);
      return {
        granted: statuses.every((s) => s === RESULTS.GRANTED),
        permanentlyDenied: statuses.some((s) => s === RESULTS.NEVER_ASK_AGAIN),
      };
    }

    const locationStatus = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    );

    return {
      granted: locationStatus === RESULTS.GRANTED,
      permanentlyDenied: locationStatus === RESULTS.NEVER_ASK_AGAIN,
    };
  }

  async isBluetoothEnabled(): Promise<boolean> {
    const state = await this.manager.state();
    return state === State.PoweredOn;
  }

  async requestBluetoothEnable(): Promise<boolean> {
    if (await this.isBluetoothEnabled()) {
      return true;
    }

    if (Platform.OS !== "android") {
      return false;
    }

    try {
      await this.manager.enable();
      await this.waitForPoweredOn();
      return true;
    } catch {
      return false;
    }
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
        reject(new Error("Bluetooth is not powered on. Please enable Bluetooth and try again."));
      }, 10000);
    });
  }

  async scanAndConnect() {
    await this.disconnect();
    await this.waitForPoweredOn();

    return new Promise<Device>((resolve, reject) => {
      let settled = false;
      let lastConnectError: string | null = null;
      const connectingDeviceIds = new Set<string>();

      const finish = (callback: () => void) => {
        if (settled) {
          return;
        }

        settled = true;
        this.stopScan();
        callback();
      };

      const isSafeDriveDevice = (device: Device) => {
        const advertisedName = (device.name ?? device.localName ?? "").trim();
        const advertisedServices = device.serviceUUIDs ?? [];
        const advertisesService = advertisedServices.some(
          (uuid) => uuid.toLowerCase() === SERVICE_UUID.toLowerCase(),
        );

        return (
          advertisedName.toLowerCase() === TARGET_DEVICE_NAME.toLowerCase() ||
          advertisesService
        );
      };

      // Scan all devices — many embedded BLE chips don't advertise the service
      // UUID or local name consistently, so we accept either signal.
      this.manager.startDeviceScan(
        null,
        { allowDuplicates: false },
        async (error: BleError | null, device: Device | null) => {
          if (error) {
            finish(() => reject(new Error(error.message)));
            return;
          }

          if (!device) {
            return;
          }

          if (!isSafeDriveDevice(device) || connectingDeviceIds.has(device.id)) {
            return;
          }

          connectingDeviceIds.add(device.id);

          try {
            const connected = await device.connect({
              autoConnect: false,
              requestMTU: REQUEST_MTU,
              timeout: 15000,
            });
            await connected.discoverAllServicesAndCharacteristics();
            await connected.characteristicsForService(SERVICE_UUID);
            this.connectedDevice = connected;
            finish(() => resolve(connected));
          } catch (connectError) {
            lastConnectError =
              connectError instanceof Error
                ? connectError.message
                : "Unable to connect to SafeDrive.";
            connectingDeviceIds.delete(device.id);
          }
        },
      );

      setTimeout(() => {
        finish(() =>
          reject(
            new Error(
              lastConnectError ??
                "SafeDrive not found. Make sure the ESP32 is powered on and within range, then try again.",
            ),
          ),
        );
      }, SCAN_TIMEOUT_MS);
    });
  }

  subscribeToTelemetry(
    onTelemetry: (telemetry: BleTelemetry) => void,
    onError: (message: string) => void,
    onDisconnected?: () => void,
  ) {
    if (!this.connectedDevice) {
      throw new Error("No BLE device connected.");
    }

    this.notificationSubscription?.remove();
    this.disconnectSubscription?.remove();

    // Register a dedicated disconnect listener so the hook can react to drops
    // that happen outside the characteristic monitor (e.g., device powered off).
    if (onDisconnected) {
      this.disconnectSubscription = this.manager.onDeviceDisconnected(
        this.connectedDevice.id,
        () => onDisconnected(),
      );
    }

    this.notificationSubscription = this.connectedDevice.monitorCharacteristicForService(
      SERVICE_UUID,
      CHARACTERISTIC_UUID,
      (error, characteristic) => {
        if (error) {
          // Disconnect errors are surfaced via onDeviceDisconnected above;
          // only forward errors that look like genuine communication failures.
          if (!error.message.toLowerCase().includes("disconnect")) {
            onError(error.message);
          }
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
      this.disconnectSubscription?.remove();
      this.disconnectSubscription = null;
      this.notificationSubscription?.remove();
      this.notificationSubscription = null;
    };
  }

  stopScan() {
    this.manager.stopDeviceScan();
  }

  async disconnect() {
    this.stopScan();
    this.disconnectSubscription?.remove();
    this.disconnectSubscription = null;
    this.notificationSubscription?.remove();
    this.notificationSubscription = null;

    if (!this.connectedDevice) {
      return;
    }

    try {
      await this.connectedDevice.cancelConnection();
    } catch {
      // Ignore — peripheral may already be gone.
    } finally {
      this.connectedDevice = null;
    }
  }

  destroy() {
    void this.disconnect();
    this.manager.destroy();
  }
}

export const bleService = new SafeDriveBleService();
export { CHARACTERISTIC_UUID, SERVICE_UUID, TARGET_DEVICE_NAME };
