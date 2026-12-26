import { DemoSource } from './demo-source.js';
import { QuietEngine, TAPS_NEEDED } from './engine.js';
import { explain, MULTIPLE_FACES, readHint } from './live-map.js';
import { checkStroke, compare, describe, makePlan, strokeWobble } from './proof.js';
import { Tone } from './tone.js';

const $ = (id) => document.getElementById(id);
const clock = () => performance.now() / 1000;
const browserDemo = location.protocol !== 'file:';
const demoOnly = browserDemo || new URLSearchParams(location.search).get('demo') === '1';
const tone = new Tone();

const PAGES = ['home', 'setup', 'session', 'recover', 'summary'];
const PHASES = ['warm', 'cal', 'check', 'bench', 'proof'];

let run = null; // the one session that may be active
let liveKey = ''; // in memory only, cleared whenever a session ends
let failed = null; // what kind of session the recovery page is about
let stopping = Promise.resolve();

function say(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

function show(page) {
  for (const id of PAGES) $(id).hidden = id !== page;
  if (page !== 'session') $(page).querySelector('h1').focus();
  window.scrollTo(0, 0);
}

function setMode() {
  document.body.dataset.mode = run ? run.kind : 'off';
  $('stop').hidden = !run;
  if (!run) {
    say('mode', 'Camera off');
  } else if (run.kind === 'demo') {
    say('mode', 'Demo: simulated breathing');
    say('stop', 'End demo (Esc)');
  } else {
    say('mode', run.cameraOn ? 'Camera on' : 'Camera starting');
    say('stop', 'Stop camera (Esc)');
  }
}

function setPhase(r, phase) {
  r.phase = phase;
  document.body.dataset.phase = phase;
  for (const name of PHASES) $(`p-${name}`).hidden = name !== phase;
  if (phase === 'cal') {
    r.invalidAt = null;
    r.tapWarning = '';
    $('tap').disabled = false;
    if (r.kind === 'demo') say('tap-help','Watch the simulated person. Tap just as the chest stops shrinking. Repeat four times, or skip to try a prepared example.');
    else say('tap-help','Breathe normally. Each time a breath out finishes, tap once. Four breaths help match your timing to the camera.');
    say('cal-text', `0 of ${TAPS_NEEDED} taps`);
    $('tap').focus({preventScroll:true});
  } else {
    $(`p-${phase}`).querySelector('h1').focus({preventScroll:true});
  }
  window.scrollTo(0, 0);
}

// --- session life cycle -----------------------------------------------------

function loadLiveBundle() {
  if (globalThis.QuietHandLive) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = './dist/live.js';
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(Object.assign(new Error('dist/live.js is missing'), { code: 'LIVE_BUNDLE_MISSING' }));
    };
    document.head.append(script);
  });
}

async function begin(kind, options = {}) {
  if (run || (demoOnly && kind !== 'demo')) return;
  globalThis.chartClip?.discard();
  const now = clock();
  const r = {
    kind,
    options,
    engine: new QuietEngine(),
    source: null,
    phase: 'warm',
    cameraOn: false,
    began: now,
    lastStep: now,
    offAt: options.minutes ? now + options.minutes * 60 : Infinity,
    lastRate: -Infinity,
    hint: '',
    lit: 0,
    silent: 0,
    state: '',
    proof: null,
  };
  run = r;
  tone.wake();
  say('rate', '–');
  say('confidence', '');
  $('live-view').hidden = kind !== 'live';
  $('demo-view').hidden = kind !== 'demo';
  $('faults').hidden = kind !== 'demo';
  $('skip').hidden = kind !== 'demo';
  $('go-proof').hidden = $('retap').closest('details').hidden = Boolean(options.film);
  $('film-status').hidden = !options.film;
  show('session');
  setPhase(r, 'warm');
  setMode();
  if (options.film) say('film-status','Chart clip armed. Waiting for calibration.');

  try {
    await stopping; // let an earlier session finish releasing the camera
    if (kind === 'live') await loadLiveBundle();
    if (run !== r) return;
    const shared = {
      clock,
      onEvent: (event) => {
        if (run === r) handle(r, event);
      },
    };
    r.source =
      kind === 'live'
        ? globalThis.QuietHandLive.create({
            ...shared,
            apiKey: liveKey,
            consent: options.consent,
            telemetry: options.telemetry,
          })
        : new DemoSource(shared);
    await r.source.start();
  } catch (error) {
    if (run === r) fail(error);
  }
}

