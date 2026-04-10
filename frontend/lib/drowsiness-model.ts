import {
  MODEL_INPUT_HEIGHT,
  MODEL_INPUT_WIDTH,
  parseYOLOOutput,
  YoloDetection,
} from "./drowsiness-pipeline";

export const MODEL_ASSET = require("../assets/models/drowsiness_model.tflite");
export { MODEL_INPUT_HEIGHT, MODEL_INPUT_WIDTH };

export const MODEL_LABELS = ["eyeclosed", "yawn"] as const;

export type DrowsinessDetection = YoloDetection & {
  confidence: number;
  label: (typeof MODEL_LABELS)[number];
};

export type DrowsinessFrameResult = {
  detections: DrowsinessDetection[];
  eyeClosed: boolean;
  isDrowsy: boolean;
  topDetection: DrowsinessDetection | null;
  yawning: boolean;
};

function isNumericTensor(value: unknown): value is ArrayLike<number | bigint> {
  return typeof value === "object" && value !== null && "length" in value;
}

export function parseYoloDetections(outputs: unknown[]): DrowsinessFrameResult {
  const firstTensor = outputs[0];

  if (!isNumericTensor(firstTensor)) {
    return {
      detections: [],
      eyeClosed: false,
      isDrowsy: false,
      topDetection: null,
      yawning: false,
    };
  }

  const parsed = parseYOLOOutput(firstTensor);
  const detections = parsed.detections
    .map((detection) => ({
      ...detection,
      confidence: detection.score,
      label: MODEL_LABELS[detection.classId],
    }))
    .sort((left, right) => right.confidence - left.confidence);

  return {
    detections,
    eyeClosed: parsed.hasEyeClosed,
    isDrowsy: parsed.hasEyeClosed || parsed.hasYawn,
    topDetection: detections[0] ?? null,
    yawning: parsed.hasYawn,
  };
}
