// The presenter side of the dying hull: the kill already played its ONE beat (see
// kill-beat-timing.test.mjs); the sim's failing-hull window ramps smoke -> venting sparks ->
// fire on the real wreck (stage 4 of the one body ladder). The rupture event never starts
// an explosion.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { dyingFuseS } from '../src/combat/lifecycle.js';
import { KILL_HOLD_S } from '../src/render/feel.js';

const DT = 1 / 60;

function makeHarness() {
  const scene = new THREE.Scene();
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6, mass: 10,
  };
  const wreck = {
    id: 50, type: 'wreck', alive: true, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 }, rot: 0.4, radius: 12, mass: 16,
    data: { killedAt: 1 },
  };
  const entities = new Map([[1, player], [50, wreck]]);
  const state = {
    playerId: 1,
    mode: 'flight',
    entities,
    entityList: [player, wreck],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, projectiles: [], ships: [player] },
    simTime: 1,
    tick: 60,
    camera: { focus: { x: 0, z: 0 } },
    world: { frameOrigin: { x: 0, z: 0 } },
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: false },
      accessibility: { flashReduce: false },
    },
    render: { scene, camera: new THREE.PerspectiveCamera(), viewport: { height: 720 }, interpolationAlpha: 1 },
    player: {
      heatZone: { active: false, center: { x: 0, z: 0 }, radius: 0, level: 0, untilS: 0, clearAfterS: 0 },
      nav: { autopilot: { active: false, target: null }, waypoint: null },
      tether: { phase: 'idle', targetId: null, active: false },
      masslineTelemetry: { payloadReleaseGhost: null },
    },
    lawSecurity: { customsWeir: null },
    fields: { active: [] },
    combat: { entities: {}, statusNextPendingSeq: 0 },
  };
  const bus = createBus();
  const system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  const queued = [];
  const original = system._queueExplosion.bind(system);
  system._queueExplosion = (p, classId, radius, cause) => {
    queued.push({ p, classId, radius, cause, at: state.simTime });
    return original(p, classId, radius, cause);
  };
  return { system, state, bus, wreck, queued, scene };
}

const KILL = Object.freeze({
  id: 9, type: 'ship', alive: false, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 }, rot: 0.4, radius: 12, mass: 16,
  presentation: Object.freeze({
    cause: 'gun', position: Object.freeze({ x: 100, z: 40 }), direction: Object.freeze({ x: 1, z: 0 }),
    targetVelocity: Object.freeze({ x: 60, y: 0, z: 0 }),
  }),
});

function schedule(system) {
  system._fireKillBeat(KILL, 'small', 10, 'gun');
}

test('the kill explodes once on its own event; the dying hull window and rupture add no second explosion', () => {
  const { system, state, bus, wreck, queued } = makeHarness();
  schedule(system);
  // bc15703227 holds a craft kill's last drawn hull for KILL_HOLD_S, then one breakup.
  assert.equal(queued.length, 0, 'small hull: the drawn hull holds on the kill frame');
  state.simTime = 1 + KILL_HOLD_S - 0.005; system.update(DT);
  assert.equal(queued.length, 0, 'small hull: nothing explodes before the hold ends');
  state.simTime = 1 + KILL_HOLD_S; system.update(DT);
  assert.equal(queued.length, 1, 'small hull: the explosion starts when the hold ends');
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 2.0, windowS: 1.0, tier: 'medium',
    mass: 16, radius: 12, cause: 'gun', pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 }, direction: { x: 1, z: 0 },
  });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 1, 'the smoke trail follows the real wreck');
  state.simTime = 2.0;
  bus.emit('dyingHull:ruptured', {
    wreckId: wreck.id, victimId: KILL.id, tier: 'medium', cause: 'gun', pos: { x: 220, z: 55 }, vel: { x: 60, z: 0 },
    direction: { x: 1, z: 0 }, mass: 16, radius: 12,
  });
  bus.flush?.();
  assert.equal(queued.length, 1, 'rupture starts no explosion');
  assert.equal(system._dyingHulls.length, 0, 'the trail retires with the hull');
  state.simTime = 5;
  system.update(DT);
  assert.equal(queued.length, 1);
});

test('lost (teardown / early destruction) retires the trail', () => {
  const { system, bus, wreck } = makeHarness();
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 2.5, windowS: 1.5, tier: 'heavy',
    mass: 120, radius: 20, pos: { x: 100, z: 40 }, vel: { x: 0, z: 0 },
  });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 1);
  bus.emit('dyingHull:lost', { wreckId: wreck.id, victimId: KILL.id, markerId: 'm', reason: 'sector:exit' });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 0);
});