/** Ends the active session. The interface changes at once, cleanup follows. */
function endRun() {
  const r = run;
  run = null;
  liveKey = '';
  tone.hush();
  $('preview').srcObject = null;
  $('film-status').hidden = true;
  for (const id of ['trace','strip']) $(id).width = 0;
  for (const id of ['dots','proof-strokes']) $(id).replaceChildren();
  for (const id of ['rate','confidence','state','state-more','score','proof-detail','proof-text',
    'proof-headline','proof-missed','check-note','trial-status','cal-text','warm-text','live']) say(id,'');
  $('trial-lamp').classList.remove('lit','unsure');
  $('lamp').classList.remove('lit','unsure');
  delete document.body.dataset.phase;
  setMode();
  if (r?.source) stopping = r.source.stop().catch(() => {});
  globalThis.chartClip?.interrupt();
  return r;
}

function fail(error) {
  const r = endRun();
  if (!r) return;
  const info = explain(error);
  const live = r.kind === 'live';
  failed = { kind: r.kind, minutes: r.options.minutes };
  say('recover-title', info.title);
  say('recover-action', info.action);
  say(
    'recover-camera',
    live ? 'The camera is off. It won’t restart unless you agree again.' : 'This happened in the demo. No camera was used.',
  );
  say('recover-code', `Code: ${info.code}`);
  $('retry').hidden = info.next === 'none';
  say('retry', live ? 'Back to the consent page' : 'Try again');
  show('recover');
}

const REASONS = {
  stop: '',
  clip: 'The 24-second chart clip is finished.',
  clipError: 'The chart could not be recorded. This session has stopped.',
  time: 'The camera turned itself off at the time you set.',
  crowd: 'The camera turned off because the SDK detected another face.',
  suspend: 'The camera turned off because the window was minimized or the computer locked.',
};

function finish(reason) {
  const r = endRun();
  if (!r) return;
  const { offered, checked, landed } = r.engine.score;
  say('summary-title', r.kind === 'live' ? 'The camera is off' : 'Demo ended');
  say('summary-why', REASONS[reason]);
  const lines = [];
  if (offered) lines.push(`Cues offered (including muted cues) · ${offered}`);
  if (checked) {
    lines.push(`${landed} of ${checked} checked cues began inside an estimated pause`);
  }
  if (r.silent >= 1) lines.push(`Silent for ${Math.round(r.silent)} seconds while the timing was uncertain`);
  if (!lines.length) lines.push('No cues this time.');
  $('summary-list').replaceChildren(
    ...lines.map((text) => Object.assign(document.createElement('li'), { textContent: text })),
  );
  say(
    'summary-note',
    reason === 'clip'
      ? 'The chart stays in memory until you leave this page. Use Save only if you want a local copy.' +
        (r.kind === 'live' ? ' Stopping cannot recall measurements already sent to Presage.' : ' This was a simulation.')
      : r.kind === 'live'
        ? 'Quiet Hand saved none of this, and leaving this page erases these numbers. Stopping doesn’t recall measurements the SDK already sent to Presage.'
        : 'Nothing was saved or sent. Leaving this page erases these numbers.',
  );
  show('summary');
}

