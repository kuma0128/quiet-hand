// The hosted demo uses our ES modules and the simulator only.
// Electron runs a local bundle. The SDK client is separate until consent.
// Only the opt-in local presenter loads the chart recorder. The regular
// desktop launch and hosted demo have no recording controls or recorder.
const local = location.protocol === 'file:' || location.hostname === '127.0.0.1';
if (local && new URLSearchParams(location.search).get('showcase') === '1') {
  const tool = document.createElement('script');
  tool.src = './presentation/chart.js';
  document.head.append(tool);
}
if (location.protocol === 'file:') {
  const client = document.createElement('script');
  client.src = './dist/app.js';
  document.head.append(client);
} else {
  import('./src/app.js');
}
