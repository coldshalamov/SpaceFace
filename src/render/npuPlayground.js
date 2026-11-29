// NPU VFX Playground — a dev-only playable visual prototype. This is a small
// game-like Three.js combat scene feeding the experimental WebNN worker. It is
// presentation-only and never touches the deterministic game simulation.
import * as THREE from 'three';
import { createBloom } from './bloom.js';
import { createVisualFactory } from './visualFactory.js';
import { wrapShipWithAuthoredParts } from './partsLibrary.js';
import { makeShipEntitySpec } from '../systems/ships.js';
import { makeEnemySpawnSpec } from '../systems/enemySpawnSpec.js';
import { defaultShipAppearance } from '../core/shipAppearance.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { loadModelTruthCensus } from '../data/modelTruth.js';
import {
  makeHullPanelTexture, makeHullNormalMap, makeNoiseTexture, makeGreebleTexture,
} from './canvasTextures.js';
import { configureMaterialLibrary } from './materialLibrary.js';
import { createNpuFilterClient } from './npu/npuFilterClient.js';
import { compileScenePipelinesSafely } from './compilePipelinesSafely.js';

configureMaterialLibrary({
  cache: (key, make) => make(),
  hullPanel: (opts) => makeHullPanelTexture(opts),
  greeble: (opts) => makeGreebleTexture(opts),
  noise: (opts) => makeNoiseTexture(opts),
  hullNormal: (opts) => makeHullNormalMap(opts),
  decal: (opts) => makeGreebleTexture({ size: opts.size || 256, seed: opts.seed || 1, density: 0.8 }),
});

const OUT_W = 960;
const OUT_H = 540;
const AUTOMATED_BROWSER = typeof navigator !== 'undefined' && navigator.webdriver === true;
const MAX_ASTEROIDS = AUTOMATED_BROWSER ? 8 : 16;
const MAX_ENEMIES = AUTOMATED_BROWSER ? 3 : 4;
const MAX_BOLTS = 72;
const MAX_EXPLOSIONS = 24;
const $ = (id) => document.getElementById(id);

const gameCanvas = $('game-canvas');
const lowCanvas = $('low-canvas');
const previewCanvas = $('preview-canvas');
const rawMonitor = $('raw-monitor');
const referenceMonitor = $('reference-monitor');
const npuMonitor = $('npu-monitor');
const lowCtx = lowCanvas.getContext('2d', { alpha: false, willReadFrequently: true });
const previewCtx = previewCanvas.getContext('2d', { alpha: false });
const rawCtx = rawMonitor.getContext('2d', { alpha: false });
const referenceCtx = referenceMonitor.getContext('2d', { alpha: false });
const npuCtx = npuMonitor.getContext('2d', { alpha: false });
let npuImage = npuCtx.createImageData(OUT_W, OUT_H);
function setNpuMonitorSize(width, height) {
  if (npuMonitor.width !== width) npuMonitor.width = width;
  if (npuMonitor.height !== height) npuMonitor.height = height;
  npuImage = npuCtx.createImageData(width, height);
}
function paintNpuMonitorMessage(text) {
  npuCtx.fillStyle = '#010409';
  npuCtx.fillRect(0, 0, npuMonitor.width, npuMonitor.height);
  npuCtx.fillStyle = 'rgba(98,231,255,0.78)';
  npuCtx.font = `${Math.max(11, Math.round(npuMonitor.width / 52))}px monospace`;
  npuCtx.textAlign = 'center';
  npuCtx.textBaseline = 'middle';
  npuCtx.fillText(text, npuMonitor.width / 2, npuMonitor.height / 2);
}
const scratchCanvas = document.createElement('canvas');
scratchCanvas.width = OUT_W;
scratchCanvas.height = OUT_H;
const scratchCtx = scratchCanvas.getContext('2d', { alpha: false });
const focusCanvas = document.createElement('canvas');
focusCanvas.width = OUT_W;
focusCanvas.height = OUT_H;
const focusCtx = focusCanvas.getContext('2d');
const focusMaskCanvas = document.createElement('canvas');
focusMaskCanvas.width = OUT_W;
focusMaskCanvas.height = OUT_H;
const focusMaskCtx = focusMaskCanvas.getContext('2d');
const neuralDeltaCanvas = document.createElement('canvas');
neuralDeltaCanvas.width = OUT_W;
neuralDeltaCanvas.height = OUT_H;
const neuralDeltaCtx = neuralDeltaCanvas.getContext('2d');
const submittedLowCanvas = document.createElement('canvas');
const submittedLowCtx = submittedLowCanvas.getContext('2d', { alpha: false });
const focusBlobCanvas = document.createElement('canvas');
focusBlobCanvas.width = 128;
focusBlobCanvas.height = 128;
{
  const blobCtx = focusBlobCanvas.getContext('2d');
  const gradient = blobCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.42, 'rgba(255,255,255,0.92)');
  gradient.addColorStop(0.72, 'rgba(255,255,255,0.28)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  blobCtx.fillStyle = gradient;
  blobCtx.fillRect(0, 0, 128, 128);
}
const ghostCanvas = document.createElement('canvas');
ghostCanvas.width = OUT_W;
ghostCanvas.height = OUT_H;
const ghostCtx = ghostCanvas.getContext('2d');
function makeHazeLayer() {
  const canvas = document.createElement('canvas');
  canvas.width = OUT_W;
  canvas.height = OUT_H;
  return { canvas, ctx: canvas.getContext('2d') };
}
let hazeRead = makeHazeLayer();
let hazeWrite = makeHazeLayer();
function clearPainterlyHaze() {
  for (const layer of [hazeRead, hazeWrite]) layer.ctx.clearRect(0, 0, OUT_W, OUT_H);
}
function updatePainterlyHaze(amount, time) {
  if (!latestNpuFrame || amount <= 0.001) return;
  const write = hazeWrite;
  const driftX = (Math.sin(time * 0.31) * 4.5) + (Math.sin(time * 0.073) * 7.5);
  const driftY = (Math.cos(time * 0.23) * 3.5) + (Math.cos(time * 0.057) * 5.5);
  write.ctx.clearRect(0, 0, OUT_W, OUT_H);
  write.ctx.save();
  write.ctx.globalAlpha = 0.86;
  write.ctx.drawImage(hazeRead.canvas, driftX, driftY, OUT_W, OUT_H);
  write.ctx.globalAlpha = 0.12 + (amount * 0.28);
  write.ctx.filter = 'blur(7px) saturate(128%)';
  write.ctx.drawImage(npuMonitor, 0, 0, OUT_W, OUT_H);
  write.ctx.restore();
  write.ctx.filter = 'none';
  const swap = hazeRead;
  hazeRead = hazeWrite;
  hazeWrite = swap;
}