function handle(r, event) {
  switch (event.type) {
    case 'samples':
      r.engine.ingest(event.samples, event.wall);
      break;
    case 'rate':
      if (r.engine.blocked) break;
      r.lastRate = clock();
      say('rate', event.stable ? event.value.toFixed(1) : '–');
      say(
        'confidence',
        event.stable
          ? `Confidence ${Math.round(event.confidence)}%${r.kind === 'demo' ? ' (simulated)' : ''}`
          : 'Not steady enough to show',
      );
      break;
    case 'stream':
      r.cameraOn = true;
      $('preview').srcObject = event.stream;
      setMode();
      break;
    case 'hint': {
      const { text, blocking } = readHint(event.code);
      r.hint = text;
      r.engine.blocked = blocking;
      if (blocking) {
        tone.hush();
        r.lit = 0;
        say('rate', '–');
        say('confidence', '');
      }
      if (event.code === MULTIPLE_FACES && r.kind === 'live') finish('crowd');
      break;
    }
    case 'error':
      fail(event.error);
      break;
    default:
  }
}

// --- the loop ---------------------------------------------------------------

const RETRY_TAPS = {
  unmatched: 'I couldn’t match those taps to your breathing. Sit still and try four more.',
  ambiguous: 'I can’t tell in from out yet. Try again, and tap only once you feel empty.',
  scattered: 'Those taps were too spread out. Try four more at your normal pace.',
};

function describeState(r, state) {
  switch (state) {
    case 'ready':
      return ['Following you', ''];
    case 'short':
      return ['Staying silent', 'The pause is too short to cue. Keep breathing normally.'];
    case 'irregular':
      return ['Staying silent', 'Your breathing is uneven right now. The tone returns when it settles.'];
    case 'blocked':
      return ['Staying silent', r.hint];
    case 'lost':
      return ['Staying silent', r.hint || 'I can’t read your breathing. Sit still, and pause if you’re talking.'];
    default:
      return ['Learning your rhythm', 'This takes a few breaths.'];
  }
}

function stepWarm(r, now, state) {
  if (state === 'calibrate') {
    setPhase(r, 'cal');
    return;
  }
  const waited = now - r.began;
  say(
    'warm-text',
    r.hint ||
      (waited > 75
        ? 'Still no clear reading. Light your face and upper chest, keep the camera still, and avoid dark or tightly striped tops.'
        : 'Sit still with your face and upper chest in view. This usually takes about 30 seconds.'),
  );
}

function stepCalibration(r, now, state) {
  const clear = state === 'calibrate';
  $('tap').setAttribute('aria-disabled',String(!clear));
  if (!clear) {
    r.invalidAt ??= now;
    if (now - r.invalidAt > 1 && r.engine.taps.length) {
      r.engine.clearTaps();
      r.tapWarning = 'Reading interrupted. Start again with four taps.';
    }
    const warning = r.hint || (state === 'lost' ? 'Signal lost. Waiting for a clear reading.' : 'Waiting for a few clear breaths.');
    say('cal-text', warning);
    say('live', warning);
    return;
  }
  r.invalidAt = null;
  const count = r.engine.taps.length;
  const text = count ? `${count} of ${TAPS_NEEDED} taps` : (r.tapWarning || '0 of 4 taps');
  const result = count >= TAPS_NEEDED ? r.engine.tryCalibrate(now, {review:true}) : null;
  if (result?.ok) {
    resetPreview(r, now);
    say('check-note',result.ambiguous
      ? 'Two directions fitted your taps almost equally well. Check this silent preview before deciding.'
      : 'Check this silent preview before starting. Processing delay can make a good tap look early.');
    say('trial-help',r.kind === 'demo'
      ? 'The lamp should flash when the simulated chest is small and still. If it stays dark or flashes at the top, try the other direction.'
      : 'The lamp should flash just after you breathe out. If it stays dark or flashes when you feel full, try the other direction. Keep breathing normally.');
    setPhase(r, 'check');
  } else if (result) {
    r.engine.clearTaps();
    r.tapWarning = RETRY_TAPS[result.reason];
    say('cal-text', r.tapWarning);
    say('live', r.tapWarning);
  } else {
    const msg = count >= TAPS_NEEDED ? (r.kind === 'demo'
      ? 'Matching your taps to the simulated trace…' : 'Matching your taps to the camera…') : text;
    say('cal-text',msg);
    say('live',msg);
  }
}

