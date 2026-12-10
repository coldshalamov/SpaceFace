// fh2-content-first-hour-episode-board-card: an episode is one more row kind on the Helios
// contracts board — place, cast, plain answer, pay and item, from the episode record only.
// The shipped episode table now holds the yard-raid row (proven end-to-end in
// test/adventure-episode-yard-raid.test.mjs); these cases still drive the real table API seam
// — `episodeForSite(siteId, rows)` + `validateEpisode` — with a synthetic valid row passed as
// `rows`, exactly as a landed table row arrives.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ADVENTURE_EPISODES, episodeForSite, validateEpisode,
} from '../src/data/adventureEpisodes.js';
import { composeEncounter, describeCast, castAnswer } from '../src/systems/encounterComposer.js';
import { entityLabel } from '../src/ui/entityResolver.js';
import {
  episodeBoardPresentation,
  episodeClearedLabel,
  episodeDossierHtml,
  episodeIdOfOffer,
  missionDossierHtml,
} from '../src/ui/station/screens/contracts.js';
import { episodeRingMarkers, resolveRouteRibbon } from '../src/ui/map/mapRouteRibbon.js';

// A synthetic episode in the frozen record shape (the same fixture shape
// test/adventure-episode-data.test.mjs proves against the validator), at a real authored site.
function syntheticEpisodeRow(overrides = {}) {
  return {
    id: 'episode_synthetic',
    name: 'Synthetic Yard Fight',
    sectorId: 'sector_vesta_forge',
    siteId: 'zone_vesta_forge',
    ring: { radiusWu: 900 },
    recipe: {
      id: 'episode_synthetic',
      groups: [
        { cast: [{ enemyId: 'wasp_swarmer', count: 4 }], formation: 'river' },
        { cast: [{ enemyId: 'corsair_raider', count: 1 }], formation: 'arc' },
        { cast: [{ enemyId: 'bruiser_brawler', count: 1 }], formation: 'escort' },
      ],
    },
    champion: { affixId: 'synthetic_affix' },
    kilnLine: 'Test line.',
    rewardItemId: 'mod_ram_plate',
    rewardCr: 1400,
    requires: [],
    ...overrides,
  };
}

// The board offer shape the yard-raid job posts: one row, kind `episode`, id = the episode id.
function episodeOffer(overrides = {}) {
  return { id: 'episode_synthetic', kind: 'episode', type: 'episode', ...overrides };
}

function stateWith({ active = [], episodes = {} } = {}) {
  return { missions: { active, episodes } };
}

test('a synthetic offer with no row in the shipped table renders no card, no marker, no crash', () => {
  // fh2-content-first-hour-yard-raid-round and fh2-content-first-hour-sluice-run-episode landed
  // their rows: a synthetic id still resolves nothing by default (the shipped cards themselves
  // are proven in the yard-raid and sluice-run suites).
  assert.deepEqual(ADVENTURE_EPISODES.map((row) => row.id), ['episode_yard_raid', 'episode_sluice_run']);
  const offer = episodeOffer();
  assert.equal(episodeBoardPresentation(offer), null, 'no row in the shipped table, no card');
  assert.equal(episodeBoardPresentation(offer, { state: stateWith() }), null);
  assert.equal(episodeDossierHtml(offer, stateWith()), '', 'the dossier falls through to ordinary contracts');
  assert.deepEqual(episodeRingMarkers({ state: stateWith({ active: [{ episodeId: 'episode_synthetic' }] }) }), []);
  assert.deepEqual(resolveRouteRibbon().episodeMarkers, []);
  assert.deepEqual(resolveRouteRibbon({ episodes: {} }).episodeMarkers, []);
});

test('a synthetic valid row passes the real validator and resolves through the real table API', () => {
  const row = syntheticEpisodeRow();
  assert.deepEqual(validateEpisode(row), [], 'upstream gate: the row is a legal episode record');
  assert.equal(episodeForSite(row.siteId, [row]), row, 'the table API seam finds it at its site');
  assert.equal(episodeIdOfOffer(episodeOffer()), row.id);
  assert.equal(episodeIdOfOffer({ kind: 'episode', params: { episodeId: row.id } }), row.id);
  assert.equal(episodeIdOfOffer({ type: 'episode', id: row.id }), row.id);
});

test('the card reads place, cast, answer, pay and item from the record through the live composer', () => {
  const row = syntheticEpisodeRow();
  const rows = [row];
  const presentation = episodeBoardPresentation(episodeOffer(), { rows, state: stateWith() });
  assert.ok(presentation, 'a valid episode offer becomes a card presentation');
  assert.equal(presentation.name, row.name);
  assert.equal(presentation.placeName, 'The Forge', 'zone_vesta_forge authored site name');
  assert.equal(presentation.sectorName, 'Vesta Forge');
  // Words come from the encounter grammar itself, never hand-written on the card.
  const plan = composeEncounter(row.recipe);
  const cast = plan.groups.flatMap((group) => [...group.cast]);
  assert.equal(presentation.castLine, describeCast(cast));
  assert.match(presentation.castLine, /rushing pack/);
  assert.match(presentation.castLine, /strafing passes/);
  assert.match(presentation.castLine, /heavy that is terrain/);
  assert.equal(presentation.answerLine, castAnswer(plan));
  assert.equal(presentation.rewardCr, 1400);
  assert.equal(presentation.rewardItemName, entityLabel('module:mod_ram_plate'));
  assert.equal(presentation.clearedAt, null);
  assert.equal(presentation.accepted, false);
});

