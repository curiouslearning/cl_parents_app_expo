module.exports = function (api) {
  api.cache(true);
  return {
    // babel-preset-expo 58 transforms `import.meta` by default (the option
    // was `unstable_transformImportMeta` up to SDK 54).
    presets: ["babel-preset-expo"],
  };
};
