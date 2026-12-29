import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { DynamicLightPool, DYNAMIC_LIGHT_POOL_SIZE, mountLabLights } from '../src/render/dynamicLightPool.js';

function makePool() {
  const scene = new THREE.Scene();
  const pool = new DynamicLightPool(scene);
  pool.setFocus(0, 0, 0);
  return { scene, pool };
}
function countLights(scene) {
  let n = 0;
  scene.traverse((o) => { if (o.isLight) n++; });
  return n;
}
function step(pool, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) pool.update(dt, null);
}
function lit(pool) {
  return pool.lights.map((l, i) => ({ i, p: l.position.x, v: l.intensity })).filter((l) => l.v > 0);
}
const flash = (x, intensity, extra = {}) => ({ x, y: 2, z: 0, color: 0xffaa66, intensity, range: 120, ttl: 0.5, priority: 0.5, ...extra });

test('the pool mounts exactly two point lights and the count never changes', () => {
  const { scene, pool } = makePool();
  assert.equal(DYNAMIC_LIGHT_POOL_SIZE, 2);
  assert.equal(countLights(scene), 2);
  for (let i = 0; i < 60; i++) pool.requestLight(flash(i * 7, 3000 + i, { id: i % 3 ? undefined : `s${i}` }));
  step(pool, 30);
  assert.equal(countLights(scene), 2);
  assert.ok(pool.lights.every((l) => l.isPointLight && l.visible === true), 'lights are never hidden');
  step(pool, 200);
  assert.equal(countLights(scene), 2);
  assert.ok(pool.lights.every((l) => l.visible === true));
});

test('overflow keeps only the two highest-priority requests and the rest fall back to their own glow', () => {
  const { pool } = makePool();
  // Six requests, increasing strength, all near the focus.
  for (let i = 0; i < 6; i++) pool.requestLight(flash(i + 1, 2000 * (i + 1), { ttl: 2 }));
  step(pool, 60);
  const seated = lit(pool);
  assert.equal(seated.length, 2);
  const xs = seated.map((l) => Math.round(l.p)).sort((a, b) => a - b);
  assert.deepEqual(xs, [5, 6], 'the four weakest requests lost their seat');
  assert.equal(pool.getDiagnostics().active, 2);
});

test('closeness to the action point outranks a farther request of equal strength', () => {
  const { pool } = makePool();
  pool.requestLight(flash(900, 6000, { ttl: 2 }));
  for (let i = 0; i < 4; i++) pool.requestLight(flash(i * 4, 6000, { ttl: 2 }));
  step(pool, 60);
  const xs = lit(pool).map((l) => Math.round(l.p));
  assert.equal(xs.length, 2);
  assert.ok(!xs.includes(900), 'the far flash does not take a seat from near ones');
});

test('seating is deterministic: the same requests give the same assignment', () => {
  const run = () => {
    const { pool } = makePool();
    for (let i = 0; i < 9; i++) pool.requestLight(flash((i * 13) % 40, 3000 + (i % 3) * 500, { ttl: 2, priority: (i % 4) / 4 }));
    step(pool, 90);
    return pool.lights.map((l) => [l.position.x.toFixed(3), l.intensity.toFixed(3)].join(':')).join('|');
  };
  assert.equal(run(), run());
});

test('a request fades over its ttl and then frees its seat', () => {
  const { pool } = makePool();
  pool.requestLight(flash(2, 5000, { ttl: 0.5 }));
  step(pool, 6);
  const early = Math.max(...pool.lights.map((l) => l.intensity));
  assert.ok(early > 0);
  step(pool, 18); // 0.3 s: inside the tail
  const mid = Math.max(...pool.lights.map((l) => l.intensity));
  assert.ok(mid > 0 && mid < early, `tail is dimmer than the start (${mid} < ${early})`);
  step(pool, 30); // past ttl
  assert.equal(Math.max(...pool.lights.map((l) => l.intensity)), 0);
  assert.equal(pool.registry.size, 0, 'the expired request left the registry');
});

test('a sustained id refreshes in place and fades after the owner stops asking', () => {
  const { pool } = makePool();
  for (let i = 0; i < 30; i++) {
    pool.requestLight({ id: 'lamp', x: i * 0.1, y: 5, z: 0, intensity: 4000, range: 100, ttl: 0.2, priority: 0.5 });
    pool.update(1 / 60, null);
  }
  assert.equal(pool.registry.size, 1, 'one record however often it is requested');
  assert.ok(Math.max(...pool.lights.map((l) => l.intensity)) > 0);
  step(pool, 30);
  assert.equal(Math.max(...pool.lights.map((l) => l.intensity)), 0);
});

