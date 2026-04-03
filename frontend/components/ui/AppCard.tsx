import React, { ReactNode } from "react";
import { StyleSheet, View, ViewStyle } from "react-native";

type AppCardProps = {
  children: ReactNode;
  style?: ViewStyle;
};

export function AppCard({ children, style }: AppCardProps) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "rgba(15, 23, 42, 0.92)",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.14)",
    padding: 18,
    shadowColor: "#020617",
    shadowOpacity: 0.24,
    shadowRadius: 16,
    elevation: 8,
  },
});
