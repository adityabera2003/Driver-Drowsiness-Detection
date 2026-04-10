import AsyncStorage from "@react-native-async-storage/async-storage";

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
  hasEyeClosed: boolean;
  hasYawn: boolean;
};

type MonitoringSessionState = {
  alertActive: boolean;
  alertToken: number;
  cameraEnabled: boolean;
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
  yawnRate: number;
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
const EYE_WEIGHT = 0.6;
const GRIP_WEIGHT = 0.4;
const ALERT_ON_THRESHOLD = 0.5;
const ALERT_OFF_THRESHOLD = 0.35;
const ALERT_COOLDOWN_MS = 6000;
const FRAME_WINDOW_SIZE = 50;
const FRAME_PROCESSING_FPS = 5;

const listeners = new Set<MonitoringSessionListener>();

let lastAlertAt = 0;
let frameWindowIndex = 0;
let eyeWindowSum = 0;
let yawnWindowSum = 0;

const eyeWindow = new Array<number>(FRAME_WINDOW_SIZE).fill(0);
const yawnWindow = new Array<number>(FRAME_WINDOW_SIZE).fill(0);

let monitoringSessionState: MonitoringSessionState = {
  alertActive: false,
  alertToken: 0,
  cameraEnabled: false,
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
  yawnRate: 0,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const computeScore = (eyeScore: number, gripScore: number) =>
  EYE_WEIGHT * clamp01(eyeScore) + GRIP_WEIGHT * clamp01(gripScore);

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
  const weightedScore = computeScore(
    monitoringSessionState.eyeScore,
    monitoringSessionState.gripScore,
  );
  const tripActive = Boolean(monitoringSessionState.tripStartedAt);
  const now = Date.now();
  let alertActive = monitoringSessionState.alertActive;
  let alertToken = monitoringSessionState.alertToken;
  let drowsyEvents = monitoringSessionState.drowsyEvents;
  let lastAlertReason = monitoringSessionState.lastAlertReason;

  if (weightedScore <= ALERT_OFF_THRESHOLD) {
    alertActive = false;
  }

  if (
    tripActive &&
    !alertActive &&
    weightedScore >= ALERT_ON_THRESHOLD &&
    now - lastAlertAt > ALERT_COOLDOWN_MS
  ) {
    alertActive = true;
    alertToken += 1;
    drowsyEvents += 1;
    lastAlertAt = now;
    lastAlertReason = reasonHint ?? "Drowsiness threshold exceeded";
  }

  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive,
    alertToken,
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
  eyeWindow.fill(0);
  yawnWindow.fill(0);
  frameWindowIndex = 0;
  eyeWindowSum = 0;
  yawnWindowSum = 0;

  monitoringSessionState = {
    ...monitoringSessionState,
    alertActive: false,
    eyeScore: 0,
    gripScore: 0,
    gripTelemetry: null,
    lastAlertReason: null,
    lastFrameAt: null,
    perclos: 0,
    weightedScore: 0,
    yawning: false,
    yawnRate: 0,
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
    cameraEnabled: true,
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
    yawnRate: 0,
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
  eyeWindowSum -= eyeWindow[frameWindowIndex];
  yawnWindowSum -= yawnWindow[frameWindowIndex];

  const nextEyeValue = frame.hasEyeClosed ? 1 : 0;
  const nextYawnValue = frame.hasYawn ? 1 : 0;
  eyeWindow[frameWindowIndex] = nextEyeValue;
  yawnWindow[frameWindowIndex] = nextYawnValue;
  eyeWindowSum += nextEyeValue;
  yawnWindowSum += nextYawnValue;
  frameWindowIndex = (frameWindowIndex + 1) % FRAME_WINDOW_SIZE;

  const perclos = eyeWindowSum / FRAME_WINDOW_SIZE;
  const yawnRate = yawnWindowSum / (FRAME_WINDOW_SIZE / FRAME_PROCESSING_FPS);
  const yawnScore = Math.min(1, yawnRate / FRAME_PROCESSING_FPS);
  const eyeScore = clamp01(0.7 * perclos + 0.3 * yawnScore);

  monitoringSessionState = {
    ...monitoringSessionState,
    eyeScore,
    lastFrameAt: new Date().toISOString(),
    perclos,
    yawning: frame.hasYawn,
    yawnRate,
  };

  updateScore(
    frame.hasYawn
      ? "Yawning detected"
      : frame.hasEyeClosed
        ? "Eye closure detected"
        : undefined,
    true,
  );
  emitChange();
};

export const onGripData = (telemetry: BleTelemetry) => {
  const gripScore = telemetry.handOn
    ? Math.max(telemetry.isDrowsy ? 1 : 0, clamp01(telemetry.fatigueScore / 100))
    : 0;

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
  };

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
    resetLiveState();
  }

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
