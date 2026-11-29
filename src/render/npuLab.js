// Standalone dev bench for the experimental WebNN/NPU presentation path.
// It intentionally uses a generated 2D scene rather than the game renderer so
// the worker/copy/inference contract can be measured without touching gameplay.
import { createNpuFilterClient } from './npu/npuFilterClient.js';

const OUT_W = 768;
const OUT_H = 432;
const $ = (id) => document.getElementById(id);

const sourceCanvas = $('source-canvas');
const lowCanvas = $('low-canvas');
const referenceCanvas = $('reference-canvas');
const npuCanvas = $('npu-canvas');
const blendCanvas = $('blend-canvas');
const sceneCanvas = document.createElement('canvas');
sceneCanvas.width = OUT_W;
sceneCanvas.height = OUT_H;

const sceneCtx = sceneCanvas.getContext('2d', { alpha: false });
const sourceCtx = sourceCanvas.getContext('2d', { alpha: false });
const lowCtx = lowCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
const referenceCtx = referenceCanvas.getContext('2d', { alpha: false });
const npuCtx = npuCanvas.getContext('2d', { alpha: false });
const blendCtx = blendCanvas.getContext('2d', { alpha: false });
const npuImage = npuCtx.createImageData(OUT_W, OUT_H);
const coolNebula = sceneCtx.createRadialGradient(OUT_W / 2 - 190, OUT_H / 2 - 70, 20, OUT_W / 2 - 190, OUT_H / 2 - 70, 330);
coolNebula.addColorStop(0, 'rgba(21, 132, 158, 0.34)');
coolNebula.addColorStop(0.48, 'rgba(18, 58, 93, 0.15)');
coolNebula.addColorStop(1, 'rgba(0, 0, 0, 0)');
const warmNebula = sceneCtx.createRadialGradient(OUT_W / 2 + 210, OUT_H / 2 + 80, 10, OUT_W / 2 + 210, OUT_H / 2 + 80, 290);
warmNebula.addColorStop(0, 'rgba(172, 76, 34, 0.27)');
warmNebula.addColorStop(1, 'rgba(0, 0, 0, 0)');

const controls = {
  device: $('device-select'),
  mode: $('mode-select'),
  scale: $('scale-slider'),
  blend: $('blend-slider'),
  cadence: $('cadence-slider'),
};
const statsEls = {
  pill: $('status-pill'),
  backend: $('backend-label'),
  compile: $('compile-stat'),
  shape: $('shape-stat'),
  inference: $('inference-stat'),
  latency: $('latency-stat'),
  rate: $('rate-stat'),
  drops: $('drop-stat'),
};
const outputs = {
  scale: $('scale-output'),
  blend: $('blend-output'),
  cadence: $('cadence-output'),
};

const stars = Array.from({ length: 190 }, (_, i) => ({
  x: (Math.sin(i * 91.7) * 0.5 + 0.5) * OUT_W,
  y: (Math.sin(i * 47.31 + 2.1) * 0.5 + 0.5) * OUT_H,
  r: 0.35 + ((i * 17) % 10) / 9,
  phase: i * 0.37,
}));

let inputW = 384;
let inputH = 216;
let lastCaptureAt = 0;
let completedFrames = 0;
let fpsWindowStarted = performance.now();
let fpsWindowCount = 0;
let latestNpuFrame = false;
let lastStatsPaint = 0;
let recentInference = [];
let recentExtract = [];
let recentPack = [];
let recentUnpack = [];
let recentCapture = [];
let recentLatency = [];
let reported = false;
let bitmapCapturePending = false;
let configureTimer = 0;
let configuring = false;
let needsConfigure = false;