test('the trail emits smoke while the hull fails, stops when the body is gone, and honours reduced motion', () => {
  const { system, state, bus, wreck } = makeHarness();
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 2.0, windowS: 1.0, tier: 'medium',
    mass: 40, radius: 12, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 },
  });
  bus.flush?.();
  let smoke = 0;
  const realEmit = system._emitDamageSmoke.bind(system);
  system._emitDamageSmoke = (e, frac, dt) => { smoke++; assert.ok(frac < 0.4, 'always in the wounded band'); return realEmit(e, frac, dt); };
  for (let i = 0; i < 40; i++) { state.simTime = 1 + i * DT; system.update(DT); }
  assert.ok(smoke >= 8, `smoke follows the failing hull (${smoke})`);
  const full = smoke;
  // reduced motion: the cue stays (location + state) but sparser
  const r = makeHarness();
  r.state.settings.video.motionReduce = true;
  r.bus.emit('dyingHull:begin', {
    wreckId: r.wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 2.0, windowS: 1.0, tier: 'medium',
    mass: 40, radius: 12, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 },
  });
  r.bus.flush?.();
  let reducedSmoke = 0;
  r.system._emitDamageSmoke = () => { reducedSmoke++; };
  for (let i = 0; i < 40; i++) { r.state.simTime = 1 + i * DT; r.system.update(DT); }
  assert.ok(reducedSmoke > 0 && reducedSmoke < full, `reduced motion keeps the cue but sparser (${reducedSmoke} < ${full})`);
  // the body is destroyed: the trail drops itself without touching a dead reference
  wreck.alive = false;
  state.entities.delete(wreck.id);
  state.simTime = 1.9;
  system.update(DT);
  assert.equal(system._dyingHulls.length, 0);
});

test('the dying ramp: smoke from t0, sparks from 35% of the window, fire from 65%, rising to the rupture', () => {
  const { system, state, bus, wreck } = makeHarness();
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 3.0, windowS: 2.0, tier: 'medium',
    mass: 40, radius: 12, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 },
  });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 1);
  // Observe the live recipe decisions; the smoke seam itself stays real.
  let smoke = 0;
  let sparks = 0;
  const fires = [];
  const realSmoke = system._emitDamageSmoke.bind(system);
  system._emitDamageSmoke = (e, frac, dt) => { if (e.id === wreck.id) smoke += 1; return realSmoke(e, frac, dt); };
  system._emitDyingSputter = () => { sparks += 1; };
  const realSprite = system._spawnSprite.bind(system);
  system._spawnSprite = (kind, x, y, z, life, w, h, alpha, rot, color, ...rest) => {
    // Dying fire licks ride at y=-0.42 on the hull seam; ambient wreck wisps (a separate
    // pre-existing cue) ride higher, so they never count as ramp fire.
    if (kind === 4 && Math.abs(y + 0.42) < 0.01 && Math.hypot(x - wreck.pos.x, z - wreck.pos.z) < wreck.radius * 3) {
      fires.push({ t: state.simTime, h, color });
    }
    return realSprite(kind, x, y, z, life, w, h, alpha, rot, color, ...rest);
  };
  const drive = (fromFrame, toFrame) => {
    for (let i = fromFrame; i <= toFrame; i++) { state.simTime = 1 + i * DT; system.update(DT); }
  };
  // 0–33% of the 2 s window: smoke only.
  drive(0, 40);
  assert.ok(smoke > 0, `smoke from t0 (${smoke})`);
  assert.equal(sparks, 0, 'no venting sparks before 35% of the window');
  assert.equal(fires.length, 0, 'no fire before 65% of the window');
  // 35–60%: sparks vent, still no fire.
  drive(41, 72);
  assert.ok(sparks > 0, `sparks vent from 35% (${sparks})`);
  assert.equal(fires.length, 0, 'still no fire before 65% of the window');
  // 65% to the rupture: fire joins and rises (bigger licks, whitening near the end).
  drive(73, 116);
  assert.ok(fires.length > 0, `fire from 65% (${fires.length})`);
  assert.ok(fires[fires.length - 1].h > fires[0].h, `fire grows toward the rupture (${fires[0].h} -> ${fires[fires.length - 1].h})`);
  assert.ok(fires.some((f) => f.color === '#fff0bd' && f.t > 2.7), 'the late licks whiten as the hull lets go');
  assert.equal(system._dyingHulls.length, 1, 'the trail is still live until the rupture event lands');
});

