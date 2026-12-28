import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const app = dirname(fileURLToPath(import.meta.url));
const repository = resolve(app, "../..");

/**
 * The Boox app uses newer versions of these packages, and npm puts those in the
 * repository's root. Shared code has to get this app's copy, from this app's folder.
 */
const OWN = /^(react|react-native-macos|scheduler|expo)(\/|$)/;
/** Expo's packages share these. Their right versions sit inside this app's `expo`. */
const EXPO_OWN = /^(expo-modules-core|expo-asset|expo-constants)(\/|$)/;

export default mergeConfig(getDefaultConfig(app), {
  watchFolders: [repository],
  resolver: {
    platforms: ["macos", "ios"],
    unstable_enablePackageExports: true,
    nodeModulesPaths: [resolve(app, "node_modules"), resolve(repository, "node_modules")],
    resolveRequest(context, name, platform) {
      const target = name.replace(/^react-native(?=\/|$)/, "react-native-macos");
      const from = OWN.test(target) ? "index.ts" : EXPO_OWN.test(target) ? "node_modules/expo/package.json" : null;
      return context.resolveRequest(from ? { ...context, originModulePath: resolve(app, from) } : context, target, platform);
    },
  },
});
