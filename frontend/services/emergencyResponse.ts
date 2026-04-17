import { Audio, InterruptionModeAndroid, InterruptionModeIOS } from "expo-av";
import * as Linking from "expo-linking";

import { getStoredUserProfile } from "./auth";

const ALARM_SOUND = require("../assets/audio/drowsiness_alarm.wav");

let activeAlarm: Audio.Sound | null = null;
let loadingAlarmPromise: Promise<Audio.Sound> | null = null;

function normalizePhoneNumber(value: string) {
  return value.replace(/[^0-9]/g, "");
}

async function configureAlarmAudioMode() {
  await Audio.setAudioModeAsync({
    allowsRecordingIOS: false,
    interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
    playThroughEarpieceAndroid: false,
    playsInSilentModeIOS: true,
    shouldDuckAndroid: false,
    staysActiveInBackground: false,
  });
}

async function loadAlarmSound() {
  if (activeAlarm) {
    return activeAlarm;
  }

  if (!loadingAlarmPromise) {
    loadingAlarmPromise = (async () => {
      await configureAlarmAudioMode();
      const { sound } = await Audio.Sound.createAsync(
        ALARM_SOUND,
        {
          isLooping: true,
          isMuted: false,
          progressUpdateIntervalMillis: 250,
          shouldPlay: false,
          volume: 1,
        },
        undefined,
        true,
      );
      activeAlarm = sound;
      return sound;
    })();
  }

  try {
    return await loadingAlarmPromise;
  } finally {
    loadingAlarmPromise = null;
  }
}

export async function playEmergencyAlarm() {
  const sound = await loadAlarmSound();
  const status = await sound.getStatusAsync();

  if (!status.isLoaded) {
    return;
  }

  if (status.isPlaying) {
    return;
  }

  await sound.setPositionAsync(0);
  await sound.playAsync();
}

export async function stopEmergencyAlarm() {
  if (!activeAlarm) {
    return;
  }

  const status = await activeAlarm.getStatusAsync();
  if (!status.isLoaded || !status.isPlaying) {
    return;
  }

  await activeAlarm.stopAsync();
}

export async function unloadEmergencyAlarm() {
  if (!activeAlarm) {
    return;
  }

  try {
    await activeAlarm.unloadAsync();
  } finally {
    activeAlarm = null;
  }
}

export async function getEmergencyContactNumber() {
  const profile = await getStoredUserProfile();
  const emergencyContact = normalizePhoneNumber(profile.emergencyContact);

  if (emergencyContact.length !== 10) {
    return null;
  }

  return emergencyContact;
}

// Mobile platforms do not allow silent background calling from JS. The best
// safe cross-platform behavior is to launch the system phone flow automatically.
export async function launchEmergencyCall() {
  const emergencyContact = await getEmergencyContactNumber();

  if (!emergencyContact) {
    throw new Error("Add a valid emergency contact in Profile before using auto-call.");
  }

  const phoneUrl = `tel:${emergencyContact}`;
  const canOpen = await Linking.canOpenURL(phoneUrl);

  if (!canOpen) {
    throw new Error("This device cannot open the phone dialer.");
  }

  await Linking.openURL(phoneUrl);
}
