// R117 pins for src/systems/precursorMachines.js: local queries
// (lattice coupler, jury any-seen), the static sector site table, the courier
// pod lookup on the published payload lane, and the executor's single lazy
// manifest enumeration. NO_CHANGE sites (refreshMachineLabels,
// machineScanForSector, shepherdFieldAt) keep behavior pins below: they already
// ride the latched sector roster or fire only on protocol events.
// Rigs adapted from test/machineWaveB.test.mjs and test/sfq-machine-work.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MACHINE_SITES, MACHINE_KINDS, machineSitesForSector, advanceMachineProtocol, scannerMachineLabel,
} from '../src/data/precursorMachines.js';
import { COMMODITIES, COMMODITY_NAME_BY_ID } from '../src/data/commodities.js';
import { ensureAlienEcologyState } from '../src/data/alienEcologyState.js';
import { mulberry32, hash32 } from '../src/core/rng.js';
import {
  materializeMachineLayer, tickMachineLayer, shepherdFieldAt, refreshMachineLabels,
} from '../src/systems/precursorMachines.js';

function makeState(sectorId = 'sector_io_reach') {
  return {
    meta: { seed: 47 },
    simTime: 0,
    playerId: 1,
    entities: new Map(),
    entityList: [],
    player: { cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 500, capMass: 500 } },
    world: { currentSectorId: sectorId, sectors: {} },
  };
}

function makeWorld(state, { onGrant = null } = {}) {
  const emitLog = [];
  const granted = [];
  const world = {
    state,
    registry: {
      get: (name) => (name === 'ships'
        ? {
          grantModule: ({ defId }) => {
            granted.push(defId);
            if (onGrant) onGrant(defId);
            return true;
          },
        }
        : null),
    },
    helpers: {
      mulberry32,
      hash32,
      spawnEntity: (spec) => {
        const e = { ...spec, alive: true, occupantGeneration: 1, pos: { x: spec.pos.x, z: spec.pos.z } };
        e.id = state.entities.size + 100;
        if (!spec.vel) e.vel = { x: 0, z: 0 };
        state.entities.set(e.id, e);
        state.entityList.push(e);
        return e;
      },
      removeEntity: (id) => {
        const e = state.entities.get(id);
        if (e) e.alive = false;
      },
    },
    _toGlobal: (local) => ({ x: local.x, z: local.z }),
    _toLocal: (pos) => ({ x: pos.x, z: pos.z }),
    active: { dressing: [], pois: [] },
    bus: null,
  };
  world.bus = { emit: (type, p) => { emitLog.push({ type, p }); } };
  return { world, emitLog, granted };
}

// Player whose fittings reads are countable: each flag query reads
// data.fittings exactly once, so holder.reads counts module-def scans.
function addPlayer(state, x, z, initialFittings = []) {
  const holder = { arr: [...initialFittings], reads: 0 };
  const p = {
    id: state.playerId, type: 'player', alive: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, data: {},
  };
  Object.defineProperty(p.data, 'fittings', {
    configurable: true,
    enumerable: true,
    get: () => { holder.reads += 1; return holder.arr; },
    set: (v) => { holder.arr = v; },
  });
  state.entities.set(state.playerId, p);
  state.entityList.push(p);
  return { player: p, holder };
}

function machinesOf(state, kind) {
  return state.entityList.filter((e) => e.type === 'machine'
    && e.data && e.data.machine && e.data.machine.kind === kind);
}

function commsWith(emitLog, needle) {
  return emitLog.filter((e) => e.type === 'comms:log' && e.p.text && e.p.text.includes(needle));
}

// Minimal ready index: published payload lane + sector buckets, the two lanes
// machineScanForSector latches on. Lets enumeration pins prove the fat
// entityList is not walked when the lane answers.
function installFakeIndex(state, payloads = []) {
  const bySectorId = new Map();
  for (const e of state.entityList) {
    if (!e || !e.homeSectorId) continue;
    let bucket = bySectorId.get(e.homeSectorId);
    if (!bucket) { bucket = new Set(); bySectorId.set(e.homeSectorId, bucket); }
    bucket.add(e);
  }
  const index = {
    __spacefaceEntityIndexV1: true,
    ready: true,
    version: 7,
    laneEpoch: 0,
    laneVersions: { machines: 3, sectorMemberships: 4, payloads: 2 },
    payloads: [...payloads],
    bySectorId,
  };
  state.entityIndex = index;
  return index;
}

