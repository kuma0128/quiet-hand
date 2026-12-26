// Synthetic timing audit of QuietEngine. JSON on stdout, nothing else.
//
//   node study/bench.mjs            development set, for tuning
//   node study/bench.mjs --holdout  reserved seed and parameters, for one final check
//   node study/bench.mjs --threshold  replace only the scheduling rule with the first one
//
// TRUTH. Every case first writes a schedule on the physical clock: rise, optional
// hold at the top, fall, rest. "Rest" is the scheduled interval from the end of the
// fall to the start of the next rise. It is fixed before the engine exists and is
// never derived from the trace. A cue counts as in rest only if the wall time at
// which tick() returned it lies inside such an interval. The engine's own score,
// windows and turning points are not used for grading.
//
// PROTOCOL. Calibration always goes through addTap() and tryCalibrate(): four
// jittered taps on four consecutive rests, one attempt, no retry. Scoring runs from
// the last tap for SPAN seconds in every case. A case that fails to calibrate stays
// in every total, and all its rests count as not cued.
//
// BASELINES. "chance" is the share of the scored time that is rest, weighted by the
// cues given in each case: what randomly timed cues would score. "fixed" is a
// metronome fitted to the same four taps, which never listens or abstains.
// "fixedWhileReady" keeps only its cues that fall while the engine reports "ready",
// so that the engine is not credited merely for skipping the hard moments.
//
// LIMITS. The signal is invented. The results describe software timing on this
// generator only. They say nothing about people, cameras, the SDK, accuracy of
// breathing measurement or any benefit. The engine calls the lowest 15% of a breath
// rest, the schedule does not, so starts just before a rest can be a difference in
// definition: compare inRest with nearRest. Cues within a case are correlated and
// totals are pooled, so cases with short cycles weigh more. A cue can also land
// early in a fault before the signal has reflected that change. The holdout is
// reserved by convention only: tuning after looking at it uses it up.

import { QuietEngine } from '../src/engine.js';
import { median } from '../src/breath.js';

// Counterfactual with the same input, signal checks and calibration as the
// final app. Use the early threshold, plus the old rescheduling and duration.
class ThresholdEngine extends QuietEngine {
  tick(wall) {
    if (this.status(wall) !== 'ready') return null;
    const now = this.toSample(wall);
    const {cycle} = this.stats;
    const recent = this.windows.slice(-6);
    const fullToStart = median(recent.map(w => w.start - w.full));
    const length = median(recent.map(w => w.end - w.start));
    let start = this.lastFull.t + fullToStart;
    if (now > start + 0.4 * length) start += cycle;
    const late = now - (start + 0.1 * length);
    if (late < 0 || late > 0.3 * length || now - this.lastCue < 0.6 * cycle) return null;
    this.lastCue = now;
    this.cues.push({ t: now, landed: null });
    return { seconds: 0.7 * length - late };
  }
}

const CASES = 20; // per scenario
const TAPS = 4;
const SPAN = 60; // scored seconds per case
const TICK = 0.025; // the app's own step
const NEAR = 0.2; // seconds of slack for nearRest
const AIM = 0.12; // the metronome aims this share of a period after the tapped moment

const SCENARIOS = {
  regular: 'small cycle-to-cycle variation',
  variable: 'larger cycle-to-cycle variation',
  'short-rest': 'very little rest in each cycle',
  sparse: 'low sample rate in large packets',
  packets: 'late, repeated and lost packets throughout',
  outage: 'no packets for a while',
  pauses: 'long holds at the top or at rest',
  abrupt: 'sudden lasting change of tempo, size and baseline',
  erratic: 'cycle lengths that cannot be predicted',
  'flat-start': 'trace never shows the movement',
  'flat-mid': 'trace freezes for a while',
  unstable: 'bursts of garbage flagged as unstable',
  artifact: 'large false movement flagged as stable',
  'random-taps': 'taps unrelated to rest',
};

