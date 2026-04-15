export const MODEL_INPUT_WIDTH = 640;
export const MODEL_INPUT_HEIGHT = 640;
export const MODEL_DETECTION_COUNT = 8400;
export const MODEL_OUTPUT_ATTRIBUTES = 7;

const OBJECTNESS_THRESHOLD = 0.4;
const DEFAULT_SCORE_THRESHOLD = 0.4;
const NMS_IOU_THRESHOLD = 0.45;
const MAX_DETECTIONS = 8;
const MAX_CANDIDATES_BEFORE_NMS = 20;
const EYE_SMOOTHING_WINDOW = 10;
const EYE_CLOSED_STABLE_RATIO = 0.6;
const PERCLOS_WINDOW_FRAMES = 30;
const YAWN_WINDOW_MS = 60_000;
const FATIGUE_SMOOTHING_ALPHA = 0.35;
const FATIGUE_ALERT_THRESHOLD = 0.55;
const DEBUG_PIPELINE_LOG_INTERVAL_MS = 5000;
const DEBUG_DETECTION_LOG_LIMIT = 5;

const CLASS_SCORE_THRESHOLDS: Record<DrowsinessClassId, number> = {
  0: 0.4,
  1: 0.4,
};

const CLASS_LABELS = {
  0: "eyeclosed",
  1: "yawn",
} as const;

const FATIGUE_WEIGHTS = {
  perclos: 0.7,
  yawn: 0.3,
} as const;

type RawTensorValue = number | bigint;
type TensorLayout = "anchors-first" | "attributes-first";

export type DrowsinessClassId = 0 | 1;

export type RawTensorLike = ArrayLike<RawTensorValue>;

export type YoloDetection = {
  bottom: number;
  classId: DrowsinessClassId;
  classProbability: number;
  height: number;
  index: number;
  left: number;
  objectness: number;
  right: number;
  score: number;
  top: number;
  width: number;
  x: number;
  y: number;
};

export type DrowsinessFeatures = {
  eyeClosed: boolean;
  yawnDetected: boolean;
};

export type FatigueMetrics = {
  fatigueScore: number;
  fatigueScoreRaw: number;
  isDrowsy: boolean;
  perclos: number;
  yawnRate: number;
};

export type ProcessFrameResult = {
  debug: PipelineDebugMetrics;
  detections: YoloDetection[];
  fatigueMetrics: FatigueMetrics;
  features: DrowsinessFeatures;
  topDetection: YoloDetection | null;
};

export type PipelineDebugMetrics = {
  detectionCount: number;
  maxObjectness: number;
  maxScore: number;
  preNmsCount: number;
};

type PipelineState = {
  eyeHistory: boolean[];
  lastDebugLogAt: number;
  eyeClosedWindow: number[];
  eyeClosedWindowCount: number;
  eyeClosedWindowIndex: number;
  eyeClosedWindowSum: number;
  smoothedFatigueScore: number;
  streaks: Record<DrowsinessClassId, number>;
  yawnEventActive: boolean;
  yawnEventTimestamps: number[];
};

const pipelineState: PipelineState = {
  eyeHistory: [],
  lastDebugLogAt: 0,
  eyeClosedWindow: new Array<number>(PERCLOS_WINDOW_FRAMES).fill(0),
  eyeClosedWindowCount: 0,
  eyeClosedWindowIndex: 0,
  eyeClosedWindowSum: 0,
  smoothedFatigueScore: 0,
  streaks: {
    0: 0,
    1: 0,
  },
  yawnEventActive: false,
  yawnEventTimestamps: [],
};

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));

const clamp01 = (value: number) => clamp(value, 0, 1);

const asNumber = (value: RawTensorValue | undefined) => Number(value ?? 0);