function resetPreview(r, now) {
  r.trialStart = now;
  r.trialUntil = 0;
  r.trialShown = false;
  $('trial-lamp').classList.remove('lit','unsure');
  $('accept-time').disabled = true;
  say('trial-status','');
  say('live','');
}

function stepCheck(r, now, state) {
  const cue = r.engine.tick(now, {preview:true});
  if (cue) {
    r.trialUntil = now + cue.seconds;
    r.trialShown = true;
  } else if (state !== 'ready') {
    r.trialUntil = 0;
  }
  const lit = now < r.trialUntil;
  $('accept-time').disabled = !r.trialShown || state !== 'ready';
  $('trial-lamp').classList.toggle('lit',lit);
  $('trial-lamp').classList.toggle('unsure',state !== 'ready');
  const stalled = !r.trialShown && now - r.trialStart > Math.max(10, 2.2 * (r.engine.stats?.cycle || 0));
  let status = 'Watching the next breath…';
  if (lit) status = 'Estimated pause';
  else if (state !== 'ready') status = r.hint || describeState(r,state)[1] || 'Waiting for a clear reading.';
  else if (stalled) status = 'No cue yet. Try the other direction or tap again. Confirm only after a matching flash.';
  say('trial-status',status);
}

function stepBench(r, now, dt, state) {
  const cue = r.engine.tick(now);
  if (cue) {
    r.lit = now + cue.seconds;
    tone.rest(cue.seconds);
  }
  if (state !== 'ready') {
    r.silent += dt;
    if (r.lit > now) {
      r.lit = 0;
      tone.hush();
    }
  }
  const lit = now < r.lit;
  $('lamp').classList.toggle('lit', lit);
  $('lamp').classList.toggle('unsure', state !== 'ready');
  const [title, more] = describeState(r, state);
  say('state', lit ? 'At rest' : title);
  say('state-more', more);
  if (state !== r.state) {
    r.state = state;
    say('live', `${title}. ${more}`);
  }
  if (r.options.film && !r.clipStarted && state === 'ready') {
    r.clipStarted = true;
    drawTrace(r, now);
    globalThis.chartClip?.start({
      demo: r.kind === 'demo',
      trace: $('trace'),
      read: () => ({ state: r.state, lit: r.lit > clock(), ...r.engine.score }),
      complete: () => { if (run === r) finish('clip'); },
      failed: () => { if (run === r) finish('clipError'); }
    });
  }
  const { checked, landed } = r.engine.score;
  say('score', checked ? `${landed} of ${checked} checked cues began inside a pause` : 'Checking each cue against the next breath…');
}

function step() {
  const r = run;
  if (!r) return;
  const now = clock();
  const dt = now - r.lastStep;
  r.lastStep = now;
  if (now > r.offAt) return void finish('time');
  if (now - r.lastRate > 4 && Number.isFinite(r.lastRate)) {
    r.lastRate = -Infinity;
    say('rate', '–');
    say('confidence','Waiting for a fresh reading');
  }
  const state = r.engine.status(now);
  if (r.phase === 'warm') stepWarm(r, now, state);
  else if (r.phase === 'cal') stepCalibration(r, now, state);
  else if (r.phase === 'check') stepCheck(r,now,state);
  else if (r.phase === 'bench') stepBench(r, now, dt, state);
  else stepProof(r, now, state);
}

// --- the stroke test --------------------------------------------------------

const DOT = 40; // distance of each dot from the edge of the strip

function startProof(r) {
  r.lit = 0;
  tone.hush();
  r.proof = { plan: makePlan(), trials: [], missed:0, pending:null, stage: 'idle', points: [], origin: null, armedAt: 0, goAt: 0, note: '' };
  $('proof-run').hidden = false;
  $('proof-result').hidden = true;
  $('proof-again').hidden = true;
  setPhase(r, 'proof');
}

