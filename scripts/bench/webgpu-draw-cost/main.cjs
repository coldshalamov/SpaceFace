// Minimal Electron shell for the WebGPU-vs-WebGL draw-cost micro-benchmark (measurement only).
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('use-angle', 'd3d11');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('force_high_performance_gpu');
if (process.env.BENCH_UNSAFE_WEBGPU === '1') app.commandLine.appendSwitch('enable-unsafe-webgpu');
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1536, height: 864, useContentSize: true, show: false, webPreferences: { backgroundThrottling: false, contextIsolation: true } });
  win.showInactive();
  globalThis.__gpu = { status: app.getGPUFeatureStatus(), info: await app.getGPUInfo('complete').catch((e) => ({ error: String(e) })) };
  await win.loadURL(process.env.BENCH_URL || 'about:blank');
});
app.on('window-all-closed', () => app.quit());