const controls = {
  device: $('device-select'), mode: $('mode-select'), previewMode: $('preview-mode'),
  scale: $('scale-slider'), sourceScale: $('source-scale-toggle'), cadence: $('cadence-slider'), handoff: $('handoff-select'), upscale: $('upscale-select'), sharpen: $('sharpen-slider'),
  glow: $('glow-slider'), grade: $('grade-slider'), blend: $('blend-slider'),
  preset: $('preset-select'), ghost: $('ghost-slider'), haze: $('haze-slider'), chroma: $('chroma-slider'), corrupt: $('corrupt-slider'),
  scanline: $('scanline-slider'), scanner: $('scanner-slider'), autopilot: $('autopilot-toggle'),
  photo: $('photo-toggle'), action: $('action-slider'), speed: $('speed-slider'),
  zoom: $('zoom-slider'), bloom: $('bloom-slider'), reset: $('reset-sim'),
};
const output = {
  scale: $('scale-output'), cadence: $('cadence-output'), sharpen: $('sharpen-output'),
  glow: $('glow-output'), grade: $('grade-output'), blend: $('blend-output'),
  ghost: $('ghost-output'), haze: $('haze-output'), chroma: $('chroma-output'), corrupt: $('corrupt-output'),
  scanline: $('scanline-output'), scanner: $('scanner-output'), action: $('action-output'),
  speed: $('speed-output'), zoom: $('zoom-output'), bloom: $('bloom-output'),
};
const telemetry = {
  pill: $('status-pill'), backend: $('backend-label'), compile: $('compile-stat'),
  inference: $('inference-stat'), copy: $('copy-stat'), latency: $('latency-stat'), rate: $('rate-stat'),
  drops: $('drop-stat'), render: $('render-stat'), modeBadge: $('mode-badge'), modeExplain: $('mode-explain'),
  speedSummary: $('speed-summary'), speedDetail: $('speed-detail'),
};

const presetButtons = [...document.querySelectorAll('[data-effect-preset]')];
function syncPresetButtons() {
  for (const button of presetButtons) {
    const active = button.dataset.effectPreset === controls.preset.value;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}
function markCustomMix() {
  controls.preset.value = 'custom';
  syncPresetButtons();
  updateModeExplanation();
}
function updateModeExplanation() {
  if (!telemetry.modeBadge) return;
  let badge = 'ARTISTIC OVERLAY';
  let text = 'Crisp game underneath; neural edge detail is focused around the ships instead of covering the whole frame.';
  if (controls.previewMode.value === 'raw') {
    badge = 'BASELINE';
    text = 'No neural effect. Use this as the sharp reference before choosing a look.';
  } else if (controls.previewMode.value === 'reconstruct') {
    badge = 'JANKY RECONSTRUCTION';
    text = 'Most of this image comes from the small neural frame. Softness and mistakes are intentional parts of the test.';
  } else if (controls.sourceScale.checked) {
    badge = 'JANKY DLSS TEST';
    text = 'The game itself is being rendered small. Everything looking soft is expected; the overlay adds the neural flavor.';
  }
  telemetry.modeBadge.textContent = badge;
  telemetry.modeExplain.textContent = text;
}

const pageParams = new URLSearchParams(location.search);
const autoReport = pageParams.has('autoreport');
const autoReportFrames = Math.max(24, Number(pageParams.get('frames')) || 24);
const initialPreset = pageParams.get('preset') || 'neuralTint';
for (const [key, control] of Object.entries({ device: controls.device, mode: controls.mode, scale: controls.scale, handoff: controls.handoff, upscale: controls.upscale })) {
  if (pageParams.has(key)) control.value = pageParams.get(key);
}
if (pageParams.has('sourceScale')) controls.sourceScale.checked = pageParams.get('sourceScale') !== '0';

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
function remember(list, value) {
  list.push(value);
  if (list.length > 90) list.shift();
}
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function turnToward(angle, target, amount) {
  let delta = ((target - angle + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return angle + clamp(delta, -amount, amount);
}
function angleTo(from, to) { return Math.atan2(to.z - from.z, to.x - from.x); }
function angleDelta(from, to) {
  let delta = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function setStatus(kind, text, backend = '') {
  telemetry.pill.className = `pill ${kind}`;
  telemetry.pill.textContent = text;
  telemetry.backend.textContent = backend;
}

function bakeEnvironment(renderer, scene) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#142238');
  bg.addColorStop(0.45, '#081018');
  bg.addColorStop(1, '#030508');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 8; i++) {
    const x = 80 + i * 110;
    const y = 120 + (i % 3) * 40;
    const r = 60 + (i % 4) * 25;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${i % 2 ? 60 : 30},${i % 2 ? 140 : 80},${180 + i * 5},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = tex;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  scene.environment = envMap;
  return envMap;
}

function applyEnvMap(root, envMap) {
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (material.metalness > 0.25 || material.isMeshPhysicalMaterial) {
        material.envMap = envMap;
        material.envMapIntensity = material.metalness > 0.6 ? 0.8 : 0.42;
        material.needsUpdate = true;
      }
    }
  });
}

const renderer = new THREE.WebGLRenderer({
  canvas: gameCanvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
renderer.setSize(OUT_W, OUT_H, false);
renderer.setClearColor(0x030711, 1);
renderer.shadowMap.enabled = false;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x050a12, 0.006);
const camera = new THREE.PerspectiveCamera(46, OUT_W / OUT_H, 0.1, 420);
const cameraDesired = new THREE.Vector3();
const cameraLook = new THREE.Vector3();
const envMap = bakeEnvironment(renderer, scene);
await loadModelTruthCensus();
globalThis.__SF_VISUAL_FACTORY_LOG_FALLBACKS__ = true;
const visualFactory = createVisualFactory({ renderer });
function prepareFactoryMesh(root) {
  if (!root) return new THREE.Group();
  if (typeof root.userData.updateLod === 'function') root.userData.updateLod('lod0');
  applyEnvMap(root, envMap);
  root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.frustumCulled = true;
    }
  });
  return root;
}
function buildPlayerMesh() {
  const entity = makeShipEntitySpec('ship_kestrel', {
    team: 0,
    factionId: 'faction_free',
    isPlayer: true,
    appearance: defaultShipAppearance('ship_kestrel'),
  });
  entity.id = 910001;
  const fallback = prepareFactoryMesh(visualFactory.build(entity));
  const mesh = wrapShipWithAuthoredParts(entity, fallback, { releaseMode: true });
  mesh.userData.playgroundRadius = entity.radius;
  mesh.userData.playgroundEntity = entity;
  return mesh;
}
function enemyVisualEntity(def, index) {
  const entity = makeEnemySpawnSpec(def.id, def.levelRange ? def.levelRange[0] : 1, { x: 0, z: 0 }, {
    startedTick: 9200 + index,
  });
  entity.id = 920000 + index;
  return entity;
}
function buildEnemyMesh(def, index) {
  const entity = enemyVisualEntity(def, index);
  const fallback = prepareFactoryMesh(visualFactory.build(entity));
  const mesh = wrapShipWithAuthoredParts(entity, fallback, { releaseMode: true });
  mesh.userData.playgroundRadius = entity.radius;
  mesh.userData.playgroundEntity = entity;
  return mesh;
}
function buildAsteroidMesh(index, radius) {
  const typeIds = ['ast_common_rock', 'ast_metallic', 'ast_icy', 'ast_crystalline'];
  return prepareFactoryMesh(visualFactory.build({
    id: 930000 + index,
    type: 'asteroid',
    radius,
    pos: { x: 0, z: 0 },
    data: { typeId: typeIds[index % typeIds.length] },
  }));
}

const bloom = createBloom(renderer, OUT_W, OUT_H);
bloom.setOptions({ enabled: true, strength: 0.45, threshold: 0.76, exposure: 1, aces: 0 });