// Ranges are [low, high]. Shares are of one cycle, times are seconds.
const SETS = {
  dev: {
    seed: 41077,
    period: [2.8, 6.2],
    spread: [0.02, 0.05],
    looseSpread: [0.07, 0.13],
    rise: [0.22, 0.32],
    rest: [0.3, 0.46],
    shortRest: [0.1, 0.16],
    bend: [1.4, 2.4],
    depth: 0.08,
    rate: [15, 30],
    sparseRate: [8, 12],
    packet: [0.1, 0.2],
    sparsePacket: [0.3, 0.6],
    delay: [0.1, 0.6],
    traceLag: [0, 0.35],
    noise: [0.005, 0.03],
    drift: [0.02, 0.1],
    tapBias: [-0.05, 0.25],
    tapJitter: [0.05, 0.14],
    lost: 0.06,
    late: 0.08,
    twice: 0.08,
    extraDelay: [0.2, 1.5],
    faultStart: [12, 18],
    fault: {
      outage: [2, 14],
      pauses: [16, 28],
      abrupt: [10, 14],
      erratic: [22, 30],
      'flat-mid': [12, 28],
      unstable: [12, 28],
      artifact: [8, 24],
    },
    hold: [4, 9],
    faster: [0.62, 0.75],
    slower: [1.35, 1.7],
    erratic: [1.8, 9],
  },
  holdout: {
    seed: 905213,
    period: [2.6, 7.4],
    spread: [0.015, 0.06],
    looseSpread: [0.08, 0.15],
    rise: [0.2, 0.34],
    rest: [0.26, 0.48],
    shortRest: [0.08, 0.18],
    bend: [1.2, 2.8],
    depth: 0.11,
    rate: [12, 36],
    sparseRate: [7, 11],
    packet: [0.13, 0.27],
    sparsePacket: [0.4, 0.75],
    delay: [0.15, 0.7],
    traceLag: [0, 0.45],
    noise: [0.01, 0.04],
    drift: [0.03, 0.14],
    tapBias: [-0.1, 0.3],
    tapJitter: [0.06, 0.18],
    lost: 0.08,
    late: 0.1,
    twice: 0.06,
    extraDelay: [0.15, 2],
    faultStart: [10, 19],
    fault: {
      outage: [3, 18],
      pauses: [14, 30],
      abrupt: [9, 15],
      erratic: [20, 32],
      'flat-mid': [9, 32],
      unstable: [9, 32],
      artifact: [6, 28],
    },
    hold: [3, 11],
    faster: [0.65, 0.8],
    slower: [1.25, 1.55],
    erratic: [1.7, 10],
  },
};

// --- repeatable randomness ----------------------------------------------------

/** sfc32. Each case gets separate streams, so one kind of noise cannot shift another. */
function prng(a, b, c, d) {
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 2 ** 32;
  };
  for (let n = 0; n < 20; n++) next();
  return {
    next,
    range: ([lo, hi]) => lo + (hi - lo) * next(),
    chance: (p) => next() < p,
    /** Normal, cut off at two standard deviations. */
    gauss: () => {
      const g = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
      return Math.max(-2, Math.min(2, g));
    },
  };
}

// --- the generator --------------------------------------------------------------

/** Returns a lookup from physical time to cycle index. */
function finder(cycles) {
  let i = 0;
  return (t) => {
    while (i < cycles.length - 1 && t >= cycles[i].to) i++;
    while (i > 0 && t < cycles[i].start) i--;
    return i;
  };
}

function levelIn(c, t, bend) {
  if (t < c.start || t >= c.from) return 0;
  if (t < c.top) {
    const x = (t - c.start) / (c.top - c.start);
    return c.depth * x * x * (3 - 2 * x);
  }
  if (t < c.drop) return c.depth;
  return c.depth * (1 - (t - c.drop) / (c.from - c.drop)) ** bend;
}

