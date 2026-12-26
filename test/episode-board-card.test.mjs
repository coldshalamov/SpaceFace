// fh2-content-first-hour-episode-board-card: an episode is one more row kind on the Helios
// contracts board — place, cast, plain answer, pay and item, from the episode record only.
// The shipped episode table now holds the yard-raid row (proven end-to-end in
// test/adventure-episode-yard-raid.test.mjs); these cases still drive the real table API seam
// — `episodeForSite(siteId, rows)` + `validateEpisode` — with a synthetic valid row passed as
// `rows`, exactly as a landed table row arrives.
// fh2-content-first-hour-episode-take: taking the shipped yard raid drives the LIVE accept
// path (real missions system on a real bus, real Helios board posting after the first settled
// ticket, the `ui:acceptMission` intent the dossier's hold-and-commit key sends) — never a
// hand-built `missions.active` row. The clear likewise rides the runner's real
// `episode:cleared` payload (cleared bag first, then the event), as the runner emits it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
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
import { episodeRingMarkers, resolveRouteRibbon } from '../src/ui/chart/chartObjective.js';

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

// The live accept harness: a real simulation (core + economy + missions), docked at Helios
// with the first starter ticket settled — the state in which the board posts the yard raid.
function liveHeliosSim() {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = 'sector_helios_prime';
  state.onboarding = { active: false, finished: true };
  state.player.credits = 5000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 80, capMass: 120 };
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  state.player.activeShipIndex = 0;
  state.missions.starterJobStep = { starter_hitch: 1 };
  state.playerId = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, data: {},
  }).id;
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  bus.emit('dock:docked', { stationId: 'station_helios' });
  return sim;
}

function postedEpisodeSlot(state, episodeId) {
  const board = state.missions.boards.station_helios;
  assert.ok(board && Array.isArray(board.slots), 'the Helios board posted');
  return board.slots.find((offer) => offer && offer.params && offer.params.episodeId === episodeId);
}

function takeEpisode(sim, episodeId) {
  const { state, bus } = sim;
  bus.emit('ui:acceptMission', { missionId: episodeId });
  return state.missions.active.find((job) => job && job.params && job.params.episodeId === episodeId);
}

// The runner's clear exactly as adventureEpisodes.clearEpisode performs it: the cleared bag
// lands first, then `episode:cleared` with the row's name, purse and Kiln line rides the bus.
function clearEpisode(sim, episodeId, clearedAt = 754) {
  const { state, bus } = sim;
  const row = ADVENTURE_EPISODES.find((entry) => entry.id === episodeId);
  assert.ok(row, `${episodeId} is a shipped episode`);
  state.missions.episodes = { ...(state.missions.episodes || {}), [episodeId]: { clearedAt } };
  bus.emit('episode:cleared', {
    id: row.id, clearedAt, name: row.name, rewardCr: row.rewardCr, kilnLine: row.kilnLine,
  });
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
  assert.deepEqual(episodeRingMarkers({ state: stateWith() }), []);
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
  // eda7eb4d08 reworded the wall job line to "a plated heavy".
  assert.match(presentation.castLine, /plated heavy/);
  assert.equal(presentation.answerLine, castAnswer(plan));
  assert.equal(presentation.rewardCr, 1400);
  assert.equal(presentation.rewardItemName, entityLabel('module:mod_ram_plate'));
  assert.equal(presentation.clearedAt, null);
  assert.equal(presentation.accepted, false);
});

test('the dossier card shows the fight with open eyes and carries the ticket accept key', () => {
  const row = syntheticEpisodeRow();
  const html = episodeDossierHtml(episodeOffer(), stateWith(), { rows: [row] });
  assert.match(html, /Synthetic Yard Fight/);
  assert.match(html, /The Forge/);
  assert.match(html, /rushing pack/);
  assert.match(html, /What answers them/);
  assert.match(html, /1,400/);
  assert.match(html, new RegExp(entityLabel('module:mod_ram_plate')));
  assert.match(html, /Take it and your chart marks the ring/);
  assert.match(html, /sx-ct-commit/, "the ticket's own commit key: taking an episode is taking a job");
  assert.match(html, /data-accept="episode_synthetic"/, 'the key names the posted offer');
  assert.match(html, /data-episode="episode_synthetic"/);
});

