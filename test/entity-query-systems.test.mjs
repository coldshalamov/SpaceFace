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
import { archiveRedaction, ARCHIVE_TAG } from '../src/systems/faction_archive.js';
import { vaelLiens, VAEL_TAG, lienAnchorFor } from '../src/systems/faction_vael.js';
import { factionHelix, HELIX_TAG } from '../src/systems/faction_helix.js';
import { factionMeridian, MERIDIAN_DESK_TAG } from '../src/systems/faction_meridian.js';
import { ARCHIVE_INDEX_HEAD } from '../src/data/factions/archive.js';
import { VAEL_LIEN, VAEL_OVERRIDE_HEAD } from '../src/data/factions/vael.js';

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

// ── C3: faction systems ─────────────────────────────────────────────────────
// Each faction scenario runs its own system by hand (no core step, so nothing else moves) once
// over fresh lanes with SF_QUERY_VERIFY on and once with the index forced stale, which drives
// every converted read (and the censor and lien-mass corpse passes) down the list walk.

function factionRig(seed, sector) {
  const sim = createSimulation({ seed });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sector;
  const spawn = (spec) => sim.spawn({
    vel: { x: 0, z: 0 }, radius: 8, mass: 20, hull: 50, hullMax: 50, collides: true, team: 1, ...spec,
  });
  return { sim, state, spawn };
}

function driveSystem(state, system, { stale, verify }) {
  const dt = 1 / 60;
  return (n) => {
    for (let i = 0; i < n; i++) {
      if (stale) forceStale(state);
      state.tick += 1;
      state.simTime += dt;
      system.update(dt, state);
      if (verify) auditEntityQueries(state);
    }
  };
}

function rowsOf(state, fields) {
  const rows = [];
  for (const e of state.entityList) {
    const d = e.data || {};
    rows.push([e.id, e.type, e.alive !== false, e.pos.x, e.pos.z, e.vel.x, e.vel.z, e.mass,
      ...fields.map((f) => (d[f] === undefined ? null : d[f]))]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  return JSON.stringify(rows);
}

function archiveScenario({ stale }) {
  const { sim, state, spawn } = factionRig(611, 'sector_pallas_drift');
  const player = spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12,
    data: { name: 'PLAYER', lineHeadId: ARCHIVE_INDEX_HEAD.id } });
  state.playerId = player.id;
  const relic = spawn({ type: 'payload', pos: { x: 60, z: 0 }, data: { name: 'Folio', worldRecordId: 'rec_folio' } });
  player.tether = { active: true, targetId: relic.id };
  spawn({ type: 'station', factionId: 'faction_archive', pos: { x: 300, z: 0 }, radius: 40, data: { name: 'Reading Room' } });
  spawn({ type: 'station', factionId: 'faction_reach', pos: { x: 4000, z: 0 }, radius: 40, data: { name: 'Elsewhere' } });
  for (let i = 0; i < 6; i++) spawn({ type: 'asteroid', pos: { x: 1000 + i * 50, z: 500 } });
  const censorA = spawn({ type: 'ship', factionId: 'faction_archive', pos: { x: 200, z: 100 },
    data: { censorFrigate: true, archiveFieldCast: true, fieldUntil: 1e9 } });
  const censorB = spawn({ type: 'ship', pos: { x: -200, z: 100 }, data: { censorFrigate: true } });
  spawn({ type: 'drone', pos: { x: 600, z: 0 }, radius: 5, mass: 2, data: { pageDrone: true } });
  spawn({ type: 'drone', factionId: 'faction_archive', pos: { x: 320, z: 60 },
    data: { archiveCourier: true, courierName: 'SKIFF', courierUntil: 1e9 } });
  sim.step();
  const system = Object.create(archiveRedaction);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const reads = [];
  sim.bus.on('archive:indexRead', (p) => reads.push(p.targetId));
  const run = driveSystem(state, system, { stale, verify: !stale });
  const fields = ['redacted', 'enginesDark', 'departing', 'droneCopies', 'copyT', 'indexScanT', 'indexScanId'];
  const trace = [];
  const snap = (label) => trace.push([label, rowsOf(state, fields), JSON.stringify(state.archive),
    JSON.stringify([...system._pulseAt])]);
  run(60); snap('pulsed');
  const keyB = `${censorB.id}:${censorB.occupantGeneration}`;
  const pulsedB = system._pulseAt.has(keyB);
  censorB.alive = false; // a corpse in the list drops its pulse latch
  run(9); snap('corpse');
  const droppedB = !system._pulseAt.has(keyB);
  sim.helpers.removeEntity(censorB.id, { immediate: true });
  censorA.data.fieldUntil = state.simTime + 1; // the cast ages out through the field pass
  run(240); snap('aged');
  const marks = { pulsedB, droppedB, reads: reads.length, redacted: state.archive.accessions.some((r) => r.kind === 'redacted') };
  sim.dispose();
  return { trace, marks };
}