function makeCase(set, name, scenario, index) {
  const [body, hand, sensor, link, timer] = [1, 2, 3, 4, 5].map((stream) =>
    prng(set.seed, scenario, index, stream),
  );
  const is = (...names) => names.includes(name);

  // The schedule. This is the truth.
  const period = body.range(set.period);
  const spread = body.range(is('variable') ? set.looseSpread : set.spread);
  const rise = body.range(set.rise);
  const rest = body.range(is('short-rest') ? set.shortRest : set.rest);
  const bend = body.range(set.bend);
  const cycles = [];
  let at = -body.next() * period;
  const calm = () => period * (1 + spread * body.gauss());
  const add = (length, holdTop = 0, holdRest = 0) => {
    const top = at + length * rise * (1 + 0.05 * body.gauss());
    const still = length * rest * (1 + 0.05 * body.gauss());
    const from = at + length + holdTop - still;
    const to = from + still + holdRest;
    cycles.push({ start: at, top, drop: top + holdTop, from, to, depth: 1 + set.depth * body.gauss() });
    at = to;
  };

  while (at < Math.max(24, 6 * period)) add(calm()); // acquisition
  const bias = hand.range(set.tapBias);
  const jitter = hand.range(set.tapJitter);
  const taps = [];
  for (let n = 0; n < TAPS; n++) {
    add(calm());
    const c = cycles[cycles.length - 1];
    const tap = is('random-taps')
      ? c.start + hand.next() * (c.to - c.start)
      : c.from + bias + jitter * hand.gauss();
    taps.push(n ? Math.max(tap, taps[n - 1] + 1) : tap);
  }
  const scoreFrom = taps[TAPS - 1];
  const scoreTo = scoreFrom + SPAN;

  // The stretch in which evidence is missing or misleading, or timing unpredictable.
  let fault = null;
  if (is('flat-start', 'random-taps')) {
    fault = { from: scoreFrom, to: scoreTo };
  } else if (set.fault[name]) {
    const from = scoreFrom + body.range(set.faultStart);
    fault = { from, to: from + body.range(set.fault[name]) };
  }
  let tempo = 1;
  if (is('pauses', 'abrupt', 'erratic')) {
    while (at < fault.from) add(calm());
    fault.from = at;
    if (is('abrupt')) tempo = body.range(body.chance(0.5) ? set.faster : set.slower);
    while (at < fault.to) {
      if (is('erratic')) {
        add(Math.exp(body.range([Math.log(set.erratic[0]), Math.log(set.erratic[1])])));
      } else if (is('pauses')) {
        const hold = body.range(set.hold);
        if (body.chance(0.5)) add(calm(), hold);
        else add(calm(), 0, hold);
      } else {
        add(calm() * tempo);
      }
    }
    fault.to = at;
  }
  while (at < scoreTo + 1) add(calm() * tempo);

  // The sensor. It sees the schedule late, scaled, shifted, possibly upside down.
  const polarity = index % 2 ? -1 : 1;
  const step = 1 / sensor.range(is('sparse') ? set.sparseRate : set.rate);
  const traceLag = sensor.range(set.traceLag);
  const noise = sensor.range(set.noise);
  const drift = sensor.range(set.drift);
  const driftSpeed = (2 * Math.PI) / sensor.range([25, 60]);
  const gain = sensor.range([0.2, 5]);
  const base = sensor.range([-10, 10]);
  const clockShift = sensor.range([100, 90000]); // the sample clock has its own zero
  const jump = sensor.range([1, 2]) * (sensor.chance(0.5) ? 1 : -1);
  const resize = sensor.range(sensor.chance(0.5) ? [0.5, 0.7] : [1.4, 1.8]);
  const waves = [0, 1, 2].map(() => ({
    size: sensor.range([0.4, 1]),
    speed: 2 * Math.PI * sensor.range([0.12, 0.9]),
    shift: sensor.range([0, 2 * Math.PI]),
  }));
  const bursts = [];
  if (is('unstable')) {
    for (let t = fault.from; t < fault.to; t += sensor.range([0.5, 3])) {
      const from = t;
      t += sensor.range([1, 5]);
      bursts.push({ from, to: Math.min(t, fault.to) });
    }
  }

  // The link. Samples travel in packets that carry capture times, not arrival times.
  const size = link.range(is('sparse') ? set.sparsePacket : set.packet);
  const delay = link.range(set.delay);
  const packets = [];
  const send = (samples, captured) => {
    if (is('outage') && captured >= fault.from && captured < fault.to) return;
    if (is('packets') && link.chance(set.lost)) return;
    let wall = captured + delay + 0.02 * Math.abs(link.gauss());
    if (is('packets') && link.chance(set.late)) wall += link.range(set.extraDelay);
    packets.push({ wall, samples });
    if (is('packets') && link.chance(set.twice)) {
      packets.push({ wall: wall + link.range(set.extraDelay), samples });
    }
  };

  const find = finder(cycles);
  let batch = [];
  let due = size;
  for (let n = 0; n * step < scoreTo; n++) {
    const t = n * step + 0.1 * step * sensor.gauss();
    const inFault = fault !== null && t >= fault.from && t < fault.to;
    const seen = (is('flat-mid') && inFault ? fault.from : t) - traceLag;
    let x = is('flat-start') ? 0 : levelIn(cycles[find(seen)], seen, bend);
    if (is('abrupt') && t >= fault.from) x = x * resize + jump;
    if (is('artifact') && inFault) {
      for (const w of waves) x += w.size * Math.sin(w.speed * t + w.shift);
    }
    const shaky = bursts.some((b) => t >= b.from && t < b.to);
    if (shaky) x += 2 * sensor.gauss();
    x += drift * Math.sin(driftSpeed * t) + noise * sensor.gauss();
    if (t >= due) {
      send(batch, due);
      batch = [];
      due += size;
    }
    batch.push({ t: t + clockShift, v: base + gain * polarity * x, stable: !shaky });
  }
  packets.sort((p, q) => p.wall - q.wall);

  const ticks = [];
  for (let n = 0; n * TICK <= scoreTo; n++) ticks.push(n * TICK + 0.005 * timer.next());

  return { cycles, taps, scoreFrom, scoreTo, fault, packets, ticks, emptyKind: polarity > 0 ? 'min' : 'max' };
}