test('a spot-like request is posed as a point part-way along its beam', () => {
  const { pool } = makePool();
  pool.requestLight({ x: 0, y: 20, z: 0, tx: 100, ty: 0, tz: 0, intensity: 2500, range: 450, decay: 1.2, ttl: 2, priority: 0.5 });
  step(pool, 60);
  const seated = lit(pool);
  assert.equal(seated.length, 1);
  assert.ok(seated[0].p > 10 && seated[0].p < 100);
  assert.ok(pool.lights[seated[0].i].isPointLight);
});

// ---------------------------------------------------------------------------------------------
// No file constructs a THREE light at runtime outside scene setup.
const ROOT = path.resolve(import.meta.dirname, '..');
// Preview and menu stages own their own private scenes; scene setup owners mount the fixed set once.
const ALLOWED = new Set([
  'src/render/shipPreviewMount.js', 'src/ui/shipPreviewMount.js', 'src/render/uiStage.js',
  'src/render/asteroidInteriorPreview.js', 'src/render/partsLibrary.js',
  'src/ui/asteroid/asteroidRenderer3d.js',
  // Scene setup: the sector key/rim + hemisphere rig, the pool's fixed two points, and the two player cones.
  'src/render/renderer.js', 'src/render/sectorPaletteRig.js', 'src/render/dynamicLightPool.js', 'src/render/heroRig.js', 'src/render/nocturne/runtime.js',
  // Director fixtures that adopt no lights build their own only in unit harnesses.
  'src/render/nocturne/director.js',
  // The precompile stand-ins top the census up to the pool constant before any flight draw.
  'src/render/precompile.js',
]);
const LIGHT = /new\s+(?:THREE\.)?(PointLight|SpotLight|DirectionalLight|HemisphereLight|AmbientLight|RectAreaLight)\s*\(/;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}


test('a disabled shadow contribution returns before any depth-map sample', () => {
  const three = fs.readFileSync(path.join(ROOT, 'vendor/three.module.js'), 'utf8');
  assert.equal((three.match(/shadowIntensity <= 0\.0/g) || []).length, 4);
});

test('no runtime code under src/render or src/ui constructs a THREE light outside the allowlist', () => {
  const offenders = [];
  for (const base of ['src/render', 'src/ui']) {
    for (const file of walk(path.join(ROOT, base))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (ALLOWED.has(rel)) continue;
      const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*)/.test(line)) return;
        if (LIGHT.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
  }
  assert.deepEqual(offenders, [], 'flight-scene lights must be requests to the shared dynamic pool');
});

