// Dev-only Electron shell for the WebNN/NPU graphics lab.
// Keeps the experimental feature flags out of the production game shell.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');

const LAB_URL = process.env.SPACEFACE_NPU_LAB_URL || 'http://127.0.0.1:8123/npu-lab.html';
const HIDDEN = process.env.SPACEFACE_NPU_LAB_HIDDEN === '1';
const EXIT_ON_REPORT = process.env.SPACEFACE_NPU_LAB_EXIT_ON_REPORT === '1';
const TIMEOUT_MS = Number(process.env.SPACEFACE_NPU_LAB_TIMEOUT || 30000);

if (process.env.SPACEFACE_NPU_LAB_WEBNN !== '0') {
  app.commandLine.appendSwitch('enable-features', 'WebMachineLearningNeuralNetwork,WebNNOnnxRuntime');
}
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.disableHardwareAcceleration = false;

let finished = false;
function finish(code) {
  if (!finished) {
    finished = true;
    app.exit(code);
  }
}

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1500,
    height: 1260,
    show: !HIDDEN,
    backgroundColor: '#03070d',
    webPreferences: {
      offscreen: HIDDEN,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (EXIT_ON_REPORT) {
    setTimeout(() => {
      console.error('[npu-lab-driver] timed out waiting for the lab report');
      finish(2);
    }, TIMEOUT_MS);
  }
  if (!HIDDEN) win.maximize();

  win.webContents.on('console-message', (details) => {
    const message = String(details && details.message || '');
    console.log('[page]', message);
    if (EXIT_ON_REPORT && message.includes('[npu-lab-report]')) {
      const capturePath = process.env.SPACEFACE_NPU_LAB_CAPTURE;
      if (!capturePath) {
        finish(0);
      } else {
        win.webContents.capturePage().then((image) => {
          fs.mkdirSync(require('node:path').dirname(capturePath), { recursive: true });
          fs.writeFileSync(capturePath, image.toPNG());
          console.log('[npu-lab-driver] capture written', capturePath);
          finish(0);
        }).catch((error) => {
          console.error('[npu-lab-driver] capture failed', error && error.message || error);
          finish(0);
        });
      }
    }
    if (message.includes('Uncaught')) finish(3);
  });
  win.webContents.on('did-fail-load', (_event, code, description) => {
    console.error('[npu-lab-driver] did-fail-load', code, description);
    finish(4);
  });
  win.webContents.on('render-process-gone', () => {
    console.error('[npu-lab-driver] renderer process exited');
    finish(5);
  });
  win.loadURL(LAB_URL).catch((error) => {
    console.error('[npu-lab-driver] loadURL failed', error && error.message || error);
    finish(6);
  });
});

app.on('window-all-closed', () => finish(0));