test('C3 archive: desks, censors (corpse latch cleanup), page drones, couriers, field cast and Index Head match the walk', () => {
  const lean = withVerify(() => archiveScenario({ stale: false }));
  const walk = archiveScenario({ stale: true });
  assert.deepEqual(lean.trace, walk.trace);
  assert.deepEqual(lean.marks, walk.marks);
  assert.equal(lean.marks.pulsedB, true, 'the second censor pulsed');
  assert.equal(lean.marks.droppedB, true, 'its corpse dropped the latch');
  assert.ok(lean.marks.reads >= 1, 'the Index Head read its held body');
  assert.ok(lean.marks.redacted, 'a censor redacted the pilot');
});

test('C3 archive: the dormant-arena gate answers like the old list walk', () => {
  withVerify(() => {
    const { sim, state, spawn } = factionRig(613, 'arena');
    try {
      const player = spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: {} });
      state.playerId = player.id;
      for (let i = 0; i < 5; i++) spawn({ type: 'asteroid', pos: { x: 100 * i, z: 300 } });
      sim.step();
      const system = Object.create(archiveRedaction);
      system.init({ state, bus: sim.bus, helpers: sim.helpers });
      const oldGate = () => state.entityList.some((e) => e && e.alive !== false
        && (e.data?.lineHeadId === ARCHIVE_INDEX_HEAD.id || e.data?.pageDrone || e.data?.archiveFieldCast === true
          || e.data?.redacted === true || e.data?.enginesDark === true || system._deskKind(e)));
      const check = (want) => {
        assert.equal(oldGate(), want);
        assert.equal(system._anyArchiveBody(state), want);
        forceStale(state);
        assert.equal(system._anyArchiveBody(state), want);
        sim.spawn({ type: 'fx', pos: { x: 0, z: 0 }, radius: 1 }); // a core spawn re-syncs the index
      };
      check(false);
      const plain = spawn({ type: 'station', factionId: 'faction_reach', pos: { x: 900, z: 0 }, data: {} });
      check(false);
      system._redact(state, player, plain); // writes the crumbs on the pilot, then re-tags it
      check(true);
      system._lift(state, false);
      check(false);
      const drone = spawn({ type: 'drone', pos: { x: 50, z: 0 }, data: { pageDrone: true } });
      check(true);
      drone.alive = false;
      check(false);
      spawn({ type: 'ship', pos: { x: 70, z: 0 }, data: { lineHeadId: ARCHIVE_INDEX_HEAD.id } });
      check(true);
    } finally {
      sim.dispose();
    }
  });
});

function vaelScenario({ stale }) {
  const { sim, state, spawn } = factionRig(612, 'sector_veil_nebula');
  const player = spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, mass: 24, data: { name: 'PLAYER' } });
  state.playerId = player.id;
  state.missions.active = [{ id: 'm_contract', kind: 'contract' }];
  spawn({ type: 'ship', factionId: 'faction_vael', pos: { x: 100, z: 0 }, radius: 18, mass: 60,
    data: { overrideTender: true, role: 'override-tender', name: 'Override Tender' } });
  const mark = spawn({ type: 'ship', team: 2, pos: { x: 400, z: 0 }, data: { name: 'Mark' } });
  spawn({ type: 'ship', team: 2, pos: { x: -600, z: 0 }, mass: 30, data: { lienMass: 7 } }); // phantom tonnes
  const holder = spawn({ type: 'ship', pos: { x: 0, z: 900 }, data: { lineHeadId: VAEL_OVERRIDE_HEAD.id } });
  const held = spawn({ type: 'wreck', pos: { x: 60, z: 900 } });
  holder.tether = { active: true, targetId: held.id };
  for (let i = 0; i < 6; i++) spawn({ type: 'asteroid', pos: { x: -1000 - i * 50, z: 500 } });
  sim.step();
  const system = Object.create(vaelLiens);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const transfers = [];
  sim.bus.on('vael:lienTransferred', (p) => transfers.push(p.toId));
  const run = driveSystem(state, system, { stale, verify: !stale });
  const fields = ['lienMass', 'lienAnchor', 'hostId', 'detached', 'lienReleased'];
  const trace = [];
  const snap = (label) => trace.push([label, rowsOf(state, fields), JSON.stringify(state.vael)]);
  run(Math.ceil(VAEL_LIEN.telegraphS * 60) + 12); snap('clamped');
  const anchor = lienAnchorFor(state, player.id);
  const clamped = !!anchor;
  if (anchor) {
    // Fling it into the mark: one step to tear free, one to land the debt.
    anchor.pos.x = mark.pos.x - 10; anchor.pos.z = mark.pos.z;
    anchor.vel.x = 80; anchor.vel.z = 0;
  }
  run(3); snap('flung');
  run(30); snap('riding');
  const marks = { clamped, transfers: transfers.slice(), markMass: mark.data.lienMass ?? null };
  sim.dispose();
  return { trace, marks };
}

