// fh2-content-first-hour-episode-goal-marker: after the pilot takes an episode, the flight
// HUD's GOAL marker points at it — the ring's authored site centre in-sector, the first gate
// toward it cross-sector — through the one existing marker path (`objectiveMarkerLine`).
// Every case drives the LIVE producer chain, never a hand-fed goal: the shipped episode table
// rows -> `episodeRingMarkers({state})` (the board-card seam: accepted in `missions.active`,
// uncleared in the `missions.episodes` cleared bag) -> `episodeObjectiveSource` (hud.js) ->
// `resolveEpisodeGoal` (mapAuthority.js) -> the painted GOAL line / the chart ribbon record.
// fh2-content-first-hour-episode-take: the episode reaches `missions.active` only through the
// live accept path — a real missions system on a real bus, the real Helios board posting, the
// `ui:acceptMission` intent — never a hand-built active row. Clears ride the runner's real
// `episode:cleared` payload after its cleared-bag write, exactly as the runner emits it.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { episodeRingMarkers } from '../src/ui/chart/chartObjective.js';
import { resolveEpisodeGoal } from '../src/ui/mapAuthority.js';
import { resolveMinimapObjective } from '../src/ui/chart/chartMinimap.js';
import { resolveFlightGuidance, flightDestinationSurface, episodeObjectiveSource, objectiveMarkerLine, objectiveTravelReadout } from '../src/ui/hud.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { activeAdventureArenaSiteAt } from '../src/systems/adventureArenaSites.js';

const HELIOS = 'sector_helios_prime';
const VESTA = 'sector_vesta_forge';
const CERES_BELT = 'sector_ceres_belt';

// The live accept harness: a real simulation (core + economy + missions), docked at Helios
// with the first starter ticket settled — the state in which the board posts the yard raid.
function liveHeliosSim() {
  const sim = createSimulation({ seed: 47, systems: [economy, missions, fragileCargo] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 100;
  state.world.currentSectorId = HELIOS;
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

function takeEpisode(sim, episodeId) {
  const { state, bus } = sim;
  bus.emit('ui:acceptMission', { missionId: episodeId });
  const job = state.missions.active.find((row) => row && row.params && row.params.episodeId === episodeId);
  assert.ok(job, `the live accept path landed ${episodeId} in missions.active`);
  return job;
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

// Take the sluice run the way a pilot reaches it: yard raid taken and cleared first (its
// `requires`), then a fresh Helios dock posts it and the accept path takes it.
function takeSluiceRun(sim) {
  takeEpisode(sim, 'episode_yard_raid');
  clearEpisode(sim, 'episode_yard_raid');
  sim.bus.emit('dock:docked', { stationId: 'station_helios' });
  return takeEpisode(sim, 'episode_sluice_run');
}

function spawnGate(sim, gateTo, pos = { x: 500, z: -250 }) {
  const gate = sim.spawn({
    type: 'gate', pos, vel: { x: 0, z: 0 },
    hull: 100, hullMax: 100, radius: 12, data: { isGate: true, gateTo },
  });
  if (Array.isArray(sim.state.entityList) && !sim.state.entityList.includes(gate)) {
    sim.state.entityList.push(gate);
  }
  return gate;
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
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    const job = takeEpisode(sim, 'episode_yard_raid');
    assert.equal(state.ui.trackedMissionId, job.id, 'taking it tracks it, like any ticket');
    assert.notEqual(state.nav.waypoint && state.nav.waypoint.stationId, 'station_helios',
      'no generic station waypoint points back at the posting desk');
    assert.notEqual(state.nav.waypoint && state.nav.waypoint.missionId, job.id,
      'the episode arms no mission waypoint of its own');
    state.world.currentSectorId = VESTA;
    const markers = episodeRingMarkers({ state });
    assert.equal(markers.length, 1, 'live producer: one accepted, uncleared ring marker');
    assert.deepEqual(markers[0].center, { x: -480, z: 720 }, 'the chart retains its local marker');
    const source = episodeObjectiveSource(state, markers);
    assert.ok(source, 'the HUD goal source resolves the episode');
    assert.equal(source.kind, 'episode-site');
    assert.equal(source.episodeId, 'episode_yard_raid');
    assert.deepEqual(source.pos, { x: -480, z: 17104 }, 'the flight fix includes the Vesta sector origin');
    assert.equal(activeAdventureArenaSiteAt(state, source.pos)?.siteId, markers[0].siteId);
    assert.equal(source.radiusWu, 900);
    const view = resolveFlightGuidance(state);
    assert.ok(view.goal, 'the sector-only story hint left by the board yields to the accepted raid');
    assert.deepEqual(view.goal.pos, source.pos);
    assert.notEqual(view.goal, view.berth, 'the posting station cannot absorb a raid site');
    const scope = resolveMinimapObjective(state, null, view);
    assert.equal(scope.travel, view.goal.travel);
    const tracker = flightDestinationSurface(state, view.command, false, { guidance: view });
    assert.ok(tracker.line.includes(scope.travel.distanceText));
    // The painted line is the one existing marker path, distance and ETA included.
    const line = objectiveMarkerLine(state, source.label, objectiveTravelReadout(state, { pos: source.pos }));
    assert.match(line, /^GOAL · THE FORGE YARD RAID · /);
    assert.doesNotMatch(line, /ROUTE PENDING/, 'an in-sector centre reads a real distance');
  } finally {
    sim.dispose();
  }
});

test('cross-sector: the goal is the first gate toward the ring, named as a gate', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    // Helios borders the Ceres Belt directly, so the sluice run's first hop is the belt gate.
    takeSluiceRun(sim);
    spawnGate(sim, CERES_BELT);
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
  } finally {
    sim.dispose();
  }
});