// Run fn with obj[key] wrapped, recording first arguments. Restored before return,
// so recorded-arg filtering in the test uses the real implementation.
function callsDuring(obj, key, fn) {
  const orig = obj[key];
  const calls = [];
  obj[key] = (...args) => { calls.push(args[0]); return orig(...args); };
  try {
    fn();
  } finally {
    obj[key] = orig;
  }
  return calls;
}

function shallowEqual(a, b) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
}

// ── Lookup latch: lattice coupler (was one fittedModuleDefs scan per site per tick) ──
test('distant sites never inspect the loadout', () => {
  const state = makeState('sector_charon_expanse');
  const { world, emitLog } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_charon_expanse' }, world.active);
  const { holder } = addPlayer(state, 0, 0, []); // far from all three charon sites
  const ae = ensureAlienEcologyState(state);
  for (let t = 0; t < 3; t += 1) {
    holder.reads = 0;
    tickMachineLayer(world, 0.1);
    assert.equal(holder.reads, 0, `tick ${t}: no fittings scans beyond echo range`);
  }
  assert.equal(commsWith(emitLog, 'Site memory read').length, 0, 'no coupler, no echo');
  for (const siteId of ['charon_pylon_field', 'charon_star_marker', 'charon_broken_shepherd']) {
    assert.ok(!ae.machineSites[siteId].couplerEcho, `${siteId} never echoed`);
  }
});

test('coupler follows fit, removal, and player respawn between ticks', () => {
  const state = makeState('sector_charon_expanse');
  const { world, emitLog } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_charon_expanse' }, world.active);
  const star = MACHINE_SITES.charon_star_marker;
  const pylon = MACHINE_SITES.charon_pylon_field;
  const { player, holder } = addPlayer(state, star.center.x, star.center.z, []);
  const ae = ensureAlienEcologyState(state);

  tickMachineLayer(world, 0.1);
  assert.ok(!ae.machineSites.charon_star_marker.couplerEcho, 'unfitted approach stays silent');

  holder.arr.push('mod_lattice_coupler_s');
  tickMachineLayer(world, 0.1);
  assert.equal(ae.machineSites.charon_star_marker.couplerEcho, true, 'fitting the coupler echoes next tick');
  assert.equal(commsWith(emitLog, 'Site memory read').length, 1);

  holder.arr.length = 0; // removal
  player.pos.x = pylon.center.x;
  player.pos.z = pylon.center.z;
  tickMachineLayer(world, 0.1);
  assert.ok(!ae.machineSites.charon_pylon_field.couplerEcho, 'removed coupler: no echo at the next site');
  assert.equal(commsWith(emitLog, 'Site memory read').length, 1, 'still exactly one echo total');
});

test('coupler latch follows a respawned (replaced) player entity', () => {
  const state = makeState('sector_charon_expanse');
  const { world, emitLog } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_charon_expanse' }, world.active);
  const star = MACHINE_SITES.charon_star_marker;
  const { player } = addPlayer(state, 0, 0, ['mod_lattice_coupler_s']);
  tickMachineLayer(world, 0.1); // fitted, but far away: no echo yet

  const fresh = {
    id: state.playerId, type: 'player', alive: true,
    pos: { x: star.center.x, z: star.center.z }, vel: { x: 0, z: 0 },
    data: { fittings: [] },
  };
  state.entities.set(state.playerId, fresh);
  state.entityList[state.entityList.indexOf(player)] = fresh;
  tickMachineLayer(world, 0.1);
  const ae = ensureAlienEcologyState(state);
  assert.ok(!ae.machineSites.charon_star_marker.couplerEcho, 'respawned hull has no coupler fitted');
  assert.equal(commsWith(emitLog, 'Site memory read').length, 0);
});

