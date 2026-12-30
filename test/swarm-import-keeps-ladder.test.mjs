// PLAY-IMPORT-KEEPS-STARS — loading an exported save, or two windows saving at once, never
// takes earned Swarm proof away: stars, checkpoints, open rooms, broken champions and the
// last Adventure death all merge upward in mergeCrucibleProfiles. The interrupted-run
// resume stays null on purpose: a merge never resurrects a cleared run.
// The round trips run through the live ways in: the save system's export and import, and the
// player profile store with the same merge map src/main.js hands it.
// Run: node --test test/swarm-import-keeps-ladder.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

import {
  applySwarmLadderResult,
  applySwarmRoomFacts,
  emptySwarmLadder,
  mergeSwarmLadder,
  migrateSwarmLadder,
  swarmArenaIsUnlocked,
  swarmLadderStarTotal,
} from '../src/data/swarmLadder.js';
import { installPlayerProfile, openPlayerProfile } from '../src/save/store/playerProfile.js';
import {
  CRUCIBLE_META_STORAGE_KEY,
  emptyCrucibleProfile,
  loadCrucibleMeta,
  mergeCrucibleProfiles,
  normalizeChampionsBroken,
  parseCrucibleMeta,
  saveCrucibleMeta,
} from '../src/systems/survivalRecords.js';
import { campaignHost, campaignStore } from './helpers/campaignStore.mjs';

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key(index) { return [...values.keys()][index] ?? null; },
    getItem(key) { return values.has(String(key)) ? values.get(String(key)) : null; },
    setItem(key, value) { values.set(String(key), String(value)); },
    removeItem(key) { values.delete(String(key)); },
    clear() { values.clear(); },
  };
}

/** Earn ladder rows the way a settled run does: through applySwarmLadderResult. */
function earn(ladder, arenaId, facts) {
  return applySwarmLadderResult(ladder, { arenaId, ...facts }).ladder;
}

function validResume(over = {}) {
  return {
    wave: 6,
    seed: 73311,
    arenaId: 'helios_core',
    ruleset: 'swarm',
    ship: { defId: 'ship_kestrel', loadout: [] },
    run: {
      wave: 5, block: 0, act: 0, xp: 10, level: 1, score: 100, credits: 20,
      modifiers: [], draftHistory: [], shopHistory: [], arenaMutators: [],
      pilot: null, style: null, buildCode: null,
      endlessTwistsBeaten: [], endlessTwistOffset: null, telemetry: {},
    },
    savedAt: '2026-06-01T00:00:00.000Z',
    ...over,
  };
}

/** The exported save's profile: two stars in the Foundry, checkpoint at round 11 (zone 1),
 * Lagrange entered and stamped open, one champion broken, a death note, a live resume. */
function exporterProfile() {
  const profile = emptyCrucibleProfile();
  let ladder = earn(emptySwarmLadder(), 'helios_core', {
    startWave: 1, lastClearedWave: 5, deepestWave: 9, zoneChains: { '0': 0 },
  });
  ladder = earn(ladder, 'lagrange_crucible', {
    startWave: 1, lastClearedWave: 4, deepestWave: 4, zoneChains: {},
  });
  ladder = applySwarmRoomFacts(ladder, { ironMawKilled: true }).ladder;
  profile.ladder = ladder;
  profile.championsBroken = normalizeChampionsBroken({
    iron_maw: { wave: 5, arenaId: 'helios_core', at: '2026-06-01T00:00:00.000Z' },
  });
  profile.lastAdventureDeath = {
    attacker: 'Iron Maw', weaponId: 'jaws', weapon: 'Jaws', factionId: 'pit',
    context: 'round 5', sectorId: 'sector_helios_prime', recordedAt: '2026-06-01T00:00:00.000Z',
  };
  profile.resume = validResume();
  return profile;
}

/** The stored profile the export lands on: three stars in Cryo, zone 1 cleared in the
 * Foundry, an older death note, no resume of its own. */
