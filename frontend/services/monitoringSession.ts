import AsyncStorage from "@react-native-async-storage/async-storage";

import {
  clamp01,
  computeFusionScore,
  DriverStatus,
  smoothScore,
} from "../lib/drowsiness-scoring";
import { BleTelemetry } from "./bleService";

export type TripSummary = {
  date: string;
  avgScore: number;
  alerts: number;
  duration: number;
  focusScore: number;
  riskLevel: "Low" | "Medium" | "High";
};

export type MonitoringFrameResult = {
  eyeClosed: boolean;
  yawning: boolean;
};

type MonitoringSessionState = {
  alertActive: boolean;
  alertToken: number;
  cameraScore: number;
  cameraEnabled: boolean;
  driverStatus: DriverStatus;
  drowsyEvents: number;
  eyeScore: number;
  gripScore: number;
  gripTelemetry: BleTelemetry | null;
  hydrated: boolean;
  lastAlertReason: string | null;
  lastFrameAt: string | null;
  lastTripSummary: TripSummary | null;
  perclos: number;
  steeringConnected: boolean;
  tripHistory: TripSummary[];
  tripScoreSamples: number;
  tripScoreTotal: number;
  tripStartedAt: string | null;
  weightedScore: number;
  yawning: boolean;
  yawnScore: number;
};

type PersistedMonitoringSession = Pick<
  MonitoringSessionState,
  | "cameraEnabled"
  | "tripStartedAt"
  | "weightedScore"
  | "drowsyEvents"
  | "tripScoreTotal"
  | "tripScoreSamples"
  | "lastTripSummary"
  | "tripHistory"
>;

type MonitoringSessionListener = () => void;

type StoredTripSummary = Partial<TripSummary> & {
  recordedAt?: string;
  weightedScore?: number;
  drowsyEvents?: number;
};

const STORAGE_KEY = "monitoring-session-v1";
const MAX_HISTORY_ITEMS = 10;
const ALERT_COOLDOWN_MS = 4000;

const listeners = new Set<MonitoringSessionListener>();

let lastAlertAt = 0;

let monitoringSessionState: MonitoringSessionState = {
  alertActive: false,
  alertToken: 0,
  cameraScore: 0,
  cameraEnabled: false,
  driverStatus: "ACTIVE",
  drowsyEvents: 0,
  eyeScore: 0,
  gripScore: 0,
  gripTelemetry: null,
  hydrated: false,
  lastAlertReason: null,
  lastFrameAt: null,
  lastTripSummary: null,
  perclos: 0,
  steeringConnected: false,
  tripHistory: [],
  tripScoreSamples: 0,
  tripScoreTotal: 0,
  tripStartedAt: null,
  weightedScore: 0,
  yawning: false,
  yawnScore: 0,
};

export const computeScore = computeFusionScore;

const emitChange = () => {
  listeners.forEach((listener) => listener());
};

const calculateFocusScore = (weightedScore: number) =>
  Math.max(0, Math.round((1 - weightedScore) * 100));

const calculateRiskLevel = (weightedScore: number): TripSummary["riskLevel"] => {
  if (weightedScore >= 0.6) {
    return "High";
  }

  if (weightedScore >= 0.3) {
    return "Medium";
  }

  return "Low";
};

const normalizeTripSummary = (
  summary: StoredTripSummary | null | undefined,
): TripSummary | null => {
  if (!summary) {
    return null;
  }

  const weightedScore =
    typeof summary.avgScore === "number"
      ? summary.avgScore / 100
      : summary.weightedScore ?? 0;

  return {
    date: summary.date ?? summary.recordedAt ?? new Date().toISOString(),
    avgScore:
      typeof summary.avgScore === "number"
        ? summary.avgScore
        : Math.round(weightedScore * 100),
    alerts: summary.alerts ?? summary.drowsyEvents ?? 0,
    duration: summary.duration ?? 0,
    focusScore: summary.focusScore ?? calculateFocusScore(weightedScore),
    riskLevel: summary.riskLevel ?? calculateRiskLevel(weightedScore),
  };
};

const createTripSummary = (): TripSummary => {
  const now = Date.now();
  const startedAt = monitoringSessionState.tripStartedAt
    ? new Date(monitoringSessionState.tripStartedAt).getTime()
    : now;
  const averageWeightedScore =
    monitoringSessionState.tripScoreSamples > 0
      ? monitoringSessionState.tripScoreTotal / monitoringSessionState.tripScoreSamples
      : monitoringSessionState.weightedScore;

  return {
    date: new Date(now).toISOString(),
    avgScore: Math.round(averageWeightedScore * 100),
    alerts: monitoringSessionState.drowsyEvents,
    duration: Math.max(0, Math.round((now - startedAt) / 1000)),
    focusScore: calculateFocusScore(averageWeightedScore),
    riskLevel: calculateRiskLevel(averageWeightedScore),
  };
};

