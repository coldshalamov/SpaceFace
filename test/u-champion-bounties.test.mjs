// fh2-u-champion-bounties — a Pit champion returns as an Adventure bounty.
// Live producers throughout: the Pit record is written by a real settleCrucibleRun, the
// posting rides the real dock:docked handler, the Iron Maw spawns through the real
// capital_boss mission spawn in Ashfall Reach, and it dies to thrown mass on the real
// whip-impact path (combat + tumbleStates), paying once through _completeMission.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createGameState } from '../src/core/gameState.js';
import { CAPITAL_BOSS_TYPE } from '../src/data/missions.js';
import { missions, CHAMPION_BOUNTY_SOURCE } from '../src/systems/missions.js';
import { claims as claimsBase } from '../src/systems/claims.js';
import { combat } from '../src/systems/combat.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import {
  crucibleChampionsBroken,
  emptyCrucibleProfile,
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  saveCrucibleMeta,
  settleCrucibleRun,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import {
  applyFeatureConfigToMaps,
  restoreFeatureMaps,
  snapshotFeatureMaps,
} from '../src/data/featureFlags.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';

const SEED = 17002;
const STATION = 'station_reach';
const SECTOR = 'sector_ashfall_reach';

function memoryStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

function resetMeta(storage) {
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage(storage);
  useCrucibleMetaClock(() => '2026-08-23T00:00:00.000Z');
}

function pitRun(overrides = {}) {
  const state = createGameState(47);
  state.run.kind = 'survival';
  state.run.phase = 'ended';
  state.run.seed = 47;
  state.run.arenaId = 'helios_core';
  state.run.ruleset = 'swarm';
  state.run.wave = 7;
  Object.assign(state.run, overrides);
  return state.run;
}

function pitResult(overrides = {}) {
  return {
    outcome: 'defeat', ruleset: 'swarm', seed: 47, arenaId: 'helios_core',
    wave: 7, deepestWave: 7, wavesCleared: 6, startWave: 1,
    kills: 40, score: 900, credits: 120, xp: 300, picks: [],
    ...overrides,
  };
}

/** The real Pit-completion producer: settle a run whose cleared span covers round 5. */
function breakIronMawInThePit(storage) {
  return settleCrucibleRun({ result: pitResult(), run: pitRun(), storage });
}

function trustBoards(state) {
  state.factions = state.factions || {};
  for (const id of ['faction_vael', 'faction_reach', 'faction_free', 'faction_scn', 'faction_choir']) {
    const rec = state.factions[id] || (state.factions[id] = { rep: 0 });
    rec.rep = 400;
  }
}

function bootAdventure() {
  const sim = createSimulation({
    seed: SEED,
    systems: [missions, claimsBase, combat, tumbleStates],
    updateOrder: [],
  });
  const { state } = sim;
  state.mode = 'flight';
  state.player.credits = 250000;
  trustBoards(state);
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8, mass: 24,
  });
  state.playerId = player.id;
  const completed = [];
  const grants = [];
  sim.bus.on('mission:completed', (p) => completed.push(p));
  sim.bus.on('economy:grantCredits', (p) => grants.push(p));
  return { sim, state, player, completed, grants, missionsSys: sim.registry.get('missions') };
}

function championOffer(h) {
  const board = h.state.missions.boards && h.state.missions.boards[STATION];
  return board && (board.slots || []).find((row) => (
    row && row.source === CHAMPION_BOUNTY_SOURCE
    && row.params && row.params.championId === 'iron_maw'
  ));
}

function targetsByRole(h, mission, role) {
  return (mission.targetEntityIds || []).map((id) => h.state.entities.get(id)).filter((e) => (
    e && e.data && e.data.physicalRole === role
  ));
}

test('a settled Pit run that clears the Iron Maw round writes the broken-champion record; old saves default empty', () => {
  // Old-save fixture: a stored profile with no championsBroken field at all.
  const storage = memoryStorage();
  resetMeta(storage);
  const oldProfile = emptyCrucibleProfile();
  delete oldProfile.championsBroken;
  assert.equal(saveCrucibleMeta(oldProfile, storage), true);
  assert.deepEqual(crucibleChampionsBroken(), {}, 'absent field defaults to no broken champions');
  assert.deepEqual(loadCrucibleMeta(storage).championsBroken, {});

  // A run that never reaches round 5 proves nothing.
  const shallow = settleCrucibleRun({
    result: pitResult({ wave: 3, deepestWave: 3, wavesCleared: 2 }),
    run: pitRun({ wave: 3 }),
    storage,
  });
  assert.equal(shallow.profile.championsBroken.iron_maw, undefined);
  assert.deepEqual(crucibleChampionsBroken(), {});

  // The real producer: a settled run whose span covers the round-5 champion.
  const settled = breakIronMawInThePit(storage);
  assert.ok(settled.result.championsBroken.includes('iron_maw'));
  const row = settled.profile.championsBroken.iron_maw;
  assert.equal(row.wave, 5);
  assert.equal(row.arenaId, 'helios_core');
  assert.deepEqual(crucibleChampionsBroken().iron_maw.wave, 5, 'the live read sees the record');

  // A later shallow run neither clears nor duplicates the record.
  const again = settleCrucibleRun({
    result: pitResult({ wave: 3, deepestWave: 3, wavesCleared: 2 }),
    run: pitRun({ wave: 3 }),
    storage,
  });
  assert.equal(again.profile.championsBroken.iron_maw.wave, 5);
  assert.equal(again.result.championsBroken, undefined, 'already-broken never re-fires');
});