test('the dossier card shows the fight with open eyes and offers no Enter or Travel button', () => {
  const row = syntheticEpisodeRow();
  const html = episodeDossierHtml(episodeOffer(), stateWith(), { rows: [row] });
  assert.match(html, /Synthetic Yard Fight/);
  assert.match(html, /The Forge/);
  assert.match(html, /rushing pack/);
  assert.match(html, /What answers them/);
  assert.match(html, /1,400/);
  assert.match(html, new RegExp(entityLabel('module:mod_ram_plate')));
  assert.match(html, /Fly there yourself/);
  assert.equal(html.includes('sx-ct-commit'), false, 'no commit word: entering is flying to the ring');
  assert.equal(html.includes('data-accept'), false);
  assert.match(html, /data-episode="episode_synthetic"/);
});

test('a cleared episode shows struck-through with when the save cleared it, and drops its marker', () => {
  const row = syntheticEpisodeRow();
  const state = stateWith({
    active: [{ id: 'm_episode', episodeId: row.id }],
    episodes: { [row.id]: { clearedAt: 754 } },
  });
  const presentation = episodeBoardPresentation(episodeOffer(), { rows: [row], state });
  assert.equal(presentation.clearedAt, 754);
  assert.equal(presentation.accepted, true);
  assert.equal(episodeClearedLabel(754), 'Cleared 12m 34s into this run');
  const html = episodeDossierHtml(episodeOffer(), state, { rows: [row] });
  assert.match(html, /line-through/);
  assert.match(html, /Cleared 12m 34s into this run/);
  assert.equal(html.includes('Fly there yourself'), false, 'a cleared fight sends nobody anywhere');
  assert.deepEqual(episodeRingMarkers({ rows: [row], state }), [], 'cleared episodes carry no ring marker');
});

test('an invalid row is rejected by the validator upstream and never becomes a card or marker', () => {
  const typo = syntheticEpisodeRow();
  typo.recipe.groups[0].formation = 'rver';
  assert.ok(validateEpisode(typo).length > 0, 'the table validator rejects the typo formation');
  const offer = episodeOffer();
  const state = stateWith({ active: [{ episodeId: typo.id }] });
  assert.equal(episodeBoardPresentation(offer, { rows: [typo], state }), null);
  assert.equal(episodeDossierHtml(offer, state, { rows: [typo] }), '');
  assert.deepEqual(episodeRingMarkers({ rows: [typo], state }), []);

  const unknownCast = syntheticEpisodeRow();
  unknownCast.recipe.groups[0].cast = [{ enemyId: 'nope_ship', count: 1 }];
  assert.ok(validateEpisode(unknownCast).length > 0, 'a cast hull with no combat job is rejected');
  assert.equal(episodeBoardPresentation(offer, { rows: [unknownCast], state }), null);
});

test('an accepted uncleared episode gets one ring marker at its site centre, on the ribbon record', () => {
  const row = syntheticEpisodeRow();
  const rows = [row];
  assert.deepEqual(episodeRingMarkers({ rows, state: stateWith() }), [], 'not taken, no marker');
  const state = stateWith({ active: [{ id: 'm_episode', episodeId: row.id }] });
  const markers = episodeRingMarkers({ rows, state });
  assert.equal(markers.length, 1);
  assert.equal(markers[0].markerKind, 'mission-objective', 'the chart objective marker kind, no new system');
  assert.equal(markers[0].episodeId, row.id);
  assert.equal(markers[0].placeName, 'The Forge');
  assert.deepEqual({ ...markers[0].center }, { x: -480, z: 720 });
  assert.equal(markers[0].radiusWu, 900);
  const ribbon = resolveRouteRibbon({ episodes: { rows, state } });
  assert.equal(ribbon.episodeMarkers.length, 1);
  assert.equal(ribbon.episodeMarkers[0].episodeId, row.id);
});

test('ordinary offers are untouched: no episode id, no card, the ordinary dossier still renders', () => {
  const row = syntheticEpisodeRow();
  const ordinary = {
    id: 'offer_ice', type: 'cargo_delivery', title: 'Ice Volatiles for Ceres Refinery',
    reward_cr: 1000, destStationId: 'station_ceres_refinery', destSectorId: 'sector_ceres',
    params: { commodityId: 'cmdty_volatiles', qty: 10 },
  };
  assert.equal(episodeIdOfOffer(ordinary), null);
  assert.equal(episodeBoardPresentation(ordinary, { rows: [row], state: stateWith() }), null);
  assert.equal(episodeDossierHtml(ordinary, stateWith(), { rows: [row] }), '');
  const html = missionDossierHtml(ordinary, {});
  assert.match(html, /Ice Volatiles for Ceres Refinery/, 'the ordinary contracts path is intact');
});
