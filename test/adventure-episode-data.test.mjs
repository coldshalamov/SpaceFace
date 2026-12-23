// fh2-content-first-hour-episode-frame-data: an Adventure episode is one frozen record
// shape in src/data/adventureEpisodes.js, the table's first shipped row is the yard raid
// (fh2-content-first-hour-yard-raid-round; the episode-frame runner consumes later),
// the recipe shape is the live composeEncounter contract, and an older mission save loads
// with `episodes` empty through the real mission load path while saved clears survive.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  ADVENTURE_EPISODES, episodeForSite, validateEpisode,
} from '../src/data/adventureEpisodes.js';
import { firstHourRowsFor } from '../src/data/firstHourProfileKeys.js';
import { composeEncounter, ENCOUNTER_FORMATIONS } from '../src/systems/encounterComposer.js';
import { missions, normalizeFirstHourMissionRows } from '../src/systems/missions.js';

function validEpisodeRow(overrides = {}) {
  return {
    id: 'episode_synthetic',
    name: 'Synthetic Test Fight',
    sectorId: 'sector_vesta_forge',
    siteId: 'zone_vesta_forge',
    ring: { radiusWu: 900 },
    recipe: {
      id: 'episode_synthetic',
      name: 'Synthetic Test Fight',
      groups: [
        { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], formation: 'river' },
        { cast: [{ enemyId: 'bruiser_brawler', count: 1 }], formation: 'escort' },
      ],
    },
    champion: { affixId: 'synthetic_affix' },
    kilnLine: 'Test line.',
    rewardItemId: 'synthetic_reward',
    rewardCr: 1400,
    requires: [],
    ...overrides,
  };
}

// The mission bag shape a save made before the `episodes` row existed (missions.init seeds
// exactly this; no episode key anywhere).
function preChangeMissionBag(extra = {}) {
  return {
    boards: {}, active: [], completedLog: [], receipts: [], nextId: 1, config: null,
    ...extra,
  };
}

test('the shipped table holds the yard raid at the Forge and the sluice run at Cinder', () => {
  // fh2-content-first-hour-yard-raid-round landed its row; fh2-content-first-hour-sluice-run-episode
  // landed the second; this premise test follows them.
  assert.deepEqual(ADVENTURE_EPISODES.map((row) => row.id), ['episode_yard_raid', 'episode_sluice_run']);
  assert.ok(Object.isFrozen(ADVENTURE_EPISODES));
  assert.equal(episodeForSite('zone_vesta_forge')?.id, 'episode_yard_raid');
  for (const bad of ['', null, undefined, 42]) {
    assert.equal(episodeForSite(bad), undefined, `site ${String(bad)} finds nothing`);
  }
});

test('episodeForSite finds the row at a site in a supplied table, first match wins', () => {
  const row = validEpisodeRow();
  const other = validEpisodeRow({ id: 'episode_other' });
  assert.equal(episodeForSite('zone_vesta_forge', [other, row]), other);
  assert.equal(episodeForSite('zone_vesta_forge', [row]), row);
  assert.equal(episodeForSite('zone_vesta_forge', [validEpisodeRow({ siteId: 'elsewhere' })]), undefined);
  assert.equal(episodeForSite('zone_vesta_forge', 'not-a-table'), undefined);
});

test('a row in the brief shape validates clean and the validator never mutates it', () => {
  const row = validEpisodeRow({ champion: null, requires: ['episode_yard_raid'] });
  const before = JSON.stringify(row);
  assert.deepEqual(validateEpisode(row), []);
  assert.equal(JSON.stringify(row), before, 'the caller row is untouched');
});

test('the validator rejects a row with no site', () => {
  for (const siteId of [undefined, '', 42, null]) {
    const issues = validateEpisode(validEpisodeRow({ siteId }));
    assert.ok(issues.some((issue) => issue.includes('siteId')),
      `siteId ${String(siteId)} is rejected: ${issues.join('; ')}`);
  }
  const missing = validEpisodeRow();
  delete missing.siteId;
  assert.ok(validateEpisode(missing).some((issue) => issue.includes('siteId')));
});

