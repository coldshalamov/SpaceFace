// Systems moved off full entity walks onto the entity query API (lean sim C2). Each conversion is
// checked two ways: the SF_QUERY_VERIFY cross-check (every query equals the full walk, and the
// per-step audit re-proves every tag lane) and a differential run against the same scenario with
// the index forced stale, which drives every converted read down its original list walk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import {
  auditEntityQueries, entityIndexFresh, queryTagged, registeredEntityTags, setEntityQueryVerify, syncEntityTags,
} from '../src/core/entityQuery.js';
import {
  lineHeads, LINE_HEAD_TAG, TRAIN_OF_TAG, BARBED_TAG, HUSH_HELD_BY_TAG, STAPLED_TO_TAG,
} from '../src/systems/lineHeads.js';
import { ships as shipsPrototype } from '../src/systems/ships.js';
import {
  lootShards, CATCH_NET_TAG, JETTISONED_POD_TAG, JETTISONED_CARGO_PAYLOAD_TYPE, OUTLAW_CATCH_NET_TYPE,
} from '../src/systems/lootShards.js';
import { lawWitnessesNear, SENSOR_BLOCKING_TAG } from '../src/systems/lawSecurity.js';
import { LATCH_NINE_TENDER_TAG, resolveLatchNinePresenceByQuery } from '../src/systems/latchNine.js';
import { resolveLatchNinePresence } from '../src/data/latchNine.js';

const ids = (rows) => rows.map((e) => e.id);

// Drive every converted read down the original walk: an index whose source stamp no longer
// matches the list is not fresh, so queries walk and the raw-tag gates fall back.
function forceStale(state) {
  state.entityIndex._sourceLength = -1;
  assert.equal(entityIndexFresh(state), false);
}

function withVerify(fn) {
  setEntityQueryVerify(true);
  try { return fn(); } finally { setEntityQueryVerify(false); }
}

test('C2 registers its tag lanes once and stays inside the tag budget', () => {
  const tags = registeredEntityTags();
  for (const tag of [LINE_HEAD_TAG, TRAIN_OF_TAG, BARBED_TAG, HUSH_HELD_BY_TAG, STAPLED_TO_TAG,
    CATCH_NET_TAG, JETTISONED_POD_TAG, SENSOR_BLOCKING_TAG, LATCH_NINE_TENDER_TAG]) {
    assert.equal(tags.filter((t) => t === tag).length, 1, `${tag} registered once`);
  }
  assert.ok(tags.length <= 30, `tag lanes ${tags.length} within the 30-bit mask`);
});

// ── lineHeads ────────────────────────────────────────────────────────────────

