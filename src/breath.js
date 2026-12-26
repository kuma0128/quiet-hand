// Turns a stream of chest-movement samples into turning points and rest windows.
// Pure logic: no DOM, no SDK, no clock. Times are seconds on the sample clock.

const SMOOTH = 0.2; // half-width of the centred average, seconds
const MAX_GAP = 1; // a longer hole starts a new segment
const FORGET = 10; // a longer hole also forgets how big a breath is
const KEEP = 70; // seconds of smoothed history
const TURN = 0.35; // share of breath size that confirms a turning point
const LEVEL = 0.15; // "at rest" means within this share of the empty level

export const MIN_CYCLE = 1.5; // 40 breaths/min, the SDK's documented upper limit
export const MAX_CYCLE = 12; // 5 breaths/min, the documented lower limit

export function median(values) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median absolute deviation: spread that one odd breath cannot dominate. */
export function mad(values) {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

export class BreathTracker {
  constructor() {
    this.amp = 0;
    this.lastT = -Infinity;
    this.count = 0;
    this.#newSegment();
  }

  #newSegment() {
    this.raw = [];
    this.next = 0;
    this.smooth = [];
    this.extrema = [];
    this.dir = 0;
    this.cand = null;
    this.lo = null;
    this.hi = null;
    this.replayed = this.amp > 0;
  }

  /** Returns newly confirmed turning points, and the size of any hole in time. */
  push(t, v) {
    const out = { found: [], gap: 0 };
    if (!Number.isFinite(t) || !Number.isFinite(v) || t <= this.lastT) return out;
    const gap = t - this.lastT;
    if (Number.isFinite(gap) && gap > MAX_GAP) {
      out.gap = gap;
      if (gap > FORGET) this.amp = 0;
      this.#newSegment();
    }
    this.lastT = t;
    this.raw.push({ t, v });

    while (this.next < this.raw.length && this.raw[this.next].t + SMOOTH <= t) {
      const c = this.raw[this.next].t;
      let sum = 0;
      let n = 0;
      for (let i = this.next; i >= 0 && c - this.raw[i].t <= SMOOTH; i--, n++) sum += this.raw[i].v;
      for (let i = this.next + 1; i < this.raw.length && this.raw[i].t - c <= SMOOTH; i++, n++) {
        sum += this.raw[i].v;
      }
      this.next++;
      this.#accept({ t: c, v: sum / n }, out.found);
    }
    while (this.next > 0 && this.raw[0].t < t - 2) {
      this.raw.shift();
      this.next--;
    }
    return out;
  }

  #accept(p, found) {
    this.smooth.push(p);
    while (this.smooth[0].t < p.t - KEEP) this.smooth.shift();
    while (this.extrema.length && this.extrema[0].t < this.smooth[0].t) this.extrema.shift();
    if (!this.amp || ++this.count % 8 === 0) this.#measure(p.t);
    if (!this.amp) return;
    if (this.replayed) {
      this.#follow(p, found);
    } else {
      this.replayed = true;
      for (const q of this.smooth) this.#follow(q, found);
    }
  }

  #measure(now) {
    if (now - this.smooth[0].t < 6) return;
    const recent = this.smooth.filter((p) => p.t > now - 20).map((p) => p.v);
    recent.sort((a, b) => a - b);
    const at = (q) => recent[Math.floor(q * (recent.length - 1))];
    this.amp = at(0.95) - at(0.05);
  }

  #follow(p, found) {
    const turn = TURN * this.amp;
    if (!this.dir) {
      if (!this.lo || p.v < this.lo.v) this.lo = p;
      if (!this.hi || p.v > this.hi.v) this.hi = p;
      // The first point may only be where the segment happens to begin.
      if (p.v - this.lo.v > turn) this.#turnAt('min', this.lo, p, 1, true, found);
      else if (this.hi.v - p.v > turn) this.#turnAt('max', this.hi, p, -1, true, found);
      return;
    }
    if ((p.v - this.cand.v) * this.dir > 0) this.cand = p;
    else if ((this.cand.v - p.v) * this.dir > turn) {
      this.#turnAt(this.dir > 0 ? 'max' : 'min', this.cand, p, -this.dir, false, found);
    }
  }

  #turnAt(kind, at, p, dir, edge, found) {
    const e = { kind, t: at.t, v: at.v, edge };
    this.extrema.push(e);
    found.push(e);
    this.dir = dir;
    this.cand = p;
  }

  /**
   * The rest window inside one breath, given three consecutive turning points
   * (full, empty, full). Returns null when the shape is not a usable breath.
   */
  window(a, b, c) {
    if (a.edge || a.kind !== c.kind || a.kind === b.kind) return null;
    const cycle = c.t - a.t;
    if (cycle < MIN_CYCLE || cycle > MAX_CYCLE) return null;
    const sign = b.kind === 'min' ? 1 : -1;
    const down = sign * (a.v - b.v);
    const up = sign * (c.v - b.v);
    if (down <= 0 || up <= 0) return null;

    const pts = this.smooth.filter((p) => p.t >= a.t && p.t <= c.t);
    const mid = pts.findIndex((p) => p.t >= b.t);
    if (mid < 0) return null;
    const height = (p) => sign * (p.v - b.v);

    let i = mid;
    while (i > 0 && height(pts[i - 1]) <= LEVEL * down) i--;
    const start = pts[i].t;
    while (i > 0 && height(pts[i]) < 0.5 * down) i--;
    const half = pts[i].t;
    let j = mid;
    while (j < pts.length - 1 && height(pts[j + 1]) <= LEVEL * up) j++;
    const end = pts[j].t;
    if (end - start < 0.2) return null;

    return {
      full: a.t,
      nextFull: c.t,
      cycle,
      start,
      end,
      // Best guess at the moment the out-breath feels finished.
      settle: Math.min(end, start + 0.7 * (start - half)),
    };
  }

  /** Every window in the current segment, reading `emptyKind` as "empty". */
  windows(emptyKind) {
    const out = [];
    for (let i = 2; i < this.extrema.length; i++) {
      if (this.extrema[i - 1].kind !== emptyKind) continue;
      const w = this.window(this.extrema[i - 2], this.extrema[i - 1], this.extrema[i]);
      if (w) out.push(w);
    }
    return out;
  }
}
