import type { Frame } from "react-native-vision-camera";

import {
  detectPrimaryFace,
  FACE_CONFIDENCE_THRESHOLD,
  type FaceDetectionResult,
  type FaceFailureReason,
  type VisionCameraFaceDetectorWorklet,
} from "./faceDetection";
import {
  fuseActiveModelScores,
  type VisionModelName,
} from "./dynamicFusion";
import { parseClassifierOutput } from "./drowsiness-model";
import {
  extractFaceRegions,
  type ExtractedRegion,
  type ResizeFunction,
} from "./roiExtractor";

const CLASSIFIER_CONFIDENCE_THRESHOLD = 0.6;
const EYE_CLOSED_INDEX = 0;
const EYE_OPEN_INDEX = 1;
const MOUTH_YAWN_INDEX = 0;
const MOUTH_NO_YAWN_INDEX = 1;

type NumericTensor = ArrayLike<number | bigint>;

export type LoadedSyncModel = {
  runSync(inputs: readonly unknown[]): unknown[];
};

export type MonitoringModels = {
  eyeModel: LoadedSyncModel | null;
  fallbackModel: LoadedSyncModel | null;
  mouthModel: LoadedSyncModel | null;
};

export type VisionInferenceSnapshot = {
  activeModels: VisionModelName[];
  confidence: number;
  eyeClosed: boolean;
  eyeScore: number;
  faceDetected: boolean;
  fallbackScore: number;
  failureReasons: Partial<Record<VisionModelName | "faceDetection", FaceFailureReason | "model_unavailable">>;
  finalScore: number;
  inferenceAt: number;
  label: string;
  probabilities: readonly number[];
  yawning: boolean;
  yawnScore: number;
};

type BinaryClassificationResult = {
  active: boolean;
  confidence: number;
  label: "negative" | "positive";
  probabilities: readonly [number, number];
  score: number;
};

type BranchFailureReason = FaceFailureReason | "model_unavailable";

const EMPTY_BINARY_RESULT: BinaryClassificationResult = {
  active: false,
  confidence: 0,
  label: "negative",
  probabilities: [0, 0],
  score: 0,
};

function isNumericTensor(value: unknown): value is NumericTensor {
  "worklet";

  return typeof value === "object" && value !== null && "length" in value;
}

function clamp01(value: number) {
  "worklet";

  return Math.min(1, Math.max(0, value));
}

function readProbability(tensor: NumericTensor, index: number) {
  "worklet";

  return clamp01(Number(tensor[index] ?? 0));
}

function runModel(model: LoadedSyncModel | null, tensor: Float32Array) {
  "worklet";

  if (!model) {
    return null;
  }

  return model.runSync([tensor]);
}

function parseBinaryModelOutput(
  outputs: unknown[] | null,
  positiveIndex: number,
  negativeIndex: number,
): BinaryClassificationResult {
  "worklet";

  if (!outputs) {
    return EMPTY_BINARY_RESULT;
  }

  const tensor = outputs[0];
  if (!isNumericTensor(tensor) || tensor.length <= Math.max(positiveIndex, negativeIndex)) {
    return EMPTY_BINARY_RESULT;
  }

  const positiveProbability = readProbability(tensor, positiveIndex);
  const negativeProbability = readProbability(tensor, negativeIndex);
  const confidence = Math.max(positiveProbability, negativeProbability);

  if (confidence < CLASSIFIER_CONFIDENCE_THRESHOLD) {
    return {
      active: false,
      confidence,
      label: positiveProbability >= negativeProbability ? "positive" : "negative",
      probabilities: [positiveProbability, negativeProbability],
      score: positiveProbability,
    };
  }

  return {
    active: true,
    confidence,
    label: positiveProbability >= negativeProbability ? "positive" : "negative",
    probabilities: [positiveProbability, negativeProbability],
    score: positiveProbability,
  };
}