function storedProfile() {
  const profile = emptyCrucibleProfile();
  let ladder = earn(emptySwarmLadder(), 'helios_core', {
    startWave: 11, lastClearedWave: 15, deepestWave: 15, zoneChains: { '1': 5 },
  });
  ladder = earn(ladder, 'cryo_drift', {
    startWave: 1, lastClearedWave: 5, deepestWave: 7, zoneChains: { '0': 20 },
  });
  profile.ladder = ladder;
  profile.lastAdventureDeath = {
    attacker: 'Dart', weaponId: 'dart', weapon: 'Dart', factionId: 'pit',
    context: 'round 2', sectorId: 'sector_helios_prime', recordedAt: '2026-05-01T00:00:00.000Z',
  };
  return profile;
}

/** The exact sequence saveSystem._importProfileSideBags runs for the crucible bag. */
function importBagInto(exportedRaw, storage) {
  const incoming = parseCrucibleMeta(exportedRaw);
  const merged = mergeCrucibleProfiles(incoming, loadCrucibleMeta(storage));
  assert.equal(saveCrucibleMeta(merged, storage), true, 'merged profile saves');
  return loadCrucibleMeta(storage);
}

test('mergeSwarmLadder takes the higher of every mark and never lowers one', () => {
  const a = migrateSwarmLadder({
    arenas: {
      helios_core: { zones: { '0': { stars: 2, bestChain: 15 }, '1': { stars: 0, bestChain: 3 } }, bestWave: 9, checkpoint: 1 },
      lagrange_crucible: { zones: {}, bestWave: 4, checkpoint: 0 },
    },
    rooms: { lagrange_crucible: true },
  });
  const b = migrateSwarmLadder({
    arenas: {
      helios_core: { zones: { '0': { stars: 1, bestChain: 25 }, '1': { stars: 3, bestChain: 30 } }, bestWave: 14, checkpoint: 2 },
      cryo_drift: { zones: { '0': { stars: 1, bestChain: 0 } }, bestWave: 6, checkpoint: 1 },
    },
    rooms: { cryo_drift: true },
  });
  const merged = mergeSwarmLadder(a, b);
  assert.deepEqual(merged.arenas.helios_core.zones['0'], { stars: 2, bestChain: 25 });
  assert.deepEqual(merged.arenas.helios_core.zones['1'], { stars: 3, bestChain: 30 });
  assert.equal(merged.arenas.helios_core.bestWave, 14);
  assert.equal(merged.arenas.helios_core.checkpoint, 2);
  assert.deepEqual(merged.arenas.lagrange_crucible, a.arenas.lagrange_crucible, 'one-sided arena survives whole');
  assert.deepEqual(merged.arenas.cryo_drift, b.arenas.cryo_drift, 'one-sided arena survives whole');
  assert.deepEqual(merged.rooms, { lagrange_crucible: true, cryo_drift: true }, 'room stamps union');
  assert.equal(swarmArenaIsUnlocked(merged, 'lagrange_crucible'), true);
  assert.equal(swarmArenaIsUnlocked(merged, 'cryo_drift'), true);
  // Idempotent, and an empty side changes nothing in either argument order.
  assert.deepEqual(mergeSwarmLadder(merged, merged), merged);
  assert.deepEqual(mergeSwarmLadder(a, emptySwarmLadder()), a);
  assert.deepEqual(mergeSwarmLadder(emptySwarmLadder(), b), b);
  assert.deepEqual(mergeSwarmLadder(null, undefined), { arenas: {} }, 'no ladder anywhere keeps the old shape');
});

