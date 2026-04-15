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
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { Href, useRouter } from "expo-router";
import {
  Camera,
  useCameraFormat,
  useCameraDevice,
  useCameraPermission,
  useFrameProcessor,
} from "react-native-vision-camera";
import { Worklets, useSharedValue } from "react-native-worklets-core";
import { useResizePlugin } from "vision-camera-resize-plugin";
import { useIsFocused } from "@react-navigation/native";

import { loadModel } from "../ai/loadModel";
import { AppScreen } from "../components/AppScreen";
import {
  DrowsinessDetection,
  DrowsinessFrameResult,
  MODEL_INPUT_HEIGHT,
  MODEL_INPUT_WIDTH,
  processModelOutput,
} from "../lib/drowsiness-model";
import { resetDrowsinessPipeline } from "../lib/drowsiness-pipeline";
import { useBLE } from "../hooks/useBLE";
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

type LoadedModel = Awaited<ReturnType<typeof loadModel>>;
type PreviewSize = { width: number; height: number };
type DetectionSnapshot = DrowsinessFrameResult & {
  inferenceAt: number;
};

type InputDebugSnapshot = {
  dataType: "float32";
  expectedShape: [number, number, number];
  frameHeight: number;
  framePixelFormat: string;
  frameWidth: number;
  inputLength: number;
  maxValue: number;
  meanValue: number;
  minValue: number;
  pixelFormat: "rgb";
};

const CAMERA_PREVIEW_FPS = 30;
const MAX_INFERENCE_RATE_FPS = 1;
const INFERENCE_INTERVAL_MS = 1000 / MAX_INFERENCE_RATE_FPS;
const FRAME_PROCESSOR_ERROR_COOLDOWN_MS = 5000;
const CAMERA_SESSION_RETRY_COOLDOWN_MS = 1500;
const INPUT_DEBUG_LOG_INTERVAL_MS = 5000;
const INPUT_DEBUG_SAMPLE_SIZE = 96;
const EMPTY_DETECTION_SNAPSHOT: DetectionSnapshot = {
  debug: {
    detectionCount: 0,
    maxObjectness: 0,
    maxScore: 0,
    preNmsCount: 0,
  },
  detections: [],
  fatigueMetrics: {
    fatigueScore: 0,
    fatigueScoreRaw: 0,
    isDrowsy: false,
    perclos: 0,
    yawnRate: 0,
  },
  eyeClosed: false,
  inferenceAt: 0,
  isDrowsy: false,
  topDetection: null,
  yawning: false,
};
const homeRoute = "/(tabs)/home" as Href;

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

