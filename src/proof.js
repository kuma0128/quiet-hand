// "Does it help me?" Ten strokes, half cued at rest and half mid-breath, in an
// order the person is not told. Pure logic, so the arithmetic can be tested.

export const STROKES = 10;

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function makePlan(n = STROKES, rng = Math.random) {
  const plan = Array.from({ length: n }, (_, i) => (i < n / 2 ? 'quiet' : 'busy'));
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [plan[i], plan[j]] = [plan[j], plan[i]];
  }
  return plan;
}

/** Evenly spaced points along the stroke, so slow parts do not count double. */
function resample(points, n = 64) {
  const along = [0];
  for (let i = 1; i < points.length; i++) {
    along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = along[along.length - 1];
  const out = [];
  let i = 1;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (i < points.length - 1 && along[i] < target) i++;
    const span = along[i] - along[i - 1];
    const f = span ? Math.min(1, (target - along[i - 1]) / span) : 0;
    out.push({
      x: points[i - 1].x + f * (points[i].x - points[i - 1].x),
      y: points[i - 1].y + f * (points[i].y - points[i - 1].y),
    });
  }
  return out;
}

/**
 * RMS distance from the stroke's own best-fit line. Drawing at a slight angle
 * is not a wobble. Returns null if the stroke is too short to judge.
 */
export function strokeWobble(points, guideLength) {
  if (points.length < 8) return null;
  const xs = points.map((p) => p.x);
  if (Math.max(...xs) - Math.min(...xs) < 0.8 * guideLength) return null;
  const pts = resample(points);
  const mx = mean(pts.map((p) => p.x));
  const my = mean(pts.map((p) => p.y));
  let sxx = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const slope = sxy / sxx;
  const scale = Math.hypot(1, slope);
  return Math.sqrt(mean(pts.map((p) => ((p.y - my - slope * (p.x - mx)) / scale) ** 2)));
}

function eachChoice(n, k, visit, from = 0, picked = []) {
  if (picked.length === k) {
    visit(picked);
    return;
  }
  for (let i = from; i <= n - (k - picked.length); i++) {
    picked.push(i);
    eachChoice(n, k, visit, i + 1, picked);
    picked.pop();
  }
}

/** Exact permutation test: every way of splitting the strokes is tried. */
export function compare(trials) {
  const quiet = trials.filter((t) => t.condition === 'quiet');
  const busy = trials.filter((t) => t.condition === 'busy');
  if (quiet.length < 2 || busy.length < 2) return null;
  const all = [...quiet, ...busy].map((t) => t.wobble);
  const total = all.reduce((a, b) => a + b, 0);
  const k = quiet.length;
  const gap = (sum) => (total - sum) / (all.length - k) - sum / k;
  const observed = gap(all.slice(0, k).reduce((a, b) => a + b, 0));
  let extreme = 0;
  let splits = 0;
  eachChoice(all.length, k, (idx) => {
    splits++;
    if (Math.abs(gap(idx.reduce((s, i) => s + all[i], 0))) >= Math.abs(observed) - 1e-9) extreme++;
  });
  const quietMean = mean(quiet.map((t) => t.wobble));
  const busyMean = mean(busy.map((t) => t.wobble));
  const p = extreme / splits;
  const quietTime = mean(quiet.map((t) => t.seconds));
  const busyTime = mean(busy.map((t) => t.seconds));
  return {
    quietMean,
    busyMean,
    change: busyMean > 1e-8 ? (busyMean - quietMean) / busyMean : null,
    p,
    splits,
    verdict: p >= 0.05 ? 'unclear' : observed > 0 ? 'quiet' : 'busy',
    unevenPace: Math.abs(quietTime - busyTime) > 0.25 * Math.max(quietTime, busyTime),
  };
}

export function describe(result) {
  const percent = result.change === null ? null : Math.round(Math.abs(result.change) * 100);
  const side = result.change >= 0 ? 'steadier' : 'shakier';
  const chance = `A random split of these ten strokes would look at least this lopsided ${Math.round(result.p * 100)}% of the time.`;
  const headline = {
    quiet: `Your strokes were ${percent}% steadier at rest.`,
    busy: `Your strokes were ${percent}% shakier at rest. The tone may not suit you.`,
    unclear:
      percent === 0
        ? 'No difference this time.'
        : `Too close to call. Strokes at rest were ${percent}% ${side}, which could easily be luck.`,
  }[result.verdict];
  const pace = result.unevenPace
    ? ' You also drew the two sets at different speeds, which can change the wobble by itself.'
    : '';
  const baseline = result.quietMean < 1e-8 && result.busyMean < 1e-8;
  const absolute = result.change === null && !baseline
    ? (result.verdict === 'unclear' ? 'Too close to call.' : 'Strokes at rest were shakier this time.')
    : null;
  const detail = 'Mean wobble at rest ' + result.quietMean.toFixed(2) +
    ' px, mid-breath ' + result.busyMean.toFixed(2) + ' px. ';
  return { headline: baseline ? 'No difference this time.' : (absolute ?? headline), detail: detail + chance + pace };
}
// Keep the assignment hidden while a stroke waits for its outcome. Reject
// missed cues instead of relabelling them, which would change the random plan.
export function checkStroke(trial, observed, now) {
  if (observed === 'pending' && now < trial.deadline) return 'pending';
  return observed === trial.condition ? 'keep' : 'repeat';
}
