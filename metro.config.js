const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const {
  readApiOrigins,
  validateApiOrigin,
} = require('./config/api-origin-policy');
const {createMetroDevConfigMiddleware} = require('./config/metro-dev-config-middleware');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const defaults = getDefaultConfig(__dirname);
// Development checkouts may expose the shared dependency installation through
// a Windows junction. Metro must watch the junction target to resolve packages
// such as @babel/runtime from that supported dependency layout.
const dependencyRoot = fs.realpathSync(path.join(__dirname, 'node_modules'));
// Snapshot at Metro startup; restart Metro after changing the host environment.
const origins = readApiOrigins(process.env);
const fingerprint = createHash('sha256')
  .update(JSON.stringify(origins))
  .digest('hex');
const config = {
  watchFolders: [...new Set([...(defaults.watchFolders ?? []), dependencyRoot])],
  cacheVersion: `${defaults.cacheVersion}:api-origins-v1:${fingerprint}`,
  server: {
    enhanceMiddleware(middleware) {
      return createMetroDevConfigMiddleware(middleware, origins.development);
    },
  },
  transformer: {
    async getTransformOptions(...args) {
      const development = args[1].dev === true;
      validateApiOrigin(
        development ? origins.development : origins.release,
        development
      );
      return defaults.transformer.getTransformOptions(...args);
    },
  },
};

module.exports = mergeConfig(defaults, config);
