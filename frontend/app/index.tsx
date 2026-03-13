import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Animated,
  TouchableOpacity,
  TextInput,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useRouter } from "expo-router";

export default function Login() {
  const router = useRouter();

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  const [visible, setVisible] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [phone, setPhone] = useState("");

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 700,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        speed: 1.3,
        bounciness: 8,
        useNativeDriver: true,
      }),
    ]).start();

    const timer = setTimeout(() => {
      setVisible(false);
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  const handleLoginPress = () => {
    setShowForm(true);
  };

  const handleSubmit = () => {
    if (name.trim().length < 3) {
      alert("Enter a valid name");
      return;
    }

    const ageNum = Number(age);

    if (isNaN(ageNum) || ageNum < 18 || ageNum > 90) {
      alert("Driver age must be between 18-90");
      return;
    }

    if (!/^[0-9]{10}$/.test(phone)) {
      alert("Enter a valid 10-digit phone number");
      return;
    }

    router.replace("/home");
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      {/* SPLASH SCREEN */}
      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.modalContainer}>
          <Animated.View
            style={[
              styles.popup,
              { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
            ]}
          >
            <Ionicons name="car-sport-outline" size={55} color="#22d3ee" />
            <Text style={styles.popupTitle}>SafeDrive</Text>
            <Text style={styles.popupSubtitle}>
              Intelligent Driver Monitoring System
            </Text>
          </Animated.View>
        </View>
      </Modal>

      {/* LOGIN SCREEN */}
      {!visible && (
        <LinearGradient
          colors={["#020617", "#030712", "#000000"]}
          style={styles.container}
        >
          <View style={styles.glowCircle} />

          {!showForm ? (
            <View style={styles.card}>

              <Ionicons
                name="person-circle-outline"
                size={80}
                color="#22d3ee"
                style={{ alignSelf: "center", marginBottom: 15 }}
              />

              <Text style={styles.title}>Driver Authentication</Text>

              <Text style={styles.subtitle}>
                Access the vehicle monitoring system
              </Text>

              <TouchableOpacity onPress={handleLoginPress} activeOpacity={0.85}>
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.loginBtn}
                >
                  <Text style={styles.loginText}>LOGIN</Text>
                </LinearGradient>
              </TouchableOpacity>

            </View>
          ) : (
            <View style={styles.card}>

              <Text style={styles.title}>Driver Identification</Text>

              <TextInput
                placeholder="Full Name"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={name}
                onChangeText={setName}
              />

              <TextInput
                placeholder="Driver Age"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={age}
                onChangeText={setAge}
                keyboardType="numeric"
              />

              <TextInput
                placeholder="Phone Number"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                keyboardType="numeric"
                maxLength={10}
              />

              <TouchableOpacity onPress={handleSubmit} activeOpacity={0.85}>
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.loginBtn}
                >
                  <Text style={styles.loginText}>ENTER SYSTEM</Text>
                </LinearGradient>
              </TouchableOpacity>

            </View>
          )}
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

  popup: {
    backgroundColor: "#020617",
    padding: 40,
    borderRadius: 22,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.4)",
  },

  popupTitle: {
    color: "#22d3ee",
    fontSize: 32,
    fontWeight: "700",
    marginTop: 10,
    letterSpacing: 1.5,
  },

  popupSubtitle: {
    color: "#94a3b8",
    marginTop: 8,
    fontSize: 14,
    textAlign: "center",
  },

  card: {
    backgroundColor: "rgba(15,23,42,0.7)",
    borderRadius: 28,
    padding: 30,
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.35)",
    shadowColor: "#22d3ee",
    shadowOpacity: 0.2,
    shadowRadius: 20,
  },

  title: {
    textAlign: "center",
    color: "#22d3ee",
    fontSize: 26,
    fontWeight: "700",
    marginBottom: 8,
    letterSpacing: 1,
  },

  subtitle: {
    textAlign: "center",
    color: "#94a3b8",
    marginBottom: 26,
  },

  input: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.35)",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: "#fff",
    marginBottom: 16,
    fontSize: 15,
  },

  loginBtn: {
    height: 58,
    borderRadius: 32,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },

  loginText: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 16,
    letterSpacing: 1,
  },

});