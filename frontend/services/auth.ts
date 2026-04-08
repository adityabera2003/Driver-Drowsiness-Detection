import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiRequest, createJsonHeaders } from "./api";
const STORAGE_KEYS = {
  loggedIn: "userLoggedIn",
  identifier: "userIdentifier",
  name: "userName",
  token: "authToken",
  dob: "userDob",
  phone: "userPhone",
  emergencyContact: "userEmergencyContact",
};

export type LoginInput = {
  email: string;
  password: string;
};

export type RegisterInput = {
  name: string;
  dob: string;
  phone: string;
  email: string;
  emergency: string;
  password: string;
  agree: boolean;
};

export type UserProfile = {
  id: number;
  name: string;
  dob: string | null;
  phone: string | null;
  email: string;
  emergency_contact: string | null;
  created_at: string;
  updated_at: string;
};

export type UpdateProfileInput = {
  name: string;
  dob: string;
  phone: string;
  emergency: string;
};

type AuthApiResponse = {
  message: string;
  token: string;
  user: UserProfile;
};

type ForgotPasswordResponse = {
  message: string;
  debug: boolean;
  otp?: string;
  expires_in_minutes: number;
};

type VerifyOtpResponse = {
  message: string;
  reset_window_minutes: number;
};

type ResetPasswordResponse = {
  message: string;
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9]{10}$/;
const DOB_REGEX =
  /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/(19|20)\d\d$/;
export function validateLoginInput({
  email,
  password,
}: LoginInput): string | null {
  const emailError = validateEmailInput(email);
  if (emailError) {
    return !password ? "Fill all fields" : emailError;
  }

  if (!password) {
    return "Fill all fields";
  }

  return null;
}

export function validateEmailInput(email: string): string | null {
  if (!email) {
    return "Email is required";
  }

  if (!EMAIL_REGEX.test(email)) {
    return "Enter a valid email";
  }

  return null;
}

export function validateRegisterInput(input: RegisterInput): string | null {
  if (
    !input.name ||
    !input.dob ||
    !input.phone ||
    !input.email ||
    !input.emergency ||
    !input.password
  ) {
    return "Fill all fields";
  }

  if (!DOB_REGEX.test(input.dob)) {
    return "Enter DOB in DD/MM/YYYY format";
  }

  if (!PHONE_REGEX.test(input.phone)) {
    return "Phone must be 10 digits";
  }

  if (!PHONE_REGEX.test(input.emergency)) {
    return "Emergency contact must be 10 digits";
  }

  if (input.phone === input.emergency) {
    return "Emergency number cannot be same as your number";
  }

  if (!EMAIL_REGEX.test(input.email)) {
    return "Enter a valid email";
  }

  if (input.password.length < 8) {
    return "Password must be at least 8 characters";
  }

  if (!input.agree) {
    return "Accept Terms & Conditions";
  }

  return null;
}

export function validateProfileInput(input: UpdateProfileInput): string | null {
  if (!input.name || !input.dob || !input.phone || !input.emergency) {
    return "Fill all fields";
  }

  if (!DOB_REGEX.test(input.dob)) {
    return "Enter DOB in DD/MM/YYYY format";
  }

  if (!PHONE_REGEX.test(input.phone)) {
    return "Phone must be 10 digits";
  }

  if (!PHONE_REGEX.test(input.emergency)) {
    return "Emergency contact must be 10 digits";
  }

  if (input.phone === input.emergency) {
    return "Emergency number cannot be same as your number";
  }

  return null;
}

async function persistSession(payload: AuthApiResponse) {
  await AsyncStorage.multiSet([
    [STORAGE_KEYS.loggedIn, "true"],
    [STORAGE_KEYS.identifier, payload.user.email],
    [STORAGE_KEYS.name, payload.user.name],
    [STORAGE_KEYS.token, payload.token],
    [STORAGE_KEYS.dob, payload.user.dob ?? ""],
    [STORAGE_KEYS.phone, payload.user.phone ?? ""],
    [STORAGE_KEYS.emergencyContact, payload.user.emergency_contact ?? ""],
  ]);
}

async function getStoredToken() {
  return AsyncStorage.getItem(STORAGE_KEYS.token);
}

