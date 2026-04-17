export type DriverStatus = "ACTIVE" | "DROWSY";

export type FusionScoreInput = {
  cameraScore: number;
  eyeScore: number;
  fallbackScore: number;
  gripScore: number;
  yawnScore: number;
};

export type FusionScoreResult = FusionScoreInput & {
  finalScore: number;
  status: DriverStatus;
};

const SMOOTHING_PREVIOUS_WEIGHT = 0.8;
const SMOOTHING_CURRENT_WEIGHT = 0.2;
const CAMERA_FUSION_WEIGHT = 0.6;
const GRIP_FUSION_WEIGHT = 0.4;
const DROWSY_THRESHOLD = 0.5;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const smoothScore = (previousScore: number, currentScore: number) =>
  SMOOTHING_PREVIOUS_WEIGHT * clamp01(previousScore) +
  SMOOTHING_CURRENT_WEIGHT * clamp01(currentScore);

export function computeFusionScore({
  cameraScore,
  eyeScore,
  fallbackScore,
  gripScore,
  yawnScore,
}: FusionScoreInput): FusionScoreResult {
  const normalizedCameraScore = clamp01(cameraScore);
  const normalizedEyeScore = clamp01(eyeScore);
  const normalizedFallbackScore = clamp01(fallbackScore);
  const normalizedYawnScore = clamp01(yawnScore);
  const normalizedGripScore = clamp01(gripScore);
  let finalScore =
    CAMERA_FUSION_WEIGHT * normalizedCameraScore +
    GRIP_FUSION_WEIGHT * normalizedGripScore;

  if (normalizedEyeScore > 0.7) {
    finalScore += 0.1;
  }

  if (normalizedEyeScore > 0.5 && normalizedYawnScore > 0.5) {
    finalScore += 0.1;
  }

  if (normalizedFallbackScore > 0.8) {
    finalScore += 0.05;
  }

  finalScore = clamp01(finalScore);

  return {
    cameraScore: normalizedCameraScore,
    eyeScore: normalizedEyeScore,
    fallbackScore: normalizedFallbackScore,
    finalScore,
    gripScore: normalizedGripScore,
    status: finalScore > DROWSY_THRESHOLD ? "DROWSY" : "ACTIVE",
    yawnScore: normalizedYawnScore,
  };
}
