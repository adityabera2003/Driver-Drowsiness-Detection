import * as ImageManipulator from "expo-image-manipulator";
import { PNG } from "pngjs/browser";

export const MODEL_INPUT_WIDTH = 640;
export const MODEL_INPUT_HEIGHT = 640;
export const MODEL_INPUT_CHANNELS = 3;
export const MODEL_DETECTION_COUNT = 8400;
export const MODEL_OUTPUT_ATTRIBUTES = 7;

const INPUT_TENSOR_SIZE =
  MODEL_INPUT_WIDTH * MODEL_INPUT_HEIGHT * MODEL_INPUT_CHANNELS;
const RAW_RGBA_SIZE = MODEL_INPUT_WIDTH * MODEL_INPUT_HEIGHT * 4;
const RAW_RGB_SIZE = INPUT_TENSOR_SIZE;
const OBJECTNESS_OFFSET = 4 * MODEL_DETECTION_COUNT;
const EYE_CLOSED_OFFSET = 5 * MODEL_DETECTION_COUNT;
const YAWN_OFFSET = 6 * MODEL_DETECTION_COUNT;
const YOLO_SCORE_THRESHOLD = 0.3;
const YOLO_NMS_THRESHOLD = 0.45;
const YOLO_MAX_DETECTIONS = 6;

const WINDOW_SIZE = 120;
const FPS = 5;
const W_PERCLOS = 0.7;
const W_YAWN = 0.3;
const THRESHOLD = 0.5;
const YAWN_WINDOW_SECONDS = WINDOW_SIZE / FPS;

type TfliteModel = {
  run(inputs: Float32Array[]): Promise<unknown[]> | unknown[];
};

export type DrowsinessFrame =
  | string
  | Uint8Array
  | {
      base64?: string | null;
      uri?: string | null;
    };

export type YoloDetectionFlags = {
  hasEyeClosed: boolean;
  hasYawn: boolean;
  detections: YoloDetection[];
};