function leaveProof(r) {
  r.proof = null;
  r.state = '';
  setPhase(r, 'bench');
}

function stepProof(r, now, state) {
  const p = r.proof;
  if (p.stage === 'done') return;
  if (p.stage === 'checking') {
    const result = checkStroke(p.pending, r.engine.verify(p.pending.sampleTime), now);
    if (result === 'pending') {
      say('proof-text','Checking the timing against the next breath…');
      return;
    }
    p.stage = 'idle';
    p.points = [];
    if (result === 'keep') {
      p.trials.push(p.pending);
      p.note = '';
    } else {
      p.missed++;
      p.note = 'Timing unconfirmed. Repeat this stroke.';
    }
    p.pending = null;
    if (p.trials.length === p.plan.length) {
      showProof(r);
      return;
    }
  }
  if (p.stage === 'go' && state !== 'ready') {
    tone.hush();
    p.stage = 'idle';
    p.note = 'Signal lost. Lift your pen and repeat this stroke.';
    p.points = [];
  }
  if (p.stage === 'armed' && now - p.armedAt > 0.5) {
    const phase = r.engine.phase(now);
    if (phase !== null) {
      const target = p.plan[p.trials.length] === 'quiet' ? r.engine.quietPhase : r.engine.busyPhase;
      if (phase >= target && phase - target < 0.055) {
        p.stage = 'go';
        p.goAt = now;
        p.points = [p.startAt];
        p.sampleTime = r.engine.toSample(now);
        p.note = '';
        tone.go();
      }
    }
  }
  const progress = `Stroke ${p.trials.length + 1} of ${p.plan.length}.`;
  const waiting = state === 'ready' ? '' : ' Waiting for a clear reading of your breathing.';
  say('proof-text', `${progress}${p.note ? ` ${p.note}` : ''}${waiting}`);
}

function endStroke(r) {
  const p = r.proof;
  const seconds = clock() - p.goAt;
  if (r.engine.status(clock()) !== 'ready') {
    p.stage = 'idle';
    p.note = 'Reading interrupted. Try this stroke again.';
    p.points = [];
    return;
  }
  const wobble = strokeWobble(p.points, $('strip').clientWidth - 2 * DOT);
  p.stage = 'idle';
  if (wobble === null || seconds > 6) {
    p.note = 'That one didn’t count. Draw all the way to the right dot in one go.';
    return;
  }
  const path = p.points.map(({x,y}) => [x / $('strip').clientWidth, y / $('strip').clientHeight]);
  p.stage = 'checking';
  p.pending = {condition:p.plan[p.trials.length], wobble, seconds, path,
    sampleTime:p.sampleTime, deadline:clock()+16};
  p.note = '';
}