// d9711b5035 ("[FND:SIM-RELIC-TABLE] Relics are owned, not fitted...") deliberately
// rerouted the shepherd's coupler grant from ships.grantModule to the relic
// ledger: grantAlienUnique sends relic ids to grantRelic, which records
// uniqueGrants + emits relic:fitted and never touches the fittings list. The
// old "grant lands in fittings mid-tick, latch resets, echo fires" pin is
// superseded (test/machineWaveB.test.mjs was updated in that same commit).
test('shepherd grants the coupler relic to the ledger, not the fittings list', () => {
  const state = makeState('sector_charon_expanse');
  const { world, emitLog, granted } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_charon_expanse' }, world.active);
  const shepherd = MACHINE_SITES.charon_broken_shepherd;
  const { holder } = addPlayer(state, shepherd.center.x, shepherd.center.z, []);
  tickMachineLayer(world, 0.1);
  const ae = ensureAlienEcologyState(state);
  assert.ok(ae.uniqueGrants.mod_lattice_coupler_s != null, 'coupler relic recorded in the ledger');
  assert.equal(granted.includes('mod_lattice_coupler_s'), false,
    'ships.grantModule is not called for relic ids');
  assert.deepEqual(holder.arr, [], 'no module lands in the fittings list');
  assert.equal(
    emitLog.filter((e) => e.type === 'relic:fitted' && e.p.relicId === 'mod_lattice_coupler_s').length,
    1, 'relic:fitted fires exactly once');
  assert.ok(ae.machineSites.charon_broken_shepherd.couplerEcho);
  tickMachineLayer(world, 0.1);
  assert.equal(commsWith(emitLog, 'Site memory read').length, 1);
});

// ── Lookup memo: sector site table (was Object.values+filter every tick) ──
test('tickMachineLayer no longer rescans the site table, and sector switches stay exact', () => {
  const state = makeState('sector_veil_nebula');
  const { world } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_veil_nebula' }, world.active); // warms the memo
  addPlayer(state, 10000, 10000, []);
  const ae = ensureAlienEcologyState(state);

  const valuesCalls = callsDuring(Object, 'values', () => tickMachineLayer(world, 0.1));
  assert.equal(valuesCalls.filter((a) => a === MACHINE_SITES).length, 0,
    'no Object.values(MACHINE_SITES) rebuild during the tick (was 1 per tick)');
  assert.ok(ae.machineSites.veil_exception_chamber, 'veil site records still tick');

  state.world.currentSectorId = 'sector_io_reach';
  tickMachineLayer(world, 0.1);
  assert.ok(ae.machineSites.io_listening_field, 'io sites resolve after the switch');
  state.world.currentSectorId = 'sector_veil_nebula';
  tickMachineLayer(world, 0.1);
  assert.ok(ae.machineSites.veil_exception_chamber, 'veil sites resolve again after switching back');
  assert.ok(!ae.machineSites.veil_exception_chamber.seen, 'far player never saw the chamber');
});

// ── Lookup latch: jury any-site-seen (was one Object.values scan per jury per tick) ──
function veilJuryRig({ marked = true, fault = true } = {}) {
  const state = makeState('sector_veil_nebula');
  const { world, emitLog } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_veil_nebula' }, world.active);
  const jury = machinesOf(state, 'sleeping_jury')[0];
  const jury2 = world.helpers.spawnEntity({
    type: 'machine',
    pos: { x: jury.pos.x + 10, z: jury.pos.z },
    homeSectorId: 'sector_veil_nebula',
    radius: 34,
    data: {
      name: 'Sleeping Jury',
      machine: {
        kind: 'sleeping_jury', siteId: 'veil_exception_chamber',
        t: 0, phase: 0, sweepT: 0, anchor: { x: jury.pos.x, z: jury.pos.z },
      },
    },
  });
  addPlayer(state, 10000, 10000, []);
  const ae = ensureAlienEcologyState(state);
  if (fault) advanceMachineProtocol(state, 'revoked');
  if (marked) ae.machineAccess.witnessMark = true;
  const counter = { ownKeys: 0 };
  ae.machineSites = new Proxy(ae.machineSites, {
    ownKeys(target) { counter.ownKeys += 1; return Reflect.ownKeys(target); },
  });
  return { state, world, emitLog, ae, counter, juries: [jury, jury2] };
}

test('jury any-seen read happens once per tick for every jury, and re-reads next tick', () => {
  const { world, emitLog, ae, counter, juries } = veilJuryRig();
  tickMachineLayer(world, 0.1);
  const reads1 = counter.ownKeys;
  assert.equal(reads1, 1, 'one Object.values(machineSites) for two juries (was two)');
  assert.ok(juries.every((j) => !j.data.machine.awake), 'no site seen yet: juries stay asleep');

  ae.machineSites.veil_exception_chamber.seen = true;
  counter.ownKeys = 0;
  tickMachineLayer(world, 0.1);
  const reads2 = counter.ownKeys;
  assert.equal(reads2, 1, 'wake tick reads the table once for both juries (latch re-reads per call)');
  assert.ok(juries.every((j) => j.data.machine.awake), 'both juries convene once a site is seen');
  assert.equal(commsWith(emitLog, 'THE JURY CONVENES').length, 2, 'one convene line per jury frame');

  counter.ownKeys = 0;
  tickMachineLayer(world, 0.1);
  assert.equal(counter.ownKeys, 0, 'awake juries never re-read the table');
});

