import assert from 'node:assert/strict';
import test from 'node:test';

test('the player wake follows solved displacement, ignoring a stale throttle and sector jumps', () => {
  const pilot = makeHull(1, 0, 0);
  pilot.vel.x = 140;
  const { state, system } = makeHarness({ hulls: [pilot] });
  state.render.sectorPalette = { dust: 0x997744 };
  const grains = [];
  system._spawnParticle = (...args) => grains.push(args);
  assert.equal(system._updateHullDustWake(), false);
  state.simTime += 0.1;
  assert.equal(system._updateHullDustWake(), false);
  state.simTime += 0.1;
  pilot.pos.z += 14;
  assert.equal(system._updateHullDustWake(), true);
  assert.ok(grains.length && grains.every(g => g[1] < pilot.pos.z));
  state.simTime += 0.1;
  pilot.pos.x += 500;
  assert.equal(system._updateHullDustWake(), false);
});

import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { resolveTumbleBodyLanguage } from '../src/render/masslinePresentation.js';
import { createMasslineCenterline, writeMasslineCenterline } from '../src/render/masslineCableSurface.js';
import { vfx } from '../src/render/vfx.js';
import { writeTetherVisualEndpoints } from '../src/render/vfx/handlers/shared.js';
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

test('a dash lights the high bell and ejects a plume down the tilted drive axis', () => {
  const ship = makeHull(1, 50, 12);
  ship.pos.y = 31;
  ship.vel.y = 9;
  const { system } = makeHarness({ hulls: [ship] });
  const flashes = [], spray = [], lights = [];
  system._usesProductionThruster = () => false;
  system._trailSocketWorldPose = () => ({ x: 41, y: 27, z: 12, forwardX: -.8, forwardY: -.6, forwardZ: 0 });
  system._spawnSprite = (...args) => flashes.push(args);
  system._spawnParticle = (...args) => spray.push(args);
  system._eventLight = pos => lights.push(pos);
  system._onDash({ shipId: 1 });
  assert.deepEqual(lights, [{ x: 41, y: 27, z: 12 }]);
  assert.equal(flashes.length, 2);
  assert.ok(flashes.every(f => f[2] === 27));
  assert.ok(spray.length && spray.every(p => p[10] === 27 && p[2] < 0 && p[11] <= 9 - .6 * 110));
  system._usesProductionThruster = () => true;
  system._presentedRowFor = () => ({ wake: { ...system._trailSocketWorldPose(), present: true } });
  system._engineColorForRow = () => '#ddff00';
  system._onBoost({ shipId: 1 }, true);
  assert.equal(flashes.length, 3);
  assert.ok(Math.abs(flashes[2][2] - (27 - .6 * .9)) < .0001);
  system.dispose?.();
});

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

test('a solved cartwheel vents once, throws hot filings after half a turn and stays quiet on pause', () => {
  const hull = makeHull(2, 0, 0);
  const { system, state } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);
  for (let i = 0; i <= 61; i++) {
    state.simTime += 1 / 60;
    hull.pos.x += 0.5;
    hull.presentation.tumble = resolveTumbleBodyLanguage({
      mode: 'tumbling', simTime: state.simTime, pitchAngle: i * Math.PI / 30, rollAngle: 0,
      pitchVel: 2 * Math.PI, rollVel: 0, hitSide: -1, elapsedS: i / 60, remainS: 2,
    });
    system._updateTumbleBodyLanguageVfx(1 / 60);
  }
  for (let i = 0; i < 12; i++) system._updateTumbleBodyLanguageVfx(1 / 60);
  assert.equal(seen.puffs.length, 2);
  assert.equal(seen.sparks.length, 3);
  assert.ok(seen.puffs.every(p => p.z < -4) && seen.sparks.every(p => p.z < -4));
  assert.ok(seen.puffs[1].x - seen.puffs[0].x > 28);
});

