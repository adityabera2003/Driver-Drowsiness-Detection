import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";
import { Href, useRouter } from "expo-router";
import { setAudioModeAsync, useAudioPlayer } from "expo-audio";
import {
  useCameraDevice,
  useCameraPermission,
} from "react-native-vision-camera";
import { useIsFocused } from "@react-navigation/native";
import {
  Delegate,
  MediapipeCamera,
  RunningMode,
  useFaceLandmarkDetection,
  type FaceLandmarkDetectionResultBundle,
} from "react-native-mediapipe";

import { AppScreen } from "../components/AppScreen";
import { useDriverProfile } from "../hooks/use-driver-profile";
import { MAX_RECONNECT_ATTEMPTS, useBLE } from "../hooks/useBLE";
import {
  getFocusScore,
  getMonitoringSessionState,
  onFrame,
  onGripData,
  setCameraEnabled,
  setSteeringConnected,
  startSession,
  stopSession,
  subscribeToMonitoringSession,
} from "../services/monitoringSession";

type FaceLandmark = {
  x: number;
  y: number;
  z?: number;
};

type DetectionSnapshot = {
  ear: number;
  eyeClosed: boolean;
  eyeFrames: number;
  faceDetected: boolean;
  inferenceAt: number;
  mar: number;
  yawning: boolean;
  yawnFrames: number;
};

type EmergencyPhase = "watching" | "alarming" | "calling";

