// FACTION-83 — a mid-session load of another slot must not let the outgoing
// run's transient dedupe ledgers swallow the loaded world's first matching
// standing delta. deserialize() is a run boundary: the durable rep + law
// ledgers it restores are the truth, and its exactly-once stores start empty.
// Same-slot safety comes from the durable law ledgers (pending row deleted at
// mint, receipt stored), never from a stale in-memory Set.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { factions } from '../src/systems/factions.js';
import { heat } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';

const SEED = 83083;
const SECTOR = 'sector_tethys_junction';

function boot(systems = [lawSecurity, factions, economy, heat]) {
  const sim = createSimulation({ seed: SEED, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  if (!state.world.sectors) state.world.sectors = {};
  state.world.sectors[SECTOR] = { id: SECTOR, factionId: 'faction_scn', security: 0.9, tier: 0 };
  state.player.heat = 0;
  state.player.credits = 5000;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8,
  });
  state.playerId = player.id;
  return {
    sim, state, bus, player,
    law: sim.registry.get('lawSecurity') || null,
    factions: sim.registry.get('factions'),
  };
}

function cloneBag(bag) {
  return JSON.parse(JSON.stringify(bag));
}

function rep(run, id) {
  return run.state.factions[id].rep;
}

function seedStanding(run, id, value) {
  run.factions.applyRep(id, 1, 'seed_record');
  const rec = run.state.factions[id];
  rec.rep = value;
  rec.aggro = value <= -150;
  return rec;
}

function hauler(run, { name, pos }) {
  return run.sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free',
    pos: { x: pos.x, z: pos.z }, hull: 40, hullMax: 40, radius: 8,
    data: {
      name,
      shipClass: 'fighter',
      cargo: { cmdty_ore_iron: 10 },
      ai: { archetype: 'fleeing_trader' },
    },
  });
}

function kill(run, victim) {
  run.bus.emit('entity:killed', {
    id: victim.id,
    killerId: run.state.playerId,
    type: 'ship',
    pos: { x: victim.pos.x, z: victim.pos.z },
    victimClass: 'fighter',
    factionId: victim.factionId,
    factionLawful: false,
    targetHostileToPlayer: false,
    presentation: { cause: 'kinetic', surface: null, playerCaused: true },
  });
}

function markWreck(run, victim, markerId) {
  if (!run.state.aftermathWrecks) run.state.aftermathWrecks = { bySector: {} };
  run.state.aftermathWrecks.bySector[SECTOR] = [{
    markerId, sectorId: SECTOR, victimId: victim.id, killerId: run.state.playerId,
    pos: { x: victim.pos.x, z: victim.pos.z }, tick: run.state.tick | 0,
  }];
}

function scanWreck(run, victim, markerId) {
  run.bus.emit('scan:wreckResolved', {
    wreckId: victim.id, markerId, pos: { x: victim.pos.x, z: victim.pos.z },
  });
}

function bill(run, person) {
  const rows = run.law.composedDisposition()
    .filter((row) => row.kind === 'restitution' && row.forPerson === person);
  assert.equal(rows.length, 1, `one restitution bill for ${person}`);
  return rows[0];
}

test('mid-session load of another slot: the re-discovered wreck earns its standing again', () => {
  const run = boot();
  seedStanding(run, 'faction_free', -140);
  const victim = hauler(run, { name: 'Ivo Pell', pos: { x: 5000, z: 0 } });
  kill(run, victim);
  const repPending = rep(run, 'faction_free');
  assert.ok(run.state.lawSecurity.unreportedKills[`entity:${victim.id}`],
    'the unwitnessed kill waits pending with the wreck');
  markWreck(run, victim, 'aft_f83_ivo');

  // Slot B: saved after the kill, before the wreck was ever found.
  const slotBFactions = cloneBag(run.factions.serialize());
  const slotBLaw = cloneBag(run.law.serialize());

  // Slot A session: find the wreck, standing is taken.
  scanWreck(run, victim, 'aft_f83_ivo');
  const owed = bill(run, 'Ivo Pell');
  assert.equal(rep(run, 'faction_free'), repPending - 25);

  // Load slot B mid-session on the live instance. The outgoing run's
  // discovery key must not gate slot B's still-pending wreck.
  run.factions.deserialize(cloneBag(slotBFactions));
  run.law.deserialize(cloneBag(slotBLaw));
  assert.equal(rep(run, 'faction_free'), repPending);

  scanWreck(run, victim, 'aft_f83_ivo');
  bill(run, 'Ivo Pell');
  assert.equal(rep(run, 'faction_free'), repPending - 25,
    'standing lands in the loaded world, exactly once');
  const losses = (run.state.factions.faction_free.causeLosses || [])
    .filter((row) => row.causeId === owed.causeId);
  assert.equal(losses.length, 1, 'the restored standing loss is recorded for restitution');
  assert.equal(losses[0].applied, -25);

  // The re-armed ledger still refuses a same-session replay of the receipt,
  // and the spent pending row refuses a second scan.
  run.bus.emit('law:reportIncidentReceipt', {
    accepted: true, discovery: true, evidenceClass: 'discovered',
    kind: 'unlawful_kill', factionId: 'faction_free', victimClass: 'fighter',
    reportId: owed.causeId,
  });
  scanWreck(run, victim, 'aft_f83_ivo');
  assert.equal(rep(run, 'faction_free'), repPending - 25);
  run.sim.dispose();
});