function readTensorValue(
  output: RawTensorLike,
  layout: TensorLayout,
  detectionIndex: number,
  attributeIndex: number,
) {
  if (layout === "anchors-first") {
    return asNumber(output[detectionIndex * MODEL_OUTPUT_ATTRIBUTES + attributeIndex]);
  }

  return asNumber(output[attributeIndex * MODEL_DETECTION_COUNT + detectionIndex]);
}

function inferTensorLayout(output: RawTensorLike): TensorLayout {
  const expectedLength = MODEL_DETECTION_COUNT * MODEL_OUTPUT_ATTRIBUTES;

  if (output.length < expectedLength) {
    throw new Error(
      `Unexpected YOLO output length: ${output.length}. Expected at least ${expectedLength}.`,
    );
  }

  const firstAnchorInAnchorsFirst = [
    readTensorValue(output, "anchors-first", 0, 0),
    readTensorValue(output, "anchors-first", 0, 1),
    readTensorValue(output, "anchors-first", 0, 2),
    readTensorValue(output, "anchors-first", 0, 3),
    readTensorValue(output, "anchors-first", 0, 4),
    readTensorValue(output, "anchors-first", 0, 5),
    readTensorValue(output, "anchors-first", 0, 6),
  ];
  const firstAnchorInAttributesFirst = [
    readTensorValue(output, "attributes-first", 0, 0),
    readTensorValue(output, "attributes-first", 0, 1),
    readTensorValue(output, "attributes-first", 0, 2),
    readTensorValue(output, "attributes-first", 0, 3),
    readTensorValue(output, "attributes-first", 0, 4),
    readTensorValue(output, "attributes-first", 0, 5),
    readTensorValue(output, "attributes-first", 0, 6),
  ];

  const anchorsFirstLooksPlausible =
    firstAnchorInAnchorsFirst[2] >= 0 &&
    firstAnchorInAnchorsFirst[3] >= 0 &&
    Math.abs(firstAnchorInAnchorsFirst[4]) < 50 &&
    Math.abs(firstAnchorInAnchorsFirst[5]) < 50 &&
    Math.abs(firstAnchorInAnchorsFirst[6]) < 50;

  const attributesFirstLooksPlausible =
    firstAnchorInAttributesFirst[2] >= 0 &&
    firstAnchorInAttributesFirst[3] >= 0 &&
    Math.abs(firstAnchorInAttributesFirst[4]) < 50 &&
    Math.abs(firstAnchorInAttributesFirst[5]) < 50 &&
    Math.abs(firstAnchorInAttributesFirst[6]) < 50;

  console.log("[DrowsinessPipeline] First anchor:", firstAnchorInAnchorsFirst);

  if (anchorsFirstLooksPlausible) {
    return "anchors-first";
  }

  if (attributesFirstLooksPlausible) {
    return "attributes-first";
  }

  return "anchors-first";
}

function getIntersectionOverUnion(left: YoloDetection, right: YoloDetection) {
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
  const rightArea = Math.max(0, right.right - right.left) * Math.max(0, right.bottom - right.top);
  const unionArea = leftArea + rightArea - intersectionArea;

  if (unionArea <= 0) {
    return 0;
  }

  return intersectionArea / unionArea;
}

function compareDetections(left: YoloDetection, right: YoloDetection) {
  if (right.score !== left.score) {
    return right.score - left.score;
  }

  if (right.objectness !== left.objectness) {
    return right.objectness - left.objectness;
  }

  return left.index - right.index;
}

const sigmoid = (x: number): number => {
  // The exported YOLO TFLite head is producing raw logits, so we activate
  // objectness and class channels here before computing final confidence.
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }

  const z = Math.exp(x);
  return z / (1 + z);
}

