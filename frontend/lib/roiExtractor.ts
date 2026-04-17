import type { Frame } from "react-native-vision-camera";

import type { DetectedFace } from "./faceDetection";

export const ROI_MODEL_INPUT_WIDTH = 145;
export const ROI_MODEL_INPUT_HEIGHT = 145;

export type PixelRect = {
  height: number;
  width: number;
  x: number;
  y: number;
};

export type ResizeFunction = (
  frame: Frame,
  options: {
    crop?: PixelRect;
    dataType: "float32";
    pixelFormat: "rgb";
    scale: {
      height: number;
      width: number;
    };
  },
) => Float32Array;

export type ExtractedRegion = {
  kind: "fallback" | "leftEye" | "mouth" | "rightEye";
  rect: PixelRect;
  tensor: Float32Array;
};

export type ExtractedRegions = {
  fallback: ExtractedRegion;
  leftEye: ExtractedRegion | null;
  mouth: ExtractedRegion | null;
  rightEye: ExtractedRegion | null;
};

function clamp(value: number, minimum: number, maximum: number) {
  "worklet";

  return Math.min(maximum, Math.max(minimum, value));
}

function toPixelRect(frame: Frame, rect: { height: number; width: number; x: number; y: number }) {
  "worklet";

  const frameWidth = Math.max(1, frame.width);
  const frameHeight = Math.max(1, frame.height);
  const x = clamp(Math.round(rect.x * frameWidth), 0, frameWidth - 1);
  const y = clamp(Math.round(rect.y * frameHeight), 0, frameHeight - 1);
  const width = clamp(Math.round(rect.width * frameWidth), 1, frameWidth - x);
  const height = clamp(Math.round(rect.height * frameHeight), 1, frameHeight - y);

  return {
    height,
    width,
    x,
    y,
  };
}

function buildRegion(
  frame: Frame,
  resize: ResizeFunction,
  kind: ExtractedRegion["kind"],
  rect: PixelRect | null,
) {
  "worklet";

  if (!rect) {
    return null;
  }

  return {
    kind,
    rect,
    tensor: resize(frame, {
      crop: rect,
      dataType: "float32",
      pixelFormat: "rgb",
      scale: {
        height: ROI_MODEL_INPUT_HEIGHT,
        width: ROI_MODEL_INPUT_WIDTH,
      },
    }),
  } satisfies ExtractedRegion;
}

function buildFallbackRegion(frame: Frame, resize: ResizeFunction) {
  "worklet";

  return {
    kind: "fallback",
    rect: {
      height: frame.height,
      width: frame.width,
      x: 0,
      y: 0,
    },
    tensor: resize(frame, {
      dataType: "float32",
      pixelFormat: "rgb",
      scale: {
        height: ROI_MODEL_INPUT_HEIGHT,
        width: ROI_MODEL_INPUT_WIDTH,
      },
    }),
  } satisfies ExtractedRegion;
}

function buildCenteredRect(
  frame: Frame,
  centerX: number,
  centerY: number,
  width: number,
  height: number,
) {
  "worklet";

  const normalizedRect = {
    height,
    width,
    x: clamp(centerX - width / 2, 0, 1),
    y: clamp(centerY - height / 2, 0, 1),
  };

  const boundedRect = {
    ...normalizedRect,
    height: Math.min(normalizedRect.height, 1 - normalizedRect.y),
    width: Math.min(normalizedRect.width, 1 - normalizedRect.x),
  };

  if (boundedRect.width <= 0 || boundedRect.height <= 0) {
    return null;
  }

  return toPixelRect(frame, boundedRect);
}

function getEyeRect(
  frame: Frame,
  face: DetectedFace,
  center: { x: number; y: number },
) {
  "worklet";

  const eyeWidth = clamp(face.boundingBox.width * 0.32, 0.12, 0.28);
  const eyeHeight = clamp(face.boundingBox.height * 0.22, 0.08, 0.2);

  return buildCenteredRect(frame, center.x, center.y, eyeWidth, eyeHeight);
}

function getMouthRect(frame: Frame, face: DetectedFace) {
  "worklet";

  const mouthWidth = clamp(face.boundingBox.width * 0.48, 0.18, 0.42);
  const mouthHeight = clamp(face.boundingBox.height * 0.3, 0.1, 0.24);

  return buildCenteredRect(
    frame,
    face.landmarks.mouth.x,
    face.landmarks.mouth.y,
    mouthWidth,
    mouthHeight,
  );
}

// The ROI shapes are intentionally simple and cheap to compute so they stay worklet-safe.
export function extractFaceRegions(
  frame: Frame,
  detectedFace: DetectedFace | null,
  resize: ResizeFunction,
): ExtractedRegions {
  "worklet";

  const fallback = buildFallbackRegion(frame, resize);

  if (!detectedFace) {
    return {
      fallback,
      leftEye: null,
      mouth: null,
      rightEye: null,
    };
  }

  const leftEyeRect = getEyeRect(frame, detectedFace, detectedFace.landmarks.leftEye);
  const rightEyeRect = getEyeRect(frame, detectedFace, detectedFace.landmarks.rightEye);
  const mouthRect = getMouthRect(frame, detectedFace);

  return {
    fallback,
    leftEye: buildRegion(frame, resize, "leftEye", leftEyeRect),
    mouth: buildRegion(frame, resize, "mouth", mouthRect),
    rightEye: buildRegion(frame, resize, "rightEye", rightEyeRect),
  };
}
