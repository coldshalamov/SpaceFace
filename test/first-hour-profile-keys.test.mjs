// fh2-content-first-hour-profile-keys-one-owner: one table owns every additive first-hour
// save key. An older Swarm meta record and an older mission bag both load with the defaults
// present, a garbled value drops to its default, saved progress survives, and a second load
// is a no-op.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  FIRST_HOUR_PROFILE_KEYS,
  applyFirstHourDefaults,
  firstHourRowsFor,
} from '../src/data/firstHourProfileKeys.js';
import { parseCrucibleMeta } from '../src/systems/survivalRecords.js';
import { missions, normalizeFirstHourMissionRows } from '../src/systems/missions.js';

function preChangeCrucible(extra = {}) {
  return {
    schemaVersion: 1,
    unlocks: {},
    records: { byKey: {}, lifetime: { runs: 0, victories: 0, defeats: 0, deepestWave: 0 } },
    history: [],
    ...extra,
  };
}

function preChangeMissionBag(extra = {}) {
  return {
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
    ...extra,
  };
}

test('the table includes the Adventure completion row and one owner per store', () => {
  assert.deepEqual(
    FIRST_HOUR_PROFILE_KEYS.map(({ key, store, default: def }) => [key, store, def]),
    [
      ['completedFirstHour', 'profile', false],
      ['runsStarted', 'crucible_meta', 0],
      ['verbsDone', 'crucible_meta', { rope: 0, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 }],
      ['episodes', 'mission_save', {}],
    ],
  );
  assert.equal(firstHourRowsFor('crucible_meta').length, 2);
  assert.equal(firstHourRowsFor('mission_save').length, 1);
  assert.equal(firstHourRowsFor('profile').length, 1);
});

test('a pre-change Swarm meta record loads with every default present', () => {
  const profile = parseCrucibleMeta(preChangeCrucible());
  assert.equal(profile.runsStarted, 0);
  assert.deepEqual(profile.verbsDone, { rope: 0, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 });
});

test('a pre-change mission bag loads with episodes empty', () => {
  const bag = normalizeFirstHourMissionRows(preChangeMissionBag());
  assert.deepEqual(bag.episodes, {});
  assert.deepEqual(bag.boards, {}, 'the other mission fields are untouched');
});

test('saved progress survives the load', () => {
  const profile = parseCrucibleMeta(preChangeCrucible({ runsStarted: 7, verbsDone: { rope: 3 } }));
  assert.equal(profile.runsStarted, 7);
  assert.deepEqual(profile.verbsDone, { rope: 3, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 });

  const bag = normalizeFirstHourMissionRows(preChangeMissionBag({
    episodes: { 'yard-raid-round': { clearedAt: 12 } },
  }));
  assert.deepEqual(bag.episodes, { 'yard-raid-round': { clearedAt: 12 } });
});

test('garbled values fall back to their defaults without throwing', () => {
  const profile = parseCrucibleMeta(preChangeCrucible({
    runsStarted: 'seven',
    verbsDone: { rope: 'three', throw: -2, bogus: 9 },
  }));
  assert.equal(profile.runsStarted, 0);
  assert.deepEqual(profile.verbsDone, { rope: 0, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 });

  const arrayShape = parseCrucibleMeta(preChangeCrucible({ verbsDone: [] }));
  assert.deepEqual(arrayShape.verbsDone, { rope: 0, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 });

  const bag = normalizeFirstHourMissionRows(preChangeMissionBag({ episodes: ['nope'] }));
  assert.deepEqual(bag.episodes, {});
});

test('an old profile that already played counts as having started a run', () => {
  const byRuns = parseCrucibleMeta(preChangeCrucible({
    records: { byKey: {}, lifetime: { runs: 4, deepestWave: 0 } },
  }));
  assert.equal(byRuns.runsStarted, 1, 'a recorded run is not a fresh profile');

  const byWave = parseCrucibleMeta(preChangeCrucible({
    records: { byKey: {}, lifetime: { runs: 0, deepestWave: 9 } },
  }));
  assert.equal(byWave.runsStarted, 1, 'a deepest wave is not a fresh profile');

  const explicit = parseCrucibleMeta(preChangeCrucible({ runsStarted: 0, records: { byKey: {}, lifetime: { runs: 4 } } }));
  assert.equal(explicit.runsStarted, 0, 'an explicit saved counters always wins');
});

test('the mission bag carries episodes through the real save carrier', () => {
  const state = createGameState(4242);
  state.missions = normalizeFirstHourMissionRows(preChangeMissionBag({
    episodes: { 'yard-raid-round': { clearedAt: 12 } },
  }));
  const bus = { emit() {}, on() { return () => {}; } };
  const carrier = Object.assign({}, missions, { state, bus, helpers: {} });
  const written = carrier.serialize();
  assert.deepEqual(written.episodes, { 'yard-raid-round': { clearedAt: 12 } },
    'the system serializer writes the saved entry map');

  const loadedState = createGameState(4243);
  const loader = Object.assign({}, missions, { state: loadedState, bus, helpers: {} });
  loader.deserialize(JSON.parse(JSON.stringify(written)));
  assert.deepEqual(loadedState.missions.episodes, { 'yard-raid-round': { clearedAt: 12 } },
    'the whitelist loader restores the saved entry map');
  assert.deepEqual(normalizeFirstHourMissionRows(loadedState.missions).episodes,
    { 'yard-raid-round': { clearedAt: 12 } }, 'the save:loaded normalizer keeps it');
});

test('a New Game starts the mission bag with the first-hour defaults', () => {
  const state = createGameState(4244);
  const sys = Object.assign({}, missions, { state });
  // Seed progress so the delete has something real to clear: the open-map default keeps entries.
  state.missions.episodes = { x: {} };
  sys.newGame({ campaign: false });
  assert.deepEqual(state.missions.episodes, {}, 'no episode progress leaks into a new game');
});

test('a second load is a no-op', () => {
  const first = parseCrucibleMeta(preChangeCrucible({ runsStarted: 2, verbsDone: { tab: 4 } }));
  const second = parseCrucibleMeta(first);
  assert.deepEqual(second, first);

  const bagFirst = normalizeFirstHourMissionRows(preChangeMissionBag({
    episodes: { 'sluice-run-episode': { clearedAt: 3 } },
  }));
  const bagSecond = normalizeFirstHourMissionRows(bagFirst);
  assert.deepEqual(bagSecond, bagFirst);
});

test('defaults are cloned per record, never shared, and the input is not mutated', () => {
  const a = applyFirstHourDefaults('crucible_meta', {});
  const b = applyFirstHourDefaults('crucible_meta', {});
  a.verbsDone.rope = 9;
  assert.equal(b.verbsDone.rope, 0);
  assert.notEqual(a.verbsDone, b.verbsDone);

  const input = { verbsDone: { rope: 1 } };
  const out = applyFirstHourDefaults('crucible_meta', input);
  assert.notEqual(out, input, 'a copy is returned');
  assert.deepEqual(input, { verbsDone: { rope: 1 } }, 'the caller record is untouched');
  assert.deepEqual(out.verbsDone, { rope: 1, throw: 0, tab: 0, tk: 0, pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 });
});

test('a corrupted __proto__ entry never walks the prototype chain', () => {
  const bag = normalizeFirstHourMissionRows(JSON.parse('{"episodes":{"__proto__":{"polluted":true}}}'));
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(bag.episodes), Object.prototype);
});