test('the bounty posts on the Reach dock after the Pit kill, spawns as the Iron Maw in Ashfall, pays once, and stays consumed after reload', () => {
  const flags = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try {
    const storage = memoryStorage();
    resetMeta(storage);
    const h = bootAdventure();
    try {
      // Before the Pit record exists, the Reach dock posts no bounty.
      h.sim.bus.emit('dock:docked', { stationId: STATION });
      assert.equal(championOffer(h), undefined, 'no broken champion, no posting');

      // Break the Iron Maw in the Pit through the real settle, then dock again.
      breakIronMawInThePit(storage);
      h.sim.bus.emit('dock:docked', { stationId: STATION });
      const offer = championOffer(h);
      assert.ok(offer, 'the bounty posts on the ordinary dock route');
      assert.equal(offer.type, CAPITAL_BOSS_TYPE);
      assert.equal(offer.destSectorId, SECTOR);
      assert.equal(offer.params.capitalBossId, 'champion_bounty_iron_maw');
      assert.equal(offer.params.encounterId, 'capital_boss_hulk');
      assert.equal(offer.params.championBounty, true);

      // Accept and fly to its ground: the capital spawn fields the sheet hull.
      offer.collateral_cr = 0;
      assert.equal(h.missionsSys.acceptMission(offer.id), true);
      const mission = h.state.missions.active.find((m) => (
        m && m.status === 'active' && m.source === CHAMPION_BOUNTY_SOURCE
      ));
      assert.ok(mission, 'bounty is active');
      h.state.world.currentSectorId = SECTOR;
      h.missionsSys._ensureMissionTargets(mission);
      const capital = targetsByRole(h, mission, 'capital_hull')[0];
      const rock = targetsByRole(h, mission, 'throw_mass')[0];
      assert.ok(capital && rock, 'the Maw and its ballast spawn');
      assert.equal(capital.data.scanLabel, 'IRON MAW');
      assert.equal(capital.hullMax, 680, 'boss-sheet hull, not the stock archetype');
      assert.equal(capital.mass, 420, 'boss-sheet mass');
      assert.equal(capital.data.boss && capital.data.boss.mode, 'adventure');
      assert.equal(capital.data.boss && capital.data.boss.scoreId, 'capital_boss_hulk');
      assert.equal(capital.flags && capital.flags.invuln, false);

      // Kill it the Pit way: thrown mass, repeated whip impacts through combat.
      let throws = 0;
      while (capital.alive !== false && throws < 12) {
        h.sim.bus.emit('massline:throw', { payloadId: rock.id, aimTargetId: capital.id, payloadSpeed: 88 });
        h.sim.bus.emit('tether:whipImpact', {
          victimId: capital.id, targetId: rock.id, rating: 'solid', relSpeed: 88,
          mass: rock.mass || 180, momentum: 72000,
        });
        h.state.tick = (h.state.tick | 0) + 1;
        if (h.sim.registry.get('combat')?.kernel?.prePhysics) h.sim.registry.get('combat').kernel.prePhysics(1 / 60);
        if (h.sim.registry.get('tumbleStates')?.update) h.sim.registry.get('tumbleStates').update(1 / 60, h.state);
        throws += 1;
      }
      assert.equal(capital.alive, false, 'thrown mass brings the Maw down');
      assert.equal(mission.status, 'completed');
      const done = h.completed.filter((row) => row.capitalBossId === 'champion_bounty_iron_maw');
      assert.equal(done.length, 1, 'completion fires once');
      const purse = h.grants.filter((g) => g && g.reason === `mission:${mission.id}`);
      assert.equal(purse.length, 1, 'the purse pays once');
      assert.ok(purse[0].amount > 0, 'the purse is real money');
      assert.ok(h.state.missions.championBountyLedger.iron_maw, 'the posting is consumed');

      // Reload through the REAL serialize()/deserialize() path (plain): the
      // championBountyLedger must ride the payload, so the consumed bounty
      // never re-posts and no second champion spawns.
      const payload = JSON.parse(JSON.stringify(h.missionsSys.serialize()));
      assert.ok(payload.championBountyLedger && payload.championBountyLedger.iron_maw,
        'serialize() writes the champion bounty ledger');
      const h2 = bootAdventure();
      try {
        h2.missionsSys.deserialize(payload);
        assert.ok(h2.state.missions.championBountyLedger.iron_maw,
          'deserialize() restores the champion bounty ledger');
        h2.sim.bus.emit('dock:docked', { stationId: STATION });
        assert.equal(championOffer(h2), undefined, 'consumed bounty stays gone after reload');
        const capitals = [...h2.state.entities.values()].filter((e) => (
          e && e.data && e.data.physicalRole === 'capital_hull'
        ));
        assert.equal(capitals.length, 0, 'no second champion spawns after reload');
      } finally {
        h2.sim.dispose();
      }

      // Same proof through the chunked lane (deserializeChunked), which the
      // async restore uses.
      const h3 = bootAdventure();
      try {
        for (const _ of h3.missionsSys.deserializeChunked(JSON.parse(JSON.stringify(payload)))) { /* drain */ }
        assert.ok(h3.state.missions.championBountyLedger.iron_maw,
          'deserializeChunked() restores the champion bounty ledger');
        h3.sim.bus.emit('dock:docked', { stationId: STATION });
        assert.equal(championOffer(h3), undefined, 'consumed bounty stays gone after chunked reload');
      } finally {
        h3.sim.dispose();
      }
    } finally {
      h.sim.dispose();
    }
  } finally {
    restoreFeatureMaps(flags);
  }
});

