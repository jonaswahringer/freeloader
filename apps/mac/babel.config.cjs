module.exports = {
  presets: ["module:@react-native/babel-preset"],
  // Zod uses `export * as`, which Hermes doesn't know.
  plugins: ["@babel/plugin-transform-export-namespace-from"],
};
