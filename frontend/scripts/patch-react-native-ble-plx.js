const fs = require("fs");
const path = require("path");

const targetPath = path.join(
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

if (!fs.existsSync(targetPath)) {
  process.exit(0);
}

const source = fs.readFileSync(targetPath, "utf8");

if (!source.includes(pinnedBuildscript)) {
  process.exit(0);
}

fs.writeFileSync(targetPath, source.replace(pinnedBuildscript, ""), "utf8");
console.log("Patched react-native-ble-plx Android build.gradle");
