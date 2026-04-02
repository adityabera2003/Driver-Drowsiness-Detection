import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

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

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[0-9]{10}$/;
const DOB_REGEX =
  /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[0-2])\/(19|20)\d\d$/;
const DEFAULT_API_BASE_URL = "https://safedrive-backend-hy2b.onrender.com/api";

export function validateLoginInput({
  email,
  password,
}: LoginInput): string | null {
  if (!email || !password) {
    return "Fill all fields";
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

function getApiBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (configuredUrl) {
    return configuredUrl.replace(/\/$/, "");
  }

  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as typeof Constants & {
      manifest2?: {
        extra?: {
          expoClient?: {
            hostUri?: string;
          };
        };
      };
    }).manifest2?.extra?.expoClient?.hostUri;

  if (hostUri) {
    const host = hostUri.split(":")[0];
    return `http://${host}:5000/api`;
  }

  return DEFAULT_API_BASE_URL;
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data
        ? String(data.error)
        : "Request failed";
    throw new Error(message);
  }

  return data as T;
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
  const response = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      password,
    }),
  });

  const payload = await parseApiResponse<AuthApiResponse>(response);
  await persistSession(payload);
}

export async function signUp(input: RegisterInput) {
  const response = await fetch(`${getApiBaseUrl()}/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: input.name,
      dob: input.dob,
      phone: input.phone,
      email: input.email,
      emergency: input.emergency,
      password: input.password,
    }),
  });

  const payload = await parseApiResponse<AuthApiResponse>(response);
  await persistSession(payload);
}

export async function fetchCurrentUser() {
  const token = await getStoredToken();
  if (!token) {
    throw new Error("Authentication token not found");
  }

  const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const payload = await parseApiResponse<{ user: UserProfile }>(response);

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

  const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      name: input.name,
      dob: input.dob,
      phone: input.phone,
      emergency: input.emergency,
    }),
  });

  const payload = await parseApiResponse<{ message: string; user: UserProfile }>(response);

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

  const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  await parseApiResponse<{ message: string }>(response);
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
