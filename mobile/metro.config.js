const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// The S3 CommonJS entry embeds the Node HTTP handler. Metro needs the
// SDK's ESM entry and its native runtime configuration on mobile.
const s3Directory = path.dirname(require.resolve('@aws-sdk/client-s3/package.json'));
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === '@aws-sdk/client-s3') {
    return context.resolveRequest(context, path.join(s3Directory, 'dist-es/index.js'), platform);
  }
  if (moduleName === './runtimeConfig' && context.originModulePath.startsWith(path.join(s3Directory, 'dist-es') + path.sep)) {
    const runtime = platform === 'web' ? 'runtimeConfig.browser.js' : 'runtimeConfig.native.js';
    return context.resolveRequest(context, path.join(s3Directory, 'dist-es', runtime), platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
