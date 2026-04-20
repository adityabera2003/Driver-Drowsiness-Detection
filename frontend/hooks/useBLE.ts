import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, Platform } from "react-native";

import { bleService, BleDriverState, BleTelemetry } from "../services/bleService";

export type ConnectionStatus =
  | "idle"
  | "requesting-permissions"
  | "permission-denied"
  | "bluetooth-off"
  | "enabling-bluetooth"
  | "scanning"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error";

type UseBleResult = {
  connect: () => Promise<void>;
  connectionStatus: ConnectionStatus;
  data: BleTelemetry | null;
  disconnect: () => Promise<void>;
  error: string | null;
  isConnected: boolean;
  openSettings: () => void;
  reconnectAttempt: number;
  stateTone: "accent" | "danger" | "default";
};

const DEFAULT_DATA: BleTelemetry = {
  averageGrip: 0,
  dropPercent: 0,
  fatigueScore: 0,
  fsrValue: 0,
  handOn: false,
  isDrowsy: false,
  deltaValue: 0,
  state: "UNKNOWN",
  variationPercent: 0,
  raw: "",
};

export const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 2000;

function confirmBluetoothEnable() {
  if (Platform.OS !== "android") {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    Alert.alert(
      "Turn on Bluetooth?",
      "SafeDrive needs Bluetooth to connect to the ESP32 steering sensor.",
      [
        {
          text: "Not now",
          style: "cancel",
          onPress: () => resolve(false),
        },
        {
          text: "Turn on",
          onPress: () => resolve(true),
        },
      ],
    );
  });
}

export function useBLE(): UseBleResult {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [data, setData] = useState<BleTelemetry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const unsubRef = useRef<(() => void) | null>(null);
  const intentionalRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptsRef = useRef(0);
  const isReconnectingRef = useRef(false);

  useEffect(() => {
    return () => {
      intentionalRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      unsubRef.current?.();
      void bleService.disconnect();
    };
  }, []);

  // subscribe and scheduleReconnect are plain functions (not useCallback) so they
  // always close over the latest refs and state setters without stale values.

  function subscribe() {
    unsubRef.current?.();
    unsubRef.current = bleService.subscribeToTelemetry(
      (telemetry) => {
        setData(telemetry);
        setConnectionStatus("connected");
        setError(null);
        attemptsRef.current = 0;
        isReconnectingRef.current = false;
        setReconnectAttempt(0);
      },
      (_message) => {
        // Treat any telemetry-level error as a potential disconnect.
        if (!intentionalRef.current) scheduleReconnect();
      },
      () => {
        // Explicit device-disconnect event from the BLE manager.
        if (!intentionalRef.current) scheduleReconnect();
      },
    );

    // The ESP32 only notifies after hand detection/calibration, so mark the
    // GATT link connected immediately instead of waiting for the first payload.
    setConnectionStatus("connected");
    setError(null);
    setData((current) => current ?? DEFAULT_DATA);
  }

  function scheduleReconnect() {
    // Guard: don't stack reconnect attempts on top of each other.
    if (intentionalRef.current || isReconnectingRef.current) return;

    if (attemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
      setConnectionStatus("error");
      setError(
        `Lost connection after ${MAX_RECONNECT_ATTEMPTS} attempts. Tap Connect to retry.`,
      );
      return;
    }

    isReconnectingRef.current = true;
    attemptsRef.current += 1;
    setConnectionStatus("reconnecting");
    setReconnectAttempt(attemptsRef.current);

    if (timerRef.current) clearTimeout(timerRef.current);
    // Exponential backoff: 2 s, 4 s, 8 s
    const delay = RECONNECT_BASE_DELAY_MS * Math.pow(2, attemptsRef.current - 1);

    timerRef.current = setTimeout(async () => {
      if (intentionalRef.current) return;
      isReconnectingRef.current = false;

      try {
        await bleService.scanAndConnect();
        subscribe();
        setConnectionStatus("connected");
      } catch {
        scheduleReconnect();
      }
    }, delay);
  }

  const connect = async () => {
    intentionalRef.current = false;
    attemptsRef.current = 0;
    isReconnectingRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    setReconnectAttempt(0);
    setError(null);
    setConnectionStatus("requesting-permissions");

    const permissions = await bleService.requestPermissions();
    if (!permissions.granted) {
      setConnectionStatus(permissions.permanentlyDenied ? "permission-denied" : "error");
      setError(
        permissions.permanentlyDenied
          ? "Bluetooth permissions are permanently denied. Open Settings to grant them."
          : "Bluetooth permissions were denied. Please allow Bluetooth access and try again.",
      );
      return;
    }

    const btEnabled = await bleService.isBluetoothEnabled();
    if (!btEnabled) {
      const shouldEnable = await confirmBluetoothEnable();
      if (!shouldEnable) {
        setConnectionStatus("bluetooth-off");
        setError("Bluetooth is off. Turn it on to connect to SafeDrive.");
        return;
      }

      setConnectionStatus("enabling-bluetooth");
      setError(null);

      const enabled = await bleService.requestBluetoothEnable();
      if (!enabled) {
        setConnectionStatus("bluetooth-off");
        setError("Bluetooth is still off. Enable it, then tap Connect again.");
        return;
      }
    }

    try {
      setConnectionStatus("scanning");
      await bleService.scanAndConnect();
      setConnectionStatus("connecting");
      subscribe();
    } catch (connectError) {
      setConnectionStatus("error");
      setError(
        connectError instanceof Error
          ? connectError.message
          : "Failed to connect to SafeDrive.",
      );
    }
  };

  const disconnect = async () => {
    intentionalRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    unsubRef.current?.();
    unsubRef.current = null;
    await bleService.disconnect();
    setConnectionStatus("idle");
    setReconnectAttempt(0);
  };

  const stateTone = useMemo(() => {
    const state: BleDriverState = data?.state ?? "UNKNOWN";
    if (state === "ALERT") return "accent";
    if (state === "DROWSY") return "danger";
    return "default";
  }, [data?.state]);

  const openSettings = () => void Linking.openSettings();

  return {
    connect,
    connectionStatus,
    data,
    disconnect,
    error,
    isConnected: connectionStatus === "connected",
    openSettings,
    reconnectAttempt,
    stateTone,
  };
}