test('an abandoned bounty leaves no purse and no ledger stamp, and posts again on the next dock', () => {
  const flags = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try {
    const storage = memoryStorage();
    resetMeta(storage);
    breakIronMawInThePit(storage);
    const h = bootAdventure();
    try {
      h.sim.bus.emit('dock:docked', { stationId: STATION });
      const offer = championOffer(h);
      assert.ok(offer, 'bounty posted');
      offer.collateral_cr = 0;
      assert.equal(h.missionsSys.acceptMission(offer.id), true);
      const mission = h.state.missions.active.find((m) => (
        m && m.status === 'active' && m.source === CHAMPION_BOUNTY_SOURCE
      ));
      assert.ok(mission);
      h.missionsSys.abandonMission(mission.id);
      assert.equal((h.state.missions.active || []).some((m) => m && m.id === mission.id), false);
      assert.equal(h.state.missions.championBountyLedger, undefined, 'abandon consumes nothing');
      assert.equal(h.grants.length, 0, 'abandon pays nothing');
      h.sim.bus.emit('dock:docked', { stationId: STATION });
      assert.ok(championOffer(h), 'the posting returns for a pilot who walks away');
    } finally {
      h.sim.dispose();
    }
  } finally {
    restoreFeatureMaps(flags);
  }
});

test('an old save without the champion bounty ledger loads empty and posts normally; garbage entries drop', () => {
  const flags = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try {
    const storage = memoryStorage();
    resetMeta(storage);
    breakIronMawInThePit(storage);

    // Old-save fixture: the real serialize() payload with the (new) ledger key
    // deleted, as a save written before the fix would look.
    const seed = bootAdventure();
    let oldPayload;
    try {
      oldPayload = JSON.parse(JSON.stringify(seed.missionsSys.serialize()));
    } finally {
      seed.sim.dispose();
    }
    delete oldPayload.championBountyLedger;

    const h = bootAdventure();
    try {
      for (const _ of h.missionsSys.deserializeChunked(JSON.parse(JSON.stringify(oldPayload)))) { /* drain */ }
      assert.deepEqual(h.state.missions.championBountyLedger ?? {},
        {}, 'absent ledger loads as empty');
      h.sim.bus.emit('dock:docked', { stationId: STATION });
      assert.ok(championOffer(h), 'the bounty posts normally from an old save');
    } finally {
      h.sim.dispose();
    }

    // Unknown / garbage ledger entries are dropped on the way in; a bare
    // completed flag still counts as completed.
    const h2 = bootAdventure();
    try {
      const garbagePayload = JSON.parse(JSON.stringify(oldPayload));
      garbagePayload.championBountyLedger = {
        iron_maw: true,
        forge_regent: { atSimTime: 5 },
        junk: 'nope',
      };
      h2.missionsSys.deserialize(garbagePayload);
      assert.deepEqual(h2.state.missions.championBountyLedger,
        { iron_maw: { atSimTime: null } }, 'only the known completed champion survives');
      h2.sim.bus.emit('dock:docked', { stationId: STATION });
      assert.equal(championOffer(h2), undefined, 'a garbage-restored completion still blocks the repost');
    } finally {
      h2.sim.dispose();
    }
  } finally {
    restoreFeatureMaps(flags);
  }
});
