import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createVfxPrecompileSalvo, vfx } from '../src/render/vfx.js';
import { FLIPBOOK_SHEETS } from '../src/render/combat/flipbookSprites.js';
import { SHOCKWAVE_SWEEP_LAW } from '../src/combat/shockwaveSweep.js';
import {
  commitInstancedSpriteBuckets,
  createInstancedSpriteBuckets,
  resetInstancedSpriteBuckets,
  writeInstancedSpriteFields,
} from '../src/render/combat/instancedSpritePool.js';

function makeHarness(vfxTextures) {
  const scene = new THREE.Scene();
  const state = {
    playerId: 1,
    entities: new Map([[1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } }]]),
    entityList: [],
    settings: {
      video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene },
    content: {},
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: {}, vfxTextures });
  return { scene, system };
}

test('a hero blow earns one world front, and a clean release changes its colour', t => {
  const sheets = Object.fromEntries(Object.keys(FLIPBOOK_SHEETS).map(id => [id, new THREE.Texture()]));
  const { system } = makeHarness({ flipbookTextures: sheets, owns: () => false });
  t.after(() => system.destroy());
  const { ring, flip } = system._spriteBatches;
  assert.equal(system._spriteBatches.lo.ring.mesh.material, ring.mesh.material);
  for (const bucket of [ring, flip.spark, flip.fire]) {
    const { uRupture, uHasRupture } = bucket.mesh.material.uniforms;
    assert.equal(uRupture.value, sheets.rupture);
    assert.equal(uHasRupture.value, 1);
  }
  assert.equal(flip.smoke.mesh.material.uniforms.uHasRupture.value, 0, 'dust never samples flame detail');
  const beat = { cause: 'throwKillHeavy', pos: { x: 18, z: -4 }, impactNormal: { x: 0, z: 1 }, massClass: 'heavy' };
  system.bus.emit('hero:beat', beat);
  system._integrateSprites(0.08);
  assert.equal(ring.mesh.count, 1);
  assert.equal(flip.ring.mesh.count, 0, 'the wave lies on the fight plane even with sheets loaded');
  const attr = ring.mesh.geometry.attributes;
  assert.deepEqual([attr.aSpritePosition.getX(0), attr.aSpritePosition.getZ(0)], [18, -4]);
  assert.ok(attr.aSpriteColor.getX(0) > attr.aSpriteColor.getZ(0), 'hot collision');
  const diameter = attr.aSpriteScale.getX(0);
  assert.ok(diameter > 2 * attr.aSpriteScale.getY(0), 'the tear is longer across the contact seam');
  assert.ok(Math.abs(Math.sin(attr.aSpriteAxis.getX(0))) < 1e-5, 'a Z contact vents along X');
  system._integrateSprites(0);
  assert.equal(attr.aSpriteScale.getX(0), diameter, 'the hold pauses expansion');
  system._integrateSprites(0.08);
  assert.ok(attr.aSpriteScale.getX(0) > diameter);
  system._integrateSprites(0.2);
  assert.equal(ring.mesh.count, 0);
  system.bus.emit('hero:beat', { ...beat, cause: 'razorRelease' });
  system._integrateSprites(0.05);
  assert.equal(ring.mesh.count, 1);
  assert.ok(attr.aSpriteColor.getZ(0) > attr.aSpriteColor.getX(0), 'cold release');
  system._integrateSprites(0.15);
  assert.equal(ring.mesh.count, 1, 'release survives past the first two tenths');
  system._integrateSprites(0.14);
  system.state.settings.video.motionReduce = true;
  system.bus.emit('hero:beat', beat);
  system._integrateSprites(0.05);
  assert.equal(ring.mesh.count, 0);
});

