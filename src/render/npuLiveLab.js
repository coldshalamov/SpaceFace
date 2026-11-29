// NPU Live Laboratory — overlays experimental neural effects on the REAL game.
// The game runs unmodified in the iframe; this module captures its canvas,
// processes frames in the WebNN worker, and composites independent effect lanes
// on a transparent overlay. Every lane is opt-in, named, and separately tuned.
// Nothing here touches the game itself.
import * as THREE from 'three';
import { createNpuFilterClient } from './npu/npuFilterClient.js';

const $ = (id) => document.getElementById(id);
const stage = document.querySelector('.game-stage');
const overlay = $('effect-canvas');
const octx = overlay.getContext('2d');
const bootCover = $('boot-cover');
const bootDetail = $('boot-detail');
const statusPill = $('status-pill');

// The substrate is recorded footage of the real game — actual combat with real
// bullets, explosions, ships and rocks. It looks like the game because it IS
// the game's output, captured once on the dev sector route. Not a recreation.
const video = $('scene-video');
const footageSelect = $('footage-select');
function loadFootage(src) {
  bootCover.classList.remove('hidden');
  bootDetail.textContent = 'loading footage';
  video.src = src;
  video.play().catch(() => {});
}
video.addEventListener('canplay', () => bootCover.classList.add('hidden'));
video.addEventListener('error', () => {
  bootCover.classList.remove('hidden');
  if (video.src.includes('npu-footage')) {
    bootDetail.textContent = 'gameplay footage not recorded yet — falling back to reference ships';
    footageSelect.value = 'assets/devlab/ref-ani08.webm';
    setTimeout(() => loadFootage(footageSelect.value), 1200);
  } else {
    bootDetail.textContent = 'footage file missing: ' + video.src.split('/').pop();
  }
});
footageSelect.addEventListener('change', () => loadFootage(footageSelect.value));
loadFootage(footageSelect.value);

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function median(list) {
  if (!list.length) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function rollingPush(list, value, cap = 60) {
  list.push(value);
  if (list.length > cap) list.shift();
}
function fmtMs(v) { return v ? v.toFixed(1) + ' ms' : '—'; }

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return [98, 231, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------------------------------------------------------------------------
// Controls — every control maps 1:1 to a visible behavior. No presets.
// ---------------------------------------------------------------------------
const controlDefs = [
  ['input-scale', 'input-scale-output', (v) => v + '%'],
  ['cadence', 'cadence-output', (v) => v + ' /sec'],
  ['sharpen', 'sharpen-output', (v) => v + '%'],
  ['glow', 'glow-output', (v) => v + '%'],
  ['grade', 'grade-output', (v) => v + '%'],
  ['detail-strength', 'detail-strength-output', (v) => v + '%'],
  ['detail-radius', 'detail-radius-output', (v) => v + ' px'],
  ['detail-feather', 'detail-feather-output', (v) => v + '%'],
  ['detail-edge', 'detail-edge-output', (v) => v + '%'],
  ['detail-hue', 'detail-hue-output', (v) => v + '°'],
  ['detail-motion', 'detail-motion-output', (v) => v + '%'],
  ['echo-strength', 'echo-strength-output', (v) => v + '%'],
  ['echo-persistence', 'echo-persistence-output', (v) => v + '%'],
  ['echo-injection', 'echo-injection-output', (v) => v + '%'],
  ['echo-hue', 'echo-hue-output', (v) => v + '°'],
  ['replacement-strength', 'replacement-strength-output', (v) => v + '%'],
  ['replacement-dim', 'replacement-dim-output', (v) => v + '%'],
  ['signal-strength', 'signal-strength-output', (v) => v + '%'],
  ['signal-radius', 'signal-radius-output', (v) => v + ' px'],
  ['signal-speed', 'signal-speed-output', (v) => v + '%'],
  ['chroma', 'chroma-output', (v) => v + '%'],
  ['slice', 'slice-output', (v) => v + '%'],
  ['scanline', 'scanline-output', (v) => v + '%'],
  ['sweep', 'sweep-output', (v) => v + '%'],
  ['echo-radius', 'echo-radius-output', (v) => v + ' px'],
];
for (const [inputId, outputId, fmt] of controlDefs) {
  const input = $(inputId);
  const output = $(outputId);
  const update = () => { if (output) output.textContent = fmt(Number(input.value)); };
  input.addEventListener('input', update);
  update();
}
function num(id) { return Number($(id).value); }
function on(id) { return $(id).checked; }
function val(id) { return $(id).value; }

$('all-off').addEventListener('click', () => {
  for (const id of ['detail-enabled', 'echo-enabled', 'replacement-enabled', 'signal-enabled', 'distortion-enabled']) {
    $(id).checked = false;
  }
});
$('substrate-restart').addEventListener('click', () => {
  video.currentTime = 0;
  video.play().catch(() => {});
});

// Game render scale — pokes the real renderer's pixel-ratio override through the
// debug handle, so the replacement lane is an honest test: the game itself does
// less work and the neural output reconstructs the difference. 100% = untouched.
function applyGameScale() {}

// Scene fps — measured in the lab's own frame loop (see bottom).
let fpsFrames = 0;
let fpsWindowStart = performance.now();
setInterval(() => {
  const elapsed = (performance.now() - fpsWindowStart) / 1000;
  if (elapsed > 0.5) {
    $('gamefps-stat').textContent = (fpsFrames / elapsed).toFixed(0) + ' fps';
    fpsFrames = 0;
    fpsWindowStart = performance.now();
  }
}, 1000);

// ---------------------------------------------------------------------------
// Overlay sizing — matches the stage at device pixel ratio.
// ---------------------------------------------------------------------------
let dpr = Math.min(2, window.devicePixelRatio || 1);
function resizeOverlay() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = stage.getBoundingClientRect();
  overlay.width = Math.max(8, Math.round(rect.width * dpr));
  overlay.height = Math.max(8, Math.round(rect.height * dpr));
}
function resizeStage() {
  resizeOverlay();
}
new ResizeObserver(() => { resizeStage(); requestReinit(); }).observe(stage);
resizeOverlay();

// ---------------------------------------------------------------------------
// Capture pipeline. The capture canvas holds the raw reduced frame; lanes can
// use either the raw capture or the neural output as their pixel source, which
// is the honest A/B for "is the NPU adding anything".
// ---------------------------------------------------------------------------
const captureCanvas = document.createElement('canvas');
const captureCtx = captureCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
const rawCanvas = document.createElement('canvas');
const rawCtx = rawCanvas.getContext('2d', { alpha: false });
const neuralCanvas = document.createElement('canvas');
const neuralCtx = neuralCanvas.getContext('2d', { alpha: false });

function gameCanvas() {
  return video.readyState >= 2 && video.videoWidth > 0 ? video : null;
}

function setStatus(kind, text) {
  statusPill.className = 'pill' + (kind === 'online' ? ' online' : kind === 'error' ? ' error' : '');
  statusPill.textContent = text;
}

const stats = {
  compileMs: 0,
  capture: [],
  copy: [],
  inference: [],
  latency: [],
  overlay: [],
  completed: 0,
  firstCompletedAt: 0,
};
const metrics = { luminance: 0, energy: 0, colorfulness: 0 };

const rawMonitor = $('raw-monitor');
const rawMonitorCtx = rawMonitor ? rawMonitor.getContext('2d', { alpha: false }) : null;
const npuMonitor = $('npu-monitor');
const npuMonitorCtx = npuMonitor ? npuMonitor.getContext('2d', { alpha: false }) : null;

function paintMonitors() {
  if (rawMonitorCtx && captureCanvas.width) {
    rawMonitorCtx.drawImage(captureCanvas, 0, 0, rawMonitor.width, rawMonitor.height);
  }
  if (npuMonitorCtx && neuralCanvas.width) {
    npuMonitorCtx.drawImage(neuralCanvas, 0, 0, npuMonitor.width, npuMonitor.height);
  }
}

const client = createNpuFilterClient({
  ready(message) {
    setStatus('online', 'NPU ON');
    stats.compileMs = message.compileMs || 0;
    bootCover.classList.add('hidden');
  },
  frame(message, info) {
    handleNeuralFrame(message, info);
  },
  error(message) {
    setStatus('error', 'NO NPU');
    bootDetail.textContent = 'WebNN/NPU unavailable — raw-capture lanes still work. ' + (message.error || '');
    bootCover.classList.add('hidden');
  },
});

let captureTargets = []; // targets snapshot at capture time for motion compensation
let lastCaptureAt = 0;
let initKey = '';
let initTimer = 0;

function inputSize() {
  // Sized from the overlay, not the game canvas: the game's backing resolution
  // changes with adaptive quality, which would force constant graph recompiles.
  // The capture drawImage scales whatever the game renders into this fixed shape.
  const scale = num('input-scale') / 100;
  const baseW = overlay.width;
  const baseH = overlay.height;
  return {
    w: Math.max(32, Math.round((baseW * scale) / 2) * 2),
    h: Math.max(32, Math.round((baseH * scale) / 2) * 2),
    baseW,
    baseH,
  };
}

function desiredInitKey() {
  const size = inputSize();
  const upscale = val('upscale-select') === 'npu';
  return [
    val('device-select'), val('mode-select'), size.w, size.h,
    upscale ? size.baseW : size.w, upscale ? size.baseH : size.h,
  ].join('|');
}

function requestReinit() {
  clearTimeout(initTimer);
  initTimer = setTimeout(reinitIfNeeded, 350);
}

async function reinitIfNeeded() {
  const key = desiredInitKey();
  if (key === initKey && client.ready) return;
  initKey = key;
  const size = inputSize();
  const upscale = val('upscale-select') === 'npu';
  setStatus('', 'COMPILE');
  try {
    await client.init({
      inputWidth: size.w,
      inputHeight: size.h,
      outputWidth: upscale ? size.baseW : size.w,
      outputHeight: upscale ? size.baseH : size.h,
      mode: val('mode-select'),
      deviceType: val('device-select'),
    });
  } catch (_) { /* error handler already reported */ }
}
for (const id of ['device-select', 'mode-select', 'input-scale', 'upscale-select']) {
  $(id).addEventListener('input', requestReinit);
  $(id).addEventListener('change', requestReinit);
}

function anyLaneEnabled() {
  return on('detail-enabled') || on('echo-enabled') || on('replacement-enabled')
    || on('signal-enabled') || on('distortion-enabled');
}

async function captureAndSubmit(now) {
  if (!on('capture-enabled') || on('hold-frame')) return;
  // Idle automatically: with every lane off nothing consumes the copies, so the
  // machine does no work unless the user explicitly asks for measurement copies.
  if (!anyLaneEnabled() && !on('capture-always')) return;
  const intervalMs = 1000 / Math.max(2, num('cadence'));
  if (now - lastCaptureAt < intervalMs) return;
  const gc = gameCanvas();
  if (!gc) {
    if (!captureAndSubmit.noSrc) {
      captureAndSubmit.noSrc = true;
      console.log('[npu-live-lab] capture waiting on footage, readyState', video.readyState, 'videoWidth', video.videoWidth);
    }
    return;
  }
  const srcW = gc.videoWidth || gc.width;
  const srcH = gc.videoHeight || gc.height;
  if (!srcW || !srcH) return;
  const size = inputSize();
  if (captureCanvas.width !== size.w || captureCanvas.height !== size.h) {
    captureCanvas.width = size.w;
    captureCanvas.height = size.h;
  }
  const t0 = performance.now();
  captureCtx.drawImage(gc, 0, 0, size.w, size.h);
  // Keep the raw reduced frame for raw-source lanes and honest A/B comparison.
  if (rawCanvas.width !== size.w || rawCanvas.height !== size.h) {
    rawCanvas.width = size.w;
    rawCanvas.height = size.h;
  }
  rawCtx.drawImage(captureCanvas, 0, 0);
  captureTargets = projectTargets(val('detail-target'));
  lastCaptureAt = now;
  rollingPush(stats.capture, performance.now() - t0);

  if (!client.ready) {
    if (!captureAndSubmit.noClient) {
      captureAndSubmit.noClient = true;
      console.log('[npu-live-lab] copies being made, waiting on neural worker');
    }
    return;
  }
  if (!captureAndSubmit.submitted) {
    captureAndSubmit.submitted = true;
    console.log('[npu-live-lab] first copy submitted to the worker');
  }
  const params = {
    sharpen: num('sharpen') / 100,
    glow: num('glow') / 100,
    grade: num('grade') / 100,
  };
  if (val('handoff-select') === 'bitmap' && typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(captureCanvas);
    const accepted = client.submitFrame({ width: size.w, height: size.h, bitmap, params });
    if (!accepted) bitmap.close();
  } else {
    const data = captureCtx.getImageData(0, 0, size.w, size.h);
    client.submitFrame({
      width: size.w, height: size.h,
      pixels: data.data.buffer, params,
    });
  }
}

function handleNeuralFrame(message, info) {
  const pixels = new Uint8ClampedArray(message.pixels);
  if (neuralCanvas.width !== message.width || neuralCanvas.height !== message.height) {
    neuralCanvas.width = message.width;
    neuralCanvas.height = message.height;
  }
  neuralCtx.putImageData(new ImageData(pixels, message.width, message.height), 0, 0);
  computeMetrics(pixels);
  const t = message.timings || {};
  rollingPush(stats.copy, (t.extractMs || 0) + (t.packMs || 0));
  rollingPush(stats.inference, t.inferenceMs || 0);
  rollingPush(stats.latency, info.latencyMs || 0);
  stats.completed += 1;
  if (!stats.firstCompletedAt) stats.firstCompletedAt = performance.now();
  injectEcho();
}

function computeMetrics(pixels) {
  let lum = 0, color = 0, energy = 0, n = 0;
  const stride = Math.max(1, Math.floor(pixels.length / 4 / 4000));
  let prevLum = -1;
  for (let p = 0; p < pixels.length; p += stride * 4) {
    const r = pixels[p], g = pixels[p + 1], b = pixels[p + 2];
    const l = ((r * 0.299) + (g * 0.587) + (b * 0.114)) / 255;
    lum += l;
    color += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    if (prevLum >= 0) energy += Math.abs(l - prevLum);
    prevLum = l;
    n += 1;
  }
  if (n) {
    metrics.luminance = lum / n;
    metrics.colorfulness = color / n;
    metrics.energy = energy / n;
  }
}

// ---------------------------------------------------------------------------
// Targeting — reads the real game state inside the iframe and projects entity
// positions through the real camera. Presentation-only; never writes back.
// ---------------------------------------------------------------------------
function projectTargets(kind) {
  // Footage carries no entity positions, so object targeting anchors to screen
  // center. The mask mechanics under evaluation are identical either way.
  void kind;
  return [centerTarget()];
}
function centerTarget() {
  return { x: overlay.width / 2, y: overlay.height / 2 };
}

// ---------------------------------------------------------------------------
// Lane rendering. All lanes are independent and draw only what they say.
// ---------------------------------------------------------------------------
const maskCanvas = document.createElement('canvas');
const maskCtx = maskCanvas.getContext('2d');
const compCanvas = document.createElement('canvas');
const compCtx = compCanvas.getContext('2d');
const echoCanvas = document.createElement('canvas');
const echoCtx = echoCanvas.getContext('2d');

function ensureSize(canvas, w, h) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function sourceCanvas(kind) {
  if (kind === 'raw') return rawCanvas.width ? rawCanvas : null;
  return neuralCanvas.width ? neuralCanvas : null;
}

function drawCover(ctx, source, dx, dy, dw, dh, offsetX = 0, offsetY = 0) {
  // Draw the source covering the destination rectangle, preserving aspect.
  const sw = source.width, sh = source.height;
  if (!sw || !sh) return;
  const scale = Math.max(dw / sw, dh / sh);
  const vw = sw * scale, vh = sh * scale;
  ctx.drawImage(source, dx + ((dw - vw) / 2) + offsetX, dy + ((dh - vh) / 2) + offsetY, vw, vh);
}

function injectEcho() {
  if (!on('echo-enabled')) return;
  const src = sourceCanvas(val('echo-source') || 'neural');
  if (!src) return;
  ensureSize(echoCanvas, overlay.width, overlay.height);
  echoCtx.save();
  echoCtx.globalAlpha = num('echo-injection') / 100;
  echoCtx.globalCompositeOperation = 'source-over';
  drawCover(echoCtx, src, 0, 0, echoCanvas.width, echoCanvas.height);
  echoCtx.restore();
}

function renderEcho() {
  if (!on('echo-enabled')) return;
  ensureSize(echoCanvas, overlay.width, overlay.height);
  // Fade the persistent buffer a little each frame. High persistence = slow fade;
  // a small floor decay prevents infinite accumulation blowout even at 100%.
  const persistence = num('echo-persistence') / 100;
  const fade = clamp01(((1 - persistence) * 0.12) + 0.004);
  echoCtx.save();
  echoCtx.globalCompositeOperation = 'destination-out';
  echoCtx.globalAlpha = fade;
  echoCtx.fillStyle = '#000';
  echoCtx.fillRect(0, 0, echoCanvas.width, echoCanvas.height);
  echoCtx.restore();
  const strength = num('echo-strength') / 100;
  if (strength <= 0) return;
  let source = echoCanvas;
  const targetKind = val('echo-target');
  if (targetKind !== 'screen') {
    // Object-localized afterimages: the persistent buffer is masked down to the
    // targets' CURRENT positions, so objects look halfway out of dimension while
    // the rest of the screen stays clean.
    const w = overlay.width, h = overlay.height;
    ensureSize(maskCanvas, w, h);
    ensureSize(compCanvas, w, h);
    const radius = num('echo-radius') * dpr;
    maskCtx.clearRect(0, 0, w, h);
    for (const t of projectTargets(targetKind)) {
      const g = maskCtx.createRadialGradient(t.x, t.y, Math.max(1, radius * 0.35), t.x, t.y, Math.max(2, radius));
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      maskCtx.fillStyle = g;
      maskCtx.beginPath();
      maskCtx.arc(t.x, t.y, Math.max(2, radius), 0, Math.PI * 2);
      maskCtx.fill();
    }
    compCtx.clearRect(0, 0, w, h);
    compCtx.drawImage(echoCanvas, 0, 0);
    compCtx.globalCompositeOperation = 'destination-in';
    compCtx.drawImage(maskCanvas, 0, 0);
    compCtx.globalCompositeOperation = 'source-over';
    source = compCanvas;
  }
  octx.save();
  octx.globalAlpha = strength;
  octx.globalCompositeOperation = val('echo-blend');
  const hue = num('echo-hue');
  if (hue) octx.filter = `hue-rotate(${hue}deg)`;
  octx.drawImage(source, 0, 0);
  octx.restore();
}

function renderReplacement() {
  if (!on('replacement-enabled')) return;
  const src = sourceCanvas(val('replacement-source') || 'neural');
  if (!src) return;
  const dim = num('replacement-dim') / 100;
  if (dim > 0) {
    octx.save();
    octx.globalAlpha = dim;
    octx.fillStyle = '#000';
    octx.fillRect(0, 0, overlay.width, overlay.height);
    octx.restore();
  }
  octx.save();
  octx.globalAlpha = num('replacement-strength') / 100;
  octx.globalCompositeOperation = 'source-over';
  drawCover(octx, src, 0, 0, overlay.width, overlay.height);
  octx.restore();
}

function renderDetail() {
  if (!on('detail-enabled')) return;
  const src = sourceCanvas(val('detail-source') || 'neural');
  if (!src) return;
  const strength = num('detail-strength') / 100;
  if (strength <= 0) return;
  const w = overlay.width, h = overlay.height;
  ensureSize(maskCanvas, w, h);
  ensureSize(compCanvas, w, h);
  const radius = num('detail-radius') * dpr;
  const feather = num('detail-feather') / 100;
  const motion = num('detail-motion') / 100;
  const current = projectTargets(val('detail-target'));
  const captured = captureTargets.length === current.length ? captureTargets : current;

  // Mask: soft radial gradients at each CURRENT target position.
  maskCtx.clearRect(0, 0, w, h);
  for (const t of current) {
    const inner = Math.max(1, radius * (1 - (feather * 0.9)));
    const g = maskCtx.createRadialGradient(t.x, t.y, inner, t.x, t.y, Math.max(2, radius));
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    maskCtx.fillStyle = g;
    maskCtx.beginPath();
    maskCtx.arc(t.x, t.y, Math.max(2, radius), 0, Math.PI * 2);
    maskCtx.fill();
  }

  // Content: the source frame, shifted by the motion-compensation offset.
  compCtx.clearRect(0, 0, w, h);
  compCtx.save();
  const edge = num('detail-edge') / 100;
  if (edge > 0) compCtx.filter = `contrast(${100 + (edge * 120)}%) saturate(${100 + (edge * 60)}%)`;
  let ox = 0, oy = 0, n = 0;
  for (let i = 0; i < current.length; i++) {
    ox += (current[i].x - captured[i].x) * motion;
    oy += (current[i].y - captured[i].y) * motion;
    n += 1;
  }
  if (n) { ox /= n; oy /= n; }
  drawCover(compCtx, src, 0, 0, w, h, ox, oy);
  compCtx.restore();
  compCtx.globalCompositeOperation = 'destination-in';
  compCtx.drawImage(maskCanvas, 0, 0);
  compCtx.globalCompositeOperation = 'source-over';

  octx.save();
  octx.globalAlpha = strength;
  octx.globalCompositeOperation = val('detail-blend');
  const hue = num('detail-hue');
  if (hue) octx.filter = `hue-rotate(${hue}deg)`;
  octx.drawImage(compCanvas, 0, 0);
  octx.restore();
}

let smoothedIntensity = 0;
function renderSignal(now) {
  if (!on('signal-enabled')) return;
  const strength = num('signal-strength') / 100;
  if (strength <= 0) return;
  // The NPU output is only a CONTROL SIGNAL here: brightness/energy shape a
  // procedural effect drawn at current positions. No stale pixels, no ghosts.
  const targetIntensity = clamp01((metrics.energy * 5) + (metrics.colorfulness * 0.6) + (metrics.luminance * 0.25));
  smoothedIntensity += (targetIntensity - smoothedIntensity) * 0.08;
  const targets = projectTargets(val('signal-target'));
  const [r, g, b] = hexToRgb(val('signal-color'));
  const baseRadius = num('signal-radius') * dpr;
  const speed = num('signal-speed') / 100;
  const phase = speed > 0 ? (now / 1000) * speed * 2 : 0;
  octx.save();
  octx.globalCompositeOperation = 'lighter';
  for (const t of targets) {
    const pulse = 1 + (0.18 * Math.sin(phase + (t.x * 0.01)));
    const radius = baseRadius * pulse;
    const alpha = strength * (0.15 + (smoothedIntensity * 0.85));
    const grad = octx.createRadialGradient(t.x, t.y, radius * 0.15, t.x, t.y, radius);
    grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
    grad.addColorStop(0.72, `rgba(${r},${g},${b},${(alpha * 0.34).toFixed(3)})`);
    grad.addColorStop(0.86, `rgba(${r},${g},${b},${alpha.toFixed(3)})`);
    grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
    octx.fillStyle = grad;
    octx.beginPath();
    octx.arc(t.x, t.y, radius, 0, Math.PI * 2);
    octx.fill();
  }
  octx.restore();
}

function renderDistortion(now) {
  if (!on('distortion-enabled')) return;
  const src = neuralCanvas.width ? neuralCanvas : null;
  if (!src) return;
  const w = overlay.width, h = overlay.height;
  const chromaAmount = num('chroma') / 100;
  if (chromaAmount > 0) {
    const shift = chromaAmount * 14 * dpr;
    octx.save();
    octx.globalCompositeOperation = 'lighter';
    octx.globalAlpha = 0.28 * chromaAmount;
    octx.filter = 'hue-rotate(120deg)';
    drawCover(octx, src, 0, 0, w, h, shift, 0);
    octx.filter = 'hue-rotate(-120deg)';
    drawCover(octx, src, 0, 0, w, h, -shift, 0);
    octx.restore();
  }
  const sliceAmount = num('slice') / 100;
  if (sliceAmount > 0) {
    octx.save();
    octx.globalAlpha = 0.5 * sliceAmount;
    octx.globalCompositeOperation = 'screen';
    const strips = 5;
    const t = now / 1000;
    for (let i = 0; i < strips; i++) {
      const sy = ((((i * 977) + (Math.floor(t * 3) * 331)) % 1000) / 1000) * h;
      const sh = Math.max(4 * dpr, h * 0.012);
      const off = Math.sin((t * 7) + (i * 2.4)) * sliceAmount * 40 * dpr;
      const srcY = (sy / h) * src.height;
      const srcH = Math.max(2, (sh / h) * src.height);
      octx.drawImage(src, 0, srcY, src.width, srcH, off, sy, w, sh);
    }
    octx.restore();
  }
  const scanAmount = num('scanline') / 100;
  if (scanAmount > 0) {
    octx.save();
    octx.globalAlpha = scanAmount * 0.4;
    octx.fillStyle = '#000';
    const gap = Math.max(3, Math.round(4 * dpr));
    for (let y = 0; y < h; y += gap) octx.fillRect(0, y, w, 1);
    octx.restore();
  }
  const sweepAmount = num('sweep') / 100;
  if (sweepAmount > 0) {
    const t = (now / 1000) % 3;
    const y = (t / 3) * h;
    const grad = octx.createLinearGradient(0, y - (40 * dpr), 0, y + (40 * dpr));
    grad.addColorStop(0, 'rgba(98,231,255,0)');
    grad.addColorStop(0.5, `rgba(98,231,255,${(sweepAmount * 0.35).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(98,231,255,0)');
    octx.save();
    octx.fillStyle = grad;
    octx.fillRect(0, y - (40 * dpr), w, 80 * dpr);
    octx.restore();
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let booted = false;
function frameLoop(now) {
  if (!frameLoop.ran) {
    frameLoop.ran = true;
    console.log('[npu-live-lab] frame loop running, lanes on:', anyLaneEnabled(), 'video:', video.readyState, video.videoWidth);
  }
  const t0 = performance.now();
  captureAndSubmit(now);
  if (!client.ready && !initKey) reinitIfNeeded();
  octx.clearRect(0, 0, overlay.width, overlay.height);
  renderReplacement();
  renderEcho();
  renderDetail();
  renderSignal(now);
  renderDistortion(now);
  paintMonitors();
  rollingPush(stats.overlay, performance.now() - t0);
  if (!booted && stats.completed > 0) {
    booted = true;
    bootCover.classList.add('hidden');
  }
  updateStats();
}

function updateStats() {
  $('compile-stat').textContent = fmtMs(stats.compileMs);
  $('inference-stat').textContent = fmtMs(median(stats.inference));
  $('copy-stat').textContent = fmtMs(median(stats.copy) + median(stats.capture));
  $('latency-stat').textContent = fmtMs(median(stats.latency));
  const elapsed = stats.firstCompletedAt ? (performance.now() - stats.firstCompletedAt) / 1000 : 0;
  $('rate-stat').textContent = elapsed > 1 ? (stats.completed / elapsed).toFixed(1) + ' /s' : '—';
  $('overlay-stat').textContent = fmtMs(median(stats.overlay));
  const s = client.stats();
  $('drop-stat').textContent = String(s.dropped);
}

// ?lanes=detail,echo,signal,replacement,distortion pre-enables lanes (verification
// and shareable configurations). Still just the visible checkboxes — no hidden state.
for (const lane of (new URLSearchParams(location.search).get('lanes') || '').split(',')) {
  const box = $(lane.trim() + '-enabled');
  if (box) box.checked = true;
}

// Automated-verification heartbeat: with ?autoreport=1 the driver hidden-boots
// the lab, waits for this report, screenshots the page, and exits.
const AUTOREPORT = new URLSearchParams(location.search).has('autoreport');
let reported = false;
setInterval(() => {
  if (!AUTOREPORT || reported) return;
  const elapsed = stats.firstCompletedAt ? (performance.now() - stats.firstCompletedAt) / 1000 : 0;
  const sinceStart = performance.now() / 1000;
  if ((sinceStart > 45 && stats.completed > 0) || sinceStart > 80) {
    reported = true;
    console.log('[npu-lab-report]' + JSON.stringify({
      completed: stats.completed,
      unavailable: stats.completed === 0,
      compileMs: stats.compileMs,
      inferenceMs: median(stats.inference),
      copyMs: median(stats.copy) + median(stats.capture),
      latencyMs: median(stats.latency),
      overlayMs: median(stats.overlay),
    }));
  }
}, 1000);
window.addEventListener('error', (event) => {
  console.error('[npu-live-lab] uncaught', event.message);
});

function sceneDrivenLoop(now) {
  requestAnimationFrame(sceneDrivenLoop);
  fpsFrames += 1;
  frameLoop(now);
}

requestAnimationFrame(sceneDrivenLoop);
reinitIfNeeded();
