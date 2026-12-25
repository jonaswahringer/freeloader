import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const app = dirname(fileURLToPath(import.meta.url));
const repository = resolve(app, "../..");

/** The Boox app uses newer React Native and Expo versions. These names have to lead to this app's copies. */
const FROM = [
  // Expo and shared code say "react-native", and Babel puts "@babel/runtime" into every file.
  { names: /^(react-native-macos|@babel\/runtime)(\/|$)/, file: resolve(app, "index.ts") },
  // Expo's packages use these without declaring them. The right versions belong to this app's `expo`.
  { names: /^(expo-modules-core|expo-asset|expo-constants)(\/|$)/, file: realpathSync(resolve(app, "node_modules/expo/package.json")) },
];

export default mergeConfig(getDefaultConfig(app), {
  watchFolders: [repository],
  resolver: {
    platforms: ["macos", "ios"],
    unstable_enablePackageExports: true,
    resolveRequest(context, name, platform) {
      const target = name.replace(/^react-native(?=\/|$)/, "react-native-macos");
      const from = FROM.find(({ names }) => names.test(target));
      return context.resolveRequest(from ? { ...context, originModulePath: from.file } : context, target, platform);
    },
  },
});
