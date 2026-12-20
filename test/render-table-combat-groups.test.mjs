// The render table carries beams, the tether line, projectiles and vitals in the same seqlock window
// as the poses: one coherent tick, never torn, and an overflowing group says so and is counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  createRenderTable, createRenderTableWriter, createRenderTableReader,
  RENDER_BEAM_STRIDE, RENDER_TETHER_STRIDE, RENDER_PROJECTILE_STRIDE,
  RENDER_BEAM_CAPACITY, RENDER_PROJECTILE_CAPACITY, RENDER_GROUP_OVERFLOW,
} from '../src/core/renderTable.js';
import {
  COMBAT_DRAW_BEAM, COMBAT_DRAW_ATTACHMENT, COMBAT_DRAW_ROW,
} from '../src/runtime/combatDrawPacket.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { projectileStoreFor } from '../src/core/projectileFlight.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { fillCombatBeamRows } from '../src/runtime/combatBeamFrames.js';
import { SHIPPED_WEAPONS } from '../src/data/weapons.js';

// Fixture fillers stamp every cell with the tick, so a torn or mixed-tick group is visible.
const stamp = (cells, tick) => { cells.fill(tick); };
const groups = {
  beams: (state, { beams, beamCapacity }) => {
    const n = state.beamCount;
    if (n > beamCapacity) return n;
    stamp(beams.subarray(0, n * RENDER_BEAM_STRIDE), state.tick);
    return n;
  },
  tether: (state, { attachments }) => {
    if (!state.tether) return 0;
    stamp(attachments.subarray(0, RENDER_TETHER_STRIDE), state.tick);
    return 1;
  },
  projectiles: (state, { rows, capacity }) => {
    const n = state.projectileCount;
    // Like the real writer: past capacity it fills the first rows and reports one over.
    if (n > capacity) {
      stamp(rows.subarray(0, capacity * RENDER_PROJECTILE_STRIDE), state.tick);
      return { rowCount: capacity + 1 };
    }
    stamp(rows.subarray(0, n * RENDER_PROJECTILE_STRIDE), state.tick);
    return { rowCount: n };
  },
};

function fixtureState(tick, extra = {}) {
  const entities = new Map();
  for (let id = 1; id <= 3; id++) {
    entities.set(id, {
      id, occupantGeneration: 1, alive: true, pos: { x: id + tick, y: 0, z: 0 }, vel: { x: 0, z: 0 },
      rot: 0, hull: 50, hullMax: 100, shield: 25, shieldMax: 100, flags: { boosting: id === 2 }, team: 1,
    });
  }
  return { tick, simTime: tick / 60, entities, playerId: 1, beamCount: 2, projectileCount: 5, tether: true, ...extra };
}

test('group strides and layouts match the committed combat packet columns', () => {
  assert.equal(RENDER_BEAM_STRIDE, COMBAT_DRAW_BEAM.STRIDE);
  assert.equal(RENDER_TETHER_STRIDE, COMBAT_DRAW_ATTACHMENT.STRIDE);
  assert.equal(RENDER_PROJECTILE_STRIDE, COMBAT_DRAW_ROW.STRIDE);
});

test('beams, tether, projectiles and vitals are published with the poses of the same tick', () => {
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups });
  const reader = createRenderTableReader(table);
  writer.writeTick(fixtureState(10), 10, 10 / 60, 0);
  writer.writeTick(fixtureState(11, { tether: false, beamCount: 0 }), 11, 11 / 60, 0);
  const out = reader.latest({});
  assert.equal(out.slot.tick, 11);
  assert.equal(reader.readBeams(out.slot).count, 0);
  assert.equal(reader.readTether(out.slot).count, 0);
  const pr = reader.readProjectiles(out.slot);
  assert.equal(pr.count, 5);
  assert.equal(pr.data[0], 11);
  assert.equal(pr.data[5 * RENDER_PROJECTILE_STRIDE - 1], 11);
  const br = reader.bracket(10.5 / 60, {});
  const a = reader.readBeams(br.slotA);
  assert.equal(a.count, 2);
  assert.equal(a.data[a.count * a.stride - 1], 10);
  assert.equal(reader.readTether(br.slotA).count, 1);
  assert.equal(reader.readTether(br.slotA).data[0], 10);
  const vit = reader.readVitals(out.slot, 2, 1, {});
  assert.deepEqual(vit, { hull: 0.5, shield: 0.25, throttle: 0, boost: 1, reverse: 0 });
  assert.equal(reader.readVitals(out.slot, 99, 0, {}), null);
});