function showProof(r) {
  const p = r.proof;
  p.stage = 'done';
  const { headline, detail } = describe(compare(p.trials));
  say('proof-headline', headline);
  say('proof-detail', detail);
  say('live', headline);
  $('proof-demo').hidden = r.kind !== 'demo';
  say('proof-missed',`Timing retries · ${p.missed}. Groups use estimated phase at the cue. Ten strokes cannot establish a lasting effect.`);

  const most = Math.max(...p.trials.map((t) => t.wobble), 0.001);
  const svg = (name, attributes, text) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
    if (text) el.textContent = text;
    return el;
  };
  const rows = [['quiet', 'At rest', 35], ['busy', 'Mid-breath', 80]];
  $('dots').replaceChildren(
    ...rows.flatMap(([condition, label, y]) => [
      svg('text', { x: 0, y: y + 5 }, label),
      svg('line', { x1: 110, x2: 590, y1: y, y2: y }),
      ...p.trials
        .filter((t) => t.condition === condition)
        .map((t) => svg('circle', { class: condition, cx: 120 + (460 * t.wobble) / most, cy: y, r: 8 })),
    ]),
    svg('text', { x: 110, y: 120 }, 'steadier'),
    svg('text', { x: 590, y: 120, 'text-anchor': 'end' }, 'shakier'),
  );
  $('proof-strokes').replaceChildren(...p.trials.map(({condition,path,wobble},i) => {
    const row = svg('svg',{viewBox:'0 0 270 56',role:'img',
      'aria-label':`Stroke ${i+1}, ${condition === 'quiet' ? 'at rest' : 'mid-breath'}, ${wobble.toFixed(2)} pixels of wobble`});
    const y = 28;
    row.append(svg('line',{x1:35,x2:220,y1:y,y2:y,stroke:'#6f9a8c','stroke-dasharray':'3 4'}),
      svg('polyline',{fill:'none',stroke:condition === 'quiet' ? '#ffcf7a' : '#edf5ee',
        'stroke-width':2, points:path.map(([u,v]) => [30 + u*195, v*56].join(',')).join(' ')}),
      svg('text',{x:3,y:32,fill:'#a9c6ba','font-size':13},String(i+1)),
      svg('text',{x:225,y:32,fill:'#edf5ee','font-size':13},condition === 'quiet' ? 'Rest' : 'Mid'));
    return row;
  }));
  $('proof-run').hidden = true;
  $('proof-result').hidden = false;
  $('proof-again').hidden = false;
}

const strip = $('strip');
const place = (event) => {
  const box = strip.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
};

strip.addEventListener('pointerdown', (event) => {
  const p = run?.proof;
  if (!p || p.stage !== 'idle' || !event.isPrimary || event.button !== 0) return;
  const at = place(event);
  if (Math.hypot(at.x - DOT, at.y - strip.clientHeight / 2) > 34) {
    p.note = 'Start on the left dot.';
    return;
  }
  strip.setPointerCapture(event.pointerId);
  Object.assign(p, { stage: 'armed', origin: at, startAt:at, points: [], armedAt: clock(), note: 'Hold still until the tone.' });
});

strip.addEventListener('pointermove', (event) => {
  const p = run?.proof;
  if (!p || !event.isPrimary) return;
  if (p.stage === 'armed') {
    const at = place(event);
    p.startAt = at;
    if (Math.hypot(at.x - p.origin.x, at.y - p.origin.y) > 14) {
      p.stage = 'idle';
      p.note = 'Too soon. Wait for the tone, then draw.';
    }
  } else if (p.stage === 'go') {
    const events = event.getCoalescedEvents?.() ?? [];
    for (const e of events.length ? events : [event]) p.points.push(place(e));
    if (p.points[p.points.length - 1].x >= strip.clientWidth - DOT) endStroke(run);
  }
});

function liftPointer(event) {
  if (!event.isPrimary) return;
  const p = run?.proof;
  if (p?.stage === 'go') endStroke(run);
  else if (p?.stage === 'armed') {
    p.stage = 'idle';
    p.note = 'Keep holding the left dot until the tone.';
  }
}
strip.addEventListener('pointerup', liftPointer);
strip.addEventListener('pointercancel', liftPointer);

// --- drawing ----------------------------------------------------------------

