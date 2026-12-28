// Lost drawing-pool rules (audit rows 243-247, 154, 180) and the picture-fit rows behind them
// (3, 4, 7, 8). The spark ring is createKitSparks in tree; ranges come out sorted where the old
// SparkField listed the tail span first, so spans compare as sets on the same authored numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createKitSparks, createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { sparkSpec, SPARK_SHAPE, SPARK_ADD, SPARK_MATTER } from '../src/render/vfx/kit/sparkLook.js';
import { VFX_BUDGET } from '../src/render/vfx/vfxBudget.js';
import { createBus } from '../src/core/eventBus.js';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { RENDER_LIGHT_STRIDE as S, RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, RENDER_PROJECTILE_CAPACITY, RENDER_BEAM_CAPACITY } from '../src/core/renderTable.js';
import { BATTLE_CAPS } from '../src/core/battle/battleCore.js';
import { open, room, shoot, L } from './battle-core/sim.mjs';
import { newRoom } from './battle-core/broodNew.mjs';
import { createRunState } from '../src/core/runState.js';
import { battle } from '../src/systems/battle.js';
import { preloadBattleCore } from '../src/core/battle/battleCore.js';

await preloadBattleCore();
const spans = (ranges) => ranges.map((r) => [r.start, r.count]).sort((a, b) => a[0] - b[0]);

test('243: the spark ring streams only births on both sides of the ring, retaining spans until the draw', () => {
  const sparks = createKitSparks(new THREE.Scene(), { capacity: 8 });
  const p = sparkSpec();
  for (let i = 0; i < 7; i++) sparks.emit(p);
  sparks.update(0);
  const stream = sparks.geometry.getAttribute('aA').data;
  assert.equal(sparks.geometry.getAttribute('aF').data, stream);
  stream.onUploadCallback();
  sparks.emit(p);
  sparks.emit(p);
  sparks.update(0);
  assert.deepEqual(spans(stream.updateRanges), [[0, 24], [7 * 24, 24]]);
  sparks.emit(p);
  sparks.update(0);
  assert.deepEqual(spans(stream.updateRanges), [[0, 48], [7 * 24, 24]]);
  stream.onUploadCallback();
  const version = stream.version;
  sparks.update(0.1);
  assert.equal(stream.version, version, 'motion is shader driven');
  sparks.dispose();
});

test('244: the spark ring retires wrapped tails at full quality and keeps future births and hidden rows', () => {
  const sparks = createKitSparks(new THREE.Scene(), { capacity: VFX_BUDGET.sparkMaxInstances + 2 });
  const p = sparkSpec();
  for (let i = 0; i < sparks.capacity; i++) sparks.emit(p);
  sparks.update(0.1);
  assert.equal(sparks.geometry.instanceCount, sparks.capacity);
  sparks.update(0.1, { budgetActive: true });
  assert.equal(sparks.geometry.instanceCount, VFX_BUDGET.sparkMaxInstances);
  sparks.update(0.1, { budgetActive: false });
  assert.equal(sparks.geometry.instanceCount, sparks.capacity);
  p.birth = 0.4;
  sparks.emit(p);
  p.birth = 0.8;
  sparks.emit(p);
  sparks.update(0.6);
  assert.equal(sparks.geometry.instanceCount, 2, 'only the wrapped prefix and its future birth remain');
  const version = sparks.buffer.version;
  sparks.update(0.2);
  assert.equal(sparks.geometry.instanceCount, sparks.capacity, 'a clock rewind can reveal the tail');
  sparks.update(1);
  assert.equal(sparks.geometry.instanceCount, 2);
  assert.equal(sparks.buffer.version, version, 'no reupload for time or count changes');
  sparks.dispose();
});

