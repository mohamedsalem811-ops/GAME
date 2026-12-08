// Expo Go can only open updates whose runtime is the SDK it ships with.
// EXPO_GO=1 publishes a copy of the app for Expo Go; normal builds keep app.json's runtime.
// GOOGLE_SERVICES_JSON: the Firebase file for Android push, stored as a file variable on
// expo.dev (never in the repository). Without it the app works and checks for news itself.
module.exports = ({ config }) => {
  if (process.env.EXPO_GO === '1') return { ...config, runtimeVersion: `exposdk:${config.sdkVersion ?? '58.0.0'}` };
  if (process.env.GOOGLE_SERVICES_JSON) return { ...config, android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON } };
  return config;
};