test('LIFE-28: essential overflow holds the accepted frame byte-identical; a candidate sized to saved maxima rebuilds a complete pair', () => {
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups });
  const reader = createRenderTableReader(table);
  writer.writeTick(fixtureState(19), 19, 19 / 60, 0);
  const good = reader.latest({}).slot;
  assert.equal(good.tick, 19);
  const goodRows = good.rows.slice(0, good.rowCount * 49);
  const goodBeams = reader.readBeams(good).data.slice();
  const goodBolts = reader.readProjectiles(good).data.slice();

  // Beam + projectile overflow on one tick: never a partial/mismatched frame.
  const overflowState = fixtureState(20, {
    beamCount: RENDER_BEAM_CAPACITY + 1, projectileCount: RENDER_PROJECTILE_CAPACITY + 1,
  });
  assert.equal(writer.writeTick(overflowState, 20, 20 / 60, 0), 0, 'held tick publishes no rows');
  const held = reader.latest({}).slot;
  assert.equal(held.tick, 19, 'the accepted frame is still the last good tick');
  assert.deepEqual(held.rows.slice(0, held.rowCount * 49), goodRows, 'poses byte-identical');
  assert.deepEqual(reader.readBeams(held).data, goodBeams, 'beams byte-identical');
  assert.deepEqual(reader.readProjectiles(held).data, goodBolts, 'shots byte-identical');
  assert.equal(reader.readTether(held).count, 1);
  assert.deepEqual(reader.groupDrops(), { beams: 1, tether: 0, projectiles: 1 });
  const stats = writer.getStats();
  assert.equal(stats.overflowHeld, 1);
  assert.equal(stats.published, 1);
  assert.deepEqual(writer.expansionNeed(), {
    rows: 16, beams: RENDER_BEAM_CAPACITY + 1, tether: 2, projectiles: RENDER_PROJECTILE_CAPACITY + 1,
  }, 'saved maxima size the candidate before activation');

  // Private candidate sized to those maxima: complete rebuild, adjacent pair.
  const need = writer.expansionNeed();
  const candidateTable = createRenderTable({
    capacity: need.rows, shared: false,
    beamCapacity: need.beams, tetherCapacity: need.tether, projectileCapacity: need.projectiles,
  });
  const candidateWriter = createRenderTableWriter(candidateTable, { groups });
  const candidateReader = createRenderTableReader(candidateTable);
  candidateWriter.writeTick(overflowState, 20, 20 / 60, 0);
  candidateWriter.writeTick(fixtureState(21, {
    beamCount: RENDER_BEAM_CAPACITY + 1, projectileCount: RENDER_PROJECTILE_CAPACITY + 1,
  }), 21, 21 / 60, 0);
  const pair = candidateReader.read(0);
  assert.equal(pair.snapshot.tick, 21);
  assert.equal(pair.previous.tick, 20, 'replacement pair is adjacent');
  for (const slot of [pair.previous, pair.snapshot]) {
    assert.equal(slot.overflow, false);
    assert.equal(slot.groupOverflow, 0);
    assert.equal(slot.rowCount, 3, 'full roster');
    const beams = candidateReader.readBeams(slot);
    assert.equal(beams.count, RENDER_BEAM_CAPACITY + 1);
    assert.equal(beams.data[0], slot.tick, 'beams belong to the slot tick');
    const bolts = candidateReader.readProjectiles(slot);
    assert.equal(bolts.count, RENDER_PROJECTILE_CAPACITY + 1);
    assert.equal(bolts.data[0], slot.tick, 'shots belong to the slot tick');
    assert.equal(candidateReader.readTether(slot).count, 1);
    assert.equal(candidateReader.readTether(slot).data[0], slot.tick);
    assert.equal(slot.rows[3], 1 + slot.tick, 'pose belongs to the slot tick');
  }
  // The former table still serves its last good frame until activation.
  assert.equal(reader.latest({}).slot.tick, 19);
});

