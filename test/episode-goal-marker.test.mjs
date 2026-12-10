// fh2-content-first-hour-episode-goal-marker: after the pilot takes an episode, the flight
// HUD's GOAL marker points at it — the ring's authored site centre in-sector, the first gate
// toward it cross-sector — through the one existing marker path (`objectiveMarkerLine`).
// Every case drives the LIVE producer chain, never a hand-fed goal: the shipped episode table
// rows -> `episodeRingMarkers({state})` (the board-card seam: accepted in `missions.active`,
// uncleared in the `missions.episodes` cleared bag) -> `episodeObjectiveSource` (hud.js) ->
// `resolveEpisodeGoal` (mapNavContext.js) -> the painted GOAL line / the chart ribbon record.
import assert from 'node:assert/strict';
import test from 'node:test';

import { episodeRingMarkers } from '../src/ui/map/mapRouteRibbon.js';
import { resolveEpisodeGoal } from '../src/ui/map/mapNavContext.js';
import { episodeObjectiveSource, objectiveMarkerLine, objectiveTravelReadout } from '../src/ui/hud.js';
import { galaxyMapScreen } from '../src/ui/galaxyMap.js';
import { ADVENTURE_ARENA_SITES } from '../src/data/adventureArenaSites.js';

const HELIOS = 'sector_helios_prime';
const VESTA = 'sector_vesta_forge';
const CERES_BELT = 'sector_ceres_belt';

// The ordinary board-accept shape: the offer's id rides `sourceOfferId`, its params carry the
// episode id (missionBoardOps posts both; the accept path stamps both).
function episodeMission(episodeId) {
  return {
    id: `m_${episodeId}`, status: 'active', sourceOfferId: episodeId,
    params: { episodeId }, title: 'Episode job',
  };
}

function gateEntity(gateTo, pos = { x: 500, z: -250 }) {
  return { id: `gate_${gateTo}`, type: 'gate', alive: true, pos, data: { isGate: true, gateTo } };
}

function stateWith({
  currentSectorId = VESTA,
  active = [],
  episodes = {},
  gates = [],
  trackedMissionId = null,
  route = null,
  playerPos = { x: 0, z: 0 },
} = {}) {
  return {
    world: { currentSectorId },
    entities: new Map([[1, { id: 1, pos: playerPos, vel: { x: 60, z: 0 } }]]),
    playerId: 1,
    entityList: gates.slice(),
    ui: { trackedMissionId },
    nav: { waypoint: null, route },
    missions: { active, episodes },
  };
}

test('same-sector: the accepted yard raid becomes the GOAL at its authored site centre', () => {
  const state = stateWith({ active: [episodeMission('episode_yard_raid')] });
  const markers = episodeRingMarkers({ state });
  assert.equal(markers.length, 1, 'live producer: one accepted, uncleared ring marker');
  const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === markers[0].siteId);
  const source = episodeObjectiveSource(state, markers);
  assert.ok(source, 'the HUD goal source resolves the episode');
  assert.equal(source.kind, 'episode-site');
  assert.equal(source.episodeId, 'episode_yard_raid');
  assert.deepEqual({ ...source.pos }, { ...site.center }, 'the fix IS the authored centre, never invented');
  assert.equal(source.radiusWu, 900);
  // The painted line is the one existing marker path, distance and ETA included.
  const line = objectiveMarkerLine(state, source.label, objectiveTravelReadout(state, { pos: source.pos }));
  assert.match(line, /^GOAL · THE FORGE YARD RAID · /);
  assert.doesNotMatch(line, /ROUTE PENDING/, 'an in-sector centre reads a real distance');
});

test('cross-sector: the goal is the first gate toward the ring, named as a gate', () => {
  // Helios borders the Ceres Belt directly, so the sluice run's first hop is the belt gate.
  const state = stateWith({
    currentSectorId: HELIOS,
    active: [episodeMission('episode_sluice_run')],
    gates: [gateEntity(CERES_BELT)],
  });
  const markers = episodeRingMarkers({ state });
  assert.equal(markers.length, 1);
  assert.equal(markers[0].sectorId, CERES_BELT);
  const source = episodeObjectiveSource(state, markers);
  assert.ok(source, 'cross-sector still resolves a goal');
  assert.equal(source.kind, 'episode-gate');
  assert.equal(source.gateSectorId, CERES_BELT, 'the first hop, not a later sector');
  assert.deepEqual({ ...source.pos }, { x: 500, z: -250 }, 'the fix is the live gate entity in this sector');
  assert.match(source.gateLabel, /^Gate → /);
  assert.match(source.gateLabel, /Ceres Belt/);
  const line = objectiveMarkerLine(state, source.gateLabel, objectiveTravelReadout(state, { pos: source.pos }));
  assert.match(line, /^GOAL · GATE/, 'the marker says GATE first, like the brief example');
});

