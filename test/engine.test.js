import assert from 'node:assert/strict';
import test from 'node:test';
import { BreathSim, ragged } from '../src/demo-source.js';
import { QuietEngine } from '../src/engine.js';
import { seeded } from './seeded.js';

/** Plays a simulated body into the engine in 25 ms steps, like the app does. */
function session({ flip = false, lag = 0.5, period = 4.4, seed = 1 } = {}) {
  const rng = seeded(seed);
  const sim = new BreathSim({ period, rng });
  const engine = new QuietEngine();
  const s = {
    engine,
    sim,
    wall: 0,
    sent: 0,
    packet: 0,
    cues: [],
    mute: false,
    stable: true,
    tapping: false,
    result: null,
    run(seconds) {
      const end = s.wall + seconds;
      while (s.wall < end) {
        const before = s.wall;
        s.wall += 0.025;
        if (s.wall - s.packet >= 0.1) {
          s.packet = s.wall;
          const samples = [];
          for (; s.sent <= s.wall - lag; s.sent += 1 / 30) {
            const level = sim.at(s.sent);
            samples.push({
              t: s.sent + 5000,
              v: (flip ? 1 - level : level) + (rng() - 0.5) * 0.02,
              stable: s.stable,
            });
          }
          if (!s.mute) engine.ingest(samples, s.wall);
        }
        if (s.tapping) {
          sim.at(s.wall);
          if (sim.cycles.some((c) => c.empty > before && c.empty <= s.wall)) engine.addTap(s.wall);
          const result = engine.tryCalibrate(s.wall);
          if (result) {
            s.result = result;
            s.tapping = false;
          }
        }
        const cue = engine.tick(s.wall);
        if (cue) s.cues.push({ wall: s.wall, ...cue });
      }
      return s;
    },
    learn() {
      s.run(30);
      s.tapping = true;
      s.run(35);
      return s;
    },
    /** Checked against the simulated body, not against the engine's own view. */
    truthful() {
      return s.cues.filter((q) =>
        sim.cycles.some((c) => q.wall >= c.empty - 0.45 && q.wall <= c.end + 0.4),
      ).length;
    },
  };
  return s;
}

for (const flip of [false, true]) {
  for (const lag of [0.2, 0.5, 0.9]) {
    test(`learns ${flip ? 'an inverted' : 'an upright'} trace that is ${lag} s late`, () => {
      const s = session({ flip, lag, seed: lag * 10 }).learn();
      assert.deepEqual(s.result, { ok: true });
      assert.equal(s.engine.cal.emptyKind, flip ? 'max' : 'min');
      s.cues.length = 0;
      s.run(60);
      assert.ok(s.cues.length >= 9, `expected regular tones, got ${s.cues.length}`);
      assert.ok(s.truthful() / s.cues.length >= 0.85, `${s.truthful()} of ${s.cues.length} at rest`);
    });
  }
}

test('says nothing before the person has tapped', () => {
  const s = session().run(60);
  assert.equal(s.engine.status(s.wall), 'calibrate');
  assert.equal(s.cues.length, 0);
});

test('its own score agrees that most tones landed', () => {
  const s = session({ seed: 7 }).learn().run(60);
  const { checked, landed } = s.engine.score;
  assert.ok(checked >= 8);
  assert.ok(landed / checked >= 0.8, `${landed} of ${checked}`);
});

test('goes silent when the camera signal stops, and comes back', () => {
  const s = session().learn();
  s.mute = true;
  s.run(3);
  assert.equal(s.engine.status(s.wall), 'lost');
  s.cues.length = 0;
  s.run(20);
  assert.equal(s.cues.length, 0);
  s.mute = false;
  s.run(45);
  assert.ok(s.cues.length >= 2, 'tones should return without tapping again');
});

test('drops unstable readings instead of guessing through them', () => {
  const s = session().learn();
  s.stable = false;
  s.run(3);
  s.cues.length = 0;
  s.run(15);
  assert.equal(s.engine.status(s.wall), 'lost');
  assert.equal(s.cues.length, 0);
});

