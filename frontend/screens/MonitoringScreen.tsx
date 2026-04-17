import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { Href, useRouter } from "expo-router";
import {
  Camera,
  runAsync,
  useCameraFormat,
  useCameraDevice,
  useCameraPermission,
  useFrameProcessor,
} from "react-native-vision-camera";
import {
  useFaceDetector,
  type FrameFaceDetectionOptions,
} from "react-native-vision-camera-face-detector";
import { Worklets, useSharedValue } from "react-native-worklets-core";
import { useResizePlugin } from "vision-camera-resize-plugin";
import { useIsFocused } from "@react-navigation/native";

import { loadModel } from "../ai/loadModel";
import { AppScreen } from "../components/AppScreen";
import { useBLE } from "../hooks/useBLE";
import { VisionModelName } from "../lib/dynamicFusion";
import {
  MonitoringModels,
  runVisionInferencePipeline,
  VisionInferenceSnapshot,
} from "../lib/inference";
import {
  getFocusScore,
  getMonitoringSessionState,
  onFrame,
  onGripData,
  setSteeringConnected,
  startSession,
  stopSession,
  subscribeToMonitoringSession,
} from "../services/monitoringSession";
import {
  launchEmergencyCall,
  playEmergencyAlarm,
  stopEmergencyAlarm,
  unloadEmergencyAlarm,
} from "../services/emergencyResponse";

type LoadedModel = Awaited<ReturnType<typeof loadModel>>;
type DetectionSnapshot = VisionInferenceSnapshot;

const CAMERA_PREVIEW_FPS = 30;
const MAX_INFERENCE_RATE_FPS = 2;
const INFERENCE_INTERVAL_MS = 1000 / MAX_INFERENCE_RATE_FPS;
const FRAME_PROCESSOR_ERROR_COOLDOWN_MS = 5000;
const EMPTY_DETECTION_SNAPSHOT: DetectionSnapshot = {
  activeModels: [],
  confidence: 0,
  eyeClosed: false,
  eyeScore: 0,
  faceDetected: false,
  fallbackScore: 0,
  failureReasons: {},
  finalScore: 0,
  inferenceAt: 0,
  label: "No active models",
  probabilities: [0, 0, 0, 0],
  yawning: false,
  yawnScore: 0,
};
const homeRoute = "/(tabs)/home" as Href;

const INITIAL_MONITORING_MODELS: MonitoringModels = {
  eyeModel: null,
  fallbackModel: null,
  mouthModel: null,
};
const FACE_DETECTION_OPTIONS: FrameFaceDetectionOptions = {
  autoMode: false,
  cameraFacing: "front",
  classificationMode: "all",
  contourMode: "none",
  landmarkMode: "all",
  minFaceSize: 0.15,
  performanceMode: "fast",
  trackingEnabled: true,
};

function getBleStateColor(state: string) {
  if (state === "DROWSY") {
    return "#ef4444";
  }

  if (state === "ALERT") {
    return "#22c55e";
  }

  return "#94a3b8";
}

function getConnectionLabel(connectionStatus: ReturnType<typeof useBLE>["connectionStatus"]) {
  switch (connectionStatus) {
    case "connected":
      return "Connected";
    case "scanning":
      return "Scanning";
    case "connecting":
      return "Subscribing";
    case "requesting-permissions":
      return "Checking permissions";
    case "error":
      return "Connection error";
    default:
      return "Disconnected";
  }
}

function isBleBusy(connectionStatus: ReturnType<typeof useBLE>["connectionStatus"]) {
  return (
    connectionStatus === "requesting-permissions" ||
    connectionStatus === "scanning" ||
    connectionStatus === "connecting"
  );
}

function getCameraStatus(
  hasPermission: boolean,
  deviceReady: boolean,
  formatReady: boolean,
  modelReady: boolean,
  cameraEnabled: boolean,
) {
  if (!cameraEnabled) {
    return "Camera off";
  }

  if (!hasPermission) {
    return "Camera permission needed";
  }

  if (!deviceReady) {
    return "No front camera";
  }

  if (!formatReady) {
    return "Camera format unavailable";
  }

  if (!modelReady) {
    return "Loading ML";
  }

  return "Live";
}

