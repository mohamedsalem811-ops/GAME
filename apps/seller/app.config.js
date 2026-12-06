// Expo Go can only open updates whose runtime is the SDK it ships with.
// EXPO_GO=1 publishes a copy of the app for Expo Go; normal builds keep app.json's runtime.
module.exports = ({ config }) =>
  process.env.EXPO_GO === '1'
    ? { ...config, runtimeVersion: `exposdk:${config.sdkVersion ?? '58.0.0'}` }
    : config;