const pageParams = new URLSearchParams(location.search);
const autoReport = pageParams.has('autoreport');
const autoReportFrames = Math.max(24, Number(pageParams.get('frames')) || 24);
for (const [key, control] of Object.entries({ device: controls.device, mode: controls.mode, scale: controls.scale })) {
  if (pageParams.has(key)) control.value = pageParams.get(key);
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function setStatus(kind, text, backend = '') {
  statsEls.pill.className = `pill ${kind}`;
  statsEls.pill.textContent = text;
  statsEls.backend.textContent = backend;
}

function drawScene(t) {
  const c = sceneCtx;
  const cx = OUT_W / 2;
  const cy = OUT_H / 2;
  c.globalCompositeOperation = 'source-over';
  c.globalAlpha = 1;
  c.fillStyle = '#020711';
  c.fillRect(0, 0, OUT_W, OUT_H);

  c.fillStyle = coolNebula;
  c.fillRect(0, 0, OUT_W, OUT_H);
  c.fillStyle = warmNebula;
  c.fillRect(0, 0, OUT_W, OUT_H);

  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const s of stars) {
    const pulse = 0.35 + 0.65 * Math.abs(Math.sin(t * 0.0015 + s.phase));
    c.globalAlpha = pulse * 0.8;
    c.fillStyle = s.r > 0.9 ? '#d7fbff' : '#67d8ec';
    c.fillRect((s.x + t * 0.006 * s.r) % OUT_W, s.y, s.r, s.r);
  }
  c.restore();

  c.save();
  c.translate(cx, cy + 12 * Math.sin(t * 0.0007));
  c.rotate(t * 0.00018);
  c.strokeStyle = 'rgba(101, 231, 255, 0.28)';
  c.lineWidth = 2;
  for (let ring = 0; ring < 4; ring++) {
    c.beginPath();
    c.ellipse(0, 0, 180 + ring * 28, 54 + ring * 10, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.strokeStyle = 'rgba(255, 177, 77, 0.52)';
  c.lineWidth = 3;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.beginPath();
    c.moveTo(Math.cos(a) * 128, Math.sin(a) * 40);
    c.lineTo(Math.cos(a) * 188, Math.sin(a) * 58);
    c.stroke();
  }
  c.restore();

  const shipX = cx + Math.sin(t * 0.0011) * 130;
  const shipY = cy + Math.cos(t * 0.0014) * 55;
  const angle = Math.atan2(Math.cos(t * 0.0011) * 90, -Math.sin(t * 0.0014) * 80) + Math.PI / 2;
  c.save();
  c.translate(shipX, shipY);
  c.rotate(angle);
  c.globalCompositeOperation = 'lighter';
  c.shadowColor = '#65e7ff';
  c.shadowBlur = 18;
  c.fillStyle = '#d8fbff';
  c.beginPath();
  c.moveTo(0, -24);
  c.lineTo(14, 18);
  c.lineTo(0, 10);
  c.lineTo(-14, 18);
  c.closePath();
  c.fill();
  c.fillStyle = '#ff9c3f';
  c.fillRect(-3, 18, 6, 22 + 8 * Math.sin(t * 0.03));
  c.restore();

  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const p = ((t * 0.00055) + i / 9) % 1;
    const x = cx - 280 + p * 560;
    const y = cy + Math.sin(i * 2.3 + t * 0.001) * 105;
    c.strokeStyle = i % 2 ? 'rgba(255, 177, 77, 0.66)' : 'rgba(101, 231, 255, 0.62)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + 30, y - 5);
    c.stroke();
  }
  c.restore();

  c.fillStyle = 'rgba(255,255,255,0.035)';
  for (let y = 0; y < OUT_H; y += 4) c.fillRect(0, y, OUT_W, 1);
}

function updateDerivedResolution() {
  inputW = Math.max(96, Math.round((OUT_W * Number(controls.scale.value)) / 100));
  inputH = Math.max(54, Math.round((OUT_H * Number(controls.scale.value)) / 100));
  lowCanvas.width = inputW;
  lowCanvas.height = inputH;
  outputs.scale.textContent = `${controls.scale.value}% (${inputW}×${inputH})`;
  outputs.blend.textContent = `${controls.blend.value}%`;
  outputs.cadence.textContent = `${controls.cadence.value} ms`;
}

function drawReference() {
  lowCtx.imageSmoothingEnabled = true;
  lowCtx.imageSmoothingQuality = 'high';
  lowCtx.drawImage(sceneCanvas, 0, 0, inputW, inputH);
  referenceCtx.imageSmoothingEnabled = true;
  referenceCtx.imageSmoothingQuality = 'high';
  referenceCtx.clearRect(0, 0, OUT_W, OUT_H);
  referenceCtx.drawImage(lowCanvas, 0, 0, OUT_W, OUT_H);
}

function drawComposite() {
  blendCtx.globalCompositeOperation = 'source-over';
  blendCtx.globalAlpha = 1;
  blendCtx.clearRect(0, 0, OUT_W, OUT_H);
  blendCtx.drawImage(referenceCanvas, 0, 0);
  if (latestNpuFrame) {
    blendCtx.globalCompositeOperation = controls.mode.value === 'ghost' ? 'screen' : 'source-over';
    blendCtx.globalAlpha = Number(controls.blend.value) / 100;
    blendCtx.drawImage(npuCanvas, 0, 0);
    blendCtx.globalAlpha = 1;
    blendCtx.globalCompositeOperation = 'source-over';
  }
}

function remember(list, value) {
  list.push(value);
  if (list.length > 90) list.shift();
}