const persistMonitoringSession = async () => {
  const payload: PersistedMonitoringSession = {
    cameraEnabled: monitoringSessionState.cameraEnabled,
    tripStartedAt: monitoringSessionState.tripStartedAt,
    weightedScore: monitoringSessionState.weightedScore,
    drowsyEvents: monitoringSessionState.drowsyEvents,
    tripScoreTotal: monitoringSessionState.tripScoreTotal,
    tripScoreSamples: monitoringSessionState.tripScoreSamples,
    lastTripSummary: monitoringSessionState.lastTripSummary,
    tripHistory: monitoringSessionState.tripHistory,
  };

  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.log("Failed to persist monitoring session", error);
  }
};

const updateScore = (reasonHint?: string, recordSample = false) => {
  const previousStatus = monitoringSessionState.driverStatus;
  const cameraAvailable =
    monitoringSessionState.cameraEnabled &&
    Boolean(monitoringSessionState.lastFrameAt);
  const gripAvailable = monitoringSessionState.steeringConnected;
  const scoreResult = computeFusionScore({
    eyeScore: monitoringSessionState.eyeScore,
    gripScore: monitoringSessionState.gripScore,
    yawnScore: monitoringSessionState.yawnScore,
    cameraAvailable,
    gripAvailable,
  });
  const weightedScore = scoreResult.finalScore;
  const tripActive = Boolean(monitoringSessionState.tripStartedAt);
  const now = Date.now();
  let alertToken = monitoringSessionState.alertToken;
  let drowsyEvents = monitoringSessionState.drowsyEvents;
  let lastAlertReason = monitoringSessionState.lastAlertReason;

  if (
    tripActive &&
    previousStatus !== "DROWSY" &&
    scoreResult.status === "DROWSY" &&
    now - lastAlertAt > ALERT_COOLDOWN_MS
  ) {
    alertToken += 1;
    drowsyEvents += 1;
    lastAlertAt = now;
    lastAlertReason = reasonHint ?? "Drowsiness threshold exceeded";
  }

  if (scoreResult.status !== "DROWSY") {
    lastAlertReason = null;
  }

  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive: scoreResult.status === "DROWSY",
    alertToken,
    cameraScore: scoreResult.cameraScore,
    driverStatus: scoreResult.status,
    drowsyEvents,
    lastAlertReason,
    weightedScore,
    tripScoreTotal: tripActive && recordSample
      ? monitoringSessionState.tripScoreTotal + weightedScore
      : monitoringSessionState.tripScoreTotal,
    tripScoreSamples: tripActive && recordSample
      ? monitoringSessionState.tripScoreSamples + 1
      : monitoringSessionState.tripScoreSamples,
  };
};

const resetLiveState = () => {
  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive: false,
    cameraScore: 0,
    driverStatus: "ACTIVE",
    eyeScore: 0,
    gripScore: 0,
    gripTelemetry: null,
    lastAlertReason: null,
    lastFrameAt: null,
    perclos: 0,
    weightedScore: 0,
    yawning: false,
    yawnScore: 0,
  };
};

const resetCameraState = () => {
  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive: false,
    cameraScore: 0,
    eyeScore: 0,
    lastFrameAt: null,
    perclos: 0,
    yawning: false,
    yawnScore: 0,
  };
};

const loadPersistedMonitoringSession = async () => {
  try {
    const storedValue = await AsyncStorage.getItem(STORAGE_KEY);
    if (!storedValue) {
      monitoringSessionState = {
        ...monitoringSessionState,
        hydrated: true,
      };
      emitChange();
      return;
    }

    const parsed = JSON.parse(storedValue) as Partial<PersistedMonitoringSession>;
    const lastTripSummary = normalizeTripSummary(
      parsed.lastTripSummary as StoredTripSummary | null,
    );
    const tripHistory = (parsed.tripHistory ?? [])
      .map((trip) => normalizeTripSummary(trip as StoredTripSummary))
      .filter((trip): trip is TripSummary => Boolean(trip));

    monitoringSessionState = {
      ...monitoringSessionState,
      cameraEnabled: parsed.cameraEnabled ?? false,
      drowsyEvents: parsed.drowsyEvents ?? 0,
      hydrated: true,
      lastTripSummary,
      tripHistory,
      tripScoreSamples: parsed.tripScoreSamples ?? 0,
      tripScoreTotal: parsed.tripScoreTotal ?? 0,
      tripStartedAt: parsed.tripStartedAt ?? null,
      weightedScore: parsed.weightedScore ?? 0,
    };

    emitChange();
  } catch (error) {
    console.log("Failed to hydrate monitoring session", error);
    monitoringSessionState = {
      ...monitoringSessionState,
      hydrated: true,
    };
    emitChange();
  }
};