test('a course with no place of its own still points at the gate that starts the trip', () => {
  const mission = { id: 'm1', status: 'active', title: 'Ore for the belt', destSectorId: CERES_BELT };
  const state = stateWith({
    currentSectorId: HELIOS, active: [mission], trackedMissionId: 'm1', gates: [gateEntity(CERES_BELT)],
  });
  state.nav.waypoint = { kind: 'mission', missionId: 'm1', label: 'Ore for the belt' };
  const view = resolveFlightGuidance(state);
  assert.deepEqual(view.goal?.pos, { x: 500, z: -250 }, 'the edge arrow and the scope still have a heading');
  assert.equal(resolveMinimapObjective(state, null, view).travel, view.goal.travel);
});

test('cross-sector legs: a plotted computeRoute first leg names the hop when no gate entity flies', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    takeSluiceRun(sim);
    state.nav.route = { legs: [{ from: HELIOS, to: CERES_BELT }], totalHops: 1, totalFuel: 3 };
    const source = episodeObjectiveSource(state);
    assert.ok(source);
    assert.equal(source.kind, 'episode-gate');
    assert.equal(source.gateSectorId, CERES_BELT, 'first leg of the plotted route, read through mapAuthority');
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
  } finally {
    sim.dispose();
  }
});

test('cleared episode yields no goal, in-sector or cross-sector', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    takeEpisode(sim, 'episode_yard_raid');
    clearEpisode(sim, 'episode_yard_raid', 754);
    assert.equal(
      state.missions.active.some((job) => job.params && job.params.episodeId === 'episode_yard_raid'),
      false, 'the clear ends the taken job',
    );
    assert.deepEqual(episodeRingMarkers({ state }), [], 'the producer already drops the cleared marker');
    assert.equal(episodeObjectiveSource(state), null, 'and the HUD source follows it to nothing');
    state.world.currentSectorId = VESTA;
    assert.equal(episodeObjectiveSource(state), null, 'in-sector after the clear, still nothing');
  } finally {
    sim.dispose();
  }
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
  // TIDY-3: the ordinary GOAL strip names the next step (the cross-sector gate here), never the
  // mission card's title; a closing ETA still rides after the distance.
  const line = objectiveMarkerLine(state, ordinary.title, { distanceText: '2.1 km', etaText: 'ETA 03:30', etaS: 210 });
  assert.equal(line, 'GOAL · GATE → CERES BELT · 2.1 km · ETA 03:30',
    'the strip shows the next step (gate), distance and closing ETA instead of repeating the mission title');
  assert.doesNotMatch(line, /ICE VOLATILES/, 'the strip never repeats the mission title');
  const noEta = objectiveMarkerLine(state, ordinary.title, { distanceText: '2.1 km', etaText: 'ETA —', etaS: null });
  assert.equal(noEta, 'GOAL · GATE → CERES BELT · 2.1 km',
    'an unknown ETA is hidden entirely — no placeholder dash in the goal strip');
});

