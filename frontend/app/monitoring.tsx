import * as ImageManipulator from "expo-image-manipulator";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";

import { CameraView, useCameraPermissions } from "expo-camera";
import { Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { loadModel } from "../ai/loadModel";

type LoadedModel = any;

const FRAME_INTERVAL_MS = 1200;
const ALERT_RESET_MS = 4000;

export default function MonitoringScreen() {

  const cameraRef = useRef<CameraView | null>(null);
  const modelRef = useRef<LoadedModel | null>(null);
  const intervalRef = useRef<number | null>(null);
  const isCapturingRef = useRef(false);

  const alertOpacity = useRef(new Animated.Value(0)).current;

  const [permission, requestPermission] = useCameraPermissions();
  const [status, setStatus] = useState("Initializing AI");
  const [drowsy, setDrowsy] = useState(false);
  const [yawning, setYawning] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [lastInference, setLastInference] = useState("Waiting for frame");

  useEffect(() => {

    initializeSystem();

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

      setStatus("Monitoring Driver");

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
      captureFrame();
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
        skipProcessing: true
      });

      if (!photo?.uri) return;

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
      { base64: true }
    );

    if (!resized.base64) return null;

    const binary = atob(resized.base64);
    const pixels = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i++) {
      pixels[i] = binary.charCodeAt(i);
    }

    return pixels;

  };

  // 🔥 YOLO UTILS

  const dequantize = (value: number, scale: number, zeroPoint: number) => {
    return (value - zeroPoint) * scale;
  };

  const processYOLO = (data: number[]) => {
    const detections: any[] = [];

    const numClasses = 3;
    const step = 5 + numClasses;

    for (let i = 0; i < data.length; i += step) {

      const x = data[i];
      const y = data[i + 1];
      const w = data[i + 2];
      const h = data[i + 3];
      const objConf = data[i + 4];

      let maxClass = 0;
      let maxScore = 0;

      for (let j = 0; j < numClasses; j++) {
        const score = data[i + 5 + j];
        if (score > maxScore) {
          maxScore = score;
          maxClass = j;
        }
      }

      const confidence = objConf * maxScore;

      if (confidence > 0.5) {
        detections.push({
          x,
          y,
          w,
          h,
          confidence,
          classId: maxClass
        });
      }

    }

    return detections;
  };

  const checkDrowsiness = (detections: any[]) => {
    return detections.some(det => det.classId === 0 || det.classId === 1);
  };

  //  MAIN INFERENCE

  const runModel = async (imageUri: string) => {

    const model = modelRef.current;

    if (!model?.run) {
      setStatus("Model not ready");
      return;
    }

    try {

      setStatus("Preprocessing image");

      const tensor = await preprocessImage(imageUri);
      if (!tensor) return;

      setStatus("Running inference");

      const result = await model.run([tensor]);

      console.log("Raw output length:", result[0]?.length);

      // 🔥 Dequantize (adjust later)
      const scale = 0.00392;
      const zeroPoint = -128;

      const floatOutput = result[0].map((v: number) =>
        dequantize(v, scale, zeroPoint)
      );

      // 🔥 Decode YOLO
      const detections = processYOLO(floatOutput);

      console.log("Detections:", detections);

      // 🔥 Decision
      const isDrowsy = checkDrowsiness(detections);

      if (isDrowsy) {
        triggerAlert("Drowsiness detected");
      }

      setLastInference("Inference complete");
      setStatus("Monitoring Driver");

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
        duration: 300,
        useNativeDriver: true
      }),
      Animated.timing(alertOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true
      })
    ]).start();

    setTimeout(() => {

      setDrowsy(false);
      setStatus("Monitoring Driver");

    }, ALERT_RESET_MS);

  };

  if (!permission) {
    return <View style={styles.container} />;
  }

  if (!permission.granted) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.container}>
          <Text style={{ color: "white" }}>Camera Permission Required</Text>
        </View>
      </>
    );
  }

  return (

    <>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.container}>

        <CameraView
          ref={cameraRef}
          style={styles.camera}
          facing="front"
        />

        <View style={[styles.detectionBox, drowsy ? styles.detectionBoxAlert : null]} />

        <View style={styles.statusBar}>
          <Ionicons name="analytics-outline" size={20} color="#22d3ee" />
          <Text style={styles.statusText}>{status}</Text>
        </View>

        <Animated.View style={[styles.alertContainer, { opacity: alertOpacity }]}>

          <LinearGradient
            colors={["#ef4444", "#b91c1c"]}
            style={styles.alertGradient}
          >

            <Ionicons name="warning-outline" size={32} color="white" />

            <Text style={styles.alertTitle}>
              Driver Drowsiness Detected
            </Text>

            <Text style={styles.alertSubtitle}>
              Eyes closed or yawning detected{"\n"}Please take a break
            </Text>

          </LinearGradient>

        </Animated.View>

        <View style={styles.infoPanel}>

          <Text style={styles.infoText}>
            Model : {modelReady ? "LOADED" : "LOADING"}
          </Text>

          <Text style={styles.infoText}>
            Last Run : {lastInference}
          </Text>

          <Text style={styles.infoText}>
            Yawning : {yawning ? "YES" : "NO"}
          </Text>

        </View>

      </View>
    </>

  );

}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#000" },
  camera: { flex: 1 },
  detectionBox: {
    position: "absolute",
    top: "30%",
    left: "25%",
    width: 200,
    height: 200,
    borderWidth: 2,
    borderColor: "#22d3ee",
    borderRadius: 12
  },
  detectionBoxAlert: {
    borderColor: "#ef4444"
  },
  statusBar: {
    position: "absolute",
    top: 60,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20
  },
  statusText: {
    color: "#22d3ee",
    marginLeft: 8,
    fontSize: 14
  },
  alertContainer: {
    position: "absolute",
    top: "35%",
    alignSelf: "center"
  },
  alertGradient: {
    padding: 25,
    borderRadius: 18,
    alignItems: "center",
    width: 280
  },
  alertTitle: {
    color: "white",
    fontSize: 18,
    fontWeight: "600",
    marginTop: 10
  },
  alertSubtitle: {
    color: "#fecaca",
    marginTop: 6,
    textAlign: "center"
  },
  infoPanel: {
    position: "absolute",
    bottom: 60,
    alignSelf: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
    padding: 15,
    borderRadius: 15
  },
  infoText: {
    color: "#22d3ee",
    fontSize: 14,
    marginBottom: 6
  }
});