void loadPersistedMonitoringSession();

export const getMonitoringSessionState = () => monitoringSessionState;

export const subscribeToMonitoringSession = (
  listener: MonitoringSessionListener,
) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const startSession = () => {
  lastAlertAt = 0;
  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive: false,
    cameraScore: 0,
    cameraEnabled: true,
    driverStatus: "ACTIVE",
    drowsyEvents: 0,
    eyeScore: 0,
    gripScore: 0,
    lastAlertReason: null,
    lastFrameAt: null,
    perclos: 0,
    tripStartedAt: monitoringSessionState.tripStartedAt ?? new Date().toISOString(),
    tripScoreSamples: 0,
    tripScoreTotal: 0,
    weightedScore: 0,
    yawning: false,
    yawnScore: 0,
  };

  emitChange();
  void persistMonitoringSession();
};

export const stopSession = async () => {
  if (monitoringSessionState.tripStartedAt) {
    const summary = createTripSummary();
    monitoringSessionState = {
      ...monitoringSessionState,
      cameraEnabled: false,
      tripStartedAt: null,
      tripScoreSamples: 0,
      tripScoreTotal: 0,
      lastTripSummary: summary,
      tripHistory: [summary, ...monitoringSessionState.tripHistory].slice(
        0,
        MAX_HISTORY_ITEMS,
      ),
    };
  } else {
    monitoringSessionState = {
      ...monitoringSessionState,
      cameraEnabled: false,
    };
  }

  resetLiveState();
  emitChange();
  await persistMonitoringSession();
};

export const onFrame = (frame: MonitoringFrameResult) => {
  const eyeScore = smoothScore(
    monitoringSessionState.eyeScore,
    frame.eyeClosed ? 1 : 0,
  );
  // Yawning is brief — spike immediately to 0.7 so the scoring override fires
  // on the first detected frame rather than waiting for smoothing to accumulate.
  const yawnScore = frame.yawning
    ? Math.max(monitoringSessionState.yawnScore, 0.7)
    : smoothScore(monitoringSessionState.yawnScore, 0);

  monitoringSessionState = {
    ...monitoringSessionState,
    eyeScore,
    lastFrameAt: new Date().toISOString(),
    perclos: eyeScore,
    yawning: frame.yawning,
    yawnScore,
  };

  updateScore(
    frame.yawning
      ? "Yawning detected"
      : frame.eyeClosed
        ? "Eye closure detected"
        : undefined,
    true,
  );
  emitChange();
};

export const onGripData = (telemetry: BleTelemetry) => {
  const rawGripScore = telemetry.handOn
    ? Math.max(telemetry.isDrowsy ? 1 : 0, clamp01(telemetry.fatigueScore / 100))
    : 0;
  const gripScore = smoothScore(monitoringSessionState.gripScore, rawGripScore);

  monitoringSessionState = {
    ...monitoringSessionState,
    gripScore,
    gripTelemetry: telemetry,
  };

  updateScore(telemetry.isDrowsy ? "Grip force detected drowsiness" : undefined);
  emitChange();
};

export const setSteeringConnected = (steeringConnected: boolean) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    steeringConnected,
    gripScore: steeringConnected ? monitoringSessionState.gripScore : 0,
    gripTelemetry: steeringConnected ? monitoringSessionState.gripTelemetry : null,
  };

  updateScore();
  emitChange();
};

export const setCameraEnabled = (cameraEnabled: boolean) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    cameraEnabled,
    tripStartedAt:
      cameraEnabled && !monitoringSessionState.tripStartedAt
        ? new Date().toISOString()
        : monitoringSessionState.tripStartedAt,
  };

  if (!cameraEnabled) {
    resetCameraState();
  }

  updateScore(
    !cameraEnabled && monitoringSessionState.gripScore >= 0.5
      ? "Grip force detected drowsiness"
      : undefined,
  );
  emitChange();
  void persistMonitoringSession();
};

export const setWeightedScore = (weightedScore: number) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    weightedScore: clamp01(weightedScore),
  };

  emitChange();
  void persistMonitoringSession();
};

export const setDrowsyEvents = (drowsyEvents: number) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    drowsyEvents,
  };

  emitChange();
  void persistMonitoringSession();
};

export const getFocusScore = (state: MonitoringSessionState) =>
  calculateFocusScore(state.weightedScore);

export const getRiskLevel = (state: MonitoringSessionState) =>
  calculateRiskLevel(state.weightedScore);

export const startMonitoringSession = startSession;
export const endMonitoringSession = stopSession;
