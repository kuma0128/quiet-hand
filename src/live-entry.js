// Bundled to dist/live.js. The page requests that file only after consent.
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { SmartSpectraSDK } from '@smartspectra/node-sdk/renderer';
import { LiveSource } from './live-source.js';

globalThis.QuietHandLive = {
  version: SmartSpectraSDK.version,
  create(options) {
    if (!globalThis.__smartspectraBridge) {
      throw Object.assign(new Error('SmartSpectra bridge is missing'), { code: 'NO_BRIDGE' });
    }
    return new LiveSource({ ...options, Sdk: SmartSpectraSDK, decode: decodeMetrics });
  },
};
