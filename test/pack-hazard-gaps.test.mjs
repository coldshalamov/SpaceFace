import assert from 'node:assert/strict';
import test from 'node:test';
import { AICoreBrain } from '../src/ai/core/brain.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { buildStepSpatialQuery, flushStepSpatialCounters, stepSpatialCellSize } from '../src/core/spatialQuery.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { survivalArena } from '../src/systems/survivalArena.js';

import { CONTEXT_SLOTS, writeSweptCircleDanger } from '../src/ai/core/steer.js';

test('incoming scrap can demand braking outside the steering horizon', () => {
  const map = new Float32Array(CONTEXT_SLOTS);
  const sweep = (x, vx) => writeSweptCircleDanger(map, x, 0, x * x, 20, 100, vx, 0);
  assert.ok(Math.abs(sweep(220, 200) - 1) < 1e-6);
  assert.ok(map.every(v => v === 0));
  assert.equal(sweep(70, -20), Infinity);
  assert.equal(map[0], 0.5);
  assert.equal(map[CONTEXT_SLOTS / 2], 0);
  assert.equal(sweep(10, 20), 0);
  assert.equal(map[0], 1);
});

const SLOTS = 8;
const rock = (x, z, radius = 8) => ({ type: 'asteroid', pos: { x, z }, radius });

function referenceGaps(observer, candidates) {
  const slots = new Float32Array(SLOTS * 3);
  let count = 0;
  for (const { type, pos, radius, data } of candidates) {
    if (type === 'projectile' || !pos) continue;
    const box = data?.foundryHallBox;
    const x = box ? Math.max(pos.x - box.hx, Math.min(pos.x + box.hx, observer.pos.x)) : pos.x;
    const z = box ? Math.max(pos.z - box.hz, Math.min(pos.z + box.hz, observer.pos.z)) : pos.z;
    const r = box ? 4 : radius;
    const dx = x - observer.pos.x;
    const dz = z - observer.pos.z;
    let worstGap = Math.sqrt(dx * dx + dz * dz) - r;
    let target = -1;
    if (count < SLOTS) target = count++;
    else for (let k = 0; k < SLOTS; k++) {
      const sx = slots[k * 3] - observer.pos.x;
      const sz = slots[k * 3 + 1] - observer.pos.z;
      const gap = Math.sqrt(sx * sx + sz * sz) - slots[k * 3 + 2];
      if (gap > worstGap) { worstGap = gap; target = k; }
    }
    if (target >= 0) {
      slots[target * 3] = x;
      slots[target * 3 + 1] = z;
      slots[target * 3 + 2] = r;
    }
  }
  return { slots, count };
}

function productionGaps(brain, entity, candidates, tick = 24) {
  const rec = { entity, hz: new Float32Array(SLOTS * 3) };
  const state = { tick, entityList: candidates.map((b, id) => ({ ...b, id, alive: true, collides: true })) };
  const grid = buildStepSpatialQuery(state);
  brain._refreshHazardsBatch(state, [rec], tick);
  assert.equal(grid.counts.queries, 1);
  assert.equal(rec.hzTick, tick);
  return { slots: rec.hz, count: rec.hzCount };
}

function countSquareRoots(run) {
  const original = Math.sqrt;
  let calls = 0;
  Math.sqrt = value => { calls++; return original(value); };
  try { return { result: run(), calls }; }
  finally { Math.sqrt = original; }
}

