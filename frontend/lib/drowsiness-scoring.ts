export type DriverStatus = "ACTIVE" | "DROWSY";

export type FusionScoreInput = {
  eyeScore: number;
  gripScore: number;
  yawnScore: number;
};

export type FusionScoreResult = FusionScoreInput & {
  cameraScore: number;
  finalScore: number;
  status: DriverStatus;
};

const SMOOTHING_PREVIOUS_WEIGHT = 0.8;
const SMOOTHING_CURRENT_WEIGHT = 0.2;
const EYE_CAMERA_WEIGHT = 0.7;
const YAWN_CAMERA_WEIGHT = 0.3;
const CAMERA_FUSION_WEIGHT = 0.6;
const GRIP_FUSION_WEIGHT = 0.4;
const DROWSY_THRESHOLD = 0.5;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const smoothScore = (previousScore: number, currentScore: number) =>
  SMOOTHING_PREVIOUS_WEIGHT * clamp01(previousScore) +
  SMOOTHING_CURRENT_WEIGHT * clamp01(currentScore);

export function computeFusionScore({
  eyeScore,
  gripScore,
  yawnScore,
}: FusionScoreInput): FusionScoreResult {
  const normalizedEyeScore = clamp01(eyeScore);
  const normalizedYawnScore = clamp01(yawnScore);
  const normalizedGripScore = clamp01(gripScore);
  const cameraScore =
    EYE_CAMERA_WEIGHT * normalizedEyeScore +
    YAWN_CAMERA_WEIGHT * normalizedYawnScore;
  let finalScore =
    CAMERA_FUSION_WEIGHT * cameraScore +
    GRIP_FUSION_WEIGHT * normalizedGripScore;

  if (normalizedEyeScore > 0.7) {
    finalScore += 0.1;
  }

  if (normalizedEyeScore > 0.5 && normalizedYawnScore > 0.5) {
    finalScore += 0.1;
  }

  finalScore = clamp01(finalScore);

  return {
    cameraScore,
    eyeScore: normalizedEyeScore,
    finalScore,
    gripScore: normalizedGripScore,
    status: finalScore > DROWSY_THRESHOLD ? "DROWSY" : "ACTIVE",
    yawnScore: normalizedYawnScore,
  };
}