function logTensorDiagnostics(
  output: RawTensorLike,
  layout: TensorLayout,
  timestampMs: number,
) {
  if (timestampMs - pipelineState.lastDebugLogAt < DEBUG_PIPELINE_LOG_INTERVAL_MS) {
    return;
  }

  pipelineState.lastDebugLogAt = timestampMs;

  let objectnessLogitMin = Number.POSITIVE_INFINITY;
  let objectnessLogitMax = Number.NEGATIVE_INFINITY;
  let objectnessActivatedMin = Number.POSITIVE_INFINITY;
  let objectnessActivatedMax = Number.NEGATIVE_INFINITY;
  let objectnessActivatedSum = 0;
  let highObjectnessCount = 0;

  for (let index = 0; index < MODEL_DETECTION_COUNT; index += 1) {
    const objectnessLogit = readTensorValue(output, layout, index, 4);
    const objectness = sigmoid(objectnessLogit);
    objectnessLogitMin = Math.min(objectnessLogitMin, objectnessLogit);
    objectnessLogitMax = Math.max(objectnessLogitMax, objectnessLogit);
    objectnessActivatedMin = Math.min(objectnessActivatedMin, objectness);
    objectnessActivatedMax = Math.max(objectnessActivatedMax, objectness);
    objectnessActivatedSum += objectness;

    if (objectness >= OBJECTNESS_THRESHOLD) {
      highObjectnessCount += 1;
    }
  }

  const objectnessAverage =
    MODEL_DETECTION_COUNT > 0 ? objectnessActivatedSum / MODEL_DETECTION_COUNT : 0;
  const class0Logit0 = readTensorValue(output, layout, 0, 5);
  const class1Logit0 = readTensorValue(output, layout, 0, 6);

  console.log("[DrowsinessPipeline] tensor diagnostics", {
    classLogitsBeforeSigmoid: [
      Number(class0Logit0.toFixed(4)),
      Number(class1Logit0.toFixed(4)),
    ],
    expectedShape: [1, MODEL_OUTPUT_ATTRIBUTES, MODEL_DETECTION_COUNT],
    expectedShapeAnchorsFirst: [1, MODEL_DETECTION_COUNT, MODEL_OUTPUT_ATTRIBUTES],
    objectnessAverage: Number(objectnessAverage.toFixed(4)),
    objectnessLogitMax: Number(objectnessLogitMax.toFixed(4)),
    objectnessLogitMin: Number(objectnessLogitMin.toFixed(4)),
    objectnessMaxAfterSigmoid: Number(objectnessActivatedMax.toFixed(4)),
    objectnessMinAfterSigmoid: Number(objectnessActivatedMin.toFixed(4)),
    objectnessThreshold: OBJECTNESS_THRESHOLD,
    scoreThreshold: DEFAULT_SCORE_THRESHOLD,
    tensorsLength: output.length,
    valuesAboveObjectnessThreshold: highObjectnessCount,
    yoloLayout: layout,
  });

  console.log("[DrowsinessPipeline] class logits before sigmoid", class0Logit0, class1Logit0);
}

