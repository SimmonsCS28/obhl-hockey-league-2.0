const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Share the site's dependency-free league selection and Central time helpers.
config.watchFolders.push(
  path.resolve(__dirname, '../frontend/src/constants'),
  path.resolve(__dirname, '../frontend/src/utils'),
  path.resolve(__dirname, '../frontend/src/components/livescore'),
  path.resolve(__dirname, '../frontend/src/assets/images'),
);
// The shared logo resolves React Native's asset registry from the phone installation.
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
