// X55 — a restored loss keeps exactly one recovery, bound by its record stamps.
//
// Route under test (real owners only): signal:investigated creates the recovery record,
// scan:pulse identifies it, serialize/deserialize is Continue, sector:enter drives
// recoveryEncounter._rebindSectorSteps, recovery:choose settles through _complete.
// Fault injected at the live salvage point, mirroring salvage._entityForPoint's own
// documented hazard: point.entityId is a bare body id and ids recycle, so the restored
// point's pin can name a foreign hull by the time the second crossing rebinds.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { cargo } from '../src/systems/cargo.js';
import { recoveryEncounter } from '../src/systems/recoveryEncounter.js';
import { salvageActions } from '../src/systems/salvageActions.js';

const SEED = 4242;
const SECTOR = 'sector_ceres_belt';
const POINT = 'x55-point';
const RECORD = `recovery:${POINT}`;

function boot() {
  const sim = createSimulation({ seed: SEED, systems: [cargo, salvageActions, recoveryEncounter] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = SECTOR;
  state.player.cargo.capVolume = 30;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  return { sim, state, bus, player, system: sim.registry.get('recoveryEncounter') };
}

function spawnWreck(h, pointId, pos, extra = {}) {
  return h.sim.spawn({
    type: 'wreck', team: 2, pos, vel: { x: 0, z: 0 }, radius: 10, mass: 1800,
    hull: 1, hullMax: 1,
    data: { parentType: 'military', salvagePointId: pointId, salvagePool: {}, salvageTimeLeft: 0, ...extra },
  });
}

function investigate(h, wreck) {
  h.bus.emit('signal:investigated', {
    signalId: `signal:${POINT}`, sourceKind: 'salvage', sourceId: POINT,
    entityId: wreck.id, sectorId: SECTOR, pos: { ...wreck.pos }, classification: 'DERELICT SALVAGE',
  });
  return h.state.recoveryEncounters.records[RECORD];
}

test('Continue + second crossing: rebind follows the record stamps, never the recycled decoy pin', () => {
  // First crossing — real record creation, identification, and stabilization to decision.
  const a = boot();
  const wreckA = spawnWreck(a, POINT, { x: 120, z: 0 });
  a.state.salvage = {
    points: [{ id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...wreckA.pos }, entityId: wreckA.id, offered: false }],
  };
  const recordA = investigate(a, wreckA);
  assert.ok(recordA, 'investigation created the recovery record');
  a.bus.emit('scan:pulse', {});
  assert.equal(recordA.scanned, true);
  assert.equal(recordA.legalStatus, 'restricted', 'the military hulk classifies restricted');
  if (recordA.phase === 'hazard') a.bus.emit('recovery:vent', { recoveryId: recordA.id });
  assert.notEqual(recordA.phase, 'hazard');
  a.state.player.tether = { active: true, targetId: wreckA.id };
  a.sim.runTicks(155);
  assert.equal(recordA.phase, 'decision');

  // Continue — the sidecar round-trips with no body id (entityId cleared by design).
  const saved = a.system.serialize();
  assert.equal(saved.records[RECORD].entityId, null);

  // Restored world: the salvaged point's surviving pin names a recycled decoy hull,
  // while the true carrier stands by with this record's own salvagePointId stamp.
  const b = boot();
  const decoy = spawnWreck(b, 'x55-decoy', { x: 999, z: 0 });
  const trueWreck = spawnWreck(b, POINT, { x: 120, z: 0 });
  b.state.salvage = {
    points: [{ id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...trueWreck.pos }, entityId: decoy.id, offered: false }],
  };
  const grants = [];
  const repDeltas = [];
  b.bus.on('economy:grantCredits', (p) => grants.push(p));
  b.bus.on('faction:repDelta', (p) => repDeltas.push(p));
  b.system.deserialize(saved);

  // First crossing after Continue drives the real _rebindSectorSteps owner.
  b.bus.emit('sector:enter', { sectorId: SECTOR });
  const recordB = b.state.recoveryEncounters.records[RECORD];
  assert.equal(recordB.phase, 'decision', 'the restored opportunity survives Continue');
  assert.equal(recordB.entityId, trueWreck.id, 'rebind binds the stamped carrier, not the decoy pin');
  assert.equal(recordB.pos.x, 120, 'the record follows the true hull position');
  assert.equal(decoy.data.salvagePointId, 'x55-decoy', 'the decoy keeps its own identity');
  assert.equal(decoy.data.recoveryEncounterId, undefined, 'the decoy is never stamped with this record');
  assert.equal(trueWreck.data.recoveryEncounterId, RECORD);
  const bound = b.state.entityList.filter((e) => e.data && e.data.recoveryEncounterId === RECORD);
  assert.equal(bound.length, 1, 'exactly one body carries the recovery binding');
  assert.equal(bound[0].id, trueWreck.id);
  assert.equal(b.state.salvage.points[0].offered, true, 'the point claim still lands');

  // Second crossing of the same sector: no duplicate actor, binding unchanged.
  const bodiesAtCrossing = b.state.entityList.length;
  b.bus.emit('sector:enter', { sectorId: SECTOR });
  assert.equal(b.state.entityList.length, bodiesAtCrossing, 'second crossing spawns no second body');
  assert.equal(b.state.entityList.filter((e) => e.data && e.data.recoveryEncounterId === RECORD).length, 1);
  assert.equal(recordB.entityId, trueWreck.id);

  // Settlement through the real award owner: the restricted-strip penalty lands once.
  b.bus.emit('recovery:choose', { recoveryId: RECORD, choice: 'strip' });
  assert.equal(recordB.phase, 'completed');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].amount, 120);
  assert.equal(repDeltas.length, 1, 'the restricted-strip penalty applies exactly once');
  assert.equal(repDeltas[0].delta, -12);
  assert.equal(b.state.recoveryEncounters.outcomes[RECORD].repDelta, -12);
  assert.equal(b.state.player.cargo.items.cmdty_salvage_electronics, 2);
  assert.equal(b.state.player.cargo.items.cmdty_scrap_metal, 2);

  // Re-choosing after settlement cannot re-pay or re-penalize.
  b.bus.emit('recovery:choose', { recoveryId: RECORD, choice: 'strip' });
  b.bus.emit('recovery:choose', { recoveryId: RECORD, choice: 'blackbox' });
  assert.equal(grants.length, 1, 'credits never grant twice');
  assert.equal(repDeltas.length, 1, 'the penalty never applies twice');
  assert.equal(b.state.player.cargo.items.cmdty_salvage_electronics, 2);
});

