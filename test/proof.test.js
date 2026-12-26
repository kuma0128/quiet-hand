import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStroke, compare, describe, makePlan, strokeWobble } from '../src/proof.js';
import { seeded } from './seeded.js';

const line = (wave, slope = 0) =>
  Array.from({ length: 80 }, (_, i) => ({ x: i * 5, y: slope * i * 5 + wave * Math.sin(i / 3) }));

const trials = (quiet, busy, busySeconds = 1) => [
  ...quiet.map((wobble) => ({ condition: 'quiet', wobble, seconds: 1 })),
  ...busy.map((wobble) => ({ condition: 'busy', wobble, seconds: busySeconds })),
];

test('the plan is balanced and its order varies', () => {
  const plans = [1, 2, 3, 4].map((seed) => makePlan(10, seeded(seed)));
  for (const plan of plans) assert.equal(plan.filter((c) => c === 'quiet').length, 5);
  assert.ok(new Set(plans.map(String)).size > 1);
});

test('a straight stroke at an angle is not a wobble', () => {
  assert.ok(strokeWobble(line(0, 0.2), 395) < 1e-6);
});

test('a shakier stroke scores higher', () => {
  assert.ok(strokeWobble(line(4), 395) > 2 * strokeWobble(line(1), 395));
});

test('a short or empty stroke is rejected, not scored', () => {
  assert.equal(strokeWobble(line(1).slice(0, 30), 395), null);
  assert.equal(strokeWobble([], 395), null);
});

test('a clean split gives the exact permutation p-value', () => {
  const result = compare(trials([1, 1.1, 1.2, 1.3, 1.4], [2, 2.1, 2.2, 2.3, 2.4]));
  assert.equal(result.splits, 252);
  assert.ok(Math.abs(result.p - 2 / 252) < 1e-12);
  assert.equal(result.verdict, 'quiet');
});

test('it will say so when the tone makes things worse', () => {
  const result = compare(trials([2, 2.1, 2.2, 2.3, 2.4], [1, 1.1, 1.2, 1.3, 1.4]));
  assert.equal(result.verdict, 'busy');
  assert.match(describe(result).headline, /shakier/);
});

test('it does not claim a difference that could be luck', () => {
  const result = compare(trials([1, 2, 3, 2, 1], [2, 1, 3, 2, 2]));
  assert.equal(result.verdict, 'unclear');
  assert.match(describe(result).headline, /Too close to call/);
  const same = compare(trials([1, 1, 1, 1, 1], [1, 1, 1, 1, 1]));
  assert.equal(same.p, 1);
  assert.equal(describe(same).headline, 'No difference this time.');
});

test('it warns when the two sets were drawn at different speeds', () => {
  const result = compare(trials([1, 1.1, 1.2, 1.3, 1.4], [2, 2.1, 2.2, 2.3, 2.4], 2));
  assert.equal(result.unevenPace, true);
  assert.match(describe(result).detail, /different speeds/);
});
test('a zero comparison has no percentage denominator', () => {
  const result = describe(compare(trials([3,3,3,3,3],[0,0,0,0,0])));
  assert.match(result.headline,/shakier/);
  assert.doesNotMatch(result.headline,/%|NaN/);
  assert.match(result.detail,/3\.00 px/);
  assert.equal(describe(compare(trials([0,0,0,0,0],[0,0,0,0,0]))).headline,'No difference this time.');
});
test('stroke labels wait for a trace and never swap on a prediction miss',()=>{
  const trial={condition:'quiet',deadline:42};
  assert.equal(checkStroke(trial,'pending',41),'pending');
  assert.equal(checkStroke(trial,'pending',42),'repeat');
  assert.equal(checkStroke(trial,'invalid',39),'repeat');
  assert.equal(checkStroke(trial,'busy',39),'repeat');
  assert.equal(checkStroke(trial,'quiet',39),'keep');
  assert.equal(trial.condition,'quiet');
});
