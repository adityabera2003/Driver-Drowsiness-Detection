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
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { Href, useRouter } from "expo-router";
import {
  Camera,
  runAtTargetFps,
  useCameraDevice,
  useCameraPermission,
  useFrameProcessor,
} from "react-native-vision-camera";
import { Worklets } from "react-native-worklets-core";
import { useResizePlugin } from "vision-camera-resize-plugin";
import { useIsFocused } from "@react-navigation/native";

import { loadModel } from "../ai/loadModel";
import { useBLE } from "../hooks/useBLE";
import { AppScreen } from "../components/AppScreen";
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

const FRAME_PROCESSING_FPS = 5;
const MODEL_INPUT_WIDTH = 640;
const MODEL_INPUT_HEIGHT = 640;
const MODEL_DETECTION_COUNT = 8400;
const MODEL_OUTPUT_ATTRIBUTES = 7;
const OBJECTNESS_OFFSET = 4 * MODEL_DETECTION_COUNT;
const EYE_CLOSED_OFFSET = 5 * MODEL_DETECTION_COUNT;
const YAWN_OFFSET = 6 * MODEL_DETECTION_COUNT;
const YOLO_SCORE_THRESHOLD = 0.3;
const homeRoute = "/home" as Href;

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

  if (!modelReady) {
    return "Loading ML";
  }

  return "Live";
}

export function MonitoringScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("front");
  const { resize } = useResizePlugin();
  const modelLoadingRef = useRef(false);
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [modelError, setModelError] = useState<string | null>(null);
  const [endingTrip, setEndingTrip] = useState(false);

  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const { connect, connectionStatus, data, disconnect, error, isConnected, stateTone } =
    useBLE();

  const modelReady = Boolean(model);
  const cameraReady =
    isFocused && session.cameraEnabled && hasPermission && Boolean(device) && modelReady;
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
    modelReady,
    session.cameraEnabled,
  );

  const handleFrameResult = useCallback((hasEyeClosed: boolean, hasYawn: boolean) => {
    onFrame({
      hasEyeClosed,
      hasYawn,
    });
  }, []);

  const reportFrameResult = useMemo(
    () => Worklets.createRunOnJS(handleFrameResult),
    [handleFrameResult],
  );

  const frameProcessor = useFrameProcessor(
    (frame) => {
      "worklet";

      if (!model) {
        return;
      }

      runAtTargetFps(FRAME_PROCESSING_FPS, () => {
        "worklet";

        const input = resize(frame, {
          scale: {
            width: MODEL_INPUT_WIDTH,
            height: MODEL_INPUT_HEIGHT,
          },
          pixelFormat: "rgb",
          dataType: "float32",
        });
        const outputs = model.runSync([input]);
        const rawOutput = outputs[0];
        let hasEyeClosed = false;
        let hasYawn = false;
        const expectedLength = MODEL_OUTPUT_ATTRIBUTES * MODEL_DETECTION_COUNT;

        if (rawOutput && rawOutput.length >= expectedLength) {
          for (let index = 0; index < MODEL_DETECTION_COUNT; index += 1) {
            const confidence = Number(rawOutput[index + OBJECTNESS_OFFSET] ?? 0);
            const eyeClosedProbability = Number(
              rawOutput[index + EYE_CLOSED_OFFSET] ?? 0,
            );
            const yawnProbability = Number(rawOutput[index + YAWN_OFFSET] ?? 0);
            const score =
              confidence * Math.max(eyeClosedProbability, yawnProbability);

            if (score <= YOLO_SCORE_THRESHOLD) {
              continue;
            }

            if (eyeClosedProbability >= yawnProbability) {
              hasEyeClosed = true;
            } else {
              hasYawn = true;
            }

            if (hasEyeClosed && hasYawn) {
              break;
            }
          }
        }

        reportFrameResult(hasEyeClosed, hasYawn);
      });
    },
    [model, reportFrameResult, resize],
  );

  useEffect(() => {
    if (isFocused && !endingTrip && !session.tripStartedAt) {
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
        const granted = await requestPermission();
        if (!granted) {
          return;
        }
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
    };
  }, [isFocused]);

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
          Eyes, yawns, and steering grip are fused into one trip score.
        </Text>
      </View>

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
          eyeScore={eyeScorePercent}
          frameStatus={session.lastFrameAt ? "Receiving frames" : "Waiting for frames"}
          perclos={session.perclos}
          weightedScore={scorePercent}
          yawning={session.yawning}
          yawnRate={session.yawnRate}
        />
      </View>

      <FloatingCamera
        cameraReady={cameraReady}
        cameraStatus={cameraStatus}
        device={device}
        frameProcessor={frameProcessor}
        modelError={modelError}
      />

      <View style={styles.endTripBar}>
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
  cameraReady: boolean;
  cameraStatus: string;
  device: ReturnType<typeof useCameraDevice>;
  frameProcessor: ReturnType<typeof useFrameProcessor>;
  modelError: string | null;
};

function FloatingCamera({
  cameraReady,
  cameraStatus,
  device,
  frameProcessor,
  modelError,
}: FloatingCameraProps) {
  return (
    <View style={styles.floatingCamera}>
      {device ? (
        <Camera
          audio={false}
          device={device}
          enableBufferCompression={false}
          fps={FRAME_PROCESSING_FPS}
          frameProcessor={frameProcessor}
          isActive={cameraReady}
          photo={false}
          resizeMode="cover"
          style={styles.camera}
        />
      ) : null}
      {!cameraReady ? (
        <View style={styles.cameraOverlay}>
          <Text style={styles.cameraStatusText}>{modelError ?? cameraStatus}</Text>
        </View>
      ) : (
        <View style={styles.cameraLiveBadge}>
          <Text style={styles.cameraLiveText}>Live</Text>
        </View>
      )}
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
  eyeScore: number;
  frameStatus: string;
  perclos: number;
  weightedScore: number;
  yawning: boolean;
  yawnRate: number;
};

function StatsPanel({
  eyeScore,
  frameStatus,
  perclos,
  weightedScore,
  yawning,
  yawnRate,
}: StatsPanelProps) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelLabel}>ML pipeline</Text>
      <View style={styles.metricGrid}>
        <MetricPill label="Frames" value={frameStatus} tone="accent" />
        <MetricPill label="Eye score" value={`${eyeScore}%`} />
        <MetricPill label="PERCLOS" value={`${Math.round(perclos * 100)}%`} />
        <MetricPill label="Yawn rate" value={yawnRate.toFixed(2)} />
        <MetricPill label="Yawning" value={yawning ? "Yes" : "No"} tone={yawning ? "danger" : "default"} />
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
  endTripBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 18,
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