// --- playing a case through the public API --------------------------------------

function play({ packets, taps, ticks, scoreFrom }, Engine) {
  const engine = new Engine();
  const cues = [];
  const status = {};
  const ready = [];
  let outcome = null;
  let invited = false;
  let tappedEarly = 0;
  let p = 0;
  let k = 0;
  const began = performance.now();
  for (const wall of ticks) {
    for (; p < packets.length && packets[p].wall <= wall; p++) {
      engine.ingest(packets[p].samples, packets[p].wall);
    }
    for (; k < taps.length && taps[k] <= wall; k++) {
      // The app accepts taps once it has seen "calibrate". The audit taps on schedule
      // regardless, and reports the cases in which the app would have refused.
      if (!invited) tappedEarly = 1;
      engine.addTap(taps[k]);
    }
    if (!invited) invited = engine.status(wall) === 'calibrate';
    let state = 'uncalibrated';
    if (outcome === 'ok') {
      state = engine.status(wall);
      const cue = engine.tick(wall);
      if (cue) cues.push({ wall, seconds: cue.seconds });
    } else if (!outcome && k === taps.length) {
      const result = engine.tryCalibrate(wall);
      if (result) outcome = result.ok ? 'ok' : result.reason;
    }
    ready.push(state === 'ready');
    if (wall >= scoreFrom) status[state] = (status[state] ?? 0) + TICK;
  }
  const ms = performance.now() - began;
  return {
    cues,
    status,
    ready,
    ms,
    tappedEarly,
    outcome: outcome ?? 'unresolved',
    emptyKind: engine.cal?.emptyKind ?? null,
  };
}

/** Straight-line fit through the taps, continued to the end of the case. */
function fixedPeriod(taps, end) {
  const mid = (TAPS - 1) / 2;
  const mean = taps.reduce((sum, t) => sum + t, 0) / TAPS;
  let top = 0;
  let bottom = 0;
  taps.forEach((t, n) => {
    top += (n - mid) * (t - mean);
    bottom += (n - mid) ** 2;
  });
  const period = top / bottom; // taps are at least 1 s apart, so this is positive
  const cues = [];
  for (let n = TAPS; mean + period * (n - mid + AIM) <= end; n++) {
    cues.push({ wall: mean + period * (n - mid + AIM) });
  }
  return cues;
}

// --- grading against the schedule -----------------------------------------------

