import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View, StyleSheet } from "react-native";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import { fetchCurrentUser, getStoredUserProfile } from "@/services/auth";

type DriverProfile = {
  name: string;
  email: string;
  dob: string;
  phone: string;
  emergencyContact: string;
};

export default function Dashboard() {
  const router = useRouter();

  const [cameraReady, setCameraReady] = useState(false);
  const [modelLoaded, setModelLoaded] = useState(false);
  const [alertsToday] = useState(0);
  const [safeTime] = useState(0);
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);

  useEffect(() => {
    initializeSystem();
    loadProfile();
  }, []);

  const initializeSystem = async () => {
    setTimeout(() => {
      setCameraReady(true);
    }, 1000);

    setTimeout(() => {
      setModelLoaded(true);
    }, 2000);
  };

  const loadProfile = async () => {
    try {
      setLoadingProfile(true);
      const storedProfile = await getStoredUserProfile();
      setProfile(storedProfile);

      const latestProfile = await fetchCurrentUser();
      setProfile({
        name: latestProfile.name,
        email: latestProfile.email,
        dob: latestProfile.dob ?? "Not set",
        phone: latestProfile.phone ?? "Not set",
        emergencyContact: latestProfile.emergency_contact ?? "Not set",
      });
    } catch {
      const storedProfile = await getStoredUserProfile();
      setProfile(storedProfile);
    } finally {
      setLoadingProfile(false);
    }
  };

  const startMonitoring = () => {
    if (!cameraReady || !modelLoaded) {
      alert("System not ready");
      return;
    }

    router.push("/monitoring");
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />

      <LinearGradient
        colors={["#000000", "#020617", "#020617"]}
        style={styles.container}
      >
        <Text style={styles.title}>Driver Monitoring</Text>

        <TouchableOpacity onPress={startMonitoring} activeOpacity={0.85}>
          <LinearGradient
            colors={["#22d3ee", "#2563eb"]}
            style={styles.monitorButton}
          >
            <Ionicons
              name="play-circle-outline"
              size={26}
              color="white"
            />
            <Text style={styles.monitorText}>START MONITORING</Text>
          </LinearGradient>
        </TouchableOpacity>

        <View style={styles.glassCard}>
          <Text style={styles.sectionTitle}>DRIVER PROFILE</Text>

          {loadingProfile && !profile ? (
            <ActivityIndicator color="#22d3ee" />
          ) : (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.label}>Name</Text>
                <Text style={styles.value}>{profile?.name ?? "Driver"}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.label}>Email</Text>
                <Text style={styles.value}>{profile?.email ?? "Not set"}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.label}>DOB</Text>
                <Text style={styles.value}>{profile?.dob ?? "Not set"}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.label}>Phone</Text>
                <Text style={styles.value}>{profile?.phone ?? "Not set"}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.label}>Emergency</Text>
                <Text style={styles.value}>{profile?.emergencyContact ?? "Not set"}</Text>
              </View>
            </>
          )}
        </View>

        <View style={styles.glassCard}>
          <Text style={styles.sectionTitle}>SYSTEM STATUS</Text>

          <View style={styles.statusRow}>
            <Ionicons name="camera-outline" size={22} color="#22d3ee" />
            <Text style={styles.statusText}>
              Camera : {cameraReady ? "READY" : "INITIALIZING"}
            </Text>
          </View>

          <View style={styles.statusRow}>
            <Ionicons name="hardware-chip-outline" size={22} color="#22d3ee" />
            <Text style={styles.statusText}>
              AI Model : {modelLoaded ? "LOADED" : "LOADING"}
            </Text>
          </View>
        </View>

        <View style={styles.glassCard}>
          <Text style={styles.sectionTitle}>DRIVING SUMMARY</Text>

          <View style={styles.summaryRow}>
            <Text style={styles.label}>Alerts Today</Text>
            <Text style={styles.value}>{alertsToday}</Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.label}>Safe Driving Time</Text>
            <Text style={styles.value}>{safeTime} min</Text>
          </View>
        </View>
      </LinearGradient>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 25,
    justifyContent: "center",
  },
  title: {
    color: "#ffffff",
    fontSize: 30,
    fontWeight: "300",
    letterSpacing: 2,
    textAlign: "center",
    marginBottom: 40,
  },
  monitorButton: {
    height: 70,
    borderRadius: 35,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 35,
    shadowColor: "#22d3ee",
    shadowOpacity: 0.7,
    shadowRadius: 10,
    elevation: 10,
  },
  monitorText: {
    color: "white",
    fontSize: 16,
    marginLeft: 10,
    fontWeight: "600",
    letterSpacing: 1,
  },
  glassCard: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: 18,
    padding: 22,
    marginBottom: 22,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
  },
  sectionTitle: {
    color: "#94a3b8",
    fontSize: 13,
    letterSpacing: 1.5,
    marginBottom: 15,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  statusText: {
    color: "#e2e8f0",
    marginLeft: 12,
    fontSize: 15,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 16,
    marginBottom: 12,
  },
  label: {
    color: "#94a3b8",
    fontSize: 14,
  },
  value: {
    color: "#22d3ee",
    fontSize: 16,
    fontWeight: "600",
    flexShrink: 1,
    textAlign: "right",
  },
});