test('jury latch is not even read without a witness mark (gate order preserved)', () => {
  const { world, counter, juries } = veilJuryRig({ marked: false });
  const ae = ensureAlienEcologyState(world.state);
  ae.machineSites.veil_exception_chamber.seen = true;
  tickMachineLayer(world, 0.1);
  assert.equal(counter.ownKeys, 0, 'hasWitnessMark gates before the table read');
  assert.ok(juries.every((j) => !j.data.machine.awake), 'unmarked jury stays asleep despite seen+fault');
});

// ── Alloc fuse: executor manifest enumeration (was keys at re-check, warning, scrub) ──
const BIO_IDS = COMMODITIES.filter((c) => c.biohazard).map((c) => c.id).sort();
const [BIO_A, BIO_B] = BIO_IDS;

function veilExecutorRig() {
  const state = makeState('sector_veil_nebula');
  const { world, emitLog } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_veil_nebula' }, world.active);
  const executor = machinesOf(state, 'executor')[0];
  const { player } = addPlayer(state, executor.pos.x + 100, executor.pos.z, []);
  player.vel = { x: 9, z: 0 }; // hold no witness volume; clerk counter (400) not reached at 520
  advanceMachineProtocol(state, 'revoked');
  state.player.cargo.items[BIO_A] = 2;
  state.player.cargo.items[BIO_B] = 1;
  state.player.cargo.usedVolume = 3;
  const ae = ensureAlienEcologyState(state);
  const expectedWords = `${COMMODITY_NAME_BY_ID.get(BIO_A)} ×2, ${COMMODITY_NAME_BY_ID.get(BIO_B)} ×1`;
  return { state, world, emitLog, ae, executor, player, expectedWords };
}

// Exclusions are by identity against refs captured around the tick: the scrub's
// removeCargo rebuilds cargo.items (syncItemsFromSlots swaps the object), so a
// post-tick read of state.player.cargo.items would miss every pre-scrub
// cargo-lane enumeration and miscount them as manifest enumerations.
function currentManifestKeysCalls(calls, itemsRefs, incidentManifest, expected) {
  const excluded = new Set(itemsRefs);
  return calls.filter((a) => a && typeof a === 'object'
    && !excluded.has(a) && a !== incidentManifest
    && shallowEqual(a, expected)).length;
}

test('executor fresh-incident warning enumerates the manifest once and retains the snapshot', () => {
  const rig = veilExecutorRig();
  const { state, world, emitLog, ae, expectedWords } = rig;
  const calls = callsDuring(Object, 'keys', () => tickMachineLayer(world, 0.1));
  const rec = ae.machineSites.veil_exception_chamber;
  assert.equal(rec.enforcement.status, 'active');
  assert.equal(calls.filter((a) => a === rec.enforcement.manifest).length, 1,
    'one Object.keys on the fresh manifest (regression guard: warning must not re-enumerate)');
  assert.ok(commsWith(emitLog, `FLAGGED LOTS: 3 UNIT(S) — ${expectedWords}`).length >= 1,
    'warning names both lots and the unit total, order unchanged');
  assert.equal(state.player.cargo.items[BIO_A], 2, 'warning tick removes nothing');
  assert.equal(state.player.cargo.items[BIO_B], 1);
  assert.deepEqual(rec.enforcement.manifest, { [BIO_A]: 2, [BIO_B]: 1 },
    'incident retains the biologicalManifest snapshot object unchanged');
});