function lineHeadScenario({ stale }) {
  const sim = createSimulation({ seed: 501 });
  const { state } = sim;
  state.mode = 'flight';
  const spawn = (spec) => sim.spawn({ vel: { x: 0, z: 0 }, radius: 6, mass: 20, ...spec });
  const holder = (headId, x, extra = {}) => spawn({
    type: 'ship', pos: { x, z: 0 }, radius: 10, mass: 60, ...extra,
    data: { lineHeadId: headId, ...(extra.data || {}) },
  });
  // COUPLER: a held rock with six loose wrecks near it (four become cars).
  const coupler = holder('head_coupler', 0);
  const rock = spawn({ type: 'asteroid', pos: { x: 100, z: 0 }, radius: 12, mass: 400 });
  const wrecks = [];
  for (let i = 0; i < 6; i++) wrecks.push(spawn({ type: 'wreck', pos: { x: 100 + 20 * Math.cos(i), z: 30 * Math.sin(i) } }));
  coupler.tether = { active: true, targetId: rock.id };
  // BARB (Storied: panics the wing): a light drone and two wingmates.
  const barb = holder('head_barb', 1000, { data: { derived: { lineHead: { panicWingmen: true } } } });
  const prey = spawn({ type: 'drone', pos: { x: 1100, z: 0 }, mass: 10, factionId: 'faction_reach' });
  const wing = [spawn({ type: 'ship', pos: { x: 1150, z: 40 }, mass: 30, factionId: 'faction_reach' }),
    spawn({ type: 'drone', pos: { x: 1120, z: -60 }, mass: 8, factionId: 'faction_reach' })];
  barb.tether = { active: true, targetId: prey.id };
  // HUSH: a held rock gets the veil.
  const hush = holder('head_hush', 2000);
  const veiled = spawn({ type: 'asteroid', pos: { x: 2100, z: 0 }, radius: 9, mass: 200 });
  hush.tether = { active: true, targetId: veiled.id };
  // EVIDENCE CLAMP: a held pod touching a heavy wall staples to it in two steps.
  const clamp = holder('head_evidence_clamp', 3000, { data: { derived: { lineHead: { stapleTimeS: 1 / 30 } } } });
  const pod = spawn({ type: 'payload', pos: { x: 3100, z: 0 }, radius: 5, mass: 15 });
  const wall = spawn({ type: 'station', pos: { x: 3110, z: 0 }, radius: 6, mass: 5000 });
  clamp.tether = { active: true, targetId: pod.id };
  // SYMPATHY: holder and held converge on shared momentum.
  const sympathy = holder('head_sympathy', 4000, { vel: { x: 30, z: 0 } });
  const drift = spawn({ type: 'wreck', pos: { x: 4100, z: 0 }, vel: { x: -10, z: 5 }, mass: 40 });
  sympathy.tether = { active: true, targetId: drift.id };
  // A fixed level piece carrying a head never opens the gate.
  spawn({ type: 'station', pos: { x: 9000, z: 0 }, _noMesh: true, data: { lineHeadId: 'head_coupler' } });
  sim.step();

  const system = Object.create(lineHeads);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const run = (n) => {
    for (let i = 0; i < n; i++) {
      if (stale) forceStale(state);
      system.update(1 / 60, state);
      if (!stale) auditEntityQueries(state);
    }
  };
  const trace = [];
  const snap = (label) => {
    const rows = [];
    for (const e of state.entityList) {
      const d = e.data || {};
      rows.push([e.id, e.alive !== false, e.pos.x, e.pos.z, e.vel.x, e.vel.z, d.trainOf ?? null, d.trainSlot ?? null,
        d.barbed ?? null, d.barbPanicked ?? null, d.signatureHidden ?? null, d.hushHeldBy ?? null,
        d.stapledTo ?? null, d.stapledAnchor ?? null, d.stapleT ?? null]);
    }
    rows.sort((a, b) => a[0] - b[0]);
    trace.push([label, rows]);
  };
  run(4); snap('held');
  const marks = {
    cars: wrecks.filter((w) => w.data?.trainOf === coupler.id).length,
    barbed: prey.data?.barbed === barb.id,
    panicked: wing.every((w) => w.data?.barbPanicked === prey.id),
    hushed: veiled.data?.hushHeldBy === hush.id && veiled.data?.signatureHidden === true,
    stapled: pod.data?.stapledTo === wall.id,
  };
  // A car dies (its marker stays on the corpse until the line lets go), then every line drops.
  const deadCar = wrecks.find((w) => w.data?.trainOf === coupler.id);
  deadCar.alive = false;
  run(2); snap('corpse');
  coupler.tether.active = false;
  barb.tether.active = false;
  hush.tether.active = false;
  run(2); snap('released');
  const corpseReleased = deadCar.data?.trainOf == null;
  // The player-equip path clears a head: the holder lane drops it with the stamp.
  delete sympathy.data.lineHeadId;
  syncEntityTags(state, sympathy);
  run(2); snap('unequipped');
  const result = { trace, marks, corpseReleased, holders: stale ? null : ids(queryTagged(state, LINE_HEAD_TAG)) };
  sim.dispose();
  return result;
}

test('lineHeads: tag-lane gate and walks give the list walk\'s exact result, corpses and releases included', () => {
  const lean = withVerify(() => lineHeadScenario({ stale: false }));
  const walk = lineHeadScenario({ stale: true });
  assert.deepEqual(lean.marks, { cars: 4, barbed: true, panicked: true, hushed: true, stapled: true },
    'every head did its work (the scenario is not vacuous)');
  assert.equal(lean.corpseReleased, true, 'a dead car still loses its marker when the line lets go');
  assert.deepEqual(walk.marks, lean.marks);
  assert.deepEqual(lean.trace, walk.trace, 'positions, velocities and every marker match the walk, step by step');
  assert.equal(lean.holders.length, 5, 'four live holders plus the tagged _noMesh wall (the gate reads past it) after the unequip');
});

