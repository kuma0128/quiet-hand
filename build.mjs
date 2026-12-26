import { rmSync } from 'node:fs';
import { build } from 'esbuild';

// Two bundles on purpose. dist/app.js holds the interface and the simulated
// demo. dist/live.js holds the SmartSpectra client and is only requested by the
// page after the person has consented. `--demo` never touches the SDK at all.
const demoOnly = process.argv.includes('--demo');

const common = {
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome120',
  legalComments: 'inline',
  logLevel: 'info',
};

rmSync('dist', { recursive: true, force: true });
await build({ ...common, entryPoints: ['src/app.js'], outfile: 'dist/app.js' });
if (!demoOnly) {
  await build({ ...common, entryPoints: ['src/live-entry.js'], outfile: 'dist/live.js' });
}
