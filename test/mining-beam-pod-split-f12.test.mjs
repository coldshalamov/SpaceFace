import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { mulberry32 } from '../src/core/rng.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { BEAMS } from '../src/data/mining.js';
import { JETTISONED_CARGO_PAYLOAD_TYPE } from '../src/systems/lootShards.js';
import { livePiecesFit, PHYSICAL_BREAKUP_LAW } from '../src/systems/hullFracture.js';
import { mining as miningBase } from '../src/systems/mining.js';
import { buildStepSpatialQuery, hasStepSpatialQuery, syncStepSpatialQuery } from '../src/core/spatialQuery.js';

// §22 F12 — "the mining beam opens a pod". The same starter beam, aimed at a jettisoned cargo pod,
// holds for a bounded time, then the pod is gone and its commodity exists as loose pickup bodies.
// Aimed at a rock, mining is unchanged. No new fire mode, no ammo, no lockout.

const SEED = 7311;
const MK1 = BEAMS.find((b) => b.id === 'beam_mk1');

function bootBeam(entities) {
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    team: 0,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 6,
    flags: { docked: false },
    data: { miningBeam: { tierId: 'beam_mk1', directToCargo: false } },
  };
  const state = {
    mode: 'flight',
    playerId: player.id,
    simTime: 0,
    tick: 0,
    meta: { seed: SEED },
    rng: mulberry32(SEED),
    player: { cargo: { items: {}, capVolume: 500, capMass: 1000, usedVolume: 0, usedMass: 0 } },
    input: { aimAngle: 0, fireGroup: 0, actions: {} },
    entities: new Map([[player.id, player], ...entities.map((e) => [e.id, e])]),
    entityList: [player, ...entities],
    world: { currentSectorId: 'sector_test' },
  };
  const bus = createBus();
  const events = { start: [], stop: [], denied: [], yield: [], podSplit: [], overheated: [], ventBonus: [] };
  bus.on('mining:start', (p) => events.start.push(p));
  bus.on('mining:stop', (p) => events.stop.push(p));
  bus.on('beam:denied', (p) => events.denied.push(p));
  bus.on('mining:yield', (p) => events.yield.push(p));
  bus.on('mining:podSplit', (p) => events.podSplit.push(p));
  bus.on('mining:overheated', (p) => events.overheated.push(p));
  bus.on('mining:ventBonus', (p) => events.ventBonus.push(p));
  let nextId = 900;
  const helpers = {
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, ...spec, data: spec.data || {} };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const mining = { ...miningBase };
  mining.init({ state, bus, helpers, registry: { get: () => null } });
  return { state, bus, mining, player, events };
}

