import React from "react";
import { StyleSheet, Text, View } from "react-native";

type TabBarIconProps = {
  emoji: string;
  color: string;
  focused: boolean;
};

export function TabBarIcon({ emoji, color, focused }: TabBarIconProps) {
  return (
    <View style={[styles.container, focused ? styles.containerFocused : null]}>
      <Text style={[styles.emoji, { opacity: focused ? 1 : 0.72, color }]}>{emoji}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 42,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
  containerFocused: {
    backgroundColor: "rgba(56, 189, 248, 0.16)",
  },
  emoji: {
    fontSize: 18,
  },
});