export function MonitoringScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("front");
  const cameraFormat = useCameraFormat(device, [{ fps: CAMERA_PREVIEW_FPS }]);
  const { resize } = useResizePlugin();
  const modelLoadingRef = useRef(false);
  const lastFrameProcessorErrorAtRef = useRef(0);
  const lastCameraSessionRetryAtRef = useRef(0);
  const lastInferenceAt = useSharedValue(0);
  const lastInputDebugAt = useSharedValue(0);
  const [cameraSessionMode, setCameraSessionMode] = useState<"preferred" | "compatible">(
    "preferred",
  );
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [endingTrip, setEndingTrip] = useState(false);
  const [detectionSnapshot, setDetectionSnapshot] =
    useState<DetectionSnapshot>(EMPTY_DETECTION_SNAPSHOT);

  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const { connect, connectionStatus, data, disconnect, error, isConnected, stateTone } =
    useBLE();

  const selectedCameraFormat =
    cameraSessionMode === "preferred" ? cameraFormat : undefined;
  const modelReady = Boolean(model);
  const cameraPreviewReady =
    isFocused &&
    session.cameraEnabled &&
    hasPermission &&
    Boolean(device);
  const cameraProcessingReady = cameraPreviewReady && modelReady;
  const bleState = data?.state ?? "UNKNOWN";
  const bleStateColor = getBleStateColor(bleState);
  const connectionLabel = getConnectionLabel(connectionStatus);
  const isBusy = isBleBusy(connectionStatus);
  const focusScore = getFocusScore(session);
  const scorePercent = Math.round(session.weightedScore * 100);
  const gripScorePercent = Math.round(session.gripScore * 100);
  const cameraStatus = getCameraStatus(
    hasPermission,
    Boolean(device),
    cameraSessionMode === "preferred" ? Boolean(cameraFormat) : true,
    modelReady,
    session.cameraEnabled,
  );
  const eyeStatus = getEyeStatus(detectionSnapshot);
  const detectionAge = formatInferenceLag(detectionSnapshot.inferenceAt);

  const handleFrameResult = useCallback((result: DetectionSnapshot) => {
    setModelError((current) =>
      current === "Detection temporarily unavailable." ? null : current,
    );
    setDetectionSnapshot(result);
    onFrame({
      fatigueScore: result.fatigueMetrics.fatigueScore,
      hasEyeClosed: result.eyeClosed,
      hasYawn: result.yawning,
      perclos: result.fatigueMetrics.perclos,
      yawnRate: result.fatigueMetrics.yawnRate,
    });
  }, []);

  const handleModelOutput = useCallback((outputTensor: unknown, inferenceAt: number) => {
    const result = processModelOutput(
      outputTensor && typeof outputTensor === "object" && "length" in outputTensor
        ? (outputTensor as Parameters<typeof processModelOutput>[0])
        : null,
      { timestampMs: inferenceAt },
    );

    handleFrameResult({
      ...result,
      inferenceAt,
    });
  }, [handleFrameResult]);

  const handleFrameProcessorError = useCallback((message: string) => {
    const now = Date.now();
    if (now - lastFrameProcessorErrorAtRef.current < FRAME_PROCESSOR_ERROR_COOLDOWN_MS) {
      return;
    }

    lastFrameProcessorErrorAtRef.current = now;
    console.warn("Frame processor warning:", message);
    setModelError("Detection temporarily unavailable.");
  }, []);

  const handleInputDebug = useCallback((snapshot: InputDebugSnapshot) => {
    console.log("[DrowsinessPipeline] input diagnostics", snapshot);
  }, []);

  const handleCameraError = useCallback((error: { code?: string; message?: string }) => {
    const message = error.message ?? "Unable to configure camera session.";
    const isInvalidOutputConfiguration = error.code === "session/invalid-output-configuration";

    console.warn("Camera session warning:", error.code ?? "unknown", message);

    if (isInvalidOutputConfiguration && cameraSessionMode === "preferred") {
      const now = Date.now();
      if (now - lastCameraSessionRetryAtRef.current > CAMERA_SESSION_RETRY_COOLDOWN_MS) {
        lastCameraSessionRetryAtRef.current = now;
        setCameraSessionMode("compatible");
        setModelError("Using camera compatibility mode on this device.");
        return;
      }
    }

    setModelError(message);
  }, [cameraSessionMode]);

  const reportFrameResult = useMemo(
    () => Worklets.createRunOnJS(handleModelOutput),
    [handleModelOutput],
  );
  const reportFrameProcessorError = useMemo(
    () => Worklets.createRunOnJS(handleFrameProcessorError),
    [handleFrameProcessorError],
  );
  const reportInputDebug = useMemo(
    () => Worklets.createRunOnJS(handleInputDebug),
    [handleInputDebug],
  );

  useEffect(() => {
    let cancelled = false;

    const ensurePermission = async () => {
      const permission = await Camera.requestCameraPermission();

      if (cancelled) {
        return;
      }

      if (permission !== "granted") {
        setModelError("Camera permission required");
        return;
      }

      if (!hasPermission) {
        await requestPermission();
      }
    };

    if (isFocused) {
      void ensurePermission();
    }

    return () => {
      cancelled = true;
    };
  }, [hasPermission, isFocused, requestPermission]);

  const frameProcessor = useFrameProcessor(
    (frame) => {
      "worklet";

      if (!model) {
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
        const input = resize(frame, {
          scale: {
            width: MODEL_INPUT_WIDTH,
            height: MODEL_INPUT_HEIGHT,
          },
          pixelFormat: "rgb",
          dataType: "float32",
        });

        if (now - lastInputDebugAt.value >= INPUT_DEBUG_LOG_INTERVAL_MS) {
          lastInputDebugAt.value = now;

          let minValue = Number.POSITIVE_INFINITY;
          let maxValue = Number.NEGATIVE_INFINITY;
          let sumValue = 0;
          const sampleCount = Math.min(INPUT_DEBUG_SAMPLE_SIZE, input.length);
          const stride =
            sampleCount > 0 ? Math.max(1, Math.floor(input.length / sampleCount)) : 1;
          let observedCount = 0;

          for (
            let index = 0;
            index < input.length && observedCount < sampleCount;
            index += stride
          ) {
            const value = input[index] ?? 0;
            minValue = Math.min(minValue, value);
            maxValue = Math.max(maxValue, value);
            sumValue += value;
            observedCount += 1;
          }

          reportInputDebug({
            dataType: "float32",
            expectedShape: [MODEL_INPUT_HEIGHT, MODEL_INPUT_WIDTH, 3],
            frameHeight: frame.height,
            framePixelFormat: frame.pixelFormat,
            frameWidth: frame.width,
            inputLength: input.length,
            maxValue: Number((observedCount > 0 ? maxValue : 0).toFixed(4)),
            meanValue: Number((observedCount > 0 ? sumValue / observedCount : 0).toFixed(4)),
            minValue: Number((observedCount > 0 ? minValue : 0).toFixed(4)),
            pixelFormat: "rgb",
          });
        }

        const outputs = model.runSync([input]);
        reportFrameResult(outputs[0], Date.now());
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown frame processing error";
        reportFrameProcessorError(message);
      }
    },
    [
      lastInferenceAt,
      lastInputDebugAt,
      model,
      reportFrameProcessorError,
      reportFrameResult,
      reportInputDebug,
      resize,
    ],
  );

  useEffect(() => {
    if (isFocused && !endingTrip && !session.tripStartedAt) {
      setCameraSessionMode("preferred");
      resetDrowsinessPipeline();
      startSession();
    }
  }, [endingTrip, isFocused, session.tripStartedAt]);

  useEffect(() => {
    let cancelled = false;

    const prepareCamera = async () => {
      if (model || modelLoadingRef.current) {
        return;
      }

      if (!hasPermission) {
        return;
      }

      try {
        modelLoadingRef.current = true;
        const loadedModel = await loadModel();
        if (!cancelled) {
          setModel(loadedModel);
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
  }, [hasPermission, model, requestPermission]);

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
    if (!isFocused) {
      Vibration.cancel();
    }

    return () => {
      Vibration.cancel();
      lastInferenceAt.value = 0;
      lastInputDebugAt.value = 0;
      lastCameraSessionRetryAtRef.current = 0;
      setCameraSessionMode("preferred");
      resetDrowsinessPipeline();
      setDetectionSnapshot(EMPTY_DETECTION_SNAPSHOT);
    };
  }, [isFocused, lastInferenceAt, lastInputDebugAt]);

  const handleEndTrip = async () => {
    setEndingTrip(true);
    Vibration.cancel();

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
          The camera stays smooth at 30 FPS while YOLO inference runs once per second.
        </Text>
      </View>

      {!hasPermission ? (
        <View style={styles.permissionBanner}>
          <Text style={styles.permissionBannerText}>Camera permission required</Text>
        </View>
      ) : null}

      <View style={styles.mainPanel}>
        <ScorePanel
          alertReason={session.lastAlertReason}
          alerts={session.drowsyEvents}
          cameraStatus={cameraStatus}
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
          detectionAge={detectionAge}
          detectionLabel={detectionSnapshot.topDetection?.label ?? "None"}
          detectionCount={detectionSnapshot.debug.detectionCount}
          fatigueScore={Math.round(detectionSnapshot.fatigueMetrics.fatigueScore * 100)}
          eyeStatus={eyeStatus}
          frameStatus={session.lastFrameAt ? "Receiving detections" : "Waiting for detections"}
          maxObjectness={detectionSnapshot.debug.maxObjectness}
          maxScore={detectionSnapshot.debug.maxScore}
          perclos={detectionSnapshot.fatigueMetrics.perclos}
          preNmsCount={detectionSnapshot.debug.preNmsCount}
          weightedScore={scorePercent}
          yawning={detectionSnapshot.yawning}
          yawnRate={detectionSnapshot.fatigueMetrics.yawnRate}
        />
      </View>

      <FloatingCamera
        alertActive={session.alertActive}
        cameraPreviewReady={cameraPreviewReady}
        cameraProcessingReady={cameraProcessingReady}
        cameraStatus={cameraStatus}
        detectionSnapshot={detectionSnapshot}
        device={device}
        format={selectedCameraFormat}
        frameProcessor={frameProcessor}
        onCameraError={handleCameraError}
        modelError={modelError}
        sessionMode={cameraSessionMode}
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
  onCameraError: (error: { code?: string; message?: string }) => void;
  sessionMode: "preferred" | "compatible";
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
  onCameraError,
  sessionMode,
}: FloatingCameraProps) {
  const [previewSize, setPreviewSize] = useState<PreviewSize>({ height: 0, width: 0 });

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { height, width } = event.nativeEvent.layout;
    setPreviewSize({ height, width });
  }, []);

  return (
    <View style={styles.floatingCamera} onLayout={handleLayout}>
      {device ? (
        <Camera
          audio={false}
          device={device}
          enableBufferCompression={sessionMode === "preferred" ? false : undefined}
          format={format}
          fps={sessionMode === "preferred" ? CAMERA_PREVIEW_FPS : undefined}
          frameProcessor={cameraProcessingReady ? frameProcessor : undefined}
          isActive={cameraPreviewReady}
          onError={onCameraError}
          photo={false}
          resizeMode="cover"
          style={styles.camera}
        />
      ) : null}
      {cameraPreviewReady ? (
        <>
          {cameraProcessingReady ? (
            <DetectionOverlay
              detections={detectionSnapshot.detections}
              previewSize={previewSize}
            />
          ) : null}
          <View style={styles.cameraLiveBadge}>
            <Text style={styles.cameraLiveText}>
              {cameraProcessingReady ? "1 FPS inference" : "Preparing ML"}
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
            <HudLine
              label="Obj/Score"
              value={
                cameraProcessingReady
                  ? `${detectionSnapshot.debug.maxObjectness.toFixed(2)}/${detectionSnapshot.debug.maxScore.toFixed(2)}`
                  : "--"
              }
            />
            <HudLine
              label="Boxes"
              value={
                cameraProcessingReady
                  ? `${detectionSnapshot.debug.detectionCount}/${detectionSnapshot.debug.preNmsCount}`
                  : "--"
              }
            />
            <HudLine label="Alert" value={alertActive ? "Active" : "Normal"} />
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

function DetectionOverlay({
  detections,
  previewSize,
}: {
  detections: DrowsinessDetection[];
  previewSize: PreviewSize;
}) {
  if (previewSize.width <= 0 || previewSize.height <= 0) {
    return null;
  }

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {detections.map((detection, index) => {
        const boxWidth = Math.max(18, (detection.right - detection.left) * previewSize.width);
        const boxHeight = Math.max(18, (detection.bottom - detection.top) * previewSize.height);
        const left = (1 - detection.right) * previewSize.width;
        const top = detection.top * previewSize.height;

        return (
          <View
            key={`${detection.label}-${index}-${detection.score.toFixed(3)}`}
            style={[
              styles.detectionBox,
              detection.label === "eyeclosed" ? styles.eyeClosedBox : styles.yawnBox,
              {
                height: boxHeight,
                left,
                top,
                width: boxWidth,
              },
            ]}
          >
            <Text style={styles.detectionLabel}>
              {detection.label} {Math.round(detection.score * 100)}%
            </Text>
          </View>
        );
      })}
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
  focusScore: number;
  score: number;
};

function ScorePanel({
  alertReason,
  alerts,
  cameraStatus,
  focusScore,
  score,
}: ScorePanelProps) {
  const scoreTone = score >= 50 ? styles.scoreDanger : styles.scoreSafe;

  return (
    <View style={styles.scorePanel}>
      <View>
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
  detectionAge: string;
  detectionCount: number;
  detectionLabel: string;
  eyeStatus: string;
  fatigueScore: number;
  frameStatus: string;
  maxObjectness: number;
  maxScore: number;
  perclos: number;
  preNmsCount: number;
  weightedScore: number;
  yawning: boolean;
  yawnRate: number;
};

function StatsPanel({
  detectionAge,
  detectionCount,
  detectionLabel,
  eyeStatus,
  fatigueScore,
  frameStatus,
  maxObjectness,
  maxScore,
  perclos,
  preNmsCount,
  weightedScore,
  yawning,
  yawnRate,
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
        <MetricPill label="ML score" value={`${fatigueScore}%`} />
        <MetricPill
          label="Eye status"
          value={eyeStatus}
          tone={eyeStatus === "Closed" ? "danger" : "accent"}
        />
        <MetricPill label="PERCLOS" value={`${Math.round(perclos * 100)}%`} />
        <MetricPill label="Yawn rate" value={yawnRate.toFixed(2)} />
        <MetricPill label="Yawning" value={yawning ? "Yes" : "No"} tone={yawning ? "danger" : "default"} />
        <MetricPill label="Detection" value={detectionLabel} />
        <MetricPill label="Detections" value={detectionCount.toString()} />
        <MetricPill label="Top-K" value={preNmsCount.toString()} />
        <MetricPill label="Max obj" value={maxObjectness.toFixed(2)} />
        <MetricPill label="Max score" value={maxScore.toFixed(2)} />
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
  permissionBanner: {
    borderWidth: 1,
    borderColor: "rgba(251, 113, 133, 0.35)",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
    backgroundColor: "rgba(127, 29, 29, 0.35)",
  },
  permissionBannerText: {
    color: "#fecdd3",
    fontSize: 13,
    fontWeight: "800",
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
  detectionBox: {
    position: "absolute",
    borderWidth: 2,
    borderRadius: 8,
    overflow: "hidden",
  },
  eyeClosedBox: {
    borderColor: "#fb7185",
    backgroundColor: "rgba(251, 113, 133, 0.12)",
  },
  yawnBox: {
    borderColor: "#f59e0b",
    backgroundColor: "rgba(245, 158, 11, 0.12)",
  },
  detectionLabel: {
    alignSelf: "flex-start",
    paddingHorizontal: 6,
    paddingVertical: 3,
    color: "#f8fafc",
    fontSize: 10,
    fontWeight: "900",
    backgroundColor: "rgba(15, 23, 42, 0.9)",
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
