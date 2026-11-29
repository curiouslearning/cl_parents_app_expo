const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Keep Metro's file watcher out of directories that hold no importable
// source. `resolver.blockList` is forwarded to metro-file-map's
// `ignorePattern`, which controls both the initial crawl and the live
// watcher, so no separate `watcher.*` config is needed.
config.resolver.blockList = [
  /\.git[\\/].*/,
  /\.cache[\\/].*/,
  /\.expo[\\/]types/,
  /(\/__tests__\/.*)$/,
];

// Bundle Rive animation files (animated child avatars) as static assets.
config.resolver.assetExts.push('riv');

module.exports = config;
