import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { emitTumbleTrail, tumblePlumeStutterOn } from '../src/render/vfx/shipManeuverVfx.js';

const SPR_FLASH = 0;
const SPR_PUFF = 2;

function makeTumble(overrides = {}) {
  return {
    mode: 'tumbling',
    recovering: false,
    visualSpinRate: 0.4,
    spin: 0.4,
    flipAngle: 0,
    rcsThrash: 0,
    motionTrail: 0,
    pulseIntensity: 0,
    ...overrides,
  };
}

function makeHull(id, x, z, tumble = makeTumble()) {
  return {
    id,
    type: 'ship',
    alive: true,
    pos: { x, z },
    vel: { x: 0, z: 0 },
    rot: 0,
    angVel: 0,
    radius: 9,
    maxSpeed: 140,
    pitch: 0,
    bank: 0,
    flags: { docked: false },
    presentation: { tumble },
  };
}

function makeHarness({ hulls, camera = null, reduced = false } = {}) {
  const state = {
    mode: 'flight',
    playerId: 1,
    player: { targetId: null },
    simTime: 2,
    entities: new Map(hulls.map((h) => [h.id, h])),
    entityList: hulls,
    entityIndex: { __spacefaceEntityIndexV1: true, shipLike: hulls },
    combat: { entities: {} },
    settings: {
      video: { particleQuality: 'high', engineTrails: true, motionReduce: reduced, flashReduce: reduced },
      accessibility: { flashReduce: reduced },
    },
    render: {
      scene: new THREE.Scene(),
      camera: camera ? { position: { x: camera.x, z: camera.z } } : undefined,
    },
    content: {},
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: {} });
  return { state, system, bus };
}

function spySpawns(system) {
  const seen = { puffs: [], sparks: [], flashes: [] };
  const origSprite = system._spawnSprite;
  const origParticle = system._spawnParticle;
  system._spawnSprite = function (kind, x, y, z, life, ...rest) {
    if (kind === SPR_PUFF) seen.puffs.push({ x, y, z, life });
    else if (kind === SPR_FLASH) seen.flashes.push({ x, y, z, life });
    return origSprite.call(this, kind, x, y, z, life, ...rest);
  };
  system._spawnParticle = function (...args) {
    seen.sparks.push({ x: args[0], z: args[1] });
    return origParticle.apply(this, args);
  };
  return seen;
}

test('tumbling hull sheds a puff every ~40 ms and a spark every ~90 ms through the live loop', () => {
  const hull = makeHull(2, 0, 0);
  const { system } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);

  const dt = 1 / 60;
  const frames = 60;
  for (let i = 0; i < frames; i++) system._updateTumbleBodyLanguageVfx(dt);

  // ~1.0 s window: 25 puffs (40 ms) and 11 sparks (90 ms), within one cadence step.
  assert.ok(seen.puffs.length >= 24 && seen.puffs.length <= 26,
    `smoke puff cadence should be ~25/s, got ${seen.puffs.length}`);
  assert.ok(seen.sparks.length >= 10 && seen.sparks.length <= 12,
    `spark cadence should be ~11/s, got ${seen.sparks.length}`);
  for (const puff of seen.puffs) {
    assert.equal(puff.life, 0.6, 'trail puffs live 0.6 s');
    assert.ok(Math.abs(puff.x - hull.pos.x) < 1e-9 && Math.abs(puff.z - hull.pos.z) < 1e-9,
      'trail emits from the hull centre, not a faked offset');
  }
});