test('the validator rejects a zero or missing ring', () => {
  for (const ring of [{ radiusWu: 0 }, { radiusWu: -5 }, { radiusWu: Number.NaN }, {}, null, 'wide']) {
    const issues = validateEpisode(validEpisodeRow({ ring }));
    assert.ok(issues.some((issue) => issue.includes('ring')),
      `ring ${JSON.stringify(ring)} is rejected: ${issues.join('; ')}`);
  }
});

test('the validator rejects malformed core fields, naming each one', () => {
  const cases = [
    [{ id: '' }, 'id'],
    [{ name: 42 }, 'name'],
    [{ sectorId: undefined }, 'sectorId'],
    [{ kilnLine: 42 }, 'kilnLine'],
    [{ rewardItemId: 42 }, 'rewardItemId'],
    [{ rewardItemId: undefined }, 'rewardItemId'],
    [{ rewardCr: -1 }, 'rewardCr'],
    [{ rewardCr: 1.5 }, 'rewardCr'],
    [{ rewardCr: '1400' }, 'rewardCr'],
    [{ requires: 'episode_yard_raid' }, 'requires'],
    [{ requires: [''] }, 'requires'],
    [{ requires: [42] }, 'requires'],
    [{ champion: {} }, 'champion'],
    [{ champion: { affixId: '' } }, 'champion.affixId'],
    [{ champion: 'Yard Foreman' }, 'champion'],
    [{ recipe: {} }, 'recipe.groups'],
    [{ recipe: { groups: [] } }, 'recipe.groups'],
    [{ recipe: { groups: [{ cast: [] }] } }, 'recipe.groups[0].cast'],
    [{ recipe: { groups: [{ cast: [{ enemyId: '', count: 1 }] }] } }, 'enemyId'],
    [{ recipe: { groups: [{ cast: [{ enemyId: 'wasp_swarmer', count: 0 }] }] } }, 'count'],
  ];
  for (const [overrides, field] of cases) {
    const issues = validateEpisode(validEpisodeRow(overrides));
    assert.ok(issues.some((issue) => issue.includes(field)),
      `${field} in ${JSON.stringify(overrides)} is rejected: ${issues.join('; ')}`);
  }
  assert.deepEqual(validateEpisode(validEpisodeRow({ rewardItemId: null, rewardCr: 0 })), [],
    'null item and zero credits stay legal shapes');
  assert.ok(validateEpisode(null).length > 0, 'a non-record is rejected');
  assert.ok(validateEpisode([]).length > 0, 'an array is not a record');
});

test('a valid row recipe runs through the live encounter composer the runner will use', () => {
  const row = validEpisodeRow();
  const plan = composeEncounter(row.recipe);
  assert.equal(plan.id, row.id);
  assert.equal(plan.packages.reduce((sum, pkg) => sum + pkg.count, 0), 5);
  assert.deepEqual([...plan.jobs].sort(), ['rush', 'wall']);
});

test('the validator rejects a formation the composer does not know', () => {
  const typo = validEpisodeRow();
  typo.recipe.groups[0].formation = 'rver';
  const issues = validateEpisode(typo);
  assert.ok(issues.some((issue) => issue.includes('formation')),
    `a typo formation is rejected instead of composing as the default: ${issues.join('; ')}`);
  for (const formation of ENCOUNTER_FORMATIONS) {
    const row = validEpisodeRow();
    row.recipe.groups[0].formation = formation;
    assert.deepEqual(validateEpisode(row), [], `formation ${formation} stays legal`);
  }
});

test('the validator rejects cast ids with no combat job', () => {
  for (const enemyId of ['nope_ship', 'patrol_lawman', 'mule_trader']) {
    const row = validEpisodeRow();
    row.recipe.groups[0].cast = [{ enemyId, count: 1 }];
    const issues = validateEpisode(row);
    assert.ok(issues.some((issue) => issue.includes('enemyId')),
      `${enemyId} is rejected: ${issues.join('; ')}`);
  }
  assert.deepEqual(validateEpisode(validEpisodeRow()), [], 'a cast with real combat jobs stays legal');
});

