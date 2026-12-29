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
import { occupantGenerationOf } from '../src/core/entity.js';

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
  const victimGen = occupantGenerationOf(victim);
  const victimKey = victim.data.worldRecordId || victim.data.stationId
    || `entity:${victim.id}${victimGen != null ? `:g${victimGen}` : ''}`;
  assert.ok(run.state.lawSecurity.unreportedKills[victimKey],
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

// P2 — standing must belong to this campaign. Session caches reset at a
// successful deserialize boundary; durable credited receipts (causeLosses
// rows restored with the slot) are the same-slot truth. Alternating slots
// A -> B -> A must not let a cleared session cache re-credit a discovery
// the loaded slot already earned, and a failed restoration must leave the
// live run (state + caches) untouched.

function discovery(run, reportId, factionId = 'faction_free') {
  run.bus.emit('law:reportIncidentReceipt', {
    accepted: true, discovery: true, evidenceClass: 'discovered',
    kind: 'unlawful_kill', factionId, victimClass: 'fighter', reportId,
  });
}

function causeRows(run, id = 'faction_free') {
  const rows = run.state.factions?.[id]?.causeLosses;
  return Array.isArray(rows) ? rows.map((row) => ({ ...row })) : rows;
}

function earnedSlots() {
  const run = boot([factions]);
  seedStanding(run, 'faction_free', 0);
  const slotB = cloneBag(run.factions.serialize()); // rep 0, no receipts yet
  discovery(run, 'disc:p2-a'); // slot A's durable cause, credited in A
  const slotA = cloneBag(run.factions.serialize());
  const repA = rep(run, 'faction_free');
  run.sim.dispose();
  return { slotA, slotB, repA };
}

test('P2-A: A->B->A alternation - slot A discovery replayed after return credits once', () => {
  const { slotA, slotB, repA } = earnedSlots();
  assert.equal(repA, -25, 'fixture: slot A earned -25 from disc:p2-a');
  const run = boot([factions]);

  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), -25);
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-a', applied: -25, settled: false }]);
  run.factions.deserialize(cloneBag(slotB));
  assert.equal(rep(run, 'faction_free'), 0);
  assert.deepEqual(causeRows(run), []);
  assert.equal(run.factions._appliedDiscoveryReports.size, 0,
    'session cache resets at the successful restore boundary');

  // The same discovery in B's world is a first credit there: once.
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -25, 'first credit in slot B world');
  assert.equal(causeRows(run).length, 1);

  // Back to A: earned delta and durable receipt restored...
  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), -25, 'slot A earned delta restored');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-a', applied: -25, settled: false }]);

  // ...so repeating A's discovery after the alternation must not credit
  // again: the persistent receipt, not the cleared session cache, gates it.
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -25,
    'replayed discovery after A->B->A credits once in total');

  // A legitimately new discovery credits once more.
  discovery(run, 'disc:p2-new');
  assert.equal(rep(run, 'faction_free'), -50);
  assert.deepEqual(causeRows(run), [
    { causeId: 'disc:p2-a', applied: -25, settled: false },
    { causeId: 'disc:p2-new', applied: -25, settled: false },
  ]);
  run.sim.dispose();
});

test('P2-A control: each slot loaded alone - B discovery credits once, A durable receipt holds', () => {
  const { slotA, slotB } = earnedSlots();

  const aloneB = boot([factions]);
  aloneB.factions.deserialize(cloneBag(slotB));
  discovery(aloneB, 'disc:p2-b');
  assert.equal(rep(aloneB, 'faction_free'), -25, 'slot B alone: first credit lands');
  discovery(aloneB, 'disc:p2-b');
  assert.equal(rep(aloneB, 'faction_free'), -25, 'slot B alone: replay refused');
  assert.deepEqual(causeRows(aloneB),
    [{ causeId: 'disc:p2-b', applied: -25, settled: false }]);
  aloneB.sim.dispose();

  const aloneA = boot([factions]);
  aloneA.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(aloneA, 'faction_free'), -25, 'slot A alone: earned delta restored');
  discovery(aloneA, 'disc:p2-a');
  assert.equal(rep(aloneA, 'faction_free'), -25,
    'slot A alone: durable receipt refuses the replay');
  discovery(aloneA, 'disc:p2-new');
  assert.equal(rep(aloneA, 'faction_free'), -50,
    'slot A alone: new discovery credits once (alternation total must match)');
  aloneA.sim.dispose();
});