test('one bomb pressure front runs at the sweep speed and stops at the swept edge', t => {
  const { system } = makeHarness();
  t.after(() => system.destroy());
  const cue = { id: 'combat.shockwaveSweep', lane: 'combat', particles: 24, lights: 1,
    magnitude: 130 / 150, position: { x: 31, z: 8 }, material: 'impulse', sourceId: 1, targetId: null };
  system.bus.emit('presentation:vfxCue', cue);
  const ring = system._spriteBatches.ring.mesh;
  const time = 130 * SHOCKWAVE_SWEEP_LAW.maxRadiusFrac / SHOCKWAVE_SWEEP_LAW.waveSpeedWuPerS;
  for (let i = 1; i <= 3; i++) {
    system._integrateSprites(time / 4);
    assert.equal(ring.count, 1);
    const radius = ring.geometry.attributes.aSpriteScale.getX(0) / 2;
    assert.ok(Math.abs(radius - SHOCKWAVE_SWEEP_LAW.waveSpeedWuPerS * time * i / 4) < 1e-4);
  }
  system._integrateSprites(time / 4 + 0.001);
  assert.equal(ring.count, 0);
  system.bus.emit('presentation:vfxCue', { ...cue, magnitude: 0.6 });
  system.bus.emit('bombs:detonated', { bombId: 7, payloadId: 'bomb_scrambler',
    pos: cue.position, radius: 82, ownerId: 1 });
  system._integrateSprites(0.12);
  assert.equal(ring.count, 1);
  system._integrateSprites(82 * SHOCKWAVE_SWEEP_LAW.maxRadiusFrac / SHOCKWAVE_SWEEP_LAW.waveSpeedWuPerS - 0.119);
  assert.equal(ring.count, 0, 'the cue intensity floor cannot increase actual range');
});

test('discrete VFX use four role-specific batched buckets instead of per-effect Sprite objects', () => {
  const { scene, system } = makeHarness();
  const sprites = [];
  const batches = [];
  scene.traverse((object) => {
    if (object.isSprite) sprites.push(object);
    if (object.userData?.spacefaceVfxSpriteBatch) batches.push(object);
  });

  assert.equal(sprites.length, 0, 'the VFX pool must not preallocate individual Sprite draws');
  assert.equal(batches.length, 4,
    'glow, ring, irregular smoke, and irregular combustion each use one instanced draw bucket');
  assert.equal(new Set(batches.map((batch) => batch.material)).size, 4);
  const smoke = batches.find((batch) => batch.userData.spriteBucket === 'smoke');
  assert(smoke);
  assert.equal(smoke.material.blending, THREE.NormalBlending,
    'dark smoke needs ordinary alpha blending instead of additive disappearance');
  const combustion = batches.find((batch) => batch.userData.spriteBucket === 'combustion');
  assert(combustion);
  assert.equal(combustion.geometry.getAttribute('aSpriteScale').itemSize, 2,
    'directional combustion and vapor cards require nonuniform scale');

  system._spawnSprite(0, 10, 0, 20, 0.2, 2, 5, 0.9, 0, '#ffffff', 0, 0);
  system._spawnSprite(1, -10, 0, -20, 0.3, 3, 8, 0.7, 0, '#66ccff', 0, 0);
  system._spawnSprite(2, 0, 0, -10, 0.8, 3, 9, 0.45, 0, '#39302c', 2, 1);
  system._spawnSprite(4, 5, 0, -5, 0.3, 2, 5, 0.7, 0, '#ff6a24', 2, 1, 2.2, 0.4);
  system.update(1 / 60);

  assert.equal(batches.reduce((sum, batch) => sum + batch.count, 0), 4,
    'four role events stay four live instances without allocating scene objects');
  assert.ok(combustion.geometry.getAttribute('aSpriteScale').getX(0)
    > combustion.geometry.getAttribute('aSpriteScale').getY(0),
  'combustion aspect must survive the CPU-to-GPU instance write');
});

test('pipeline warmup compiles the same four sprite-batch shaders used in gameplay', () => {
  const salvo = createVfxPrecompileSalvo();
  const sprites = [];
  const batches = [];
  salvo.traverse((object) => {
    if (object.isSprite) sprites.push(object);
    if (object.userData?.spacefaceVfxSpriteBatch) batches.push(object);
  });

  assert.equal(sprites.length, 0, 'warmup must not compile an obsolete SpriteMaterial path');
  assert.equal(batches.length, 4);
  assert.ok(batches.every((batch) => batch.count > 0), 'both batched shaders need a warmup instance');
});

