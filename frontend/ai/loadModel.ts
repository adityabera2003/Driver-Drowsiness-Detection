import { Platform } from "react-native";
import { loadTensorflowModel, TensorflowModelDelegate } from "react-native-fast-tflite";

const MODEL_ASSET = require("../assets/models/drowsiness_model.tflite");

const DELEGATE_CANDIDATES: TensorflowModelDelegate[] =
  Platform.OS === "android"
    ? ["android-gpu", "nnapi", "default"]
    : Platform.OS === "ios"
      ? ["core-ml", "metal", "default"]
      : ["default"];

export async function loadModel() {
  let lastError: unknown;

  for (const delegate of DELEGATE_CANDIDATES) {
    try {
      const model = await loadTensorflowModel(MODEL_ASSET, delegate);
      console.log(`TFLite model loaded with ${delegate} delegate`);
      return model;
    } catch (error) {
      lastError = error;
      console.log(`Model loading failed for ${delegate} delegate`, error);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Unable to load TFLite model.");
}