const ambient = new THREE.HemisphereLight(0x7890b8, 0x151320, 1.55);
const key = new THREE.DirectionalLight(0xc5d8ff, 2.2);
key.position.set(50, 110, 35);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -70;
key.shadow.camera.right = 70;
key.shadow.camera.top = 70;
key.shadow.camera.bottom = -70;
key.shadow.camera.far = 220;
const rim = new THREE.DirectionalLight(0x2e638a, 0.7);
rim.position.set(-60, 45, -55);
scene.add(ambient, key, rim);

function makeSpaceFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#030711';
  ctx.fillRect(0, 0, 1024, 1024);
  const rand = seededRandom(2210);
  for (let i = 0; i < 18; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const r = 120 + rand() * 260;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const warm = i % 4 === 0;
    g.addColorStop(0, warm ? 'rgba(137,72,36,0.20)' : 'rgba(24,116,150,0.24)');
    g.addColorStop(0.48, warm ? 'rgba(64,35,28,0.10)' : 'rgba(16,55,91,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);
  }
  for (let i = 0; i < 850; i++) {
    const v = 110 + rand() * 145;
    const a = 0.18 + rand() * 0.65;
    ctx.fillStyle = `rgba(${v * 0.72},${v * 0.92},${v},${a})`;
    const size = rand() < 0.92 ? 1 : 2;
    ctx.fillRect(rand() * 1024, rand() * 1024, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(520, 520),
  new THREE.MeshBasicMaterial({ map: makeSpaceFloorTexture() }),
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -3.4;
ground.receiveShadow = true;
scene.add(ground);

const player = {
  mesh: buildPlayerMesh(),
  pos: new THREE.Vector3(0, 0, 0),
  vel: new THREE.Vector3(5, 0, 0),
  angle: 0,
  aimError: 0,
  fireCooldown: 0,
  hitFlash: 0,
};
scene.add(player.mesh);

const pod = {
  mesh: buildAsteroidMesh(77, 5.2),
  pos: new THREE.Vector3(-8, 0, 4),
  vel: new THREE.Vector3(),
};
const podBeacon = new THREE.Mesh(
  new THREE.SphereGeometry(0.22, 10, 8),
  new THREE.MeshBasicMaterial({ color: 0xffb14d }),
);
podBeacon.position.set(0.8, 1.1, 0.4);
pod.mesh.add(podBeacon);
scene.add(pod.mesh);
const ropeGeometry = new THREE.BufferGeometry();
const ropePositions = new Float32Array(6);
ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePositions, 3));
const rope = new THREE.Line(ropeGeometry, new THREE.LineBasicMaterial({ color: 0x62e7ff, transparent: true, opacity: 0.72 }));
scene.add(rope);

const asteroids = [];
for (let i = 0; i < MAX_ASTEROIDS; i++) {
  const mesh = buildAsteroidMesh(i, 8 + (i % 4) * 3);
  scene.add(mesh);
  asteroids.push({ mesh, pos: mesh.position, vel: new THREE.Vector3(), spin: new THREE.Vector3(), scale: 1 });
}

const enemyVisualDefs = ['wasp_swarmer', 'reaver_pirate', 'corsair_raider', 'bruiser_brawler']
  .map((id) => ENEMY_TYPES.find((def) => def.id === id))
  .filter(Boolean);
const enemies = [];
for (let i = 0; i < MAX_ENEMIES; i++) {
  const mesh = buildEnemyMesh(enemyVisualDefs[i % enemyVisualDefs.length], i);
  scene.add(mesh);
  enemies.push({ mesh, pos: mesh.position, vel: new THREE.Vector3(), angle: 0, cooldown: 1 + i * 0.3, hp: 2, active: true, radius: mesh.userData.playgroundRadius || 9 });
}
const submittedFocusPositions = [{ x: 0, y: 0, visible: false }];
for (let i = 0; i < MAX_ENEMIES; i++) submittedFocusPositions.push({ x: 0, y: 0, visible: false });

const authoredParams = new URLSearchParams(window.location.search);
const authoredShipsEnabled = authoredParams.has('auth') || (!authoredParams.has('noauth') && !AUTOMATED_BROWSER);
function requestAuthoredShip(mesh) {
  if (!authoredShipsEnabled) return null;
  const request = mesh && mesh.userData && mesh.userData.requestAuthoredUpgrade;
  return typeof request === 'function' ? request(renderer, scene) : null;
}
const authoredRequests = [requestAuthoredShip(player.mesh), ...enemies.map((enemy) => requestAuthoredShip(enemy.mesh))]
  .filter(Boolean);
if (authoredRequests.length) {
  setStatus('', 'LOADING', 'admitting authored ships');
  const admissions = Promise.allSettled(authoredRequests);
  await Promise.race([
    admissions,
    new Promise((resolve) => setTimeout(resolve, 9000)),
  ]);
  try {
    await compileScenePipelinesSafely(renderer, scene, camera, scene);
  } catch (_) {
  }
}

const boltGeo = new THREE.CapsuleGeometry(0.28, 5.2, 4, 8);
const playerBoltMat = new THREE.MeshBasicMaterial({ color: 0x9df4ff, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.95, depthWrite: false });
const enemyBoltMat = new THREE.MeshBasicMaterial({ color: 0xffa244, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.95, depthWrite: false });
const bolts = [];
for (let i = 0; i < MAX_BOLTS; i++) {
  const mesh = new THREE.Mesh(boltGeo, playerBoltMat);
  mesh.visible = false;
  scene.add(mesh);
  bolts.push({ mesh, active: false, hostile: false, life: 0, vel: new THREE.Vector3() });
}
const explosionGeo = new THREE.SphereGeometry(1, 14, 10);
const explosionMat = new THREE.MeshBasicMaterial({ color: 0xffb14d, transparent: true, opacity: 0.46, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true });
const explosions = [];
for (let i = 0; i < MAX_EXPLOSIONS; i++) {
  const mesh = new THREE.Mesh(explosionGeo, explosionMat.clone());
  mesh.visible = false;
  scene.add(mesh);
  explosions.push({ mesh, active: false, age: 0, duration: 0.8 });
}

function resetSimulation() {
  const rand = seededRandom(4700);
  player.pos.set(0, 0, 0);
  player.vel.set(18, 0, 0);
  player.angle = 0;
  player.aimError = 0;
  player.hitFlash = 0;
  pod.pos.set(-24, 0, 12);
  pod.vel.set(0, 0, 0);
  for (let i = 0; i < asteroids.length; i++) {
    const a = asteroids[i];
    const angle = rand() * Math.PI * 2;
    const radius = 42 + rand() * 100;
    a.pos.set(Math.cos(angle) * radius, -0.7 + rand() * 1.2, Math.sin(angle) * radius);
    a.vel.set((rand() - 0.5) * 3, 0, (rand() - 0.5) * 3);
    a.spin.set(rand() * 0.8, rand() * 0.8, rand() * 0.8);
    a.scale = 0.8 + rand() * 0.7;
    a.mesh.scale.setScalar(a.scale);
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    const angle = (i / enemies.length) * Math.PI * 2;
    e.pos.set(Math.cos(angle) * 45, 0, Math.sin(angle) * 45);
    e.vel.set(0, 0, 0);
    e.angle = angle + Math.PI;
    e.hp = 2;
    e.active = true;
    e.mesh.visible = true;
  }
  for (const bolt of bolts) { bolt.active = false; bolt.mesh.visible = false; }
  for (const ex of explosions) { ex.active = false; ex.mesh.visible = false; }
}
resetSimulation();

function spawnExplosion(pos, scale = 1) {
  const ex = explosions.find((item) => !item.active);
  if (!ex) return;
  ex.active = true;
  ex.age = 0;
  ex.duration = 0.65 + scale * 0.2;
  ex.mesh.visible = true;
  ex.mesh.position.copy(pos);
  ex.mesh.scale.setScalar(scale);
  ex.mesh.material.opacity = 0.5;
}

function fireBolt(pos, angle, hostile = false, speed = 38) {
  const bolt = bolts.find((item) => !item.active);
  if (!bolt) return;
  bolt.active = true;
  bolt.hostile = hostile;
  bolt.life = 1.8;
  bolt.mesh.visible = true;
  bolt.mesh.material = hostile ? enemyBoltMat : playerBoltMat;
  bolt.mesh.position.set(pos.x + Math.cos(angle) * 13, 0, pos.z + Math.sin(angle) * 13);
  bolt.mesh.rotation.set(0, -angle, Math.PI / 2);
  bolt.vel.set(Math.cos(angle) * speed, 0, Math.sin(angle) * speed);
}

const keys = new Set();
function isControlTarget(target) {
  return target instanceof HTMLElement && Boolean(target.closest('input, select, button, a'));
}
function setCameraZoom(value) {
  const next = Math.max(Number(controls.zoom.min), Math.min(Number(controls.zoom.max), Math.round(value)));
  if (Number(controls.zoom.value) === next) return;
  controls.zoom.value = String(next);
  controls.zoom.dispatchEvent(new Event('input', { bubbles: true }));
}
const previewPointers = new Map();
let pinchStartDistance = 0;
let pinchStartZoom = 62;
function pinchDistance() {
  const points = [...previewPointers.values()];
  if (points.length < 2) return 0;
  return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
}
previewCanvas.addEventListener('pointerdown', (event) => {
  previewCanvas.focus();
  previewCanvas.setPointerCapture?.(event.pointerId);
  previewPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (previewPointers.size === 2) {
    pinchStartDistance = pinchDistance();
    pinchStartZoom = Number(controls.zoom.value);
  }
});
previewCanvas.addEventListener('pointermove', (event) => {
  if (!previewPointers.has(event.pointerId)) return;
  previewPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (previewPointers.size === 2 && pinchStartDistance > 0) {
    const distance = pinchDistance();
    if (distance > 0) setCameraZoom(pinchStartZoom * pinchStartDistance / distance);
  }
});
for (const type of ['pointerup', 'pointercancel']) {
  previewCanvas.addEventListener(type, (event) => previewPointers.delete(event.pointerId));
}
previewCanvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  setCameraZoom(Number(controls.zoom.value) + event.deltaY * 0.035);
}, { passive: false });
window.addEventListener('keydown', (event) => {
  if (isControlTarget(event.target)) return;
  keys.add(event.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
controls.reset.addEventListener('click', resetSimulation);

function updatePlayer(dt, t) {
  const auto = controls.autopilot.checked;
  let thrust = 0;
  let turn = 0;
  let firing = false;
  if (auto) {
    let target = null;
    let targetDistance = Infinity;
    for (const enemy of enemies) {
      if (!enemy.mesh.visible) continue;
      const distance = enemy.pos.distanceTo(player.pos);
      if (distance < targetDistance) {
        targetDistance = distance;
        target = enemy;
      }
    }
    if (target) {
      const desired = angleTo(player.pos, target.pos);
      player.angle = turnToward(player.angle, desired, dt * 1.75);
      const alignment = Math.abs(angleDelta(player.angle, desired));
      thrust = targetDistance > 34 ? 1 : 0.42;
      firing = targetDistance < 112 && alignment < 0.38;
      player.aimError = Math.sin(t * 2.3) * 0.045 + Math.sin(t * 5.1) * 0.018;
    } else {
      thrust = 0.35;
      player.aimError = 0;
    }
  } else {
    player.aimError = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) thrust += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) thrust -= 0.55;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) turn += 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) turn -= 1;
    firing = keys.has('Space');
  }
  player.angle += turn * dt * 2.2;
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.65 : 1;
  const fx = Math.cos(player.angle);
  const fz = Math.sin(player.angle);
  player.vel.x += fx * thrust * boost * 54 * dt;
  player.vel.z += fz * thrust * boost * 54 * dt;
  const drag = Math.exp(-0.48 * dt);
  player.vel.multiplyScalar(drag);
  const speed = player.vel.length();
  const maxSpeed = 72 * boost;
  if (speed > maxSpeed) player.vel.multiplyScalar(maxSpeed / speed);
  player.pos.addScaledVector(player.vel, dt);
  const dist = Math.hypot(player.pos.x, player.pos.z);
  if (dist > 150) {
    player.pos.multiplyScalar(150 / dist);
    player.vel.multiplyScalar(-0.35);
  }
  player.mesh.position.copy(player.pos);
  player.mesh.rotation.y = -player.angle;
  player.fireCooldown -= dt;
  if (firing && player.fireCooldown <= 0) {
    fireBolt(player.pos, player.angle + player.aimError, false, 105);
    player.fireCooldown = auto ? 0.22 : 0.15;
  }
}