const EAR_THRESH = 0.20;
const MAR_THRESH = 0.5;
const EYE_FRAME_LIMIT = 20;
const YAWN_FRAME_LIMIT = 8;
const LEFT_EYE = [33, 160, 158, 133, 153, 144] as const;
const RIGHT_EYE = [362, 385, 387, 263, 373, 380] as const;
const FALLBACK_EMERGENCY_NUMBER = "112";
const DROWSY_ALARM_DELAY_MS = 10000;
const ALARM_TO_CALL_DELAY_MS = 15000;
const ALARM_VIBRATION_PATTERN = [0, 700, 250, 700, 250, 1200] as const;
const EMPTY_DETECTION_SNAPSHOT: DetectionSnapshot = {
  ear: 0,
  eyeClosed: false,
  eyeFrames: 0,
  faceDetected: false,
  inferenceAt: 0,
  mar: 0,
  yawning: false,
  yawnFrames: 0,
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

function getConnectionLabel(
  connectionStatus: ReturnType<typeof useBLE>["connectionStatus"],
  reconnectAttempt: number,
) {
  switch (connectionStatus) {
    case "connected":
      return "Connected";
    case "scanning":
      return "Scanning…";
    case "connecting":
      return "Subscribing…";
    case "requesting-permissions":
      return "Checking permissions";
    case "reconnecting":
      return `Reconnecting ${reconnectAttempt}/${MAX_RECONNECT_ATTEMPTS}`;
    case "permission-denied":
      return "Permission denied";
    case "bluetooth-off":
      return "Bluetooth off";
    case "enabling-bluetooth":
      return "Turning Bluetooth on";
    case "error":
      return "Connection error";
    default:
      return "Disconnected";
  }
}

function isBleBusy(connectionStatus: ReturnType<typeof useBLE>["connectionStatus"]) {
  return (
    connectionStatus === "requesting-permissions" ||
    connectionStatus === "enabling-bluetooth" ||
    connectionStatus === "scanning" ||
    connectionStatus === "connecting" ||
    connectionStatus === "reconnecting"
  );
}

function showSettingsButton(connectionStatus: ReturnType<typeof useBLE>["connectionStatus"]) {
  return connectionStatus === "permission-denied";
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
  if (!snapshot.faceDetected) {
    return "No face";
  }

  if (snapshot.eyeClosed) {
    return "Closed";
  }

  return "Open";
}

function distance(pointA: FaceLandmark, pointB: FaceLandmark) {
  const dx = pointA.x - pointB.x;
  const dy = pointA.y - pointB.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function calculateEar(eye: readonly number[], landmarks: FaceLandmark[]) {
  const a = distance(landmarks[eye[1]], landmarks[eye[5]]);
  const b = distance(landmarks[eye[2]], landmarks[eye[4]]);
  const c = distance(landmarks[eye[0]], landmarks[eye[3]]);

  return c > 0 ? (a + b) / (2 * c) : 0;
}

function calculateMar(landmarks: FaceLandmark[]) {
  const vertical = distance(landmarks[13], landmarks[14]);
  const horizontal = distance(landmarks[78], landmarks[308]);

  return horizontal > 0 ? vertical / horizontal : 0;
}

function normalizePhoneNumber(value: string | null | undefined) {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 3 ? digits : FALLBACK_EMERGENCY_NUMBER;
}


export function MonitoringScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { profile } = useDriverProfile();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("front");
  const alarmPlayer = useAudioPlayer(require("../assets/sounds/alarm.wav"));
  const [modelError, setModelError] = useState<string | null>(null);
  const [endingTrip, setEndingTrip] = useState(false);
  const [emergencyPhase, setEmergencyPhase] = useState<EmergencyPhase | null>(null);
  const [emergencyCountdown, setEmergencyCountdown] = useState<number | null>(null);
  const [emergencyCalling, setEmergencyCalling] = useState(false);
  const eyeFramesRef = useRef(0);
  const yawnFramesRef = useRef(0);
  const emergencyTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const emergencyStartedAtRef = useRef<number | null>(null);
  const emergencyPhaseRef = useRef<EmergencyPhase | null>(null);
  const emergencyCancelledRef = useRef(false);
  const emergencyTriggeredRef = useRef(false);
  const [detectionSnapshot, setDetectionSnapshot] =
    useState<DetectionSnapshot>(EMPTY_DETECTION_SNAPSHOT);

  const session = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const { connect, connectionStatus, data, disconnect, error, isConnected, openSettings, reconnectAttempt, stateTone } =
    useBLE();

  const handleFaceLandmarks = useCallback((bundle: FaceLandmarkDetectionResultBundle) => {
    setModelError(null);

    const landmarks = bundle.results[0]?.faceLandmarks[0];
    if (!landmarks || landmarks.length <= 308) {
      setDetectionSnapshot({
        ...EMPTY_DETECTION_SNAPSHOT,
        inferenceAt: Date.now(),
      });
      return;
    }

    const ear =
      (calculateEar(LEFT_EYE, landmarks) + calculateEar(RIGHT_EYE, landmarks)) / 2;
    const mar = calculateMar(landmarks);

    eyeFramesRef.current = ear < EAR_THRESH ? eyeFramesRef.current + 1 : 0;
    yawnFramesRef.current =
      mar > MAR_THRESH ? yawnFramesRef.current + 1 : Math.max(0, yawnFramesRef.current - 1);

    const eyeClosed = eyeFramesRef.current > EYE_FRAME_LIMIT;
    const yawning = yawnFramesRef.current > YAWN_FRAME_LIMIT;
    const snapshot: DetectionSnapshot = {
      ear,
      eyeClosed,
      eyeFrames: eyeFramesRef.current,
      faceDetected: true,
      inferenceAt: Date.now(),
      mar,
      yawning,
      yawnFrames: yawnFramesRef.current,
    };

    setDetectionSnapshot(snapshot);
    onFrame({
      eyeClosed,
      yawning,
    });
  }, []);

  const handleFaceLandmarkError = useCallback((error: { message?: string }) => {
    console.warn("MediaPipe face landmark warning:", error.message ?? error);
    setModelError("Face landmark detection unavailable.");
  }, []);

  const faceLandmarkDetection = useFaceLandmarkDetection(
    handleFaceLandmarks,
    handleFaceLandmarkError,
    RunningMode.LIVE_STREAM,
    "face_landmarker.task",
    {
      delegate: Delegate.CPU,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      mirrorMode: "mirror-front-only",
      numFaces: 1,
    },
  );

  const cameraPreviewReady =
    isFocused &&
    session.cameraEnabled &&
    hasPermission &&
    Boolean(device);
  const cameraProcessingReady = cameraPreviewReady && !modelError;
  const noFaceDetected = cameraProcessingReady && !detectionSnapshot.faceDetected;
  const bleState = data?.state ?? "UNKNOWN";
  const bleStateColor = getBleStateColor(bleState);
  const connectionLabel = getConnectionLabel(connectionStatus, reconnectAttempt);
  const isBusy = isBleBusy(connectionStatus);
  const focusScore = getFocusScore(session);
  const scorePercent = Math.round(session.weightedScore * 100);
  const gripScorePercent = Math.round(session.gripScore * 100);
  const cameraStatus = getCameraStatus(
    hasPermission,
    Boolean(device),
    true,
    !modelError,
    session.cameraEnabled,
  );
  const eyeStatus = getEyeStatus(detectionSnapshot);
  const emergencyNumber = normalizePhoneNumber(profile?.emergencyContact);

  useEffect(() => {
    if (isFocused && !endingTrip && !session.tripStartedAt) {
      startSession();
    }
  }, [endingTrip, isFocused, session.tripStartedAt]);

  useEffect(() => {
    const prepareCamera = async () => {
      if (!hasPermission) {
        await requestPermission();
      }
    };

    void prepareCamera();
  }, [hasPermission, requestPermission]);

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
    void setAudioModeAsync({
      allowsRecording: false,
      interruptionMode: "doNotMix",
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      shouldRouteThroughEarpiece: false,
    });
  }, []);

  const setEmergencyStage = useCallback((phase: EmergencyPhase | null) => {
    emergencyPhaseRef.current = phase;
    setEmergencyPhase(phase);
  }, []);

  const clearEmergencyTimer = useCallback(() => {
    if (emergencyTimerRef.current) {
      clearInterval(emergencyTimerRef.current);
      emergencyTimerRef.current = null;
    }

    emergencyStartedAtRef.current = null;
    setEmergencyCountdown(null);
  }, []);

  const stopAlarm = useCallback(() => {
    try {
      alarmPlayer.pause();
      void alarmPlayer.seekTo(0);
    } catch {
      // Alarm may not be loaded yet.
    }

    Vibration.cancel();
  }, [alarmPlayer]);

  const startAlarm = useCallback(async () => {
    try {
      alarmPlayer.loop = true;
      alarmPlayer.volume = 1;
      await alarmPlayer.seekTo(0);
      alarmPlayer.play();
    } catch {
      // Vibration still runs if audio playback is unavailable.
    }

    Vibration.vibrate([...ALARM_VIBRATION_PATTERN], true);
  }, [alarmPlayer]);

  const triggerEmergencyCall = useCallback(async () => {
    if (emergencyTriggeredRef.current) {
      return;
    }

    emergencyTriggeredRef.current = true;
    setEmergencyStage("calling");
    setEmergencyCalling(true);
    clearEmergencyTimer();
    stopAlarm();
    Vibration.vibrate([0, 500, 200, 500]);

    try {
      await Linking.openURL(`tel:${emergencyNumber}`);
    } catch {
      setEmergencyCalling(false);
    }
  }, [clearEmergencyTimer, emergencyNumber, setEmergencyStage, stopAlarm]);

  useEffect(() => {
    const shouldEscalate =
      Boolean(session.tripStartedAt) &&
      session.alertActive &&
      !emergencyCancelledRef.current &&
      !emergencyTriggeredRef.current;

    if (!shouldEscalate) {
      if (!session.alertActive) {
        emergencyCancelledRef.current = false;
        emergencyTriggeredRef.current = false;
        setEmergencyCalling(false);
      }

      clearEmergencyTimer();
      setEmergencyStage(null);
      stopAlarm();
      return;
    }

    if (emergencyTimerRef.current) {
      return;
    }

    emergencyStartedAtRef.current = Date.now();
    setEmergencyStage("watching");
    setEmergencyCountdown(Math.ceil(DROWSY_ALARM_DELAY_MS / 1000));

    emergencyTimerRef.current = setInterval(() => {
      const startedAt = emergencyStartedAtRef.current;
      const phase = emergencyPhaseRef.current;
      if (!startedAt) {
        return;
      }

      const duration =
        phase === "alarming" ? ALARM_TO_CALL_DELAY_MS : DROWSY_ALARM_DELAY_MS;
      const remainingMs = duration - (Date.now() - startedAt);
      const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
      setEmergencyCountdown(remainingSeconds);

      if (remainingMs > 0) {
        return;
      }

      if (phase === "watching") {
        emergencyStartedAtRef.current = Date.now();
        setEmergencyStage("alarming");
        setEmergencyCountdown(Math.ceil(ALARM_TO_CALL_DELAY_MS / 1000));
        void startAlarm();
        return;
      }

      if (phase === "alarming") {
        void triggerEmergencyCall();
      }
    }, 500);

    return () => {
      clearEmergencyTimer();
    };
  }, [
    clearEmergencyTimer,
    session.alertActive,
    session.tripStartedAt,
    setEmergencyStage,
    startAlarm,
    stopAlarm,
    triggerEmergencyCall,
  ]);

  useEffect(() => {
    if (!isFocused) {
      Vibration.cancel();
      stopAlarm();
    }

    return () => {
      Vibration.cancel();
      stopAlarm();
      eyeFramesRef.current = 0;
      yawnFramesRef.current = 0;
      setDetectionSnapshot(EMPTY_DETECTION_SNAPSHOT);
    };
  }, [isFocused, stopAlarm]);

  const handleToggleCamera = useCallback(() => {
    setCameraEnabled(!session.cameraEnabled);
  }, [session.cameraEnabled]);

  const handleCancelEmergencyCall = useCallback(() => {
    emergencyCancelledRef.current = true;
    emergencyTriggeredRef.current = false;
    setEmergencyStage(null);
    setEmergencyCalling(false);
    clearEmergencyTimer();
    stopAlarm();
  }, [clearEmergencyTimer, setEmergencyStage, stopAlarm]);

  const handleEndTrip = async () => {
    setEndingTrip(true);
    Vibration.cancel();
    emergencyCancelledRef.current = true;
    clearEmergencyTimer();
    setEmergencyStage(null);
    stopAlarm();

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
          Watching your eyes and steering in real time. Stay alert and drive safe.
        </Text>
      </View>

      <ScrollView
        style={styles.mainPanel}
        contentContainerStyle={styles.mainPanelContent}
        showsVerticalScrollIndicator={false}
      >
        <ScorePanel
          alertReason={session.lastAlertReason}
          alerts={session.drowsyEvents}
          cameraEnabled={session.cameraEnabled}
          cameraStatus={cameraStatus}
          driverStatus={session.driverStatus}
          emergencyCalling={emergencyCalling}
          emergencyCountdown={emergencyCountdown}
          emergencyNumber={emergencyNumber}
          emergencyPhase={emergencyPhase}
          focusScore={focusScore}
          onCancelEmergencyCall={handleCancelEmergencyCall}
          onToggleCamera={handleToggleCamera}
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
          openSettings={openSettings}
          showSettings={showSettingsButton(connectionStatus)}
          stateTone={stateTone}
        />

        <StatsPanel
          cameraScore={Math.round(session.cameraScore * 100)}
          detectionSnapshot={detectionSnapshot}
          eyeStatus={eyeStatus}
          perclos={session.perclos}
          yawning={session.yawning}
          yawnScore={Math.round(session.yawnScore * 100)}
        />
      </ScrollView>

      <FloatingCamera
        alertActive={session.alertActive}
        cameraEnabled={session.cameraEnabled}
        cameraPreviewReady={cameraPreviewReady}
        cameraProcessingReady={cameraProcessingReady}
        cameraStatus={cameraStatus}
        detectionSnapshot={detectionSnapshot}
        faceLandmarkDetection={faceLandmarkDetection}
        modelError={modelError}
        noFaceDetected={noFaceDetected}
        onToggleCamera={handleToggleCamera}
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
  cameraEnabled: boolean;
  cameraPreviewReady: boolean;
  cameraProcessingReady: boolean;
  cameraStatus: string;
  detectionSnapshot: DetectionSnapshot;
  faceLandmarkDetection: ReturnType<typeof useFaceLandmarkDetection>;
  modelError: string | null;
  noFaceDetected: boolean;
  onToggleCamera: () => void;
};

