import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Link, Stack, useRouter } from "expo-router";

import {
  isAuthenticated,
  requestPasswordReset,
  resetPassword,
  signIn,
  validateEmailInput,
  validateLoginInput,
  verifyPasswordResetOtp,
} from "../services/auth";

export default function LoginScreen() {
  const router = useRouter();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  const [visible, setVisible] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [forgotModalVisible, setForgotModalVisible] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetStep, setResetStep] = useState<"request" | "verify" | "reset">(
    "request",
  );
  const [resetSubmitting, setResetSubmitting] = useState(false);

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
        router.replace("/(tabs)/home");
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
      router.replace("/(tabs)/home");
    } catch (requestError) {
      Alert.alert(
        "Login failed",
        requestError instanceof Error ? requestError.message : "Unable to login",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const closeForgotPasswordModal = () => {
    setForgotModalVisible(false);
    setResetStep("request");
    setOtp("");
    setNewPassword("");
    setResetSubmitting(false);
  };

  const openForgotPasswordModal = () => {
    setResetEmail(email.trim().toLowerCase());
    setOtp("");
    setNewPassword("");
    setResetStep("request");
    setForgotModalVisible(true);
  };

  const handleRequestReset = async () => {
    const normalizedEmail = resetEmail.trim().toLowerCase();
    const emailError = validateEmailInput(normalizedEmail);
    if (emailError) {
      Alert.alert("Reset failed", emailError);
      return;
    }

    try {
      setResetSubmitting(true);
      const response = await requestPasswordReset(normalizedEmail);
      setResetEmail(normalizedEmail);
      setResetStep("verify");
      Alert.alert(
        "OTP sent",
        response.debug
          ? `OTP (debug mode): ${response.otp ?? "Unavailable"}`
          : "Check your email for the OTP code.",
      );
    } catch (requestError) {
      Alert.alert(
        "Reset failed",
        requestError instanceof Error ? requestError.message : "Unable to send OTP",
      );
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otp.trim()) {
      Alert.alert("Verification failed", "Enter the OTP code");
      return;
    }

    try {
      setResetSubmitting(true);
      await verifyPasswordResetOtp(resetEmail, otp);
      setResetStep("reset");
      Alert.alert("OTP verified", "You can now set a new password.");
    } catch (requestError) {
      Alert.alert(
        "Verification failed",
        requestError instanceof Error ? requestError.message : "Unable to verify OTP",
      );
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (newPassword.length < 8) {
      Alert.alert("Reset failed", "Password must be at least 8 characters");
      return;
    }

    try {
      setResetSubmitting(true);
      await resetPassword(resetEmail, newPassword);
      setPassword("");
      closeForgotPasswordModal();
      Alert.alert("Password updated", "Your password has been reset. Please log in.");
    } catch (requestError) {
      Alert.alert(
        "Reset failed",
        requestError instanceof Error ? requestError.message : "Unable to reset password",
      );
    } finally {
      setResetSubmitting(false);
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

            <TouchableOpacity
              onPress={openForgotPasswordModal}
              style={styles.inlineLinkButton}
            >
              <Text style={styles.linkText}>Forgot Password?</Text>
            </TouchableOpacity>

            <Link href="/register" asChild>
              <TouchableOpacity style={styles.linkButton}>
                <Text style={styles.linkText}>Need an account? Register</Text>
              </TouchableOpacity>
            </Link>

            <TouchableOpacity
              onPress={() => router.replace("/(tabs)/home")}
              style={styles.linkButton}
            >
              <Text style={styles.linkText}>Continue as Guest</Text>
            </TouchableOpacity>
          </View>
        </LinearGradient>
      )}

      <Modal
        visible={forgotModalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeForgotPasswordModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.resetCard}>
            <ScrollView
              contentContainerStyle={styles.resetScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.resetHeader}>
                <Text style={styles.resetTitle}>Reset Password</Text>
                <Pressable onPress={closeForgotPasswordModal}>
                  <Ionicons name="close" size={24} color="#cbd5e1" />
                </Pressable>
              </View>

              <Text style={styles.resetSubtitle}>
                {resetStep === "request" &&
                  "Enter your email and we will send you an OTP code."}
                {resetStep === "verify" &&
                  "Enter the OTP sent to your email to continue."}
                {resetStep === "reset" &&
                  "Set a new password for your account."}
              </Text>

              <TextInput
                placeholder="Email"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={resetEmail}
                onChangeText={setResetEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                editable={resetStep === "request"}
              />

              {resetStep !== "request" && (
                <TextInput
                  placeholder="OTP"
                  placeholderTextColor="#64748b"
                  style={styles.input}
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              )}

              {resetStep === "reset" && (
                <TextInput
                  placeholder="New Password"
                  placeholderTextColor="#64748b"
                  style={styles.input}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                />
              )}

              {resetStep === "request" && (
                <TouchableOpacity
                  onPress={handleRequestReset}
                  disabled={resetSubmitting}
                >
                  <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.btn}>
                    <Text style={styles.btnText}>
                      {resetSubmitting ? "SENDING OTP..." : "SEND OTP"}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              )}

              {resetStep === "verify" && (
                <TouchableOpacity
                  onPress={handleVerifyOtp}
                  disabled={resetSubmitting}
                >
                  <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.btn}>
                    <Text style={styles.btnText}>
                      {resetSubmitting ? "VERIFYING..." : "VERIFY OTP"}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              )}

              {resetStep === "reset" && (
                <TouchableOpacity
                  onPress={handleResetPassword}
                  disabled={resetSubmitting}
                >
                  <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.btn}>
                    <Text style={styles.btnText}>
                      {resetSubmitting ? "UPDATING..." : "RESET PASSWORD"}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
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
  inlineLinkButton: {
    marginTop: 14,
    alignSelf: "center",
  },
  linkText: {
    color: "#22d3ee",
    textAlign: "center",
    textDecorationLine: "underline",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(2, 6, 23, 0.82)",
    justifyContent: "center",
    padding: 20,
  },
  resetCard: {
    backgroundColor: "rgba(15,23,42,0.96)",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.15)",
    maxHeight: "80%",
  },
  resetScrollContent: {
    padding: 22,
  },
  resetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  resetTitle: {
    color: "#e2e8f0",
    fontSize: 24,
    fontWeight: "700",
  },
  resetSubtitle: {
    color: "#94a3b8",
    marginBottom: 16,
    lineHeight: 20,
  },
});