test('LIFE-28: a held tow (tether overflow) with an essential projectile group holds while the reader lags', () => {
  const towGroups = {
    ...groups,
    tether: (state, { attachments, attachmentCapacity }) => {
      if (!state.tether) return 0;
      if (state.tether > attachmentCapacity) return state.tether;
      stamp(attachments.subarray(0, RENDER_TETHER_STRIDE), state.tick);
      return 1;
    },
  };
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups: towGroups });
  const reader = createRenderTableReader(table);
  writer.writeTick(fixtureState(30), 30, 30 / 60, 0);
  const good = reader.latest({}).slot;
  const goodBolts = reader.readProjectiles(good).data.slice();
  // Two tows outstanding (cap 2 fits 2; ask 3) plus a live projectile group.
  writer.writeTick(fixtureState(31, { tether: 3, projectileCount: 7 }), 31, 31 / 60, 0);
  assert.equal(writer.getStats().overflowHeld, 1);
  assert.equal(writer.expansionNeed().tether, 3);
  const held = reader.latest({}).slot;
  assert.equal(held.tick, 30, 'reader lag never sees the torn tow tick');
  assert.deepEqual(reader.readProjectiles(held).data, goodBolts);
  assert.equal(reader.groupDrops().tether, 1);
  // Candidate with tether capacity 3: pair carries tow + shots together.
  const need = writer.expansionNeed();
  const candidateTable = createRenderTable({
    capacity: need.rows, shared: false, beamCapacity: need.beams,
    tetherCapacity: need.tether, projectileCapacity: need.projectiles,
  });
  const candidateWriter = createRenderTableWriter(candidateTable, { groups: towGroups });
  const candidateReader = createRenderTableReader(candidateTable);
  candidateWriter.writeTick(fixtureState(31, { tether: 3, projectileCount: 7 }), 31, 31 / 60, 0);
  candidateWriter.writeTick(fixtureState(32, { tether: 3, projectileCount: 7 }), 32, 32 / 60, 0);
  const pair = candidateReader.read(0);
  assert.equal(pair.snapshot.tick, 32);
  assert.equal(pair.previous.tick, 31);
  for (const slot of [pair.previous, pair.snapshot]) {
    assert.equal(slot.overflow, false);
    assert.equal(slot.groupOverflow & RENDER_GROUP_OVERFLOW.TETHER, 0);
    assert.equal(candidateReader.readProjectiles(slot).count, 7, 'essential projectile group rides the pair');
    assert.equal(candidateReader.readProjectiles(slot).data[0], slot.tick);
    assert.equal(candidateReader.readTether(slot).count, 1);
    assert.equal(candidateReader.readTether(slot).data[0], slot.tick);
  }
});

test('a throwing group filler becomes a counted drop and holds the frame, never a lost pose', () => {
  const table = createRenderTable({ capacity: 16, shared: false });
  const flaky = {
    ...groups,
    beams(state, view) {
      if (state.beamBoom) throw new Error('boom');
      return groups.beams(state, view);
    },
  };
  const writer = createRenderTableWriter(table, { groups: flaky });
  const reader = createRenderTableReader(table);
  writer.writeTick(fixtureState(5), 5, 5 / 60, 0);
  writer.writeTick(fixtureState(6, { beamBoom: true }), 6, 6 / 60, 0);
  const slot = reader.latest({}).slot;
  assert.equal(slot.tick, 5, 'the throwing tick is held, the last good frame stands');
  assert.equal(reader.readProjectiles(slot).count, 5);
  assert.equal(writer.getStats().groupErrors, 1);
  assert.equal(writer.getStats().overflowHeld, 1);
  assert.equal(reader.groupDrops().beams, 1);
  assert.equal(writer.expansionNeed().beams, RENDER_BEAM_CAPACITY + 1,
    'a throwing filler raises the saved maximum past the cap, so the candidate is strictly larger');
});

