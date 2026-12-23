// fh2-content-first-hour-mastery-feats — the eight mastery feats earn once from RAW bus events
// through the live achievements installer, persist in the achievements bag's `feats` map (old
// profiles load with `feats: {}`, trickFeats untouched), and announce `feat:earned { id, wave }`
// exactly once per id. Payload shapes are copied from the live emit sites:
//   tetherGameplay.js  tether:latched {sourceId,targetId,type,massRatio,context,previewMatched}
//                      tether:releaseRated {...rating, classification, deliberate, sourceId}
//   masslineThrow.js   massline:throw {...runtime.lastThrow, lineActionReceipt}
//   collisionConsequences.js _emitHeroSource  combat:throwKillHeavy {pos, impactNormal, mass}
//   ploughFlight.js    combat:ploughKill {pos, impactNormal, mass}
//   telekinesis.js     telekinesis:cast {thrown, tick, dir}  (`thrown` is a count, not an array)
//   swarmChain.js      swarm:chain {chain, best, cause, step, at, wave}
//   damage.js          combat:damage {targetId, attackerId, amount, applied, hullDamage, isPlayer}
//   survivalWave.js    run:waveCleared {wave, runWave, killed, starved, tick}
// `hero:beat` is never subscribed: a beat-shaped receipt earns nothing here.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { MASTERY_FEATS } from '../src/data/achievements.js';
import { SWARM_DARES } from '../src/data/swarmDares.js';
import {
  ACHIEVEMENTS_STORAGE_KEY,
  MASTERY_FEAT_EARNED_EVENT,
  MASTERY_FEAT_EVENT_HANDLERS,
  installAchievements,
  loadAchievementBag,
  mergeAchievementBags,
  parseAchievementBag,
  resetAchievementsForTests,
  useAchievementClock,
} from '../src/systems/achievements.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';

const PLAYER = 1;

function mapStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(key),
  };
}

let clockNow = '2026-12-09T12:00:00.000Z';

function harness({ storage = mapStorage(), wave = 4 } = {}) {
  const bus = createBus();
  const feats = [];
  bus.on(MASTERY_FEAT_EARNED_EVENT, (payload) => feats.push(payload));
  const state = {
    playerId: PLAYER, simTime: 100, onboarding: { active: false, finished: true },
    run: { kind: 'survival', wave },
  };
  const ledger = installAchievements({ bus, state, storage, shell: null, voice: false });
  return { bus, storage, state, ledger, feats };
}

test.beforeEach(() => {
  resetAchievementsForTests();
  resetCrucibleMetaForTests();
  clockNow = '2026-12-09T12:00:00.000Z';
  useAchievementClock(() => clockNow);
});

test('the feat table includes Adventure marks and raw event handlers', () => {
  assert.deepEqual(MASTERY_FEATS.map((f) => f.id), [
    'corsair_break', 'clean_tow', 'hopper_swing', 'tug_won', 'first_rope', 'first_throw', 'razor_release', 'throw_kill_heavy',
    'plough_kill', 'tk_box_3', 'chain_25', 'clean_round', ...SWARM_DARES.map((d) => `dare_${d.id}`),
  ]);
  // Every table row except clean_round (earned by the wave tracker) has a raw-event handler.
  assert.deepEqual(
    Object.keys(MASTERY_FEAT_EVENT_HANDLERS).sort(),
    // tug_won has two sources.
    [...new Set(['tug:won', ...MASTERY_FEATS.filter((f) => !['clean_round', 'clean_tow', 'hopper_swing'].includes(f.id)).map((f) => f.event)])].sort(),
  );
  assert.ok(!Object.keys(MASTERY_FEAT_EVENT_HANDLERS).includes('hero:beat'));
});