function gradeCase(input, run) {
  const { cycles, taps, scoreFrom, scoreTo, fault } = input;
  const overlap = (from, to) => Math.max(0, Math.min(to, scoreTo) - Math.max(from, scoreFrom));
  const share = (pad) => cycles.reduce((sum, c) => sum + overlap(c.from - pad, c.to + pad), 0) / SPAN;
  const chance = share(0);
  const chanceNear = share(NEAR);
  const whole = (c) => c.from >= scoreFrom && c.to <= scoreTo;
  const find = finder(cycles);

  const grade = (cues) => {
    const g = {
      cues: cues.length,
      inRest: 0,
      nearRest: 0,
      toneFits: 0,
      rise: 0,
      top: 0,
      fall: 0,
      restsCued: 0,
      faultCues: 0,
      faultWrong: 0,
      chance: chance * cues.length,
      chanceNear: chanceNear * cues.length,
      offsets: [],
    };
    const cued = new Set();
    for (const { wall, seconds } of cues) {
      const i = find(wall);
      const c = cycles[i];
      const inRest = wall >= c.from; // the next cycle starts at c.to
      if (inRest) {
        g.inRest++;
        if (wall + seconds <= c.to) g.toneFits++;
        if (whole(c)) cued.add(i);
      } else {
        g[wall < c.top ? 'rise' : wall < c.drop ? 'top' : 'fall']++;
      }
      if (inRest || c.from - wall <= NEAR || wall - c.start <= NEAR) g.nearRest++;
      if (fault && wall >= fault.from && wall < fault.to) {
        g.faultCues++;
        if (!inRest) g.faultWrong++;
      }
      const here = wall - c.from;
      const before = i ? wall - cycles[i - 1].from : Infinity;
      g.offsets.push(Math.abs(here) <= Math.abs(before) ? here : before);
    }
    g.restsCued = cued.size;
    return g;
  };

  const fixed = fixedPeriod(taps, scoreTo);
  const engineReady = (wall) => run.ready[Math.min(run.ready.length - 1, Math.ceil(wall / TICK))];
  const calibrated = run.outcome === 'ok';
  return {
    cases: 1,
    calibration: { [run.outcome]: 1 },
    calibrated: calibrated ? 1 : 0,
    polarityRight: calibrated && run.emptyKind === input.emptyKind ? 1 : 0,
    polarityWrong: calibrated && run.emptyKind && run.emptyKind !== input.emptyKind ? 1 : 0,
    tappedEarly: run.tappedEarly,
    casesWithoutCue: run.cues.length ? 0 : 1,
    rests: cycles.filter(whole).length,
    seconds: SPAN,
    restSeconds: chance * SPAN,
    faultSeconds: fault ? overlap(fault.from, fault.to) : 0,
    status: run.status,
    engine: grade(run.cues),
    fixed: grade(fixed),
    fixedWhileReady: grade(fixed.filter((cue) => engineReady(cue.wall))),
  };
}

// --- totals ---------------------------------------------------------------------

function merge(into, from) {
  for (const [key, value] of Object.entries(from)) {
    if (Array.isArray(value)) into[key] = (into[key] ?? []).concat(value);
    else if (typeof value === 'object') merge((into[key] ??= {}), value);
    else into[key] = (into[key] ?? 0) + value;
  }
}

const round = (x) => Math.round(x * 1e4) / 1e4;
/** A ratio is null, never NaN or a flattering 0 or 1, when there was nothing to count. */
const ratio = (n, of) => (of > 0 ? round(n / of) : null);
const rate = (n, of) => ({ n, of, rate: ratio(n, of) });

