type MonitoringSessionState = {
  steeringConnected: boolean;
  cameraEnabled: boolean;
};

type MonitoringSessionListener = () => void;

const listeners = new Set<MonitoringSessionListener>();

let monitoringSessionState: MonitoringSessionState = {
  steeringConnected: false,
  cameraEnabled: false,
};

const emitChange = () => {
  listeners.forEach((listener) => listener());
};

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
    steeringConnected: true,
    cameraEnabled: true,
  };

  emitChange();
};

export const setCameraEnabled = (cameraEnabled: boolean) => {
  monitoringSessionState = {
    ...monitoringSessionState,
    cameraEnabled,
  };

  emitChange();
};
