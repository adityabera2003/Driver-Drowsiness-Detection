declare module "react-native-ble-plx" {
  export type BleError = {
    message: string;
  };

  export type Device = {
    id: string;
    name: string | null;
    connect(): Promise<Device>;
    discoverAllServicesAndCharacteristics(): Promise<Device>;
    cancelConnection(): Promise<Device>;
    monitorCharacteristicForService(
      serviceUUID: string,
      characteristicUUID: string,
      listener: (error: BleError | null, characteristic: { value: string | null } | null) => void,
    ): Subscription;
  };

  export type Subscription = {
    remove(): void;
  };

  export enum State {
    PoweredOn = "PoweredOn",
  }

  export class BleManager {
    state(): Promise<State>;
    onStateChange(listener: (state: State) => void, emitCurrentState?: boolean): Subscription;
    startDeviceScan(
      uuids: string[] | null,
      options: { allowDuplicates?: boolean } | null,
      listener: (error: BleError | null, scannedDevice: Device | null) => void,
    ): void;
    stopDeviceScan(): void;
    destroy(): void;
  }
}
