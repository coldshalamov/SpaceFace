import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { observeBridgeTraffic, projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { pl66RedBarrels, PL66_TUNING } from '../src/systems/plants/pl66RedBarrels.js';
import { pl67TheGong, PL67_TUNING } from '../src/systems/plants/pl67TheGong.js';
import { PL68_SNAPPED_EVENT } from '../src/systems/plants/pl68Leftovers.js';
import { rungPlant } from '../src/systems/plants/rungPlant.js';
import { vfx } from '../src/render/vfx.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';

function room(t, settings = {}) {
  const worker = createBus(), main = createBus(), wire = [];
  const state = { simTime: 3, tick: 180, playerId: 7, entities: new Map(), entityList: [],
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', arenaId: 'helios_core', wave: 1, seed: 3 },
    render: { meshes: new Map() }, settings };
  const helpers = { spawnEntity(spec) {
    const body = { ...spec, id: 100 + state.entityList.length, alive: true };
    state.entityList.push(body);
    state.entities.set(body.id, body);
    return body;
  } };
  ensureFoundryHall(state);
  const plants = [pl66RedBarrels, pl67TheGong, rungPlant].map(plant => Object.create(plant));
  for (const plant of plants) {
    plant.init({ state, helpers, bus: worker });
    plant.update(1 / 60, state);
  }
  const gong = state.entityList.find(e => e.data?.isTheGong);
  const barrels = state.entityList.filter(e => e.data?.volatileBarrel);
  gong.pos = { x: 11000, z: 20700 };
  barrels.forEach((b, i) => { b.pos = { x: 10000 + [0, 86, 400][i], z: 20000 }; });
  const striker = helpers.spawnEntity({ type: 'wreck', data: { thrownBy: state.playerId },
    pos: { x: gong.pos.x + 30, z: gong.pos.z }, vel: { x: -47, z: 0 }, radius: 13 });
  const hits = [], sprites = [], lights = [];
  state.render.meshes.set(gong.id, { userData: { onGongStrike: p => hits.push(p) } });
  const scene = new THREE.Scene(), pool = createGpuParticlePool(scene, { fragments: true });
  const actor = Object.assign(Object.create(vfx), {
    bus: main, _subs: [], state, _scene: scene, _leanEffects: pool, _trailStreakColor: new THREE.Color(),
    _explosions: new PhasedExplosionLifecycle({ capacity: 4 }), _spawnLocalXZ: {},
    _toLocalXZ: (x, z, out) => Object.assign(out, { x: x - 10000, z: z - 20000 }),
    _spawnSprite: (...args) => sprites.push(args), _flashSize: size => size,
    _eventLight: (...args) => lights.push(args),
  });
  actor._subscribe();
  const off = observeBridgeTraffic(worker, {
    source: 'worker', state, suppressedTypes: new Map(), incarnation: 1,
  }, ({ type, payload }) => {
    if (!type.startsWith('plants:')) return;
    const result = projectBridgeEvent(type, payload);
    assert.ok(!result.dropped);
    wire.push([type, structuredClone(result.flat)]);
  });
  t.after(() => {
    off();
    for (const unsubscribe of actor._subs) unsubscribe();
    for (const plant of plants) plant.destroy();
    pool.dispose();
  });
  return { state, worker, actor, barrels, gong, striker, lights, pool, sprites, hits,
    fronts: () => sprites.filter(([kind]) => kind === 5),
    hit: (aId, bId, preSolveClosingSpeed = 48) => worker.emit('physics:impact', { aId, bId, preSolveClosingSpeed }),
    kill: () => worker.emit('entity:killed', { id: 824, cause: 'ship_collision', pos: { ...gong.pos } }),
    step: dt => {
      state.simTime += dt;
      plants[0].update(dt, state);
      for (const [type, payload] of wire.splice(0)) main.emit(type, payload);
      actor._explosions.update(dt, (phase, entry) => actor._emitExplosionPhase(phase, entry));
    },
  };
}

test('a snap reaches the mounted jaw across the worker bridge and ignores reused ids', t => {
  const r = room(t);
  const hits = [];
  r.state.entities.set(580, { id: 580, data: { pl68IronMawJaw: true } });
  r.state.render.meshes.set(580, { userData: { onJawSnap: count => hits.push(count) } });
  r.worker.emit(PL68_SNAPPED_EVENT, { jawId: 580, targetId: 17, snap: 1, t: 3 });
  r.step(.02);
  r.worker.emit(PL68_SNAPPED_EVENT, { jawId: 580, targetId: 19, snap: 2, t: 6 });
  r.state.entities.set(580, { id: 580, data: { isJanitorBot: true } });
  r.step(.02);
  assert.deepEqual(hits, [1]);
});

test('a real barrel retires before its burn, then the next tank bursts at its own location', t => {
  const r = room(t);
  const [first, sister, far] = r.barrels;
  r.hit(first.id, 7, 4);
  r.step(.01);
  assert.equal(r.sprites.length, 0);
  r.hit(first.id, 7);
  r.state.entities.set(first.id, { id: first.id, pos: { x: -10, z: -10 } });
  r.step(.01);
  assert.equal(first.alive, false);
  assert.equal(r.actor._explosions.activeCount, 1);
  assert.equal(r.lights[0][1], 'explosion');
  assert.deepEqual(r.fronts().map(s => [s[1], s[3], s[6]]), [[10000, 20000, PL66_TUNING.blastRadiusWu * 2]]);
  const metal = r.pool.families.metal;
  assert.ok(metal.spawned > 6, 'enamel and hot edges occupy the existing lit pool');
  assert.ok(Math.hypot(metal.data[0], metal.data[2]) < first.radius, 'fragments use render-local positions');
  assert.ok(metal.data[16] > metal.data[17] * 5);
  const n = GPU_PARTICLE_RECORD_STRIDE;
  assert.ok(metal.data[4] * metal.data[n + 4] + metal.data[6] * metal.data[n + 6] < 0);
  r.step(.09);
  assert.equal(r.fronts().length, 1);
  r.step(.03);
  assert.equal(sister.alive, false);
  assert.equal(far.alive, true);
  assert.deepEqual(r.fronts().map(s => s[1]), [10000, 10086]);
  assert.equal(r.sprites.filter(s => s[0] === 0).length, 1, 'chain burn skips a second white flash');
  r.step(2);
  assert.equal(r.actor._explosions.activeCount, 0);
});

test('the burn stays on the fallen drum after the worker retires it and the id is reused', t => {
  const r = room(t);
  const [tank, sister] = r.barrels;
  sister.pos.x += 700;
  const y = -18.4;
  tank.pos.y = y;
  tank.rot = Math.PI / 2;
  tank.radius = 6;
  r.hit(tank.id, 7);
  r.state.entities.set(tank.id, { ...tank, alive: true, pos: { ...tank.pos, y: 0 }, rot: 0, radius: 26 });
  r.step(.01);
  const burn = r.actor._explosions.entries.find(e => e.active);
  assert.deepEqual([burn.y, burn.rot, burn.radius], [y, Math.PI / 2, 6]);
  const [front] = r.fronts();
  assert.equal(front[2], y + .7);
  const jet = r.sprites.find(s => s[0] === 4 && s[12] === 2.6);
  assert.ok(Math.abs(jet[10]) > 24 && Math.abs(jet[11]) < 1e-6, 'rotated valve vents along X');
  assert.ok(r.lights[0][2].height > y && r.lights[0][2].height < y + burn.radius);
  r.step(.3);
  assert.ok(r.sprites.some(s => s[0] === 2), 'residual fuel smoke has started');
  assert.ok(r.sprites.every(s => Math.abs(s[2] - y) < 2), 'flash, flames, wave and smoke stay together');
  const metal = r.pool.families.metal;
  assert.ok(metal.spawned > 6, 'enamel shells and both beats of hot metal');
  for (let i = 0; i < metal.spawned; i++) {
    const h = metal.data[i * GPU_PARTICLE_RECORD_STRIDE + 1];
    assert.ok(h >= y && h < y + 1, 'a hot fragment started off the drum');
  }
  r.step(1);
  const next = r.actor._explosions.start({ x: 0, z: 10, radius: 7, classId: 'small', materialId: 'fuel' });
  assert.equal(next.y, 0, 'reusing the burn slot for a planar event clears its old floor height');
});

test('only a thrown strike radiates from the mounted plate, the crowd receipt lights the lamps', t => {
  const r = room(t);
  r.hit(r.gong.id, 7);
  r.step(.01);
  assert.equal(r.hits.length, 0);
  r.hit(r.striker.id, r.gong.id);
  r.hit(r.striker.id, r.gong.id);
  r.kill();
  r.step(.01);
  assert.deepEqual(r.hits.map(h => h.lampsOnly), [false, true]);
  assert.deepEqual([r.hits[0].dirX, r.hits[0].dirZ], [1, 0]);
  assert.deepEqual(r.fronts().map(s => [s[1], s[3], s[6]]), [[11000, 20700, PL67_TUNING.stunRadiusWu * 2]]);
  assert.equal(r.lights.length, 1);
  assert.ok(r.lights[0][0].x > r.gong.pos.x && r.lights[0][0].x < r.gong.pos.x + r.gong.radius);
  assert.equal(r.pool.families.streak.spawned, 8);
  assert.equal(r.actor._explosions.activeCount, 0);
});

test('reduced motion and flashes preserve the source and hardware without a screen sweep', t => {
  const r = room(t, { video: { motionReduce: true }, accessibility: { flashReduce: true } });
  r.hit(r.striker.id, r.gong.id);
  r.hit(r.barrels[0].id, 7);
  r.step(.01);
  assert.equal(r.hits[0].reducedMotion, true);
  assert.equal(r.hits[0].reducedFlash, true);
  assert.equal(r.fronts().length, 0);
  assert.equal(r.pool.families.streak.spawned, 0);
  assert.ok(r.pool.families.metal.spawned > 0);
  assert.equal(r.sprites.filter(s => s[0] === 0).length, 1, 'only the local reduced gong contact remains');
});

test('a nearby kill alone lights the lamps and a retired striker lands on the central boss', t => {
  const r = room(t, { video: { flashReduce: true } });
  r.kill();
  r.step(.01);
  assert.deepEqual(r.hits.map(h => h.lampsOnly), [true]);
  assert.equal(r.sprites.length + r.lights.length, 0);
  r.hit(r.gong.id, r.striker.id);
  r.state.entities.delete(r.striker.id);
  r.step(.01);
  assert.deepEqual(r.lights[0][0], r.gong.pos);
  assert.equal(r.fronts().length, 1);
  assert.ok(r.fronts()[0][7] <= .2);
  assert.equal(r.pool.families.streak.spawned, 0);
});
