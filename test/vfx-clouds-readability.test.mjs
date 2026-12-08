// VFX-CLOUDS-1 — hits never white out the player.
//
// Guards the structural contracts behind the four white-out fixes:
//   1. ExplosionRupture bounds every material family (mineral, armor, reactor, fuel), stays low
//      behind ship silhouettes, and carries shorter lifetimes + lower opacity.
//   2. PowerFx.bomb() seats its six-second scorch below the raised fire sheets, keeps
//      ignition compact, clears cleanly on simTime rewind (Again -> round 1), and
//      feeds the player hull position to SparkField's silhouette-clearance uniform.
//   3. Event & flipbook shaders cap peak HDR/opacity, dissolve over life, fade radially from
//      the impact center, and keep broad flash/smoke layers behind ship hulls.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import { createTransientVfxMaterial } from '../src/render/combat/transientVfxMaterials.js';
import { FLIPBOOK_SHEETS, createFlipbookMaterial } from '../src/render/combat/flipbookSprites.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkPoolAdapter.js';
import { GAS_FAMILY_BY_ID } from '../src/render/combat/gas/gasFamilies.js';
import { createExplosionPresentationMethods } from '../src/render/vfx/explosionPresentationVfx.js';
import { beforeEach, afterEach } from 'node:test';
import { publishSparkPool, unpublishSparkPool } from './sparkPoolHarness.mjs';

// F4-VFX: the powers kit rides the shared particle pool now — publish one per test,
// exactly as the vfx owner does at boot, and drop it after so suites never leak.
beforeEach(() => { publishSparkPool(); });
afterEach(() => { unpublishSparkPool(); });

test('ExplosionRupture keeps each material family within its translucent envelope', () => {
  const cases = [
    { family: 'mineral', sourceType: 'asteroid', maxAlpha: 0.56, maxLife: 1 },
    { family: 'armor', sourceType: 'ship', cause: 'kinetic', maxAlpha: 0.42, maxLife: 0.8 },
    { family: 'reactor', sourceType: 'ship', cause: 'generic', maxAlpha: 0.42, maxLife: 0.8 },
    { family: 'fuel', sourceType: 'volatile_asteroid', maxAlpha: 0.42, maxLife: 0.8 },
  ];
  for (const { family, maxAlpha, maxLife, ...receipt } of cases) {
    const owner = new ExplosionRupture(new THREE.Scene());
    owner.emitPhase('rupture', { serial: 9, classId: 'ordinary', radius: 60, x: 0, z: 0, dirX: 1, dirZ: 0, ...receipt });
    const parcels = owner.records.filter((r) => r.alive);
    assert.ok(parcels.length > 0 && parcels.length <= 4, `${family} parcel count stays bounded`);
    assert.ok(parcels.every((r) => r.family === family), 'the ruptured material owns the parcel family');
    assert.ok(parcels.every((r) => r.length < 18), 'no oversized cream-white curved shell on large hits');
    assert.ok(parcels.every((r) => r.height <= 2.0 && r.y < 0), 'rupture sits below ship hulls via depth test');
    assert.ok(parcels.every((r) => r.alpha <= maxAlpha && r.life < maxLife), `${family} coverage and lifetime stay bounded`);
    const { material, geometry } = owner.mesh;
    assert.equal(material.blending, THREE.NormalBlending);
    assert.ok(material.transparent && material.depthTest && !material.depthWrite);
    assert.match(material.fragmentShader, /min\(0\.56,\s*clamp\(alpha\*end\*opacityWeight/, 'shader applies the dissolve and caps parcel coverage');

    owner.update(0.16, { video: { flashReduce: true } });
    assert.equal(geometry.instanceCount, parcels.length);
    const appearance = geometry.getAttribute('aAppearance');
    parcels.forEach((record, i) => assert.equal(appearance.getX(i), Math.fround(record.alpha * 0.3)));
    owner.dispose();
  }
});

test('PowerFx Bomb seats scorch below raised fire, tracks player clearance, and clears on rewind', () => {
  const fx = new PowerFx(new THREE.Scene(), {
    toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
    flashLight: () => true,
    foundryDeck: true,
  });
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 42, z: -18 }, radius: 10 };
  const s = {
    simTime: 32,
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    fields: { active: [] },
    settings: { video: {}, accessibility: {} },
  };
  fx.update(0.016, s);
  const uPlayer = fx.sparks.material.uniforms.uPlayer.value;
  assert.equal(uPlayer.x, 42);
  assert.equal(uPlayer.z, -18);
  assert.ok(uPlayer.w >= 10, 'player protection radius reaches SparkField shader');

  fx.bomb(42, -18, 24, 'death-blast');
  const [A, B, , D, , F] = fx.sheets.arrays;
  let scorchSlot = -1, firstFire = Infinity;
  for (let i = 0; i < fx.sheets.capacity; i++) {
    const o = i * 4;
    if (B[o + 3] <= 0) continue;
    if (D[o + 3] === SHEET_KIND.HEAT_SHIMMER) {
      scorchSlot = i;
      assert.ok(A[o + 1] < 0, 'scorch stays on the Foundry plating, below ship hulls');
      assert.equal(B[o + 3], 6);
    }
    if (D[o + 3] === SHEET_KIND.PLUME_SHEET && F[o + 2] < 0) {
      firstFire = Math.min(firstFire, i);
      assert.ok(B[o + 3] < 0.5, 'raised fire lobes cool within half a second');
    }
  }
  assert.ok(scorchSlot >= 0 && firstFire > scorchSlot, 'the surface decal draws before the raised fire');
  for (let i = 0; i < fx.sparks.highWater; i++) {
    assert.notEqual(fx.sparks.arrays[3][i * 4 + 3], SPARK_SHAPE.GLOW, 'Bomb has no radial halo sprite');
  }

  // Rewind (Again -> new round at simTime 0): clears prior run death explosion completely.
  s.simTime = 0.016;
  fx.update(0.016, s);
  assert.equal(fx.sparks.highWater, 0, 'clock rewind clears lingering sparks from the prior run');
  // Pool rule: the family mesh stays in the scene; a cleared family submits zero instances.
  assert.equal(fx.sparks.mesh.count, 0, 'a cleared family draws nothing');
  assert.equal(fx.shells.highWater, 0, 'no rings emitted');
  fx.dispose();
});