test('P2-A numeric-id kill: same entity id and durable cause after A->B->A credits once', () => {
  const run = boot([factions]);
  seedStanding(run, 'faction_free', 0);
  const slotB = cloneBag(run.factions.serialize());
  const kill4242 = (stableId) => {
    run.state.tick = 11;
    run.bus.emit('law:killedAdjudicated', {
      victimEntityId: 4242, victimStableId: stableId, outcome: 'charged',
      witnessed: true, witnessCount: 1, evidenceClass: 'direct',
      kind: 'unlawful_kill', reportId: `kill:${stableId}`,
      victimClass: 'fighter', factionId: 'faction_free', tick: 11,
    });
    run.bus.emit('entity:killed', {
      id: 4242, killerId: run.state.playerId, type: 'ship',
      pos: { x: 0, z: 0 }, victimClass: 'fighter', factionId: 'faction_free',
      witnessed: true,
      presentation: { cause: 'kinetic', surface: null, playerCaused: true },
    });
  };

  kill4242('wr_p2a');
  const repAfterA = rep(run, 'faction_free');
  assert.ok(repAfterA < 0, 'fixture: the kill in slot A took standing');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'kill:wr_p2a', applied: -25, settled: false }]);
  assert.ok(run.factions._appliedKillStanding.has('wr_p2a'),
    'precondition: session kill cache holds the stable id');
  const slotA = cloneBag(run.factions.serialize());

  run.factions.deserialize(cloneBag(slotB));
  assert.equal(run.factions._appliedKillStanding.size, 0,
    'kill cache resets at the restore boundary');
  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), repAfterA);

  // Same numeric entity id, same stable id and durable cause: replay.
  kill4242('wr_p2a');
  assert.equal(rep(run, 'faction_free'), repAfterA,
    'replayed kill after A->B->A credits once in total');
  assert.equal(causeRows(run).length, 1);

  // Same numeric entity id recycled for a new ship (new stable id/cause):
  // a legitimate new kill, credited once more.
  kill4242('wr_p2b');
  assert.ok(rep(run, 'faction_free') < repAfterA, "the new ship's kill moves standing");
  assert.deepEqual(causeRows(run), [
    { causeId: 'kill:wr_p2a', applied: -25, settled: false },
    { causeId: 'kill:wr_p2b', applied: -25, settled: false },
  ]);
  run.sim.dispose();
});

function liveCreditedRun() {
  const run = boot([factions]);
  seedStanding(run, 'faction_free', 0);
  const slotB = cloneBag(run.factions.serialize());
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -25, 'fixture: discovery credited live');
  const slotA = cloneBag(run.factions.serialize());
  return { run, slotA, slotB };
}

function assertAfterFailedRestore(run, slotA, slotB) {
  assert.equal(rep(run, 'faction_free'), -25, 'failed restoration preserves live rep');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-a', applied: -25, settled: false }],
    'failed restoration preserves durable receipts');
  assert.ok(run.factions._appliedDiscoveryReports.has('disc:p2-a'),
    'failed restoration preserves the session cache');
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -25, 'no reload needed: replay still refused');

  // Re-loading A after the failure still dedupes its discovery...
  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), -25);
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -25,
    're-loaded slot A still dedupes its discovery');

  // ...and B applies cleanly.
  run.factions.deserialize(cloneBag(slotB));
  assert.equal(rep(run, 'faction_free'), 0);
  discovery(run, 'disc:p2-b');
  assert.equal(rep(run, 'faction_free'), -25, 'slot B applies cleanly after the failure');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-b', applied: -25, settled: false }]);
  run.sim.dispose();
}

