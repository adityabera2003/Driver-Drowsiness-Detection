export const MODEL_INPUT_WIDTH = 145;
export const MODEL_INPUT_HEIGHT = 145;
export const MODEL_INPUT_CHANNELS = 3;
export const MODEL_LABELS = ["yawn", "no_yawn", "Closed", "Open"] as const;
export const MODEL_OUTPUT_SIZE = MODEL_LABELS.length;

export type DrowsinessLabel = (typeof MODEL_LABELS)[number];

export type DrowsinessFrameResult = {
  confidence: number;
  eyeClosed: boolean;
  isDrowsy: boolean;
  label: DrowsinessLabel;
  probabilities: readonly number[];
  yawning: boolean;
};

function isNumericTensor(value: unknown): value is ArrayLike<number | bigint> {
  "worklet";

  return typeof value === "object" && value !== null && "length" in value;
}

function readProbability(tensor: ArrayLike<number | bigint>, index: number) {
  "worklet";

  return Number(tensor[index] ?? 0);
}

export function parseClassifierOutput(outputs: unknown[]): DrowsinessFrameResult {
  "worklet";

  const firstTensor = outputs[0];

  if (!isNumericTensor(firstTensor) || firstTensor.length < MODEL_OUTPUT_SIZE) {
    return {
      confidence: 0,
      eyeClosed: false,
      isDrowsy: false,
      label: "Open",
      probabilities: [0, 0, 0, 0],
      yawning: false,
    };
  }

  let bestIndex = 0;
  let bestProbability = readProbability(firstTensor, 0);
  const probabilities = [
    bestProbability,
    readProbability(firstTensor, 1),
    readProbability(firstTensor, 2),
    readProbability(firstTensor, 3),
  ];

  for (let index = 1; index < MODEL_OUTPUT_SIZE; index += 1) {
    const probability = probabilities[index];

    if (probability > bestProbability) {
      bestIndex = index;
      bestProbability = probability;
    }
  }

  const label = MODEL_LABELS[bestIndex];
  const eyeClosed = label === "Closed";
  const yawning = label === "yawn";

  return {
    confidence: bestProbability,
    eyeClosed,
    isDrowsy: eyeClosed || yawning,
    label,
    probabilities,
    yawning,
  };
}