test('the chart ribbon model carries the live marker (galaxyMap draw-site producer)', () => {
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    takeEpisode(sim, 'episode_yard_raid');
    const ribbon = chartScreen._ribbonModel(state);
    assert.equal(ribbon.episodeMarkers.length, 1, 'fed from live state, not the empty default');
    assert.equal(ribbon.episodeMarkers[0].episodeId, 'episode_yard_raid');
    assert.deepEqual({ ...ribbon.episodeMarkers[0].center }, { x: -480, z: 720 });
    clearEpisode(sim, 'episode_yard_raid', 754);
    assert.deepEqual(chartScreen._ribbonModel(state).episodeMarkers, [], 'cleared drops off the chart record too');
  } finally {
    sim.dispose();
  }
});

test('priority: the just-taken episode is the current mission, yard raid then sluice run', () => {
  // Both episodes active at once is unreachable live (the sluice posts only once the yard raid
  // is cleared, which drops its marker), so priority is proven the way a pilot meets it: each
  // take auto-tracks its own job and that job's fix becomes the goal.
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    const yard = takeEpisode(sim, 'episode_yard_raid');
    state.world.currentSectorId = VESTA;
    assert.equal(state.ui.trackedMissionId, yard.id);
    assert.equal(episodeObjectiveSource(state).episodeId, 'episode_yard_raid', 'the tracked yard raid is the goal in its sector');
    clearEpisode(sim, 'episode_yard_raid');
    state.world.currentSectorId = HELIOS;
    sim.bus.emit('dock:docked', { stationId: 'station_helios' });
    const sluice = takeEpisode(sim, 'episode_sluice_run');
    spawnGate(sim, CERES_BELT);
    assert.equal(state.ui.trackedMissionId, sluice.id, 'taking the sluice re-tracks to it');
    const source = episodeObjectiveSource(state);
    assert.equal(source.episodeId, 'episode_sluice_run', 'tracking the sluice makes ITS gate the goal');
    assert.equal(source.kind, 'episode-gate');
    state.world.currentSectorId = CERES_BELT;
    const sluiceFix = episodeObjectiveSource(state);
    assert.deepEqual(sluiceFix.pos, { x: -10338, z: 6942 });
    assert.equal(activeAdventureArenaSiteAt(state, sluiceFix.pos)?.arenaId, 'cinder_sluice');
  } finally {
    sim.dispose();
  }
});

test('precedence: a tracked ordinary contract is never pre-empted by an untracked accepted episode', () => {
  // The HUD arrow's current mission is `tracked || active[0]`. When the tracked mission is an
  // ordinary contract taken through the same live accept path, an accepted episode must NOT
  // become the goal — the pilot flies to the tracked destination.
  const sim = liveHeliosSim();
  try {
    const { state } = sim;
    takeSluiceRun(sim);
    assert.equal(episodeRingMarkers({ state }).length, 1, 'the episode IS accepted and marked upstream');
    const desk = sim.registry.get('missions');
    const board = state.missions.boards.station_helios;
    let ordinary = null;
    for (const offer of [...board.slots]) {
      if (!offer || (offer.params && offer.params.episodeId)) continue;
      if (desk.acceptMission(offer.id)) {
        ordinary = state.missions.active.find((job) => job && job.sourceOfferId === offer.id);
        break;
      }
    }
    assert.ok(ordinary, 'an ordinary Helios offer accepted through the live path');
    assert.equal(state.ui.trackedMissionId, ordinary.id, 'the ordinary take auto-tracked itself');
    assert.equal(episodeRingMarkers({ state }).length, 1, 'the episode is still accepted and marked');
    assert.equal(episodeObjectiveSource(state), null, 'but it is not the current mission, so no episode goal');
  } finally {
    sim.dispose();
  }
});