function repNow(run) { return run.state.factions?.faction_free?.rep; }

test('P2-B failed restoration (throwing corrupt payload): live run preserved, then A dedupes and B applies cleanly', () => {
  const { run, slotA, slotB } = liveCreditedRun();

  // A null payload is not a restore boundary: nothing moves.
  run.factions.deserialize(null);
  assert.equal(rep(run, 'faction_free'), -25);
  assert.ok(run.factions._appliedDiscoveryReports.has('disc:p2-a'),
    'null payload preserves the session cache');

  // Corrupt slot between A and B: restoration fails. A failed restoration
  // is not a boundary - live rep, receipts and caches survive untouched.
  let thrown = null;
  try { run.factions.deserialize({ factions: 4242, conflicts: 4242 }); }
  catch (err) { thrown = err; }
  assert.ok(thrown instanceof TypeError, 'corrupt payload fails restoration');
  assert.equal(repNow(run), -25, 'failed restoration preserves live rep');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-a', applied: -25, settled: false }],
    'failed restoration preserves durable receipts');
  assert.ok(run.factions._appliedDiscoveryReports.has('disc:p2-a'),
    'failed restoration preserves the session cache');
  assertAfterFailedRestore(run, slotA, slotB);
});

test('P2-B failed restoration (truthy empty payload): live run preserved, then A dedupes and B applies cleanly', () => {
  const { run, slotA, slotB } = liveCreditedRun();
  // Corrupt slot carrying no ledgers: must not cross the restore boundary
  // (no wipe to defaults, no cache reset) on the live run.
  run.factions.deserialize({});
  assert.equal(rep(run, 'faction_free'), -25,
    'corrupt payload does not wipe live rep to defaults');
  assertAfterFailedRestore(run, slotA, slotB);
});

test('P2-C: slot A earned delta and persistent receipts survive a B interlude; B cause applies once', () => {
  const { slotA, slotB } = earnedSlots();
  const run = boot([factions]);
  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), -25);
  const deedsA = (run.state.factions.faction_free.history || [])
    .filter((row) => row.reason === 'kill_discovered');
  assert.deepEqual(deedsA.map(({ value, reason }) => ({ value, reason })),
    [{ value: -25, reason: 'kill_discovered' }],
    'slot A deed receipt restored');

  // B interlude: B's own discovery applies once in B's world.
  run.factions.deserialize(cloneBag(slotB));
  discovery(run, 'disc:p2-b');
  assert.equal(rep(run, 'faction_free'), -25);
  discovery(run, 'disc:p2-b');
  assert.equal(rep(run, 'faction_free'), -25, 'B discovery replay refused in B');

  // Return to A: A's earned delta remains (B's world discarded) and A's
  // persistent receipts survive intact.
  run.factions.deserialize(cloneBag(slotA));
  assert.equal(rep(run, 'faction_free'), -25,
    'A earned delta remains after the B interlude');
  assert.deepEqual(causeRows(run),
    [{ causeId: 'disc:p2-a', applied: -25, settled: false }],
    'A persistent receipt survives the interlude');
  const deedsBack = (run.state.factions.faction_free.history || [])
    .filter((row) => row.reason === 'kill_discovered');
  assert.equal(deedsBack.length, 1, 'A deed receipt survives the interlude');

  // B's cause is new to A: applies once, then its replay is refused.
  discovery(run, 'disc:p2-b');
  assert.equal(rep(run, 'faction_free'), -50);
  discovery(run, 'disc:p2-b');
  assert.equal(rep(run, 'faction_free'), -50);
  assert.deepEqual(causeRows(run), [
    { causeId: 'disc:p2-a', applied: -25, settled: false },
    { causeId: 'disc:p2-b', applied: -25, settled: false },
  ]);

  // A's own discovery replay must not move the earned delta off -50:
  // the original earned change stays earned, exactly.
  discovery(run, 'disc:p2-a');
  assert.equal(rep(run, 'faction_free'), -50);
  run.sim.dispose();
});
