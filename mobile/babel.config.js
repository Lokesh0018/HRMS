module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // react-native-worklets/plugin must be listed last. Required by
    // react-native-reanimated 4 (pulled in by expo-router).
    plugins: ['react-native-worklets/plugin'],
  };
};
