import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { explain, mapMetrics, readHint, REQUESTED, toNumber } from '../src/live-map.js';
import { LiveSource } from '../src/live-source.js';

// All but one of these tests use a stand-in for the SDK. They check our side of
// the contract. They say nothing about whether a real camera reading is accurate.

const CONSENT = Object.freeze({ adult: true, agree: true });

/** What SDK 3.5.0 throws when getUserMedia fails: a plain Error with a cause. */
const cameraError = (name) =>
  Object.assign(new Error(`Failed to acquire default camera (${name})`), {
    cause: new DOMException('from the browser', name),
  });

function fakeStream() {
  const track = {
    stopped: false,
    stop() {
      track.stopped = true;
    },
    addEventListener(_name, fn) {
      track.ended = fn;
    },
  };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

function setup({ start = async () => {}, stop = async () => {}, telemetry, consent = CONSENT } = {}) {
  const made = [];
  class FakeSdk {
    constructor(options) {
      this.options = options;
      this.handlers = {};
      this.calls = [];
      made.push(this);
    }
    on(name, fn) {
      this.handlers[name] = fn;
      return this;
    }
    start() {
      this.calls.push('start');
      return start(this);
    }
    stop() {
      this.calls.push('stop');
      return stop(this);
    }
    destroy() {
      this.calls.push('destroy');
    }
  }
  const events = [];
  const source = new LiveSource({
    Sdk: FakeSdk,
    decode: (buf) => {
      if (buf === 'bad') throw new Error('malformed');
      return buf;
    },
    apiKey: 'test-key',
    consent,
    telemetry,
    clock: () => 42,
    onEvent: (e) => events.push(e),
  });
  return { source, events, made };
}

test('without both agreements the SDK is never created', async () => {
  for (const consent of [null, {}, { agree: true }, { adult: true }, { adult: true, agree: 'yes' }]) {
    const { source, made } = setup({ consent });
    await assert.rejects(source.start(), { code: 'NO_CONSENT' });
    assert.equal(made.length, 0);
  }
});

test('one agreement covers one start, so a retry needs a new one', async () => {
  const { source, made } = setup({
    start: async () => {
      throw cameraError('NotReadableError');
    },
  });
  await assert.rejects(source.start(), { message: /Failed to acquire/ });
  await assert.rejects(source.start(), { code: 'NO_CONSENT' });
  assert.equal(made.length, 1);
});

test('asks for breathing only, with telemetry off by default', async () => {
  const { source, made } = setup();
  await source.start();
  assert.deepEqual(made[0].options.requestedMetrics, [0, 2]);
  assert.equal(made[0].options.enableTelemetry, false);
  assert.deepEqual([...REQUESTED], [0, 2]);
});

test('telemetry turns on only when chosen', async () => {
  const { source, made } = setup({ telemetry: true });
  await source.start();
  assert.equal(made[0].options.enableTelemetry, true);
});

test('stopping releases the camera first, then the SDK, and forgets the key', async () => {
  let stoppedBeforeSdk = false;
  const stream = fakeStream();
  const { source, made } = setup({
    stop: async () => {
      stoppedBeforeSdk = stream.track.stopped;
    },
  });
  await source.start();
  made[0].handlers.streamAvailable(stream);
  await source.stop();
  assert.equal(stoppedBeforeSdk, true);
  assert.deepEqual(made[0].calls, ['start', 'stop', 'destroy']);
  assert.equal(source.apiKey, '');
});

test('a camera that opens after stop was pressed is closed again', async () => {
  let open;
  const { source, events, made } = setup({ start: () => new Promise((resolve) => (open = resolve)) });
  const starting = source.start();
  await source.stop();
  const late = fakeStream();
  made[0].handlers.streamAvailable(late);
  open();
  await starting;
  assert.equal(late.track.stopped, true);
  assert.equal(events.length, 0);
});

test('late data after stop changes nothing', async () => {
  const { source, events, made } = setup();
  await source.start();
  await source.stop();
  made[0].handlers.metrics({ breathing: { upperTrace: [{ timestamp: 1, value: 1, stable: true }] } });
  made[0].handlers.error(8, 'late');
  assert.equal(events.length, 0);
});

test('an SDK that never answers stop cannot hang the app', { timeout: 6000 }, async () => {
  const { source, made } = setup({ stop: () => new Promise(() => {}) });
  await source.start();
  await source.stop();
  assert.equal(made[0].calls.at(-1), 'destroy');
});

test('a failed start cleans up and reports why', async () => {
  const { source, made } = setup({
    start: async () => {
      throw cameraError('NotAllowedError');
    },
  });
  await assert.rejects(source.start(), (error) => {
    assert.equal(explain(error).title, 'The camera is blocked');
    return true;
  });
  assert.ok(made[0].calls.includes('destroy'));
});

// The one test that uses Presage's own renderer class, so a change in how it
// reports camera failures shows up here. The camera call, the bridge to the
// native runtime and the browser globals are all stubs. Nothing is opened.
test('the installed SDK reports a camera failure in the shape we read', async (t) => {
  const { SmartSpectraSDK } = createRequire(import.meta.url)('@smartspectra/node-sdk/renderer');
  let failure;
  let receive;
  const sent = [];
  const stub = (target, name, value) => {
    const before = Object.getOwnPropertyDescriptor(target, name);
    Object.defineProperty(target, name, { value, configurable: true });
    t.after(() => (before ? Object.defineProperty(target, name, before) : delete target[name]));
  };
  stub(globalThis, 'MediaStreamTrackProcessor', class {});
  stub(globalThis, 'navigator', { mediaDevices: { getUserMedia: () => Promise.reject(failure) } });
  stub(globalThis, 'window', {
    __smartspectraBridge: {
      attach() {},
      close() {},
      onMessage(fn) {
        receive = fn;
      },
      postMessage(message) {
        sent.push(message.kind);
        if (message.replyId !== undefined) receive({ kind: 'ack', replyId: message.replyId, ok: true });
      },
    },
  });

  const titles = {
    NotAllowedError: 'The camera is blocked',
    NotFoundError: 'No camera found',
    NotReadableError: 'The camera is busy',
  };
  for (const [name, title] of Object.entries(titles)) {
    failure = new DOMException('from the browser', name);
    const source = new LiveSource({
      Sdk: SmartSpectraSDK,
      decode: () => ({}),
      apiKey: 'test-key',
      consent: CONSENT,
      clock: () => 0,
      onEvent() {},
    });
    await assert.rejects(source.start(), (error) => {
      assert.equal(explain(error).title, title);
      assert.equal(explain(error).code, name);
      return true;
    });
  }
  assert.ok(!sent.includes('start'));
  assert.ok(!sent.includes('frame'));
});

test('an unplugged camera is reported', async () => {
  const { source, events, made } = setup();
  await source.start();
  const stream = fakeStream();
  made[0].handlers.streamAvailable(stream);
  stream.track.ended();
  assert.equal(events.at(-1).error.code, 'TRACK_ENDED');
});

test('one bad packet is skipped, five in a row are reported', async () => {
  const { source, events, made } = setup();
  await source.start();
  for (let i = 0; i < 4; i++) made[0].handlers.metrics('bad');
  assert.equal(events.length, 0);
  made[0].handlers.metrics('bad');
  assert.equal(events[0].error.code, 'DECODE');
});

test('reads microsecond timestamps in every form protobufjs may use', () => {
  assert.equal(toNumber(5), 5);
  assert.equal(toNumber(5n), 5);
  assert.equal(toNumber({ toNumber: () => 5 }), 5);
  assert.equal(toNumber(null), 0);
  const { samples, rate } = mapMetrics({
    breathing: {
      upperTrace: [{ timestamp: { toNumber: () => 2_500_000 }, value: 0.4, stable: true }, { timestamp: 3_000_000, value: 0.5 }],
      rate: [{ value: 13.5, confidence: 71, stable: true }],
    },
  });
  assert.deepEqual(samples, [
    { t: 2.5, v: 0.4, stable: true },
    { t: 3, v: 0.5, stable: false },
  ]);
  assert.deepEqual(rate, { value: 13.5, confidence: 71, stable: true });
});

test('a packet without breathing is not an error', () => {
  assert.deepEqual(mapMetrics({}), { samples: [], rate: null });
  assert.deepEqual(mapMetrics({ breathing: null }), { samples: [], rate: null });
});

test('framing problems that make a cue untrustworthy block it', () => {
  for (const code of [1, 2, 7, 12]) assert.equal(readHint(code).blocking, true);
  for (const code of [0, 5, 10, 13]) assert.equal(readHint(code).blocking, false);
  assert.equal(readHint(0).text, '');
});

test('every failure gets a next step', () => {
  assert.equal(explain({ code: 2 }).title, 'Presage didn’t accept that key');
  assert.equal(explain({ code: 14 }).next, 'retry');
  assert.equal(explain({ code: 'NO_BRIDGE' }).next, 'none');
  // The SDK's wrapper is a plain Error. The browser's reason is in its cause.
  assert.equal(explain(cameraError('NotAllowedError')).title, 'The camera is blocked');
  assert.equal(explain(cameraError('NotFoundError')).title, 'No camera found');
  assert.equal(explain(cameraError('NotReadableError')).title, 'The camera is busy');
  assert.equal(explain(cameraError('AbortError')).title, 'Something stopped the session');
  assert.equal(explain(cameraError('AbortError')).code, 'AbortError');
  // DOMException NotFoundError has a legacy code of 8, the same as an SDK error.
  assert.equal(explain({ name: 'NotFoundError', code: 8 }).title, 'No camera found');
  assert.equal(explain({ name: 'Error', code: 8 }).title, 'Reading your breathing failed');
  assert.equal(explain(Object.assign(new Error('x'), { name: 'NotAllowedError' })).code, 'NotAllowedError');
  assert.equal(explain(undefined).next, 'retry');
});
