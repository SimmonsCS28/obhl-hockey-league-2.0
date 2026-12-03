const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Share the site's dependency-free league selection and Central time helpers.
config.watchFolders.push(path.resolve(__dirname, '../frontend/src/utils'));
module.exports = config;