function getEyeStatus(snapshot: DetectionSnapshot) {
  if (snapshot.eyeClosed) {
    return "Closed";
  }

  return "Open";
}

function formatInferenceLag(inferenceAt: number) {
  if (!inferenceAt) {
    return "--";
  }

  const elapsedSeconds = Math.max(0, (Date.now() - inferenceAt) / 1000);
  return `${elapsedSeconds.toFixed(1)}s`;
}

function formatActiveModels(activeModels: VisionModelName[]) {
  if (activeModels.length === 0) {
    return "None";
  }

  return activeModels.join(", ");
}

export function MonitoringScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("front");
  const cameraFormat = useCameraFormat(device, [{ fps: CAMERA_PREVIEW_FPS }]);
  const { resize } = useResizePlugin();
  const modelLoadingRef = useRef(false);
  const lastFrameProcessorErrorAtRef = useRef(0);
  const emergencyCallAttemptedRef = useRef(false);
  const lastInferenceAt = useSharedValue(0);
  const cachedDetection = useSharedValue<DetectionSnapshot>(EMPTY_DETECTION_SNAPSHOT);
  const [models, setModels] = useState<MonitoringModels>(INITIAL_MONITORING_MODELS);
  const [modelError, setModelError] = useState<string | null>(null);
  const [endingTrip, setEndingTrip] = useState(false);
  const [detectionSnapshot, setDetectionSnapshot] =
    useState<DetectionSnapshot>(EMPTY_DETECTION_SNAPSHOT);
  const { detectFaces, stopListeners } = useFaceDetector(FACE_DETECTION_OPTIONS);

  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const { connect, connectionStatus, data, disconnect, error, isConnected, stateTone } =
    useBLE();

  const modelReady = Boolean(models.fallbackModel);
  const cameraPreviewReady =
    isFocused &&
    session.cameraEnabled &&
    hasPermission &&
    Boolean(device) &&
    Boolean(cameraFormat);
  const cameraProcessingReady = cameraPreviewReady && modelReady;
  const bleState = data?.state ?? "UNKNOWN";
  const bleStateColor = getBleStateColor(bleState);
  const connectionLabel = getConnectionLabel(connectionStatus);
  const isBusy = isBleBusy(connectionStatus);
  const focusScore = getFocusScore(session);
  const scorePercent = Math.round(session.weightedScore * 100);
  const eyeScorePercent = Math.round(session.eyeScore * 100);
  const gripScorePercent = Math.round(session.gripScore * 100);
  const cameraStatus = getCameraStatus(
    hasPermission,
    Boolean(device),
    Boolean(cameraFormat),
    modelReady,
    session.cameraEnabled,
  );
  const eyeStatus = getEyeStatus(detectionSnapshot);
  const detectionAge = formatInferenceLag(detectionSnapshot.inferenceAt);
  const activeModelSummary = formatActiveModels(detectionSnapshot.activeModels);

  const handleFrameResult = useCallback((result: DetectionSnapshot) => {
    setModelError((current) =>
      current === "Detection temporarily unavailable." ? null : current,
    );
    setDetectionSnapshot(result);
    onFrame({
      activeModels: result.activeModels,
      cameraScore: result.finalScore,
      eyeClosed: result.eyeClosed,
      eyeScore: result.eyeScore,
      fallbackScore: result.fallbackScore,
      yawning: result.yawning,
      yawnScore: result.yawnScore,
    });
  }, []);

  const handleFrameProcessorError = useCallback((message: string) => {
    const now = Date.now();
    if (now - lastFrameProcessorErrorAtRef.current < FRAME_PROCESSOR_ERROR_COOLDOWN_MS) {
      return;
    }

    lastFrameProcessorErrorAtRef.current = now;
    console.warn("Frame processor warning:", message);
    setModelError("Detection temporarily unavailable.");
  }, []);

  const reportFrameResult = useMemo(
    () => Worklets.createRunOnJS(handleFrameResult),
    [handleFrameResult],
  );
  const reportFrameProcessorError = useMemo(
    () => Worklets.createRunOnJS(handleFrameProcessorError),
    [handleFrameProcessorError],
  );

  const frameProcessor = useFrameProcessor(
    (frame) => {
      "worklet";

      if (!models.fallbackModel) {
        return;
      }

      const now =
        typeof performance !== "undefined" && typeof performance.now === "function"
          ? performance.now()
          : Date.now();

      if (now - lastInferenceAt.value < INFERENCE_INTERVAL_MS) {
        return;
      }

      lastInferenceAt.value = now;

      try {
        runAsync(frame, () => {
          "worklet";

          try {
            const snapshot = runVisionInferencePipeline(frame, models, detectFaces, resize);
            cachedDetection.value = snapshot;
            reportFrameResult(snapshot);
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "Unknown frame processing error";
            reportFrameProcessorError(message);
          }
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown frame processing error";
        reportFrameProcessorError(message);
      }
    },
    [
      cachedDetection,
      detectFaces,
      lastInferenceAt,
      models,
      reportFrameProcessorError,
      reportFrameResult,
      resize,
    ],
  );

  useEffect(() => {
    return () => {
      stopListeners();
    };
  }, [stopListeners]);

  useEffect(() => {
    if (isFocused && !endingTrip && !session.tripStartedAt) {
      startSession();
    }
  }, [endingTrip, isFocused, session.tripStartedAt]);

  useEffect(() => {
    let cancelled = false;

    const prepareCamera = async () => {
      if (models.fallbackModel || modelLoadingRef.current) {
        return;
      }

      if (!hasPermission) {
        const granted = await requestPermission();
        if (!granted) {
          return;
        }
      }

      try {
        modelLoadingRef.current = true;
        const loadedFallbackModel = await loadModel();
        if (!cancelled) {
          setModels({
            eyeModel: null,
            fallbackModel: loadedFallbackModel,
            mouthModel: null,
          });
          setModelError(null);
          modelLoadingRef.current = false;
        }
      } catch (loadError) {
        if (!cancelled) {
          setModelError(
            loadError instanceof Error ? loadError.message : "Unable to load model.",
          );
          modelLoadingRef.current = false;
        }
      } finally {
        if (cancelled) {
          modelLoadingRef.current = false;
        }
      }
    };

    void prepareCamera();

    return () => {
      cancelled = true;
    };
  }, [hasPermission, models.fallbackModel, requestPermission]);

  useEffect(() => {
    setSteeringConnected(isConnected);
  }, [isConnected]);

  useEffect(() => {
    if (data) {
      onGripData(data);
    }
  }, [data]);

  useEffect(() => {
    if (session.alertToken > 0) {
      Vibration.vibrate([0, 150]);
    }
  }, [session.alertToken]);

  useEffect(() => {
    let cancelled = false;

    const syncEmergencyAlarm = async () => {
      try {
        if (session.alertActive) {
          await playEmergencyAlarm();
          return;
        }

        await stopEmergencyAlarm();
      } catch (error) {
        if (!cancelled) {
          console.warn("Emergency alarm error:", error);
        }
      }
    };

    void syncEmergencyAlarm();

    return () => {
      cancelled = true;
    };
  }, [session.alertActive]);

  useEffect(() => {
    if (!session.tripStartedAt) {
      emergencyCallAttemptedRef.current = false;
      return;
    }

    if (session.alertToken <= 0 || emergencyCallAttemptedRef.current) {
      return;
    }

    emergencyCallAttemptedRef.current = true;

    void launchEmergencyCall().catch((error) => {
      const message =
        error instanceof Error ? error.message : "Unable to launch emergency calling.";
      Alert.alert("Emergency call unavailable", message);
    });
  }, [session.alertToken, session.tripStartedAt]);

  useEffect(() => {
    if (!isFocused) {
      Vibration.cancel();
    }

    return () => {
      Vibration.cancel();
      void stopEmergencyAlarm();
      lastInferenceAt.value = 0;
      cachedDetection.value = EMPTY_DETECTION_SNAPSHOT;
      setDetectionSnapshot(EMPTY_DETECTION_SNAPSHOT);
    };
  }, [cachedDetection, isFocused, lastInferenceAt]);

  useEffect(() => {
    return () => {
      void unloadEmergencyAlarm();
    };
  }, []);

  const handleEndTrip = async () => {
    setEndingTrip(true);
    Vibration.cancel();
    await stopEmergencyAlarm();
    emergencyCallAttemptedRef.current = false;

    try {
      await stopSession();
      await disconnect();
    } finally {
      setEndingTrip(false);
      router.replace(homeRoute);
    }
  };

  return (
    <AppScreen scrollable={false} contentContainerStyle={styles.screenContent}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>Monitor</Text>
        <Text style={styles.title}>Live driver monitoring</Text>
        <Text style={styles.subtitle}>
          The camera stays smooth at 30 FPS while face-aware ROI fusion runs twice per second.
        </Text>
      </View>

      <View style={styles.mainPanel}>
        <ScorePanel
          alertReason={session.lastAlertReason}
          alerts={session.drowsyEvents}
          cameraStatus={cameraStatus}
          driverStatus={session.driverStatus}
          focusScore={focusScore}
          score={scorePercent}
        />

        <GripPanel
          bleState={bleState}
          bleStateColor={bleStateColor}
          connect={connect}
          connectionLabel={connectionLabel}
          data={data}
          disconnect={disconnect}
          error={error}
          gripScore={gripScorePercent}
          isBusy={isBusy}
          isConnected={isConnected}
          stateTone={stateTone}
        />

        <StatsPanel
          activeModels={activeModelSummary}
          cameraScore={Math.round(session.cameraScore * 100)}
          confidence={Math.round(detectionSnapshot.confidence * 100)}
          detectionAge={detectionAge}
          detectionLabel={detectionSnapshot.label}
          driverStatus={session.driverStatus}
          eyeScore={eyeScorePercent}
          eyeStatus={eyeStatus}
          frameStatus={session.lastFrameAt ? "Receiving detections" : "Waiting for detections"}
          perclos={session.perclos}
          weightedScore={scorePercent}
          yawning={session.yawning}
          yawnScore={Math.round(session.yawnScore * 100)}
        />
      </View>

      <FloatingCamera
        alertActive={session.alertActive}
        cameraPreviewReady={cameraPreviewReady}
        cameraProcessingReady={cameraProcessingReady}
        cameraStatus={cameraStatus}
        detectionSnapshot={detectionSnapshot}
        device={device}
        format={cameraFormat}
        frameProcessor={frameProcessor}
        modelError={modelError}
      />

      <View pointerEvents="box-none" style={styles.endTripBar}>
        <Pressable
          accessibilityRole="button"
          disabled={endingTrip}
          onPress={handleEndTrip}
          style={({ pressed }) => [
            styles.endTripButton,
            pressed && !endingTrip ? styles.buttonPressed : null,
            endingTrip ? styles.disabledButton : null,
          ]}
        >
          {endingTrip ? (
            <ActivityIndicator color="#fff1f2" />
          ) : (
            <Text style={styles.endTripButtonText}>End Trip</Text>
          )}
        </Pressable>
      </View>
    </AppScreen>
  );
}

type FloatingCameraProps = {
  alertActive: boolean;
  cameraPreviewReady: boolean;
  cameraProcessingReady: boolean;
  cameraStatus: string;
  detectionSnapshot: DetectionSnapshot;
  device: ReturnType<typeof useCameraDevice>;
  format: ReturnType<typeof useCameraFormat>;
  frameProcessor: ReturnType<typeof useFrameProcessor>;
  modelError: string | null;
};

function FloatingCamera({
  alertActive,
  cameraPreviewReady,
  cameraProcessingReady,
  cameraStatus,
  detectionSnapshot,
  device,
  format,
  frameProcessor,
  modelError,
}: FloatingCameraProps) {
  return (
    <View style={styles.floatingCamera}>
      {device && format ? (
        <Camera
          audio={false}
          device={device}
          enableBufferCompression={false}
          format={format}
          fps={CAMERA_PREVIEW_FPS}
          frameProcessor={cameraProcessingReady ? frameProcessor : undefined}
          isActive={cameraPreviewReady}
          photo={false}
          resizeMode="cover"
          style={styles.camera}
        />
      ) : null}
      {cameraPreviewReady ? (
        <>
          <View style={styles.cameraLiveBadge}>
            <Text style={styles.cameraLiveText}>
              {cameraProcessingReady
                ? `${MAX_INFERENCE_RATE_FPS} FPS inference`
                : "Preparing ML"}
            </Text>
          </View>
          <View style={styles.cameraHud}>
            <HudLine
              label="Eye"
              value={cameraProcessingReady ? getEyeStatus(detectionSnapshot) : "--"}
            />
            <HudLine
              label="Yawn"
              value={cameraProcessingReady ? (detectionSnapshot.yawning ? "Yes" : "No") : "--"}
            />
            <HudLine label="Status" value={alertActive ? "DROWSY" : "ACTIVE"} />
          </View>
          {!cameraProcessingReady ? (
            <View pointerEvents="none" style={styles.cameraLoadingOverlay}>
              <Text style={styles.cameraStatusText}>{modelError ?? cameraStatus}</Text>
            </View>
          ) : null}
        </>
      ) : (
        <View style={styles.cameraOverlay}>
          <Text style={styles.cameraStatusText}>{modelError ?? cameraStatus}</Text>
        </View>
      )}
    </View>
  );
}

function HudLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.hudLine}>
      <Text style={styles.hudLabel}>{label}</Text>
      <Text style={styles.hudValue}>{value}</Text>
    </View>
  );
}

