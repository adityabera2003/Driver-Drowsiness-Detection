import React, { useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Href, useRouter } from "expo-router";

import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import { useDriverProfile } from "../hooks/use-driver-profile";
import {
  getFocusScore,
  getMonitoringSessionState,
  getRiskLevel,
  startMonitoringSession,
  subscribeToMonitoringSession,
} from "../services/monitoringSession";

const sessions = [
  { label: "Drive time this week", value: "12h 40m" },
  { label: "Alerts resolved", value: "18" },
  { label: "Longest safe stretch", value: "2h 15m" },
];

const monitorRoute = "/monitor" as Href;

export function HomeScreen() {
  const router = useRouter();
  const { profile } = useDriverProfile();
  const monitoringSession = useSyncExternalStore(
    subscribeToMonitoringSession,
    getMonitoringSessionState,
    getMonitoringSessionState,
  );
  const summary = monitoringSession.lastTripSummary;
  const focusScore = summary?.focusScore ?? getFocusScore(monitoringSession);
  const riskLevel = summary?.riskLevel ?? getRiskLevel(monitoringSession);
  const drowsinessScore = summary
    ? Math.round(summary.weightedScore * 100)
    : Math.round(monitoringSession.weightedScore * 100);
  const alertCount = summary?.drowsyEvents ?? monitoringSession.drowsyEvents;
  const riskTone =
    riskLevel === "High"
      ? ("danger" as const)
      : riskLevel === "Medium"
        ? ("warning" as const)
        : ("accent" as const);
  const summaryTimestamp = summary
    ? new Date(summary.recordedAt).toLocaleString()
    : monitoringSession.hydrated
      ? "No trips recorded yet"
      : "Restoring last trip...";

  const readiness = [
    {
      label: "Camera",
      value: monitoringSession.cameraEnabled ? "Connected" : "Off",
      tone: monitoringSession.cameraEnabled ? ("accent" as const) : ("default" as const),
    },
    {
      label: "Steering",
      value: monitoringSession.steeringConnected ? "Connected" : "Disconnected",
      tone: monitoringSession.steeringConnected
        ? ("accent" as const)
        : ("default" as const),
    },
    { label: "Risk level", value: riskLevel, tone: riskTone },
  ];

  const handleStartMonitoring = () => {
    startMonitoringSession();
    router.push(monitorRoute);
  };

  return (
    <AppScreen>
      <ScreenHeader
        eyebrow="Dashboard"
        title={`Welcome back, ${profile?.name?.split(" ")[0] ?? "Driver"}`}
        subtitle="Track driver readiness, launch monitoring, and review the latest driving health summary."
      />

      <AppCard style={styles.heroCard}>
        <View style={styles.heroCopy}>
          <Text style={styles.heroTitle}>SafeDrive Control Center</Text>
          <Text style={styles.heroText}>
            Monitoring systems are online and ready for the next trip.
          </Text>
        </View>

        <Pressable style={styles.primaryButton} onPress={handleStartMonitoring}>
          <Text style={styles.primaryButtonText}>Start Monitoring</Text>
        </Pressable>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>System Status</Text>
        <View style={styles.stack}>
          {readiness.map((item) => (
            <InfoRow
              key={item.label}
              label={item.label}
              value={item.value}
              valueTone={item.tone}
            />
          ))}
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Driving Summary</Text>
        <Text style={styles.summaryCaption}>Last trip update: {summaryTimestamp}</Text>
        <View style={styles.summaryGrid}>
          <View style={styles.summaryMetric}>
            <Text style={[styles.metricValue, alertCount > 0 && styles.metricValueDanger]}>
              {alertCount.toString().padStart(2, "0")}
            </Text>
            <Text style={styles.metricLabel}>Alerts today</Text>
          </View>
          <View style={styles.summaryMetric}>
            <Text style={[styles.metricValue, riskTone === "danger" && styles.metricValueDanger]}>
              {focusScore}%
            </Text>
            <Text style={styles.metricLabel}>Focus score</Text>
          </View>
          <View style={styles.summaryMetric}>
            <Text style={styles.metricValue}>{drowsinessScore}%</Text>
            <Text style={styles.metricLabel}>Drowsiness score</Text>
          </View>
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Weekly Snapshot</Text>
        <View style={styles.stack}>
          {sessions.map((item) => (
            <InfoRow key={item.label} label={item.label} value={item.value} valueTone="accent" />
          ))}
        </View>
      </AppCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    gap: 18,
    backgroundColor: "rgba(8, 47, 73, 0.85)",
  },
  heroCopy: {
    gap: 8,
  },
  heroTitle: {
    color: "#f8fafc",
    fontSize: 22,
    fontWeight: "700",
  },
  heroText: {
    color: "#cbd5e1",
    fontSize: 15,
    lineHeight: 22,
  },
  primaryButton: {
    height: 54,
    borderRadius: 18,
    backgroundColor: "#38bdf8",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryButtonText: {
    color: "#082f49",
    fontSize: 16,
    fontWeight: "800",
  },
  cardTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 16,
  },
  stack: {
    gap: 14,
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  summaryCaption: {
    color: "#94a3b8",
    fontSize: 13,
    marginBottom: 12,
  },
  summaryMetric: {
    flexGrow: 1,
    flexBasis: "30%",
    minWidth: 92,
    borderRadius: 18,
    padding: 16,
    backgroundColor: "rgba(30, 41, 59, 0.7)",
    gap: 8,
  },
  metricValue: {
    color: "#67e8f9",
    fontSize: 22,
    fontWeight: "800",
  },
  metricValueDanger: {
    color: "#f87171",
  },
  metricLabel: {
    color: "#94a3b8",
    fontSize: 13,
    lineHeight: 18,
  },
});
