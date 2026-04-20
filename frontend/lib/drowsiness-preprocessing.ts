import {
  MODEL_INPUT_CHANNELS,
  MODEL_INPUT_HEIGHT,
  MODEL_INPUT_WIDTH,
} from "./drowsiness-model";
import type { Frame } from "react-native-vision-camera";

export const MODEL_INPUT_PIXELS =
  MODEL_INPUT_WIDTH * MODEL_INPUT_HEIGHT * MODEL_INPUT_CHANNELS;

type ResizeFunction = (
  frame: Frame,
  options: {
    dataType: "float32";
    pixelFormat: "rgb";
    scale: { height: number; width: number };
    rotation?: "0deg" | "90deg" | "180deg" | "270deg";
    mirror?: boolean;
  },
) => Float32Array;

// Map VisionCamera frame orientation to the clockwise rotation needed to make
// the image upright. Android front-camera sensors typically output in landscape,
// so frames arrive as 'landscapeLeft' and need a 90° CW correction.
function orientationToRotation(
  orientation: string,
): "0deg" | "90deg" | "180deg" | "270deg" {
  "worklet";
  if (orientation === "landscapeLeft") return "90deg";
  if (orientation === "landscapeRight") return "270deg";
  if (orientation === "portraitUpsideDown") return "180deg";
  return "0deg";
}

export function preprocessCameraFrame(frame: Frame, resize: ResizeFunction) {
  "worklet";

  const input = resize(frame, {
    scale: {
      width: MODEL_INPUT_WIDTH,
      height: MODEL_INPUT_HEIGHT,
    },
    pixelFormat: "rgb",
    dataType: "float32",
    rotation: orientationToRotation(frame.orientation),
    mirror: frame.isMirrored,
  });

  for (let index = 0; index < input.length; index += 1) {
    input[index] = input[index] / 255;
  }

  return input;
}