test('lineHeads: an idle world opens no gate and touches nothing', () => {
  withVerify(() => {
    const sim = createSimulation({ seed: 9 });
    try {
      sim.state.mode = 'flight';
      for (let i = 0; i < 20; i++) sim.spawn({ type: i % 2 ? 'ship' : 'asteroid', pos: { x: i * 50, z: 0 }, radius: 4 });
      sim.step();
      const system = Object.create(lineHeads);
      system.init({ state: sim.state, bus: sim.bus, helpers: sim.helpers });
      let ticked = 0;
      for (const name of ['_tickCouplerTrains', '_tickBarbDrags', '_tickHushVeils', '_tickStaples', '_tickSympathy']) {
        system[name] = () => { ticked++; };
      }
      system.update(1 / 60, sim.state);
      assert.equal(ticked, 0);
    } finally {
      sim.dispose();
    }
  });
});

test('ships.recomputeEntity equip and unequip keep the lineHead tag lane exact', () => {
  withVerify(() => {
    const sim = createSimulation({ seed: 77 });
    try {
      const { state } = sim;
      state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: ['mod_line_head_coupler', null, null, null, null, null] }];
      state.player.activeShipIndex = 0;
      const hull = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 12, mass: 100,
        data: { defId: 'ship_kestrel', fittings: [], ai: {}, intent: {} } });
      state.playerId = hull.id;
      sim.step();
      const ships = Object.assign({}, shipsPrototype, { _instSeq: 0 });
      ships.init({ state, bus: sim.bus, helpers: sim.helpers });
      assert.deepEqual(ids(queryTagged(state, LINE_HEAD_TAG)), []);
      ships.recomputeEntity(hull.id, state.player.ownedShips[0].fittings);
      assert.equal(hull.data.lineHeadId, 'head_coupler');
      assert.deepEqual(ids(queryTagged(state, LINE_HEAD_TAG)), [hull.id], 'equip joins the lane');
      auditEntityQueries(state);
      state.player.ownedShips[0].fittings = [null, null, null, null, null, null];
      ships.recomputeEntity(hull.id, state.player.ownedShips[0].fittings);
      assert.equal(hull.data.lineHeadId, undefined);
      assert.deepEqual(ids(queryTagged(state, LINE_HEAD_TAG)), [], 'unequip leaves the lane');
      auditEntityQueries(state);
    } finally {
      sim.dispose();
    }
  });
});

// ── lootShards catch nets ────────────────────────────────────────────────────

function catchNetScenario({ stale, withNet }) {
  const sim = createSimulation({ seed: 148 });
  const { state } = sim;
  state.mode = 'flight';
  const pods = [];
  for (let i = 0; i < 4; i++) {
    pods.push(sim.spawn({ type: 'payload', pos: { x: 10 * i, z: 0 }, vel: { x: 5, z: 1 }, radius: 3, mass: 20,
      data: { payloadType: JETTISONED_CARGO_PAYLOAD_TYPE, commodityId: 'cmdty_ore', amount: 2 } }));
  }
  sim.spawn({ type: 'payload', pos: { x: 500, z: 0 }, radius: 3, data: { payloadType: 'cut_panel' } });
  for (let i = 0; i < 6; i++) sim.spawn({ type: 'ship', pos: { x: 200 + 30 * i, z: 90 }, radius: 8 });
  if (withNet) {
    sim.spawn({ type: 'ship', pos: { x: 12, z: 0 }, radius: 14, data: { outlawCatchNet: true } });
    sim.spawn({ type: 'payload', pos: { x: 31, z: 0 }, radius: 4, data: { payloadType: OUTLAW_CATCH_NET_TYPE } });
  }
  sim.step();
  const events = [];
  sim.bus.on('cargo:caughtByNet', (p) => events.push([p.podId, p.netId]));
  const system = Object.create(lootShards);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const latch = [];
  for (let t = 0; t < 40; t++) {
    state.tick = (state.tick | 0) + 1;
    if (stale) forceStale(state);
    system._catchPodsInNets(state);
    if (!stale) auditEntityQueries(state);
    latch.push([state.lootShardsRuntime?.catchNetsQuietLatched ?? null, system._catchNetsQuiet && system._catchNetsQuiet.armedTick]);
    if (t === 20) pods[3].data.caughtByNet = true;
  }
  const caught = pods.map((p) => [p.id, p.data.caughtByNet ?? null, p.data.caughtByNetId ?? null]);
  sim.bus.flush?.();
  sim.dispose();
  return { events, caught, latch };
}