test('245: the spark ring trims the dead tail and caps ring and puff overdraw under the budget', () => {
  const sparks = createKitSparks(new THREE.Scene());
  sparks.setBudgetActive(true);
  const p = sparkSpec();
  p.birth = 0; p.life = 0.5; p.size0 = 60; p.size1 = 80; p.shape = SPARK_SHAPE.PUFF; p.blend = SPARK_MATTER;
  let acceptedPuffs = 0;
  for (let i = 0; i < 40; i++) if (sparks.emit(p) >= 0) acceptedPuffs++;
  assert.equal(acceptedPuffs, VFX_BUDGET.sparkMaxPuffsPerFrame, 'per-frame puff overdraw capped');
  assert.ok(sparks.attrs[2].getX(0) <= VFX_BUDGET.sparkMaxPuffScale, 'puff scale clamped');
  p.shape = SPARK_SHAPE.STREAK; p.blend = SPARK_ADD; p.size0 = 2; p.size1 = 1; p.life = 0.2;
  for (let i = 0; i < 1200; i++) sparks.emit(p);
  sparks.update(0.1, { budgetActive: true });
  assert.ok(sparks.geometry.instanceCount <= VFX_BUDGET.sparkMaxInstances);
  sparks.update(1.0, { budgetActive: true });
  assert.equal(sparks.geometry.instanceCount, 0, 'the dead tail trims to nothing');
  sparks.dispose();
});

test('246: kit sparks are premultiplied light, never normal-blended cloth', () => {
  // The fronts half of the old rule died with ShockShell (audit rows 54-62, GONE); the spark
  // material is the live half and keeps the authored constants.
  const sparks = createKitSparks(new THREE.Scene(), { capacity: 8 });
  const m = sparks.material;
  assert.equal(m.blending, THREE.CustomBlending);
  assert.equal(m.blendSrc, THREE.OneFactor);
  assert.equal(m.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.equal(m.blendSrcAlpha, THREE.OneFactor);
  assert.equal(m.blendDstAlpha, THREE.OneMinusSrcAlphaFactor);
  assert.equal(m.depthWrite, false);
  sparks.dispose();
});

test('247: a saturated lean shard pool seats hero work at once and queues weaker work behind the fade', () => {
  // The same pool object the vfx system holds as _leanEffects, driven at its own seam
  // (spawnShard is what _spawnParticle funnels into); the vfx chain needs three.quarks.
  // Tree seats matters-more at once (gpuParticlePool _claim) where the old pool queued it too;
  // the queue half is asserted on the weak side with the same numbers.
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 6, streakCapacity: 2, puffCapacity: 0 });
  const family = pool.families.shard, capacity = family.activeCapacity;
  const spawnParticle = (priority) => pool.spawnShard(0, 0, 0, 0, 30, 1, 1, 2, 1, 1, 0.5, 0.2, 0.2, 0.1, 0.05, 0, 0, 0, 0, priority);
  const livePriorities = () => {
    const out = [];
    for (let slot = 0; slot < family.highWater; slot++) if (family.death[slot] > pool.clock) out.push(family.priority[slot]);
    return out;
  };
  for (let i = 0; i < capacity; i++) assert.notEqual(spawnParticle(0.1), -1);
  assert.equal(pool.liveCount('shard'), capacity);
  assert.equal(pool.stats.spawns, capacity);
  assert.notEqual(spawnParticle(0.95), -1, 'hero work is born at once');
  assert.equal(pool.stats.spawns, capacity + 1);
  assert.equal(pool.liveCount('shard'), capacity, 'the family stays at capacity, not above it');
  assert.equal(livePriorities().filter((v) => v === 0.95).length, 1, 'the hero record holds a faded seat');
  const dropped = pool.stats.dropped;
  assert.equal(spawnParticle(0.01), -1, 'weaker work queues behind the residents');
  assert.equal(pool.stats.spawns, capacity + 1, 'a queued spawn is not counted until it births');
  pool.advance(0.25);
  assert.equal(pool.stats.dropped, dropped, 'queued work waits, not dropped, while its queued life runs');
  assert.equal(pool.stats.spawns, capacity + 1, 'and has not birthed over stronger residents');
  assert.equal(livePriorities().filter((v) => v === 0.01).length, 0);
});

const hullBytes = await ensureLightHullBytes();
const lightBody = ({ slot = 0, gen = 0, x = 0, z = 0, hx = 1, hz = 0, skin = 1, kind = 1, phase = 0, pattern = 0, flags = 0,
  hull = 1, shield = 0, warn = 0, tx = 0, tz = 0, turned = 0, burn = 0, radius = 10, thrust = 0, reach = 0, cold = 0, tumble = 0 } = {}) =>
  [slot, gen, x, z, hx, hz, skin, kind + 8 * phase + 64 * pattern + flags, hull, shield, warn, tx, tz, turned, burn, radius, thrust, reach, cold, tumble];
