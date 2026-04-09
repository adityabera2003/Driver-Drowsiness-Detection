import * as ImageManipulator from "expo-image-manipulator";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  Vibration,
  View,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useIsFocused } from "@react-navigation/native";

import { loadModel } from "../ai/loadModel";
import { useBLE } from "../hooks/useBLE";
import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import {
  getMonitoringSessionState,
  setCameraEnabled,
  setDrowsyEvents,
  setSteeringConnected,
  setWeightedScore as setSessionWeightedScore,
  startMonitoringSession,
  subscribeToMonitoringSession,
} from "../services/monitoringSession";

type LoadedModel = Awaited<ReturnType<typeof loadModel>>;

const FRAME_INTERVAL_MS = 1200;
const ALERT_RESET_MS = 4000;
const CAMERA_WEIGHT = 0.6;
const FSR_WEIGHT = 0.4;
const DROWSINESS_ALERT_THRESHOLD = 0.5;

export function MonitoringScreen() {
  const isFocused = useIsFocused();
  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const { connect, connectionStatus, data, disconnect, error, isConnected, stateTone } =
    useBLE();

  const cameraRef = useRef<CameraView | null>(null);
  const modelRef = useRef<LoadedModel | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isCapturingRef = useRef(false);
  const alertOpacity = useRef(new Animated.Value(0)).current;
  const eyeClosedStart = useRef<number | null>(null);
  const yawnStart = useRef<number | null>(null);
  const eyeClosureConfirmed = useRef(false);
  const yawnConfirmed = useRef(false);
  const lastAlertTime = useRef(0);
  const drowsyEvents = useRef(0);
  const yawnEvents = useRef(0);

  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState("Initializing AI");
  const [drowsy, setDrowsy] = useState(false);
  const [yawning, setYawning] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [lastInference, setLastInference] = useState("Waiting");
  const [cameraDrowsy, setCameraDrowsy] = useState(false);
  const [weightedScore, setDisplayedWeightedScore] = useState(0);

  const bleState = data?.state ?? "UNKNOWN";
  const fsrDrowsy = bleState === "DROWSY";
  const hasBleTelemetry = isConnected && data !== null && bleState !== "UNKNOWN";
  const cameraAvailable =
    session.cameraEnabled && modelReady && permission?.granted !== false;
  const fsrAvailable = hasBleTelemetry;
  const cameraWeight = cameraAvailable && fsrAvailable ? CAMERA_WEIGHT : cameraAvailable ? 1 : 0;
  const fsrWeight = cameraAvailable && fsrAvailable ? FSR_WEIGHT : fsrAvailable ? 1 : 0;
  const bleStateColor =
    bleState === "DROWSY" ? "#ef4444" : bleState === "ALERT" ? "#22c55e" : "#94a3b8";
  const connectionLabel =
    connectionStatus === "connected"
      ? "Connected"
      : connectionStatus === "scanning"
        ? "Scanning..."
        : connectionStatus === "connecting"
          ? "Subscribing..."
          : connectionStatus === "requesting-permissions"
            ? "Checking permissions..."
            : connectionStatus === "error"
              ? "Connection error"
              : "Disconnected";
  const isBusy =
    connectionStatus === "requesting-permissions" ||
    connectionStatus === "scanning" ||
    connectionStatus === "connecting";

  useEffect(() => {
    if (!session.cameraEnabled) {
      startMonitoringSession();
    }
  }, [session.cameraEnabled]);

  useEffect(() => {
    if (!cameraAvailable && cameraDrowsy) {
      setCameraDrowsy(false);
    }
  }, [cameraAvailable, cameraDrowsy]);

  useEffect(() => {
    setSteeringConnected(isConnected);
  }, [isConnected]);

  useEffect(() => {
    const nextWeightedScore =
      (cameraDrowsy ? cameraWeight : 0) + (fsrDrowsy ? fsrWeight : 0);

    setDisplayedWeightedScore(nextWeightedScore);
    setSessionWeightedScore(nextWeightedScore);

    if (
      nextWeightedScore >= DROWSINESS_ALERT_THRESHOLD &&
      Date.now() - lastAlertTime.current > 6000
    ) {
      lastAlertTime.current = Date.now();
      drowsyEvents.current += 1;

      if (cameraDrowsy && fsrDrowsy) {
        triggerAlert("Camera + grip force drowsiness detected");
        return;
      }

      if (cameraDrowsy) {
        triggerAlert("Camera detected drowsiness");
        return;
      }

      if (fsrDrowsy) {
        triggerAlert("Grip force detected drowsiness");
      }
    }
  }, [cameraDrowsy, cameraWeight, fsrDrowsy, fsrWeight]);

  useEffect(() => {
    if (isFocused && session.cameraEnabled) {
      initializeSystem();
    } else {
      stopEverything(session.cameraEnabled ? "Paused" : "Camera off");
    }

    return () => stopEverything(session.cameraEnabled ? "Paused" : "Camera off");
  }, [isFocused, session.cameraEnabled]);

  const stopEverything = (nextStatus: string) => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    Vibration.cancel();
    isCapturingRef.current = false;
    eyeClosedStart.current = null;
    yawnStart.current = null;
    eyeClosureConfirmed.current = false;
    yawnConfirmed.current = false;

    setYawning(false);
    setDrowsy(false);
    setCameraDrowsy(false);
    setDisplayedWeightedScore(0);
    setSessionWeightedScore(0);
    setStatus(nextStatus);
  };

  const initializeSystem = async () => {
    try {
      const permissionResult = await requestPermission();
      if (!permissionResult.granted) {
        setStatus("Camera permission required");
        return;
      }

      setStatus("Loading model...");
      const loadedModel = await loadModel();

      modelRef.current = loadedModel;
      setModelReady(true);
      setLastInference("Ready");
      setStatus("Monitoring");

      startFrameProcessing();
    } catch (err) {
      console.log(err);
      setStatus("Init failed");
    }
  };

  const startFrameProcessing = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    intervalRef.current = setInterval(() => {
      if (isFocused && session.cameraEnabled) {
        captureFrame();
      }
    }, FRAME_INTERVAL_MS);
  };

  const captureFrame = async () => {
    if (!cameraRef.current || !modelRef.current || isCapturingRef.current) {
      return;
    }

    isCapturingRef.current = true;

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.4,
        skipProcessing: true,
      });

      if (photo?.uri) {
        await runModel(photo.uri);
      }
    } catch (err) {
      console.log(err);
    } finally {
      isCapturingRef.current = false;
    }
  };

  const preprocessImage = async (uri: string) => {
    const resized = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 640, height: 640 } }],
      { base64: true },
    );

    if (!resized.base64) {
      return null;
    }

    const binary = atob(resized.base64);
    const pixels = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
      pixels[index] = binary.charCodeAt(index);
    }

    return pixels;
  };

  const processYOLO = (tensorData: number[]) => {
    const detections: Array<{ classId: number }> = [];
    const step = 8;

    for (let index = 0; index < tensorData.length; index += step) {
      const confidence = tensorData[index + 4];

      if (confidence > 0.75) {
        const classId = tensorData[index + 5] > tensorData[index + 6] ? 0 : 1;
        detections.push({ classId });
      }
    }

    return detections;
  };

  const runModel = async (uri: string) => {
    const model = modelRef.current;
    if (!model?.run) {
      return;
    }

    try {
      const tensor = await preprocessImage(uri);
      if (!tensor) {
        return;
      }

      const result = await model.run([tensor]);
      const outputTensor = result[0] as ArrayLike<number | bigint> | undefined;
      const output = Array.from(outputTensor ?? [], (value) => Number(value));
      const detections = processYOLO(output);
      const isEyeClosed = detections.some((detection) => detection.classId === 0);
      const isYawning = detections.some((detection) => detection.classId === 1);

      setYawning(isYawning);

      const now = Date.now();

      if (isEyeClosed) {
        if (!eyeClosedStart.current) {
          eyeClosedStart.current = now;
        }

        if (now - eyeClosedStart.current >= 3000) {
          eyeClosureConfirmed.current = true;
        }
      } else {
        eyeClosedStart.current = null;
        eyeClosureConfirmed.current = false;
      }

      if (isYawning) {
        if (!yawnStart.current) {
          yawnStart.current = now;
        }

        if (now - yawnStart.current >= 2000 && !yawnConfirmed.current) {
          yawnEvents.current += 1;
          yawnConfirmed.current = true;
        }
      } else {
        yawnStart.current = null;
        yawnConfirmed.current = false;
      }

      setCameraDrowsy(eyeClosureConfirmed.current || yawnConfirmed.current);

      setStatus("Monitoring");
      setLastInference("OK");
    } catch (err) {
      console.log(err);
      setStatus("Error");
    }
  };

  const triggerAlert = (reason: string) => {
    setDrowsy(true);
    setStatus(reason);
    setDrowsyEvents(drowsyEvents.current);
    Vibration.vibrate([0, 150]);

    Animated.sequence([
      Animated.timing(alertOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(alertOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();

    setTimeout(() => {
      setDrowsy(false);
      setStatus("Monitoring");
    }, ALERT_RESET_MS);
  };

  const permissionDenied = permission && !permission.granted;

  return (
    <AppScreen>
      <ScreenHeader
        eyebrow="Monitor"
        title="Live driver monitoring"
        subtitle="Camera inference plus BLE steering telemetry from the SafeDrive ESP32"
      />

      <View style={styles.previewShell}>
        {!session.cameraEnabled ? (
          <View style={styles.permissionPanel}>
            <Text style={styles.permissionTitle}>Camera is turned off</Text>
            <Text style={styles.permissionSubtitle}>
              BLE steering remains available even while the camera preview is disabled.
            </Text>
          </View>
        ) : permissionDenied ? (
          <View style={styles.permissionPanel}>
            <Text style={styles.permissionTitle}>Camera permission required</Text>
          </View>
        ) : (
          <>
            <CameraView ref={cameraRef} style={styles.camera} facing="front" />
            <View style={[styles.detectionBox, drowsy && styles.detectionBoxAlert]} />
            <View style={styles.previewStatus}>
              <Text style={styles.previewStatusText}>{status}</Text>
            </View>
          </>
        )}
      </View>

      <AppCard>
        <Text style={styles.cardTitle}>Steering BLE</Text>
        <View style={styles.connectionHeader}>
          <View style={styles.connectionCopy}>
            <View style={styles.connectionRow}>
              <View
                style={[
                  styles.connectionDot,
                  isConnected ? styles.connectionDotConnected : styles.connectionDotIdle,
                ]}
              />
              <Text style={styles.connectionLabel}>{connectionLabel}</Text>
            </View>
            <Text style={styles.toggleSubtitle}>
              Connect to the ESP32 advertising as SafeDrive and stream grip force data.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={isBusy}
            onPress={isConnected ? disconnect : connect}
            style={({ pressed }) => [
              styles.connectButton,
              isConnected ? styles.disconnectButton : styles.connectButtonActive,
              pressed && !isBusy ? styles.connectButtonPressed : null,
              isBusy ? styles.connectButtonDisabled : null,
            ]}
          >
            {isBusy ? (
              <ActivityIndicator color="#f8fafc" />
            ) : (
              <Text style={styles.connectButtonText}>
                {isConnected ? "Disconnect" : "Connect"}
              </Text>
            )}
          </Pressable>
        </View>

        <View style={[styles.bleStateBanner, { borderColor: bleStateColor }]}>
          <Text style={[styles.bleStateTitle, { color: bleStateColor }]}>
            Steering state: {bleState}
          </Text>
          <Text style={styles.bleStateSubtitle}>
            {bleState === "DROWSY"
              ? "Warning: grip-force variation crossed the drowsiness threshold."
              : bleState === "ALERT"
                ? "Grip-force variation is within the alert range."
                : "Waiting for telemetry from the steering wheel sensor."}
          </Text>
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <InfoRow
          label="Steering"
          value={session.steeringConnected ? "Connected" : "Disconnected"}
          valueTone={session.steeringConnected ? "accent" : "default"}
        />
        <InfoRow
          label="FSR value"
          value={data ? `${Math.round(data.fsrValue)}` : "--"}
          valueTone={stateTone}
        />
        <InfoRow
          label="Delta value"
          value={data ? data.deltaValue.toFixed(1) : "--"}
          valueTone={stateTone}
        />
        <InfoRow label="State" value={bleState} valueTone={stateTone} />
        <InfoRow
          label="FSR weight"
          value={fsrWeight > 0 ? `${Math.round(fsrWeight * 100)}%` : "Inactive"}
          valueTone={fsrWeight > 0 ? "accent" : "default"}
        />
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Monitoring Controls</Text>
        <View style={styles.toggleRow}>
          <View style={styles.toggleCopy}>
            <Text style={styles.toggleTitle}>Camera</Text>
            <Text style={styles.toggleSubtitle}>
              Turn camera monitoring on or off without disconnecting the steering.
            </Text>
          </View>
          <Switch
            value={session.cameraEnabled}
            onValueChange={setCameraEnabled}
            trackColor={{ false: "#334155", true: "#38bdf8" }}
            thumbColor={session.cameraEnabled ? "#f8fafc" : "#cbd5e1"}
          />
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Detection Status</Text>
        <InfoRow label="Vision state" value={status} />
        <InfoRow label="Camera" value={session.cameraEnabled ? "On" : "Off"} />
        <InfoRow
          label="Model"
          value={modelReady ? "Ready" : "Loading"}
          valueTone={modelReady ? "accent" : "default"}
        />
        <InfoRow label="Last inference" value={lastInference} />
        <InfoRow label="Yawning" value={yawning ? "Yes" : "No"} />
        <InfoRow label="Camera drowsy" value={cameraDrowsy ? "Yes" : "No"} />
        <InfoRow
          label="Camera weight"
          value={cameraWeight > 0 ? `${Math.round(cameraWeight * 100)}%` : "Inactive"}
          valueTone={cameraWeight > 0 ? "accent" : "default"}
        />
        <InfoRow
          label="Fusion score"
          value={weightedScore.toFixed(1)}
          valueTone={weightedScore >= DROWSINESS_ALERT_THRESHOLD ? "danger" : "default"}
        />
        <InfoRow label="Drowsy events" value={drowsyEvents.current.toString()} />
        <InfoRow label="Yawning events" value={yawnEvents.current.toString()} />
      </AppCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  previewShell: { height: 420, borderRadius: 28, overflow: "hidden" },
  camera: { flex: 1 },
  permissionPanel: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
    backgroundColor: "rgba(15, 23, 42, 0.92)",
  },
  permissionTitle: { color: "#fff", fontSize: 18 },
  permissionSubtitle: {
    marginTop: 10,
    color: "#94a3b8",
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  detectionBox: {
    position: "absolute",
    top: "27%",
    left: "24%",
    width: 210,
    height: 210,
    borderWidth: 2,
    borderColor: "#38bdf8",
  },
  detectionBoxAlert: { borderColor: "red" },
  previewStatus: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
  },
  previewStatusText: { color: "#fff" },
  cardTitle: { fontSize: 18, marginBottom: 10, color: "#f8fafc" },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 4,
  },
  toggleCopy: {
    flex: 1,
    gap: 4,
  },
  toggleTitle: {
    color: "#f8fafc",
    fontSize: 16,
    fontWeight: "700",
  },
  toggleSubtitle: {
    color: "#94a3b8",
    fontSize: 13,
    lineHeight: 18,
  },
  connectionHeader: {
    flexDirection: "row",
    gap: 12,
    alignItems: "center",
    marginBottom: 14,
  },
  connectionCopy: {
    flex: 1,
    gap: 6,
  },
  connectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  connectionDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
  },
  connectionDotConnected: {
    backgroundColor: "#22c55e",
  },
  connectionDotIdle: {
    backgroundColor: "#64748b",
  },
  connectionLabel: {
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "700",
  },
  connectButton: {
    minWidth: 118,
    minHeight: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  connectButtonActive: {
    backgroundColor: "#0ea5e9",
  },
  disconnectButton: {
    backgroundColor: "#334155",
  },
  connectButtonDisabled: {
    opacity: 0.72,
  },
  connectButtonPressed: {
    transform: [{ scale: 0.98 }],
  },
  connectButtonText: {
    color: "#f8fafc",
    fontSize: 14,
    fontWeight: "700",
  },
  bleStateBanner: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
    backgroundColor: "rgba(2, 6, 23, 0.38)",
  },
  bleStateTitle: {
    fontSize: 16,
    fontWeight: "800",
  },
  bleStateSubtitle: {
    marginTop: 6,
    color: "#cbd5e1",
    fontSize: 13,
    lineHeight: 18,
  },
  errorText: {
    color: "#fda4af",
    fontSize: 13,
    marginBottom: 10,
  },
});