test('goes silent when breathing is too uneven to predict', () => {
  const s = session().learn();
  s.sim.period = ragged();
  s.run(60);
  assert.equal(s.engine.status(s.wall), 'irregular');
  s.cues.length = 0;
  s.run(15);
  assert.equal(s.cues.length, 0);
});

test('a framing problem blocks tones at once', () => {
  const s = session().learn();
  s.engine.blocked = true;
  s.cues.length = 0;
  s.run(15);
  assert.equal(s.cues.length, 0);
  assert.equal(s.engine.phase(s.wall), null);
});

test('one press cannot count as two breaths', () => {
  const engine = new QuietEngine();
  assert.equal(engine.addTap(10), true);
  assert.equal(engine.addTap(10.1), false);
  assert.equal(engine.addTap(14), true);
  assert.equal(engine.taps.length, 2);
});

test('gives up on taps it cannot match', () => {
  const engine = new QuietEngine();
  for (const t of [1, 5, 9, 13]) engine.addTap(t);
  assert.equal(engine.tryCalibrate(14), null);
  assert.deepEqual(engine.tryCalibrate(29), { ok: false, reason: 'unmatched' });
});

test('flip swaps in and out, and swaps back', () => {
  const s = session().learn();
  const { emptyKind, offset } = s.engine.cal;
  s.engine.flip();
  assert.notEqual(s.engine.cal.emptyKind, emptyKind);
  s.engine.flip();
  assert.equal(s.engine.cal.emptyKind, emptyKind);
  assert.equal(s.engine.cal.offset, offset);
});

test('nudging later delays the tone', () => {
  const s = session().learn();
  const before = s.engine.toSample(100);
  s.engine.nudge(0.1);
  assert.ok(Math.abs(before - s.engine.toSample(100) - 0.1) < 1e-9);
});
test('a packet ending with an unstable sample vetoes a cue immediately', () => {
  const {engine:e, wall} = session().learn();
  assert.equal(e.status(wall), 'ready');
  const t = e.tracker.lastT;
  e.ingest([{t:t+.01, v:.2, stable:true}, {t:t+.02, v:.3, stable:false}],wall+.02);
  assert.equal(e.status(wall+.02), 'lost');
  assert.equal(e.phase(wall+.02), null);
  assert.equal(e.tick(wall+.02), null);
});

test('stale packets, duplicates and broken values cannot keep the lamp on', () => {
  for (const kind of ['duplicate', 'delayed', 'NaN', 'reverse']) {
    const {engine:e, wall} = session().learn();
    const t = e.tracker.lastT;
    for (let j=1;j<=11;j++) {
      const next = kind === 'duplicate' ? t : kind === 'reverse' ? t-j : t+j*.01;
      e.ingest([{t:next, v:kind === 'NaN' ? NaN : .5, stable:true}],wall+j*.1);
    }
    assert.equal(e.status(wall+1.1), 'lost',kind);
  }
});

test('fresh timestamps alone cannot sustain a flat trace', () => {
  const {engine:e, wall} = session().learn();
  const t = e.tracker.lastT;
  for (let j=1;j<=100;j++) e.ingest([{t:t+j*.1,v:.5,stable:true}],wall+j*.1);
  assert.equal(e.status(wall+10), 'lost');
  assert.equal(e.phase(wall+10), null);
});

test('a short interruption starts a clean run of windows', () => {
  const s = session().learn();
  s.mute = true;
  s.run(1.7);
  s.mute = false;
  s.run(.3);
  assert.equal(s.engine.windows.length,0);
  assert.equal(s.engine.status(s.wall),'learning');
  s.run(28);
  assert.equal(s.engine.status(s.wall),'ready');
});
test('only the four deliberate taps are used while confirmation is pending', () => {
  const e = new QuietEngine();
  assert.equal(e.addTap(NaN),false);
  for (const t of [2,6,10,14]) assert.equal(e.addTap(t),true);
  assert.equal(e.addTap(18),false);
  assert.deepEqual(e.taps,[2,6,10,14]);
  e.clearTaps();
  assert.equal(e.addTap(19),true);
});

