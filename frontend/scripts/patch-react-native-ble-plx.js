const fs = require("fs");
const path = require("path");

const blePlxBuildGradlePath = path.join(
  __dirname,
  "..",
  "node_modules",
  "react-native-ble-plx",
  "android",
  "build.gradle",
);

const pinnedBuildscript = `buildscript {
  repositories {
    google()
    mavenCentral()
  }

  dependencies {
    classpath "com.android.tools.build:gradle:8.8.0"
  }
}

`;

if (fs.existsSync(blePlxBuildGradlePath)) {
  const source = fs.readFileSync(blePlxBuildGradlePath, "utf8");

  if (source.includes(pinnedBuildscript)) {
    fs.writeFileSync(blePlxBuildGradlePath, source.replace(pinnedBuildscript, ""), "utf8");
    console.log("Patched react-native-ble-plx Android build.gradle");
  }
}

const resizePluginPackageJsonPath = path.join(
  __dirname,
  "..",
  "node_modules",
  "vision-camera-resize-plugin",
  "package.json",
);

if (fs.existsSync(resizePluginPackageJsonPath)) {
  const packageJson = JSON.parse(fs.readFileSync(resizePluginPackageJsonPath, "utf8"));

  if (packageJson.codegenConfig?.name === "RNVisionCameraResizePluginSpec") {
    packageJson.codegenConfig.name = "RNVCRP";
    fs.writeFileSync(
      resizePluginPackageJsonPath,
      `${JSON.stringify(packageJson, null, 2)}\n`,
      "utf8",
    );
    console.log("Patched vision-camera-resize-plugin codegen name for Windows CMake paths");
  }
}