test('executor active-incident ticks enumerate the current manifest zero times', () => {
  const rig = veilExecutorRig();
  const { state, world, ae } = rig;
  tickMachineLayer(world, 0.1); // warn once
  const rec = ae.machineSites.veil_exception_chamber;
  // Clerk lane isolation: the rig already keeps the player outside the clerk
  // counter (520 > 400), but the accepted appeal short-circuits
  // tickManifestAppeal before its manifest enumeration, keeping this
  // whole-tick count scoped to the executor even if site offsets move.
  rec.appeal = { incidentId: rec.enforcement.id, hold: 0, status: 'accepted' };
  const itemsBeforeTick = state.player.cargo.items;
  const calls = callsDuring(Object, 'keys', () => tickMachineLayer(world, 0.1));
  assert.equal(
    currentManifestKeysCalls(calls, [itemsBeforeTick, state.player.cargo.items],
      rec.enforcement.manifest, { [BIO_A]: 2, [BIO_B]: 1 }),
    0,
    'active incident needs no manifest keys until warning or scrub',
  );
  assert.equal(state.player.cargo.items[BIO_A], 2, 'cargo untouched while the window runs');
});

test('executor scrub enumerates once, honors cargo shrunk since the warning, retains snapshot', () => {
  const rig = veilExecutorRig();
  const { state, world, emitLog, ae } = rig;
  tickMachineLayer(world, 0.1); // warn; snapshot holds both lots
  const rec = ae.machineSites.veil_exception_chamber;
  const incident = rec.enforcement;
  const snapshot = incident.manifest;
  delete state.player.cargo.items[BIO_B]; // shrink: one lot jettisoned before the pulse
  incident.elapsed = MACHINE_KINDS.executor.pulsePeriodS;
  // Clerk lane isolation, as in the active pin: an accepted appeal
  // short-circuits tickManifestAppeal before its manifest enumeration.
  rec.appeal = { incidentId: incident.id, hold: 0, status: 'accepted' };
  // Capture the cargo-items identity BEFORE the tick: removeCargo rebuilds it
  // via syncItemsFromSlots during the scrub, so a post-tick identity check
  // would miss the pre-scrub cargo-lane enumerations (biologicalManifest and
  // slot packing both key the pre-tick items object).
  const itemsBeforeTick = state.player.cargo.items;
  const calls = callsDuring(Object, 'keys', () => tickMachineLayer(world, 0.1));
  assert.equal(currentManifestKeysCalls(calls, [itemsBeforeTick, state.player.cargo.items],
    snapshot, { [BIO_A]: 2 }), 1,
    'one Object.keys on the scrub-time manifest (regression guard)');
  assert.equal(incident.status, 'purged');
  assert.equal(incident.scrubbed, 2, 'only the lot still aboard is scrubbed');
  assert.ok(!state.player.cargo.items[BIO_A], 'remaining bio lot destroyed');
  assert.deepEqual(snapshot, { [BIO_A]: 2, [BIO_B]: 1 },
    'retained incident manifest still shows both original lots, unmutated');
  assert.equal(rec.lastEnforcement.scrubbed, 2);
  assert.ok(emitLog.some((e) => e.type === 'ecology:quarantinePulse' && e.p.scrubbed === 2));
});

test('executor re-entry after purge mints a fresh incident and leaves the old one intact', () => {
  const rig = veilExecutorRig();
  const { state, world, emitLog, ae } = rig;
  tickMachineLayer(world, 0.1);
  const rec = ae.machineSites.veil_exception_chamber;
  const oldIncident = rec.enforcement;
  oldIncident.elapsed = MACHINE_KINDS.executor.pulsePeriodS;
  tickMachineLayer(world, 0.1);
  assert.equal(oldIncident.status, 'purged');

  state.player.cargo.items[BIO_A] = 1; // recontaminated after the purge
  state.simTime = 5;
  const calls = callsDuring(Object, 'keys', () => tickMachineLayer(world, 0.1));
  assert.equal(calls.filter((a) => a === rec.enforcement.manifest).length, 1,
    're-entry tick enumerates the fresh manifest once (was two: re-check + warning)');
  assert.notEqual(rec.enforcement, oldIncident, 'fresh incident replaces the purged record');
  assert.equal(rec.enforcement.id, 'manifest:veil_exception_chamber:5');
  assert.equal(oldIncident.status, 'purged', 'old incident object unmutated by the recycle');
  assert.deepEqual(oldIncident.manifest, { [BIO_A]: 2, [BIO_B]: 1 });
  assert.equal(commsWith(emitLog, 'JETTISON BIOLOGICAL CARGO').length, 2, 'second warning on re-entry');
  assert.equal(state.player.cargo.items[BIO_A], 1, 're-entry warning removes nothing yet');
});

