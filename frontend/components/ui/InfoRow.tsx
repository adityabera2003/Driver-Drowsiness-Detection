import React from "react";
import { StyleSheet, Text, View } from "react-native";

type InfoRowProps = {
  label: string;
  value: string;
  valueTone?: "default" | "accent" | "warning" | "danger";
};

const toneStyles = {
  default: "#e2e8f0",
  accent: "#67e8f9",
  warning: "#fbbf24",
  danger: "#fda4af",
};

export function InfoRow({ label, value, valueTone = "default" }: InfoRowProps) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color: toneStyles[valueTone] }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
  },
  label: {
    flex: 1,
    color: "#94a3b8",
    fontSize: 14,
  },
  value: {
    flex: 1,
    textAlign: "right",
    fontSize: 15,
    fontWeight: "600",
  },
});