test('the validator requires the recipe id to name the episode', () => {
  const missing = validEpisodeRow();
  delete missing.recipe.id;
  assert.ok(validateEpisode(missing).some((issue) => issue.includes('recipe.id')),
    'a missing recipe id is rejected');
  const mismatched = validEpisodeRow({ recipe: { ...validEpisodeRow().recipe, id: 'episode_other' } });
  assert.ok(validateEpisode(mismatched).some((issue) => issue.includes('recipe.id')),
    'a recipe id naming another episode is rejected');
  assert.deepEqual(validateEpisode(validEpisodeRow()), [], 'recipe.id equal to the episode id stays legal');
});

test('the validator rejects requires that list itself or repeat an id', () => {
  const self = validEpisodeRow({ requires: ['episode_synthetic'] });
  assert.ok(validateEpisode(self).some((issue) => issue.includes('requires')),
    'requiring itself is rejected');
  const repeated = validEpisodeRow({ requires: ['episode_yard_raid', 'episode_yard_raid'] });
  assert.ok(validateEpisode(repeated).some((issue) => issue.includes('requires')),
    'a repeated requirement is rejected');
  const distinct = validEpisodeRow({ requires: ['episode_yard_raid', 'episode_sluice_run'] });
  assert.deepEqual(validateEpisode(distinct), [], 'distinct other episodes stay legal');
});

test('the episodes save key is the first registered mission_save row with an empty default', () => {
  const rows = firstHourRowsFor('mission_save');
  assert.deepEqual(rows.map((row) => row.key), ['episodes', 'castSeen']);
  assert.equal(rows[0].key, 'episodes');
  assert.deepEqual(rows[0].default, {});
});

test('an old mission save without episodes loads with episodes empty, through the load normalizer', () => {
  const bag = normalizeFirstHourMissionRows(preChangeMissionBag());
  assert.deepEqual(bag.episodes, {});
  assert.deepEqual(bag.boards, {}, 'the other mission fields are untouched');
  assert.deepEqual(normalizeFirstHourMissionRows(bag), bag, 'a second load is a no-op');
});

test('an old saved bag rides the real save carrier and gains episodes on load', () => {
  const state = createGameState(5151);
  state.missions = normalizeFirstHourMissionRows(preChangeMissionBag({
    episodes: { episode_yard_raid: { clearedAt: 123 } },
  }));
  const bus = { emit() {}, on() { return () => {}; } };
  const carrier = Object.assign({}, missions, { state, bus, helpers: {} });
  const written = carrier.serialize();
  assert.deepEqual(written.episodes, { episode_yard_raid: { clearedAt: 123 } });
  delete written.episodes; // the previous-shape save: serialized before this key existed

  const loadedState = createGameState(5152);
  const loader = Object.assign({}, missions, { state: loadedState, bus, helpers: {} });
  loader.deserialize(written);
  assert.deepEqual(normalizeFirstHourMissionRows(loadedState.missions).episodes, {},
    'the save:loaded normalizer fills the missing key');
});

test('saved episode clears survive the real save carrier unchanged', () => {
  const cleared = { episode_sluice_run: { clearedAt: 456 }, episode_yard_raid: { clearedAt: 123 } };
  const state = createGameState(5153);
  state.missions = normalizeFirstHourMissionRows(preChangeMissionBag({ episodes: cleared }));
  const bus = { emit() {}, on() { return () => {}; } };
  const carrier = Object.assign({}, missions, { state, bus, helpers: {} });
  const written = carrier.serialize();

  const loadedState = createGameState(5154);
  const loader = Object.assign({}, missions, { state: loadedState, bus, helpers: {} });
  loader.deserialize(JSON.parse(JSON.stringify(written)));
  assert.deepEqual(normalizeFirstHourMissionRows(loadedState.missions).episodes, cleared);
});
