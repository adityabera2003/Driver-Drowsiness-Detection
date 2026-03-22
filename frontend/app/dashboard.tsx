import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Stack, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";

import {
  deleteCurrentUser,
  fetchCurrentUser,
  getStoredUserProfile,
  signOut,
  updateCurrentUser,
  validateProfileInput,
} from "@/services/auth";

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
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDob, setFormDob] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmergency, setFormEmergency] = useState("");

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

  const handleDobChange = (text: string) => {
    let cleaned = text.replace(/[^0-9]/g, "");

    if (cleaned.length > 2 && cleaned.length <= 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
    } else if (cleaned.length > 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4, 8)}`;
    }

    setFormDob(cleaned);
  };

  const handlePhoneChange = (value: string, setter: (next: string) => void) => {
    setter(value.replace(/[^0-9]/g, "").slice(0, 10));
  };

  const openEditModal = () => {
    setFormName(profile?.name ?? "");
    setFormDob(profile?.dob && profile.dob !== "Not set" ? profile.dob : "");
    setFormPhone(profile?.phone && profile.phone !== "Not set" ? profile.phone : "");
    setFormEmergency(
      profile?.emergencyContact && profile.emergencyContact !== "Not set"
        ? profile.emergencyContact
        : "",
    );
    setEditModalVisible(true);
  };

  const handleSaveProfile = async () => {
    const error = validateProfileInput({
      name: formName.trim(),
      dob: formDob,
      phone: formPhone,
      emergency: formEmergency,
    });

    if (error) {
      Alert.alert("Update failed", error);
      return;
    }

    try {
      setSavingProfile(true);
      const updatedProfile = await updateCurrentUser({
        name: formName.trim(),
        dob: formDob,
        phone: formPhone,
        emergency: formEmergency,
      });

      setProfile({
        name: updatedProfile.name,
        email: updatedProfile.email,
        dob: updatedProfile.dob ?? "Not set",
        phone: updatedProfile.phone ?? "Not set",
        emergencyContact: updatedProfile.emergency_contact ?? "Not set",
      });
      setEditModalVisible(false);
    } catch (requestError) {
      Alert.alert(
        "Update failed",
        requestError instanceof Error ? requestError.message : "Unable to update profile",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogout = () => {
    Alert.alert("Log out", "Do you want to log out from this account?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log out",
        style: "destructive",
        onPress: async () => {
          await signOut();
          router.replace("/login");
        },
      },
    ]);
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      "Delete account",
      "This will permanently remove the driver account from the system.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              setDeletingAccount(true);
              await deleteCurrentUser();
              router.replace("/register");
            } catch (requestError) {
              Alert.alert(
                "Delete failed",
                requestError instanceof Error ? requestError.message : "Unable to delete account",
              );
            } finally {
              setDeletingAccount(false);
            }
          },
        },
      ],
    );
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
        <Modal
          visible={editModalVisible}
          transparent
          animationType="slide"
          onRequestClose={() => setEditModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Edit Driver Profile</Text>

              <TextInput
                placeholder="Full Name"
                placeholderTextColor="#64748b"
                style={styles.input}
                value={formName}
                onChangeText={setFormName}
              />

              <TextInput
                placeholder="DD/MM/YYYY"
                placeholderTextColor="#64748b"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={formDob}
                onChangeText={handleDobChange}
              />

              <TextInput
                placeholder="Phone Number"
                placeholderTextColor="#64748b"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={formPhone}
                onChangeText={(text) => handlePhoneChange(text, setFormPhone)}
              />

              <TextInput
                placeholder="Emergency Number"
                placeholderTextColor="#64748b"
                style={styles.input}
                keyboardType="numeric"
                maxLength={10}
                value={formEmergency}
                onChangeText={(text) => handlePhoneChange(text, setFormEmergency)}
              />

              <TouchableOpacity onPress={handleSaveProfile} disabled={savingProfile}>
                <LinearGradient colors={["#22d3ee", "#2563eb"]} style={styles.saveButton}>
                  <Text style={styles.saveButtonText}>
                    {savingProfile ? "SAVING..." : "SAVE PROFILE"}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setEditModalVisible(false)}
                disabled={savingProfile}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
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
        </ScrollView>

        <View style={styles.bottomProfileBar}>
          <View style={styles.profileIdentity}>
            <View style={styles.avatarCircle}>
              <Ionicons name="person-outline" size={20} color="#22d3ee" />
            </View>
            <View style={styles.profileTextWrap}>
              <Text style={styles.profileName}>{profile?.name ?? "Driver"}</Text>
              <Text style={styles.profileEmail}>{profile?.email ?? "Not set"}</Text>
            </View>
          </View>

          <View style={styles.profileActions}>
            <TouchableOpacity style={styles.iconAction} onPress={openEditModal}>
              <Ionicons name="create-outline" size={18} color="#e2e8f0" />
              <Text style={styles.iconActionText}>Edit</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconAction}
              onPress={handleDeleteAccount}
              disabled={deletingAccount}
            >
              <Ionicons name="trash-outline" size={18} color="#f87171" />
              <Text style={[styles.iconActionText, styles.deleteText]}>
                {deletingAccount ? "Deleting" : "Delete"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.iconAction} onPress={handleLogout}>
              <Ionicons name="log-out-outline" size={18} color="#fbbf24" />
              <Text style={[styles.iconActionText, styles.logoutText]}>Logout</Text>
            </TouchableOpacity>
          </View>
        </View>
      </LinearGradient>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 25,
    paddingTop: 25,
    paddingBottom: 16,
  },
  content: {
    paddingBottom: 24,
  },
  title: {
    color: "#ffffff",
    fontSize: 30,
    fontWeight: "300",
    letterSpacing: 2,
    textAlign: "center",
    marginBottom: 40,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(2,6,23,0.86)",
  },
  modalCard: {
    backgroundColor: "#0f172a",
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.15)",
  },
  modalTitle: {
    color: "#e2e8f0",
    fontSize: 22,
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
  saveButton: {
    height: 52,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 8,
  },
  saveButtonText: {
    color: "#fff",
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  cancelButton: {
    marginTop: 14,
  },
  cancelButtonText: {
    color: "#94a3b8",
    textAlign: "center",
    fontSize: 15,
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
  bottomProfileBar: {
    backgroundColor: "rgba(15,23,42,0.96)",
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderWidth: 1,
    borderColor: "rgba(148,163,184,0.16)",
    gap: 16,
  },
  profileIdentity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatarCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(34,211,238,0.08)",
    borderWidth: 1,
    borderColor: "rgba(34,211,238,0.35)",
  },
  profileTextWrap: {
    flex: 1,
  },
  profileName: {
    color: "#f8fafc",
    fontSize: 16,
    fontWeight: "700",
  },
  profileEmail: {
    color: "#94a3b8",
    fontSize: 13,
    marginTop: 2,
  },
  profileActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  iconAction: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 16,
    paddingVertical: 12,
    gap: 6,
  },
  iconActionText: {
    color: "#e2e8f0",
    fontSize: 13,
    fontWeight: "600",
  },
  deleteText: {
    color: "#f87171",
  },
  logoutText: {
    color: "#fbbf24",
  },
});