test('trail emitters are capped at the 12 tumbling hulls nearest the camera', () => {
  const hulls = [];
  for (let i = 0; i < 20; i++) hulls.push(makeHull(100 + i, i * 100, 0));
  const camera = { x: 0, z: 0 };
  const { system } = makeHarness({ hulls, camera });
  const seen = spySpawns(system);

  for (let i = 0; i < 6; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  const emitted = new Set(seen.puffs.map((p) => `${p.x},${p.z}`));
  assert.equal(emitted.size, 12, `nearest-camera cap should emit on exactly 12 hulls, got ${emitted.size}`);
  for (let i = 0; i < 12; i++) {
    assert.ok(emitted.has(`${i * 100},0`), `nearest hull ${i} must emit`);
  }
  for (let i = 12; i < 20; i++) {
    assert.equal(emitted.has(`${i * 100},0`), false, `far hull ${i} must be culled from the trail`);
  }
});

test('no trail, spark, or burst is emitted when a hull is not tumbling or recovering', () => {
  const idle = makeHull(2, 0, 0, makeTumble({ mode: 'idle', visualSpinRate: 0 }));
  const noTumble = makeHull(3, 50, 0);
  delete noTumble.presentation.tumble;
  const { system } = makeHarness({ hulls: [idle, noTumble] });
  const seen = spySpawns(system);

  for (let i = 0; i < 30; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  assert.equal(seen.puffs.length, 0, 'no smoke for idle hulls');
  assert.equal(seen.sparks.length, 0, 'no sparks for idle hulls');
  assert.equal(seen.flashes.length, 0, 'no recovery burst without a tumble');
});

test('recovery burst fires exactly once on the recovering edge, through the live loop', () => {
  const recovering = makeTumble({ mode: 'recovering', recovering: true, visualSpinRate: 0.2 });
  const hull = makeHull(2, 0, 0, recovering);
  const { system } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);

  for (let i = 0; i < 12; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  // rcsThrash is 0 so no sustained recovering jets run; every flash here is the one-shot burst.
  assert.equal(seen.flashes.length, 4, `recovery edge emits one 4-corner burst, got ${seen.flashes.length}`);
  for (const flash of seen.flashes) assert.equal(flash.life, 0.15, 'recovery burst lives 150 ms');
});

test('recovery burst helper does not re-fire for an already-recovering hull', () => {
  const hull = makeHull(2, 0, 0, makeTumble({ mode: 'recovering', recovering: true }));
  const { system } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);
  const helpers = {
    sprites: { flash: SPR_FLASH, puff: SPR_PUFF },
    spawnSprite: (owner, ...args) => owner._spawnSprite(...args),
    spawnParticle: (owner, ...args) => owner._spawnParticle(...args),
    isReduced: () => false,
  };

  assert.equal(emitTumbleTrail(system, hull, 1 / 60, helpers), true);
  assert.equal(seen.flashes.length, 4, 'first recovering frame bursts');
  assert.equal(emitTumbleTrail(system, hull, 1 / 60, helpers), true);
  assert.equal(seen.flashes.length, 4, 'second recovering frame does not burst again');
});

test('high-spin fast tumbling hull sheds only the new centre trail (no centrifugal/corkscrew doubling)', () => {
  // A typical knocked hull: spin > 0.75 and speed > 14, so every legacy spin effect would fire.
  const hull = makeHull(2, 0, 0, makeTumble({ visualSpinRate: 2.0, spin: 2.0 }));
  hull.vel = { x: 40, z: 0 };
  const { system } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);

  for (let i = 0; i < 60; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  // New trail only: ~11 sparks/s (90 ms). With legacy centrifugal sparks (2 per 12 Hz angular
  // tick = ~24/s) plus the corkscrew wisp (~12/s) the count would be ~47/s.
  assert.ok(seen.sparks.length >= 9 && seen.sparks.length <= 13,
    `high-spin hull should emit only the new ~11/s spark cadence, got ${seen.sparks.length} (doubling means legacy effects leaked)`);
  // The new trail spark fires from the hull centre. Legacy centrifugal sparks (r*0.62 edge) and the
  // corkscrew wisp (perpendicular offset) would land off-centre, so this proves both were suppressed.
  for (const spark of seen.sparks) {
    assert.ok(Math.abs(spark.x - hull.pos.x) < 1e-9 && Math.abs(spark.z - hull.pos.z) < 1e-9,
      `spark at ${spark.x},${spark.z} is off-centre: a legacy spin effect leaked through the dedupe`);
  }
});

test('thrown hull under tumble keeps zero helper puffs/sparks (thrown streak stays clean)', () => {
  const hull = makeHull(2, 0, 0, makeTumble({ visualSpinRate: 2.0, spin: 2.0 }));
  hull.vel = { x: 40, z: 0 };
  hull.presentation.thrownTrail = {
    active: true,
    cadenceHz: 8,
    life: 0.22,
    width: 0.5,
    length: 6,
    opacity: 0.8,
    color: '#d8fbff',
    axisX: 1,
    axisZ: 0,
    centerOffset: 0,
    residentVelocityX: 40,
    residentVelocityZ: 0,
    admissionPriority: 0.7,
  };
  const { system } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);

  for (let i = 0; i < 60; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  assert.equal(seen.puffs.length, 0, 'thrown hull must not shed the tumble smoke trail');
  assert.equal(seen.sparks.length, 0, 'thrown hull must not shed tumble sparks or legacy spin sparks');
  assert.equal(seen.flashes.length, 0, 'thrown hull must not fire the tumble recovery burst');
});

test('plume stutter is a 14 Hz, 50 % duty square wave', () => {
  // One full 14 Hz cycle = 1/14 s. First half on, second half off.
  assert.equal(tumblePlumeStutterOn(0), true);
  assert.equal(tumblePlumeStutterOn(1 / 14 / 4), true);
  assert.equal(tumblePlumeStutterOn(1 / 14 * 0.75), false);
  assert.equal(tumblePlumeStutterOn(1 / 14), true, 'next cycle starts on again');
  assert.equal(tumblePlumeStutterOn(1 / 14 * 1.5), false);
});
