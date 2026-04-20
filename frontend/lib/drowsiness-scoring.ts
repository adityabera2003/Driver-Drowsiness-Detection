export type DriverStatus = "ACTIVE" | "DROWSY";

export type FusionScoreInput = {
  eyeScore: number;
  gripScore: number;
  yawnScore: number;
  /** false when camera is off or no frames received yet */
  cameraAvailable?: boolean;
  /** false when grip sensor is not connected */
  gripAvailable?: boolean;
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
  cameraAvailable = true,
  gripAvailable = true,
}: FusionScoreInput): FusionScoreResult {
  const normalizedEyeScore = clamp01(eyeScore);
  const normalizedYawnScore = clamp01(yawnScore);
  const normalizedGripScore = clamp01(gripScore);
  const cameraScore =
    EYE_CAMERA_WEIGHT * normalizedEyeScore +
    YAWN_CAMERA_WEIGHT * normalizedYawnScore;

  // Redistribute weights: if one source is unavailable the other takes 100%
  let cameraWeight = CAMERA_FUSION_WEIGHT;
  let gripWeight = GRIP_FUSION_WEIGHT;
  if (!cameraAvailable && gripAvailable) {
    cameraWeight = 0;
    gripWeight = 1;
  } else if (cameraAvailable && !gripAvailable) {
    cameraWeight = 1;
    gripWeight = 0;
  }

  let finalScore = cameraWeight * cameraScore + gripWeight * normalizedGripScore;

  // Eye closure bonus
  if (cameraAvailable && normalizedEyeScore > 0.7) {
    finalScore += 0.1;
  }

  // Yawning is a strong acute signal — override so it can reach the DROWSY
  // threshold on its own (pure weighted contribution only reaches ~0.3).
  if (cameraAvailable && normalizedYawnScore > 0.5) {
    finalScore = Math.max(finalScore, DROWSY_THRESHOLD + 0.05);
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