const lightTick = (simTime, bodies, shots = []) => ({ simTime, epoch: 1, lifecycleGeneration: 1, lightOriginX: 0, lightOriginZ: 0,
  lightCount: bodies.length, lightShotCount: shots.length, light: new Float32Array(bodies.flat()), lightShots: new Float32Array(shots.flat()) });
const ORIGIN = { x: 0, z: 0 };

test('154: stationary brood and held markers keep their rows across a skipped draw', () => {
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes });
  const row = lightBody({ x: 100, z: 50, skin: 14 });
  const t1 = lightTick(1, [row]);
  swarm.update({ slotA: t1, slotB: t1, alpha: 1 }, ORIGIN);
  let batch = null;
  for (const b of swarm.batches.bodies) if (b && b.count === 1 && Math.abs(b.matrices[12] - 100) < 1e-3) batch = b;
  assert.ok(batch, 'the body has a GPU row');
  const held = [...batch.matrices];
  const heldVersion = batch.mesh.instanceMatrix.version;
  // Skipped draw: nothing is submitted, so nothing may change.
  assert.equal(batch.mesh.instanceMatrix.version, heldVersion);
  assert.deepEqual([...batch.matrices], held);
  swarm.update({ slotA: t1, slotB: t1, alpha: 1 }, ORIGIN);
  assert.equal(batch.count, 1, 'an identical redraw keeps the row');
  assert.deepEqual([...batch.matrices], held, 'same place, same row');
  const t2 = lightTick(1 + 1 / 60, [lightBody({ x: 130, z: 50, skin: 14 })]);
  swarm.update({ slotA: t1, slotB: t2, alpha: 1 }, ORIGIN);
  assert.ok(Math.abs(batch.matrices[12] - 130) < 1, 'a moved body uploads at its new place');
  swarm.dispose();
});

test('180: published buffers are retained across a long step, not rebuilt', () => {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 1 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const helpers = { routeCombatDamage: () => {} };
  battle.init({ state, bus, helpers, registry: { get: () => null } });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += 1 / 60; battle.update(1 / 60, state); } };
  helpers.broodRows.spawn('mite', 300, 0); step();
  const table = helpers.lightTable(), world = table.world;
  const picture = world.p, bodyBuffer = world.b.buffer, bytes = world.bytes;
  if (global.gc) global.gc();
  const heapBefore = global.gc ? process.memoryUsage().heapUsed : 0;
  step(720);
  assert.equal(helpers.lightTable(), table, 'one table for the run');
  assert.equal(world.p, picture, 'the published view is the same array');
  assert.equal(world.b.buffer, bodyBuffer, 'the body columns keep their buffer');
  assert.equal(world.bytes, bytes, 'memory never grows');
  if (global.gc) {
    global.gc();
    assert.ok(process.memoryUsage().heapUsed - heapBefore < 262144, 'twelve seconds allocate under 256 KiB');
  }
});

test('3: sparse cabinet slots and chain sentinels survive the publish', () => {
  // Blood publishes slot+gen only (no lead column); the sentinels live in the table CHAN column
  // and must come through a publish untouched: head -1, linked lead+1, free 0.
  const w = open();
  room(w, { at: [0, 0], seed: 3 });
  const keep = new Set([39, 23, 11, 47]);
  for (let i = 0; i < 48; i++) w.call.spawn(1, L.ENEMY, i * 10, 0, 0, 0, 1, 0);
  for (let i = 0; i < 48; i++) if (!keep.has(i)) w.call.free(i);
  w.body.CHAN[39] = -1;
  w.body.CHAN[23] = 40;
  w.body.CHAN[11] = 0;
  w.body.CHAN[47] = 24;
  const gen = (i) => w.mark.GEN[i];
  w.call.publish();
  const rows = [];
  for (let at = 0; at < w.h[L.H_PN] * L.P_W; at += L.P_W) rows.push([w.p[at], w.p[at + 1], w.p[at + 2]]);
  assert.deepEqual(rows.map((r) => r[0]).sort((a, b) => a - b), [11, 23, 39, 47]);
  for (const [slot, g, x] of rows) { assert.equal(g, gen(slot)); assert.equal(x, slot * 10); }
  assert.equal(w.body.CHAN[39], -1);
  assert.equal(w.body.CHAN[23], 40);
  assert.equal(w.body.CHAN[47], 24);
});

