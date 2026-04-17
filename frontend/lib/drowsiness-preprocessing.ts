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
    scale: {
      height: number;
      width: number;
    };
  },
) => Float32Array;

export function preprocessCameraFrame(frame: Frame, resize: ResizeFunction) {
  "worklet";

  return resize(frame, {
    scale: {
      width: MODEL_INPUT_WIDTH,
      height: MODEL_INPUT_HEIGHT,
    },
    pixelFormat: "rgb",
    dataType: "float32",
  });
}