function updatePod(dt) {
  const dx = pod.pos.x - player.pos.x;
  const dz = pod.pos.z - player.pos.z;
  const dist = Math.max(0.001, Math.hypot(dx, dz));
  const stretch = dist - 22;
  const springX = (dx / dist) * stretch * -8.5;
  const springZ = (dz / dist) * stretch * -8.5;
  pod.vel.x += springX * dt;
  pod.vel.z += springZ * dt;
  pod.vel.multiplyScalar(Math.exp(-1.2 * dt));
  pod.pos.addScaledVector(pod.vel, dt);
  pod.mesh.position.copy(pod.pos);
  pod.mesh.rotation.y = Math.atan2(pod.vel.x, pod.vel.z);
  ropePositions[0] = player.pos.x;
  ropePositions[1] = player.pos.y;
  ropePositions[2] = player.pos.z;
  ropePositions[3] = pod.pos.x;
  ropePositions[4] = pod.pos.y;
  ropePositions[5] = pod.pos.z;
  ropeGeometry.attributes.position.needsUpdate = true;
}

function updateWorld(dt, t) {
  const density = Number(controls.action.value) / 100;
  const activeAsteroids = Math.round(5 + density * (MAX_ASTEROIDS - 5));
  const activeEnemies = Math.round(1 + density * (MAX_ENEMIES - 1));
  for (let i = 0; i < asteroids.length; i++) {
    const a = asteroids[i];
    a.mesh.visible = i < activeAsteroids;
    if (!a.mesh.visible) continue;
    a.pos.addScaledVector(a.vel, dt);
    if (Math.hypot(a.pos.x, a.pos.z) > 165) {
      a.pos.x *= -0.9;
      a.pos.z *= -0.9;
    }
    a.mesh.rotation.x += a.spin.x * dt;
    a.mesh.rotation.y += a.spin.y * dt;
    a.mesh.rotation.z += a.spin.z * dt;
  }
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    e.mesh.visible = i < activeEnemies && e.active;
    if (!e.mesh.visible) continue;
    const toPlayer = angleTo(e.pos, player.pos);
    const orbitOffset = Math.sin(t * 0.7 + i) * 0.75;
    e.angle = turnToward(e.angle, toPlayer + orbitOffset, dt * 1.7);
    e.vel.x += Math.cos(e.angle) * 34 * dt;
    e.vel.z += Math.sin(e.angle) * 34 * dt;
    e.vel.multiplyScalar(Math.exp(-0.8 * dt));
    if (e.vel.length() > 48) e.vel.setLength(48);
    e.pos.addScaledVector(e.vel, dt);
    e.mesh.rotation.y = -e.angle;
    e.cooldown -= dt;
    if (e.cooldown <= 0 && e.pos.distanceTo(player.pos) < 105) {
      fireBolt(e.pos, toPlayer, true, 82);
      e.cooldown = 1.1 + (i % 3) * 0.4;
    }
  }
}