test('same slot in a fresh realm: the found wreck does not charge twice', () => {
  const run = boot();
  seedStanding(run, 'faction_free', -140);
  const victim = hauler(run, { name: 'Ivo Pell', pos: { x: 5000, z: 0 } });
  kill(run, victim);
  markWreck(run, victim, 'aft_f83_fresh');
  scanWreck(run, victim, 'aft_f83_fresh');
  bill(run, 'Ivo Pell');
  const repAfterDiscovery = rep(run, 'faction_free');
  const victimId = victim.id;
  const victimPos = { x: victim.pos.x, z: victim.pos.z };

  // The save a cold boot would Continue: pending row spent, receipt durably
  // stored, standing already taken.
  const savedFactions = cloneBag(run.factions.serialize());
  const savedLaw = cloneBag(run.law.serialize());
  run.sim.dispose();

  const fresh = boot();
  fresh.factions.deserialize(cloneBag(savedFactions));
  fresh.law.deserialize(cloneBag(savedLaw));
  assert.equal(rep(fresh, 'faction_free'), repAfterDiscovery);
  markWreck(fresh, { id: victimId, pos: victimPos }, 'aft_f83_fresh');
  scanWreck(fresh, { id: victimId, pos: victimPos }, 'aft_f83_fresh');
  assert.equal(rep(fresh, 'faction_free'), repAfterDiscovery,
    'no second charge: the durable law ledgers, not a stale Set, close the case');
  bill(fresh, 'Ivo Pell');
  fresh.sim.dispose();
});

test('kill standing survives a recycled numeric id only within one run', () => {
  const run = boot([factions]);
  seedStanding(run, 'faction_free', 0);
  seedStanding(run, 'faction_scn', 0);
  const freeBefore = rep(run, 'faction_free');
  const slotBFactions = cloneBag(run.factions.serialize());
  const killShip = (factionId) => run.bus.emit('entity:killed', {
    id: 4242,
    killerId: run.state.playerId,
    type: 'ship',
    pos: { x: 0, z: 0 },
    victimClass: 'fighter',
    factionId,
    witnessed: true,
    presentation: { cause: 'kinetic', surface: null, playerCaused: true },
  });

  killShip('faction_free');
  assert.ok(rep(run, 'faction_free') < freeBefore, 'the first kill takes standing');
  const freeAfterKill = rep(run, 'faction_free');
  killShip('faction_free');
  assert.equal(rep(run, 'faction_free'), freeAfterKill,
    'a replay in the same run still charges once');

  // Load another slot: the allocator will recycle id 4242 for a different,
  // record-less ship. Its kill must move standing again.
  run.factions.deserialize(cloneBag(slotBFactions));
  const scnBefore = rep(run, 'faction_scn');
  killShip('faction_scn');
  assert.ok(rep(run, 'faction_scn') < scnBefore,
    'the recycled id is a new ship in the loaded world');
  const scnAfterKill = rep(run, 'faction_scn');
  killShip('faction_scn');
  assert.equal(rep(run, 'faction_scn'), scnAfterKill);
  run.sim.dispose();
});

test('deserialize drops the outgoing run\'s cached law verdicts', () => {
  const run = boot([factions]);
  seedStanding(run, 'faction_free', 0);
  const repBefore = rep(run, 'faction_free');
  const slotBFactions = cloneBag(run.factions.serialize());

  run.state.tick = 11;
  run.bus.emit('law:killedAdjudicated', {
    victimEntityId: 777,
    victimStableId: 'wr_truth77',
    outcome: 'charged',
    witnessed: true,
    witnessCount: 1,
    evidenceClass: 'direct',
    kind: 'unlawful_kill',
    reportId: 'kill:wr_truth77',
    victimClass: 'fighter',
    factionId: 'faction_free',
    tick: 11,
  });
  assert.equal(run.factions._lawKillTruth.size, 1, 'precondition: the verdict is cached');

  run.factions.deserialize(cloneBag(slotBFactions));
  assert.equal(run.factions._lawKillTruth.size, 0,
    'a verdict minted against the outgoing run must not bless a corpse in the loaded world');

  // Same numeric id, now an unwitnessed kill: with the stale verdict gone it
  // fails closed instead of charging on a dead run's eyes.
  run.bus.emit('entity:killed', {
    id: 777,
    killerId: run.state.playerId,
    type: 'ship',
    pos: { x: 0, z: 0 },
    victimClass: 'fighter',
    factionId: 'faction_free',
    witnessed: false,
    presentation: { cause: 'kinetic', surface: null, playerCaused: true },
  });
  assert.ok(rep(run, 'faction_free') > repBefore - 25,
    'no direct-hit charge from a verdict the loaded world never produced');
  run.sim.dispose();
});
