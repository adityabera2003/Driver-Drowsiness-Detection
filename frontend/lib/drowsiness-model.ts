import {
  FatigueMetrics,
  getClassLabel,
  MODEL_INPUT_HEIGHT,
  MODEL_INPUT_WIDTH,
  PipelineDebugMetrics,
  processFrame,
  ProcessFrameResult,
  RawTensorLike,
  YoloDetection,
} from "./drowsiness-pipeline";

export const MODEL_ASSET = require("../assets/models/drowsiness_model.tflite");
export { MODEL_INPUT_HEIGHT, MODEL_INPUT_WIDTH };

export const MODEL_LABELS = ["eyeclosed", "yawn"] as const;

export type DrowsinessDetection = YoloDetection & {
  label: (typeof MODEL_LABELS)[number];
};

export type DrowsinessFrameResult = {
  debug: PipelineDebugMetrics;
  detections: DrowsinessDetection[];
  fatigueMetrics: FatigueMetrics;
  eyeClosed: boolean;
  isDrowsy: boolean;
  topDetection: DrowsinessDetection | null;
  yawning: boolean;
};

function isNumericTensor(value: unknown): value is RawTensorLike {
  return typeof value === "object" && value !== null && "length" in value;
}

export function getOutputTensor(outputs: unknown[]): RawTensorLike | null {
  const firstTensor = outputs[0];

  if (!isNumericTensor(firstTensor)) {
    return null;
  }

  return firstTensor;
}

function toLabeledDetection(detection: YoloDetection): DrowsinessDetection {
  return {
    ...detection,
    label: getClassLabel(detection.classId),
  };
}

function emptyFrameResult(): DrowsinessFrameResult {
  return {
    debug: {
      detectionCount: 0,
      maxObjectness: 0,
      maxScore: 0,
      preNmsCount: 0,
    },
    detections: [],
    fatigueMetrics: {
      fatigueScore: 0,
      fatigueScoreRaw: 0,
      isDrowsy: false,
      perclos: 0,
      yawnRate: 0,
    },
    eyeClosed: false,
    isDrowsy: false,
    topDetection: null,
    yawning: false,
  };
}

function mapProcessResult(result: ProcessFrameResult): DrowsinessFrameResult {
  const detections = result.detections
    .map((detection) => ({
      ...toLabeledDetection(detection),
    }))
    .sort((left, right) => right.score - left.score || left.index - right.index);

  return {
    debug: result.debug,
    detections,
    fatigueMetrics: result.fatigueMetrics,
    eyeClosed: result.features.eyeClosed,
    isDrowsy: result.fatigueMetrics.isDrowsy,
    topDetection: result.topDetection ? toLabeledDetection(result.topDetection) : null,
    yawning: result.features.yawnDetected,
  };
}

export function processModelOutput(
  outputTensor: RawTensorLike | null,
  options?: { timestampMs?: number },
): DrowsinessFrameResult {
  if (!outputTensor) {
    return emptyFrameResult();
  }

  return mapProcessResult(processFrame(outputTensor, options));
}