type ScorePanelProps = {
  alertReason: string | null;
  alerts: number;
  cameraStatus: string;
  driverStatus: string;
  focusScore: number;
  score: number;
};

function ScorePanel({
  alertReason,
  alerts,
  cameraStatus,
  driverStatus,
  focusScore,
  score,
}: ScorePanelProps) {
  const scoreTone = score >= 50 ? styles.scoreDanger : styles.scoreSafe;

  return (
    <View style={styles.scorePanel}>
      <View>
        <Text style={styles.panelLabel}>Driver status</Text>
        <Text style={[styles.statusValue, scoreTone]}>{driverStatus}</Text>
        <Text style={styles.panelLabel}>Drowsiness score</Text>
        <Text style={[styles.scoreValue, scoreTone]}>{score}%</Text>
      </View>
      <View style={styles.scoreStats}>
        <MetricPill label="Focus" value={`${focusScore}%`} />
        <MetricPill label="Alerts" value={alerts.toString()} tone={alerts > 0 ? "danger" : "default"} />
        <MetricPill label="Camera" value={cameraStatus} />
      </View>
      <Text style={styles.alertLine}>
        {alertReason ? alertReason : "No active alerts"}
      </Text>
    </View>
  );
}

type GripPanelProps = {
  bleState: string;
  bleStateColor: string;
  connect: () => Promise<void>;
  connectionLabel: string;
  data: ReturnType<typeof useBLE>["data"];
  disconnect: () => Promise<void>;
  error: string | null;
  gripScore: number;
  isBusy: boolean;
  isConnected: boolean;
  stateTone: ReturnType<typeof useBLE>["stateTone"];
};

