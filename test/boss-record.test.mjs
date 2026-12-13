import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bossFightId, bossOf, fightModeOf, fightWaveOf, stampBoss,
} from '../src/systems/capitalBossRecord.js';
import { ARENA_BOSS_IDS, arenaBossIdentityFor } from '../src/data/arenaBossIdentities.js';
import { SWARM_BOSS_ROTATION } from '../src/data/swarmMode.js';
import { createCapitalBossEncounters } from '../src/systems/capitalBossEncounters.js';
import { isSwarmIronMawFight } from '../src/combat/capitalBossGeometry.js';
import { isBossBody } from '../src/audio/audioSystem.js';
import { isHazardBossBody } from '../src/systems/hazardTotems.js';
import { isBossShip } from '../src/render/vfx/kit/shipMarkers.js';
import { isBossContact } from '../src/ui/map/tacticalMapGrammar.js';
import { shipMayStepDown } from '../src/render/wholeShipLodPolicy.js';
import { captureEntityRecord } from '../src/world/worldRecords.js';
import { decorateCapitalBossSpawnSpec } from '../src/missions/capitalBossSpawn.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { GAUNTLET_REGENT_FIGHT_ID } from '../src/systems/survivalWave.js';

test('stampBoss writes one plain record with a fixed key order and the scan label', () => {
  const spec = { data: {} };
  const rec = stampBoss(spec, { kind: 'swarm', name: 'Tidal Engine', wave: 10, mode: 'swarm' });
  assert.deepEqual(Object.keys(rec), ['kind', 'name', 'wave', 'fightId', 'scoreId', 'mode']);
  assert.deepEqual(rec, { kind: 'swarm', name: 'Tidal Engine', wave: 10, fightId: null, scoreId: null, mode: 'swarm' });
  assert.equal(spec.data.boss, rec);
  assert.equal(spec.data.scanLabel, 'Tidal Engine');
  assert.equal(bossOf(spec), rec);
  assert.equal(bossOf({ data: {} }), null);
  assert.equal(bossOf(null), null);
  // JSON-safe, so it survives a save/lane round trip unchanged.
  assert.deepEqual(JSON.parse(JSON.stringify(rec)), rec);
  for (const kind of ['swarm', 'commander', 'capital', 'sector']) {
    assert.equal(stampBoss({}, { kind, name: 'X' }).kind, kind);
  }
});

test('bossFightId is the one place a fight id is built', () => {
  assert.equal(bossFightId('swarm', 10), 'swarm:w10');
  assert.equal(bossFightId('swarm', 10, 'kraken'), 'swarm:w10:kraken');
  assert.equal(bossFightId('gauntlet', 30), 'gauntlet:w30');
  assert.equal(GAUNTLET_REGENT_FIGHT_ID, 'gauntlet:w30');
  assert.equal(fightModeOf('swarm:w10:kraken'), 'swarm');
  assert.equal(fightModeOf('gauntlet:w30'), 'gauntlet');
  assert.equal(fightModeOf('mission-12'), 'adventure');
  assert.equal(fightWaveOf('swarm:w15'), 15);
  assert.equal(fightWaveOf('mission-12'), 0);
});

test('each arena boss has one name: the arena table, with the rotation row for the arena that has none', () => {
  assert.equal(ARENA_BOSS_IDS.length, 6,
    'one boss name per room the Swarm door can fly; the cut Ceres and Tethys rooms carry none');
  for (const arenaId of ARENA_BOSS_IDS) {
    for (const wave of [10, 20, 30]) {
      const label = arenaBossIdentityFor(arenaId, wave).label;
      assert.ok(typeof label === 'string' && label, `${arenaId} wave ${wave} names its boss`);
    }
  }
  assert.equal(arenaBossIdentityFor('helios_core', 10), null, 'the Foundry keeps its own rotation labels');
  assert.ok(SWARM_BOSS_ROTATION.every((row) => typeof row.label === 'string' && row.label), 'every rotation row names its boss');
});

test('every reader answers true for each boss kind and false for a plain ship', () => {
  const plain = { type: 'ship', team: 1, alive: true, data: { enemyTypeId: 'wasp_swarmer' } };
  for (const kind of ['swarm', 'commander', 'capital', 'sector']) {
    const boss = { type: 'ship', team: 1, alive: true, data: { enemyTypeId: 'wasp_swarmer' } };
    stampBoss(boss, { kind, name: 'B' });
    assert.equal(isBossBody(boss), true, `audio ${kind}`);
    assert.equal(isHazardBossBody(boss), true, `hazard ${kind}`);
    assert.equal(isBossShip(boss), true, `marker ${kind}`);
    assert.equal(isBossContact(boss), true, `map ${kind}`);
    assert.equal(shipMayStepDown(boss), false, `lod ${kind}`);
  }
  assert.equal(isBossBody(plain), false);
  assert.equal(isHazardBossBody(plain), false);
  assert.equal(isBossShip(plain), false);
  assert.equal(isBossContact(plain), false);
  assert.equal(shipMayStepDown(plain), true);
  // A crown or a doctrine tag is dressing, not a boss: only the record makes one.
  const crowned = { type: 'ship', team: 1, alive: true, data: { bossDressing: { kind: 'forge_crown' }, missionTag: 'capital_boss' } };
  assert.equal(isBossBody(crowned), false);
  assert.equal(isHazardBossBody(crowned), false);
  // An encounter hull (ace, named boss ship) keeps its own mark in the readers that count it.
  assert.equal(isBossBody({ data: { encounterBoss: true } }), true);
  assert.equal(isBossShip({ data: { encounterBoss: true } }), true);
});