function fit(canvas) {
  const ratio = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const [pw, ph] = [Math.round(w * ratio), Math.round(h * ratio)];
  if (canvas.width !== pw || canvas.height !== ph) Object.assign(canvas, { width: pw, height: ph });
  const g = canvas.getContext('2d');
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

function drawTrace(r, now) {
  const { g, w, h } = fit($('trace'));
  const { engine } = r;
  const right = engine.toSample(now);
  const points = engine.tracker.smooth.filter((p) => p.t > right - 20);
  if (points.length < 2 || !engine.cal) return;
  const up = engine.cal.emptyKind === 'min' ? 1 : -1;
  const values = points.map((p) => up * p.v);
  const lo = Math.min(...values);
  const span = Math.max(...values) - lo || 1;
  const x = (t) => w * (1 - (right - t) / 20);
  const y = (v) => h - 14 - ((up * v - lo) / span) * (h - 28);

  g.fillStyle = 'rgb(255 207 122 / 22%)';
  for (const rest of engine.windows) g.fillRect(x(rest.start), 0, x(rest.end) - x(rest.start), h);
  g.strokeStyle = '#edf5ee';
  g.lineWidth = 2;
  g.beginPath();
  points.forEach((p, i) => (i ? g.lineTo(x(p.t), y(p.v)) : g.moveTo(x(p.t), y(p.v))));
  g.stroke();
  // One tick per tone. Hollow means it missed.
  g.strokeStyle = '#ffcf7a';
  g.fillStyle = '#ffcf7a';
  for (const cue of engine.cues) {
    if (cue.t < right - 20) continue;
    g.beginPath();
    if (cue.landed === null) {
      const px=x(cue.t), py=h-7;
      g.moveTo(px,py-5);
      g.lineTo(px+5,py);
      g.lineTo(px,py+5);
      g.lineTo(px-5,py);
      g.closePath();
      g.stroke();
    } else {
      g.arc(x(cue.t), h - 7, 4, 0, 2 * Math.PI);
      if (cue.landed === false) g.stroke();
      else g.fill();
    }
  }
}

function drawStrip(p) {
  const { g, w, h } = fit(strip);
  const y = h / 2;
  g.strokeStyle = '#6f9a8c';
  g.setLineDash([4, 8]);
  g.beginPath();
  g.moveTo(DOT, y);
  g.lineTo(w - DOT, y);
  g.stroke();
  g.setLineDash([]);
  for (const x of [DOT, w - DOT]) {
    g.fillStyle = p.stage === 'go' ? '#ffcf7a' : p.stage === 'armed' && x === DOT ? '#edf5ee' : '#6f9a8c';
    g.beginPath();
    g.arc(x, y, 12, 0, 2 * Math.PI);
    g.fill();
  }
  if (p.points.length > 1) {
    g.strokeStyle = '#edf5ee';
    g.lineWidth = 2.5;
    g.lineJoin = 'round';
    g.beginPath();
    p.points.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.stroke();
  }
}

function draw() {
  const r = run;
  if (r) {
    if (r.phase === 'bench') drawTrace(r, clock());
    if (r.phase === 'proof' && r.proof.stage !== 'done') drawStrip(r.proof);
    if (r.source instanceof DemoSource) {
      const level = r.source.level();
      $('chest').style.transform = `scale(${1 + 0.05 * level}, ${1 + 0.16 * level})`;
    }
  }
  requestAnimationFrame(draw);
}

// --- controls ---------------------------------------------------------------

const on = (id, action) => $(id).addEventListener('click', action);

on('go-setup', () => show('setup'));
on('go-demo', () => begin('demo'));
on('film-demo', () => {
  if (!globalThis.chartClip) return;
  tone.muted = true;
  $('mute').setAttribute('aria-pressed', 'true');
  begin('demo', {film:true});
});
on('setup-back', () => {
  $('consent').reset();
  show('home');
});
$('consent').addEventListener('submit', (event) => {
  event.preventDefault();
  const key = $('key').value.trim();
  const consent = { adult: $('adult').checked, agree: $('agree').checked };
  if (demoOnly) return;
  if (!key || !consent.adult || !consent.agree) return;
  const film = Boolean(globalThis.chartClip && $('film').checked);
  const options = { consent, film, telemetry: $('telemetry').checked, minutes: Number($('minutes').value) };
  liveKey = key;
  $('consent').reset(); // the key leaves the page, and consent is asked every time
  begin('live', options);
});

on('stop', () => finish('stop'));
on('recover-home', () => {
  failed = null;
  show('home');
});
on('retry', () => {
  const last = failed;
  if (!last) return;
  failed = null;
  if (last.kind === 'demo') {
    begin('demo');
    return;
  }
  // The camera never restarts on an old agreement. The form was cleared when it
  // was sent, so the key and both boxes are empty. Only the time limit is kept.
  $('minutes').value = String(last.minutes);
  show('setup');
});
on('summary-home', () => {
  globalThis.chartClip?.discard();
  $('summary-list').replaceChildren();
  say('summary-why','');
  say('summary-note','');
  say('summary-title','');
  show('home');
});

// Count the press, not the release, so a slow press is not late or doubled.
// A click with no pointer behind it comes from the keyboard or a screen reader.
const tap = () => {
  if (run?.phase === 'cal' && run.engine.status(clock()) === 'calibrate') run.engine.addTap(clock());
};
$('tap').addEventListener('pointerdown', tap);
$('tap').addEventListener('click', (event) => {
  if (event.detail === 0) tap();
});
on('skip', () => {
  if (run?.phase !== 'cal' || run.kind !== 'demo') return;
  run.engine.setCalibration(run.source.answer);
  setPhase(run, 'bench');
});

on('accept-time', () => {
  if (run?.phase === 'check' && run.trialShown && run.engine.status(clock()) === 'ready') setPhase(run,'bench');
});
on('trial-flip', () => {
  if (run?.phase !== 'check') return;
  run.engine.flip();
  resetPreview(run, clock());
  say('check-note','Direction changed. Check the light again.');
});
on('trial-retap', () => {
  if (run?.phase !== 'check') return;
  run.engine.recalibrate();
  setPhase(run,'warm');
});

on('go-proof', () => run?.phase === 'bench' && !run.options.film && startProof(run));
on('proof-again', () => run?.proof && startProof(run));
on('proof-back', () => run?.proof && leaveProof(run));

function toggleMute() {
  tone.muted = !tone.muted;
  if (tone.muted) tone.hush();
  $('mute').setAttribute('aria-pressed', String(tone.muted));
}
on('mute', toggleMute);
$('volume').addEventListener('input', (event) => {
  tone.volume = Number(event.target.value);
});
on('earlier', () => run?.engine.nudge(-0.1));
on('later', () => run?.engine.nudge(0.1));
on('flip', () => run?.engine.flip());
on('retap', () => {
  if (!run) return;
  run.lit = 0;
  tone.hush();
  run.engine.recalibrate();
  setPhase(run, 'warm');
});
on('hide-preview', () => {
  const hide = $('preview').style.visibility !== 'hidden';
  $('preview').style.visibility = hide ? 'hidden' : '';
  $('hide-preview').setAttribute('aria-pressed', String(hide));
});
$('faults').addEventListener('click', (event) => {
  const button = event.target.closest('[data-fault]');
  if (button && run?.source instanceof DemoSource) run.source.setFault(button.dataset.fault || null);
});

document.addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key === 'Escape' && run) {
    finish('stop');
    return;
  }
  const inControl = event.target instanceof Element && event.target.closest('input, select, summary, button');
  if (run?.phase === 'cal' && event.code === 'Space' && (!inControl || event.target.id === 'tap')) {
    event.preventDefault();
    tap();
  } else if (run?.phase === 'bench' && event.key.toLowerCase() === 'm' && !event.target.closest?.('input')) {
    toggleMute();
  }
});

window.addEventListener('quiet-hand:suspend', () => {
  if (run?.kind === 'live') finish('suspend');
});
window.addEventListener('pagehide', () => endRun());

if (demoOnly) {
  $('go-setup').hidden = true;
  $('go-demo').classList.add('primary');
  $('source-link').hidden = !browserDemo;
  say('home-note', browserDemo
    ? 'Simulated breathing. No camera, account or key. For live SmartSpectra, use the desktop app.'
    : 'Simulated breathing. Camera blocked. For live SmartSpectra, close this and run npm start.');
} else {
  $('go-setup').hidden = false;
}

setMode();
setInterval(step, 25);
requestAnimationFrame(draw);
