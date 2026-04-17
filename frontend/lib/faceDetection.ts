import type { Frame } from "react-native-vision-camera";
import type { Face } from "react-native-vision-camera-face-detector";

export const FACE_CONFIDENCE_THRESHOLD = 0.6;

export type FaceFailureReason =
  | "low_confidence"
  | "no_detection"
  | "runtime_error"
  | "unavailable";

export type NormalizedPoint = {
  x: number;
  y: number;
};

export type NormalizedRect = {
  height: number;
  width: number;
  x: number;
  y: number;
};

export type FaceLandmarks = {
  leftEye: NormalizedPoint;
  mouth: NormalizedPoint;
  rightEye: NormalizedPoint;
};

export type DetectedFace = {
  boundingBox: NormalizedRect;
  confidence: number;
  landmarks: FaceLandmarks;
};

export type FaceDetectionResult =
  | {
      face: DetectedFace;
      ok: true;
    }
  | {
      confidence: number;
      error?: string;
      ok: false;
      reason: FaceFailureReason;
    };

export type VisionCameraFaceDetectorWorklet = (frame: Frame) => Face[];

function clamp01(value: number) {
  "worklet";

  return Math.min(1, Math.max(0, value));
}

function normalizePoint(point: Partial<NormalizedPoint> | null | undefined) {
  "worklet";

  if (typeof point?.x !== "number" || typeof point?.y !== "number") {
    return null;
  }

  return {
    x: clamp01(point.x),
    y: clamp01(point.y),
  };
}

function normalizeRect(rect: Partial<NormalizedRect> | null | undefined) {
  "worklet";

  if (
    typeof rect?.x !== "number" ||
    typeof rect?.y !== "number" ||
    typeof rect?.width !== "number" ||
    typeof rect?.height !== "number"
  ) {
    return null;
  }

  const x = clamp01(rect.x);
  const y = clamp01(rect.y);
  const width = clamp01(rect.width);
  const height = clamp01(rect.height);

  if (width <= 0 || height <= 0) {
    return null;
  }

  return {
    height: Math.min(height, 1 - y),
    width: Math.min(width, 1 - x),
    x,
    y,
  };
}

function normalizeLandmarks(landmarks: Face["landmarks"]): FaceLandmarks | null {
  "worklet";

  const leftEye = normalizePoint(landmarks?.LEFT_EYE);
  const rightEye = normalizePoint(landmarks?.RIGHT_EYE);

  // The plugin exposes mouth corner and bottom landmarks but not a direct center,
  // so we approximate a center point from the available mouth anchors.
  const mouthLeft = normalizePoint(landmarks?.MOUTH_LEFT);
  const mouthRight = normalizePoint(landmarks?.MOUTH_RIGHT);
  const mouthBottom = normalizePoint(landmarks?.MOUTH_BOTTOM);

  const mouth =
    mouthLeft && mouthRight && mouthBottom
      ? {
          x: clamp01((mouthLeft.x + mouthRight.x + mouthBottom.x) / 3),
          y: clamp01((mouthLeft.y + mouthRight.y + mouthBottom.y) / 3),
        }
      : null;

  if (!leftEye || !rightEye || !mouth) {
    return null;
  }

  return {
    leftEye,
    mouth,
    rightEye,
  };
}

function normalizeBounds(
  frame: Frame,
  bounds: Face["bounds"] | null | undefined,
) {
  "worklet";

  if (
    typeof bounds?.x !== "number" ||
    typeof bounds?.y !== "number" ||
    typeof bounds?.width !== "number" ||
    typeof bounds?.height !== "number"
  ) {
    return null;
  }

  return normalizeRect({
    height: bounds.height / frame.height,
    width: bounds.width / frame.width,
    x: bounds.x / frame.width,
    y: bounds.y / frame.height,
  });
}

function pickPrimaryFace(faces: Face[]) {
  "worklet";

  if (faces.length === 0) {
    return null;
  }

  let bestFace = faces[0];
  let bestArea = Math.max(0, bestFace.bounds.width) * Math.max(0, bestFace.bounds.height);

  for (let index = 1; index < faces.length; index += 1) {
    const candidate = faces[index];
    const area = Math.max(0, candidate.bounds.width) * Math.max(0, candidate.bounds.height);

    if (area > bestArea) {
      bestFace = candidate;
      bestArea = area;
    }
  }

  return bestFace;
}

// The installed Vision Camera plugin is MLKit-backed rather than MediaPipe-backed,
// but this adapter keeps the rest of the app on a detector-agnostic face contract.
export function detectPrimaryFace(
  frame: Frame,
  detectFaces: VisionCameraFaceDetectorWorklet | null,
  minimumConfidence = FACE_CONFIDENCE_THRESHOLD,
): FaceDetectionResult {
  "worklet";

  if (!detectFaces) {
    return {
      confidence: 0,
      ok: false,
      reason: "unavailable",
    };
  }

  try {
    const faces = detectFaces(frame);
    const rawFace = pickPrimaryFace(faces);

    if (!rawFace) {
      return {
        confidence: 0,
        ok: false,
        reason: "no_detection",
      };
    }

    // MLKit face detector does not expose a direct face confidence score here.
    // We treat a face with the required landmarks as a confident detection.
    const confidence = 1;
    const boundingBox = normalizeBounds(frame, rawFace.bounds);
    const landmarks = normalizeLandmarks(rawFace.landmarks);

    if (!boundingBox || !landmarks) {
      return {
        confidence,
        ok: false,
        reason: "no_detection",
      };
    }

    if (confidence < minimumConfidence) {
      return {
        confidence,
        ok: false,
        reason: "low_confidence",
      };
    }

    return {
      face: {
        boundingBox,
        confidence,
        landmarks,
      },
      ok: true,
    };
  } catch (error) {
    return {
      confidence: 0,
      error: String(error),
      ok: false,
      reason: "runtime_error",
    };
  }
}
