import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFileSync(path.join(root, ...parts), 'utf8');
const { allowCheck, allowRequest, isOurPage } = createRequire(import.meta.url)('../policy.cjs');

const indexPath = path.join(root, 'index.html');
const page = pathToFileURL(indexPath).href;
const ask = (over = {}) =>
  allowRequest({ permission: 'media', url: page, mediaTypes: ['video'], demoOnly: false, indexPath, ...over });

test('only our page may open the camera, and only for video', () => {
  assert.equal(ask(), true);
  assert.equal(ask({ url: `${page}?demo=1` }), true);
  assert.equal(ask({ mediaTypes: ['audio'] }), false);
  assert.equal(ask({ mediaTypes: ['video', 'audio'] }), false);
  assert.equal(ask({ mediaTypes: [] }), false);
  assert.equal(ask({ mediaTypes: undefined }), false);
  assert.equal(ask({ permission: 'geolocation' }), false);
  assert.equal(ask({ url: 'https://example.com/index.html' }), false);
  assert.equal(ask({ url: pathToFileURL(path.join(root, 'other.html')).href }), false);
  assert.equal(isOurPage('file://%', indexPath), false);
});

test('demo mode refuses the camera even if something asks', () => {
  assert.equal(ask({ demoOnly: true }), false);
  assert.equal(
    allowCheck({ permission: 'media', url: page, mediaType: 'video', demoOnly: true, indexPath }),
    false,
  );
});

test('only the consent form can start the camera, and a retry goes back to it', () => {
  const app = read('src', 'app.js');
  const starts = [...app.matchAll(/(?<!function )\bbegin\(([^,)]*)/g)].map((m) => m[1]);
  assert.deepEqual(starts.sort(), ["'demo'", "'demo'", "'demo'", "'live'"]);
  const form = app.slice(app.indexOf("$('consent').addEventListener('submit'"), app.indexOf("on('stop'"));
  assert.match(form, /!consent\.adult \|\| !consent\.agree\) return;[\s\S]*begin\('live'/);
  const retry = app.slice(app.indexOf("on('retry'"), app.indexOf("on('summary-home'"));
  assert.match(retry, /show\('setup'\)/);
});

test('the consent screen covers age, sharing, limits, terms and help', () => {
  const html = read('index.html').replace(/\s+/g, ' ');
  const setup = html.slice(html.indexOf('<section id="setup"'), html.indexOf('<section id="session"'));
  for (const id of ['adult', 'agree']) {
    assert.ok(setup.includes(`<input id="${id}" type="checkbox" required />`), id);
  }
  assert.ok(setup.includes('<input id="telemetry" type="checkbox" />'), 'telemetry starts unticked');
  for (const words of [
    '18 or older',
    'automatically sends derived measurements',
    'shares them with Anthropic',
    'Neither you nor this app can currently turn that off',
    'Not a medical device',
    'presagetech.com/legal/terms-of-service',
    'presagetech.com/legal/privacy-policy',
    'support@presagetech.com',
  ]) {
    assert.ok(setup.includes(words), words);
  }
});

test('the SDK is imported in exactly one page file', () => {
  const importing = readdirSync(path.join(root, 'src')).filter((name) =>
    /from '@smartspectra/.test(read('src', name)),
  );
  assert.deepEqual(importing, ['live-entry.js']);
  assert.doesNotMatch(read('index.html'), /live\.js/);
});

test('normal app modules never store, upload or record', () => {
  const banned =
    /localStorage|sessionStorage|indexedDB|document\.cookie|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|MediaRecorder|requestInsight/;
  for (const name of readdirSync(path.join(root, 'src'))) {
    assert.doesNotMatch(read('src', name), banned, name);
  }
  assert.match(read('index.html'), /connect-src 'none'/);
});

test('every element the app looks up exists once', () => {
  const html = read('index.html');
  const app = read('src', 'app.js');
  const wanted = new Set([...app.matchAll(/(?:\$|\bon|\bsay)\('([a-z-]+)'/g)].map((m) => m[1]));
  assert.ok(wanted.size > 30);
  for (const id of wanted) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `id="${id}"`);
  }
});
test('the local chart presenter has no access to an input stream, key or microphone',()=>{
  const app = read('src','app.js');
  const entry = read('launch.js');
  const clip = read('presentation','chart.js');
  assert.match(entry,/if \(local && .*get\('showcase'\) === '1'\)/);
  assert.match(clip,/r.stream = page.captureStream\(24\)/);
  assert.match(clip,/trace !== byId\('trace'\)/);
  assert.doesNotMatch(clip,/srcObject|getDisplayMedia|getUserMedia|querySelector|\bfetch\(|apiKey|localStorage|'key'|document\.body/);
  assert.match(app,/film = Boolean\(globalThis.chartClip && \$\('film'\).checked\)/);
  assert.match(app,/if \(r.options.film && !r.clipStarted && state === 'ready'\)/);
  assert.match(read('index.html'),/<input id="film" type="checkbox" \/>/);
  assert.ok(app.includes('globalThis.chartClip?.interrupt();'));
  assert.ok(clip.includes('URL.revokeObjectURL(url)'));
});

test('the website offers only a simulation even with a manipulated query',()=>{
  const app=read('src','app.js');
  assert.ok(app.includes("const browserDemo = location.protocol !== 'file:'"));
  assert.ok(app.includes('const demoOnly = browserDemo ||'));
  assert.ok(app.includes("if (run || (demoOnly && kind !== 'demo')) return;"));
  assert.ok(read('index.html').includes('id="go-setup" class="primary" type="button" hidden'));
});
