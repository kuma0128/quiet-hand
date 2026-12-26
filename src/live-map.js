// Everything we know about SmartSpectra's numbers, kept apart from the SDK
// itself so it can be tested without a camera, a key or the native runtime.
// Values: @smartspectra/node-sdk 3.5.0 js/index.d.ts and docs/data-types.md.

/** CHEST_BREATHING and BREATHING_RATE. No pulse, no face metrics. */
export const REQUESTED = Object.freeze([0, 2]);

/** int64 fields may arrive as number, bigint or a Long. */
export function toNumber(x) {
  if (x === null || x === undefined) return 0;
  if (typeof x === 'object' && typeof x.toNumber === 'function') return x.toNumber();
  return Number(x);
}

export function mapMetrics(metrics) {
  const breathing = metrics?.breathing;
  const samples = (breathing?.upperTrace ?? []).map((s) => ({
    t: s.timestamp == null ? NaN : toNumber(s.timestamp) / 1e6,
    v: Number(s.value),
    stable: s.stable === true,
  }));
  const rates = breathing?.rate ?? [];
  const last = rates[rates.length - 1];
  const rate = last
    ? {
        value: Number(last.value),
        confidence: Number(last.confidence),
        stable: last.stable === true && Number.isFinite(last.value) &&
          Number.isFinite(last.confidence) && last.confidence >= 45 && last.confidence <= 100,
      }
    : null;
  return { samples, rate };
}

const HINTS = {
  1: 'I can’t see your face. Turn the camera toward you.',
  2: 'Someone else is in view. Quiet Hand is for one person who agreed to it.',
  3: 'Move toward the middle of the picture.',
  4: 'Move a little closer or further away.',
  5: 'It’s too dark. Add light in front of you.',
  6: 'It’s too bright. Turn down the light on your face.',
  7: 'Tilt the camera down until your upper chest is in view.',
  10: 'The camera is adjusting. Hold on a moment.',
  11: 'The camera is running too slowly. Close other camera or video apps.',
  12: 'Too much movement to read your breathing.',
  13: 'Move back a little.',
  14: 'Move a little closer.',
  15: 'You’re too high in the picture. Raise the camera.',
  16: 'You’re too low in the picture. Lower the camera.',
  17: 'Turn to face the camera more directly.',
};

/** Framing problems that make any cue untrustworthy, whatever the trace says. */
const BLOCKING = new Set([1, 2, 7, 12]);
export const MULTIPLE_FACES = 2;

export function readHint(code) {
  return { text: HINTS[code] ?? '', blocking: BLOCKING.has(code) };
}

const PROBLEMS = {
  2: ['Presage didn’t accept that key', 'Check the key in your Presage developer account, then enter it again.', 'retry'],
  3: ['The SDK rejected the settings', 'Check that you installed the pinned SDK version with npm install.', 'retry'],
  4: ['Your Presage credits have run out', 'Check your plan in your Presage developer account. The demo still works.', 'retry'],
  5: ['No connection to Presage', 'The SDK needs the internet to check your key. Reconnect, then try again.', 'retry'],
  6: ['Presage’s server had a problem', 'Wait a minute, then try again.', 'retry'],
  7: ['The camera isn’t available', 'Plug it in, or close the app that is using it, then try again.', 'retry'],
  8: ['Reading your breathing failed', 'Try again. If it keeps happening, restart Quiet Hand.', 'retry'],
  13: ['Your key doesn’t include breathing', 'Check which metrics your Presage plan allows.', 'retry'],
  14: ['The camera is too slow', 'Close other video apps or add light, then try again.', 'retry'],
  NotAllowedError: ['The camera is blocked', 'Allow camera access for desktop apps in your system’s privacy settings, then try again.', 'retry'],
  NotFoundError: ['No camera found', 'Plug in a camera, then try again.', 'retry'],
  NotReadableError: ['The camera is busy', 'Close the app that is using it, then try again.', 'retry'],
  TRACK_ENDED: ['The camera disconnected', 'Plug it back in, then try again. You’ll need to tap in your breath again.', 'retry'],
  DECODE: ['The SDK sent data I can’t read', 'Check that you installed the pinned SDK version with npm install.', 'retry'],
  NO_CONSENT: ['The camera needs your agreement', 'Read the notice and tick both boxes to start.', 'retry'],
  LIVE_BUNDLE_MISSING: ['The camera part isn’t built', 'Close Quiet Hand and run npm start.', 'none'],
  NO_BRIDGE: ['The SDK isn’t available here', 'It supports Windows x64, Apple silicon Macs and Linux x64 or ARM64. Run npm install, then npm start.', 'none'],
  SMARTSPECTRA_IPC_TIMEOUT: ['The SDK took too long to answer', 'Try again. If it keeps happening, restart Quiet Hand.', 'retry'],
};

/** Turns any failure into { title, action, next, code }. */
export function explain(error) {
  // Cause first: the SDK wraps a camera failure in a plain Error and keeps the
  // browser's own error in `cause`. Names before codes: a browser NotFoundError
  // also carries a legacy numeric code of 8, which would otherwise be mistaken
  // for the SDK's kProcessingFailed.
  const cause = error?.cause?.name;
  const keys = [cause, error?.name, error?.code];
  const key = keys.find((k) => k !== undefined && Object.hasOwn(PROBLEMS, k));
  const [title, action, next] = PROBLEMS[key] ?? [
    'Something stopped the session',
    'Try again. If it keeps happening, restart Quiet Hand.',
    'retry',
  ];
  // Never echo an unrecognized SDK message or code into the interface.
  const fallback = cause === 'AbortError' || error?.name === 'AbortError' ? 'AbortError' : 'unknown';
  return { title, action, next, code: key ?? fallback };
}