test('each raw feat earns once with {id,wave}, near-misses and hero:beat earn nothing', () => {
  const h = harness({ wave: 4 });

  // Near-misses first: none of these may earn.
  h.bus.emit('tether:latched', { sourceId: 99, targetId: 9, type: 'massline', context: 'selected' });
  h.bus.emit('tether:releaseRated', { targetId: 9, sourceId: PLAYER, classification: 'clean', deliberate: true });
  h.bus.emit('tether:releaseRated', { targetId: 9, sourceId: 99, classification: 'razor', deliberate: true });
  h.bus.emit('telekinesis:cast', { thrown: 2, tick: 120, dir: { x: 1, z: 0 } });
  h.bus.emit('swarm:chain', { chain: 24, best: 24, cause: 'rock', step: 1, at: 10, wave: 6 });
  // hero:beat (heroBeat.js _beat payload) must never substitute for the raw events.
  h.bus.emit('hero:beat', { cause: 'throwKillHeavy', pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, massClass: 'heavy' });
  h.bus.emit('hero:beat', { cause: 'ploughKill', pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, massClass: 'medium' });
  assert.deepEqual(h.feats, [], 'near-misses, other actors and hero:beat earn nothing');

  // The live shapes, one feat each. Wave comes from state.run.wave unless the payload names one.
  h.bus.emit('tether:latched', {
    sourceId: PLAYER, targetId: 9, type: 'massline', massRatio: 1.2,
    context: 'selected', previewMatched: true, selectionReceiptId: 'massline-acquisition:29',
  });
  h.bus.emit('massline:throw', {
    releaseId: 'massline:throw:471:311', payloadId: 311, payloadSpeed: 53.49, mode: 'snap-manual', tick: 471,
  });
  h.bus.emit('tether:releaseRated', {
    targetId: 311, sourceId: PLAYER, targetGeneration: 311, classification: 'razor',
    releaseScore: 0.999, deliberate: true, technique: 'swing',
  });
  h.bus.emit('combat:throwKillHeavy', { pos: { x: 70, z: 9 }, impactNormal: { x: 0, z: 1 }, mass: 200 });
  h.bus.emit('combat:ploughKill', { pos: { x: 50, z: 5 }, impactNormal: { x: 1, z: 0 }, mass: 120 });
  h.bus.emit('telekinesis:cast', { thrown: 3, tick: 480, dir: { x: 1, z: 0 } });
  h.bus.emit('swarm:chain', { chain: 25, best: 25, cause: 'rock', step: 1, at: 12, wave: 7 });

  assert.deepEqual(h.feats, [
    { id: 'first_rope', wave: 4 },
    { id: 'first_throw', wave: 4 },
    { id: 'razor_release', wave: 4 },
    { id: 'throw_kill_heavy', wave: 4 },
    { id: 'plough_kill', wave: 4 },
    { id: 'tk_box_3', wave: 4 },
    { id: 'chain_25', wave: 7 },
  ]);

  const bag = loadAchievementBag(h.storage);
  assert.deepEqual(Object.keys(bag.feats).sort(), [
    'chain_25', 'first_rope', 'first_throw', 'plough_kill',
    'razor_release', 'throw_kill_heavy', 'tk_box_3',
  ]);
  assert.deepEqual(bag.feats.chain_25, { at: '2026-12-09T12:00:00.000Z', wave: 7, via: 'swarm:chain' });
  assert.deepEqual(bag.feats.razor_release, { at: '2026-12-09T12:00:00.000Z', wave: 4, via: 'tether:releaseRated' });
  assert.equal(h.ledger.isMasteryFeatEarned('first_rope'), true);
  assert.equal(h.ledger.isMasteryFeatEarned('clean_round'), false);
  assert.deepEqual(Object.keys(h.ledger.snapshot().feats).sort(), Object.keys(bag.feats).sort());

  // Dedupe by id: repeating every deed (even at a later clock) re-earns and re-stamps nothing.
  clockNow = '2026-12-09T13:00:00.000Z';
  h.bus.emit('tether:latched', { sourceId: PLAYER, targetId: 12, type: 'massline', context: 'selected' });
  h.bus.emit('massline:throw', { releaseId: 'massline:throw:900:12', payloadId: 12, payloadSpeed: 60, mode: 'snap-manual', tick: 900 });
  h.bus.emit('tether:releaseRated', { targetId: 12, sourceId: PLAYER, classification: 'razor', deliberate: true });
  h.bus.emit('combat:throwKillHeavy', { pos: { x: 1, z: 1 }, impactNormal: { x: 1, z: 0 }, mass: 300 });
  h.bus.emit('combat:ploughKill', { pos: { x: 1, z: 1 }, impactNormal: { x: 1, z: 0 }, mass: 90 });
  h.bus.emit('telekinesis:cast', { thrown: 9, tick: 900, dir: { x: 0, z: 1 } });
  h.bus.emit('swarm:chain', { chain: 40, best: 40, cause: 'rock', step: 1, at: 20, wave: 9 });
  assert.equal(h.feats.length, 7, 'no feat is announced twice');
  const after = loadAchievementBag(h.storage);
  assert.equal(after.feats.first_rope.at, '2026-12-09T12:00:00.000Z', 'first stamp survives');
  assert.equal(after.feats.chain_25.wave, 7);
  h.ledger.dispose();
});

