'use strict';

const path = require('node:path');
const { app, BrowserWindow, powerMonitor, session } = require('electron');
const { allowCheck, allowRequest } = require('./policy.cjs');

const demoOnly = process.argv.includes('--demo');
const indexPath = path.join(__dirname, 'index.html');

function lockDown(ses) {
  // Electron's spell checker can download dictionaries. Nothing here needs it.
  ses.setSpellCheckerEnabled(false);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(
      allowRequest({
        permission,
        url: details?.requestingUrl || wc?.getURL() || '',
        mediaTypes: details?.mediaTypes,
        demoOnly,
        indexPath,
      }),
    );
  });
  ses.setPermissionCheckHandler((wc, permission, _origin, details) =>
    allowCheck({
      permission,
      url: wc?.getURL() || details?.requestingUrl || '',
      mediaType: details?.mediaType,
      demoOnly,
      indexPath,
    }),
  );
  // The page has no reason to use the network. The SDK's native runtime talks to
  // Presage from the main process, outside this session.
  ses.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, callback) => callback({ cancel: true }),
  );
}

function createWindow() {
  const webPreferences = {
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    // The person is looking at the bench, not at this window. Cues must stay on
    // time when another window covers it. Minimizing stops the camera instead.
    backgroundThrottling: false,
  };

  let bind = null;
  if (!demoOnly) {
    try {
      webPreferences.preload = require.resolve('@smartspectra/node-sdk/preload');
      ({ bindSmartSpectraIpc: bind } = require('@smartspectra/node-sdk/main'));
    } catch (error) {
      // Demo still works. Starting the camera will explain what is missing.
      console.error('SmartSpectra SDK could not be loaded:', error.message);
      delete webPreferences.preload;
    }
  }

  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 420,
    minHeight: 560,
    title: 'Quiet Hand',
    backgroundColor: '#0f2f2c',
    autoHideMenuBar: true,
    webPreferences,
  });

  if (bind) {
    // This also makes the SDK create its cache folder, before anyone has agreed
    // to anything. README.md says so. `npm run demo` never gets here.
    try {
      bind(win);
    } catch (error) {
      console.error('SmartSpectra SDK could not be connected:', error.message);
    }
  }

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());

  const suspend = () => {
    if (win.isDestroyed()) return;
    win.webContents
      .executeJavaScript("window.dispatchEvent(new Event('quiet-hand:suspend'))")
      .catch(() => {});
  };
  win.on('minimize', suspend);
  powerMonitor.on('suspend', suspend);
  powerMonitor.on('lock-screen', suspend);
  win.on('closed', () => {
    powerMonitor.removeListener('suspend', suspend);
    powerMonitor.removeListener('lock-screen', suspend);
  });

  const query = {};
  if (demoOnly) query.demo = '1';
  if (process.argv.includes('--showcase')) query.showcase = '1';
  win.loadFile(indexPath, {query});
}

app.whenReady().then(() => {
  lockDown(session.defaultSession);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
