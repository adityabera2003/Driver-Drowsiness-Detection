import { loadTensorflowModel } from "react-native-fast-tflite";

export async function loadModel() {
try {


const model = await loadTensorflowModel(
  require("../assets/models/drowsiness_model.tflite")
);

console.log("TFLite model loaded successfully");

return model;


} catch (error) {
console.log("Model loading failed:", error);
throw error;
}
}
