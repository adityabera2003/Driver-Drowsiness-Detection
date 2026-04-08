import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Modal,
  StyleSheet,
  Switch,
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
  signUp,
  validateRegisterInput,
} from "../services/auth";

export default function RegisterScreen() {
  const router = useRouter();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  const [visible, setVisible] = useState(true);
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emergency, setEmergency] = useState("");
  const [password, setPassword] = useState("");
  const [agree, setAgree] = useState(false);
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
        router.replace("/(tabs)/home");
      }
    };

    checkLogin();
  }, [router]);

  const handleDobChange = (text: string) => {
    let cleaned = text.replace(/[^0-9]/g, "");

    if (cleaned.length > 2 && cleaned.length <= 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
    } else if (cleaned.length > 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4, 8)}`;
    }

    setDob(cleaned);
  };

  const handlePhoneChange = (value: string, setter: (next: string) => void) => {
    setter(value.replace(/[^0-9]/g, "").slice(0, 10));
  };

  const handleRegisterSubmit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    const error = validateRegisterInput({
      name,
      dob,
      phone,
      email: normalizedEmail,
      emergency,
      password,
      agree,
    });

    if (error) {
      Alert.alert("Registration failed", error);
      return;
    }

    try {
      setSubmitting(true);
      await signUp({
        name,
        dob,
        phone,
        email: normalizedEmail,
        emergency,
        password,
        agree,
      });
      router.replace("/(tabs)/home");
    } catch (requestError) {
      Alert.alert(
        "Registration failed",
        requestError instanceof Error ? requestError.message : "Unable to register",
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
            <Text style={styles.title}>Driver Registration</Text>

            <TextInput
              placeholder="Full Name"
              placeholderTextColor="#64748b"
              style={styles.input}
              value={name}
              onChangeText={setName}
            />

            <TextInput
              placeholder="DD/MM/YYYY"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={dob}
              onChangeText={handleDobChange}
            />

            <TextInput
              placeholder="Phone Number"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={phone}
              onChangeText={(text) => handlePhoneChange(text, setPhone)}
            />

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
              placeholder="Emergency Number"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={emergency}
              onChangeText={(text) => handlePhoneChange(text, setEmergency)}
            />

            <TextInput
              placeholder="Password"
              placeholderTextColor="#64748b"
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
            />

            <View style={styles.switchRow}>
              <Switch value={agree} onValueChange={setAgree} />
              <Text style={styles.switchText}>Accept Terms & Conditions</Text>
            </View>

            <TouchableOpacity onPress={handleRegisterSubmit} disabled={submitting}>
              <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.btn}>
                <Text style={styles.btnText}>
                  {submitting ? "REGISTERING..." : "REGISTER & ENTER"}
                </Text>
              </LinearGradient>
            </TouchableOpacity>

            <Link href="/login" asChild>
              <TouchableOpacity style={styles.linkButton}>
                <Text style={styles.linkText}>Already registered? Login</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </LinearGradient>
      )}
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
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 10,
  },
  switchText: {
    color: "#fff",
    marginLeft: 10,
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