test('LIFE-28 B1: the REAL beam filler returns the true requested count past the cap', () => {
  const weaponId = SHIPPED_WEAPONS.find(def => def.id !== 'wpn_incinerator_m').id;
  const beam = i => ({
    weaponId, sourceLife: 1, beamBurst: 1, ownerId: i + 1, beamKey: `${i + 1}:0`,
    from: { x: 0, z: 0 }, to: { x: 1, z: 1 },
  });
  const many = n => Array.from({ length: n }, (_, i) => beam(i));
  // Direct filler contract: beams >> cap + 1 still reports the true total.
  const dest = { beams: new Float64Array(RENDER_BEAM_CAPACITY * RENDER_BEAM_STRIDE), beamCapacity: RENDER_BEAM_CAPACITY };
  assert.equal(fillCombatBeamRows({ combat: { beams: many(200) } }, dest), 200);
  assert.equal(dest.beams[0], 1, 'the first cap rows are written');
  assert.equal(dest.beams[(RENDER_BEAM_CAPACITY - 1) * RENDER_BEAM_STRIDE], RENDER_BEAM_CAPACITY);

  // Through the writer: saved maxima size the candidate at the true count.
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups: { beams: fillCombatBeamRows } });
  const reader = createRenderTableReader(table);
  writer.writeTick(fixtureState(40), 40, 40 / 60, 0);
  const overflow = fixtureState(41, { combat: { beams: many(200) } });
  assert.equal(writer.writeTick(overflow, 41, 41 / 60, 0), 0, 'beam overflow holds the tick');
  assert.equal(reader.latest({}).slot.tick, 40);
  assert.equal(writer.expansionNeed().beams, 200, 'maxBeams is the true count, not the cap+1 sentinel');
  const need = writer.expansionNeed();
  const candidateTable = createRenderTable({
    capacity: need.rows, shared: false,
    beamCapacity: need.beams, tetherCapacity: need.tether, projectileCapacity: need.projectiles,
  });
  const candidateWriter = createRenderTableWriter(candidateTable, { groups: { beams: fillCombatBeamRows } });
  const candidateReader = createRenderTableReader(candidateTable);
  candidateWriter.writeTick(overflow, 41, 41 / 60, 0);
  candidateWriter.writeTick(fixtureState(42, { combat: { beams: many(200) } }), 42, 42 / 60, 0);
  const pair = candidateReader.read(0);
  assert.equal(pair.snapshot.tick, 42);
  assert.equal(pair.previous.tick, 41);
  assert.equal(candidateReader.readBeams(pair.snapshot).count, 200);
  assert.equal(candidateReader.readBeams(pair.previous).count, 200);
});

test('the projectile group carries the ordered span and bank segment into a render table slot', t => {
  const sim = createSimulation({ seed: 4242, systems: [weapons, physics, combat] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const store = projectileStoreFor(state);
  const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: -60, z: 0 } });
  state.playerId = shooter.id;
  const plate = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 3, hull: 800, hullMax: 800, collides: true });
  const gun = sim.registry.get('weapons');
  const def = WEAPONS.find(row => row.id === 'wpn_pulse_laser_s');
  const fire = () => {
    gun._spawnProjectile(shooter, { ...def, defId: def.id }, def, 0, null, false, state, {});
    return state.entityIndex.projectiles.at(-1);
  };
  const first = fire();
  const bankDef = { ...def, hullRicochet: true };
  const compiled = compileAttackSpec({ weaponId: def.id, modifiers: [['mod_bank_shot', 1]] });
  assert.equal(compiled.ok, true);
  const liveRuntime = createLineage({ spec: compiled.spec, createdTick: state.tick, sourceEntityId: shooter.id });
  gun._spawnProjectile(shooter, { ...bankDef, defId: def.id }, bankDef, 0, plate, false, state, { spec: compiled.spec, liveRuntime });
  const banked = state.entityIndex.projectiles.at(-1);
  const missileDef = WEAPONS.find(row => row.id === 'wpn_missile_rack_m');
  gun._spawnProjectile(shooter, { ...missileDef, defId: missileDef.id }, missileDef, 0, plate, true, state, {});
  const missile = state.entityIndex.projectiles.at(-1);
  banked.prevPos.set(-20, 0, 0);
  banked.pos.set(-20, 0, 0);
  banked.vel.set(3600, 0, 0);
  state.tick = 1;
  const host = sim.registry.get('physics');
  host._integrateProjectiles(state, {
    world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: 1 / 60, _frameOrigin: { x: 245, z: -300 },
  }, 1);
  host.sweepProjectiles(1 / 60, state);
  const bankSlot = banked._slot;
  const bankShare = store.segmentFraction[bankSlot];
  assert.ok(bankShare > 0 && bankShare < 1);
  state.tick = 2;
  sim.helpers.removeEntity(first.id, { immediate: true });
  const replacement = fire();
  const table = createRenderTable({ capacity: 16, shared: false });
  const writer = createRenderTableWriter(table, { groups: { projectiles: createProjectileDrawWriter() } });
  const reader = createRenderTableReader(table);
  writer.writeTick(state, state.tick, state.simTime, 0);
  const slot = reader.latest({}).slot;
  const group = reader.readProjectiles(slot);
  assert.equal(group.count, 3);
  const at = (index, column) => group.data[index * RENDER_PROJECTILE_STRIDE + column];
  assert.deepEqual([0, 1, 2].map(index => at(index, COMBAT_DRAW_ROW.ID)), [banked.id, missile.id, replacement.id]);
  assert.ok(Math.abs(at(0, COMBAT_DRAW_ROW.SHIELD_MAX) - bankShare) < 1e-6);
  assert.ok(Math.abs(at(0, COMBAT_DRAW_ROW.HULL_MAX) - store.startX[bankSlot]) < 1e-6);
});