function updateBolts(dt) {
  for (const bolt of bolts) {
    if (!bolt.active) continue;
    bolt.life -= dt;
    bolt.mesh.position.addScaledVector(bolt.vel, dt);
    if (bolt.life <= 0) {
      bolt.active = false;
      bolt.mesh.visible = false;
      continue;
    }
    if (bolt.hostile) {
      if (bolt.mesh.position.distanceTo(player.pos) < 8) {
        spawnExplosion(bolt.mesh.position, 0.7);
        player.hitFlash = 0.5;
        bolt.active = false;
        bolt.mesh.visible = false;
      }
    } else {
      for (const enemy of enemies) {
        if (!enemy.mesh.visible) continue;
        if (bolt.mesh.position.distanceTo(enemy.pos) < 9) {
          enemy.hp -= 1;
          spawnExplosion(bolt.mesh.position, enemy.hp <= 0 ? 1.5 : 0.7);
          bolt.active = false;
          bolt.mesh.visible = false;
          if (enemy.hp <= 0) {
            const angle = Math.random() * Math.PI * 2;
            enemy.pos.set(Math.cos(angle) * 52, 0, Math.sin(angle) * 52);
            enemy.vel.set(0, 0, 0);
            enemy.hp = 2;
          }
          break;
        }
      }
    }
  }
  for (const ex of explosions) {
    if (!ex.active) continue;
    ex.age += dt;
    const p = ex.age / ex.duration;
    if (p >= 1) {
      ex.active = false;
      ex.mesh.visible = false;
    } else {
      ex.mesh.scale.setScalar(0.8 + p * 5);
      ex.mesh.material.opacity = (1 - p) * 0.46;
    }
  }
}

function updateCamera(dt) {
  const zoom = Number(controls.zoom.value);
  cameraDesired.set(player.pos.x, zoom, player.pos.z + zoom * 0.58);
  camera.position.lerp(cameraDesired, 1 - Math.exp(-4.5 * dt));
  cameraLook.set(
    player.pos.x + Math.cos(player.angle) * 8,
    0,
    player.pos.z + Math.sin(player.angle) * 8,
  );
  camera.lookAt(cameraLook);
}

const EFFECT_PRESETS = {
  baseline: {
    sourceScale: false, mode: 'nocturne', previewMode: 'raw', blend: 0, ghost: 0, haze: 0, chroma: 0, corrupt: 0,
    scanline: 0, scanner: 0, sharpen: 45, glow: 20, grade: 85,
  },
  cleanReconstruct: {
    sourceScale: true, mode: 'clean', previewMode: 'reconstruct', blend: 92, ghost: 0, haze: 0, chroma: 0, corrupt: 0,
    scanline: 0, scanner: 0, sharpen: 58, glow: 8, grade: 38,
  },
  neuralTint: {
    sourceScale: false, mode: 'detail', previewMode: 'overlay', blend: 48, ghost: 0, haze: 0, chroma: 0, corrupt: 0,
    scanline: 0, scanner: 0, sharpen: 72, glow: 0, grade: 0,
  },
  neuralGhost: {
    sourceScale: false, mode: 'ghost', previewMode: 'overlay', blend: 32, ghost: 38, haze: 0, chroma: 0, corrupt: 0,
    scanline: 0, scanner: 0, sharpen: 60, glow: 24, grade: 88,
  },
  scannerAnomaly: {
    sourceScale: false, mode: 'nocturne', previewMode: 'overlay', blend: 30, ghost: 0, haze: 0, chroma: 0, corrupt: 0,
    scanline: 12, scanner: 35, sharpen: 50, glow: 20, grade: 86,
  },
  corruptedRelay: {
    sourceScale: false, mode: 'ghost', previewMode: 'overlay', blend: 30, ghost: 0, haze: 0, chroma: 42, corrupt: 36,
    scanline: 8, scanner: 0, sharpen: 66, glow: 22, grade: 88,
  },
  emberWarfare: {
    sourceScale: false, mode: 'ember', previewMode: 'overlay', blend: 38, ghost: 0, haze: 0, chroma: 0, corrupt: 0,
    scanline: 0, scanner: 0, sharpen: 48, glow: 22, grade: 90,
  },
};

function applyEffectPreset(id) {
  const preset = EFFECT_PRESETS[id];
  if (!preset) return;
  controls.mode.value = preset.mode;
  controls.previewMode.value = preset.previewMode;
  if ('sourceScale' in preset) controls.sourceScale.checked = preset.sourceScale;
  for (const key of ['blend', 'ghost', 'haze', 'chroma', 'corrupt', 'scanline', 'scanner', 'sharpen', 'glow', 'grade']) {
    controls[key].value = String(preset[key]);
  }
  updateOutputs();
  syncPresetButtons();
  scheduleConfigure();
}

let sceneRenderW = OUT_W;
let sceneRenderH = OUT_H;
let sceneSizeTimer = 0;
function syncSceneRenderSize() {
  const nextW = controls.sourceScale.checked ? inputW : OUT_W;
  const nextH = controls.sourceScale.checked ? inputH : OUT_H;
  if (nextW === sceneRenderW && nextH === sceneRenderH) return;
  sceneRenderW = nextW;
  sceneRenderH = nextH;
  renderer.setSize(sceneRenderW, sceneRenderH, false);
  bloom.setSize(sceneRenderW, sceneRenderH, sceneRenderW, sceneRenderH);
}

function scheduleSceneRenderSize() {
  clearTimeout(sceneSizeTimer);
  sceneSizeTimer = setTimeout(syncSceneRenderSize, 160);
}

function updateOutputs() {
  inputW = Math.max(120, Math.round(OUT_W * Number(controls.scale.value) / 100));
  inputH = Math.max(68, Math.round(OUT_H * Number(controls.scale.value) / 100));
  if (lowCanvas.width !== inputW) lowCanvas.width = inputW;
  if (lowCanvas.height !== inputH) lowCanvas.height = inputH;
  scheduleSceneRenderSize();
  output.scale.textContent = `${controls.scale.value}% (${inputW}×${inputH})`;
  output.cadence.textContent = `${controls.cadence.value} ms`;
  output.sharpen.textContent = `${(Number(controls.sharpen.value) / 100).toFixed(2)}×`;
  output.glow.textContent = `${(Number(controls.glow.value) / 100).toFixed(2)}×`;
  output.grade.textContent = `${controls.grade.value}%`;
  output.blend.textContent = `${controls.blend.value}%`;
  output.ghost.textContent = `${controls.ghost.value}%`;
  output.haze.textContent = `${controls.haze.value}%`;
  output.chroma.textContent = `${controls.chroma.value}%`;
  output.corrupt.textContent = `${controls.corrupt.value}%`;
  output.scanline.textContent = `${controls.scanline.value}%`;
  output.scanner.textContent = `${controls.scanner.value}%`;
  output.action.textContent = `${controls.action.value}%`;
  output.speed.textContent = `${controls.speed.value}%`;
  output.zoom.textContent = `${controls.zoom.value} m`;
  output.bloom.textContent = `${(Number(controls.bloom.value) / 100).toFixed(2)}×`;
  bloom.setOptions({ strength: Number(controls.bloom.value) / 100, enabled: Number(controls.bloom.value) > 0 });
  updateModeExplanation();
}