function report(t) {
  const describe = (g, isEngine) => {
    const sorted = [...g.offsets].sort((a, b) => a - b);
    const at = (q) => (sorted.length ? round(sorted[Math.floor(q * (sorted.length - 1))]) : null);
    return {
      cues: g.cues,
      inRest: rate(g.inRest, g.cues),
      inRestByChance: ratio(g.chance, g.cues),
      nearRest: rate(g.nearRest, g.cues),
      nearRestByChance: ratio(g.chanceNear, g.cues),
      wrong: { fall: g.fall, rise: g.rise, top: g.top },
      wrongPerMinute: ratio(60 * (g.cues - g.inRest), t.seconds),
      restsCued: rate(g.restsCued, t.rests),
      ...(isEngine && { wholeToneInRest: rate(g.toneFits, g.cues) }),
      duringFault: {
        cues: g.faultCues,
        wrong: rate(g.faultWrong, g.faultCues),
        cuesPerMinute: ratio(60 * g.faultCues, t.faultSeconds),
      },
      secondsAfterRestStart: { p10: at(0.1), p50: at(0.5), p90: at(0.9) },
    };
  };
  return {
    cases: t.cases,
    calibration: {
      ok: rate(t.calibrated, t.cases),
      outcomes: t.calibration,
      polarityRight: rate(t.polarityRight, t.calibrated),
      polarityWrong: rate(t.polarityWrong, t.calibrated),
      casesTappedBeforeAppWouldAccept: t.tappedEarly,
    },
    silence: {
      casesWithoutCue: rate(t.casesWithoutCue, t.cases),
      restsWithoutCue: rate(t.rests - t.engine.restsCued, t.rests),
      secondsByStatus: Object.fromEntries(Object.entries(t.status).map(([k, v]) => [k, round(v)])),
    },
    scoredSeconds: t.seconds,
    faultSeconds: round(t.faultSeconds),
    restShareOfTime: ratio(t.restSeconds, t.seconds),
    engine: describe(t.engine, true),
    fixed: describe(t.fixed, false),
    fixedWhileReady: describe(t.fixedWhileReady, false),
  };
}

function main() {
  const args = process.argv.slice(2);
  if (args.some((a) => a !== '--holdout' && a !== '--threshold')) {
    console.error('Usage: node study/bench.mjs [--holdout] [--threshold]');
    process.exitCode = 2;
    return;
  }
  const setName = args.includes('--holdout') ? 'holdout' : 'dev';
  const threshold = args.includes('--threshold');
  const set = SETS[setName];
  const names = Object.keys(SCENARIOS);
  const totals = { all: {}, byCondition: {}, byTrace: {}, byScenario: {} };
  let ms = 0;
  let slowest = 0;
  let simulated = 0;

  names.forEach((name, scenario) => {
    for (let index = 0; index < CASES; index++) {
      const input = makeCase(set, name, scenario, index);
      const run = play(input, threshold ? ThresholdEngine : QuietEngine);
      const graded = gradeCase(input, run);
      merge(totals.all, graded);
      merge((totals.byCondition[input.fault ? 'faulted' : 'unfaulted'] ??= {}), graded);
      merge((totals.byTrace[input.emptyKind === 'min' ? 'upright' : 'inverted'] ??= {}), graded);
      merge((totals.byScenario[name] ??= {}), graded);
      ms += run.ms;
      simulated += input.scoreTo;
      slowest = Math.max(slowest, run.ms / input.scoreTo);
    }
  });

  const each = (group) => Object.fromEntries(Object.entries(group).map(([k, t]) => [k, report(t)]));
  const result = {
    benchmark: 'quiet-engine-synthetic-timing',
    synthetic: true,
    scope: 'Software timing on an invented signal. Not evidence about people, cameras, the SDK or any benefit.',
    truth: 'Scheduled interval from the end of the fall to the start of the next rise, on the physical clock, fixed before the engine runs.',
    set: setName,
    rule: threshold ? 'threshold' : 'settled',
    settings: { casesPerScenario: CASES, taps: TAPS, scoredSecondsPerCase: SPAN, tickSeconds: TICK, nearSeconds: NEAR, metronomeAim: AIM },
    parameters: set,
    scenarios: SCENARIOS,
    all: report(totals.all),
    byCondition: each(totals.byCondition),
    byTrace: each(totals.byTrace),
    byScenario: each(totals.byScenario),
    // Two timer reads per case around the whole loop, bookkeeping included. This is
    // the only part of the output that changes between runs.
    cost: {
      loopMs: round(ms),
      simulatedSeconds: round(simulated),
      msPerSimulatedSecond: ratio(ms, simulated),
      slowestCaseMsPerSimulatedSecond: round(slowest),
    },
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main();