function GripPanel({
  bleState,
  bleStateColor,
  connect,
  connectionLabel,
  data,
  disconnect,
  error,
  gripScore,
  isBusy,
  isConnected,
  stateTone,
}: GripPanelProps) {
  return (
    <View style={styles.panel}>
      <View style={styles.panelHeader}>
        <View>
          <Text style={styles.panelLabel}>Grip force</Text>
          <Text style={[styles.panelTitle, { color: bleStateColor }]}>{bleState}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={isBusy}
          onPress={isConnected ? disconnect : connect}
          style={({ pressed }) => [
            styles.connectButton,
            isConnected ? styles.disconnectButton : styles.connectButtonActive,
            pressed && !isBusy ? styles.buttonPressed : null,
            isBusy ? styles.disabledButton : null,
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

      <View style={styles.metricGrid}>
        <MetricPill label="BLE" value={connectionLabel} tone={isConnected ? "accent" : "default"} />
        <MetricPill label="Grip score" value={`${gripScore}%`} tone={stateTone} />
        <MetricPill label="Grip" value={data ? `${Math.round(data.fsrValue)}` : "--"} />
        <MetricPill label="Avg" value={data ? `${Math.round(data.averageGrip)}` : "--"} />
        <MetricPill label="Drop" value={data ? `${data.dropPercent.toFixed(1)}%` : "--"} />
        <MetricPill label="Fatigue" value={data ? `${Math.round(data.fatigueScore)}/100` : "--"} tone={stateTone} />
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
}

type StatsPanelProps = {
  activeModels: string;
  cameraScore: number;
  confidence: number;
  detectionAge: string;
  detectionLabel: string;
  driverStatus: string;
  eyeScore: number;
  eyeStatus: string;
  frameStatus: string;
  perclos: number;
  weightedScore: number;
  yawning: boolean;
  yawnScore: number;
};

function StatsPanel({
  activeModels,
  cameraScore,
  confidence,
  detectionAge,
  detectionLabel,
  driverStatus,
  eyeScore,
  eyeStatus,
  frameStatus,
  perclos,
  weightedScore,
  yawning,
  yawnScore,
}: StatsPanelProps) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelLabel}>ML pipeline</Text>
      <View style={styles.metricGrid}>
        <MetricPill label="Frames" value={frameStatus} tone="accent" />
        <MetricPill
          label="Inference"
          value={`${MAX_INFERENCE_RATE_FPS.toFixed(0)} FPS`}
          tone="accent"
        />
        <MetricPill label="Eye score" value={`${eyeScore}%`} />
        <MetricPill
          label="Eye status"
          value={eyeStatus}
          tone={eyeStatus === "Closed" ? "danger" : "accent"}
        />
        <MetricPill label="PERCLOS" value={`${Math.round(perclos * 100)}%`} />
        <MetricPill label="Yawn score" value={`${yawnScore}%`} />
        <MetricPill label="Yawning" value={yawning ? "Yes" : "No"} tone={yawning ? "danger" : "default"} />
        <MetricPill label="Detection" value={detectionLabel} />
        <MetricPill label="Models" value={activeModels} />
        <MetricPill label="Confidence" value={`${confidence}%`} />
        <MetricPill label="Camera score" value={`${cameraScore}%`} />
        <MetricPill label="Status" value={driverStatus} tone={driverStatus === "DROWSY" ? "danger" : "accent"} />
        <MetricPill label="Age" value={detectionAge} />
        <MetricPill label="Final score" value={`${weightedScore}%`} tone={weightedScore >= 50 ? "danger" : "accent"} />
      </View>
    </View>
  );
}

