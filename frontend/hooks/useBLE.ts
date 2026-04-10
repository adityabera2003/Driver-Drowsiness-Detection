import { useEffect, useMemo, useRef, useState } from "react";

import { bleService, BleDriverState, BleTelemetry } from "../services/bleService";

type ConnectionStatus =
  | "idle"
  | "requesting-permissions"
  | "scanning"
  | "connecting"
  | "connected"
  | "error";

type UseBleResult = {
  connect: () => Promise<void>;
  connectionStatus: ConnectionStatus;
  data: BleTelemetry | null;
  disconnect: () => Promise<void>;
  error: string | null;
  isConnected: boolean;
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

export function useBLE(): UseBleResult {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("idle");
  const [data, setData] = useState<BleTelemetry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const stateTone = useMemo(() => {
    const nextState: BleDriverState = data?.state ?? "UNKNOWN";

    if (nextState === "ALERT") {
      return "accent";
    }

    if (nextState === "DROWSY") {
      return "danger";
    }

    return "default";
  }, [data?.state]);

  useEffect(() => {
    return () => {
      unsubscribeRef.current?.();
      bleService.disconnect();
    };
  }, []);

  const connect = async () => {
    setError(null);
    setConnectionStatus("requesting-permissions");

    const permissionsGranted = await bleService.requestPermissions();
    if (!permissionsGranted) {
      setConnectionStatus("error");
      setError("Bluetooth permissions were denied.");
      return;
    }

    try {
      setConnectionStatus("scanning");
      await bleService.scanAndConnect();
      setConnectionStatus("connecting");

      unsubscribeRef.current?.();
      unsubscribeRef.current = bleService.subscribeToTelemetry(
        (telemetry) => {
          setData(telemetry);
          setConnectionStatus("connected");
          setError(null);
        },
        (message) => {
          setConnectionStatus("error");
          setError(message);
        },
      );

      setData((current) => current ?? DEFAULT_DATA);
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
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    await bleService.disconnect();
    setConnectionStatus("idle");
  };

  return {
    connect,
    connectionStatus,
    data,
    disconnect,
    error,
    isConnected: connectionStatus === "connected",
    stateTone,
  };
}
