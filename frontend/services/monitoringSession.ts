import AsyncStorage from "@react-native-async-storage/async-storage";

export type TripSummary = {
  recordedAt: string;
  weightedScore: number;
  focusScore: number;
  drowsyEvents: number;
  riskLevel: "Low" | "Medium" | "High";
};

type MonitoringSessionState = {
  steeringConnected: boolean;
  cameraEnabled: boolean;
  weightedScore: number;
  drowsyEvents: number;
  lastTripSummary: TripSummary | null;
  tripHistory: TripSummary[];
  hydrated: boolean;
};

type PersistedMonitoringSession = Pick<
  MonitoringSessionState,
  "cameraEnabled" | "weightedScore" | "drowsyEvents" | "lastTripSummary" | "tripHistory"
>;

type MonitoringSessionListener = () => void;

const STORAGE_KEY = "monitoring-session-v1";
const MAX_HISTORY_ITEMS = 10;
const listeners = new Set<MonitoringSessionListener>();

let monitoringSessionState: MonitoringSessionState = {
  steeringConnected: false,
  cameraEnabled: false,
  weightedScore: 0,
  drowsyEvents: 0,
  lastTripSummary: null,
  tripHistory: [],
  hydrated: false,
};

const emitChange = () => {
  listeners.forEach((listener) => listener());
};

const calculateFocusScore = (weightedScore: number) =>
  Math.max(0, Math.round((1 - weightedScore) * 100));

const calculateRiskLevel = (
  weightedScore: number,
): TripSummary["riskLevel"] => {
  if (weightedScore >= 0.6) {
    return "High";
  }

  if (weightedScore >= 0.3) {
    return "Medium";
  }

  return "Low";
};

const createTripSummary = (
  weightedScore: number,
  drowsyEvents: number,
): TripSummary => ({
  recordedAt: new Date().toISOString(),
  weightedScore,
  focusScore: calculateFocusScore(weightedScore),
  drowsyEvents,
  riskLevel: calculateRiskLevel(weightedScore),
});

const persistMonitoringSession = async () => {
  const payload: PersistedMonitoringSession = {
    cameraEnabled: monitoringSessionState.cameraEnabled,
    weightedScore: monitoringSessionState.weightedScore,
    drowsyEvents: monitoringSessionState.drowsyEvents,
    lastTripSummary: monitoringSessionState.lastTripSummary,
    tripHistory: monitoringSessionState.tripHistory,
  };

  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.log("Failed to persist monitoring session", error);
  }
};

const pushTripSummary = () => {
  const summary = createTripSummary(
    monitoringSessionState.weightedScore,
    monitoringSessionState.drowsyEvents,
  );
  const latestSummary = monitoringSessionState.tripHistory[0];

  if (
    latestSummary &&
    latestSummary.weightedScore === summary.weightedScore &&
    latestSummary.drowsyEvents === summary.drowsyEvents &&
    latestSummary.riskLevel === summary.riskLevel
  ) {
    monitoringSessionState = {
      ...monitoringSessionState,
      lastTripSummary: {
        ...latestSummary,
        recordedAt: summary.recordedAt,
        focusScore: summary.focusScore,
      },
    };
    return;
  }

  monitoringSessionState = {
    ...monitoringSessionState,
    lastTripSummary: summary,
    tripHistory: [summary, ...monitoringSessionState.tripHistory].slice(
      0,
      MAX_HISTORY_ITEMS,
    ),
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

    monitoringSessionState = {
      ...monitoringSessionState,
      cameraEnabled: parsed.cameraEnabled ?? false,
      weightedScore: parsed.weightedScore ?? 0,
      drowsyEvents: parsed.drowsyEvents ?? 0,
      lastTripSummary: parsed.lastTripSummary ?? null,
      tripHistory: parsed.tripHistory ?? [],
      hydrated: true,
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

export const startMonitoringSession = () => {
  monitoringSessionState = {
    ...monitoringSessionState,
    cameraEnabled: true,
    weightedScore: 0,
    drowsyEvents: 0,
  };

  emitChange();
  void persistMonitoringSession();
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
  };

  emitChange();
  void persistMonitoringSession();
};

export const setWeightedScore = (weightedScore: number) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    weightedScore,
  };

  pushTripSummary();
  emitChange();
  void persistMonitoringSession();
};

export const setDrowsyEvents = (drowsyEvents: number) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    drowsyEvents,
  };

  pushTripSummary();
  emitChange();
  void persistMonitoringSession();
};

export const getFocusScore = (state: MonitoringSessionState) =>
  calculateFocusScore(state.weightedScore);

export const getRiskLevel = (state: MonitoringSessionState) =>
  calculateRiskLevel(state.weightedScore);
