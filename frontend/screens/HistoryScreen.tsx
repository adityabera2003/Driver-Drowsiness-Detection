import React from "react";
import { StyleSheet, Text, View } from "react-native";

import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";

const alerts = [
  { title: "Microsleep warning", meta: "Today, 08:42 PM", tone: "danger" as const },
  { title: "Yawning spike", meta: "Today, 07:58 PM", tone: "warning" as const },
  { title: "Fatigue cleared", meta: "Yesterday, 11:16 PM", tone: "accent" as const },
];

const sessions = [
  { label: "Session 24 Mar", value: "2h 05m" },
  { label: "Session 23 Mar", value: "1h 42m" },
  { label: "Session 22 Mar", value: "3h 12m" },
];

export function HistoryScreen() {
  return (
    <AppScreen>
      <ScreenHeader
        eyebrow="History"
        title="Alerts and sessions"
        subtitle="Review fatigue events, recent trips, and the cadence of safety interventions."
      />

      <AppCard>
        <Text style={styles.cardTitle}>Recent Alerts</Text>
        <View style={styles.stack}>
          {alerts.map((alert) => (
            <View key={alert.title + alert.meta} style={styles.timelineItem}>
              <View style={styles.timelineDot} />
              <View style={styles.timelineContent}>
                <Text style={styles.alertTitle}>{alert.title}</Text>
                <Text style={styles.alertMeta}>{alert.meta}</Text>
              </View>
              <Text style={[styles.alertBadge, styles[`tone_${alert.tone}`]]}>
                {alert.tone === "danger" ? "Critical" : alert.tone === "warning" ? "Attention" : "Resolved"}
              </Text>
            </View>
          ))}
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Driving Sessions</Text>
        <View style={styles.stack}>
          {sessions.map((session) => (
            <InfoRow key={session.label} label={session.label} value={session.value} valueTone="accent" />
          ))}
        </View>
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Trend Summary</Text>
        <View style={styles.trendRow}>
          <View style={styles.trendStat}>
            <Text style={styles.trendValue}>7</Text>
            <Text style={styles.trendLabel}>Alerts this week</Text>
          </View>
          <View style={styles.trendStat}>
            <Text style={styles.trendValue}>2</Text>
            <Text style={styles.trendLabel}>Break prompts</Text>
          </View>
        </View>
      </AppCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  cardTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 16,
  },
  stack: {
    gap: 14,
  },
  timelineItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#38bdf8",
  },
  timelineContent: {
    flex: 1,
    gap: 3,
  },
  alertTitle: {
    color: "#e2e8f0",
    fontSize: 15,
    fontWeight: "600",
  },
  alertMeta: {
    color: "#94a3b8",
    fontSize: 13,
  },
  alertBadge: {
    overflow: "hidden",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: "700",
  },
  tone_danger: {
    color: "#fecdd3",
    backgroundColor: "rgba(190, 24, 93, 0.24)",
  },
  tone_warning: {
    color: "#fde68a",
    backgroundColor: "rgba(217, 119, 6, 0.24)",
  },
  tone_accent: {
    color: "#a5f3fc",
    backgroundColor: "rgba(8, 145, 178, 0.24)",
  },
  trendRow: {
    flexDirection: "row",
    gap: 12,
  },
  trendStat: {
    flex: 1,
    borderRadius: 18,
    padding: 18,
    backgroundColor: "rgba(30, 41, 59, 0.7)",
    gap: 8,
  },
  trendValue: {
    color: "#67e8f9",
    fontSize: 24,
    fontWeight: "800",
  },
  trendLabel: {
    color: "#94a3b8",
    fontSize: 13,
  },
});