export type YoloDetection = {
  classId: 0 | 1;
  confidence: number;
  score: number;
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export type DrowsinessPipelineResult = {
  isDrowsy: boolean;
  perclos: number;
  yawnRate: number;
  score: number;
  hasEyeClosed: boolean;
  hasYawn: boolean;
  detections: YoloDetection[];
};

const inputBuffer = new Float32Array(INPUT_TENSOR_SIZE);
const eyeWindow = new Array<number>(WINDOW_SIZE).fill(0);
const yawnWindow = new Array<number>(WINDOW_SIZE).fill(0);

let windowIndex = 0;
let eyeSum = 0;
let yawnSum = 0;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function decodeBase64(base64: string) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function normalizeRawPixels(
  pixels: Uint8Array,
  sourceChannels: 3 | 4,
  output: Float32Array,
) {
  let outputIndex = 0;

  for (let inputIndex = 0; inputIndex < pixels.length; inputIndex += sourceChannels) {
    output[outputIndex] = pixels[inputIndex] / 255;
    output[outputIndex + 1] = pixels[inputIndex + 1] / 255;
    output[outputIndex + 2] = pixels[inputIndex + 2] / 255;
    outputIndex += MODEL_INPUT_CHANNELS;
  }

  return output;
}

async function getFrameBase64(frame: DrowsinessFrame) {
  if (typeof frame === "string") {
    const resized = await ImageManipulator.manipulateAsync(
      frame,
      [{ resize: { width: MODEL_INPUT_WIDTH, height: MODEL_INPUT_HEIGHT } }],
      {
        base64: true,
        format: ImageManipulator.SaveFormat.PNG,
      },
    );

    return resized.base64 ?? null;
  }

  if ("base64" in frame && frame.base64) {
    return frame.base64;
  }

  if ("uri" in frame && frame.uri) {
    const resized = await ImageManipulator.manipulateAsync(
      frame.uri,
      [{ resize: { width: MODEL_INPUT_WIDTH, height: MODEL_INPUT_HEIGHT } }],
      {
        base64: true,
        format: ImageManipulator.SaveFormat.PNG,
      },
    );

    return resized.base64 ?? null;
  }

  return null;
}

function normalizePngBase64(base64: string) {
  const decodedPng = PNG.sync.read(decodeBase64(base64));

  if (
    decodedPng.width !== MODEL_INPUT_WIDTH ||
    decodedPng.height !== MODEL_INPUT_HEIGHT
  ) {
    throw new Error(
      `Unexpected frame size: ${decodedPng.width}x${decodedPng.height}`,
    );
  }

  return normalizeRawPixels(decodedPng.data, 4, inputBuffer);
}

export async function preprocessImage(frame: DrowsinessFrame) {
  // Convert camera input into the model contract: float32 NHWC, 640x640 RGB, [0, 1].
  if (frame instanceof Uint8Array) {
    if (frame.length === RAW_RGB_SIZE) {
      return normalizeRawPixels(frame, 3, inputBuffer);
    }

    if (frame.length === RAW_RGBA_SIZE) {
      return normalizeRawPixels(frame, 4, inputBuffer);
    }

    throw new Error(
      `Unsupported raw frame length: ${frame.length}. Expected RGB ${RAW_RGB_SIZE} or RGBA ${RAW_RGBA_SIZE}.`,
    );
  }

  const base64 = await getFrameBase64(frame);
  if (!base64) {
    throw new Error("Camera frame did not include image data.");
  }

  return normalizePngBase64(base64);
}

export async function runInference(model: TfliteModel, input: Float32Array) {
  // react-native-fast-tflite accepts typed arrays directly.
  return model.run([input]);
}

function asNumberArray(output: unknown): ArrayLike<number | bigint> {
  if (output && typeof output === "object" && "length" in output) {
    return output as ArrayLike<number | bigint>;
  }

  throw new Error("YOLO output tensor is missing or not array-like.");
}

const getIntersectionOverUnion = (left: YoloDetection, right: YoloDetection) => {
  "worklet";

  const x1 = Math.max(left.left, right.left);
  const y1 = Math.max(left.top, right.top);
  const x2 = Math.min(left.right, right.right);
  const y2 = Math.min(left.bottom, right.bottom);
  const intersectionWidth = Math.max(0, x2 - x1);
  const intersectionHeight = Math.max(0, y2 - y1);
  const intersectionArea = intersectionWidth * intersectionHeight;

  if (intersectionArea <= 0) {
    return 0;
  }

  const leftArea = Math.max(0, left.right - left.left) * Math.max(0, left.bottom - left.top);
  const rightArea =
    Math.max(0, right.right - right.left) * Math.max(0, right.bottom - right.top);
  const unionArea = leftArea + rightArea - intersectionArea;

  if (unionArea <= 0) {
    return 0;
  }

  return intersectionArea / unionArea;
};

const applyNms = (detections: YoloDetection[], iouThreshold: number) => {
  "worklet";

  const sorted = [...detections].sort((left, right) => {
    const scoreDelta = right.score - left.score;
    if (scoreDelta !== 0) {
      return scoreDelta;
    }

    return right.confidence - left.confidence;
  });
  const selected: YoloDetection[] = [];

  while (sorted.length > 0) {
    const candidate = sorted.shift();

    if (!candidate) {
      break;
    }

    const overlapsExisting = selected.some(
      (existing) =>
        existing.classId === candidate.classId &&
        getIntersectionOverUnion(existing, candidate) > iouThreshold,
    );

    if (!overlapsExisting) {
      selected.push(candidate);
    }
  }

  return selected;
};

export function parseYOLOOutput(rawOutput: ArrayLike<number | bigint>) {
  "worklet";

  // Decode YOLO output shaped as [1, 7, 8400], flattened attributes-first.
  const expectedLength = MODEL_OUTPUT_ATTRIBUTES * MODEL_DETECTION_COUNT;
  if (rawOutput.length < expectedLength) {
    throw new Error(
      `Unexpected YOLO output length: ${rawOutput.length}. Expected at least ${expectedLength}.`,
    );
  }

  let hasEyeClosed = false;
  let hasYawn = false;
  const candidates: YoloDetection[] = [];

  for (let index = 0; index < MODEL_DETECTION_COUNT; index += 1) {
    const x = Number(rawOutput[index] ?? 0);
    const y = Number(rawOutput[index + MODEL_DETECTION_COUNT] ?? 0);
    const width = Number(rawOutput[index + 2 * MODEL_DETECTION_COUNT] ?? 0);
    const height = Number(rawOutput[index + 3 * MODEL_DETECTION_COUNT] ?? 0);
    const conf = Number(rawOutput[index + OBJECTNESS_OFFSET] ?? 0);
    const class1 = Number(rawOutput[index + EYE_CLOSED_OFFSET] ?? 0);
    const class2 = Number(rawOutput[index + YAWN_OFFSET] ?? 0);
    const classId = class1 >= class2 ? 0 : 1;
    const score = Math.max(class1, class2);

    if (conf <= 0 || score < YOLO_SCORE_THRESHOLD || width <= 0 || height <= 0) {
      continue;
    }

    const left = clamp01((x - width / 2) / MODEL_INPUT_WIDTH);
    const top = clamp01((y - height / 2) / MODEL_INPUT_HEIGHT);
    const right = clamp01((x + width / 2) / MODEL_INPUT_WIDTH);
    const bottom = clamp01((y + height / 2) / MODEL_INPUT_HEIGHT);

    candidates.push({
      classId,
      confidence: conf,
      score,
      x,
      y,
      width,
      height,
      left,
      top,
      right,
      bottom,
    });
  }

  const detections = applyNms(candidates, YOLO_NMS_THRESHOLD).slice(0, YOLO_MAX_DETECTIONS);
  hasEyeClosed = detections.some((detection) => detection.classId === 0);
  hasYawn = detections.some((detection) => detection.classId === 1);

  return {
    hasEyeClosed,
    hasYawn,
    detections,
  };
}

function updateSlidingWindows({ hasEyeClosed, hasYawn }: YoloDetectionFlags) {
  // Rolling PERCLOS/yawn windows avoid fixed-duration threshold hacks.
  const nextEyeValue = hasEyeClosed ? 1 : 0;
  const nextYawnValue = hasYawn ? 1 : 0;

  eyeSum -= eyeWindow[windowIndex];
  yawnSum -= yawnWindow[windowIndex];

  eyeWindow[windowIndex] = nextEyeValue;
  yawnWindow[windowIndex] = nextYawnValue;

  eyeSum += nextEyeValue;
  yawnSum += nextYawnValue;

  windowIndex = (windowIndex + 1) % WINDOW_SIZE;

  const perclos = eyeSum / WINDOW_SIZE;
  const yawnRate = yawnSum / YAWN_WINDOW_SECONDS;
  const yawnScore = Math.min(1, yawnRate / FPS);
  const score = W_PERCLOS * perclos + W_YAWN * yawnScore;

  return {
    isDrowsy: score > THRESHOLD,
    perclos,
    yawnRate,
    score,
  };
}

export function resetDrowsinessPipeline() {
  eyeWindow.fill(0);
  yawnWindow.fill(0);
  windowIndex = 0;
  eyeSum = 0;
  yawnSum = 0;
}

export async function runDrowsinessPipeline(
  frame: DrowsinessFrame,
  model: TfliteModel,
): Promise<DrowsinessPipelineResult> {
  // Camera -> preprocess -> TFLite -> YOLO decode -> PERCLOS score.
  const input = await preprocessImage(frame);
  const rawOutputs = await runInference(model, input);
  const rawOutput = asNumberArray(rawOutputs[0]);
  const detections = parseYOLOOutput(rawOutput);
  const windowResult = updateSlidingWindows(detections);

  return {
    ...windowResult,
    ...detections,
  };
}