test('cross-sector legs: a plotted computeRoute first leg names the hop when no gate entity flies', () => {
  const state = stateWith({
    currentSectorId: HELIOS,
    active: [episodeMission('episode_sluice_run')],
    gates: [],
    route: { legs: [{ from: HELIOS, to: CERES_BELT }], totalHops: 1, totalFuel: 3 },
  });
  const source = episodeObjectiveSource(state);
  assert.ok(source);
  assert.equal(source.kind, 'episode-gate');
  assert.equal(source.gateSectorId, CERES_BELT, 'first leg of the plotted route, read through mapNavContext');
  assert.equal(source.pos, null, 'no live gate entity: honestly unpointable, never a fabricated fix');
  assert.match(source.gateLabel, /Ceres Belt/);
  // A stale route whose first leg starts elsewhere is not this sector's first hop.
  const stale = resolveEpisodeGoal({
    markers: episodeRingMarkers({ state }),
    currentSectorId: HELIOS,
    legs: [{ from: 'sector_tethys_junction', to: HELIOS }],
    gateFix: null,
  });
  assert.equal(stale.gateSectorId, null, 'a foreign first leg is ignored, not followed');
});

test('cleared episode yields no goal, in-sector or cross-sector', () => {
  const cleared = { episode_yard_raid: { clearedAt: 754 } };
  const state = stateWith({ active: [episodeMission('episode_yard_raid')], episodes: cleared });
  assert.deepEqual(episodeRingMarkers({ state }), [], 'the producer already drops the cleared marker');
  assert.equal(episodeObjectiveSource(state), null, 'and the HUD source follows it to nothing');
});

test('ordinary objectives are unchanged: no episode taken, no episode goal', () => {
  const ordinary = {
    id: 'm_ice', status: 'active', title: 'Ice Volatiles for Ceres Refinery',
    destSectorId: CERES_BELT, destStationId: 'station_ceres_refinery', waypoint: { x: 10, z: 20 },
  };
  const state = stateWith({
    currentSectorId: HELIOS,
    active: [ordinary],
    gates: [gateEntity(CERES_BELT)],
  });
  assert.deepEqual(episodeRingMarkers({ state }), []);
  assert.equal(episodeObjectiveSource(state), null, 'an ordinary contract never gains an episode goal');
  // The ordinary GOAL line itself is untouched.
  const line = objectiveMarkerLine(state, ordinary.title, { distanceText: '2.1 km', etaText: 'ETA 03:30' });
  assert.match(line, /^GOAL · ICE VOLATILES FOR CERES REFI · 2\.1 km · ETA 03:30$/, 'the 28-char truncated ordinary label, as before');
});

test('the chart ribbon model carries the live marker (galaxyMap draw-site producer)', () => {
  const state = stateWith({ active: [episodeMission('episode_yard_raid')] });
  const ribbon = galaxyMapScreen._ribbonModel(state);
  assert.equal(ribbon.episodeMarkers.length, 1, 'fed from live state, not the empty default');
  assert.equal(ribbon.episodeMarkers[0].episodeId, 'episode_yard_raid');
  assert.deepEqual({ ...ribbon.episodeMarkers[0].center }, { x: -480, z: 720 });
  const clearedState = stateWith({
    active: [episodeMission('episode_yard_raid')],
    episodes: { episode_yard_raid: { clearedAt: 754 } },
  });
  assert.deepEqual(galaxyMapScreen._ribbonModel(clearedState).episodeMarkers, [], 'cleared drops off the chart record too');
});

test('priority: the tracked episode wins over an earlier table-order marker', () => {
  const both = [episodeMission('episode_yard_raid'), episodeMission('episode_sluice_run')];
  const state = stateWith({
    currentSectorId: VESTA,
    active: both,
    trackedMissionId: 'm_episode_sluice_run',
    gates: [gateEntity('sector_tethys_junction')],
  });
  const source = episodeObjectiveSource(state);
  assert.equal(source.episodeId, 'episode_sluice_run', 'tracking the sluice makes ITS gate the goal');
  assert.equal(source.kind, 'episode-gate');
});

test('precedence: a tracked ordinary contract is never pre-empted by an untracked accepted episode', () => {
  // The HUD arrow's current mission is `tracked || active[0]`. When the tracked mission is an
  // ordinary cross-sector contract, an accepted same-sector episode (with a live gate in the
  // entity list) must NOT become the goal — the pilot flies to the tracked destination.
  const ordinary = {
    id: 'm_ice', status: 'active', title: 'Ice Volatiles for Ceres Refinery',
    destSectorId: CERES_BELT, destStationId: 'station_ceres_refinery',
  };
  const state = stateWith({
    currentSectorId: VESTA,
    active: [ordinary, episodeMission('episode_yard_raid')],
    trackedMissionId: 'm_ice',
    gates: [gateEntity(CERES_BELT)],
  });
  assert.equal(episodeRingMarkers({ state }).length, 1, 'the episode IS accepted and marked upstream');
  assert.equal(episodeObjectiveSource(state), null, 'but it is not the current mission, so no episode goal');
});