function makeScanPattern() {
  const tile = document.createElement('canvas');
  tile.width = 4;
  tile.height = 4;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(0, 0, 4, 1);
  return previewCtx.createPattern(tile, 'repeat');
}
function makeNoisePattern() {
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const ctx = tile.getContext('2d');
  const image = ctx.createImageData(128, 128);
  const rand = seededRandom(991);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = rand() * 255;
    image.data[i] = v * 0.5;
    image.data[i + 1] = v;
    image.data[i + 2] = v;
    image.data[i + 3] = 24;
  }
  ctx.putImageData(image, 0, 0);
  return previewCtx.createPattern(tile, 'repeat');
}
const scanPattern = makeScanPattern();
const noisePattern = makeNoisePattern();

function drawScanner(now) {
  const amount = Number(controls.scanner.value) / 100;
  if (amount <= 0) return;
  const x = ((now * 0.12) % (OUT_W + 240)) - 120;
  previewCtx.save();
  previewCtx.globalCompositeOperation = 'screen';
  previewCtx.globalAlpha = amount * 0.11;
  previewCtx.fillStyle = '#62e7ff';
  previewCtx.fillRect(x - 18, 0, 36, OUT_H);
  previewCtx.globalAlpha = amount * 0.75;
  previewCtx.fillRect(x - 1, 0, 2, OUT_H);
  previewCtx.restore();
}
function drawCorruption(now) {
  const amount = Number(controls.corrupt.value) / 100;
  if (amount <= 0) return;
  scratchCtx.clearRect(0, 0, OUT_W, OUT_H);
  scratchCtx.drawImage(previewCanvas, 0, 0);
  const slices = Math.round(amount * 12);
  for (let i = 0; i < slices; i++) {
    const n = Math.sin(now * 0.017 + i * 19.37) * 0.5 + 0.5;
    const y = Math.floor(n * (OUT_H - 12));
    const h = 2 + Math.floor((Math.sin(now * 0.031 + i) * 0.5 + 0.5) * 8);
    const dx = Math.round(Math.sin(now * 0.047 + i * 3.1) * amount * 34);
    previewCtx.drawImage(scratchCanvas, 0, y, OUT_W, h, dx, y, OUT_W, h);
  }
  previewCtx.save();
  previewCtx.globalCompositeOperation = 'screen';
  previewCtx.globalAlpha = amount * 0.35;
  previewCtx.fillStyle = noisePattern;
  previewCtx.fillRect(0, 0, OUT_W, OUT_H);
  previewCtx.restore();
}
const projectionCenter = new THREE.Vector3();
const projectionEdge = new THREE.Vector3();
const projectedFocus = { x: 0, y: 0, radius: 0, visible: false };
function projectFocusTarget(pos, worldRadius) {
  projectionCenter.set(pos.x, pos.y || 0, pos.z).project(camera);
  projectionEdge.set(pos.x + worldRadius, pos.y || 0, pos.z).project(camera);
  const x = (projectionCenter.x * 0.5 + 0.5) * OUT_W;
  const y = (-projectionCenter.y * 0.5 + 0.5) * OUT_H;
  const edgeX = (projectionEdge.x * 0.5 + 0.5) * OUT_W;
  const edgeY = (-projectionEdge.y * 0.5 + 0.5) * OUT_H;
  projectedFocus.x = x;
  projectedFocus.y = y;
  projectedFocus.radius = Math.max(38, Math.min(118, Math.hypot(edgeX - x, edgeY - y) * 1.7));
  projectedFocus.visible = projectionCenter.z > -1 && projectionCenter.z < 1
    && x > -projectedFocus.radius && x < OUT_W + projectedFocus.radius
    && y > -projectedFocus.radius && y < OUT_H + projectedFocus.radius;
  return projectedFocus;
}
function paintFocusTarget(pos, worldRadius) {
  const projected = projectFocusTarget(pos, worldRadius);
  if (!projected.visible) return;
  const { x, y, radius } = projected;
  const diameter = radius * 2.35;
  focusMaskCtx.drawImage(focusBlobCanvas, x - diameter / 2, y - diameter / 2, diameter, diameter);
}
function buildNeuralDeltaLayer() {
  neuralDeltaCtx.save();
  neuralDeltaCtx.globalCompositeOperation = 'source-over';
  neuralDeltaCtx.clearRect(0, 0, OUT_W, OUT_H);
  neuralDeltaCtx.drawImage(npuMonitor, 0, 0, OUT_W, OUT_H);
  neuralDeltaCtx.globalCompositeOperation = 'difference';
  neuralDeltaCtx.drawImage(submittedLowCanvas, 0, 0, OUT_W, OUT_H);
  neuralDeltaCtx.restore();
}
function paintSingleFocusMask(projected) {
  focusMaskCtx.clearRect(0, 0, OUT_W, OUT_H);
  const diameter = projected.radius * 2.35;
  focusMaskCtx.drawImage(focusBlobCanvas, projected.x - diameter / 2, projected.y - diameter / 2, diameter, diameter);
}
function drawFocusedTarget(pos, worldRadius, captured) {
  const projected = projectFocusTarget(pos, worldRadius);
  if (!projected.visible || !captured.visible) return;
  paintSingleFocusMask(projected);
  focusCtx.save();
  focusCtx.globalCompositeOperation = 'source-over';
  focusCtx.clearRect(0, 0, OUT_W, OUT_H);
  focusCtx.drawImage(neuralDeltaCanvas, projected.x - captured.x, projected.y - captured.y);
  focusCtx.globalCompositeOperation = 'destination-in';
  focusCtx.drawImage(focusMaskCanvas, 0, 0);
  focusCtx.restore();
  previewCtx.drawImage(focusCanvas, 0, 0);
}
function drawFocusedNeuralLayer() {
  buildNeuralDeltaLayer();
  drawFocusedTarget(player.pos, player.mesh.userData.playgroundRadius || 12, submittedFocusPositions[0]);
  for (let i = 0; i < enemies.length; i++) {
    const enemy = enemies[i];
    if (enemy.mesh.visible) drawFocusedTarget(enemy.pos, enemy.radius || 10, submittedFocusPositions[i + 1]);
  }
}
function compositeFrame(now, ghostDirty) {
  const mode = controls.previewMode.value;
  previewCtx.globalCompositeOperation = 'source-over';
  previewCtx.globalAlpha = 1;
  previewCtx.clearRect(0, 0, OUT_W, OUT_H);
  if (mode === 'reconstruct') previewCtx.drawImage(referenceMonitor, 0, 0);
  else previewCtx.drawImage(gameCanvas, 0, 0, OUT_W, OUT_H);

  if (mode !== 'raw' && latestNpuFrame) {
    const blend = Number(controls.blend.value) / 100;
    const ghostAmount = Number(controls.ghost.value) / 100;
    const chroma = Number(controls.chroma.value) / 100;
    if (ghostAmount > 0) {
      ghostCtx.globalCompositeOperation = 'destination-out';
      ghostCtx.globalAlpha = 1;
      ghostCtx.fillStyle = `rgba(0,0,0,${0.018 + (1 - ghostAmount) * 0.09})`;
      ghostCtx.fillRect(0, 0, OUT_W, OUT_H);
      if (ghostDirty) {
        ghostCtx.globalCompositeOperation = 'source-over';
        ghostCtx.globalAlpha = 0.68;
        ghostCtx.drawImage(npuMonitor, 0, 0, OUT_W, OUT_H);
      }
      previewCtx.save();
      previewCtx.globalCompositeOperation = controls.mode.value === 'ghost' ? 'screen' : 'lighter';
      previewCtx.globalAlpha = ghostAmount * blend;
      previewCtx.drawImage(ghostCanvas, 0, 0);
      previewCtx.restore();
    }
    if (chroma > 0) {
      const px = 1 + chroma * 7;
      previewCtx.save();
      previewCtx.globalCompositeOperation = 'screen';
      previewCtx.globalAlpha = blend * chroma * 0.28;
      previewCtx.filter = 'hue-rotate(105deg)';
      previewCtx.drawImage(npuMonitor, px, 0, OUT_W, OUT_H);
      previewCtx.filter = 'hue-rotate(-85deg)';
      previewCtx.drawImage(npuMonitor, -px, 0, OUT_W, OUT_H);
      previewCtx.restore();
      previewCtx.filter = 'none';
    }
    previewCtx.save();
    previewCtx.globalCompositeOperation = mode === 'reconstruct' ? 'source-over' : 'screen';
    previewCtx.globalAlpha = blend;
    if (mode === 'reconstruct') {
      previewCtx.drawImage(npuMonitor, 0, 0, OUT_W, OUT_H);
    } else {
      drawFocusedNeuralLayer();
    }
    previewCtx.restore();
    const hazeAmount = Number(controls.haze.value) / 100;
    updatePainterlyHaze(hazeAmount, sceneTime);
    if (hazeAmount > 0.001) {
      previewCtx.save();
      previewCtx.globalAlpha = Math.min(0.58, hazeAmount * 0.58);
      previewCtx.globalCompositeOperation = 'screen';
      previewCtx.drawImage(hazeRead.canvas, 0, 0);
      previewCtx.restore();
    }
  }

  const scanlines = Number(controls.scanline.value) / 100;
  if (scanlines > 0) {
    previewCtx.save();
    previewCtx.globalAlpha = scanlines * 0.55;
    previewCtx.fillStyle = scanPattern;
    previewCtx.fillRect(0, 0, OUT_W, OUT_H);
    previewCtx.restore();
  }
  drawCorruption(now);
  drawScanner(now);
}

