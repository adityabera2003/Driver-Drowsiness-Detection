<<<<<<< HEAD
import { Redirect } from "expo-router";

export default function IndexScreen() {
  return <Redirect href="/login" />;
}
=======
import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Animated,
  TouchableOpacity,
  TextInput,
  Switch,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";

export default function Login() {
  const router = useRouter();

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.8)).current;

  const [visible, setVisible] = useState(true);
  const [mode, setMode] = useState<"none" | "login" | "register">("none");

  // LOGIN
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // REGISTER
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [phone, setPhone] = useState("");
  const [emergency, setEmergency] = useState("");
  const [agree, setAgree] = useState(false);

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
  }, []);

  // ✅ AUTO LOGIN
  useEffect(() => {
    const checkLogin = async () => {
      const loggedIn = await AsyncStorage.getItem("userLoggedIn");
      if (loggedIn === "true") {
        router.replace("/home");
      }
    };
    checkLogin();
  }, []);

  /* ---------------- HANDLERS ---------------- */

  const handleLoginSubmit = async () => {
    if (!email || !password) {
      alert("Fill all fields");
      return;
    }

    const isPhone = /^[0-9]{10}$/.test(email);
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    if (!isPhone && !isEmail) {
      alert("Enter valid Email or 10-digit Phone Number");
      return;
    }

    await AsyncStorage.setItem("userLoggedIn", "true");
    await AsyncStorage.setItem("userIdentifier", email);

    router.replace("/home");
  };

  const handleRegisterSubmit = async () => {
    const dobRegex =
      /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/(19|20)\d\d$/;

    if (!name || !dob || !phone || !email || !emergency) {
      alert("Fill all fields");
      return;
    }

    if (!dobRegex.test(dob)) {
      alert("Enter DOB in DD/MM/YYYY format");
      return;
    }

    if (phone.length !== 10) {
      alert("Phone must be 10 digits");
      return;
    }

    if (emergency.length !== 10) {
      alert("Emergency contact must be 10 digits");
      return;
    }

    if (phone === emergency) {
      alert("Emergency number cannot be same as your number");
      return;
    }

    if (!agree) {
      alert("Accept Terms & Conditions");
      return;
    }

    await AsyncStorage.setItem("userLoggedIn", "true");
    await AsyncStorage.setItem("userName", name);
    await AsyncStorage.setItem("userIdentifier", email);

    router.replace("/home");
  };

  /* ---------------- UI ---------------- */

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      {/* SPLASH */}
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
          colors={["#020617", "#030712", "#000"]}
          style={styles.container}
        >
          <View style={styles.glowCircle} />

          {/* HOME OPTIONS */}
          {mode === "none" && (
            <View style={styles.card}>
              <Text style={styles.title}>Welcome Driver</Text>

              <TouchableOpacity onPress={() => setMode("login")}>
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.btn}
                >
                  <Text style={styles.btnText}>LOGIN</Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setMode("register")}>
                <LinearGradient
                  colors={["#0ea5e9", "#1e40af"]}
                  style={[styles.btn, { marginTop: 12 }]}
                >
                  <Text style={styles.btnText}>REGISTER</Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => router.replace("/home")}
                style={{ marginTop: 20 }}
              >
                <Text style={styles.guestText}>Enter as Guest</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* LOGIN */}
          {mode === "login" && (
            <View style={styles.card}>
              <Text style={styles.title}>Driver Login</Text>

              <TextInput
                placeholder="Email / Phone"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={email}
                onChangeText={(text) => {
                  if (/^[0-9]*$/.test(text)) {
                    const cleaned = text.replace(/[^0-9]/g, "").slice(0, 10);
                    setEmail(cleaned);
                  } else {
                    setEmail(text);
                  }
                }}
              />

              <TextInput
                placeholder="Password"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
              />

              <TouchableOpacity onPress={handleLoginSubmit}>
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.btn}
                >
                  <Text style={styles.btnText}>ENTER SYSTEM</Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          )}

          {/* REGISTER */}
          {mode === "register" && (
            <View style={styles.card}>
              <Text style={styles.title}>Driver Registration</Text>

              <TextInput
                placeholder="Full Name"
                style={styles.input}
                onChangeText={setName}
              />

              <TextInput
                placeholder="DD/MM/YYYY"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={dob}
                onChangeText={(text) => {
                  let cleaned = text.replace(/[^0-9]/g, "");

                  if (cleaned.length > 2 && cleaned.length <= 4)
                    cleaned = cleaned.slice(0, 2) + "/" + cleaned.slice(2);
                  else if (cleaned.length > 4)
                    cleaned =
                      cleaned.slice(0, 2) +
                      "/" +
                      cleaned.slice(2, 4) +
                      "/" +
                      cleaned.slice(4, 8);

                  setDob(cleaned);
                }}
              />

              <TextInput
                placeholder="Phone Number"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={phone}
                onChangeText={(text) => {
                  const cleaned = text.replace(/[^0-9]/g, "");
                  setPhone(cleaned);
                }}
              />

              <TextInput
                placeholder="Email"
                style={styles.input}
                onChangeText={setEmail}
              />

              <TextInput
                placeholder="Emergency Number"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={emergency}
                onChangeText={(text) => {
                  const cleaned = text.replace(/[^0-9]/g, "");
                  setEmergency(cleaned);
                }}
              />

              <View style={styles.switchRow}>
                <Switch value={agree} onValueChange={setAgree} />
                <Text style={styles.switchText}>
                  Accept Terms & Conditions
                </Text>
              </View>

              <TouchableOpacity onPress={handleRegisterSubmit}>
                <LinearGradient
                  colors={["#22d3ee", "#2563eb"]}
                  style={styles.btn}
                >
                  <Text style={styles.btnText}>
                    REGISTER & ENTER
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          )}
        </LinearGradient>
      )}
    </>
  );
}

/* ---------------- STYLES ---------------- */

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", padding: 24 },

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
    backgroundColor: "rgba(15,23,42,0.7)",
    borderRadius: 28,
    padding: 25,
  },

  title: {
    color: "#22d3ee",
    fontSize: 24,
    textAlign: "center",
    marginBottom: 20,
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
  },

  guestText: {
    color: "#22d3ee",
    textAlign: "center",
    textDecorationLine: "underline",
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
});
>>>>>>> 32e4a63ffff5b93534e86cb78b5b0ae424d44266