// ── Roster: courier token pod via the published payload lane ──
function tokenPod(id, nearPos) {
  return {
    id, type: 'payload', alive: true, hull: 400, occupantGeneration: 1, radius: 5,
    pos: { x: nearPos.x + 10, z: nearPos.z }, vel: { x: 0, z: 0 },
    homeSectorId: 'sector_io_reach',
    data: {
      name: 'Route authority token',
      machineToken: {
        tokenId: 'machine-token:io_listening_field',
        siteId: 'io_listening_field',
        originSiteId: 'io_listening_field',
        destSiteId: 'io_listening_field',
      },
    },
  };
}

function addCountingFillers(state, n, counter, startId = 7000) {
  for (let i = 0; i < n; i += 1) {
    const e = { id: startId + i, type: 'asteroid', alive: true, pos: { x: 0, z: 0 } };
    Object.defineProperty(e, 'data', {
      configurable: true,
      enumerable: true,
      get: () => { counter.reads += 1; return {}; },
    });
    state.entityList.push(e);
  }
}

function payloadsIn(state) {
  return state.entityList.filter((e) => e.type === 'payload');
}

test('courier pod lookup enumerates zero fillers in a populated roster (published lane)', () => {
  const state = makeState('sector_io_reach');
  const { world } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_io_reach' }, world.active);
  const courier = machinesOf(state, 'courier')[0];
  const counter = { reads: 0 };
  addCountingFillers(state, 600, counter);
  const pod = tokenPod(9001, courier.pos);
  state.entityList.push(pod); // pod last: the old walk visited every filler first
  installFakeIndex(state, [pod]);

  counter.reads = 0;
  tickMachineLayer(world, 0.1);
  const reads = counter.reads; // snapshot before any helper touches filler.data
  assert.equal(reads, 0, 'payload lane answers without walking the fat entityList (was 600 reads)');
  assert.equal(courier.data.machine.tokenPodId, pod.id, 'existing pod adopted, not re-bodied');
  assert.equal(pod.data.machineCarriedBy, courier.id, 'adopted pod towed in custody');
  assert.equal(payloadsIn(state).length, 1, 'no second pod minted');
});

test('courier pod lookup finds a late-spawned pod once the lane publishes it', () => {
  const state = makeState('sector_io_reach');
  const { world } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_io_reach' }, world.active);
  const courier = machinesOf(state, 'courier')[0];
  const counter = { reads: 0 };
  addCountingFillers(state, 600, counter);
  const index = installFakeIndex(state, []); // no pod published yet

  tickMachineLayer(world, 0.1); // mints and bodies exactly one pod
  const pod = payloadsIn(state)[0];
  assert.ok(pod && pod.data.machineToken, 'late pod spawned with its stamp');
  assert.equal(courier.data.machine.tokenPodId, pod.id);

  // Live index append: the lane gains the pod and its versions bump.
  if (!index.payloads.includes(pod)) index.payloads.push(pod);
  index.laneVersions.payloads += 1;
  index.laneVersions.sectorMemberships += 1;
  index.version += 1;
  courier.data.machine.tokenPodId = null; // rematerialized frame re-adopts by stamp

  counter.reads = 0;
  tickMachineLayer(world, 0.1);
  const reads = counter.reads;
  assert.equal(reads, 0, 're-adoption reads the lane, not the roster (was 600 reads)');
  assert.equal(courier.data.machine.tokenPodId, pod.id, 'same pod re-adopted');
  assert.equal(payloadsIn(state).length, 1, 'still exactly one token body');
});

test('courier pod winner follows roster order among duplicate stamps (both shuffles)', () => {
  const build = (order) => {
    const state = makeState('sector_io_reach');
    const { world } = makeWorld(state);
    materializeMachineLayer(world, { id: 'sector_io_reach' }, world.active);
    const courier = machinesOf(state, 'courier')[0];
    const counter = { reads: 0 };
    addCountingFillers(state, 20, counter);
    const pods = order.map((id) => tokenPod(id, courier.pos));
    for (const p of pods) state.entityList.push(p);
    installFakeIndex(state, pods); // lane order == list order, as appends publish
    tickMachineLayer(world, 0.1);
    return { courier, pods };
  };
  const first = build([9101, 9102]);
  assert.equal(first.courier.data.machine.tokenPodId, 9101, 'first stamped pod in roster order wins');
  assert.equal(first.pods[1].data.machineCarriedBy, undefined, 'duplicate loser stays untowed');
  const shuffled = build([9102, 9101]);
  assert.equal(shuffled.courier.data.machine.tokenPodId, 9102,
    'after a shuffle the new first-in-order pod wins (no id/position bias)');
});