test('dense overflow preserves rounded slots, strict equal-gap order and Foundry box contacts', () => {
  const observer = { pos: { x: 0, z: 0 } };
  const high = [rock(90.000001, 0), rock(-90.000001, 0)];
  const prefix = [...high, ...Array.from({ length: 6 }, (_, i) => rock(30 + i, 0))];
  const equal = rock(90, 0);
  const near = rock(29.125, 0);
  const brain = new AICoreBrain();
  const equalResult = productionGaps(brain, observer, [...prefix, equal]);
  assert.deepEqual(equalResult, referenceGaps(observer, [...prefix, equal]));
  assert.equal(equalResult.slots[0], 90);
  const firstReplacement = productionGaps(brain, observer, [...prefix, equal, near]);
  assert.deepEqual(firstReplacement, referenceGaps(observer, [...prefix, equal, near]));
  assert.equal(firstReplacement.slots[0], 29.125);
  assert.equal(firstReplacement.slots[3], -90);

  const box = { ...rock(16, -6), data: { foundryHallBox: { hx: 2, hz: 4 } } };
  const transient = Array.from({ length: 6 }, (_, i) => ({ ...rock(i, 0), type: 'projectile' }));
  const farther = Array.from({ length: 60 }, (_, i) => rock(160 + i, -5));
  const candidates = [...prefix, equal, near, ...transient, box, ...farther];
  const before = countSquareRoots(() => referenceGaps(observer, candidates));
  const after = countSquareRoots(() => productionGaps(brain, observer, candidates));
  assert.deepEqual(after.result, before.result);
  assert.deepEqual(Array.from(after.result.slots.subarray(3, 6)), [14, -2, 4]);
  assert.equal(before.calls, 575);
  assert.ok(after.calls <= 73, 'no distance work until all eight hazard slots are full');
});

test('a moved observer and a separate world get fresh retained gaps', () => {
  const candidates = Array.from({ length: 24 }, (_, i) => rock(30 - i * 2.5, i % 2 ? 81 : -76));
  const otherCandidates = candidates.map(({ pos, radius }) => rock(pos.x - 108, pos.z + 24, radius));
  const brain = new AICoreBrain();
  const other = new AICoreBrain();
  const observer = { pos: { x: -9, z: 20 } };
  const otherObserver = { pos: { x: -123, z: -5 } };
  assert.deepEqual(productionGaps(brain, observer, candidates), referenceGaps(observer, candidates));
  assert.deepEqual(productionGaps(other, otherObserver, otherCandidates), referenceGaps(otherObserver, otherCandidates));
  observer.pos.x = 12;
  observer.pos.z = -9;
  assert.deepEqual(productionGaps(brain, observer, candidates, 27), referenceGaps(observer, candidates));
});

const shortlist = (brain, state, pos) => {
  const rec = { entity: { type: 'ship', pos }, hz: new Float32Array(SLOTS * 3) };
  brain._refreshHazardsBatch(state, [rec], state.tick);
  return rec;
};

test('two pilots on the step grid each round their own wall face', t => {
  const sim = createSimulation({ seed: 29 });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  const wall = sim.spawn({ type: 'station', pos: { x: 110, z: 110 }, radius: 50, collides: true,
    data: { levelSolidBox: { hx: 30, hz: 30 } } });
  sim.step();
  const brain = new AICoreBrain();
  const west = shortlist(brain, sim.state, { x: 48, z: 90 });
  const south = shortlist(brain, sim.state, { x: 90, z: 48 });
  assert.deepEqual([west.hzCount, west.hz[0], west.hz[1]], [1, 80, 90]);
  assert.deepEqual([south.hzCount, south.hz[0], south.hz[1]], [1, 90, 80]);
  assert.equal(west.hzBodies[0], wall);
  assert.equal(south.hzBodies[0], wall);
});

test('a moving rock wins the last equal gap against older cover across a cell edge', t => {
  const sim = createSimulation({ seed: 9 });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const edge = stepSpatialCellSize(state);
  const spawn = (type, x, z, data) => sim.spawn({ type, pos: { x, z }, radius: 12, collides: true, data });
  // The last face is at 72 with a surface radius of 4, tied with a rock at 80 of radius 12.
  const walls = Array.from({ length: SLOTS }, (_, i) => spawn('station', edge, 24 + 8 * i,
    { levelSolidBox: { hx: 2, hz: 8 } }));
  for (const type of ['ship', 'drone', 'pickup', 'fieldEmitter', 'fx']) spawn(type, edge, 20);
  sim.step();
  const brain = new AICoreBrain();
  const read = x => shortlist(brain, state, { x, z: 0 }).hzBodies.map(b => b.id);
  const ids = walls.map(b => b.id);
  assert.deepEqual(read(edge - 1), ids);
  const incoming = spawn('asteroid', edge - 1, -80);
  incoming.vel.z = 170;
  assert.deepEqual(read(edge - 1), [incoming.id, ...ids.slice(0, -1)]);
  incoming.pos.x += 2;
  sim.step();
  assert.deepEqual(read(edge + 1), [incoming.id, ...ids.slice(0, -1)]);
  incoming.pos.z = 900;
  sim.step();
  assert.deepEqual(read(edge + 1), ids);
});