test('clean_round: a hull-damaged wave does not earn, the next undamaged wave does', () => {
  const h = harness({ wave: 1 });
  const hullHit = (hullDamage) => h.bus.emit('combat:damage', {
    targetId: PLAYER, attackerId: 99, amount: 20, applied: hullDamage, hullDamage,
    shieldDamage: 0, armorDamage: 0, isPlayer: true, type: 'kinetic',
  });

  // Wave 1: the player's hull took damage since the last clear.
  hullHit(12);
  h.bus.emit('run:waveCleared', { wave: 1, runWave: 1, killed: 10, survivors: 0, tick: 600 });
  assert.deepEqual(h.feats, [], 'a wave with hull damage is not clean');

  // Wave 2: an NPC hull hit and a shield-only hit on the player do not dirty the round.
  h.bus.emit('combat:damage', {
    targetId: 99, attackerId: 55, amount: 50, applied: 50, hullDamage: 50, isPlayer: false,
  });
  h.bus.emit('combat:damage', {
    targetId: PLAYER, attackerId: 99, amount: 8, applied: 8, hullDamage: 0,
    shieldDamage: 8, armorDamage: 0, isPlayer: true, type: 'kinetic',
  });
  h.bus.emit('run:waveCleared', { wave: 2, runWave: 2, killed: 12, survivors: 0, tick: 900 });
  assert.deepEqual(h.feats, [{ id: 'clean_round', wave: 2 }]);

  // Earned once: a later damaged wave and a later clean wave announce nothing new.
  hullHit(4);
  h.bus.emit('run:waveCleared', { wave: 3, runWave: 3, killed: 9, survivors: 0, tick: 1200 });
  h.bus.emit('run:waveCleared', { wave: 4, runWave: 4, killed: 9, survivors: 0, tick: 1500 });
  assert.deepEqual(h.feats, [{ id: 'clean_round', wave: 2 }]);
  h.ledger.dispose();
});

test('clean_round: a starved wave earns nothing and bounds the tracker; run:started resets it', () => {
  const starved = harness({ wave: 1 });
  starved.bus.emit('run:waveCleared', { wave: 1, runWave: 1, starved: true, killed: 0, tick: 10 });
  assert.deepEqual(starved.feats, [], 'a starved (admitted-nothing) wave is not a cleared wave');
  starved.bus.emit('run:waveCleared', { wave: 2, runWave: 2, killed: 10, tick: 20 });
  assert.deepEqual(starved.feats, [{ id: 'clean_round', wave: 2 }]);
  starved.ledger.dispose();

  const fresh = harness({ wave: 1 });
  fresh.bus.emit('combat:damage', {
    targetId: PLAYER, attackerId: 99, amount: 30, applied: 30, hullDamage: 30, isPlayer: true,
  });
  fresh.bus.emit('run:started', {});
  fresh.bus.emit('run:waveCleared', { wave: 1, runWave: 1, killed: 10, tick: 30 });
  assert.deepEqual(fresh.feats, [{ id: 'clean_round', wave: 1 }], 'damage from the old run does not carry');
  fresh.ledger.dispose();
});

test('clean_round: a lost defend objective earns nothing, resets, and the next clean wave earns', () => {
  const h = harness({ wave: 1 });
  // Hull damage before the lost wave: if this clear did not reset the tracker, the damage would
  // carry into wave 2 and block its earn below.
  h.bus.emit('combat:damage', {
    targetId: PLAYER, attackerId: 99, amount: 15, applied: 15, hullDamage: 15, isPlayer: true,
  });
  // Live defend-loss shape (survivalWave.js:2492): the wave resolves with found 0 / Beacon lost.
  h.bus.emit('run:waveCleared', {
    wave: 1, runWave: 1, completionKind: 'defend', objectiveName: null, killWord: 'Beacon lost',
    found: 0, total: 1, durationTicks: 3600, requested: 10, admitted: 10, killed: 3,
    survivors: 7, disabledSurvivors: 0, starved: false, tick: 3600,
  });
  assert.deepEqual(h.feats, [], 'a lost defend objective is not a clean clear');
  h.bus.emit('run:waveCleared', { wave: 2, runWave: 2, killed: 10, survivors: 0, tick: 7200 });
  assert.deepEqual(h.feats, [{ id: 'clean_round', wave: 2 }],
    'the lost wave still bounded the tracker, so the next undamaged wave earns');
  h.ledger.dispose();

  const admitted = harness({ wave: 1 });
  admitted.bus.emit('run:waveCleared', {
    wave: 1, runWave: 1, completionKind: 'cohort', admitted: 0, requested: 10, killed: 0, tick: 10,
  });
  assert.deepEqual(admitted.feats, [], 'a wave that admitted nothing earns nothing');
  admitted.bus.emit('run:waveCleared', { wave: 2, runWave: 2, killed: 10, tick: 20 });
  assert.deepEqual(admitted.feats, [{ id: 'clean_round', wave: 2 }]);
  admitted.ledger.dispose();
});