test('an exported save imports over a stored profile and keeps every star, room and checkpoint', () => {
  const exporterStorage = memoryStorage();
  assert.equal(saveCrucibleMeta(exporterProfile(), exporterStorage), true);
  const exportedRaw = exporterStorage.getItem(CRUCIBLE_META_STORAGE_KEY);
  assert.equal(typeof exportedRaw, 'string', 'exporter wrote the crucible bag envelope');

  const storage = memoryStorage();
  assert.equal(saveCrucibleMeta(storedProfile(), storage), true);
  const back = importBagInto(exportedRaw, storage);

  // The higher of each side is there — the import added, the stored profile kept its own.
  assert.equal(back.ladder.arenas.helios_core.zones['0'].stars, 2, 'exported Foundry stars arrive');
  assert.equal(back.ladder.arenas.helios_core.zones['1'].stars, 2, 'stored zone-1 stars survive');
  assert.equal(back.ladder.arenas.helios_core.zones['1'].bestChain, 5);
  assert.equal(back.ladder.arenas.cryo_drift.zones['0'].stars, 3, 'stored Cryo stars survive');
  assert.equal(back.ladder.arenas.helios_core.checkpoint, 2, 'higher checkpoint wins');
  assert.equal(back.ladder.arenas.helios_core.bestWave, 15);
  assert.equal(back.ladder.arenas.lagrange_crucible.bestWave, 4, 'entered room record arrives');
  assert.equal(swarmArenaIsUnlocked(back.ladder, 'lagrange_crucible'), true, 'Lagrange is open');
  assert.equal(swarmLadderStarTotal(back.ladder), 7);
  assert.equal(back.championsBroken.iron_maw.arenaId, 'helios_core', 'broken champion arrives');
  assert.equal(back.lastAdventureDeath.attacker, 'Iron Maw', 'fresher death note wins');
  assert.equal(back.resume, null, 'merge never resurrects the interrupted run');
});

test('importing an old save with no ladder changes nothing', () => {
  const storage = memoryStorage();
  const stored = exporterProfile();
  assert.equal(saveCrucibleMeta(stored, storage), true);
  const oldRaw = JSON.stringify({
    schemaVersion: 2,
    unlocks: { legacy_unlock: { at: '2026-01-01T00:00:00.000Z' } },
  });
  const back = importBagInto(oldRaw, storage);
  assert.deepEqual(back.ladder, migrateSwarmLadder(stored.ladder), 'ladder untouched by a ladderless import');
  assert.deepEqual(back.championsBroken, stored.championsBroken);
  assert.equal(back.lastAdventureDeath.attacker, 'Iron Maw');
  assert.equal(back.resume, null, 'resumeless import clears the slot (stays null)');
  assert.equal(back.unlocks.legacy_unlock.at, '2026-01-01T00:00:00.000Z', 'the old save still contributes');
});

/* ── the player profile store, merged the way src/main.js merges it ──────────────────── */

const MERGE = { crucible: mergeCrucibleProfiles };

/** Earn a Foundry zone and break its champion, the way window A's settled run does. */
function playFoundry(storage, bounty) {
  const profile = loadCrucibleMeta(storage);
  profile.ladder = earn(profile.ladder, 'helios_core', {
    startWave: 1, lastClearedWave: 5, deepestWave: 9, zoneChains: { '0': 20 },
  });
  profile.championsBroken = normalizeChampionsBroken({
    iron_maw: { wave: 5, arenaId: 'helios_core', at: '2026-06-01T00:00:00.000Z' },
  });
  profile.hangar.bounty = bounty;
  assert.equal(saveCrucibleMeta(profile, storage), true);
}

/** Earn Cryo stars and enter Lagrange, the way window B's settled run does. */
function playSpaceRooms(storage, bounty) {
  const profile = loadCrucibleMeta(storage);
  profile.ladder = earn(profile.ladder, 'cryo_drift', {
    startWave: 1, lastClearedWave: 5, deepestWave: 8, zoneChains: { '0': 0 },
  });
  profile.ladder = earn(profile.ladder, 'lagrange_crucible', {
    startWave: 1, lastClearedWave: 0, deepestWave: 3, zoneChains: {},
  });
  profile.hangar.bounty = bounty;
  assert.equal(saveCrucibleMeta(profile, storage), true);
}