test('at most six dying hulls are staged; the rest keep smoke only', () => {
  const { system, state, bus, wreck } = makeHarness();
  const wrecks = [wreck];
  for (let k = 0; k < 7; k++) {
    const w = {
      id: 60 + k, type: 'wreck', alive: true, pos: { x: 300 + k * 200, z: 40 }, vel: { x: 0, z: 0 },
      rot: 0.4, radius: 12, mass: 40, data: { killedAt: 1 },
    };
    wrecks.push(w);
    state.entities.set(w.id, w);
    state.entityList.push(w);
  }
  for (const w of wrecks) {
    bus.emit('dyingHull:begin', {
      wreckId: w.id, victimId: KILL.id, markerId: `m${w.id}`, killedAt: 1, ruptureAt: 3.0, windowS: 2.0, tier: 'medium',
      mass: 40, radius: 12, pos: { x: w.pos.x, z: w.pos.z }, vel: { x: 0, z: 0 },
    });
  }
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 8, 'all eight trails are tracked');
  const smokeById = new Map();
  const sparkById = new Map();
  const fireById = new Map();
  const realSmoke = system._emitDamageSmoke.bind(system);
  system._emitDamageSmoke = (e, frac, dt) => { smokeById.set(e.id, (smokeById.get(e.id) || 0) + 1); return realSmoke(e, frac, dt); };
  system._emitDyingSputter = (w) => { sparkById.set(w.id, (sparkById.get(w.id) || 0) + 1); };
  const realSprite = system._spawnSprite.bind(system);
  system._spawnSprite = (kind, x, y, z, life, wI, h, alpha, rot, color, ...rest) => {
    if (kind === 4 && Math.abs(y + 0.42) < 0.01) {
      let best = null; let bestD = 60;
      for (const w of wrecks) { const d = Math.hypot(x - w.pos.x, z - w.pos.z); if (d < bestD) { bestD = d; best = w; } }
      if (best) fireById.set(best.id, (fireById.get(best.id) || 0) + 1);
    }
    return realSprite(kind, x, y, z, life, wI, h, alpha, rot, color, ...rest);
  };
  // Straight through the spark and fire thresholds (35% at t=1.7, 65% at t=2.3).
  for (let i = 0; i <= 116; i++) { state.simTime = 1 + i * DT; system.update(DT); }
  for (const w of wrecks) assert.ok((smokeById.get(w.id) || 0) > 0, `hull ${w.id} keeps its smoke`);
  for (const w of wrecks.slice(0, 6)) {
    assert.ok((sparkById.get(w.id) || 0) > 0, `staged hull ${w.id} vents sparks`);
    assert.ok((fireById.get(w.id) || 0) > 0, `staged hull ${w.id} licks fire`);
  }
  for (const w of wrecks.slice(6)) {
    assert.equal(sparkById.get(w.id) || 0, 0, `hull ${w.id} past the staged cap vents no sparks`);
    assert.equal(fireById.get(w.id) || 0, 0, `hull ${w.id} past the staged cap catches no fire`);
  }
});

test('small (light) hulls are untouched by the dying trail', () => {
  const { system, state, bus, wreck } = makeHarness();
  let smoke = 0;
  const realSmoke = system._emitDamageSmoke.bind(system);
  system._emitDamageSmoke = (e, frac, dt) => { smoke += 1; return realSmoke(e, frac, dt); };
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm', killedAt: 1, ruptureAt: 1.55, windowS: 0.55, tier: 'light',
    mass: 16, radius: 12, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 },
  });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 0, 'a light hull starts no staged trail');
  for (let i = 0; i <= 40; i++) { state.simTime = 1 + i * DT; system.update(DT); }
  assert.equal(smoke, 0, 'and emits no dying smoke');
  // The gate is tier-scoped: a medium hull on the same wreck still trails.
  bus.emit('dyingHull:begin', {
    wreckId: wreck.id, victimId: KILL.id, markerId: 'm2', killedAt: 2, ruptureAt: 4.0, windowS: 2.0, tier: 'medium',
    mass: 40, radius: 12, pos: { x: 100, z: 40 }, vel: { x: 60, z: 0 },
  });
  bus.flush?.();
  assert.equal(system._dyingHulls.length, 1, 'a medium hull still starts its trail');
});

test('audio fuse follows the dying record and falls back to the fixed 0.4 s', () => {
  const state = {
    simTime: 10,
    dyingHullRuntime: { byWreckId: { 7: { wreckId: 7, victimId: 3, ruptureAt: 11.2, ruptured: false } } },
  };
  assert.ok(Math.abs(dyingFuseS(state, 3, 0.4) - 1.2) < 1e-9, 'the boom waits for the rupture');
  assert.equal(dyingFuseS(state, 99, 0.4), 0.4, 'a kill with no dying successor keeps the fixed fuse');
  assert.equal(dyingFuseS({ simTime: 10 }, 3, 0.4), 0.4, 'no runtime at all is safe');
  state.dyingHullRuntime.byWreckId[7].ruptureAt = 10.1;
  assert.equal(dyingFuseS(state, 3, 0.4), 0.4, 'never earlier than the fixed fuse');
  state.dyingHullRuntime.byWreckId[7].ruptureAt = 400;
  assert.ok(dyingFuseS(state, 3, 0.4) <= 3.5, 'bounded');
});