export async function signIn({ email, password }: LoginInput) {
  const payload = await apiRequest<AuthApiResponse>("/auth/login", {
    method: "POST",
    headers: createJsonHeaders(),
    body: JSON.stringify({
      email,
      password,
    }),
  });
  await persistSession(payload);
}

export async function requestPasswordReset(email: string) {
  return apiRequest<ForgotPasswordResponse>("/auth/forgot-password", {
    method: "POST",
    headers: createJsonHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
    }),
  });
}

export async function verifyPasswordResetOtp(email: string, otp: string) {
  return apiRequest<VerifyOtpResponse>("/auth/verify-otp", {
    method: "POST",
    headers: createJsonHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      otp: otp.trim(),
    }),
  });
}

export async function resetPassword(email: string, password: string) {
  return apiRequest<ResetPasswordResponse>("/auth/reset-password", {
    method: "POST",
    headers: createJsonHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
    }),
  });
}

export async function signUp(input: RegisterInput) {
  const payload = await apiRequest<AuthApiResponse>("/auth/register", {
    method: "POST",
    headers: createJsonHeaders(),
    body: JSON.stringify({
      name: input.name,
      dob: input.dob,
      phone: input.phone,
      email: input.email,
      emergency: input.emergency,
      password: input.password,
    }),
  });
  await persistSession(payload);
}

export async function fetchCurrentUser() {
  const token = await getStoredToken();
  if (!token) {
    throw new Error("Authentication token not found");
  }

  const payload = await apiRequest<{ user: UserProfile }>("/auth/me", {
    headers: createJsonHeaders(token),
  });

  await AsyncStorage.multiSet([
    [STORAGE_KEYS.identifier, payload.user.email],
    [STORAGE_KEYS.name, payload.user.name],
    [STORAGE_KEYS.dob, payload.user.dob ?? ""],
    [STORAGE_KEYS.phone, payload.user.phone ?? ""],
    [STORAGE_KEYS.emergencyContact, payload.user.emergency_contact ?? ""],
  ]);

  return payload.user;
}

export async function updateCurrentUser(input: UpdateProfileInput) {
  const token = await getStoredToken();
  if (!token) {
    throw new Error("Authentication token not found");
  }

  const payload = await apiRequest<{ message: string; user: UserProfile }>("/auth/me", {
    method: "PUT",
    headers: createJsonHeaders(token),
    body: JSON.stringify({
      name: input.name,
      dob: input.dob,
      phone: input.phone,
      emergency: input.emergency,
    }),
  });

  await AsyncStorage.multiSet([
    [STORAGE_KEYS.name, payload.user.name],
    [STORAGE_KEYS.dob, payload.user.dob ?? ""],
    [STORAGE_KEYS.phone, payload.user.phone ?? ""],
    [STORAGE_KEYS.emergencyContact, payload.user.emergency_contact ?? ""],
  ]);

  return payload.user;
}

export async function deleteCurrentUser() {
  const token = await getStoredToken();
  if (!token) {
    throw new Error("Authentication token not found");
  }

  await apiRequest<{ message: string }>("/auth/me", {
    method: "DELETE",
    headers: createJsonHeaders(token),
  });
  await signOut();
}

export async function getStoredUserProfile() {
  const entries = await AsyncStorage.multiGet([
    STORAGE_KEYS.name,
    STORAGE_KEYS.identifier,
    STORAGE_KEYS.dob,
    STORAGE_KEYS.phone,
    STORAGE_KEYS.emergencyContact,
  ]);
  const values = Object.fromEntries(entries);

  return {
    name: values[STORAGE_KEYS.name] || "Driver",
    email: values[STORAGE_KEYS.identifier] || "",
    dob: values[STORAGE_KEYS.dob] || "Not set",
    phone: values[STORAGE_KEYS.phone] || "Not set",
    emergencyContact: values[STORAGE_KEYS.emergencyContact] || "Not set",
  };
}

export async function isAuthenticated() {
  const [loggedIn, token] = await AsyncStorage.multiGet([
    STORAGE_KEYS.loggedIn,
    STORAGE_KEYS.token,
  ]);

  return loggedIn[1] === "true" && Boolean(token[1]);
}

export async function signOut() {
  await AsyncStorage.multiRemove(Object.values(STORAGE_KEYS));
}
