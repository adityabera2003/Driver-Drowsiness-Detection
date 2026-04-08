const DEFAULT_API_ORIGIN = "https://safedrive-backend-hy2b.onrender.com";
const API_PREFIX = "/api";

type JsonRecord = Record<string, unknown>;

function normalizeApiOrigin(rawValue: string) {
  return rawValue.trim().replace(/\/+$/, "").replace(/\/api$/i, "");
}

function getConfiguredApiOrigin() {
  const configuredValue = process.env.EXPO_PUBLIC_API_BASE_URL?.trim();
  if (configuredValue) {
    return normalizeApiOrigin(configuredValue);
  }

  return DEFAULT_API_ORIGIN;
}

export function getApiBaseUrl() {
  return `${getConfiguredApiOrigin()}${API_PREFIX}`;
}

export function buildApiUrl(path: string) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const requestUrl = `${getApiBaseUrl()}${normalizedPath}`;

  if (__DEV__) {
    console.log("[api] base url:", getApiBaseUrl());
    console.log("[api] request url:", requestUrl);
  }

  return requestUrl;
}

async function parseResponseBody(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";

  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }

  const text = await response.text().catch(() => "");
  return text || null;
}

function extractErrorMessage(payload: unknown, status: number, statusText: string) {
  if (payload && typeof payload === "object") {
    const record = payload as JsonRecord;

    if (typeof record.error === "string" && record.error.trim()) {
      return record.error;
    }

    if (typeof record.message === "string" && record.message.trim()) {
      return record.message;
    }
  }

  if (typeof payload === "string" && payload.trim()) {
    return payload;
  }

  if (status === 404) {
    return "Endpoint not found (404). Check the API base URL and route path.";
  }

  if (status >= 500) {
    return "Server error. Please try again in a moment.";
  }

  return statusText || "Request failed";
}

function describeNetworkError(error: unknown, requestUrl: string) {
  if (error instanceof Error) {
    return `Network request failed for ${requestUrl}: ${error.message}`;
  }

  return `Network request failed for ${requestUrl}`;
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const requestUrl = buildApiUrl(path);

  try {
    const response = await fetch(requestUrl, init);
    const payload = await parseResponseBody(response);

    if (!response.ok) {
      throw new Error(
        `${extractErrorMessage(payload, response.status, response.statusText)} [${response.status}]`,
      );
    }

    return payload as T;
  } catch (error) {
    if (error instanceof Error && /\[\d{3}\]$/.test(error.message)) {
      throw error;
    }

    throw new Error(describeNetworkError(error, requestUrl));
  }
}

export function createJsonHeaders(token?: string) {
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}