test('trail emitters are capped at the 12 tumbling hulls nearest the camera', () => {
  const hulls = [];
  for (let i = 0; i < 20; i++) hulls.push(makeHull(100 + i, i * 100, 0));
  const camera = { x: 0, z: 0 };
  const { system } = makeHarness({ hulls, camera });
  const seen = spySpawns(system);

  for (let i = 0; i < 6; i++) system._updateTumbleBodyLanguageVfx(1 / 60);

  const emitted = new Set(seen.puffs.map(p => Math.round(p.x / 100)));
  assert.equal(emitted.size, 12, `nearest-camera cap should emit on exactly 12 hulls, got ${emitted.size}`);
  for (let i = 0; i < 12; i++) {
    assert.ok(emitted.has(i), `nearest hull ${i} must emit`);
  }
  for (let i = 12; i < 20; i++) {
    assert.equal(emitted.has(i), false, `far hull ${i} must be culled from the trail`);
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

test('the first correction fires a single opposed pair from posed body sockets, disabled drives stay dark', () => {
  const recovering = makeTumble({ mode: 'recovering', recovering: true, rollVel: -2, flipAxis: 'roll' });
  const live = makeHull(2, 0, 0, recovering);
  const disabled = makeHull(3, 90, 0, recovering);
  const { state, system } = makeHarness({ hulls: [live, disabled] });
  state.combat.entities[3] = { capabilities: { drive: false } };
  const requests = [];
  system._bodyQuery = { socketsOf(id, role) {
    requests.push([id, role]);
    const end = role.includes('bow') ? 1 : -1;
    return [{ x: end * 7, y: 1 + end, z: -end * 4, forward: [0, 0, -end] }];
  } };
  const seen = spySpawns(system);
  for (let i = 0; i < 12; i++) system._updateTumbleBodyLanguageVfx(1 / 60);
  assert.deepEqual(requests, [[2, 'rcs-bow-port'], [2, 'rcs-stern-starboard']]);
  assert.deepEqual(seen.flashes.map(p => [p.x, p.y, p.z]), [[7, 2, -4], [-7, 0, 4]]);
  state.combat.entities[3].capabilities.drive = true;
  system._updateTumbleBodyLanguageVfx(1 / 60);
  assert.deepEqual(requests.slice(2), [[3, 'rcs-bow-port'], [3, 'rcs-stern-starboard']]);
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
  assert.equal(seen.flashes.length, 2, 'first recovering frame bursts');
  assert.equal(emitTumbleTrail(system, hull, 1 / 60, helpers), true);
  assert.equal(seen.flashes.length, 2, 'second recovering frame does not burst again');
});

test('an origin jump, death and id reuse do not replay a missed turn', () => {
  const hull = makeHull(3, 0, 0);
  const { state, system, bus } = makeHarness({ hulls: [hull] });
  const seen = spySpawns(system);
  const tick = () => { state.simTime += 1 / 60; system._updateTumbleBodyLanguageVfx(1 / 60); };
  tick();
  hull.pos.x += 900;
  hull.presentation.tumble.flipAngle += Math.PI;
  tick();
  assert.equal(seen.sparks.length, 0);
  hull.alive = false;
  // Reuse before the next displayed frame, with no intervening idle draw.
  bus.emit('entity:removed', { id: hull.id });
  hull.alive = true;
  hull.occupantGeneration = 8;
  hull.presentation.tumble.flipAngle = 0;
  tick();
  assert.equal(seen.puffs.length, 2);
  assert.equal(seen.sparks.length, 0);
});

test('a cable follows the actual hull socket through half a turn without moving the physics centre', () => {
  const source = makeHull(1, 0, 0), target = makeHull(2, 70, 0);
  const { state } = makeHarness({ hulls: [source, target] });
  state.player.tether = { active: true, targetId: target.id, attachmentId: 'a' };
  state.combat.attachments = { byId: { a: { state: 'active', ownerId: source.id, targetId: target.id,
    sourceAnchorLocal: { x: 6, z: 0 }, targetAnchorLocal: { x: -7, z: 2 } } } };
  const endpoints = {};
  const pitch = t => {
    target.presentation.tumble = resolveTumbleBodyLanguage({ mode: 'tumbling', pitchAngle: t, rollAngle: 0, pitchVel: 5 });
    assert.ok(writeTetherVisualEndpoints(source, target, false, endpoints, 1, state));
  };
  pitch(0);
  assert.equal(endpoints.bx, 63);
  pitch(Math.PI / 2);
  assert.ok(Math.abs(endpoints.bx - 70) < 1e-6 && Math.abs(endpoints.by + 7) < 1e-6);
  const line = createMasslineCenterline();
  writeMasslineCenterline(line, { ...endpoints, segments: 4, dx: endpoints.bx - endpoints.ax, dz: endpoints.bz - endpoints.az });
  assert.ok(Math.abs(line.ay + line.dy + 7) < 1e-6, 'the drawn end follows the lifted socket');
  pitch(Math.PI);
  assert.equal(endpoints.bx, 77);
  assert.deepEqual(target.pos, { x: 70, z: 0 });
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