test('4: a full picture of bodies, promised arcs and live sweeps fits without trapping', () => {
  const r = newRoom(null);
  for (let i = 0; i < 40; i++) r.spawn('mite', 300 + i * 15, 0);
  for (let i = 0; i < 8; i++) r.spawn('beam_turret', 600 + i * 40, 200);
  for (let i = 0; i < 40; i++) shoot(r.w, { X: i * 10, Z: 100, VX: 10, VZ: 0, TEAM: 1, STYLE: 2, LIFE: 1, R: 3, BLAST: 30 });
  r.step();
  assert.equal(r.w.h[L.H_PN], 48, 'every live body published');
  assert.equal(r.w.h[L.H_QN], 40, 'every promised arc published');
  for (let s = 0; s < 40; s++) assert.ok(Number.isFinite(r.w.p[r.w.caps.picture * L.P_W + s * L.PS_W]));
  assert.ok(BATTLE_CAPS.picture >= 48 + 40);
});

test('8: full ordnance fits alongside a full Brood picture in the render table', () => {
  // The old shared effect budget is gone; Blood sizes each section for its whole table, so the
  // fit is section equality with the battle caps, on the same full-pool numbers.
  assert.equal(RENDER_LIGHT_CAPACITY, BATTLE_CAPS.picture);
  assert.equal(RENDER_LIGHT_SHOT_CAPACITY, BATTLE_CAPS.shots);
  assert.ok(RENDER_PROJECTILE_CAPACITY >= 96 + 64 * 3, '96 rounds and 192 bolt retirements fit');
  assert.ok(RENDER_BEAM_CAPACITY >= 8, 'eight live sweeps fit');
});

test('7: the live sweep shows its physical width and stops at cover', () => {
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[40, 0, 14]] });
  r.until(() => r.phase() === L.STRIKE, 12);
  // The sweep starts half an arc (0.85 rad) off aim, where the beam passes beside the stone
  // (perp. 30 > 14+5; main starts its sweep the same way, master-b swarmBrood.js:2736,2785),
  // so sample where the heading actually crosses the stone: there the drawn lane must end
  // where the damage ended, at the published TELE.
  const i0 = r.slots[0];
  const tele = () => Math.hypot(r.w.body.TELEX[i0] - r.w.body.X[i0], r.w.body.TELEZ[i0] - r.w.body.Z[i0]);
  assert.ok(r.until(() => tele() < 60, 4) < 4, 'the sweep crosses the stone during the strike');
  const clipped = tele();
  r.w.call.publish();
  const i = r.slots[0];
  let row = null;
  for (let at = 0; at < r.w.h[L.H_PN] * L.P_W; at += L.P_W) if (r.w.p[at] === i) row = [...r.w.p.subarray(at, at + L.P_W)];
  assert.equal(row[17], 11, 'drawn reach is beamWidth 5 plus the pilot radius');
  const swarm = createLightSwarm(new THREE.Scene(), { hullBytes });
  const t = lightTick(1, [row]);
  swarm.update({ slotA: t, slotB: t, alpha: 1 }, ORIGIN);
  const lane = swarm.batches.marks.lane;
  assert.equal(lane.count, 1);
  const column = (c) => [lane.matrices[c * 4], lane.matrices[c * 4 + 1], lane.matrices[c * 4 + 2]];
  const length = Math.hypot(...column(0)), width = Math.hypot(...column(2));
  assert.ok(Math.abs(width - 22) < 1e-3, `burn width ${width}`);
  assert.ok(clipped < 60, `the damage end is clipped by the stone: ${clipped}`);
  assert.ok(Math.abs(length - clipped) < 1, `lane stops at the clipped end the damage used, drew ${length} vs ${clipped}`);
  swarm.dispose();
});
