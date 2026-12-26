// A simulated person. Nothing in this file can reach a camera or the SDK.

const RATE = 30; // samples per second
const LAG = 0.35; // pretend processing delay, seconds
const SHIFT = 1000; // pretend sample clock, unrelated to the page's clock
const PRIME = 24; // seconds of made-up history, so the demo skips the warm-up

/** Two short breaths, two long ones: nothing a cue could honestly predict. */
export function ragged(short = 2.4, long = 7.5) {
  let i = 0;
  return () => (i++ % 4 < 2 ? short : long);
}

export class BreathSim {
  /** period: seconds, or a function returning the next breath's length. */
  constructor({ period = 4.4, jitter = 0.05, start = 0, rng = Math.random } = {}) {
    this.period = period;
    this.jitter = jitter;
    this.rng = rng;
    this.cycles = [];
    this.#add(start);
  }

  #add(start) {
    const base = typeof this.period === 'function' ? this.period() : this.period;
    const total = base * (1 + (this.rng() * 2 - 1) * this.jitter);
    const full = start + total * 0.34;
    const empty = full + total * 0.38;
    this.cycles.push({ start, full, empty, end: start + total });
    if (this.cycles.length > 60) this.cycles.shift();
  }

  /** How full the lungs are, from 0 to 1. */
  at(t) {
    while (this.cycles[this.cycles.length - 1].end <= t) {
      this.#add(this.cycles[this.cycles.length - 1].end);
    }
    let i = this.cycles.length - 1;
    while (i > 0 && this.cycles[i].start > t) i--;
    const c = this.cycles[i];
    if (t < c.start) return 0;
    if (t < c.full) return (1 - Math.cos((Math.PI * (t - c.start)) / (c.full - c.start))) / 2;
    if (t < c.empty) return (1 + Math.cos((Math.PI * (t - c.full)) / (c.empty - c.full))) / 2;
    return 0;
  }
}

export class DemoSource {
  constructor({ clock, onEvent, rng = Math.random }) {
    this.clock = clock;
    this.onEvent = onEvent;
    this.rng = rng;
    this.fault = null;
    this.timer = null;
  }

  /** What the simulator knows and a real session has to learn from taps. */
  get answer() {
    return { emptyKind: 'min', offset: -LAG, other: 1.3 };
  }

  async start() {
    const now = this.clock();
    this.sim = new BreathSim({ start: now - PRIME, rng: this.rng });
    this.sent = now - PRIME;
    this.lastRate = 0;
    this.onEvent({ type: 'running' });
    this.#pump();
    this.timer = setInterval(() => this.#pump(), 100);
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  level() {
    return this.sim ? this.sim.at(this.clock()) : 0;
  }

  /** null, 'cover', 'talk', 'ragged' or 'unplug'. */
  setFault(fault) {
    this.fault = fault;
    this.sim.period = fault === 'ragged' ? ragged() : 4.4;
    if (fault === 'unplug') this.onEvent({ type: 'error', error: { code: 'TRACK_ENDED' } });
    else if (fault === 'cover') this.onEvent({ type: 'hint', code: 1 });
    else this.onEvent({ type: 'hint', code: 0 });
  }

  #pump() {
    const wall = this.clock();
    const until = wall - LAG;
    const samples = [];
    for (; this.sent <= until; this.sent += 1 / RATE) {
      samples.push({
        t: this.sent + SHIFT,
        v: this.sim.at(this.sent) + (this.rng() - 0.5) * 0.02,
        stable: this.fault !== 'talk',
      });
    }
    if (this.fault === 'cover') return;
    if (samples.length) this.onEvent({ type: 'samples', samples, wall });
    if (wall - this.lastRate > 1) {
      this.lastRate = wall;
      const steady = !this.fault;
      this.onEvent({ type: 'rate', value: 60 / 4.4, confidence: steady ? 88 : 21, stable: steady });
    }
  }
}