test('lootShards: the catch-net tag gate settles exactly as the lane census, with and without nets', () => {
  for (const withNet of [false, true]) {
    const lean = withVerify(() => catchNetScenario({ stale: false, withNet }));
    const walk = catchNetScenario({ stale: true, withNet });
    assert.deepEqual(lean, walk, `withNet=${withNet}`);
    if (withNet) assert.ok(lean.events.length > 0 || lean.caught.some((row) => row[1] === true), 'nets caught pods');
  }
});

// ── lawSecurity witness occluder plan ───────────────────────────────────────

function witnessScenario({ stale }) {
  const sim = createSimulation({ seed: 151 });
  const { state } = sim;
  state.mode = 'flight';
  const witnesses = [];
  // Lawful hulls in a ring; cover sits between some of them and the incident.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    witnesses.push(sim.spawn({ type: 'ship', pos: { x: Math.cos(a) * 300, z: Math.sin(a) * 300 }, radius: 8,
      data: { ai: { lawful: true }, lawWitness: true } }));
  }
  sim.spawn({ type: 'station', pos: { x: 150, z: 0 }, radius: 40 });
  sim.spawn({ type: 'wreck', pos: { x: 0, z: 150 }, radius: 30 });
  sim.spawn({ type: 'payload', pos: { x: -150, z: 0 }, radius: 35, data: { sensorBlocking: true } });
  const deadCover = sim.spawn({ type: 'wreck', pos: { x: 0, z: -150 }, radius: 35 });
  sim.step();
  deadCover.alive = false; // an unswept corpse never blocks
  if (stale) forceStale(state);
  const out = lawWitnessesNear(state, { pos: { x: 0, z: 0 }, radius: 600 });
  sim.dispose();
  return out.map((w) => w.entityId);
}

test('lawSecurity: the occluder plan from type queries and the sensorBlocking lane matches the Map walk', () => {
  const lean = withVerify(() => witnessScenario({ stale: false }));
  const walk = witnessScenario({ stale: true });
  assert.deepEqual(lean, walk);
  assert.ok(lean.length > 0 && lean.length < 8, `cover hides some witnesses (saw ${lean.length})`);
});

// ── latchNine presence ──────────────────────────────────────────────────────

test('latchNine: presence over the tender tag lane answers like the list walk', () => {
  withVerify(() => {
    const sim = createSimulation({ seed: 9 });
    try {
      const { state } = sim;
      for (let i = 0; i < 10; i++) sim.spawn({ type: 'ship', pos: { x: i * 40, z: 0 }, radius: 4 });
      sim.step();
      assert.deepEqual(ids(queryTagged(state, LATCH_NINE_TENDER_TAG)), []);
      assert.equal(resolveLatchNinePresenceByQuery(state), resolveLatchNinePresence(state));
      const tender = sim.spawn({ type: 'prop', pos: { x: 0, z: 0 }, radius: 10,
        data: { role: 'latch_nine', placeId: 'place_latch_nine' } });
      sim.spawn({ type: 'prop', pos: { x: 50, z: 0 }, radius: 10, data: { role: 'latch_nine', placeId: 'elsewhere' } });
      assert.deepEqual(ids(queryTagged(state, LATCH_NINE_TENDER_TAG)), [tender.id]);
      assert.deepEqual(resolveLatchNinePresenceByQuery(state), resolveLatchNinePresence(state));
      auditEntityQueries(state);
    } finally {
      sim.dispose();
    }
  });
});
