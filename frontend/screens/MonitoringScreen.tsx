import * as ImageManipulator from "expo-image-manipulator";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";

import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import { loadModel } from "../ai/loadModel";

type LoadedModel = Awaited<ReturnType<typeof loadModel>>;

const FRAME_INTERVAL_MS = 1200;
const ALERT_RESET_MS = 4000;

export function MonitoringScreen() {
  const cameraRef = useRef<CameraView | null>(null);
  const modelRef = useRef<LoadedModel | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isCapturingRef = useRef(false);
  const alertOpacity = useRef(new Animated.Value(0)).current;

  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState("Initializing AI");
  const [drowsy, setDrowsy] = useState(false);
  const [yawning, setYawning] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [lastInference, setLastInference] = useState("Waiting for frame");

  useEffect(() => {
    void initializeSystem();

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const initializeSystem = async () => {
    try {
      const permissionResult = await requestPermission();

      if (!permissionResult.granted) {
        setStatus("Camera permission required");
        return;
      }

      setStatus("Loading TensorFlow Lite model");
      const loadedModel = await loadModel();

      modelRef.current = loadedModel;
      setModelReady(true);
      setStatus("Monitoring driver");
      startFrameProcessing();
    } catch (error) {
      console.log(error);
      setStatus("Model initialization failed");
    }
  };

  const startFrameProcessing = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
    }

    intervalRef.current = setInterval(() => {
      void captureFrame();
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
        base64: false,
        skipProcessing: true,
      });

      if (!photo?.uri) {
        return;
      }

      await runModel(photo.uri);
    } catch (error) {
      console.log(error);
      setStatus("Frame capture failed");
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

  const dequantize = (value: number, scale: number, zeroPoint: number) => {
    return (value - zeroPoint) * scale;
  };

  const processYOLO = (data: number[]) => {
    const detections: Array<{
      x: number;
      y: number;
      w: number;
      h: number;
      confidence: number;
      classId: number;
    }> = [];
    const numClasses = 3;
    const step = 5 + numClasses;

    for (let index = 0; index < data.length; index += step) {
      const x = data[index];
      const y = data[index + 1];
      const w = data[index + 2];
      const h = data[index + 3];
      const objectConfidence = data[index + 4];

      let maxClass = 0;
      let maxScore = 0;

      for (let classIndex = 0; classIndex < numClasses; classIndex += 1) {
        const score = data[index + 5 + classIndex];
        if (score > maxScore) {
          maxScore = score;
          maxClass = classIndex;
        }
      }

      const confidence = objectConfidence * maxScore;

      if (confidence > 0.5) {
        detections.push({
          x,
          y,
          w,
          h,
          confidence,
          classId: maxClass,
        });
      }
    }

    return detections;
  };

  const checkDrowsiness = (detections: Array<{ classId: number }>) => {
    return detections.some((detection) => detection.classId === 0 || detection.classId === 1);
  };

  const runModel = async (imageUri: string) => {
    const model = modelRef.current;

    if (!model?.run) {
      setStatus("Model not ready");
      return;
    }

    try {
      setStatus("Preprocessing frame");

      const tensor = await preprocessImage(imageUri);
      if (!tensor) {
        return;
      }

      setStatus("Running inference");
      const result = await model.run([tensor]);

      const scale = 0.00392;
      const zeroPoint = -128;
      const outputArray = result[0] as ArrayLike<number | bigint> | undefined;
      const rawOutput = Array.from(outputArray ?? [], (value) => Number(value));
      const floatOutput = rawOutput.map((value) => dequantize(value, scale, zeroPoint));
      const detections = processYOLO(floatOutput);
      const isDrowsy = checkDrowsiness(detections);

      setYawning(detections.some((detection) => detection.classId === 1));

      if (isDrowsy) {
        triggerAlert("Drowsiness detected");
      }

      setLastInference("Inference complete");
      setStatus("Monitoring driver");
    } catch (error) {
      console.log(error);
      setLastInference("Inference failed");
      setStatus("Inference error");
    }
  };

  const triggerAlert = (reason: string) => {
    setDrowsy(true);
    setStatus(reason);
    Vibration.vibrate(1000);

    Animated.sequence([
      Animated.timing(alertOpacity, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.timing(alertOpacity, {
        toValue: 0,
        duration: 260,
        useNativeDriver: true,
      }),
    ]).start();

    setTimeout(() => {
      setDrowsy(false);
      setStatus("Monitoring driver");
    }, ALERT_RESET_MS);
  };

  const permissionDenied = permission && !permission.granted;

  return (
    <AppScreen>
      <ScreenHeader
        eyebrow="Monitor"
        title="Live driver monitoring"
        subtitle="Camera preview, fatigue inference status, and active alert feedback in one focused workspace."
      />

      <View style={styles.previewShell}>
        {permissionDenied ? (
          <View style={styles.permissionPanel}>
            <Text style={styles.permissionTitle}>Camera permission required</Text>
            <Text style={styles.permissionText}>
              Enable camera access to start live drowsiness analysis.
            </Text>
          </View>
        ) : permission?.granted ? (
          <>
            <CameraView ref={cameraRef} style={styles.camera} facing="front" />
            <View style={[styles.detectionBox, drowsy ? styles.detectionBoxAlert : null]} />
            <View style={styles.previewStatus}>
              <Text style={styles.previewStatusText}>{status}</Text>
            </View>
            <Animated.View style={[styles.inlineAlert, { opacity: alertOpacity }]}>
              <Text style={styles.inlineAlertTitle}>Driver drowsiness detected</Text>
              <Text style={styles.inlineAlertText}>Please take a break.</Text>
            </Animated.View>
          </>
        ) : (
          <View style={styles.permissionPanel}>
            <ActivityIndicator color="#38bdf8" />
            <Text style={styles.permissionText}>Preparing camera access...</Text>
          </View>
        )}
      </View>

      <AppCard>
        <Text style={styles.cardTitle}>Detection Status</Text>
        <View style={styles.infoStack}>
          <InfoRow label="Current state" value={status} valueTone={drowsy ? "danger" : "accent"} />
          <InfoRow label="Model" value={modelReady ? "Loaded" : "Loading"} valueTone="accent" />
          <InfoRow label="Last inference" value={lastInference} />
          <InfoRow label="Yawning" value={yawning ? "Detected" : "No"} valueTone={yawning ? "warning" : "default"} />
        </View>
      </AppCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  previewShell: {
    height: 420,
    overflow: "hidden",
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
    backgroundColor: "#020617",
  },
  camera: {
    flex: 1,
  },
  permissionPanel: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 10,
  },
  permissionTitle: {
    color: "#f8fafc",
    fontSize: 20,
    fontWeight: "700",
  },
  permissionText: {
    color: "#94a3b8",
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  detectionBox: {
    position: "absolute",
    top: "27%",
    left: "24%",
    width: 210,
    height: 210,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: "#38bdf8",
  },
  detectionBoxAlert: {
    borderColor: "#fb7185",
  },
  previewStatus: {
    position: "absolute",
    top: 18,
    left: 18,
    right: 18,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: "rgba(2, 6, 23, 0.7)",
  },
  previewStatusText: {
    color: "#e2e8f0",
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  inlineAlert: {
    position: "absolute",
    left: 18,
    right: 18,
    bottom: 18,
    borderRadius: 20,
    padding: 16,
    backgroundColor: "rgba(190, 24, 93, 0.85)",
  },
  inlineAlertTitle: {
    color: "#fff1f2",
    fontSize: 16,
    fontWeight: "700",
  },
  inlineAlertText: {
    color: "#ffe4e6",
    fontSize: 13,
    marginTop: 4,
  },
  cardTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 16,
  },
  infoStack: {
    gap: 14,
  },
});