function FloatingCamera({
  alertActive,
  cameraEnabled,
  cameraPreviewReady,
  cameraProcessingReady,
  cameraStatus,
  detectionSnapshot,
  faceLandmarkDetection,
  modelError,
  noFaceDetected,
  onToggleCamera,
}: FloatingCameraProps) {
  return (
    <View style={styles.floatingCamera}>
      {cameraEnabled && cameraPreviewReady ? (
        <MediapipeCamera
          activeCamera="front"
          resizeMode="cover"
          solution={faceLandmarkDetection}
          style={styles.camera}
        />
      ) : null}

      {!cameraEnabled ? (
        <View style={styles.cameraOverlay}>
          <Text style={styles.cameraStatusText}>Camera off</Text>
          <Pressable
            accessibilityRole="button"
            onPress={onToggleCamera}
            style={styles.cameraToggleButton}
          >
            <Text style={styles.cameraToggleButtonText}>Turn on</Text>
          </Pressable>
        </View>
      ) : cameraPreviewReady ? (
        <>
          <View style={[styles.cameraLiveBadge, noFaceDetected && styles.cameraLiveBadgeWarn]}>
            <Text style={[styles.cameraLiveText, noFaceDetected && styles.cameraLiveTextWarn]}>
              {cameraProcessingReady ? (noFaceDetected ? "No face" : "Scanning") : "Starting up"}
            </Text>
          </View>
          <View style={styles.cameraHud}>
            <HudLine
              label="Eye"
              value={cameraProcessingReady ? getEyeStatus(detectionSnapshot) : "--"}
            />
            <HudLine
              label="Yawn"
              value={cameraProcessingReady ? (detectionSnapshot.faceDetected ? (detectionSnapshot.yawning ? "Yes" : "No") : "--") : "--"}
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

      {cameraEnabled ? (
        <Pressable
          accessibilityLabel="Turn camera off"
          accessibilityRole="button"
          onPress={onToggleCamera}
          style={styles.cameraFloatingToggleButton}
        >
          <Text style={styles.cameraFloatingToggleText}>Off</Text>
        </Pressable>
      ) : null}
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
  cameraEnabled: boolean;
  cameraStatus: string;
  driverStatus: string;
  emergencyCalling: boolean;
  emergencyCountdown: number | null;
  emergencyNumber: string;
  emergencyPhase: EmergencyPhase | null;
  focusScore: number;
  onCancelEmergencyCall: () => void;
  onToggleCamera: () => void;
  score: number;
};

function ScorePanel({
  alertReason,
  alerts,
  cameraEnabled,
  cameraStatus,
  driverStatus,
  emergencyCalling,
  emergencyCountdown,
  emergencyNumber,
  emergencyPhase,
  focusScore,
  onCancelEmergencyCall,
  onToggleCamera,
  score,
}: ScorePanelProps) {
  const scoreTone = score >= 50 ? styles.scoreDanger : styles.scoreSafe;
  const showEmergencyWarning = emergencyPhase !== null || emergencyCalling;
  const emergencyTitle =
    emergencyPhase === "watching"
      ? `Alarm in ${emergencyCountdown}s`
      : emergencyCalling || emergencyPhase === "calling"
        ? `Calling ${emergencyNumber}`
        : `Emergency call in ${emergencyCountdown}s`;
  const emergencyText =
    emergencyPhase === "watching"
      ? "Stay alert. A loud alarm will start if drowsiness continues."
      : "Loud alarm active. The phone call screen will open if there is no response.";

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
        <Pressable
          accessibilityLabel={cameraEnabled ? "Turn camera off" : "Turn camera on"}
          accessibilityRole="button"
          onPress={onToggleCamera}
          style={[styles.metricPill, styles.cameraPill]}
        >
          <Text style={styles.metricLabel}>Camera</Text>
          <Text style={[styles.metricValue, cameraEnabled ? styles.metricAccent : styles.metricMuted]}>
            {cameraEnabled ? cameraStatus : "Off"}
          </Text>
          <Text style={styles.cameraButtonAction}>
            {cameraEnabled ? "Tap to turn off" : "Tap to turn on"}
          </Text>
        </Pressable>
      </View>
      <Text style={styles.alertLine}>
        {alertReason ? alertReason : "No active alerts"}
      </Text>
      {showEmergencyWarning ? (
        <View style={styles.emergencyBox}>
          <Text style={styles.emergencyTitle}>{emergencyTitle}</Text>
          <Text style={styles.emergencyText}>{emergencyText}</Text>
          {!emergencyCalling ? (
            <Pressable
              accessibilityRole="button"
              onPress={onCancelEmergencyCall}
              style={styles.emergencyCancelButton}
            >
              <Text style={styles.emergencyCancelText}>
                {emergencyPhase === "watching" ? "I'm awake" : "Stop alarm"}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
  openSettings: () => void;
  showSettings: boolean;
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
  openSettings,
  showSettings,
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
        <MetricPill label="Sensor" value={connectionLabel} tone={isConnected ? "accent" : "default"} />
        <MetricPill label="Grip score" value={`${gripScore}%`} tone={stateTone} />
        <MetricPill label="Grip drop" value={data ? `${data.dropPercent.toFixed(1)}%` : "--"} />
        <MetricPill label="Grip fatigue" value={data ? `${Math.round(data.fatigueScore)}/100` : "--"} tone={stateTone} />
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {showSettings ? (
        <Pressable
          accessibilityRole="button"
          onPress={openSettings}
          style={styles.openSettingsButton}
        >
          <Text style={styles.openSettingsText}>Open Settings</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type StatsPanelProps = {
  cameraScore: number;
  detectionSnapshot: DetectionSnapshot;
  eyeStatus: string;
  perclos: number;
  yawning: boolean;
  yawnScore: number;
};

function StatsPanel({
  cameraScore,
  detectionSnapshot,
  eyeStatus,
  perclos,
  yawning,
  yawnScore,
}: StatsPanelProps) {
  return (
    <View style={styles.panel}>
      <Text style={styles.panelLabel}>Detection details</Text>
      <View style={styles.metricGrid}>
        <MetricPill
          label="Eyes"
          value={eyeStatus}
          tone={eyeStatus === "Closed" ? "danger" : eyeStatus === "Open" ? "accent" : "default"}
        />
        <MetricPill
          label="Yawning"
          value={yawning ? "Yes" : "No"}
          tone={yawning ? "danger" : "default"}
        />
        <MetricPill
          label="Eyes closed"
          value={`${Math.round(perclos * 100)}%`}
          tone={perclos > 0.5 ? "danger" : "default"}
        />
        <MetricPill
          label="EAR"
          value={detectionSnapshot.faceDetected ? detectionSnapshot.ear.toFixed(2) : "--"}
          tone={detectionSnapshot.eyeFrames > EYE_FRAME_LIMIT ? "danger" : "default"}
        />
        <MetricPill
          label="MAR"
          value={detectionSnapshot.faceDetected ? detectionSnapshot.mar.toFixed(2) : "--"}
          tone={detectionSnapshot.yawnFrames > YAWN_FRAME_LIMIT ? "danger" : "default"}
        />
        <MetricPill label="Eye frames" value={detectionSnapshot.eyeFrames.toString()} />
        <MetricPill label="Yawn frames" value={detectionSnapshot.yawnFrames.toString()} />
        <MetricPill
          label="Yawn level"
          value={`${yawnScore}%`}
          tone={yawnScore >= 50 ? "danger" : "default"}
        />
        <MetricPill label="Camera reading" value={`${cameraScore}%`} />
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
  },
  mainPanelContent: {
    gap: 12,
    paddingBottom: 16,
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
  emergencyBox: {
    borderColor: "rgba(248, 113, 113, 0.55)",
    borderRadius: 8,
    borderWidth: 1,
    gap: 6,
    marginTop: 4,
    padding: 10,
    backgroundColor: "rgba(127, 29, 29, 0.35)",
  },
  emergencyTitle: {
    color: "#fecaca",
    fontSize: 14,
    fontWeight: "900",
  },
  emergencyText: {
    color: "#fca5a5",
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 17,
  },
  emergencyCancelButton: {
    alignSelf: "flex-start",
    borderRadius: 6,
    marginTop: 2,
    paddingHorizontal: 12,
    paddingVertical: 7,
    backgroundColor: "rgba(248, 113, 113, 0.22)",
  },
  emergencyCancelText: {
    color: "#fee2e2",
    fontSize: 12,
    fontWeight: "900",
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
  cameraLiveBadgeWarn: {
    backgroundColor: "rgba(120, 53, 15, 0.82)",
  },
  cameraLiveTextWarn: {
    color: "#fbbf24",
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
  cameraPill: {
    borderColor: "rgba(103, 232, 249, 0.25)",
  },
  cameraButtonAction: {
    color: "#94a3b8",
    fontSize: 10,
    fontWeight: "800",
    marginTop: 4,
  },
  metricMuted: {
    color: "#64748b",
  },
  openSettingsButton: {
    alignSelf: "flex-start",
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: "rgba(8, 145, 178, 0.22)",
  },
  openSettingsText: {
    color: "#67e8f9",
    fontSize: 13,
    fontWeight: "800",
  },
  cameraToggleButton: {
    marginTop: 8,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: "rgba(8, 145, 178, 0.3)",
    alignItems: "center",
  },
  cameraToggleButtonText: {
    color: "#67e8f9",
    fontSize: 12,
    fontWeight: "800",
  },
  cameraFloatingToggleButton: {
    position: "absolute",
    right: 8,
    top: 8,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: "rgba(15, 23, 42, 0.76)",
  },
  cameraFloatingToggleText: {
    color: "#e2e8f0",
    fontSize: 11,
    fontWeight: "900",
  },
});