function inferEyeBranch(
  eyeModel: LoadedSyncModel | null,
  leftEye: ExtractedRegion | null,
  rightEye: ExtractedRegion | null,
) {
  "worklet";

  if (!eyeModel) {
    return {
      confidence: 0,
      eyeClosed: false,
      failureReason: "model_unavailable" as const,
      result: EMPTY_BINARY_RESULT,
    };
  }

  if (!leftEye && !rightEye) {
    return {
      confidence: 0,
      eyeClosed: false,
      failureReason: "no_detection" as const,
      result: EMPTY_BINARY_RESULT,
    };
  }

  const candidates: BinaryClassificationResult[] = [];

  if (leftEye) {
    const leftResult = parseBinaryModelOutput(
      runModel(eyeModel, leftEye.tensor),
      EYE_CLOSED_INDEX,
      EYE_OPEN_INDEX,
    );
    if (leftResult.active) {
      candidates.push(leftResult);
    }
  }

  if (rightEye) {
    const rightResult = parseBinaryModelOutput(
      runModel(eyeModel, rightEye.tensor),
      EYE_CLOSED_INDEX,
      EYE_OPEN_INDEX,
    );
    if (rightResult.active) {
      candidates.push(rightResult);
    }
  }

  if (candidates.length === 0) {
    return {
      confidence: 0,
      eyeClosed: false,
      failureReason: "low_confidence" as const,
      result: EMPTY_BINARY_RESULT,
    };
  }

  let scoreTotal = 0;
  let confidenceTotal = 0;
  for (const candidate of candidates) {
    scoreTotal += candidate.score;
    confidenceTotal += candidate.confidence;
  }

  const score = clamp01(scoreTotal / candidates.length);
  const confidence = clamp01(confidenceTotal / candidates.length);

  return {
    confidence,
    eyeClosed: score >= 0.5,
    failureReason: undefined,
    result: {
      active: true,
      confidence,
      label: score >= 0.5 ? "positive" : "negative",
      probabilities: [score, 1 - score],
      score,
    },
  };
}

function inferMouthBranch(
  mouthModel: LoadedSyncModel | null,
  mouth: ExtractedRegion | null,
) {
  "worklet";

  if (!mouthModel) {
    return {
      confidence: 0,
      failureReason: "model_unavailable" as const,
      result: EMPTY_BINARY_RESULT,
      yawning: false,
    };
  }

  if (!mouth) {
    return {
      confidence: 0,
      failureReason: "no_detection" as const,
      result: EMPTY_BINARY_RESULT,
      yawning: false,
    };
  }

  const result = parseBinaryModelOutput(
    runModel(mouthModel, mouth.tensor),
    MOUTH_YAWN_INDEX,
    MOUTH_NO_YAWN_INDEX,
  );

  if (!result.active) {
    return {
      confidence: result.confidence,
      failureReason: "low_confidence" as const,
      result,
      yawning: false,
    };
  }

  return {
    confidence: result.confidence,
    failureReason: undefined,
    result,
    yawning: result.score >= 0.5,
  };
}

function inferFallbackBranch(fallbackModel: LoadedSyncModel | null, fallback: ExtractedRegion) {
  "worklet";

  if (!fallbackModel) {
    return {
      confidence: 0,
      failureReason: "model_unavailable" as const,
      parsed: parseClassifierOutput([]),
      score: 0,
    };
  }

  const parsed = parseClassifierOutput(runModel(fallbackModel, fallback.tensor) ?? []);
  const score = Math.max(parsed.probabilities[0] ?? 0, parsed.probabilities[2] ?? 0);

  if (parsed.confidence < CLASSIFIER_CONFIDENCE_THRESHOLD) {
    return {
      confidence: parsed.confidence,
      failureReason: "low_confidence" as const,
      parsed,
      score,
    };
  }

  return {
    confidence: parsed.confidence,
    failureReason: undefined,
    parsed,
    score,
  };
}

function buildDetectionLabel(
  eyeClosed: boolean,
  yawning: boolean,
  activeModels: VisionModelName[],
) {
  "worklet";

  if (activeModels.length === 0) {
    return "No active models";
  }

  if (eyeClosed && yawning) {
    return "Closed + Yawn";
  }

  if (eyeClosed) {
    return "Eyes closed";
  }

  if (yawning) {
    return "Yawning";
  }

  return activeModels.join("+");
}

