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

      {/* Splash Popup */}
      <Modal visible={visible} transparent animationType="fade">
        <View style={styles.modalContainer}>
          <Animated.View
            style={[
              styles.popup,
              {
                opacity: fadeAnim,
                transform: [{ scale: scaleAnim }],
              },
            ]}
          >
            <Ionicons name="car-sport-outline" size={48} color="#22d3ee" />
            <Text style={styles.popupTitle}>SafeDrive</Text>
            <Text style={styles.popupSubtitle}>Driver Drowsiness Detection</Text>
          </Animated.View>
        </View>
      </Modal>

      {/* Login UI */}
      {!visible && (
        <LinearGradient
          colors={["#020617", "#020617", "#000"]}
          style={styles.container}
        >
          {!showForm ? (
            <View style={styles.card}>
              <Ionicons
                name="person-circle-outline"
                size={70}
                color="#67e8f9"
                style={{ alignSelf: "center", marginBottom: 10 }}
              />
              <Text style={styles.title}>Welcome Driver</Text>
              <Text style={styles.subtitle}>Login to continue</Text>

              <TouchableOpacity
                onPress={handleLoginPress}
                activeOpacity={0.85}
              >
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
              <Text style={styles.title}>Driver Info</Text>

              <TextInput
                placeholder="Full Name"
                placeholderTextColor="#9ca3af"
                style={styles.input}
                value={name}
                onChangeText={setName}
              />

              <TextInput
                placeholder="Age"
                placeholderTextColor="#9ca3af"
                style={styles.input}
                value={age}
                onChangeText={setAge}
                keyboardType="numeric"
              />

              <TextInput
                placeholder="Phone Number"
                placeholderTextColor="#9ca3af"
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                keyboardType="numeric"
                maxLength={10}
              />

              <TouchableOpacity
                onPress={handleSubmit}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.loginBtn}
                >
                  <Text style={styles.loginText}>SUBMIT</Text>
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
    padding: 20,
  },
  modalContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.85)",
  },
  popup: {
    backgroundColor: "#0f172a",
    borderRadius: 20,
    padding: 35,
    alignItems: "center",
    width: 300,
    borderWidth: 1,
    borderColor: "rgba(103,232,249,0.3)",
  },
  popupTitle: {
    color: "#fff",
    fontSize: 28,
    fontWeight: "700",
    marginTop: 10,
  },
  popupSubtitle: {
    color: "#94a3b8",
    marginTop: 5,
    fontSize: 15,
    textAlign: "center",
  },
  card: {
    backgroundColor: "rgba(255,255,255,0.08)",
    borderRadius: 28,
    padding: 28,
    borderWidth: 1,
    borderColor: "rgba(103,232,249,0.35)",
  },
  title: {
    textAlign: "center",
    color: "#fff",
    fontSize: 26,
    fontWeight: "700",
    marginBottom: 8,
  },
  subtitle: {
    textAlign: "center",
    color: "#9ca3af",
    marginBottom: 24,
  },
  input: {
    backgroundColor: "rgba(255,255,255,0.07)",
    borderWidth: 1,
    borderColor: "rgba(103,232,249,0.3)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    color: "#fff",
    marginBottom: 14,
    fontSize: 15,
  },
  loginBtn: {
    height: 55,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },
  loginText: {
    color: "#fff",
    fontWeight: "700",
    fontSize: 16,
  },
});
