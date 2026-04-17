export const DEFAULT_MODEL_WEIGHTS = {
  eye: 0.5,
  fallback: 0.2,
  mouth: 0.3,
} as const;

export type VisionModelName = keyof typeof DEFAULT_MODEL_WEIGHTS;

export type VisionBranchState = {
  active: boolean;
  confidence: number;
  score: number;
};

export type DynamicFusionInput = Record<VisionModelName, VisionBranchState>;

export type DynamicFusionResult = {
  activeModels: VisionModelName[];
  finalScore: number;
  normalizedWeights: Record<VisionModelName, number>;
};

function clamp01(value: number) {
  "worklet";

  return Math.min(1, Math.max(0, value));
}

export function fuseActiveModelScores(input: DynamicFusionInput): DynamicFusionResult {
  "worklet";

  const activeModels = (Object.keys(DEFAULT_MODEL_WEIGHTS) as VisionModelName[]).filter(
    (modelName) => input[modelName].active,
  );

  if (activeModels.length === 0) {
    return {
      activeModels: [],
      finalScore: 0,
      normalizedWeights: {
        eye: 0,
        fallback: 0,
        mouth: 0,
      },
    };
  }

  let totalWeight = 0;
  for (const modelName of activeModels) {
    totalWeight += DEFAULT_MODEL_WEIGHTS[modelName];
  }

  const normalizedWeights = {
    eye: 0,
    fallback: 0,
    mouth: 0,
  };

  let finalScore = 0;
  for (const modelName of activeModels) {
    const normalizedWeight = DEFAULT_MODEL_WEIGHTS[modelName] / totalWeight;
    normalizedWeights[modelName] = normalizedWeight;
    finalScore += normalizedWeight * clamp01(input[modelName].score);
  }

  return {
    activeModels,
    finalScore: clamp01(finalScore),
    normalizedWeights,
  };
}
