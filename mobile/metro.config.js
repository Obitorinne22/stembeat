// Expo's defaults, plus .onnx as an asset: the graphs that split songs in the phone (lib/localSplit).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('onnx');

module.exports = config;