function assertBothWindowsKept(profile) {
  assert.equal(profile.ladder.arenas.helios_core.zones['0'].stars, 3, 'Foundry stars are there');
  assert.equal(profile.ladder.arenas.helios_core.checkpoint, 1, 'Foundry checkpoint is there');
  assert.equal(profile.ladder.arenas.cryo_drift.zones['0'].stars, 2, 'Cryo stars are there');
  assert.equal(profile.ladder.arenas.cryo_drift.checkpoint, 1, 'Cryo checkpoint is there');
  assert.equal(profile.ladder.arenas.lagrange_crucible.bestWave, 3, 'Lagrange is still entered');
  assert.equal(profile.championsBroken.iron_maw.wave, 5, 'broken champion is there');
}

test('a flight holding an older copy files on top of the stars instead of over them', async t => {
  const { store } = await campaignStore(t);
  const page = openPlayerProfile(store, 'test', MERGE);
  await page.ready;
  const link = page.connectPlayer();
  t.after(() => link.port.close());
  const flight = installPlayerProfile(link);
  // The page banks first; the flight has not received that record when it writes its own.
  playFoundry(page, 0);
  playSpaceRooms(flight, 0);
  assert.ok((await flight.flush()).ok);
  const reopened = openPlayerProfile(store, 'test', MERGE);
  await reopened.ready;
  assertBothWindowsKept(loadCrucibleMeta(reopened));
});

test('two windows saving at once keep each other\'s stars, and the first wallet stands', async t => {
  const { store } = await campaignStore(t);
  const first = openPlayerProfile(store, 'test', MERGE);
  const second = openPlayerProfile(store, 'test', MERGE);
  await Promise.all([first.ready, second.ready]);
  playFoundry(first, 100);
  assert.ok((await first.flush()).ok);
  playSpaceRooms(second, 999);
  // The wallet is not additive, so the collision is still reported to the second window.
  assert.equal((await second.flush()).ok, false);
  assert.ok((await second.flush()).ok);
  assertBothWindowsKept(loadCrucibleMeta(second));
  const reopened = openPlayerProfile(store, 'test', MERGE);
  await reopened.ready;
  const back = loadCrucibleMeta(reopened);
  assertBothWindowsKept(back);
  assert.equal(back.hangar.bounty, 100, 'the stored wallet is kept, never added to');
});

/* ── every-key guard ──────────────────────────────────────────────────────────────────── */

// A cabinet-eligible result row (the same stamp settleCrucibleRun files), so the rich
// fixture's cabinet entry survives migration.
const CABINET_RESULT = {
  outcome: 'defeat', seed: 4242, arenaId: 'helios_core', ruleset: 'swarm',
  wave: 4, deepestWave: 4, wavesCleared: 3, highestRoundEntered: 4, lastRoundCleared: 3,
  score: 1200, credits: 80, bestChain: 7,
  recordRules: {
    mode: 'swarm', arenaId: 'helios_core', balanceRevision: 'cabinet-test-v1',
    physicsRevision: 'rapier-test-v1', scoringRevision: 'survival-v1', difficulty: 'contender',
    loadoutRules: '{"ruleset":"swarm","starter":"physics_toolkit"}',
    simulationAssistProfile: 'assisted', complete: true,
  },
};