let inputW = 480;
let inputH = 270;
let neuralOutW = OUT_W;
let neuralOutH = OUT_H;
let latestNpuFrame = false;
let npuDirty = false;
let bitmapCapturePending = false;
let lastCaptureAt = 0;
let configuring = false;
let configurePending = false;
let needsConfigure = false;
let configureTimer = 0;
let completedFrames = 0;
let reported = false;
let fpsWindowStarted = performance.now();
let fpsWindowCount = 0;
let renderEma = 16.7;
let lastStatsPaint = 0;
const recentInference = [];
const recentExtract = [];
const recentPack = [];
const recentUnpack = [];
const recentCapture = [];
const recentLatency = [];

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
  telemetry.compile.textContent = stats.compileMs ? `${stats.compileMs.toFixed(1)} ms` : '—';
  telemetry.inference.textContent = recentInference.length ? `${median(recentInference).toFixed(2)} ms` : '—';
  const copyMs = median(recentCapture) + median(recentExtract) + median(recentPack) + median(recentUnpack);
  telemetry.copy.textContent = recentInference.length ? `${copyMs.toFixed(1)} ms` : '—';
  telemetry.latency.textContent = recentLatency.length ? `${median(recentLatency).toFixed(1)} ms` : '—';
  telemetry.rate.textContent = `${(fpsWindowCount * 1000 / elapsed).toFixed(1)}/s`;
  telemetry.drops.textContent = `${stats.dropped}/${stats.submitted + stats.dropped}`;
  telemetry.render.textContent = `${renderEma.toFixed(1)} ms`;
  let speedText = 'warming up';
  let speedState = 'warn';
  let speedDetail = 'Compiling the neural filter and measuring the first frames.';
  if (recentInference.length) {
    const inference = median(recentInference);
    const latency = median(recentLatency);
    const copyAll = copyMs;
    speedText = `main ${renderEma.toFixed(1)}ms · effect ${latency.toFixed(0)}ms late`;
    if (renderEma > 9) {
      speedState = 'bad';
      speedDetail = `The main view itself is heavy at ${renderEma.toFixed(1)} ms per frame. That is a performance problem, not part of the visual effect.`;
    } else if (latency > 60) {
      speedState = 'warn';
      speedDetail = `The neural layer is about ${latency.toFixed(0)} ms behind, so trails and smearing are expected. Copying frames costs ${copyAll.toFixed(1)} ms; NPU thinking costs ${inference.toFixed(1)} ms.`;
    } else if (copyAll > inference * 1.15) {
      speedState = 'warn';
      speedDetail = `The main view is light, but copying frames costs ${copyAll.toFixed(1)} ms versus ${inference.toFixed(1)} ms of NPU thinking. That copy cost is the performance bottleneck.`;
    } else {
      speedState = 'good';
      speedDetail = `The main view is light and the effect is only about ${latency.toFixed(0)} ms behind. Remaining softness is controlled by the look settings, not a hitch.`;
    }
    if (controls.sourceScale.checked) {
      speedDetail += ' Small-render mode may lower the main-frame number because the scene itself has fewer pixels to draw; that saving comes from lowering resolution, not from the NPU.';
    }
  }
  telemetry.speedSummary.textContent = speedText;
  telemetry.speedSummary.dataset.state = speedState;
  telemetry.speedSummary.title = speedDetail;
  telemetry.speedDetail.textContent = speedDetail;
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
    handoff: controls.handoff.value,
    compileMs: stats.compileMs,
    inputWidth: inputW,
    inputHeight: inputH,
    outputWidth: neuralOutW,
    outputHeight: neuralOutH,
    presentationWidth: OUT_W,
    presentationHeight: OUT_H,
    bitmapCaptureMsMedian: median(recentCapture),
    workerExtractMsMedian: median(recentExtract),
    packMsMedian: median(recentPack),
    inferenceMsMedian: median(recentInference),
    unpackMsMedian: median(recentUnpack),
    latencyMsMedian: median(recentLatency),
    renderMsMedian: renderEma,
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
    if (message.width !== npuMonitor.width || message.height !== npuMonitor.height) {
      setNpuMonitorSize(message.width, message.height);
    }
    npuImage.data.set(new Uint8ClampedArray(message.pixels));
    npuCtx.putImageData(npuImage, 0, 0);
    latestNpuFrame = true;
    npuDirty = true;
    updateStats(message, info.latencyMs);
    maybeAutoReport();
  },
  error(message) {
    setStatus('error', 'WEBNN ERROR', message.error || 'worker failure');
  },
});

