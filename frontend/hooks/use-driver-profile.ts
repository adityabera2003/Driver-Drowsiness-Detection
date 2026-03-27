import { useCallback, useEffect, useState } from "react";

import { fetchCurrentUser, getStoredUserProfile } from "../services/auth";

export type DriverProfile = {
  name: string;
  email: string;
  dob: string;
  phone: string;
  emergencyContact: string;
};

function mapProfile(profile: Awaited<ReturnType<typeof getStoredUserProfile>>): DriverProfile {
  return {
    name: profile.name,
    email: profile.email,
    dob: profile.dob,
    phone: profile.phone,
    emergencyContact: profile.emergencyContact,
  };
}

export function useDriverProfile() {
  const [profile, setProfile] = useState<DriverProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    try {
      setLoading(true);
      const storedProfile = await getStoredUserProfile();
      setProfile(mapProfile(storedProfile));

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
      setProfile(mapProfile(storedProfile));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  return {
    profile,
    loading,
    refreshProfile,
    setProfile,
  };
}