/** A profile with something earned under every key emptyCrucibleProfile() returns. */
function richProfile() {
  const profile = emptyCrucibleProfile();
  profile.unlocks = { probe_unlock: { at: '2026-06-01T00:00:00.000Z' } };
  profile.records.byKey = {
    probe_key: {
      attempts: 2, victories: 1, bestScore: 100, deepestWave: 5, bestKills: 10,
      bestSeed: 7, bestWinTimeS: null, bestResult: null, tiedResults: [], tieCount: 0,
    },
  };
  Object.assign(profile.records.lifetime, {
    runs: 3, victories: 1, defeats: 2, deepestWave: 12, bestScore: 5000, bestKills: 40,
  });
  profile.history = [{ schemaVersion: 1, seed: 7, outcome: 'defeat', score: 100 }];
  profile.cabinet = {
    nextId: 9,
    entries: [{ id: 'cab-1', recordedAt: '2026-06-01T00:00:00.000Z', initials: 'AB7', result: CABINET_RESULT }],
  };
  profile.daily = {
    byDate: {
      '2026-06-01': {
        dateKey: '2026-06-01', seed: 5, bestScore: 100, deepestWave: 3,
        attempts: 1, lastOutcome: 'defeat', recordedAt: '2026-06-01T01:00:00.000Z',
      },
    },
  };
  profile.ghosts = {
    byHash: {
      '424242': {
        hash: 424242, seed: 4242, hullId: 'ship_kestrel', frameCount: 2,
        frames: [{ t: 0, x: 0, z: 0, r: 0 }, { t: 12, x: 300, z: 40, r: 1.5 }],
        recordedAt: '2026-06-01T01:00:00.000Z', recordRules: null,
      },
    },
    lastHash: 424242,
  };
  profile.bestLines = [{
    points: 500, seed: 7, multiplier: 2,
    acts: [{ episodeId: 'ep1', trickId: 'rope_throw', name: 'Rope Throw', evidence: [{ tick: 3 }], points: 50, tick: 3 }],
  }];
  profile.hangar = {
    bounty: 250, ranks: { probe_rank: 2 }, settledKeys: ['probe-key'],
    ownedHulls: ['ship_kestrel'],
  };
  profile.scrap = { earned: 900, paid: { hull: [400] }, settled: ['run:probe'] };
  profile.ladder = {
    arenas: {
      helios_core: { zones: { '0': { stars: 2, bestChain: 15 } }, bestWave: 9, checkpoint: 1 },
      lagrange_crucible: { zones: {}, bestWave: 4, checkpoint: 0 },
    },
    rooms: { lagrange_crucible: true },
  };
  profile.crossover = {
    earned: { 'hull:ship_saucer': { wave: 30, at: '2026-06-01T00:00:00.000Z' } },
    seenWeapons: {}, seenHulls: {},
  };
  profile.championsBroken = {
    iron_maw: { wave: 5, arenaId: 'helios_core', at: '2026-06-01T00:00:00.000Z' },
  };
  profile.challenges = {
    daily: { '2026-06-01': { dateKey: '2026-06-01', wavesCleared: 4, bounty: 100, at: '2026-06-01T00:00:00.000Z' } },
    weekly: { '2026-W23': { weekKey: '2026-W23', mutatorId: 'probe', wavesCleared: 6, bounty: 300, at: '2026-06-01T00:00:00.000Z' } },
  };
  profile.lastAdventureDeath = {
    attacker: 'Iron Maw', weaponId: 'jaws', weapon: 'Jaws', factionId: 'pit',
    context: 'round 5', sectorId: 'sector_helios_prime', recordedAt: '2026-06-01T00:00:00.000Z',
  };
  profile.lineMeta = { earned: { line_head_coupler: { at: '2026-06-01T00:00:00.000Z' } } };
  profile.resume = validResume();
  profile.runsStarted = 4;
  profile.verbsDone = { ...profile.verbsDone, rope: 3 };
  profile.toolsSeen = { tk: 1 };
  // 7fbd762164 (pilotDeeds) and 87685fb9ef (kilnSeen): the cast's memory bags join the profile;
  // the merge maxes their counters upward like verbsDone/toolsSeen.
  profile.pilotDeeds = { ...profile.pilotDeeds, relics: 2, claims: 1 };
  profile.kilnSeen = {
    deeds: { ...profile.kilnSeen.deeds, relics: 1 },
    used: { ...profile.kilnSeen.used, claims: 3 },
  };
  return profile;
}

