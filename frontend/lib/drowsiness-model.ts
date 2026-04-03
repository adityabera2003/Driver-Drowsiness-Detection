export const MODEL_ASSET = require("../assets/models/best_full_integer_quant.tflite");

export const MODEL_INPUT_WIDTH = 640;
export const MODEL_INPUT_HEIGHT = 640;

// Update this array to match the class order from your YOLO export.
export const MODEL_LABELS = [
  "awake",
  "closed_eye",
  "yawn",
  "drowsy",
] as const;

// Use "attributes_first" if your exported tensor layout is [1, attributes, detections].
export const MODEL_OUTPUT_LAYOUT: "attributes_first" | "detections_first" =
  "detections_first";

const CONFIDENCE_THRESHOLD = 0.35;
const MAX_DETECTIONS = 12;
const DROWSY_KEYWORDS = ["closed", "yawn", "drows", "sleep", "fatigue"];

export type DrowsinessDetection = {
  classId: number;
  confidence: number;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type DrowsinessFrameResult = {
  detections: DrowsinessDetection[];
  eyeClosed: boolean;
  isDrowsy: boolean;
  topDetection: DrowsinessDetection | null;
  yawning: boolean;
};

type NumericTensor = ArrayLike<number>;

function isNumericTensor(value: unknown): value is NumericTensor {
  return typeof value === "object" && value !== null && "length" in value;
}

function getTopClass(
  tensor: NumericTensor,
  offset: number,
  classCount: number,
): { classId: number; score: number } {
  "worklet";

  let classId = 0;
  let score = Number.NEGATIVE_INFINITY;

  for (let index = 0; index < classCount; index += 1) {
    const value = Number(tensor[offset + index] ?? 0);

    if (value > score) {
      classId = index;
      score = value;
    }
  }

  return { classId, score };
}

function isDrowsyLabel(label: string) {
  "worklet";

  const normalized = label.toLowerCase();

  for (let index = 0; index < DROWSY_KEYWORDS.length; index += 1) {
    if (normalized.includes(DROWSY_KEYWORDS[index])) {
      return true;
    }
  }

  return false;
}

export function parseYoloDetections(
  outputs: unknown[],
): DrowsinessFrameResult {
  "worklet";

  const firstTensor = outputs[0];
  const classCount = MODEL_LABELS.length;
  const stride = 4 + classCount;

  if (!isNumericTensor(firstTensor) || stride <= 4 || firstTensor.length < stride) {
    return {
      detections: [],
      eyeClosed: false,
      isDrowsy: false,
      topDetection: null,
      yawning: false,
    };
  }

  const detectionCount = Math.floor(firstTensor.length / stride);
  const detections: DrowsinessDetection[] = [];

  for (
    let detectionIndex = 0;
    detectionIndex < detectionCount;
    detectionIndex += 1
  ) {
    const baseOffset =
      MODEL_OUTPUT_LAYOUT === "detections_first"
        ? detectionIndex * stride
        : detectionIndex;

    const x = Number(firstTensor[baseOffset] ?? 0);
    const y =
      MODEL_OUTPUT_LAYOUT === "detections_first"
        ? Number(firstTensor[baseOffset + 1] ?? 0)
        : Number(firstTensor[detectionIndex + detectionCount] ?? 0);
    const width =
      MODEL_OUTPUT_LAYOUT === "detections_first"
        ? Number(firstTensor[baseOffset + 2] ?? 0)
        : Number(firstTensor[detectionIndex + detectionCount * 2] ?? 0);
    const height =
      MODEL_OUTPUT_LAYOUT === "detections_first"
        ? Number(firstTensor[baseOffset + 3] ?? 0)
        : Number(firstTensor[detectionIndex + detectionCount * 3] ?? 0);

    const classOffset =
      MODEL_OUTPUT_LAYOUT === "detections_first"
        ? baseOffset + 4
        : detectionIndex + detectionCount * 4;

    const { classId, score } = getTopClass(
      firstTensor,
      classOffset,
      classCount,
    );

    if (score < CONFIDENCE_THRESHOLD) {
      continue;
    }

    const label = MODEL_LABELS[classId] ?? `class_${classId}`;

    detections.push({
      classId,
      confidence: score,
      label,
      x,
      y,
      width,
      height,
    });
  }

  detections.sort((left, right) => right.confidence - left.confidence);

  const trimmedDetections = detections.slice(0, MAX_DETECTIONS);
  const topDetection = trimmedDetections[0] ?? null;
  const eyeClosed = trimmedDetections.some((detection) =>
    detection.label.toLowerCase().includes("closed"),
  );
  const yawning = trimmedDetections.some((detection) =>
    detection.label.toLowerCase().includes("yawn"),
  );
  const isDrowsy = trimmedDetections.some((detection) =>
    isDrowsyLabel(detection.label),
  );

  return {
    detections: trimmedDetections,
    eyeClosed,
    isDrowsy,
    topDetection,
    yawning,
  };
}