test('taking the shipped yard raid through the live accept path puts it in YOURS, key spent', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    const slot = postedEpisodeSlot(state, 'episode_yard_raid');
    assert.ok(slot, 'the real Helios board posts the yard raid after the first settled ticket');
    assert.match(episodeDossierHtml(slot, state), /data-accept="episode_yard_raid"/, 'the posted dossier carries the accept key');
    assert.equal(episodeBoardPresentation(slot, { state }).accepted, false, 'not taken yet');

    const job = takeEpisode(sim, 'episode_yard_raid');
    assert.ok(job, 'the live accept path lands the episode job in missions.active');
    assert.equal(job.params.episodeId, 'episode_yard_raid');
    assert.equal(job.destSectorId, 'sector_vesta_forge', 'the job flies to the ring sector, not the posting desk');
    assert.equal(job.destStationId, null);
    assert.equal(state.ui.trackedMissionId, job.id, 'taking it tracks it, like any ticket');
    assert.equal(episodeBoardPresentation(slot, { state }).accepted, true);

    const html = episodeDossierHtml(slot, state);
    assert.equal(html.includes('data-accept'), false, 'a taken episode offers no second accept');
    assert.match(html, /Taken — in your log/);
    assert.match(html, /Taken\. Your chart marks the ring/);
  } finally {
    sim.dispose();
  }
});

test('a cleared episode shows struck-through with when the save cleared it, and drops its marker', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    const slot = postedEpisodeSlot(state, 'episode_yard_raid');
    assert.ok(slot);
    assert.ok(takeEpisode(sim, 'episode_yard_raid'), 'taken first, through the live accept path');
    clearEpisode(sim, 'episode_yard_raid', 754);
    assert.equal(
      state.missions.active.some((job) => job.params && job.params.episodeId === 'episode_yard_raid'),
      false, 'the clear ends the taken job',
    );
    assert.equal(state.player.credits, 6400, 'the posted purse pays once on the clear');
    const presentation = episodeBoardPresentation(slot, { state });
    assert.equal(presentation.clearedAt, 754);
    assert.equal(presentation.accepted, false, 'the ended job no longer reads as taken');
    assert.equal(episodeClearedLabel(754), 'Cleared 12m 34s into this run');
    const html = episodeDossierHtml(slot, state);
    assert.match(html, /line-through/);
    assert.match(html, /Cleared 12m 34s into this run/);
    assert.equal(html.includes('Take it and your chart marks'), false, 'a cleared fight sends nobody anywhere');
    assert.equal(html.includes('data-accept'), false);
    assert.deepEqual(episodeRingMarkers({ state }), [], 'cleared episodes carry no ring marker');
  } finally {
    sim.dispose();
  }
});

test('an invalid row is rejected by the validator upstream and never becomes a card or marker', () => {
  const typo = syntheticEpisodeRow();
  typo.recipe.groups[0].formation = 'rver';
  assert.ok(validateEpisode(typo).length > 0, 'the table validator rejects the typo formation');
  const offer = episodeOffer();
  const state = stateWith();
  assert.equal(episodeBoardPresentation(offer, { rows: [typo], state }), null);
  assert.equal(episodeDossierHtml(offer, state, { rows: [typo] }), '');
  assert.deepEqual(episodeRingMarkers({ rows: [typo], state }), []);

  const unknownCast = syntheticEpisodeRow();
  unknownCast.recipe.groups[0].cast = [{ enemyId: 'nope_ship', count: 1 }];
  assert.ok(validateEpisode(unknownCast).length > 0, 'a cast hull with no combat job is rejected');
  assert.equal(episodeBoardPresentation(offer, { rows: [unknownCast], state }), null);
});

test('an accepted uncleared episode gets one ring marker at its site centre, on the ribbon record', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    assert.deepEqual(episodeRingMarkers({ state }), [], 'not taken, no marker');
    assert.ok(takeEpisode(sim, 'episode_yard_raid'), 'taken through the live accept path');
    const markers = episodeRingMarkers({ state });
    assert.equal(markers.length, 1);
    assert.equal(markers[0].markerKind, 'mission-objective', 'the chart objective marker kind, no new system');
    assert.equal(markers[0].episodeId, 'episode_yard_raid');
    assert.equal(markers[0].placeName, 'The Forge');
    assert.deepEqual({ ...markers[0].center }, { x: -480, z: 720 });
    assert.equal(markers[0].radiusWu, 900);
    const ribbon = resolveRouteRibbon({ episodes: { state } });
    assert.equal(ribbon.episodeMarkers.length, 1);
    assert.equal(ribbon.episodeMarkers[0].episodeId, 'episode_yard_raid');
  } finally {
    sim.dispose();
  }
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