test('four fast taps on a slow signal cannot produce a calibration',()=>{
  const {engine} = session({period:6}).run(50);
  for (const t of [38,39,40,41]) engine.addTap(t);
  assert.equal(engine.tryCalibrate(60).ok,false);
  assert.equal(engine.cal,null);
});
test('a calibration change keeps the session score and clears the current overlay',()=>{
  const s = session().learn().run(40);
  const before = s.engine.score;
  assert.ok(before.offered > 5);
  s.engine.flip();
  assert.deepEqual(s.engine.score,before);
  assert.equal(s.engine.cues.length,0);
  s.engine.flip();
  s.run(35);
  assert.ok(s.engine.score.offered > before.offered);
});

test('a go time needs a later trace, with no modulo wrap on a held breath',()=>{
  const {engine:e}=session().learn();
  const w=e.windows.at(-1);
  assert.equal(e.verify(w.start),'quiet');
  assert.equal(e.verify(w.end),'quiet');
  assert.equal(e.verify((w.full+w.start)/2),'busy');
  assert.equal(e.verify(w.nextFull+.2),'pending');
  assert.equal(e.verify(w.full-1000),'invalid');
  e.status=()=> 'ready';
  const toWall = t=>t+e.clockOffset+e.cal.offset;
  const start = e.lastFull.t+e.stats.fullToStart;
  assert.equal(e.phase(toWall(start-.1)),null);
  assert.equal(e.phase(toWall(start+e.stats.cycle*1.02)),null);
  assert.ok(Math.abs(e.phase(toWall(start+e.stats.cycle*.2))-.2)<1e-6);
});

test('short cycles with long delay can be reviewed silently and reversed',()=>{
  for (const lag of [1,1.4]) {
    const s=session({lag,period:3,seed:1});
    const e=s.engine;
    const attempt=e.tryCalibrate.bind(e);
    e.tryCalibrate=now=>attempt(now,{review:true});
    s.learn();
    assert.equal(s.result?.ok,true);
    assert.equal(typeof s.result.ambiguous,'boolean');
    if (e.cal.emptyKind !== 'min') e.flip();
    assert.equal(e.cal.emptyKind,'min');
  }
});
test('both blinded targets can finish and are checked against subsequent breaths',()=>{
  for(const period of [3,4.4,6.8]){
    const s = session({period,lag:.45}).learn();
    const e=s.engine;
    assert.ok(e.cal);
    const chosen=[];
    let pending=null, due=s.wall+.5;
    const start=s.wall;
    for(let j=0;j<6000 && chosen.length<10;j++){
      s.run(.024);
      if(pending) {
        const actual=e.verify(pending.t);
        if(actual==='pending') continue;
        if(actual===pending.condition) chosen.push(actual);
        pending=null;
        due=s.wall+.5;
      }
      if(s.wall<due) continue;
      const phase=e.phase(s.wall);
      if(phase===null) continue;
      const rest=chosen.length%2===0;
      const target=rest ? e.quietPhase : e.busyPhase;
      if(phase>=target && phase-target<.055) {
        pending={condition:rest?'quiet':'busy',t:e.toSample(s.wall)};
      }
    }
    assert.equal(chosen.length,10,`period ${period}, elapsed ${s.wall-start}`);
    assert.equal(chosen.filter(c=>c==='quiet').length,5);
  }
});
test('silent preview follows the exact bench scheduler without affecting the score',()=>{
  for (const period of [3,4.4,6.8]) {
    const a=session({period,lag:.45}).learn();
    const b=session({period,lag:.45}).learn();
    // Enter review with a clean overlay, just as a new set of taps does.
    for (const s of [a,b]) s.engine.setCalibration(s.engine.cal);
    const before=b.engine.score;
    const preview=b.engine.tick.bind(b.engine);
    b.engine.tick=now=>preview(now,{preview:true});
    a.cues.length=b.cues.length=0;
    a.run(48);
    b.run(48);
    assert.ok(a.cues.length>3);
    assert.deepEqual(b.cues,a.cues);
    assert.deepEqual(b.engine.score,before);
    assert.equal(a.engine.score.offered,before.offered+a.cues.length);
  }
});
