import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Link, Stack, useRouter } from "expo-router";

import { isAuthenticated, signIn, validateLoginInput } from "../services/auth";

export default function LoginScreen() {
  const router = useRouter();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  const [visible, setVisible] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 700,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => setVisible(false), 2000);
    return () => clearTimeout(timer);
  }, [fadeAnim, scaleAnim]);

  useEffect(() => {
    const checkLogin = async () => {
      if (await isAuthenticated()) {
        router.replace("/home");
      }
    };

    checkLogin();
  }, [router]);

  const handleLoginSubmit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    const error = validateLoginInput({ email: normalizedEmail, password });
    if (error) {
      Alert.alert("Login failed", error);
      return;
    }

    try {
      setSubmitting(true);
      await signIn({ email: normalizedEmail, password });
      router.replace("/home");
    } catch (requestError) {
      Alert.alert(
        "Login failed",
        requestError instanceof Error ? requestError.message : "Unable to login",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.modalContainer}>
          <Animated.View
            style={{
              opacity: fadeAnim,
              transform: [{ scale: scaleAnim }],
              alignItems: "center",
            }}
          >
            <Ionicons name="car-sport-outline" size={70} color="#22d3ee" />
            <Text style={styles.popupTitle}>SafeDrive</Text>
            <Text style={styles.popupSubtitle}>
              Intelligent Driver Monitoring System
            </Text>
          </Animated.View>
        </View>
      </Modal>

      {!visible && (
        <LinearGradient
          colors={["#020617", "#030712", "#000000"]}
          style={styles.container}
        >
          <View style={styles.glowCircle} />

          <View style={styles.card}>
            <Text style={styles.title}>Driver Login</Text>

            <TextInput
              placeholder="Email"
              placeholderTextColor="#64748b"
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            <TextInput
              placeholder="Password"
              placeholderTextColor="#64748b"
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <TouchableOpacity onPress={handleLoginSubmit} disabled={submitting}>
              <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.btn}>
                <Text style={styles.btnText}>
                  {submitting ? "SIGNING IN..." : "ENTER SYSTEM"}
                </Text>
              </LinearGradient>
            </TouchableOpacity>

            <Link href="/register" asChild>
              <TouchableOpacity style={styles.linkButton}>
                <Text style={styles.linkText}>Need an account? Register</Text>
              </TouchableOpacity>
            </Link>

            <TouchableOpacity
              onPress={() => router.replace("/home")}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Continue as Guest</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>
      )}
    </>
  );
}
//Style section
const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
  },
  glowCircle: {
    position: "absolute",
    width: 300,
    height: 300,
    borderRadius: 200,
    backgroundColor: "rgba(34,211,238,0.15)",
    top: -80,
    right: -80,
  },
  modalContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#020617",
  },
  popupTitle: {
    color: "#22d3ee",
    fontSize: 32,
    fontWeight: "700",
    marginTop: 10,
  },
  popupSubtitle: {
    color: "#94a3b8",
    marginTop: 8,
  },
  card: {
    backgroundColor: "rgba(15,23,42,0.78)",
    borderRadius: 28,
    padding: 25,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.15)",
  },
  title: {
    color: "#e2e8f0",
    fontSize: 28,
    fontWeight: "700",
    marginBottom: 16,
  },
  input: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 12,
    padding: 14,
    color: "#fff",
    marginBottom: 12,
  },
  btn: {
    height: 55,
    borderRadius: 25,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },
  btnText: {
    color: "#fff",
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  linkButton: {
    marginTop: 16,
  },
  linkText: {
    color: "#22d3ee",
    textAlign: "center",
    textDecorationLine: "underline",
  },
});