// This pipeline keeps worklet work bounded: detect once, extract a few crops, then run at most
// three model branches before dynamically fusing the active scores.
export function runVisionInferencePipeline(
  frame: Frame,
  models: MonitoringModels,
  detectFaces: VisionCameraFaceDetectorWorklet | null,
  resize: ResizeFunction,
): VisionInferenceSnapshot {
  "worklet";

  const failureReasons: VisionInferenceSnapshot["failureReasons"] = {};
  let faceResult: FaceDetectionResult;

  try {
    faceResult = detectPrimaryFace(frame, detectFaces, FACE_CONFIDENCE_THRESHOLD);
  } catch (error) {
    faceResult = {
      confidence: 0,
      error: String(error),
      ok: false,
      reason: "runtime_error",
    };
  }

  if (!faceResult.ok) {
    failureReasons.faceDetection = faceResult.reason;
  }

  const extractedRegions = extractFaceRegions(
    frame,
    faceResult.ok ? faceResult.face : null,
    resize,
  );

  let eyeBranch;
  try {
    eyeBranch = inferEyeBranch(
      models.eyeModel,
      extractedRegions.leftEye,
      extractedRegions.rightEye,
    );
  } catch (error) {
    eyeBranch = {
      confidence: 0,
      eyeClosed: false,
      failureReason: "runtime_error" as const,
      result: EMPTY_BINARY_RESULT,
    };
  }

  if (eyeBranch.failureReason) {
    failureReasons.eye = eyeBranch.failureReason;
  }

  let mouthBranch;
  try {
    mouthBranch = inferMouthBranch(models.mouthModel, extractedRegions.mouth);
  } catch (error) {
    mouthBranch = {
      confidence: 0,
      failureReason: "runtime_error" as const,
      result: EMPTY_BINARY_RESULT,
      yawning: false,
    };
  }

  if (mouthBranch.failureReason) {
    failureReasons.mouth = mouthBranch.failureReason;
  }

  let fallbackBranch;
  try {
    fallbackBranch = inferFallbackBranch(models.fallbackModel, extractedRegions.fallback);
  } catch (error) {
    fallbackBranch = {
      confidence: 0,
      failureReason: "runtime_error" as const,
      parsed: parseClassifierOutput([]),
      score: 0,
    };
  }

  if (fallbackBranch.failureReason) {
    failureReasons.fallback = fallbackBranch.failureReason;
  }

  const fusion = fuseActiveModelScores({
    eye: {
      active: eyeBranch.result.active,
      confidence: eyeBranch.confidence,
      score: eyeBranch.result.score,
    },
    fallback: {
      active: !fallbackBranch.failureReason,
      confidence: fallbackBranch.confidence,
      score: fallbackBranch.score,
    },
    mouth: {
      active: mouthBranch.result.active,
      confidence: mouthBranch.confidence,
      score: mouthBranch.result.score,
    },
  });

  const eyeClosed = eyeBranch.result.active
    ? eyeBranch.eyeClosed
    : fallbackBranch.parsed.eyeClosed;
  const yawning = mouthBranch.result.active
    ? mouthBranch.yawning
    : fallbackBranch.parsed.yawning;

  const confidenceCandidates = [
    eyeBranch.confidence,
    mouthBranch.confidence,
    fallbackBranch.confidence,
    faceResult.ok ? faceResult.face.confidence : 0,
  ];
  let maxConfidence = 0;
  for (const confidence of confidenceCandidates) {
    maxConfidence = Math.max(maxConfidence, confidence);
  }

  return {
    activeModels: fusion.activeModels,
    confidence: maxConfidence,
    eyeClosed,
    eyeScore: eyeBranch.result.score,
    faceDetected: faceResult.ok,
    fallbackScore: fallbackBranch.score,
    failureReasons,
    finalScore: fusion.finalScore,
    inferenceAt: Date.now(),
    label: buildDetectionLabel(eyeClosed, yawning, fusion.activeModels),
    probabilities: fallbackBranch.parsed.probabilities,
    yawning,
    yawnScore: mouthBranch.result.score,
  };
}