test('old profile (previous bag shape, no feats key) loads feats:{} and keeps trickFeats', () => {
  const storage = mapStorage();
  // Previous shape, captured from the HEAD bag writer: schemaVersion 1 envelope whose data has
  // unlocked/counters/crucibleBestByKey/crucibleBestByRunKey/steam/trickFeats — and no `feats`.
  storage.setItem(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify({
    fmt: 'spaceface-achievements',
    schemaVersion: 1,
    savedAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    data: {
      schemaVersion: 1,
      unlocked: { made_contact: { at: '2026-11-20T00:00:00.000Z', via: 'tether:latched' } },
      counters: { latches: 3, razorReleases: 1 },
      crucibleBestByKey: {},
      crucibleBestByRunKey: {},
      steam: {},
      trickFeats: { two_hulls_one_rope: 'episode-42' },
    },
  }));

  const loaded = loadAchievementBag(storage);
  assert.deepEqual(loaded.feats, {}, 'an old profile loads with empty feats');
  assert.deepEqual(loaded.trickFeats, { two_hulls_one_rope: 'episode-42' }, 'trickFeats not clobbered');
  assert.deepEqual(loaded.unlocked.made_contact, { at: '2026-11-20T00:00:00.000Z', via: 'tether:latched' });

  const first = harness({ storage });
  assert.deepEqual(first.ledger.snapshot().feats, {});
  first.bus.emit('tether:latched', { sourceId: PLAYER, targetId: 9, type: 'massline', context: 'selected' });
  first.bus.emit('swarm:chain', { chain: 25, best: 25, cause: 'rock', step: 1, at: 3, wave: 2 });
  assert.deepEqual(first.feats, [
    { id: 'first_rope', wave: 4 },
    { id: 'chain_25', wave: 2 },
  ]);
  first.ledger.dispose();

  const raw = JSON.parse(storage.getItem(ACHIEVEMENTS_STORAGE_KEY));
  assert.deepEqual(Object.keys(raw.data.feats).sort(), ['chain_25', 'first_rope']);
  assert.deepEqual(raw.data.trickFeats, { two_hulls_one_rope: 'episode-42' }, 'trickFeats survive the feat write');
  assert.ok(raw.data.unlocked.made_contact, 'existing unlocks survive the feat write');

  // Reload: feats are remembered, so the same deeds announce nothing on the new boot.
  clockNow = '2026-12-09T14:00:00.000Z';
  const second = harness({ storage });
  second.bus.emit('tether:latched', { sourceId: PLAYER, targetId: 9, type: 'massline', context: 'selected' });
  second.bus.emit('swarm:chain', { chain: 31, best: 31, cause: 'rock', step: 1, at: 4, wave: 3 });
  assert.deepEqual(second.feats, [], 'a reloaded profile never re-announces a feat');
  assert.equal(second.ledger.snapshot().feats.first_rope.at, '2026-12-09T12:00:00.000Z');
  assert.deepEqual(second.ledger.snapshot().feats.chain_25.wave, 2);
  second.ledger.dispose();
});

test('migration and merge: feats and trickFeats coexist, unknown feat ids drop, earliest stamp wins', () => {
  const bag = parseAchievementBag(JSON.stringify({
    schemaVersion: 1,
    unlocked: {},
    counters: {},
    trickFeats: { two_hulls_one_rope: 'episode-9' },
    feats: {
      first_rope: { at: '2026-12-05T00:00:00.000Z', wave: 2, via: 'tether:latched' },
      tk_box_3: true,
      bogus_feat: { at: '2026-12-05T00:00:00.000Z', wave: 1, via: 'telekinesis:cast' },
      chain_25: { at: 42, wave: 'x', via: null },
    },
  }));
  assert.deepEqual(bag.trickFeats, { two_hulls_one_rope: 'episode-9' });
  assert.deepEqual(bag.feats.first_rope, { at: '2026-12-05T00:00:00.000Z', wave: 2, via: 'tether:latched' });
  assert.deepEqual(bag.feats.tk_box_3, { at: null, wave: null, via: null });
  assert.deepEqual(bag.feats.chain_25, { at: null, wave: null, via: null });
  assert.equal(bag.feats.bogus_feat, undefined, 'unknown feat ids are dropped, like unknown trick ids');

  const merged = mergeAchievementBags(
    { ...bag, feats: { first_rope: { at: '2026-12-06T00:00:00.000Z', wave: 5, via: 'tether:latched' } } },
    {
      ...bag,
      feats: {
        first_rope: { at: '2026-12-05T00:00:00.000Z', wave: 2, via: 'tether:latched' },
        chain_25: { at: '2026-12-04T00:00:00.000Z', wave: 3, via: 'swarm:chain' },
      },
    },
  );
  assert.equal(merged.feats.first_rope.at, '2026-12-05T00:00:00.000Z', 'earliest stamp wins across shells');
  assert.deepEqual(merged.feats.chain_25, { at: '2026-12-04T00:00:00.000Z', wave: 3, via: 'swarm:chain' });
  assert.deepEqual(merged.trickFeats, { two_hulls_one_rope: 'episode-9' });
});