test('Continue rebind with an honest pin still binds exactly one body across crossings', () => {
  const a = boot();
  const wreckA = spawnWreck(a, POINT, { x: 120, z: 0 });
  a.state.salvage = {
    points: [{ id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...wreckA.pos }, entityId: wreckA.id, offered: false }],
  };
  investigate(a, wreckA);
  const saved = a.system.serialize();

  const b = boot();
  const wreckB = spawnWreck(b, POINT, { x: 120, z: 0 });
  b.state.salvage = {
    points: [{ id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...wreckB.pos }, entityId: wreckB.id, offered: false }],
  };
  b.system.deserialize(saved);
  b.bus.emit('sector:enter', { sectorId: SECTOR });
  const recordB = b.state.recoveryEncounters.records[RECORD];
  assert.equal(recordB.entityId, wreckB.id);
  assert.equal(recordB.phase, 'awaiting_scan', 'the open opportunity is not dropped by rebind');

  const bodiesAtCrossing = b.state.entityList.length;
  b.bus.emit('sector:enter', { sectorId: SECTOR });
  assert.equal(b.state.entityList.length, bodiesAtCrossing);
  assert.equal(b.state.entityList.filter((e) => e.data && e.data.recoveryEncounterId === RECORD).length, 1);
});

test('Continue pocket respawn: spawn announcements adopt only the host, pocket bodies stay unstamped', () => {
  // First crossing — same real route as above, through to a decision-ready record.
  const a = boot();
  const wreckA = spawnWreck(a, POINT, { x: 120, z: 0 });
  a.state.salvage = {
    points: [{ id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...wreckA.pos }, entityId: wreckA.id, offered: false }],
  };
  const recordA = investigate(a, wreckA);
  a.bus.emit('scan:pulse', {});
  if (recordA.phase === 'hazard') a.bus.emit('recovery:vent', { recoveryId: recordA.id });
  assert.notEqual(recordA.phase, 'hazard');
  a.state.player.tether = { active: true, targetId: wreckA.id };
  a.sim.runTicks(155);
  assert.equal(recordA.phase, 'decision');
  const saved = a.system.serialize();
  assert.equal(saved.records[RECORD].entityId, null);

  // Continue — salvage.deserialize cleared the points; the restored world respawns
  // the point deterministically (salvage._makeSalvagePoint/_makeSortPocket): the
  // host wreck first, then the sort-pocket core/debris/cradle. Every body carries
  // the same salvagePointId and every spawn announces synchronously. Only the
  // host may be adopted as the restored record's carrier.
  const b = boot();
  b.state.salvage = { points: [] };
  const grants = [];
  const repDeltas = [];
  b.bus.on('economy:grantCredits', (p) => grants.push(p));
  b.bus.on('faction:repDelta', (p) => repDeltas.push(p));
  b.system.deserialize(saved);
  const recordB = b.state.recoveryEncounters.records[RECORD];
  assert.equal(recordB.phase, 'decision', 'the restored open record survives Continue');

  const pocketId = `${POINT}:sort`;
  const hostB = b.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 1800,
    hull: 1, hullMax: 1,
    data: {
      parentType: 'debris', salvagePointId: POINT, salvagePool: { cmdty_scrap_metal: 2 },
      salvageTimeLeft: 30, scanLabel: 'Wreck Debris',
    },
  });
  const coreB = b.sim.spawn({
    type: 'payload', pos: { x: 150, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 600,
    hull: 40, hullMax: 40,
    data: {
      parentType: 'sort_core', role: 'sort_core', salvagePointId: POINT, sortPocketId: pocketId,
      salvagePool: { cmdty_salvage_electronics: 1 }, scanLabel: 'Wreck Drive Core',
    },
  });
  const debrisB = b.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 190, z: 40 }, vel: { x: 0, z: 0 }, radius: 4, mass: 120,
    hull: 1, hullMax: 1,
    data: {
      parentType: 'sort_debris', salvagePointId: POINT, sortPocketId: pocketId,
      authoredSalvagePool: { cmdty_scrap_metal: 1 }, authoredScanLabel: 'Light Debris',
    },
  });
  const cradleB = b.sim.spawn({
    type: 'wreck', team: 2, pos: { x: 120, z: 220 }, vel: { x: 0, z: 0 }, radius: 18, mass: 4000,
    hull: 400, hullMax: 400,
    data: {
      parentType: 'sort_cradle', salvagePointId: POINT, sortPocketId: pocketId,
      authoredSalvagePool: {}, authoredScanLabel: 'Salvage Cradle',
    },
  });
  b.state.salvage.points = [{
    id: POINT, sectorId: SECTOR, zoneId: 'zone-1', pos: { ...hostB.pos }, entityId: hostB.id, offered: false,
  }];

  // Adoption happened at spawn-announcement time, before any rebind walk could
  // heal a mis-binding: exactly one stamped body (the host), pocket bodies
  // neither stamped nor pool-cleared nor mislabeled.
  // Labels are salvage-owned, not recovery-owned: _makeSortPocket authors the
  // debris/cradle with authoredScanLabel (src/systems/salvage.js:872,905) and
  // salvageActions._annotate stamps scanLabel from it on entity:spawned
  // (src/systems/salvageActions.js:197); a bare scanLabel is overwritten there
  // with the cut_panel action label (src/data/salvageActions.js:12,68).
  const bound = () => b.state.entityList.filter((e) => e.data && e.data.recoveryEncounterId === RECORD);
  assert.equal(recordB.entityId, hostB.id, 'the host spawn binds the restored record');
  assert.equal(bound().length, 1, 'exactly one body carries the recovery binding');
  assert.equal(bound()[0].id, hostB.id);
  assert.equal(hostB.data.recoveryEncounterId, RECORD);
  assert.deepEqual(hostB.data.salvagePool, {}, 'the stamped host has its pool cleared by the record');
  for (const [body, label] of [[coreB, 'Wreck Drive Core'], [debrisB, 'Light Debris'], [cradleB, 'Salvage Cradle']]) {
    assert.equal(body.data.recoveryEncounterId, undefined, `${label} is never recovery-stamped`);
    assert.equal(body.data.recoveryPhase, undefined, `${label} is never recovery-phased`);
    assert.equal(body.data.scanLabel, label, `${label} keeps its own label`);
    assert.notEqual(body.data.derelictHelp, true, `${label} is never marked a recovery derelict`);
  }
  assert.deepEqual(coreB.data.salvagePool, { cmdty_salvage_electronics: 1 }, 'the pocket core keeps its pool');
  assert.deepEqual(debrisB.data.authoredSalvagePool, { cmdty_scrap_metal: 1 }, 'the debris ring keeps its authored pool');

  // The crossing rebind agrees: still one stamped body, no duplicate host spawn.
  const bodiesAtCrossing = b.state.entityList.length;
  b.bus.emit('sector:enter', { sectorId: SECTOR });
  assert.equal(b.state.entityList.length, bodiesAtCrossing, 'rebind spawns no second host');
  assert.equal(bound().length, 1);
  assert.equal(recordB.entityId, hostB.id);
  assert.equal(b.state.salvage.points[0].offered, true, 'the point claim still lands');

  // Settlement lands once through the real award owner.
  b.bus.emit('recovery:choose', { recoveryId: RECORD, choice: 'strip' });
  assert.equal(recordB.phase, 'completed');
  assert.equal(grants.length, 1);
  assert.equal(grants[0].amount, 120);
  assert.equal(repDeltas.length, 1, 'the restricted-strip penalty applies exactly once');
  assert.equal(repDeltas[0].delta, -12);
  b.bus.emit('recovery:choose', { recoveryId: RECORD, choice: 'strip' });
  assert.equal(grants.length, 1, 'credits never grant twice');
  assert.equal(repDeltas.length, 1, 'the penalty never applies twice');
});

test('a reused hull slot cannot relabel another wreck or take its cargo on the next update', t => {
  const h = boot();
  t.after(() => h.sim.dispose());
  const host = spawnWreck(h, POINT, { x: 120, z: 0 });
  const record = investigate(h, host);
  const oldId = host.id;
  h.sim.helpers.removeEntity(oldId, { immediate: true });
  const other = spawnWreck(h, 'other-point', { x: 200, z: 0 }, {
    salvagePool: { cmdty_ore_iron: 3 }, scanLabel: 'Freighter',
  });
  assert.equal(other.id, oldId);
  const before = structuredClone(other.data);
  h.system.update(1 / 60, h.state);
  assert.equal(other.data.scanLabel, before.scanLabel);
  assert.deepEqual(other.data.salvagePool, before.salvagePool);
  assert.equal(other.data.recoveryEncounterId, undefined);
  assert.notEqual(record.entityId, other.id);
});