test('C3 vael: tenders, anchors, the transfer hunt, the phantom sweep and Override Heads match the walk', () => {
  const lean = withVerify(() => vaelScenario({ stale: false }));
  const walk = vaelScenario({ stale: true });
  assert.deepEqual(lean.trace, walk.trace);
  assert.deepEqual(lean.marks, walk.marks);
  assert.equal(lean.marks.clamped, true, 'the tender clamped the pilot');
  assert.equal(lean.marks.transfers.length, 1, 'the flung anchor passed the debt on');
  assert.ok(lean.marks.markMass > 0, 'the mark carries the tonnes');
});

function lienCorpseScenario({ stale }) {
  const { sim, state, spawn } = factionRig(614, 'sector_veil_nebula');
  const player = spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: {} });
  state.playerId = player.id;
  const host = spawn({ type: 'ship', team: 2, pos: { x: 500, z: 0 }, mass: 40, data: {} });
  sim.step();
  const system = Object.create(vaelLiens);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const anchor = system._clampLien(state, host, null);
  system._tickAnchors(state, 1 / 60);
  // Hull and metal die together, and a foreign list write makes core rebuild the lanes before
  // the next pass: the rebuild drops both corpses from every lane, yet they still sit in the list.
  host.alive = false;
  anchor.alive = false;
  state.entityIndex._sourceLength = -1;
  sim.spawn({ type: 'fx', pos: { x: 0, z: 0 }, radius: 1 });
  if (stale) forceStale(state);
  else assert.equal(entityIndexFresh(state), true);
  system._tickAnchors(state, 1 / 60);
  const out = [host.mass, host.data.lienMass];
  sim.dispose();
  return out;
}

test('C3 vael: a clamped corpse a lane rebuild dropped still sheds its phantom tonnes', () => {
  const lean = withVerify(() => lienCorpseScenario({ stale: false }));
  const walk = lienCorpseScenario({ stale: true });
  assert.deepEqual(lean, walk);
  assert.deepEqual(walk, [40, 0], 'the walk strips the corpse');
});

function helixScenario({ stale }) {
  const { sim, state, spawn } = factionRig(615, 'sector_helix_test');
  const player = spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, data: { name: 'PLAYER' } });
  state.playerId = player.id;
  spawn({ type: 'ship', factionId: 'faction_helix', pos: { x: 2000, z: 0 }, radius: 30,
    data: { helixAudit: true, helixDeskId: 'desk:authored', name: 'DESK' } });
  spawn({ type: 'ship', factionId: 'faction_reach', pos: { x: 510, z: 0 }, data: { name: 'Hauler' } });
  spawn({ type: 'ship', factionId: 'faction_reach', pos: { x: 520, z: 10 }, data: { name: 'Twin' } });
  spawn({ type: 'drone', factionId: 'faction_helix', pos: { x: 500, z: 20 }, radius: 3, mass: 2, data: { lienDrone: true } });
  spawn({ type: 'drone', factionId: 'faction_helix', pos: { x: 25, z: 0 }, radius: 3, mass: 2, data: { lienDrone: true } });
  spawn({ type: 'ship', factionId: 'faction_reach', pos: { x: -300, z: 0 }, data: { lienStuck: 99999, lienMassT: 6 } });
  for (let i = 0; i < 6; i++) spawn({ type: 'asteroid', pos: { x: -1000 - i * 50, z: 500 } });
  sim.step();
  const system = Object.create(factionHelix);
  system.init({ state, bus: sim.bus, helpers: sim.helpers });
  const filed = [];
  sim.bus.on('helix:lienFiled', (p) => filed.push(p.shipId));
  const run = driveSystem(state, system, { stale, verify: !stale });
  const fields = ['lienStuck', 'lienMassT', 'lienFiledCr', 'lienOn', 'lienAtS', 'helixDeskId'];
  const trace = [];
  const snap = (label) => trace.push([label, rowsOf(state, fields), JSON.stringify(state.helix)]);
  run(5); snap('stuck');
  run(12 * 60 + 10); snap('filed');
  const marks = { filed: filed.slice(), desks: Object.keys(state.helix.desks) };
  sim.dispose();
  return { trace, marks };
}