test('a Foundry breach replaces the panel with both moving pieces on the same step', t => {
  const sim = createSimulation({ seed: 2930 });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const arena = Object.assign(Object.create(survivalArena), {
    state, ctx: sim.registry.ctx, _roomIds: [], _roomSolids: new Map(),
  });
  arena._materializeHall(planFoundryHall());
  const panel = arena._hall.solids.get('foundry_obstacle_44');
  const pilot = sim.spawn({ type: 'ship', pos: { x: panel.pos.x, z: panel.pos.z + 60 },
    radius: 10, mass: 20, collides: true });
  sim.step();
  const brain = new AICoreBrain();
  const read = () => shortlist(brain, state, pilot.pos).hzBodies;
  assert.ok(read().includes(panel));
  assert.equal(arena.breakCover(panel, pilot.id, null), true);
  const after = read();
  assert.ok(!after.includes(panel));
  assert.equal(after.filter(body => body.data.arenaShardOf === panel.id).length, 2);
});

// SIM-32: pilots due on the same tick share one broad obstacle query per
// occupied cell group, but each pilot keeps its own hazard slots. Batch
// results must equal sequential single-pilot refreshes, before and after a
// pilot moves across cells and a rock dies.
test('shared cell-group hazard queries match sequential refreshes with fewer broad visits', t => {
  const sim = createSimulation({ seed: 11 });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const edge = stepSpatialCellSize(state) + (state.world.frameOrigin?.x ?? 0);
  const wall = sim.spawn({ type: 'station', pos: { x: 110, z: 110 }, radius: 50, collides: true,
    data: { levelSolidBox: { hx: 30, hz: 30 } } });
  const rockNear = sim.spawn({ type: 'asteroid', pos: { x: 80, z: 40 }, radius: 12, collides: true });
  const rockFar = sim.spawn({ type: 'asteroid', pos: { x: 4000, z: 40 }, radius: 12, collides: true });
  // Static cover from the frame origin across the middle: a shared disc over
  // both clusters would visit all of it; per-group queries never reach it.
  for (let i = 0; i < 10; i++) {
    sim.spawn({ type: 'asteroid', pos: { x: 600 + i * 300, z: 60 }, radius: 10, collides: true });
  }
  sim.step();
  const brain = new AICoreBrain();
  const mkRec = (pos) => ({ entity: { type: 'ship', pos }, hz: new Float32Array(SLOTS * 3) });
  const recs = [
    mkRec({ x: 48, z: 90 }),
    mkRec({ x: 60, z: 96 }),
    mkRec({ x: edge + 8, z: 92 }),
    mkRec({ x: 4048, z: 90 }),
  ];
  const aliases = recs.map(r => r.entity.pos);
  const snap = (rec) => ({ hz: [...rec.hz], count: rec.hzCount, bodies: (rec.hzBodies || []).slice(0, rec.hzCount).map(b => b.id) });
  const flush = () => {
    let out = null;
    flushStepSpatialCounters(state, { recordSpatialQuery(c) { out = { queries: c.queries, candidates: c.candidates }; } });
    return out;
  };
  const tick = state.tick;
  flush();
  const sequential = recs.map(rec => { brain._refreshHazardsBatch(state, [rec], tick); return snap(rec); });
  const seqCounts = flush();
  flush();
  const queries = brain._refreshHazardsBatch(state, recs, tick);
  const batchCounts = flush();
  assert.deepEqual(recs.map(snap), sequential, 'shared-query slots match sequential refreshes');
  assert.ok(recs.every(rec => rec.hzTick === tick));
  assert.ok(queries < recs.length, `batch used ${queries} broad queries for ${recs.length} pilots`);
  assert.equal(batchCounts.queries, queries);
  assert.ok(batchCounts.candidates <= seqCounts.candidates,
    `batch visits ${batchCounts.candidates} candidates, sequential ${seqCounts.candidates}`);
  // The near pilots round the same wall face from their own seats.
  assert.ok(sequential[0].bodies.includes(wall.id) && sequential[1].bodies.includes(wall.id));
  assert.ok(sequential[3].bodies.includes(rockFar.id));

  // A pilot crossing cells regroups immediately; a dead rock leaves every list.
  aliases[1].x = 4048;
  aliases[1].z = 96;
  rockNear.alive = false;
  sim.step();
  flush();
  const moved = recs.map(rec => { brain._refreshHazardsBatch(state, [rec], state.tick); return snap(rec); });
  flush();
  brain._refreshHazardsBatch(state, recs, state.tick);
  assert.deepEqual(recs.map(snap), moved, 'regrouped batch still matches sequential refreshes');
  assert.ok(!moved[0].bodies.includes(rockNear.id));
});