export function decodeDetections(output: RawTensorLike, timestampMs = Date.now()) {
  const layout = inferTensorLayout(output);
  logTensorDiagnostics(output, layout, timestampMs);
  const detections: YoloDetection[] = [];
  let loggedDetections = 0;

  for (let index = 0; index < MODEL_DETECTION_COUNT; index += 1) {
    const x = readTensorValue(output, layout, index, 0);
    const y = readTensorValue(output, layout, index, 1);
    const width = readTensorValue(output, layout, index, 2);
    const height = readTensorValue(output, layout, index, 3);
    const objectnessLogit = readTensorValue(output, layout, index, 4);
    const objectness = sigmoid(objectnessLogit);

    if (width <= 0 || height <= 0 || objectness < OBJECTNESS_THRESHOLD) {
      continue;
    }

    let classId: DrowsinessClassId = 0;
    let bestClassProb = 0;

    for (let classIndex = 0; classIndex < MODEL_OUTPUT_ATTRIBUTES - 5; classIndex += 1) {
      const candidateProbability = sigmoid(
        readTensorValue(output, layout, index, classIndex + 5),
      );
      if (candidateProbability > bestClassProb) {
        bestClassProb = candidateProbability;
        classId = classIndex as DrowsinessClassId;
      }
    }

    const score = objectness * bestClassProb;
    const classScoreThreshold = CLASS_SCORE_THRESHOLDS[classId] ?? DEFAULT_SCORE_THRESHOLD;

    if (score < classScoreThreshold) {
      continue;
    }

    const left = clamp01((x - width / 2) / MODEL_INPUT_WIDTH);
    const top = clamp01((y - height / 2) / MODEL_INPUT_HEIGHT);
    const right = clamp01((x + width / 2) / MODEL_INPUT_WIDTH);
    const bottom = clamp01((y + height / 2) / MODEL_INPUT_HEIGHT);

    if (right <= left || bottom <= top) {
      continue;
    }

    detections.push({
      bottom,
      classId,
      classProbability: bestClassProb,
      height,
      index,
      left,
      objectness,
      right,
      score,
      top,
      width,
      x,
      y,
    });

    if (loggedDetections < DEBUG_DETECTION_LOG_LIMIT) {
      loggedDetections += 1;
      console.log("[DrowsinessPipeline] detection", {
        anchor: index,
        classId,
        objectnessAfterSigmoid: Number(objectness.toFixed(4)),
        score: Number(score.toFixed(4)),
      });
    }
  }

  return detections.sort(compareDetections);
}

export function applyNms(
  detections: YoloDetection[],
  iouThreshold = NMS_IOU_THRESHOLD,
  maxDetections = MAX_DETECTIONS,
) {
  const sorted = [...detections].sort(compareDetections);
  const selected: YoloDetection[] = [];

  for (const candidate of sorted) {
    const overlapsExisting = selected.some(
      (existing) =>
        existing.classId === candidate.classId &&
        getIntersectionOverUnion(existing, candidate) > iouThreshold,
    );

    if (!overlapsExisting) {
      selected.push(candidate);
    }

    if (selected.length >= maxDetections) {
      break;
    }
  }

  return selected;
}

function updatePersistence(rawFeatures: DrowsinessFeatures) {
  pipelineState.eyeHistory.push(rawFeatures.eyeClosed);
  if (pipelineState.eyeHistory.length > EYE_SMOOTHING_WINDOW) {
    pipelineState.eyeHistory.shift();
  }

  const eyeClosedVotes = pipelineState.eyeHistory.filter(Boolean).length;
  const eyeClosedStable =
    pipelineState.eyeHistory.length >= EYE_SMOOTHING_WINDOW &&
    eyeClosedVotes > EYE_SMOOTHING_WINDOW * EYE_CLOSED_STABLE_RATIO;

  return {
    eyeClosed: eyeClosedStable,
    yawnDetected: rawFeatures.yawnDetected,
  };
}

export function extractFeatures(detections: YoloDetection[]) {
  const rawFeatures = {
    eyeClosed: detections.some((detection) => detection.classId === 0),
    yawnDetected: detections.some((detection) => detection.classId === 1),
  };

  return updatePersistence(rawFeatures);
}

function pushEyeFrame(isEyeClosed: boolean) {
  const nextValue = isEyeClosed ? 1 : 0;

  if (pipelineState.eyeClosedWindowCount < PERCLOS_WINDOW_FRAMES) {
    pipelineState.eyeClosedWindowCount += 1;
  } else {
    pipelineState.eyeClosedWindowSum -=
      pipelineState.eyeClosedWindow[pipelineState.eyeClosedWindowIndex];
  }

  pipelineState.eyeClosedWindow[pipelineState.eyeClosedWindowIndex] = nextValue;
  pipelineState.eyeClosedWindowSum += nextValue;
  pipelineState.eyeClosedWindowIndex =
    (pipelineState.eyeClosedWindowIndex + 1) % PERCLOS_WINDOW_FRAMES;

  return pipelineState.eyeClosedWindowCount > 0
    ? pipelineState.eyeClosedWindowSum / pipelineState.eyeClosedWindowCount
    : 0;
}

