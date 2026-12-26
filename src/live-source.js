import { mapMetrics, REQUESTED } from './live-map.js';

const STOP_TIMEOUT = 3000;

const stopTracks = (stream) => {
  for (const track of stream?.getTracks?.() ?? []) track.stop();
};

const within = (promise, ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    Promise.resolve(promise)
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });

/**
 * One consented camera session. The SDK class and decoder are passed in, so the
 * tests can drive this with a fake and the demo can never reach it by accident.
 */
export class LiveSource {
  constructor({ Sdk, decode, apiKey, consent, telemetry = false, clock, onEvent }) {
    Object.assign(this, { Sdk, decode, apiKey, consent, telemetry, clock, onEvent });
    this.sdk = null;
    this.stream = null;
    this.unreadable = 0;
  }

  async start() {
    if (this.sdk) throw new Error('This session is already running');
    // One agreement covers one start. Starting again needs a new one.
    const agreed = this.consent?.adult === true && this.consent?.agree === true;
    this.consent = null;
    if (!agreed) throw Object.assign(new Error('Consent is missing'), { code: 'NO_CONSENT' });
    const sdk = new this.Sdk({
      apiKey: this.apiKey,
      requestedMetrics: [...REQUESTED],
      enableAccumulatedOutput: false,
      enableTelemetry: this.telemetry === true,
    });
    this.apiKey = '';
    this.sdk = sdk;
    // After stop(), late events from this client must change nothing.
    const current = () => this.sdk === sdk;

    sdk.on('streamAvailable', (stream) => {
      if (!current()) {
        stopTracks(stream);
        return;
      }
      this.stream = stream;
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          if (current()) this.onEvent({ type: 'error', error: { code: 'TRACK_ENDED' } });
        });
      }
      this.onEvent({ type: 'stream', stream });
    });
    sdk.on('processingStatus', (status) => {
      if (current() && status === 3) this.onEvent({ type: 'running' });
    });
    sdk.on('validationStatus', (code) => {
      if (current()) this.onEvent({ type: 'hint', code });
    });
    sdk.on('metrics', (buf) => {
      if (current()) this.#read(buf);
    });
    sdk.on('error', (code, message) => {
      if (current()) this.onEvent({ type: 'error', error: { code, message } });
    });

    try {
      await sdk.start();
    } catch (error) {
      if (current()) await this.stop();
      throw error;
    }
    if (!current()) {
      // Stop was pressed while the camera was still opening.
      try {
        sdk.destroy();
      } catch {
        // Already destroyed by stop().
      }
    }
  }

  #read(buf) {
    let metrics;
    try {
      metrics = this.decode(buf);
    } catch {
      if (++this.unreadable === 5) this.onEvent({ type: 'error', error: { code: 'DECODE' } });
      return;
    }
    this.unreadable = 0;
    const { samples, rate } = mapMetrics(metrics);
    if (samples.length) this.onEvent({ type: 'samples', samples, wall: this.clock() });
    if (rate) this.onEvent({ type: 'rate', ...rate });
  }

  /** The camera goes dark first. Tidying up the SDK comes second. */
  async stop() {
    const { sdk, stream } = this;
    this.sdk = null;
    this.stream = null;
    this.apiKey = '';
    stopTracks(stream);
    if (!sdk) return;
    await within((async () => sdk.stop())(), STOP_TIMEOUT);
    try {
      sdk.destroy();
    } catch {
      // Nothing left to release.
    }
  }
}