test('the flight scene mounts at most seven constant lights', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/render/renderer.js'), 'utf8');
  const setup = src.slice(src.indexOf('const corePalette = SECTOR_PALETTE_CLASSES.core;'), src.indexOf('// DUST P3b'));
  assert.match(setup, /mountSectorLights\(scene, corePalette\)/);
  assert.deepEqual(setup.match(/new (?:THREE\.)?(Ambient|Directional|Hemisphere|Point|Spot)Light\(/g) || [], []);
  const rigSrc = fs.readFileSync(path.join(ROOT, 'src/render/sectorPaletteRig.js'), 'utf8');
  const mountFn = rigSrc.slice(rigSrc.indexOf('export function mountSectorLights('), rigSrc.indexOf('\nconst HEMI_FILL_SKY'));
  const mounts = mountFn.match(/new (?:THREE\.)?(Ambient|Directional|Hemisphere|Point|Spot)Light\(/g) || [];
  assert.deepEqual(mounts, ['new DirectionalLight(', 'new DirectionalLight(', 'new HemisphereLight(']);
  assert.equal(mounts.length + DYNAMIC_LIGHT_POOL_SIZE + 2, 7);
});

import { bindNocturneScene, sceneLightPool } from '../src/render/nocturne/bridge.js';
import { vfx } from '../src/render/vfx.js';
import { PLAYER_FACING_CONTACT_PRIORITY_FLOOR } from '../src/render/vfx/handlers/shared.js';
import { EVENT_LIGHT_GAIN } from '../src/render/vfxColorLightDirector.js';

function effectHost(scene) {
  const state = { run: { id: 'run1' }, world: { currentSectorId: 'port', enterSerial: 3 },
    tick: 12, settings: { video: {} }, playerId: 7, entities: new Map([[7, { pos: { x: 0, z: 0 } }]]) };
  return Object.assign(Object.create(vfx), { state, _scene: scene, _spawnLocalXZ: {} });
}

test('a saturated fight keeps thrust and the protected hit readable, then fades and releases on restart', () => {
  const { scene, pool } = makePool();
  const fx = effectHost(scene);
  assert.equal(fx._eventLight({ x: 0, z: 0 }, 'impact'), false);
  bindNocturneScene(scene, pool);
  for (let x = 600; x < 606; x++) assert.ok(fx._flashLight({ x, z: 0 }, 0xffffff, 1, 8, 60, 0.3));
  assert.equal(fx._flashLight({ x: 0, z: 0 }, 0xffffff, 1, 8, 60, 0.1), false);
  const nozzle = { alive: true, x: 2, y: 2, z: 0, r: 0, g: 1, b: 1, range: 12, intensity: 2 };
  assert.ok(fx._upsertPlayerPlumeEventLight(nozzle));
  const plume = fx.effectSources().find(s => s.effectRole === 'player-plume');
  nozzle.intensity = 1;
  fx._upsertPlayerPlumeEventLight(nozzle);
  assert.equal(plume.intensity, EVENT_LIGHT_GAIN);
  const contact = fx._contactReceipt({ attackerId: 2, targetId: 7 });
  assert.equal(PLAYER_FACING_CONTACT_PRIORITY_FLOOR, 0.78);
  fx._emitContactLight(contact, { x: 1, z: 0 }, 'impact', {}, PLAYER_FACING_CONTACT_PRIORITY_FLOOR);
  const hit = contact.lightSource;
  assert.ok(hit.priority >= 3);
  assert.equal(fx.activeEffectLights(), 6);
  fx._decayEventLights(0);
  assert.deepEqual(lit(pool).map(l => l.p).sort(), [1, 2]);
  fx._decayEventLights(0.06);
  assert.ok(plume.gain > 0 && plume.gain < 1);
  fx._decayEventLights(hit.ttl / 2);
  assert.ok(!plume.registered && hit.gain > 0 && hit.gain < 1);
  fx.state.run = { id: 'run2' };
  fx._upsertPlayerPlumeEventLight(nozzle);
  assert.equal(hit.registered, false);
  assert.equal(pool.registry.size, 1);
  assert.notEqual(fx.effectSources()[0].id, plume.id);
  fx.destroy();
  assert.equal(pool.registry.size, 0);
  pool.dispose();
});

test('each lab call publishes once, zero holds time and a full lifetime expires once', () => {
  const { scene, pool } = makePool();
  bindNocturneScene(scene, pool);
  const fx = effectHost(scene);
  const steps = [];
  const update = pool.director.update.bind(pool.director);
  pool.director.update = (dt, ...args) => { steps.push(dt); return update(dt, ...args); };
  fx._flashLight({ x: 3, z: 0 }, 0xffffff, 2, 8, 60, 0.9);
  const [source] = fx.effectSources();
  assert.equal(fx._decayEventLights(0), true);
  assert.equal(source.age, 0);
  assert.equal(lit(pool).length, 1);
  assert.equal(fx._decayEventLights(source.ttl), false);
  assert.equal(source.age, source.ttl);
  assert.deepEqual(steps, [0, source.ttl]);
  assert.equal(lit(pool).length, 0);
  assert.equal(pool.registry.size, 0);
  pool.dispose();
});

test('lab groups share one mount and a reset leaves other presenters intact', () => {
  const scene = new THREE.Scene();
  const a = new THREE.Group(), b = new THREE.Group();
  scene.add(a, b);
  const closeA = mountLabLights(scene, a), closeB = mountLabLights(scene, b);
  const fx = effectHost(a), other = effectHost(b);
  const pool = sceneLightPool(scene);
  assert.equal(countLights(scene), 2);
  assert.equal(sceneLightPool(b), pool);
  fx._eventLight({ x: 1, z: 0 }, 'explosion');
  fx._setPowerLight('pull:7', { x: 0, z: 0, intensity: 1, radius: 90, color: 0xffffff });
  other._eventLight({ x: 2, z: 0 }, 'explosion');
  fx._decayEventLights(0);
  assert.equal(fx.activeEffectLights(), 2);
  fx.releaseAllEffectLights();
  assert.equal(fx.activeEffectLights(), 0);
  assert.equal(other.activeEffectLights(), 1);
  assert.equal(pool.registry.size, 1);
  closeA();
  assert.equal(countLights(scene), 2);
  other.destroy();
  closeB();
  assert.equal(countLights(scene), 0);
  assert.equal(sceneLightPool(scene), null);
});