// ── NO_CHANGE pins: refreshMachineLabels semantics (event-only full walk) ──
test('refreshMachineLabels still relabels dead and other-sector machines, touches nothing else', () => {
  const state = makeState('sector_veil_nebula');
  const { world } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_veil_nebula' }, world.active);
  const dead = {
    id: 9201, type: 'machine', alive: false, homeSectorId: 'sector_veil_nebula',
    pos: { x: 0, z: 0 }, data: { name: 'old', scanLabel: 'old', machine: { kind: 'witness', siteId: 'veil_survey_monolith' } },
  };
  const elsewhere = {
    id: 9202, type: 'machine', alive: true, homeSectorId: 'sector_io_reach',
    pos: { x: 0, z: 0 }, data: { name: 'old', scanLabel: 'old', machine: { kind: 'courier', siteId: 'io_listening_field' } },
  };
  const rock = { id: 9203, type: 'asteroid', alive: true, pos: { x: 0, z: 0 }, data: { name: 'rock' } };
  state.entityList.push(dead, elsewhere, rock);

  advanceMachineProtocol(state, 'seen');
  const ae = ensureAlienEcologyState(state);
  const expected = scannerMachineLabel(ae.machineProtocol);
  refreshMachineLabels(world);
  assert.equal(dead.data.name, expected, 'dead machine relabeled (original walk has no alive filter)');
  assert.equal(dead.data.scanLabel, expected);
  assert.equal(elsewhere.data.name, expected, 'other-sector machine relabeled (no sector filter)');
  assert.equal(rock.data.name, 'rock', 'non-machine entity untouched');
  assert.equal(machinesOf(state, 'executor')[0].data.name, expected, 'live sector machines relabeled');
});

// ── NO_CHANGE pins: machineScanForSector latch + shepherdFieldAt roster ──
test('shepherdFieldAt rides the latched roster: dead/offline skipped, late spawn after bump', () => {
  const state = makeState('sector_charon_expanse');
  const { world } = makeWorld(state);
  materializeMachineLayer(world, { id: 'sector_charon_expanse' }, world.active);
  const shepherd = machinesOf(state, 'shepherd')[0];
  const index = installFakeIndex(state, []);
  const at = (x, z) => shepherdFieldAt(state, 'sector_charon_expanse', x, z);

  assert.equal(at(shepherd.pos.x, shepherd.pos.z), shepherd, 'inside the moving pocket');
  shepherd.alive = false;
  assert.equal(at(shepherd.pos.x, shepherd.pos.z), null, 'dead shepherd carries no pocket');
  shepherd.alive = true;
  shepherd.data.suppressionOffline = true;
  assert.equal(at(shepherd.pos.x, shepherd.pos.z), null, 'offline shepherd carries no pocket');
  delete shepherd.data.suppressionOffline;

  const shepherd2 = {
    id: 9301, type: 'machine', alive: true, homeSectorId: 'sector_charon_expanse',
    pos: { x: shepherd.pos.x + 5000, z: shepherd.pos.z },
    data: { machine: { kind: 'shepherd', siteId: 'charon_broken_shepherd', anchor: { x: 0, z: 0 } } },
  };
  state.entityList.push(shepherd2);
  assert.equal(at(shepherd2.pos.x, shepherd2.pos.z), null, 'unpublished late spawn invisible');
  index.bySectorId.get('sector_charon_expanse').add(shepherd2);
  assert.equal(at(shepherd2.pos.x, shepherd2.pos.z), null, 'latched roster holds until the version bumps');
  index.laneVersions.sectorMemberships += 1;
  assert.equal(at(shepherd2.pos.x, shepherd2.pos.z), shepherd2, 'late spawn found after the bump');
  assert.equal(at(shepherd.pos.x, shepherd.pos.z), shepherd, 'first shepherd still wins its pocket');
});

test('the fixed site catalog returns one frozen, ordered view per sector', () => {
  for (const site of Object.values(MACHINE_SITES)) {
    const rows = machineSitesForSector(site.sectorId);
    assert.deepEqual(rows, Object.values(MACHINE_SITES).filter(s => s.sectorId === site.sectorId));
    assert.ok(Object.isFrozen(rows));
    assert.equal(machineSitesForSector(site.sectorId), rows);
  }
  assert.equal(machineSitesForSector('missing-a'), machineSitesForSector('missing-b'));
});
