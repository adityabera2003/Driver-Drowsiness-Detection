import React, { useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Href, useRouter } from "expo-router";

import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import {
  endMonitoringSession,
  getMonitoringSessionState,
  startMonitoringSession,
  subscribeToMonitoringSession,
  TripSummary,
} from "../services/monitoringSession";

const monitorRoute = "/(tabs)/monitor" as Href;

const formatDuration = (durationSeconds: number) => {
  const hours = Math.floor(durationSeconds / 3600);
  const minutes = Math.floor((durationSeconds % 3600) / 60);
  const seconds = durationSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
};

const formatTripDate = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const getLargestAlertCount = (trips: TripSummary[]) =>
  Math.max(1, ...trips.map((trip) => trip.alerts));

export function HistoryScreen() {
  const router = useRouter();
  const monitoringSession = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const trips = monitoringSession.tripHistory;
  const isTripActive = Boolean(monitoringSession.tripStartedAt);
  const largestAlertCount = getLargestAlertCount(trips);

  const handleStartMonitoring = () => {
    startMonitoringSession();
    router.push(monitorRoute);
  };

  return (
    <AppScreen>
      <ScreenHeader
        eyebrow="History"
        title="Trip history"
        subtitle="Review saved monitoring trips, average drowsiness, alert count, and drive duration."
      />

      <AppCard>
        <Text style={styles.cardTitle}>Trip Controls</Text>
        <Text style={styles.statusText}>
          {isTripActive ? "Monitoring is active." : "No active trip."}
        </Text>
        <View style={styles.buttonRow}>
          <Pressable
            accessibilityRole="button"
            onPress={handleStartMonitoring}
            style={({ pressed }) => [
              styles.actionButton,
              styles.startButton,
              pressed ? styles.buttonPressed : null,
            ]}
          >
            <Text style={styles.startButtonText}>Start Monitoring</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!isTripActive}
            onPress={endMonitoringSession}
            style={({ pressed }) => [
              styles.actionButton,
              styles.endButton,
              !isTripActive ? styles.buttonDisabled : null,
              pressed && isTripActive ? styles.buttonPressed : null,
            ]}
          >
            <Text style={styles.endButtonText}>End Trip</Text>
          </Pressable>
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Saved Trips</Text>
        {!monitoringSession.hydrated ? (
          <Text style={styles.emptyText}>Loading trips...</Text>
        ) : trips.length === 0 ? (
          <Text style={styles.emptyText}>No trips yet</Text>
        ) : (
          <View style={styles.stack}>
            {trips.map((trip) => (
              <View key={trip.date} style={styles.tripItem}>
                <View style={styles.tripHeader}>
                  <Text style={styles.tripDate}>{formatTripDate(trip.date)}</Text>
                  <Text style={[styles.riskBadge, styles[`risk_${trip.riskLevel}`]]}>
                    {trip.riskLevel}
                  </Text>
                </View>
                <View style={styles.tripStats}>
                  <InfoRow label="Average drowsiness" value={`${trip.avgScore}%`} valueTone="accent" />
                  <InfoRow
                    label="Alerts"
                    value={trip.alerts.toString()}
                    valueTone={trip.alerts > 0 ? "danger" : "default"}
                  />
                  <InfoRow label="Duration" value={formatDuration(trip.duration)} />
                </View>
              </View>
            ))}
          </View>
        )}
      </AppCard>

      {trips.length > 0 ? (
        <AppCard>
          <Text style={styles.cardTitle}>Alerts Per Trip</Text>
          <View style={styles.chart}>
            {trips.slice(0, 6).map((trip) => (
              <View key={`chart-${trip.date}`} style={styles.chartItem}>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      { height: `${Math.max(8, (trip.alerts / largestAlertCount) * 100)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.barValue}>{trip.alerts}</Text>
              </View>
            ))}
          </View>
        </AppCard>
      ) : null}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  cardTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 14,
  },
  statusText: {
    color: "#cbd5e1",
    fontSize: 14,
    marginBottom: 14,
  },
  buttonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  actionButton: {
    minHeight: 48,
    minWidth: 144,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  startButton: {
    backgroundColor: "#38bdf8",
  },
  endButton: {
    backgroundColor: "#e11d48",
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  buttonPressed: {
    transform: [{ scale: 0.98 }],
  },
  startButtonText: {
    color: "#082f49",
    fontSize: 15,
    fontWeight: "800",
  },
  endButtonText: {
    color: "#fff1f2",
    fontSize: 15,
    fontWeight: "800",
  },
  stack: {
    gap: 14,
  },
  emptyText: {
    color: "#94a3b8",
    fontSize: 14,
    lineHeight: 20,
  },
  tripItem: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
    padding: 14,
    backgroundColor: "rgba(30, 41, 59, 0.56)",
  },
  tripHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 12,
  },
  tripDate: {
    flex: 1,
    color: "#f8fafc",
    fontSize: 15,
    fontWeight: "700",
  },
  tripStats: {
    gap: 10,
  },
  riskBadge: {
    overflow: "hidden",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: "800",
  },
  risk_Low: {
    color: "#a5f3fc",
    backgroundColor: "rgba(8, 145, 178, 0.24)",
  },
  risk_Medium: {
    color: "#fde68a",
    backgroundColor: "rgba(217, 119, 6, 0.24)",
  },
  risk_High: {
    color: "#fecdd3",
    backgroundColor: "rgba(190, 24, 93, 0.24)",
  },
  chart: {
    height: 132,
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
  },
  chartItem: {
    flex: 1,
    alignItems: "center",
    gap: 8,
  },
  barTrack: {
    width: "100%",
    maxWidth: 38,
    height: 96,
    borderRadius: 8,
    justifyContent: "flex-end",
    overflow: "hidden",
    backgroundColor: "rgba(51, 65, 85, 0.86)",
  },
  barFill: {
    width: "100%",
    borderRadius: 8,
    backgroundColor: "#38bdf8",
  },
  barValue: {
    color: "#cbd5e1",
    fontSize: 12,
    fontWeight: "700",
  },
});
