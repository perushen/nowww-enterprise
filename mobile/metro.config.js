/* eslint-disable @typescript-eslint/no-require-imports -- Expo loads Metro configuration as CommonJS. */
const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
// Noah shares pure privacy/history helpers with the server. Include that
// source directory without changing Expo's resolver or dependency selection.
config.watchFolders = [...new Set([...config.watchFolders, path.resolve(__dirname, "../lib")])];
module.exports = config;
