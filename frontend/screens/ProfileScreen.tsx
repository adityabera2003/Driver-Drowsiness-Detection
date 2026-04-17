import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";

import { AppScreen } from "../components/AppScreen";
import { AppCard } from "../components/ui/AppCard";
import { InfoRow } from "../components/ui/InfoRow";
import { ScreenHeader } from "../components/ui/ScreenHeader";
import { DriverProfile, useDriverProfile } from "../hooks/use-driver-profile";
import {
  deleteCurrentUser,
  signOut,
  updateCurrentUser,
  validateProfileInput,
} from "../services/auth";

function formatProfileForm(profile: DriverProfile | null) {
  return {
    name: profile?.name ?? "",
    dob: profile?.dob !== "Not set" ? profile?.dob ?? "" : "",
    phone: profile?.phone !== "Not set" ? profile?.phone ?? "" : "",
    emergency: profile?.emergencyContact !== "Not set" ? profile?.emergencyContact ?? "" : "",
  };
}

export function ProfileScreen() {
  const router = useRouter();
  const { profile, loading, refreshProfile, setProfile } = useDriverProfile();
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [form, setForm] = useState(() => formatProfileForm(null));

  const updateForm = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleDobChange = (text: string) => {
    let cleaned = text.replace(/[^0-9]/g, "");

    if (cleaned.length > 2 && cleaned.length <= 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2)}`;
    } else if (cleaned.length > 4) {
      cleaned = `${cleaned.slice(0, 2)}/${cleaned.slice(2, 4)}/${cleaned.slice(4, 8)}`;
    }

    updateForm("dob", cleaned);
  };

  const handlePhoneChange = (key: "phone" | "emergency", value: string) => {
    updateForm(key, value.replace(/[^0-9]/g, "").slice(0, 10));
  };

  const openEditModal = () => {
    setForm(formatProfileForm(profile));
    setEditModalVisible(true);
  };

  const handleSaveProfile = async () => {
    const error = validateProfileInput({
      name: form.name.trim(),
      dob: form.dob,
      phone: form.phone,
      emergency: form.emergency,
    });

    if (error) {
      Alert.alert("Update failed", error);
      return;
    }

    try {
      setSavingProfile(true);
      const updatedProfile = await updateCurrentUser({
        name: form.name.trim(),
        dob: form.dob,
        phone: form.phone,
        emergency: form.emergency,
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

  return (
    <AppScreen>
      <Modal
        visible={editModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <AppCard style={styles.modalCard}>
            <Text style={styles.cardTitle}>Edit driver profile</Text>

            <TextInput
              placeholder="Full Name"
              placeholderTextColor="#64748b"
              style={styles.input}
              value={form.name}
              onChangeText={(value) => updateForm("name", value)}
            />
            <TextInput
              placeholder="DD/MM/YYYY"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={form.dob}
              onChangeText={handleDobChange}
            />
            <TextInput
              placeholder="Phone Number"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={form.phone}
              onChangeText={(value) => handlePhoneChange("phone", value)}
            />
            <TextInput
              placeholder="Emergency Number"
              placeholderTextColor="#64748b"
              style={styles.input}
              keyboardType="numeric"
              maxLength={10}
              value={form.emergency}
              onChangeText={(value) => handlePhoneChange("emergency", value)}
            />

            <Pressable style={styles.primaryButton} onPress={handleSaveProfile} disabled={savingProfile}>
              <Text style={styles.primaryButtonText}>
                {savingProfile ? "Saving..." : "Save changes"}
              </Text>
            </Pressable>

            <Pressable onPress={() => setEditModalVisible(false)} disabled={savingProfile}>
              <Text style={styles.secondaryText}>Cancel</Text>
            </Pressable>
          </AppCard>
        </View>
      </Modal>

      <ScreenHeader
        eyebrow="Profile"
        title="Driver account"
        subtitle="Manage identity details, emergency contact data, and session access."
      />

      <AppCard>
        <Text style={styles.cardTitle}>Driver Details</Text>
        {loading && !profile ? (
          <ActivityIndicator color="#38bdf8" />
        ) : (
          <View style={styles.stack}>
            <InfoRow label="Name" value={profile?.name ?? "Driver"} valueTone="accent" />
            <InfoRow label="Email" value={profile?.email ?? "Not set"} />
            <InfoRow label="Date of birth" value={profile?.dob ?? "Not set"} />
            <InfoRow label="Phone" value={profile?.phone ?? "Not set"} />
            <InfoRow
              label="Emergency contact"
              value={profile?.emergencyContact ?? "Not set"}
              valueTone="warning"
            />
            <Text style={styles.helpText}>
              Monitoring alerts will use this emergency number for the in-app call flow.
            </Text>
          </View>
        )}
      </AppCard>

      <AppCard>
        <Text style={styles.cardTitle}>Account Actions</Text>
        <View style={styles.actionStack}>
          <Pressable style={styles.primaryButton} onPress={openEditModal}>
            <Text style={styles.primaryButtonText}>Edit Profile</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => void refreshProfile()}>
            <Text style={styles.secondaryButtonText}>Refresh Details</Text>
          </Pressable>
          <Pressable style={styles.dangerButton} onPress={handleLogout}>
            <Text style={styles.dangerButtonText}>Logout</Text>
          </Pressable>
          <Pressable
            style={[styles.dangerGhostButton, deletingAccount ? styles.disabledButton : null]}
            onPress={handleDeleteAccount}
            disabled={deletingAccount}
          >
            <Text style={styles.dangerGhostText}>
              {deletingAccount ? "Deleting..." : "Delete Account"}
            </Text>
          </Pressable>
        </View>
      </AppCard>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(2, 6, 23, 0.78)",
  },
  modalCard: {
    gap: 12,
  },
  cardTitle: {
    color: "#f8fafc",
    fontSize: 18,
    fontWeight: "700",
    marginBottom: 4,
  },
  stack: {
    gap: 14,
  },
  helpText: {
    color: "#cbd5e1",
    fontSize: 13,
    lineHeight: 18,
  },
  actionStack: {
    gap: 12,
  },
  input: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    paddingHorizontal: 14,
    paddingVertical: 14,
    color: "#f8fafc",
  },
  primaryButton: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#38bdf8",
  },
  primaryButtonText: {
    color: "#082f49",
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryButton: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(30, 41, 59, 0.92)",
  },
  secondaryButtonText: {
    color: "#e2e8f0",
    fontSize: 15,
    fontWeight: "700",
  },
  dangerButton: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f97316",
  },
  dangerButtonText: {
    color: "#fff7ed",
    fontSize: 15,
    fontWeight: "700",
  },
  dangerGhostButton: {
    height: 52,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "rgba(251, 113, 133, 0.3)",
    backgroundColor: "rgba(127, 29, 29, 0.18)",
  },
  dangerGhostText: {
    color: "#fda4af",
    fontSize: 15,
    fontWeight: "700",
  },
  disabledButton: {
    opacity: 0.6,
  },
  secondaryText: {
    color: "#94a3b8",
    textAlign: "center",
    fontSize: 14,
    marginTop: 2,
  },
});