if (!isMainThread) {
  // Writer thread: every tick stamps all groups with the tick; every 7th tick overflows projectiles.
  const { descriptor, ticks } = workerData;
  const writer = createRenderTableWriter(descriptor, { groups });
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let t = 1; t <= ticks; t++) {
    if (t % 10 === 0) Atomics.wait(nap, 0, 0, 1); // let the reader interleave with the writes
    const over = t % 7 === 0;
    writer.writeTick(fixtureState(t, { projectileCount: over ? RENDER_PROJECTILE_CAPACITY + 1 : 40, beamCount: t % 64 }), t, t / 60, 0);
  }
  parentPort.postMessage('done');
} else {
  test('worker_threads torture: every group read is from one tick, overflow is never torn', async () => {
    const descriptor = createRenderTable({ capacity: 8, shared: true });
    if (!descriptor.shared) return; // no SharedArrayBuffer in this realm
    const ticks = 1500;
    const reader = createRenderTableReader(descriptor);
    const worker = new Worker(new URL(import.meta.url), { workerData: { descriptor, ticks } });
    let finished = false;
    worker.on('message', () => { finished = true; });
    let reads = 0; let overflowSeen = 0; let advanced = 0;
    const deadline = Date.now() + 20000;
    while (!finished && Date.now() < deadline) {
      const out = reader.latest({});
      const slot = out.slot;
      if (!slot) continue;
      reads++;
      if (out.advanced) advanced++;
      const t = slot.tick;
      const b = reader.readBeams(slot);
      const p = reader.readProjectiles(slot);
      const th = reader.readTether(slot);
      assert.equal(b.count, t % 64, 'beam count belongs to the same tick');
      for (let i = 0; i < b.count * b.stride; i += 37) assert.equal(b.data[i], t);
      assert.equal(p.overflowed, false);
      // Projectile-overflow ticks are held, never published: every readable
      // slot is a complete tick (the held tick's drops are counted below).
      if (t % 7 === 0) overflowSeen++;
      assert.equal(p.count, 40);
      for (let i = 0; i < p.count * p.stride; i += 53) assert.equal(p.data[i], t);
      assert.equal(th.count, 1);
      assert.equal(th.data[0], t);
      assert.equal(slot.rows[0], 1);
      assert.equal(slot.rows[3], 1 + t, 'pose x is from the same tick as the groups');
      if (reads % 200 === 0) await new Promise(r => setImmediate(r));
    }
    await new Promise(r => { if (finished) r(); else worker.once('message', r); });
    await worker.terminate();
    assert.ok(advanced > 5, 'reader saw the table move');
    const drops = reader.groupDrops();
    assert.equal(drops.projectiles, Math.floor(ticks / 7));
    assert.equal(drops.beams, 0);
    assert.ok(overflowSeen >= 0);
  });
}
