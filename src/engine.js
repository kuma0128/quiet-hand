import { BreathTracker, mad, median } from './breath.js';

// Presage documents neither which way the chest trace points nor how far it
// runs behind the body. Both are learned from the person: they tap when they
// feel empty, and the taps are matched against the trace in both directions.
//
// A tap normally lands a little BEFORE the matching sample could have arrived,
// because the sample had to be captured and processed first.
const EXPECTED_TAP_OFFSET = -0.4;

export const TAPS_NEEDED = 4;
const MIN_TAP_GAP = 0.9;
const WINDOWS_NEEDED = 3;
const MAX_SPREAD = 0.18;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export class QuietEngine {
  constructor() {
    this.tracker = new BreathTracker();
    this.clockOffset = Infinity; // wall minus sample time, fastest delivery seen
    this.cal = null; // { emptyKind, offset, other }
    this.history = {offered:0,checked:0,landed:0};
    this.taps = [];
    this.windows = [];
    this.stats = null;
    this.cues = [];
    this.lastCue = -Infinity;
    this.lastGood = -Infinity;
    this.newest = -Infinity;
    this.unstable = false;
    this.lastPacket = -Infinity;
    this.intervals = [];
    this.blocked = false; // set by the host when the framing is wrong
  }

  /** samples: [{ t, v, stable }]. Unstable samples are dropped, never repaired. */
  ingest(samples, wall) {
    if (!samples.length || !Number.isFinite(wall) || wall < this.lastPacket) return;
    // Replayed samples must never renew the freshness lease. Use the newest
    // sample's flag even when the same packet contains older stable samples.
    let end = this.newest;
    for (const s of samples) if (Number.isFinite(s.t) && s.t > end) end = s.t;
    if (end <= this.newest) return;
    if (Number.isFinite(this.lastPacket) && wall > this.lastPacket) {
      this.intervals.push(wall - this.lastPacket);
      if (this.intervals.length > 20) this.intervals.shift();
    }
    this.lastPacket = wall;
    if (!this.cal) {
      this.clockOffset = Math.min(this.clockOffset, wall - end);
    }
    for (const s of samples) {
      if (!Number.isFinite(s.t) || s.t <= this.newest) continue;
      this.newest = s.t;
      this.unstable = s.stable !== true || !Number.isFinite(s.v) || this.blocked;
      if (this.unstable) continue;
      this.lastGood = wall;
      const { found, gap } = this.tracker.push(s.t, s.v);
      if (gap > 0) {
        // Taps from a previous trace segment cannot calibrate a new one.
        if (!this.cal) this.clearTaps();
        this.windows = [];
        this.stats = null;
      }
      if (this.cal) for (const e of found) this.#onTurn(e);
    }
  }

  #onTurn(e) {
    if (e.kind === this.cal.emptyKind) return;
    const i = this.tracker.extrema.indexOf(e);
    if (i < 2) return;
    const w = this.tracker.window(this.tracker.extrema[i - 2], this.tracker.extrema[i - 1], e);
    if (!w) return;
    this.windows.push(w);
    if (this.windows.length > 12) this.windows.shift();
    this.#summarize();
    // Mark our own homework: did the earlier tone fall inside the real window?
    for (const cue of this.cues) {
      if (cue.landed === null && cue.t > w.full && cue.t <= w.nextFull) {
        cue.landed = cue.t >= w.start && cue.t <= w.end;
      }
    }
  }

  #summarize() {
    const recent = this.windows.slice(-6);
    if (recent.length < WINDOWS_NEEDED) {
      this.stats = null;
      return;
    }
    const cycles = recent.map((w) => w.cycle);
    const cycle = median(cycles);
    const recentJump = Math.abs(cycles.at(-1) - cycle) / cycle;
    this.stats = {
      cycle,
      spread: Math.max(mad(cycles) / cycle, recentJump / 2),
      // Taps describe the *settled* point. Use that very same landmark
      // for prediction. The first threshold crossing can be much earlier.
      fullToStart: median(recent.map((w) => w.settle - w.full)),
      length: median(recent.map((w) => w.end - w.settle)),
    };
  }

  // --- learning which way is empty -----------------------------------------

  addTap(wall) {
    if (!Number.isFinite(wall) || this.taps.length >= TAPS_NEEDED) return false;
    if (this.taps.length && wall - this.taps[this.taps.length - 1] < MIN_TAP_GAP) return false;
    this.taps.push(wall);
    return true;
  }

  clearTaps() {
    this.taps = [];
  }

  #match(emptyKind) {
    const windows = this.tracker.windows(emptyKind);
    if (!windows.length) return [];
    // A little over half a breath, so the right neighbour is never excluded.
    const reach = 0.65 * median(windows.map((w) => w.cycle));
    const offsets = [];
    for (const tap of this.taps) {
      let best = Infinity;
      for (const w of windows) {
        const d = tap - (w.settle + this.clockOffset);
        if (Math.abs(d - EXPECTED_TAP_OFFSET) < Math.abs(best - EXPECTED_TAP_OFFSET)) best = d;
      }
      if (Math.abs(best - EXPECTED_TAP_OFFSET) <= reach) offsets.push(best);
    }
    return offsets;
  }

  /** null while still waiting for the trace, otherwise { ok, reason }. */
  tryCalibrate(wall, {review = false} = {}) {
    if (this.taps.length < TAPS_NEEDED) return null;
    const low = this.#match('min');
    const high = this.#match('max');
    if (low.length < 3 || high.length < 3) {
      const waited = wall - this.taps[this.taps.length - 1];
      return waited > 15 ? { ok: false, reason: 'unmatched' } : null;
    }
    const miss = (d) => Math.abs(median(d) - EXPECTED_TAP_OFFSET);
    const ambiguous = Math.abs(miss(low) - miss(high)) < 0.35;
    if (ambiguous && !review) return { ok: false, reason: 'ambiguous' };
    const isLow = miss(low) < miss(high);
    const [best, other] = isLow ? [low, high] : [high, low];
    // A cluster of taps can all be assigned to one broad trough. Demand
    // distinct cycles at roughly the measured tempo, including the last tap.
    const cycle = median(this.tracker.windows(isLow ? 'min' : 'max').slice(-6).map(w => w.cycle));
    const gaps = this.taps.slice(1).map((t,i) => t - this.taps[i]);
    if (mad(best) > 0.5 || gaps.some(g => Math.abs(g - cycle) > 0.45 * cycle) ||
        Math.abs(median(gaps) - cycle) > 0.25 * cycle) {
      return { ok: false, reason: 'scattered' };
    }
    this.setCalibration({
      emptyKind: isLow ? 'min' : 'max',
      offset: clamp(median(best), -2, 1),
      other: clamp(median(other), -2, 1),
    });
    return review ? { ok:true, ambiguous } : { ok: true };
  }

  setCalibration({ emptyKind, offset, other = EXPECTED_TAP_OFFSET }) {
    this.history = this.score;
    this.cal = { emptyKind, offset, other };
    this.taps = [];
    this.cues = [];
    this.lastCue = -Infinity;
    this.windows = this.tracker.windows(emptyKind).slice(-12);
    this.#summarize();
  }

  recalibrate() {
    this.cal = null;
    this.taps = [];
    this.windows = [];
    this.stats = null;
  }

  /** For "the tone comes when my lungs are full". */
  flip() {
    if (!this.cal) return;
    const { emptyKind, offset, other } = this.cal;
    this.setCalibration({
      emptyKind: emptyKind === 'min' ? 'max' : 'min',
      offset: other,
      other: offset,
    });
  }

  /** Positive makes the tone later. */
  nudge(seconds) {
    if (this.cal) this.cal.offset = clamp(this.cal.offset + seconds, -2.5, 1.5);
  }

  // --- deciding when to speak ----------------------------------------------

  toSample(wall) {
    return wall - this.clockOffset - (this.cal?.offset ?? 0);
  }

  get lastFull() {
    if (!this.cal) return null;
    const { extrema } = this.tracker;
    for (let i = extrema.length - 1; i >= 0; i--) {
      if (extrema[i].kind !== this.cal.emptyKind && !extrema[i].edge) return extrema[i];
    }
    return null;
  }

  status(wall) {
    if (this.blocked) return 'blocked';
    if (!Number.isFinite(this.lastGood)) return 'warming';
    const usual = this.intervals.length ? median(this.intervals) : 0;
    const grace = clamp(3 * usual, 0.7, 2.5);
    const sampleAge = wall - this.clockOffset - this.tracker.lastT;
    if (this.unstable || wall - this.lastGood > grace || sampleAge > grace) return 'lost';
    if (!this.cal) return this.tracker.extrema.length >= 4 ? 'calibrate' : 'warming';
    if (!this.stats || !this.lastFull) return 'learning';
    if (this.stats.length < 0.26) return 'short';
    if (this.stats.spread > MAX_SPREAD) return 'irregular';
    // A stream of identical, technically stable values is not a new breath.
    if (this.toSample(wall) - this.lastFull.t > 1.5 * this.stats.cycle) return 'lost';
    return 'ready';
  }

  /** Returns { seconds } at the moment a tone should start, otherwise null. */
  tick(wall, { preview = false } = {}) {
    if (this.status(wall) !== 'ready') return null;
    const now = this.toSample(wall);
    const { cycle, length, fullToStart } = this.stats;
    // Require fresh evidence for each cue. Aim inside the estimated pause
    // and keep the tone short enough to leave room for imperfect taps.
    // The 15% threshold includes shallow parts of the two slopes.
    // Reserve time for those edges, especially on short pauses.
    const core = Math.max(0, length - 0.12 * cycle);
    const target = this.lastFull.t + fullToStart + 0.27 * core;
    const late = now - target;
    if (length < 0.26 || late < 0 || late > Math.max(0.10, 0.25 * core)) return null;
    if (now - this.lastCue < 0.6 * cycle) return null;
    this.lastCue = now;
    // A silent preview must use the exact same timing and refractory period.
    // Keep it out of the bench score and chart.
    if (!preview) this.cues.push({ t: now, landed: null });
    // End early rather than run into the next in-breath.
    return { seconds: Math.min(0.55, Math.max(0.12, 0.34 * core - late)) };
  }

  // A prediction can be wrong even with a good signal. Once a new full
  // point has been observed, compare the go time to its actual trace dip.
  // A missing interval (gap, bad shape or new calibration) stays unscored.
  verify(t) {
    if (!Number.isFinite(t) || !this.cal) return 'invalid';
    const window = this.windows.find(w => w.full < t && t <= w.nextFull);
    if (window) return t >= window.start && t <= window.end ? 'quiet' : 'busy';
    if (!this.lastFull || this.lastFull.t >= t) return 'invalid';
    return 'pending';
  }

  /** Fraction from the predicted settle point, only with a fresh full point. */
  phase(wall) {
    if (this.status(wall) !== 'ready') return null;
    const { cycle, fullToStart } = this.stats;
    const x = (this.toSample(wall) - this.lastFull.t - fullToStart) / cycle;
    return x >= 0 && x < 1 ? x : null;
  }

  get quietPhase() {
    if (!this.stats) return null;
    return 0.27 * Math.max(0, this.stats.length / this.stats.cycle - 0.12);
  }

  /** A comparison moment later in the cycle. */
  get busyPhase() {
    if (!this.stats) return null;
    const rest = clamp(this.stats.length / this.stats.cycle, 0.1, 0.8);
    return rest + (1 - rest) * 0.35;
  }

  get score() {
    const checked = this.cues.filter((c) => c.landed !== null);
    return {
      offered: this.history.offered + this.cues.length,
      checked: this.history.checked + checked.length,
      landed: this.history.landed + checked.filter((c) => c.landed).length,
    };
  }
}
