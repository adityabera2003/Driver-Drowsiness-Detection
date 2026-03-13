import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  Animated,
  useColorScheme,
} from "react-native";
import { useRouter } from "expo-router";

export default function Index() {

  const router = useRouter();
  const systemTheme = useColorScheme();

  const [theme, setTheme] = useState(
    systemTheme === "dark" ? "dark" : "light"
  );

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(80)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 1000,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 1000,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  const isDark = theme === "dark";

  const colors = {
    background: isDark ? "#0b1c3d" : "#ffffff",
    primary: isDark ? "#3b82f6" : "#1C39BB",
    textPrimary: isDark ? "#e5edff" : "#0f172a",
    textSecondary: isDark ? "#9db4ff" : "#475569",
    buttonBg: isDark ? "#e5edff" : "#0f172a",
    buttonText: isDark ? "#0b1c3d" : "#ffffff",
  };

  const handleStart = () => {
    router.push("/dashboard");
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
    >

      {/* HEADER */}
      <View style={styles.header}>

        <View style={{ width: 40 }} />

        <View style={styles.titleContainer}>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            SafeDrive
          </Text>

          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Driver Drowsiness Detection
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => setTheme(isDark ? "light" : "dark")}
          style={[styles.toggle, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.toggleText}>
            {isDark ? "☀️" : "🌙"}
          </Text>
        </TouchableOpacity>

      </View>

      {/* ANIMATED CONTENT */}
      <Animated.View
        style={[
          styles.content,
          {
            opacity: fadeAnim,
            transform: [
              { translateY: slideAnim },
              { scale: scaleAnim },
            ],
          },
        ]}
      >

        <Text style={[styles.tagline, { color: colors.textPrimary }]}>
          😴 Drowsiness Detected?
        </Text>

        <Text style={[styles.description, { color: colors.textSecondary }]}>
          A moment of fatigue can be dangerous.
          SafeDrive monitors driver alertness to help prevent accidents.
        </Text>

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.buttonBg }]}
          onPress={handleStart}
        >
          <Text style={[styles.buttonText, { color: colors.buttonText }]}>
            Start Monitoring
          </Text>
        </TouchableOpacity>

      </Animated.View>

      {/* FOOTER */}
      <Text style={[styles.footer, { color: colors.textSecondary }]}>
        Drive safe. Arrive alive.
      </Text>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({

  container: {
    flex: 1,
    justifyContent: "space-between",
  },

  header: {
    paddingTop: 60,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },

  titleContainer: {
    alignItems: "center",
  },

  title: {
    fontSize: 34,
    fontWeight: "600",
  },

  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },

  toggle: {
    padding: 10,
    borderRadius: 20,
  },

  toggleText: {
    fontSize: 18,
  },

  content: {
    alignItems: "center",
    paddingHorizontal: 30,
  },

  tagline: {
    fontSize: 24,
    fontWeight: "500",
    marginBottom: 14,
  },

  description: {
    fontSize: 15,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 30,
  },

  button: {
    paddingVertical: 14,
    paddingHorizontal: 50,
    borderRadius: 30,
  },

  buttonText: {
    fontSize: 16,
    fontWeight: "600",
  },

  footer: {
    textAlign: "center",
    paddingBottom: 20,
    fontSize: 12,
  },

});