// Expo Go can only open updates whose runtime is the SDK it ships with.
// EXPO_GO=1 publishes a copy of the app for Expo Go; normal builds keep app.json's runtime.
// GOOGLE_SERVICES_JSON: the Firebase file for Android push, stored as a file variable on
// expo.dev (never in the repository). Without it the app works and checks for news itself.
// GOOGLE_MAPS_ANDROID_KEY / GOOGLE_MAPS_IOS_KEY: the map keys, stored on expo.dev (and as GitHub
// secrets for the iPhone build); never in the repository. Without them the map stays blank.
module.exports = ({ config }) => {
  if (process.env.EXPO_GO === '1') return { ...config, runtimeVersion: `exposdk:${config.sdkVersion ?? '58.0.0'}` };
  const android = process.env.GOOGLE_SERVICES_JSON ? { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : config.android;
  const maps = [
    'react-native-maps',
    {
      androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_ANDROID_KEY || undefined,
      iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_IOS_KEY || undefined,
    },
  ];
  // Builds made outside expo.dev (the iPhone build on GitHub) name their update channel here.
  const updates = process.env.UPDATES_CHANNEL
    ? { ...config.updates, requestHeaders: { ...config.updates?.requestHeaders, 'expo-channel-name': process.env.UPDATES_CHANNEL } }
    : config.updates;
  return { ...config, android, updates, plugins: [...(config.plugins ?? []), maps] };
};