function updateStats(message, latencyMs) {
  if (message) {
    remember(recentInference, message.timings.inferenceMs);
    remember(recentExtract, message.timings.extractMs || 0);
    remember(recentPack, message.timings.packMs);
    remember(recentUnpack, message.timings.unpackMs);
    remember(recentLatency, latencyMs);
    completedFrames += 1;
    fpsWindowCount += 1;
  }
  const now = performance.now();
  if (now - lastStatsPaint < 250) return;
  lastStatsPaint = now;
  const stats = client.stats();
  const elapsed = Math.max(1, now - fpsWindowStarted);
  statsEls.compile.textContent = stats.compileMs ? `${stats.compileMs.toFixed(1)} ms` : '—';
  statsEls.shape.textContent = `${inputW}×${inputH} → ${OUT_W}×${OUT_H}`;
  statsEls.inference.textContent = recentInference.length ? `${median(recentInference).toFixed(2)} ms` : '—';
  statsEls.latency.textContent = recentLatency.length ? `${median(recentLatency).toFixed(1)} ms` : '—';
  statsEls.rate.textContent = `${(fpsWindowCount * 1000 / elapsed).toFixed(1)}/s`;
  statsEls.drops.textContent = `${stats.dropped} / ${stats.submitted + stats.dropped}`;
  if (elapsed > 5000) {
    fpsWindowStarted = now;
    fpsWindowCount = 0;
  }
}

function maybeAutoReport() {
  if (!autoReport || reported || completedFrames < autoReportFrames) return;
  reported = true;
  const stats = client.stats();
  console.log(`[npu-lab-report]${JSON.stringify({
    deviceType: stats.deviceType,
    mode: stats.mode,
    compileMs: stats.compileMs,
    inputWidth: inputW,
    inputHeight: inputH,
    outputWidth: OUT_W,
    outputHeight: OUT_H,
    bitmapCaptureMsMedian: median(recentCapture),
    workerExtractMsMedian: median(recentExtract),
    packMsMedian: median(recentPack),
    inferenceMsMedian: median(recentInference),
    unpackMsMedian: median(recentUnpack),
    latencyMsMedian: median(recentLatency),
    completed: stats.completed,
    dropped: stats.dropped,
    errors: stats.errors,
  })}`);
}

const client = createNpuFilterClient({
  ready(message) {
    setStatus('online', 'ONLINE', `${message.deviceType} / ${message.mode} / compiled ${message.compileMs.toFixed(1)} ms`);
    configuring = false;
    if (needsConfigure) {
      needsConfigure = false;
      scheduleConfigure();
    }
    updateStats();
  },
  frame(message, info) {
    npuImage.data.set(new Uint8ClampedArray(message.pixels));
    npuCtx.putImageData(npuImage, 0, 0);
    latestNpuFrame = true;
    updateStats(message, info.latencyMs);
    maybeAutoReport();
  },
  error(message) {
    setStatus('error', 'WEBNN ERROR', message.error || 'worker failure');
  },
});

async function configure() {
  configuring = true;
  setStatus('boot', 'COMPILING', 'building WebNN graph');
  npuCtx.clearRect(0, 0, OUT_W, OUT_H);
  latestNpuFrame = false;
  updateDerivedResolution();
  try {
    await client.init({
      deviceType: controls.device.value,
      mode: controls.mode.value,
      inputWidth: inputW,
      inputHeight: inputH,
      outputWidth: OUT_W,
      outputHeight: OUT_H,
    });
  } catch (error) {
    configuring = false;
    setStatus('error', 'UNAVAILABLE', error.message || 'WebNN unavailable');
    if (autoReport && !reported) {
      reported = true;
      console.log(`[npu-lab-report]${JSON.stringify({
        unavailable: true,
        error: error.message || 'WebNN unavailable',
        completed: 0,
        dropped: 0,
        errors: 1,
      })}`);
    }
  }
}

function scheduleConfigure() {
  if (configuring) {
    needsConfigure = true;
    return;
  }
  configuring = true;
  clearTimeout(configureTimer);
  configureTimer = setTimeout(configure, 120);
}

for (const control of [controls.device, controls.mode, controls.scale]) {
  control.addEventListener('input', scheduleConfigure);
}
for (const control of [controls.blend, controls.cadence]) {
  control.addEventListener('input', updateDerivedResolution);
}

function submitCapture(now) {
  if (!client.ready || configuring || client.busy || bitmapCapturePending || now - lastCaptureAt < Number(controls.cadence.value)) return;
  lastCaptureAt = now;
  bitmapCapturePending = true;
  const captureStarted = performance.now();
  createImageBitmap(lowCanvas).then((bitmap) => {
    remember(recentCapture, performance.now() - captureStarted);
    bitmapCapturePending = false;
    if (!client.submitFrame({ width: inputW, height: inputH, bitmap })) bitmap.close();
  }).catch(() => {
    bitmapCapturePending = false;
  });
}

function tick(now) {
  drawScene(now);
  sourceCtx.imageSmoothingEnabled = true;
  sourceCtx.drawImage(sceneCanvas, 0, 0, sourceCanvas.width, sourceCanvas.height);
  drawReference();
  submitCapture(now);
  drawComposite();
  updateStats();
  requestAnimationFrame(tick);
}

updateDerivedResolution();
setStatus('boot', 'BOOT', 'waiting for WebNN');
scheduleConfigure();
requestAnimationFrame(tick);