test('C3 helix: stale stamps, lien drones, the hull hunt and desk discovery match the walk', () => {
  const lean = withVerify(() => helixScenario({ stale: false }));
  const walk = helixScenario({ stale: true });
  assert.deepEqual(lean.trace, walk.trace);
  assert.deepEqual(lean.marks, walk.marks);
  assert.equal(lean.marks.filed.length, 2, 'both drones stuck and filed');
  assert.ok(lean.marks.desks.includes('desk:authored'), 'the authored desk was discovered');
});

test('C3 helix: a pilot that is not a ship keeps the hunt on the list walk', () => {
  const { sim, state, spawn } = factionRig(616, 'sector_helix_test');
  try {
    const ship = spawn({ type: 'ship', pos: { x: 10, z: 0 }, data: {} });
    const pilot = spawn({ type: 'drone', team: 0, pos: { x: 0, z: 0 }, data: {} });
    sim.step();
    const system = Object.create(factionHelix);
    system.init({ state, bus: sim.bus, helpers: sim.helpers });
    state.playerId = ship.id;
    assert.deepEqual(ids(system._lienHuntRows(state, state.entityList)), [ship.id]);
    state.playerId = pilot.id;
    assert.equal(system._lienHuntRows(state, state.entityList), state.entityList);
  } finally {
    sim.dispose();
  }
});

test('C3 meridian: the desk census over the station/exchange lane matches the walk', () => {
  withVerify(() => {
    const { sim, state, spawn } = factionRig(617, 'sector_mts_test');
    try {
      spawn({ type: 'station', factionId: 'faction_mts', pos: { x: 100, z: 0 }, radius: 30, data: { name: 'A' } });
      spawn({ type: 'station', factionId: 'faction_reach', pos: { x: 200, z: 0 }, radius: 30, data: {} });
      spawn({ type: 'station', factionId: 'faction_mts', pos: { x: 300, z: 0 }, radius: 30, data: { isGate: true } });
      spawn({ type: 'payload', pos: { x: 400, z: 0 }, data: { meridianExchange: true } });
      const dead = spawn({ type: 'station', factionId: 'faction_mts', pos: { x: 500, z: 0 }, radius: 30, data: {} });
      for (let i = 0; i < 5; i++) spawn({ type: 'asteroid', pos: { x: i * 60, z: 400 } });
      sim.step();
      dead.alive = false;
      const system = Object.create(factionMeridian);
      system.init({ state, bus: sim.bus, helpers: sim.helpers });
      const lean = ids(system._desks(state, state.entityList));
      forceStale(state);
      assert.deepEqual(lean, ids(system._desks(state, state.entityList)));
      assert.equal(lean.length, 2, 'the MTS station and the flagged exchange');
      assert.deepEqual(ids(system._desks(state, [...state.entityList])), lean, 'a copied list keeps its own rows');
    } finally {
      sim.dispose();
    }
  });
});

test('C3 registers one tag lane per faction and stays inside the tag budget', () => {
  const tags = registeredEntityTags();
  for (const tag of [ARCHIVE_TAG, VAEL_TAG, HELIX_TAG, MERIDIAN_DESK_TAG]) {
    assert.equal(tags.filter((t) => t === tag).length, 1, `${tag} registered once`);
  }
  assert.ok(tags.length <= 30, `tag lanes ${tags.length} within the 30-bit mask`);
});