test('a mission capital hull is a boss (Adventure) and carries its score and fight', () => {
  const encounter = requireCapitalBossEncounter('capital_boss_foreman');
  const actor = encounter.actors.find((a) => a.role === 'capital_hull');
  const spec = decorateCapitalBossSpawnSpec({ data: {}, flags: {} }, actor, encounter, { missionId: 'm-7' });
  assert.equal(spec.data.boss.kind, 'capital');
  assert.equal(spec.data.boss.mode, 'adventure');
  assert.equal(spec.data.boss.fightId, 'm-7');
  assert.equal(spec.data.boss.scoreId, encounter.id);
  assert.equal(spec.data.boss.name, encounter.score.name);
  assert.equal(spec.data.missionTag, undefined, 'the mission owns missionTag; the stamp never touches it');
});

test('the sector-boss stamp is saved as the record schema and reads back', () => {
  const entity = {
    id: 5, type: 'ship', alive: true, team: 1, pos: { x: 1, z: 2 }, vel: { x: 0, z: 0 },
    hull: 10, hullMax: 10, homeSectorId: 'sector_ashfall_reach', flags: { persistent: true },
    data: { enemyTypeId: 'dreadnought_boss', bossPoiId: 'poi_boss', bossSectorId: 'sector_ashfall_reach' },
  };
  stampBoss(entity, { kind: 'sector', name: 'Dreadnought', mode: 'adventure' });
  const record = captureEntityRecord(entity, { epoch: 1 });
  assert.ok(record, 'a sector boss is a durable record');
  assert.equal(record.isBoss, true, 'the saved shape keeps its isBoss field, written from the record');
  const plain = captureEntityRecord({ ...entity, data: { ...entity.data, boss: undefined } }, { epoch: 1 });
  assert.equal(plain ? plain.isBoss : false, false);
});

function fightHarness() {
  const entities = new Map();
  const listeners = new Map();
  const bus = {
    on(event, fn) { (listeners.get(event) || listeners.set(event, []).get(event)).push(fn); return () => {}; },
    emit(event, payload) { for (const fn of listeners.get(event) || []) fn(payload); },
  };
  const state = { tick: 0, simTime: 0, playerId: 1, entities };
  const system = createCapitalBossEncounters({ observe: () => ({ boss: null, target: null, active: false }), spawnWing: () => [] });
  system.init({ state, bus, helpers: { routeCombatDamage() {} } });
  bus.emit('game:newGame');
  entities.set(1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, data: {} });
  entities.set(2, { id: 2, type: 'ship', alive: true, pos: { x: 50, z: 0 }, data: {} });
  return { state, system, entities };
}

test('a fight record carries its mode and wave; a start that names none reads them once from the id', () => {
  const { system, state } = fightHarness();
  const a = system.start({ encounterId: 'capital_boss_foreman', fightId: 'swarm:w10', bossId: 2, targetId: 1, mode: 'swarm', wave: 10 });
  assert.equal(a.mode, 'swarm');
  assert.equal(a.wave, 10);
  assert.equal(isSwarmIronMawFight({ encounterId: 'iron_maw', mode: 'swarm' }), false, 'a different score id is not the Maw');
  const b = system.start({ encounterId: 'capital_boss_foreman', fightId: 'mission-3', bossId: 2, targetId: 1 });
  assert.equal(b.mode, 'adventure');
  assert.equal(b.wave, 0);
  assert.ok(state.capitalBossEncounters.fights['swarm:w10']);
});

test('restore re-stamps a hull that was saved without its boss record, and old records learn their mode', () => {
  const { system, state, entities } = fightHarness();
  system.start({ encounterId: 'capital_boss_foreman', fightId: 'swarm:w10', bossId: 2, targetId: 1, mode: 'swarm', wave: 10 });
  const saved = JSON.parse(JSON.stringify(system.serialize()));
  delete saved.fights['swarm:w10'].mode;
  delete saved.fights['swarm:w10'].wave;
  assert.equal(bossOf(entities.get(2)), null, 'the hull of an older save has no record');
  system.restore(saved);
  const fight = state.capitalBossEncounters.fights['swarm:w10'];
  assert.equal(fight.mode, 'swarm');
  assert.equal(fight.wave, 10);
  const boss = bossOf(entities.get(2));
  assert.ok(boss, 'the fight stamps its live hull');
  assert.equal(boss.kind, 'swarm');
  assert.equal(boss.wave, 10);
  assert.equal(boss.fightId, 'swarm:w10');
  assert.equal(boss.scoreId, 'capital_boss_foreman');
  assert.equal(boss.mode, 'swarm');
});
