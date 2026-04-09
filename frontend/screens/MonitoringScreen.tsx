import * as ImageManipulator from "expo-image-manipulator";
import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Animated, StyleSheet, Switch, Text, Vibration, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useIsFocused } from "@react-navigation/native";

import { loadModel } from "../ai/loadModel";
import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import {
  getMonitoringSessionState,
  setCameraEnabled,
  startMonitoringSession,
  subscribeToMonitoringSession,
} from "../services/monitoringSession";

type LoadedModel = Awaited<ReturnType<typeof loadModel>>;

const FRAME_INTERVAL_MS = 1200;
const ALERT_RESET_MS = 4000;

export function MonitoringScreen() {
  const isFocused = useIsFocused();
  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );

  const cameraRef = useRef<CameraView | null>(null);
  const modelRef = useRef<LoadedModel | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const isCapturingRef = useRef(false);
  const alertOpacity = useRef(new Animated.Value(0)).current;
  const eyeClosedStart = useRef<number | null>(null);
  const yawnStart = useRef<number | null>(null);
  const lastAlertTime = useRef(0);
  const drowsyEvents = useRef(0);
  const yawnEvents = useRef(0);

  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState("Initializing AI");
  const [drowsy, setDrowsy] = useState(false);
  const [yawning, setYawning] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [lastInference, setLastInference] = useState("Waiting");

  useEffect(() => {
    if (!session.steeringConnected) {
      startMonitoringSession();
    }
  }, [session.steeringConnected]);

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

    setYawning(false);
    setDrowsy(false);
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

  const processYOLO = (data: number[]) => {
    const detections: Array<{ classId: number }> = [];
    const step = 8;

    for (let index = 0; index < data.length; index += step) {
      const confidence = data[index + 4];

      if (confidence > 0.75) {
        const classId = data[index + 5] > data[index + 6] ? 0 : 1;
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
      const output = Array.from(result[0] ?? [], (value) => Number(value));
      const detections = processYOLO(output);
      const isEyeClosed = detections.some((detection) => detection.classId === 0);
      const isYawning = detections.some((detection) => detection.classId === 1);

      setYawning(isYawning);

      const now = Date.now();

      if (isEyeClosed) {
        if (!eyeClosedStart.current) {
          eyeClosedStart.current = now;
        }

        if (
          now - eyeClosedStart.current >= 3000 &&
          now - lastAlertTime.current > 6000
        ) {
          lastAlertTime.current = now;
          drowsyEvents.current += 1;
          triggerAlert("Eyes closed too long");
        }
      } else {
        eyeClosedStart.current = null;
      }

      if (isYawning) {
        if (!yawnStart.current) {
          yawnStart.current = now;
        }

        if (now - yawnStart.current >= 2000 && now - lastAlertTime.current > 6000) {
          lastAlertTime.current = now;
          yawnEvents.current += 1;
          triggerAlert("Yawning detected");
        }
      } else {
        yawnStart.current = null;
      }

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
        subtitle="Real-time fatigue detection with controlled alerts"
      />

      <View style={styles.previewShell}>
        {!session.cameraEnabled ? (
          <View style={styles.permissionPanel}>
            <Text style={styles.permissionTitle}>Camera is turned off</Text>
            <Text style={styles.permissionSubtitle}>
              Steering stays connected while camera preview is disabled.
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
        <InfoRow
          label="Steering"
          value={session.steeringConnected ? "Connected" : "Disconnected"}
          valueTone={session.steeringConnected ? "accent" : "default"}
        />
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Detection Status</Text>
        <InfoRow label="State" value={status} />
        <InfoRow label="Camera" value={session.cameraEnabled ? "On" : "Off"} />
        <InfoRow
          label="Model"
          value={modelReady ? "Ready" : "Loading"}
          valueTone={modelReady ? "accent" : "default"}
        />
        <InfoRow label="Last inference" value={lastInference} />
        <InfoRow label="Yawning" value={yawning ? "Yes" : "No"} />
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
  cardTitle: { fontSize: 18, marginBottom: 10 },
  toggleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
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
});