function makePod(overrides = {}) {
  return {
    id: 2,
    type: 'payload',
    alive: true,
    pos: { x: 40, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 3,
    mass: 5,
    hull: 100,
    hullMax: 100,
    collides: true,
    data: {
      kind: 'payload',
      payloadType: JETTISONED_CARGO_PAYLOAD_TYPE,
      commodityId: 'cmdty_ore_iron',
      amount: 12,
      salvagePool: { cmdty_ore_iron: 12 },
      ...overrides,
    },
  };
}

function makeRock() {
  return {
    id: 4,
    type: 'asteroid',
    alive: true,
    pos: { x: 60, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 8,
    mass: 400,
    hull: 140,
    hullMax: 140,
    data: { typeId: 'ast_common_rock', oreHP: 140, oreHPMax: 140, commodityId: 'cmdty_silicate' },
  };
}

function holdTicks({ state, mining }, n) {
  for (let i = 0; i < n; i++) {
    state.input.fireGroup = 2;
    mining.update(SIM_DT, state);
    state.simTime += SIM_DT;
    state.tick += 1;
  }
}

function holdUntil({ state, mining }, cond, maxTicks) {
  for (let i = 0; i < maxTicks; i++) {
    holdTicks({ state, mining }, 1);
    if (cond()) return i + 1;
  }
  return maxTicks;
}

test('beam held on a cargo pod splits it once and spills the commodity as loose bodies', () => {
  const pod = makePod();
  const { state, bus, mining, player, events } = bootBeam([pod]);
  try {
    const beam = player.data.miningBeam;
    state.input.fireGroup = 2;

    const budget = Math.ceil(100 / (MK1.dps * SIM_DT)) + 4;
    const splitTick = holdUntil({ state, mining }, () => !pod.alive, budget);

    assert.ok(splitTick <= budget, `the pod must split inside the bounded hold (tick ${splitTick} > ${budget})`);
    assert.equal(pod.alive, false, 'the pod is gone');
    assert.equal(events.start.length, 1, 'one beam start edge');
    assert.equal(events.start[0].verb, 'split', 'the same beam reports the split verb');
    assert.equal(events.denied.length, 0, 'a splittable pod is never a denied target');
    assert.equal(events.podSplit.length, 1, 'the split receipt fires exactly once');
    assert.equal(events.podSplit[0].commodityId, 'cmdty_ore_iron');
    assert.equal(events.podSplit[0].qty, 12);

    const spilled = state.entityList.filter(
      (e) => e.type === 'pickup' && e.data && e.data.commodityId === 'cmdty_ore_iron');
    assert.ok(spilled.length >= 2, 'the commodity exists as loose bodies, not one lump');
    const spilledTotal = spilled.reduce((sum, e) => sum + e.data.amount, 0);
    assert.equal(spilledTotal, 12, `the spill totals the pod's whole manifest (got ${spilledTotal})`);

    // The gauge pegged before the split (4.5s < 5.6s hold) and the beam never locked — the F12 law.
    assert.ok(beam.heat >= beam.heatMax * 0.9, 'heat built through the hold, so the peg was crossed');
    assert.equal(events.overheated.length, 0, 'pegging a pod hold never emits a lockout');
    assert.equal(events.ventBonus.length, 0, 'a pod hold accrues no ore pulse to vent');

    // Idempotent: keep holding — the dead pod cannot split twice or mint duplicate bodies.
    holdTicks({ state, mining }, 30);
    assert.equal(events.podSplit.length, 1, 'held ticks after the split do not re-split');
    const spilledAfter = state.entityList.filter(
      (e) => e.type === 'pickup' && e.data && e.data.commodityId === 'cmdty_ore_iron');
    assert.equal(spilledAfter.reduce((sum, e) => sum + e.data.amount, 0), 12,
      'no duplicate commodity is minted after the pod is consumed');
  } finally {
    bus.clear();
  }
});

test('beam aimed at a rock still mines: ore arrives and the rock path gained no lockout', () => {
  const rock = makeRock();
  const { state, bus, mining, events } = bootBeam([rock]);
  try {
    state.input.fireGroup = 2;
    // A whole unit leaves only after enough ore-HP is shaved: at the off-seam shell rate this
    // 140-HP rock yields its first whole unit around 3.5 s (~212 ticks at 60 Hz).
    const tick = holdUntil({ state, mining }, () => events.yield.length > 0, 600);

    assert.ok(events.yield.length > 0, `ore must still arrive (none after ${tick} ticks)`);
    assert.equal(events.start.length, 1);
    assert.equal(events.start[0].verb, 'extract', 'the rock path keeps the extract verb');
    assert.equal(events.denied.length, 0, 'the rock path gained no denial');
    assert.equal(events.overheated.length, 0, 'the rock path gained no lockout');
    assert.equal(events.podSplit.length, 0, 'rocks never split');
  } finally {
    bus.clear();
  }
});

test('splitting a titled cargo pod keeps its owner and claim on the spilled ore', () => {
  const pod = makePod({
    ownerId: 'wr_hauler_owner',
    ownerName: 'Mira Bluepack',
    legality: 'legal',
    cargoIdentity: { commodityId: 'cmdty_ore_iron', ownerId: 'wr_hauler_owner', ownerName: 'Mira Bluepack' },
  });
  const { state, bus, mining, player, events } = bootBeam([pod]);
  try {
    state.input.fireGroup = 2;
    const budget = Math.ceil(100 / (MK1.dps * SIM_DT)) + 4;
    holdUntil({ state, mining }, () => !pod.alive, budget);
    assert.equal(pod.alive, false);
    assert.equal(events.podSplit.length, 1);
    const spilled = state.entityList.filter(
      (e) => e.type === 'pickup' && e.data && e.data.commodityId === 'cmdty_ore_iron');
    assert.ok(spilled.length >= 2);
    for (const body of spilled) {
      assert.equal(body.data.ownerId, 'wr_hauler_owner', 'the owner title follows the spilled lot');
      assert.equal(body.data.claimedCargo, true, 'the magnet leaves titled freight for the pilot to choose');
      assert.equal(body.data.legality, 'legal');
      assert.equal(body.collides, false, 'physics cannot vacuum the titled spill before acceptance');
    }
    assert.equal(spilled.filter((body) => body.data.npcMiningSource?.minerWorldRecordId === 'wr_hauler_owner').length, 1,
      'one shared law title per split pod, so one scoop cannot multiply the theft penalty');
  } finally {
    bus.clear();
  }
});

test('mining more than a dozen rocks leaves loose ore on its own clock and keeps the structural fracture limit', (t) => {
  const sim = createSimulation({ seed: 7311, systems: [miningBase], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.simTime = 10;
  state.player.miningBeam = { tierId: 'beam_mk1', dps: 18, range: 220, directToCargo: false };
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 40 });
  state.playerId = pilot.id;
  const cutter = sim.registry.get('mining');
  for (let i = 0; i < 14; i++) {
    state.tick++;
    const rock = sim.spawn({
      type: 'asteroid', pos: { x: 200 + i * 80, z: 0 }, radius: 12, mass: 200,
      hull: 40, hullMax: 40, collides: true,
      data: { typeId: 'ast_common_rock', oreHP: 40, oreHPMax: 40, yieldU: 14 },
    });
    cutter.applyMining(rock.id, 4000, SIM_DT, pilot.id);
    assert.equal(rock.alive, false, `rock ${i + 1} breaks`);
  }
  const looseOre = state.entityList.filter((e) => e.alive && e.type === 'pickup');
  assert.ok(looseOre.length >= 14, 'each rock leaves loose ore behind');
  for (const body of looseOre) {
    assert.equal(body.data.despawnAt, state.simTime + 90, 'ore keeps its own 90 s pickup lifetime');
  }
  const chunks = state.entityList.filter((e) => e.alive && e.data?.isChunk === true);
  assert.ok(chunks.length > 12 * 2, 'fourteen fractured rocks leave their chunks in flight');
  assert.ok(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap),
    'loose ore and mining chunks spend none of the structural fracture budget');
  assert.equal(livePiecesFit(state, PHYSICAL_BREAKUP_LAW.livePieceCap + 1), false,
    'the structural fracture limit itself is unchanged');
});

test('payloads that are not cargo pods stay out of the beam', () => {
  const panel = makePod({
    payloadType: 'cut_panel',
    commodityId: undefined,
    amount: undefined,
    salvagePool: { cmdty_scrap_metal: 4 },
  });
  const { state, bus, mining, events } = bootBeam([panel]);
  try {
    state.input.fireGroup = 2;
    holdTicks({ state, mining }, 90);

    assert.equal(panel.alive, true, 'a cut panel is not cracked open by the mining beam');
    assert.equal(events.start.length, 0, 'the beam never locks a non-cargo payload');
    assert.equal(events.podSplit.length, 0);
  } finally {
    bus.clear();
  }
});

// Q06 (SIM-13a): the pickup gather (pickupsNearPlayer) and the beam gather (mineablesNearShip)
// share the published step grid instead of the legacy spatial hash. These cases drive the real
// mining consumer (update -> beam acquisition / pickup sweep) with the grid published after the
// real roster is in place, never queryStepCandidates alone.

function publishedHoldTick({ state, mining }) {
  buildStepSpatialQuery(state);
  state.input.fireGroup = 2;
  mining.update(SIM_DT, state);
  state.simTime += SIM_DT;
  state.tick += 1;
}

test('published beam search stays local and acquires a pod spawned after publication', t => {
  const sim = createSimulation({ seed: SEED, systems: [miningBase], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 6, mass: 40 });
  state.playerId = pilot.id;
  state.input.aimAngle = 0;
  const cutter = sim.registry.get('mining');
  const spawnPod = x => {
    const { type, radius, mass, hull, hullMax, data } = makePod();
    return sim.spawn({ type, pos: { x, z: 0 }, radius, mass, hull, hullMax, data, collides: true });
  };
  spawnPod(10000);
  buildStepSpatialQuery(state);
  assert.equal(cutter._acquireTarget(pilot, MK1.range, state), null);
  assert.equal(cutter._diag.targetCandidates, 1, 'only the pilot is in range');
  const fresh = spawnPod(40);
  assert.equal(cutter._acquireTarget(pilot, MK1.range, state), fresh);
  assert.equal(cutter._diag.targetCandidates, 2, 'the new pod enters the same tick exactly once');
});

test('published grid: a live pod moved onto the exact beam edge in the same step splits once', () => {
  const pod = makePod();
  // Exact beam law (unchanged): dist <= range + pod radius. The pod is binned 17 WU beyond the
  // edge, then moved onto it within the same step and synced before the mining consumer runs.
  const edgeX = MK1.range + pod.radius;
  pod.pos.x = edgeX + 17;
  const { state, bus, mining, events } = bootBeam([pod]);
  try {
    const budget = Math.ceil(100 / (MK1.dps * SIM_DT)) + 8;
    let splitTick = -1;
    for (let i = 0; i < budget; i++) {
      buildStepSpatialQuery(state);
      assert.equal(hasStepSpatialQuery(state), true, 'the gather runs on the published grid');
      if (i === 0) {
        pod.pos.x = edgeX;
        syncStepSpatialQuery(state, SIM_DT);
      }
      state.input.fireGroup = 2;
      mining.update(SIM_DT, state);
      state.simTime += SIM_DT;
      state.tick += 1;
      if (!pod.alive) { splitTick = i + 1; break; }
    }
    assert.ok(splitTick > 0 && splitTick <= budget, `pod on the exact edge must split (tick ${splitTick})`);
    assert.equal(events.podSplit.length, 1, 'the edge pod splits exactly once');
    assert.equal(events.start.length, 1);
    assert.equal(events.start[0].verb, 'split');
    const spilled = state.entityList.filter(
      (e) => e.type === 'pickup' && e.data && e.data.commodityId === 'cmdty_ore_iron');
    assert.equal(spilled.reduce((sum, e) => sum + e.data.amount, 0), 12,
      'the published-lane split spills the whole manifest, no duplicate commodity');
    for (let i = 0; i < 30; i++) publishedHoldTick({ state, mining });
    assert.equal(events.podSplit.length, 1, 'held published ticks after the split do not re-split');
  } finally {
    bus.clear();
  }
});

test('published grid: a pod one step beyond the exact beam edge never locks or splits', () => {
  const pod = makePod();
  pod.pos.x = MK1.range + pod.radius + 1;
  const { state, bus, mining, events } = bootBeam([pod]);
  try {
    for (let i = 0; i < 90; i++) publishedHoldTick({ state, mining });
    assert.equal(pod.alive, true, 'just outside the exact edge the beam cannot reach the pod');
    assert.equal(events.start.length, 0, 'the beam never locks past its exact range');
    assert.equal(events.podSplit.length, 0);
  } finally {
    bus.clear();
  }
});

test('published grid: a wreck already in the nearby lane is not counted twice by the wreck merge', () => {
  const wreck = {
    id: 7, type: 'wreck', alive: true, pos: { x: 280, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 10, mass: 300, hull: 200, hullMax: 200, collides: true,
    data: { salvagePool: { cmdty_scrap_metal: 20 } },
  };
  const { state, bus, mining, events } = bootBeam([wreck]);
  try {
    // Inside the gather radius (range + pad) but outside the exact beam edge (range + radius):
    // a candidate the acquisition scan counts, never a lock.
    publishedHoldTick({ state, mining });
    publishedHoldTick({ state, mining });
    assert.equal(mining._diag.targetSpatialQueries, 1, 'the mineable gather used the published lane');
    assert.equal(mining._diag.targetCandidates, 2,
      'player + the single wreck: the wreck merge dedups by id against the published lane');
    assert.equal(wreck.alive, true);
    assert.equal(events.podSplit.length, 0);
  } finally {
    bus.clear();
  }
});

for (const publishedGrid of [false, true]) {
  test(`pickup magnet gather ${publishedGrid ? 'with' : 'without'} a published grid still magnetizes the pickup`, () => {
    const pickup = {
      id: 3, type: 'pickup', alive: true, pos: { x: 0, z: 40 }, vel: { x: 0, z: 0 }, rot: 0,
      radius: 2.2, mass: 1,
      data: { kind: 'ore', commodityId: 'cmdty_ore_iron', amount: 3 },
    };
    const { state, bus, mining } = bootBeam([pickup]);
    try {
      assert.equal(hasStepSpatialQuery(state), false, 'no grid is published before the step');
      for (let i = 0; i < 3; i++) {
        if (publishedGrid) buildStepSpatialQuery(state);
        state.input.fireGroup = 2;
        mining.update(SIM_DT, state);
        state.simTime += SIM_DT;
        state.tick += 1;
      }
      assert.equal(mining._diag.pickupSpatialQueries, publishedGrid ? 1 : 0,
        publishedGrid
          ? 'the pickup gather reused the published grid'
          : 'the unpublished gather took the explicit fallback');
      assert.ok(mining._diag.pickupsMagnetized >= 1,
        'the loose pickup is magnetized through the mining consumer either way');
      assert.equal(pickup.alive, true, 'outside the scoop radius the pickup drifts, it is not collected');
      assert.equal(state.entityList.length, 2, 'the borrowed fallback roster is never mutated by the gather');
    } finally {
      bus.clear();
    }
  });
}