test('flipbook frame selection stays constant across each instance', (t) => {
  const texture = new THREE.Texture();
  const ring = createFlipbookMaterial('ring', texture);
  t.after(() => { ring.dispose(); texture.dispose(); });
  assert.match(ring.vertexShader, /\bflat varying vec2 vPhase;/);
  assert.match(ring.vertexShader, /vPhase = aSpritePhase;/);
  assert.match(ring.fragmentShader, /\bflat varying vec2 vPhase;/);
});

test('transient glow, flipbook, and gas settings cap HDR/opacity and stay readable', () => {
  const glow = createTransientVfxMaterial('glow', 1.7);
  assert.match(glow.vertexShader, /yDrop/, 'medium/large glow volumes drop below ship roof height');
  assert.match(glow.fragmentShader, /radialFade/, 'event volumes fade radially from the impact center');
  assert.match(glow.fragmentShader, /min\(event\.a/, 'glow bucket opacity stays capped');
  glow.dispose();

  assert.ok(FLIPBOOK_SHEETS.fire.hdr <= 2.5, 'fire flipbook HDR stays below white-out');
  assert.ok(FLIPBOOK_SHEETS.spark.hdr <= 2.6, 'spark flipbook HDR stays below white-out');
  const smokeMat = createFlipbookMaterial('smoke', new THREE.Texture());
  assert.match(smokeMat.vertexShader, /backOff/, 'flipbook smoke sits behind opaque hulls');
  assert.match(smokeMat.fragmentShader, /smokeAlpha/, 'flipbook smoke alpha stays capped');
  smokeMat.dispose();

  assert.ok(GAS_FAMILY_BY_ID.combustion.opacity <= 0.7);
  assert.ok(GAS_FAMILY_BY_ID.dust.opacity <= 0.65);
  assert.ok(GAS_FAMILY_BY_ID.vent.opacity <= 0.55);

  const kinds = { SPR_COMBUSTION: 4, SPR_FLASH: 0, SPR_PUFF: 2, SPR_RING: 1 };
  const methods = createExplosionPresentationMethods(kinds);
  const entry = { x: 16, z: -5, radius: 14, classId: 'ordinary', sourceType: 'ship', serial: 1, dirX: 1, dirZ: 0 };
  function capture(phase, settings = {}) {
    const spawned = [];
    let particles = 0;
    const host = {
      ...methods,
      state: { settings },
      _spawnSprite: (...args) => spawned.push(args),
      _spawnParticle: () => { particles++; },
    };
    host._emitPaintedExplosionBody(phase, entry);
    return { spawned, particles };
  }
  const ignition = capture('ignition');
  const flash = ignition.spawned.find((a) => a[0] === kinds.SPR_FLASH);
  assert.ok(flash, 'ignition still delivers a punch flash');
  const [, x, y, z, life, startSize, endSize, opacity, endOpacity] = flash;
  assert.deepEqual([x, z], [entry.x, entry.z], 'the punch flash stays on the victim');
  assert.ok(Math.abs(y) <= 2 && life <= 0.12, 'ignition is seated at the hull and clears immediately');
  assert.ok(startSize < endSize && endSize < 24, 'ignition grows only within the local hull scale');
  assert.ok(opacity > 0 && opacity <= 1 && endOpacity === 0, 'the local punch fades out');
  assert.ok(ignition.particles > 0, 'the shared light death method emits its cinders');

  const reduced = capture('ignition', { video: { flashReduce: true } });
  const reducedFlash = reduced.spawned.find((a) => a[0] === kinds.SPR_FLASH);
  assert.ok(reducedFlash[7] > 0 && reducedFlash[7] < opacity && reducedFlash[7] <= 0.65);
  assert.ok(reduced.particles > 0 && reduced.particles < ignition.particles, 'reduced flash keeps a smaller readable beat');

  const smoke = capture('residue').spawned.filter((a) => a[0] === kinds.SPR_PUFF);
  assert.equal(smoke.length, 2);
  assert.ok(smoke.every((a) => a[2] < 0 && a[7] <= 0.3 && a[8] < a[7]),
    'broad residue billows stay below hulls and begin translucent');
});