type MetricPillProps = {
  label: string;
  tone?: "accent" | "danger" | "default";
  value: string;
};

function MetricPill({ label, tone = "default", value }: MetricPillProps) {
  return (
    <View style={styles.metricPill}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text
        style={[
          styles.metricValue,
          tone === "accent" ? styles.metricAccent : null,
          tone === "danger" ? styles.metricDanger : null,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screenContent: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 92,
  },
  header: {
    paddingRight: 158,
    gap: 6,
    minHeight: 116,
  },
  eyebrow: {
    color: "#67e8f9",
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  title: {
    color: "#f8fafc",
    fontSize: 24,
    fontWeight: "800",
    lineHeight: 30,
  },
  subtitle: {
    color: "#cbd5e1",
    fontSize: 14,
    lineHeight: 20,
  },
  mainPanel: {
    flex: 1,
    gap: 12,
  },
  scorePanel: {
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.18)",
    borderRadius: 8,
    padding: 16,
    gap: 14,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
  },
  scoreValue: {
    fontSize: 52,
    fontWeight: "900",
    lineHeight: 58,
  },
  statusValue: {
    marginBottom: 10,
    fontSize: 28,
    fontWeight: "900",
    lineHeight: 34,
  },
  scoreSafe: {
    color: "#67e8f9",
  },
  scoreDanger: {
    color: "#fb7185",
  },
  scoreStats: {
    flexDirection: "row",
    gap: 8,
  },
  alertLine: {
    color: "#cbd5e1",
    fontSize: 14,
    lineHeight: 20,
  },
  panel: {
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
    borderRadius: 8,
    padding: 14,
    gap: 12,
    backgroundColor: "rgba(2, 6, 23, 0.5)",
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  panelLabel: {
    color: "#94a3b8",
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  panelTitle: {
    marginTop: 4,
    fontSize: 22,
    fontWeight: "900",
  },
  metricGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  metricPill: {
    flexGrow: 1,
    flexBasis: "30%",
    minWidth: 92,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.14)",
    paddingHorizontal: 10,
    paddingVertical: 9,
    backgroundColor: "rgba(30, 41, 59, 0.62)",
  },
  metricLabel: {
    color: "#94a3b8",
    fontSize: 11,
    fontWeight: "700",
    marginBottom: 4,
  },
  metricValue: {
    color: "#e2e8f0",
    fontSize: 14,
    fontWeight: "800",
  },
  metricAccent: {
    color: "#67e8f9",
  },
  metricDanger: {
    color: "#fb7185",
  },
  connectButton: {
    minWidth: 108,
    minHeight: 42,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
  },
  connectButtonActive: {
    backgroundColor: "#0891b2",
  },
  disconnectButton: {
    backgroundColor: "#334155",
  },
  connectButtonText: {
    color: "#f8fafc",
    fontSize: 13,
    fontWeight: "800",
  },
  errorText: {
    color: "#fda4af",
    fontSize: 13,
    lineHeight: 18,
  },
  floatingCamera: {
    position: "absolute",
    top: 18,
    right: 18,
    width: 136,
    height: 204,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(248, 250, 252, 0.2)",
    backgroundColor: "#020617",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.32,
    shadowRadius: 14,
    elevation: 10,
    zIndex: 20,
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    padding: 12,
    backgroundColor: "rgba(2, 6, 23, 0.86)",
  },
  cameraLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
    padding: 12,
    backgroundColor: "rgba(2, 6, 23, 0.24)",
  },
  cameraStatusText: {
    color: "#e2e8f0",
    fontSize: 12,
    fontWeight: "800",
    lineHeight: 16,
    textAlign: "center",
  },
  cameraLiveBadge: {
    position: "absolute",
    left: 8,
    top: 8,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
  },
  cameraLiveText: {
    color: "#67e8f9",
    fontSize: 11,
    fontWeight: "900",
  },
  cameraHud: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 8,
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    backgroundColor: "rgba(2, 6, 23, 0.72)",
  },
  hudLine: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  hudLabel: {
    color: "#94a3b8",
    fontSize: 10,
    fontWeight: "800",
    textTransform: "uppercase",
  },
  hudValue: {
    color: "#f8fafc",
    fontSize: 10,
    fontWeight: "900",
  },
  endTripBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 10,
    alignItems: "center",
    zIndex: 30,
  },
  endTripButton: {
    minWidth: 178,
    height: 52,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#e11d48",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 8,
  },
  endTripButtonText: {
    color: "#fff1f2",
    fontSize: 16,
    fontWeight: "900",
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
  },
  disabledButton: {
    opacity: 0.6,
  },
});