test('batched sprite shaders preserve Three output color and tone mapping', () => {
  const { scene } = makeHarness();
  const batches = [];
  scene.traverse((object) => {
    if (object.userData?.spacefaceVfxSpriteBatch) batches.push(object);
  });
  for (const batch of batches) {
    assert.match(batch.material.fragmentShader, /#include <tonemapping_fragment>/);
    assert.match(batch.material.fragmentShader, /#include <colorspace_fragment>/);
  }
});

test('sheetless smoke follows vertical drift and clears it on slot reuse', t => {
  const { system } = makeHarness();
  t.after(() => system.destroy());
  const positions = system._spriteBatches.smoke.mesh.geometry.getAttribute('aSpritePosition');
  const puff = system._spawnSprite(2, 1, 45, 0, .25, 2, 4, .5, 0, '#39302c', 0, 0, 1, 0, undefined, 8);
  system._integrateSprites(.125);
  assert.equal(positions.getY(0), 46);
  system._integrateSprites(.125);
  const next = system._spawnSprite(2, 1, 3, 0, 1, 2, 4, .5, 0, '#39302c', 0, 0);
  assert.equal(next, puff);
  system._integrateSprites(.125);
  assert.equal(positions.getY(0), 3);
});

test('smoke participates in performance isolation and writes far-to-near', () => {
  const { scene, system } = makeHarness();
  const smoke = scene.children.find((object) => object.userData?.spriteBucket === 'smoke');
  assert(smoke);

  system._spawnSprite(2, 1, 0, 0, 1, 2, 4, 0.5, 0, '#39302c', 0, 0);
  system._spawnSprite(2, 20, 0, 0, 1, 2, 4, 0.5, 0, '#39302c', 0, 0);
  system.update(1 / 60);
  assert.equal(smoke.geometry.getAttribute('aSpritePosition').getX(0), 20,
    'normally blended smoke instances must be written far-to-near');

  system.state.render.perfVfxIsolation.hideAll();
  assert.equal(smoke.visible, false);
  system.state.render.perfVfxIsolation.restore();
  assert.equal(smoke.visible, true);
});

test('dense smoke keeps equal-distance ties in spawn order across runs and camera moves', () => {
  const { scene, system } = makeHarness();
  const smoke = scene.children.find(object => object.userData?.spriteBucket === 'smoke');
  const xs = Array.from({ length: 37 }, (_, i) => i % 2 ? -(37 - i) / 2 : i / 2);
  for (const x of xs) system._spawnSprite(2, x, 0, 0, 1, 2, 4, 0.5, 0, '#39302c', 0, 0);
  for (const eye of [0, 7]) {
    system.state.render.camera = { position: { x: eye, y: 0, z: 0 } };
    system._integrateSprites(1 / 60);
    const positions = smoke.geometry.getAttribute('aSpritePosition');
    assert.deepEqual(Array.from({ length: smoke.count }, (_, i) => positions.getX(i)),
      xs.slice().sort((a, b) => Math.abs(b - eye) - Math.abs(a - eye)));
  }
  system.destroy();
});

test('allocation-free instance writes degrade safely when a dense bucket is saturated', () => {
  const scene = new THREE.Scene();
  const texture = new THREE.Texture();
  const buckets = createInstancedSpriteBuckets(scene, 2, texture, texture, texture, texture);
  resetInstancedSpriteBuckets(buckets);

  assert.equal(writeInstancedSpriteFields(
    buckets, 'combustion', 0, 0, 0, 1, 2, 1, 0, 1, 0.5, 0.2, 0.8, 0.6, 3.25, 1.4,
  ), true);
  assert.equal(writeInstancedSpriteFields(
    buckets, 'combustion', 1, 0, 0, 1, 2, 1, 0, 1, 0.5, 0.2, 0.8,
  ), true);
  assert.equal(writeInstancedSpriteFields(
    buckets, 'combustion', 2, 0, 0, 1, 2, 1, 0, 1, 0.5, 0.2, 0.8,
  ), false, 'dense fallback drops excess work instead of throwing or growing the pool');
  commitInstancedSpriteBuckets(buckets);
  assert.equal(buckets.combustion.writeCount, 2);
  assert.equal(buckets.combustion.mesh.count, 2);
  const phase = buckets.combustion.mesh.geometry.getAttribute('aSpritePhase');
  const axis = buckets.combustion.mesh.geometry.getAttribute('aSpriteAxis');
  assert.equal(phase.itemSize, 2, 'sprite phase carries progress and seed fraction');
  assert.equal(axis.itemSize, 1, 'sprite axis carries the authored roll axis');
  assert.equal(phase.getX(0), Math.fround(0.6));
  assert.equal(phase.getY(0), Math.fround(0.25));
  assert.equal(axis.getX(0), Math.fround(1.4));
});