// SIM-32 Review C gap: the test above drives _refreshHazardsBatch directly.
// This test drives the real brain tick (step -> admitFighters ->
// samplePilotFrames -> planFighters) so planFighters due-selection feeds the
// batch on the live route. Wave entry makes every pilot due at once
// (hzTick < 0): three near pilots share one cell group, one far pilot stands
// alone. Live slots must equal sequential single-pilot refreshes with fewer
// broad queries, and a cell crossing plus a rock death must invalidate
// through the same live route.
test('live brain tick shares hazard queries across co-due pilots and matches sequential refreshes', () => {
  const player = { id: 1, team: 0, type: 'ship', alive: true, data: {},
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 12 };
  const wingAt = (id, x, z) => ({
    id, team: 1, type: 'ship', alive: true, occupantGeneration: 1, radius: 14,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: Math.PI,
    data: { runCohort: 'survival', lootTableId: 'wasp_swarmer', ai: { wingId: 'gate', huntPlayer: true,
      activity: { kind: 'attack_run', startedTick: 0 }, motive: 'arena_contract',
      engagementTrigger: 'authorized_hostile_spawn', zoneId: 'foundry', approachTelegraph: 'engine_flare',
      noFireResponseWindowS: 1 } },
  });
  const near1 = wingAt(17, 240, 0);
  const near2 = wingAt(18, 258, 14);
  const near3 = wingAt(19, 246, 34);
  const far = wingAt(20, 4000, 40);
  const wing = [near1, near2, near3, far];
  const solidAt = (id, type, x, z, radius, data = {}) => ({ id, type, alive: true, collides: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius, data });
  const rockNear = solidAt(41, 'asteroid', 300, 10, 12);
  const rockFar = solidAt(42, 'asteroid', 4060, 40, 12);
  const wall = solidAt(43, 'station', 150, 90, 50, { levelSolidBox: { hx: 30, hz: 30 } });
  // Static cover from the frame origin across the middle: a shared disc over
  // both clusters would visit all of it; per-group queries never reach it.
  const gapRocks = Array.from({ length: 8 }, (_, i) => solidAt(44 + i, 'asteroid', 700 + i * 350, 60, 10));
  const solids = [rockNear, rockFar, wall, ...gapRocks];
  const ships = [far, player, near1, near2, near3];
  const state = { playerId: 1, tick: 60, run: { kind: 'survival', phase: 'active' },
    entities: new Map([...ships, ...solids].map(e => [e.id, e])), entityList: [...ships, ...solids],
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, physicsBodies: solids } };
  const brain = new AICoreBrain({ seed: 11 });
  const bus = createBus();
  const liveStep = () => {
    state.simTime = ++state.tick / 60;
    buildStepSpatialQuery(state);
    brain.step(state, { bus }, ships, state.tick);
  };
  const flushCounts = () => {
    let out = null;
    flushStepSpatialCounters(state, { recordSpatialQuery(c) { out = { queries: c.queries, candidates: c.candidates }; } });
    return out;
  };
  const snap = (rec) => ({ hz: [...rec.hz.slice(0, (rec.hzCount || 0) * 3)], count: rec.hzCount || 0,
    bodies: (rec.hzBodies || []).slice(0, rec.hzCount || 0).map(b => b.id), tick: rec.hzTick });
  // Sequential single-pilot refreshes are the oracle; the live leg above
  // never calls them — planFighters picked the due set and ran the batch.
  const oracle = () => wing.map(e => {
    const rec = { entity: e, hz: new Float32Array(SLOTS * 3) };
    brain._refreshHazardsBatch(state, [rec], state.tick);
    return snap(rec);
  });

  flushCounts();
  liveStep();
  const liveCounts = flushCounts();
  assert.deepEqual(brain.units.map(r => r.id), [17, 18, 19, 20], 'all four wave pilots admitted');
  assert.ok(wing.every(e => brain.records.get(e.id).hzTick === state.tick),
    'every pilot due on the entry tick through planFighters');
  const liveEntry = wing.map(e => snap(brain.records.get(e.id)));
  flushCounts();
  const seqEntry = oracle();
  const seqCounts = flushCounts();
  assert.deepEqual(liveEntry, seqEntry, 'live-tick slots match sequential refreshes');
  assert.equal(seqCounts.queries, wing.length, 'oracle issues one broad query per pilot');
  assert.ok(liveCounts.queries < seqCounts.queries,
    `live tick shared broad queries: ${liveCounts.queries} < ${seqCounts.queries}`);
  assert.ok(liveCounts.candidates <= seqCounts.candidates,
    `live tick visits ${liveCounts.candidates} candidates, sequential ${seqCounts.candidates}`);
  assert.ok(liveEntry[0].bodies.includes(wall.id) && liveEntry[0].bodies.includes(rockNear.id));
  assert.ok(liveEntry[3].bodies.includes(rockFar.id) && !liveEntry[3].bodies.includes(wall.id));
  // The near pilot rounds the wall face from its own seat (clamped surface point).
  let roundsWall = false;
  for (let k = 0; k < liveEntry[0].count; k++) {
    if (liveEntry[0].hz[k * 3] === 180 && liveEntry[0].hz[k * 3 + 1] === 60 && liveEntry[0].hz[k * 3 + 2] === 4) roundsWall = true;
  }
  assert.ok(roundsWall, 'live tick keeps the per-pilot wall-face slot');

  // Cell crossing + death through the live route: near2 joins the far group
  // and the near rock dies. Step live ticks until near2 refreshes again,
  // then compare only the pilots refreshed on that final tick — the rest
  // legitimately keep their entry slots until their own due tick.
  near2.pos.x = 4000;
  near2.pos.z = 90;
  rockNear.alive = false;
  const entryTick = state.tick;
  for (let i = 0; i < 12 && brain.records.get(near2.id).hzTick === entryTick; i++) liveStep();
  assert.ok(brain.records.get(near2.id).hzTick > entryTick,
    'crossed pilot refreshed again through live ticks');
  const refreshed = wing.filter(e => brain.records.get(e.id).hzTick === state.tick);
  assert.ok(refreshed.includes(near2), 'crossed pilot is in the final tick due set');
  const seqAfter = oracle();
  for (const e of refreshed) {
    const live = snap(brain.records.get(e.id));
    assert.deepEqual(live, seqAfter[wing.indexOf(e)],
      `post-crossing slots match sequential refreshes for pilot ${e.id}`);
    assert.ok(!live.bodies.includes(rockNear.id), `dead rock left pilot ${e.id} shortlist`);
  }
  assert.ok(snap(brain.records.get(near2.id)).bodies.includes(rockFar.id),
    'crossed pilot picked up the far cluster rock');
});