test('every key of emptyCrucibleProfile survives an import in both directions', () => {
  const bare = emptyCrucibleProfile();
  // The guard list: a key added to emptyCrucibleProfile() fails here until this fixture
  // earns under it and the merge writes it — the hole this row closes cannot reopen quietly.
  // The only two allowed exceptions are schemaVersion (stays current) and resume (stays
  // null on purpose, so a merge never resurrects a cleared run).
  const RICH_KEYS = [
    'bestLines', 'cabinet', 'challenges', 'championsBroken', 'crossover', 'daily', 'ghosts',
    'hangar', 'history', 'kilnSeen', 'lastAdventureDeath', 'ladder', 'lineMeta', 'pilotDeeds',
    'records', 'resume', 'runsStarted', 'schemaVersion', 'scrap', 'toolsSeen', 'unlocks', 'verbsDone',
  ];
  assert.deepEqual(
    Object.keys(bare).sort(), [...RICH_KEYS].sort(),
    'new empty-profile key: give richProfile() a value under it and make the merge write it',
  );
  const rich = richProfile();
  const directions = [
    ['rich imported over empty stored', mergeCrucibleProfiles(rich, bare)],
    ['empty imported over rich stored', mergeCrucibleProfiles(bare, rich)],
  ];
  for (const [label, merged] of directions) {
    for (const key of Object.keys(bare)) {
      if (key === 'schemaVersion') {
        assert.equal(merged[key], bare[key], `${label}: schemaVersion stays current`);
      } else if (key === 'resume') {
        assert.equal(merged.resume, null, `${label}: resume stays null on purpose`);
      } else {
        assert.equal(
          isDeepStrictEqual(merged[key], bare[key]), false,
          `${label}: import resets ${key} to the empty default`,
        );
      }
    }
    assert.deepEqual(merged.ladder, migrateSwarmLadder(rich.ladder), `${label}: ladder arrives whole`);
    assert.deepEqual(merged.championsBroken, normalizeChampionsBroken(rich.championsBroken), `${label}: champions arrive`);
    assert.equal(merged.lastAdventureDeath.attacker, 'Iron Maw', `${label}: death note arrives`);
    assert.equal(merged.resume, null, `${label}: merge never resurrects a resume`);
  }
  // Re-merging the output over itself leaves the earned-proof slices untouched.
  const once = directions[0][1];
  const twice = mergeCrucibleProfiles(once, once);
  for (const key of ['ladder', 'championsBroken', 'lastAdventureDeath']) {
    assert.deepEqual(twice[key], once[key], `merge is idempotent for ${key}`);
  }
  assert.equal(twice.resume, null, 're-merge keeps resume null');
});

/* ── the save system's own export and import ─────────────────────────────────────────── */

test('a save exported and imported through the save system keeps every star and room', async t => {
  const { h, save, store } = await campaignHost(t);
  await h.send(1);
  const exporterStorage = memoryStorage();
  assert.equal(saveCrucibleMeta(exporterProfile(), exporterStorage), true);
  save._profile = exporterStorage;
  assert.equal(await save.saveAsync('1'), true);
  const [campaignId] = await store.campaignIds();
  const exported = await save.exportSlotAsync(campaignId + ':1');
  assert.ok(JSON.parse(exported).profile.crucibleMeta, 'the export carries the Swarm bag');

  const storage = memoryStorage();
  assert.equal(saveCrucibleMeta(storedProfile(), storage), true);
  save._profile = storage;
  assert.ok(await save.importString(exported, '1'));
  const back = loadCrucibleMeta(storage);
  assert.equal(back.ladder.arenas.helios_core.zones['0'].stars, 2, 'exported Foundry stars arrive');
  assert.equal(back.ladder.arenas.cryo_drift.zones['0'].stars, 3, 'stored Cryo stars survive the import');
  assert.equal(back.ladder.arenas.helios_core.checkpoint, 2, 'higher checkpoint wins');
  assert.equal(swarmArenaIsUnlocked(back.ladder, 'lagrange_crucible'), true, 'Lagrange stays open');
  assert.equal(back.championsBroken.iron_maw.wave, 5, 'broken champion arrives');
  assert.equal(back.resume, null, 'the import leaves no resume (stays null)');
});
