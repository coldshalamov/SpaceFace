// Footage recorder shell for the NPU lab substrate. Boots the real game on the
// swarm round route, flies with the real input path, and captures composited
// frames with capturePage piped to ffmpeg — real graphics, real VFX, no boot.
const { app, BrowserWindow } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const URL_TO_LOAD = process.env.SPACEFACE_NPU_LAB_URL;
const SECONDS = Number(process.env.SPACEFACE_NPU_RECORD_SECONDS || 26);
const FPS = 15;
const OUT = process.env.SPACEFACE_NPU_RECORD_OUT;
if (process.env.SPACEFACE_NPU_LAB_WEBNN !== '0') {
  app.commandLine.appendSwitch('enable-features', 'WebMachineLearningNeuralNetwork,WebNNOnnxRuntime');
}
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.disableHardwareAcceleration = false;

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1280, height: 720, show: true, backgroundColor: '#03070d',
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('console-message', (d) => {
    const m = String(d && d.message || '');
    if (!/content-visibility|Security Warning|Particle system/.test(m)) console.log('[page]', m.slice(0, 160));
  });
  win.loadURL(URL_TO_LOAD).then(async () => {
    const wc = win.webContents;
    let inFlight = false;
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const mode = await wc.executeJavaScript('window.SF && window.SF.state && window.SF.state.mode').catch(() => null);
      if (mode === 'flight') { inFlight = true; break; }
      if (i % 10 === 0) console.log('[record] waiting for flight, mode =', mode);
    }
    if (!inFlight) { console.error('[record] never reached flight'); app.exit(1); return; }
    console.log('[record] in flight — capturing', SECONDS, 's at', FPS, 'fps');
    await wc.executeJavaScript(`(() => {
      const down = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      const up = (code) => window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      down('KeyW');
      window.__recTimers = [
        setInterval(() => { down('Space'); setTimeout(() => up('Space'), 240); }, 1200),
        setInterval(() => { const c = Math.random() < 0.5 ? 'KeyA' : 'KeyD'; down(c); setTimeout(() => up(c), 650); }, 2400),
      ];
      return true;
    })()`);
    const ffmpeg = spawn('ffmpeg', [
      '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-i', 'pipe:0',
      '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '5M', '-pix_fmt', 'yuv420p', '-an', OUT,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });
    ffmpeg.stderr.on('data', () => {});
    const frames = Math.round(SECONDS * FPS);
    const interval = 1000 / FPS;
    let written = 0;
    const start = Date.now();
    for (let i = 0; i < frames; i++) {
      const due = start + i * interval;
      const wait = due - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      try {
        const img = await wc.capturePage();
        const jpeg = img.toJPEG(88);
        if (jpeg && jpeg.length) { ffmpeg.stdin.write(jpeg); written++; }
      } catch (_) { /* a dropped frame is fine */ }
    }
    ffmpeg.stdin.end();
    await new Promise((r) => ffmpeg.on('close', r));
    await wc.executeJavaScript('(window.__recTimers || []).forEach(clearInterval), true').catch(() => {});
    console.log('[record] written', OUT, Math.round((fs.existsSync(OUT) ? fs.statSync(OUT).size : 0) / 1024), 'KB from', written, 'frames');
    app.exit(written > frames * 0.5 ? 0 : 1);
  }).catch((error) => {
    console.error('[record] failed', error && error.message || error);
    app.exit(1);
  });
});