function updateYawnEvents(yawnDetected: boolean, timestampMs: number) {
  if (yawnDetected && !pipelineState.yawnEventActive) {
    pipelineState.yawnEventTimestamps.push(timestampMs);
    pipelineState.yawnEventActive = true;
  } else if (!yawnDetected) {
    pipelineState.yawnEventActive = false;
  }

  const cutoff = timestampMs - YAWN_WINDOW_MS;
  pipelineState.yawnEventTimestamps = pipelineState.yawnEventTimestamps.filter(
    (eventTimestamp) => eventTimestamp >= cutoff,
  );

  return pipelineState.yawnEventTimestamps.length / (YAWN_WINDOW_MS / 60_000);
}

export function computeFatigue(
  features: DrowsinessFeatures,
  timestampMs = Date.now(),
): FatigueMetrics {
  const perclos = pushEyeFrame(features.eyeClosed);
  const yawnRate = updateYawnEvents(features.yawnDetected, timestampMs);
  const normalizedYawnScore = clamp01(yawnRate / 3);
  const fatigueScoreRaw =
    FATIGUE_WEIGHTS.perclos * perclos + FATIGUE_WEIGHTS.yawn * normalizedYawnScore;

  pipelineState.smoothedFatigueScore =
    pipelineState.smoothedFatigueScore === 0
      ? fatigueScoreRaw
      : pipelineState.smoothedFatigueScore * (1 - FATIGUE_SMOOTHING_ALPHA) +
        fatigueScoreRaw * FATIGUE_SMOOTHING_ALPHA;

  const fatigueScore = clamp01(pipelineState.smoothedFatigueScore);

  return {
    fatigueScore,
    fatigueScoreRaw,
    isDrowsy: fatigueScore >= FATIGUE_ALERT_THRESHOLD,
    perclos,
    yawnRate,
  };
}

export function processFrame(
  output: RawTensorLike,
  options?: {
    timestampMs?: number;
  },
): ProcessFrameResult {
  const timestampMs = options?.timestampMs ?? Date.now();
  const decodedDetections = decodeDetections(output, timestampMs);
  const topDetections = decodedDetections
    .filter(
      (detection) =>
        detection.objectness >= OBJECTNESS_THRESHOLD && detection.score >= DEFAULT_SCORE_THRESHOLD,
    )
    .sort(compareDetections)
    .slice(0, MAX_CANDIDATES_BEFORE_NMS);
  const detections = applyNms(topDetections);
  const features = extractFeatures(detections);
  const fatigueMetrics = computeFatigue(features, timestampMs);
  const debug = {
    detectionCount: detections.length,
    maxObjectness:
      topDetections.length > 0 ? Math.max(...topDetections.map((detection) => detection.objectness)) : 0,
    maxScore:
      topDetections.length > 0 ? Math.max(...topDetections.map((detection) => detection.score)) : 0,
    preNmsCount: topDetections.length,
  };

  return {
    debug,
    detections,
    fatigueMetrics,
    features,
    topDetection: detections[0] ?? null,
  };
}

export function getClassLabel(classId: DrowsinessClassId) {
  return CLASS_LABELS[classId];
}

export function resetDrowsinessPipeline() {
  pipelineState.eyeHistory = [];
  pipelineState.lastDebugLogAt = 0;
  pipelineState.eyeClosedWindow.fill(0);
  pipelineState.eyeClosedWindowCount = 0;
  pipelineState.eyeClosedWindowIndex = 0;
  pipelineState.eyeClosedWindowSum = 0;
  pipelineState.smoothedFatigueScore = 0;
  pipelineState.streaks = { 0: 0, 1: 0 };
  pipelineState.yawnEventActive = false;
  pipelineState.yawnEventTimestamps = [];
}