async function configure() {
  configuring = true;
  setStatus('', 'COMPILING', 'building WebNN graph');
  latestNpuFrame = false;
  npuCtx.clearRect(0, 0, OUT_W, OUT_H);
  clearPainterlyHaze();
  inputW = Math.max(120, Math.round(OUT_W * Number(controls.scale.value) / 100));
  inputH = Math.max(68, Math.round(OUT_H * Number(controls.scale.value) / 100));
  if (lowCanvas.width !== inputW) lowCanvas.width = inputW;
  if (lowCanvas.height !== inputH) lowCanvas.height = inputH;
  neuralOutW = controls.upscale.value === 'canvas' ? inputW : OUT_W;
  neuralOutH = controls.upscale.value === 'canvas' ? inputH : OUT_H;
  setNpuMonitorSize(neuralOutW, neuralOutH);
  paintNpuMonitorMessage('COMPILING WEBNN GRAPH');
  try {
    await client.init({
      deviceType: controls.device.value,
      mode: controls.mode.value,
      inputWidth: inputW,
      inputHeight: inputH,
      outputWidth: neuralOutW,
      outputHeight: neuralOutH,
    });
  } catch (error) {
    configuring = false;
    setStatus('error', 'UNAVAILABLE', error.message || 'WebNN unavailable');
    paintNpuMonitorMessage('WEBNN UNAVAILABLE');
    if (autoReport && !reported) {
      reported = true;
      console.log(`[npu-lab-report]${JSON.stringify({ unavailable: true, error: error.message || 'WebNN unavailable', completed: 0, dropped: 0, errors: 1 })}`);
    }
    if (needsConfigure) {
      needsConfigure = false;
      scheduleConfigure();
    }
  }
}
function scheduleConfigure() {
  if (configuring) {
    needsConfigure = true;
    return;
  }
  configurePending = true;
  clearTimeout(configureTimer);
  configureTimer = setTimeout(() => {
    configurePending = false;
    configure();
  }, 450);
}
for (const control of [controls.device, controls.mode, controls.scale, controls.upscale]) control.addEventListener('input', scheduleConfigure);
for (const control of Object.values(controls)) {
  if (control && control.addEventListener && control.type === 'range') control.addEventListener('input', updateOutputs);
}
controls.sourceScale.addEventListener('input', updateOutputs);
for (const button of presetButtons) {
  button.addEventListener('click', () => {
    controls.preset.value = button.dataset.effectPreset;
    applyEffectPreset(button.dataset.effectPreset);
  });
}
for (const key of ['blend', 'ghost', 'haze', 'chroma', 'corrupt', 'scanline', 'scanner', 'sharpen', 'glow', 'grade']) {
  controls[key].addEventListener('input', markCustomMix);
}
for (const control of [controls.mode, controls.previewMode]) {
  control.addEventListener('input', () => { markCustomMix(); updateOutputs(); });
}
controls.sourceScale.addEventListener('input', updateModeExplanation);

function snapshotSubmittedLowFrame() {
  if (submittedLowCanvas.width !== inputW) submittedLowCanvas.width = inputW;
  if (submittedLowCanvas.height !== inputH) submittedLowCanvas.height = inputH;
  submittedLowCtx.drawImage(lowCanvas, 0, 0);
  const playerProjection = projectFocusTarget(player.pos, player.mesh.userData.playgroundRadius || 12);
  submittedFocusPositions[0].x = playerProjection.x;
  submittedFocusPositions[0].y = playerProjection.y;
  submittedFocusPositions[0].visible = playerProjection.visible;
  for (let i = 0; i < enemies.length; i++) {
    const projection = projectFocusTarget(enemies[i].pos, enemies[i].radius || 10);
    const stored = submittedFocusPositions[i + 1];
    stored.x = projection.x;
    stored.y = projection.y;
    stored.visible = projection.visible && enemies[i].mesh.visible;
  }
}

function submitCapture(now) {
  if (!client.ready || configuring || configurePending || client.busy || bitmapCapturePending || now - lastCaptureAt < Number(controls.cadence.value)) return;
  lastCaptureAt = now;
  bitmapCapturePending = true;
  const captureStarted = performance.now();
  const params = {
    sharpen: Number(controls.sharpen.value) / 100,
    glow: Number(controls.glow.value) / 100,
    grade: Number(controls.grade.value) / 100,
  };
  if (controls.handoff.value === 'pixels') {
    try {
      const pixels = lowCtx.getImageData(0, 0, inputW, inputH).data.buffer;
      remember(recentCapture, performance.now() - captureStarted);
      bitmapCapturePending = false;
      if (client.submitFrame({ width: inputW, height: inputH, pixels, params })) snapshotSubmittedLowFrame();
    } catch (_) {
      bitmapCapturePending = false;
    }
    return;
  }
  createImageBitmap(lowCanvas).then((bitmap) => {
    remember(recentCapture, performance.now() - captureStarted);
    bitmapCapturePending = false;
    if (client.submitFrame({ width: inputW, height: inputH, bitmap, params })) snapshotSubmittedLowFrame();
    else bitmap.close();
  }).catch(() => {
    bitmapCapturePending = false;
  });
}

function renderPipeline(now) {
  rawCtx.clearRect(0, 0, OUT_W, OUT_H);
  rawCtx.drawImage(gameCanvas, 0, 0, OUT_W, OUT_H);
  lowCtx.imageSmoothingEnabled = true;
  lowCtx.imageSmoothingQuality = 'high';
  lowCtx.drawImage(gameCanvas, 0, 0, inputW, inputH);
  referenceCtx.imageSmoothingEnabled = true;
  referenceCtx.imageSmoothingQuality = 'high';
  referenceCtx.clearRect(0, 0, OUT_W, OUT_H);
  referenceCtx.drawImage(lowCanvas, 0, 0, OUT_W, OUT_H);
  submitCapture(now);
}

let lastFrameTime = performance.now();
let sceneTime = 0;
function animate() {
  requestAnimationFrame(animate);
  const frameStarted = performance.now();
  const rawDt = Math.min(0.05, (frameStarted - lastFrameTime) / 1000);
  lastFrameTime = frameStarted;
  const dt = controls.photo.checked ? 0 : rawDt * (Number(controls.speed.value) / 100);
  sceneTime += dt;
  const t = sceneTime;
  updatePlayer(dt, t);
  updatePod(dt);
  updateWorld(dt, t);
  updateBolts(dt);
  updateCamera(Math.max(rawDt, 0.001));
  if (AUTOMATED_BROWSER) renderer.render(scene, camera);
  else bloom.render(scene, camera);
  renderPipeline(frameStarted);
  compositeFrame(frameStarted, npuDirty);
  npuDirty = false;
  const frameCost = performance.now() - frameStarted;
  renderEma = renderEma * 0.9 + frameCost * 0.1;
  updateStats();
}

const useInitialPreset = Boolean(EFFECT_PRESETS[initialPreset]);
if (useInitialPreset) {
  controls.preset.value = initialPreset;
  applyEffectPreset(initialPreset);
} else if (initialPreset) {
  controls.preset.value = 'custom';
}
syncPresetButtons();
updateOutputs();
syncSceneRenderSize();
setStatus('', 'BOOT', 'waiting for WebNN');
updateCamera(1);
bloom.render(scene, camera);
if (!useInitialPreset) scheduleConfigure();
requestAnimationFrame(animate);
