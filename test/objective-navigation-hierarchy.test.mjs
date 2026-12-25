import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  contactDisplayBand,
  contactDisplayLimit,
  contactOverflowSummary,
  objectiveBearingGlyph,
  objectiveTravelReadout,
  flightDestinationSurface,
  resolveFlightObjectiveCommand,
  resolveObjectiveHudLayout,
} from '../src/ui/hud.js';
import { resolveObjectiveEdgePlacement } from '../src/ui/hudEdgeMarkerPlacement.js';
import {
  activeMapGoal,
  pickMapTargetAt,
} from '../src/ui/chart/chartScreen.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

function overlaps(a, b) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

function bearingState(x, z) {
  const player = { id: 1, pos: { x: 0, z: 0 } };
  return {
    playerId: 1,
    entities: new Map([[1, player]]),
    waypoint: { pos: { x, z } },
  };
}

test('goal bearing is an explicit eight-way direction, not an unlabeled color', () => {
  // The glyph must agree with the screen and the radar: the chase camera draws world +Z up and
  // world +X to the LEFT (projectRadarPoint's atan2(-dz, -dx); verified through the live camera).
  // The previous table read -Z as up and pointed every arrow the opposite way.
  for (const [x, z, glyph] of [
    [0, 100, '↑'], [-100, 100, '↗'], [-100, 0, '→'], [-100, -100, '↘'],
    [0, -100, '↓'], [100, -100, '↙'], [100, 0, '←'], [100, 100, '↖'],
  ]) {
    const { playerId, entities, waypoint } = bearingState(x, z);
    assert.equal(objectiveBearingGlyph({ playerId, entities }, waypoint), glyph);
  }
});

test('a foreign live waypoint never borrows the tracked mission action or deadline', () => {
  const mission = {
    id: 'm_deadline', status: 'active', type: 'cargo_delivery', title: 'Timed delivery',
    deadline_s: 600, destStationId: 'station_ceres', params: {},
  };
  const state = {
    ui: { trackedMissionId: mission.id },
    missions: { active: [mission] },
    nav: { waypoint: null },
    story: { beatIndex: 0 },
  };

  let command = resolveFlightObjectiveCommand(state);
  assert.equal(command.owner, 'tracked-mission');
  assert.equal(command.mission, mission);

  state.nav.waypoint = {
    kind: 'mission', missionId: mission.id, reason: 'Deliver the cargo',
    pos: { x: 100, z: 20 },
  };
  command = resolveFlightObjectiveCommand(state);
  assert.equal(command.owner, 'tracked-mission', 'matching mission waypoint may share its timer');
  assert.equal(command.mission, mission);

  for (const waypoint of [
    { kind: 'trade', reason: 'Sell ore at Tethys' },
    { kind: 'nav', reason: 'Fly to Helios Station' },
    { kind: 'claim_defense', reason: 'Defend Ash Claim', deadline_s: 45 },
    { onboarding: true, reason: 'Brake until it shows 10' },
  ]) {
    state.nav.waypoint = { ...waypoint, pos: { x: 30, z: -40 } };
    command = resolveFlightObjectiveCommand(state);
    assert.equal(command.owner, 'navigation', `${waypoint.kind || 'onboarding'} owns the command`);
    assert.equal(command.mission, null, 'foreign navigation must not supply the tracked mission timer');
    assert.equal(command.waypoint.reason, waypoint.reason);
  }
});

test('off-screen waypoint arrow follows the real radar bearing, including behind-camera goals', () => {
  const player = { pos: { x: 0, z: 0 } };
  const viewport = { width: 1440, height: 900 };
  const cases = [
    [{ x: 0, z: 1000 }, 'top'],
    [{ x: 0, z: -1000 }, 'bottom'],
    [{ x: 1000, z: 0 }, 'left'],
    [{ x: -1000, z: 0 }, 'right'],
  ];
  for (const [target, edge] of cases) {
    const placement = resolveObjectiveEdgePlacement(viewport.width, viewport.height, player, target);
    assert.ok(placement, `placement exists for ${edge} target`);
    assert.equal(placement.edge, edge);
  }
  const behind = resolveObjectiveEdgePlacement(viewport.width, viewport.height, player, { x: 0, z: -1000 });
  assert.ok(behind.y > viewport.height / 2,
    'a target behind the chase camera must guide down toward the true world bearing, never mirror upward');
});

test('goal readout reports honest distance and ETA only while closing', () => {
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 30, z: 40 } };
  const state = { playerId: 1, entities: new Map([[1, player]]) };
  const waypoint = { pos: { x: 300, z: 400 } };
  const closing = objectiveTravelReadout(state, waypoint);
  assert.equal(closing.distanceWu, 500);
  assert.equal(closing.closingSpeed, 50);
  assert.equal(closing.etaS, 10);
  // One wu prints as one metre (src/ui/units.js plain-units sweep, 1ff5600dfe) — never "u"/"WU".
  assert.equal(closing.distanceText, '500 m');
  assert.equal(closing.etaText, 'ETA 10s');

  player.vel = { x: -30, z: -40 };
  const opening = objectiveTravelReadout(state, waypoint);
  assert.equal(opening.etaS, null);
  assert.equal(opening.etaText, 'ETA —');
});

test('goal presenters can rewrite caller-owned records without changing their values', () => {
  const player = { id: 1, pos: { x: 0, z: 0 }, vel: { x: 30, z: 40 } };
  const state = { playerId: 1, entities: new Map([[1, player]]) };
  const waypoint = { pos: { x: 300, z: 400 } };
  const travelOut = { stale: true };
  assert.equal(objectiveTravelReadout(state, waypoint, travelOut), travelOut);
  assert.deepEqual(travelOut, {
    stale: true,
    distanceWu: 500,
    distance: 500,
    closingSpeed: 50,
    etaS: 10,
    distanceText: '500 m',
    etaText: 'ETA 10s',
  });

  player.vel = { x: -30, z: -40 };
  assert.equal(objectiveTravelReadout(state, waypoint, travelOut), travelOut);
  assert.equal(travelOut.etaS, null, 'reused travel output clears the prior ETA');
  assert.equal(travelOut.etaText, 'ETA —');

  const edgeOut = { stale: true };
  assert.equal(resolveObjectiveEdgePlacement(1440, 900, player, { x: 0, z: -1000 }, 34, edgeOut), edgeOut);
  assert.deepEqual(edgeOut, {
    stale: true,
    x: 720,
    y: 866,
    edge: 'bottom',
    angleRad: Math.PI / 2,
  });
});

test('800x600 floor, 1280x720 standard and 1920x1080 target keep HUD anchors disjoint', () => {
  for (const [width, height] of [[800, 600], [1280, 720], [1920, 1080]]) {
    const layout = resolveObjectiveHudLayout(width, height);
    const anchors = [layout.objective, layout.vitals, layout.action, layout.rightDock];
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      assert.ok(a.x >= 0 && a.y >= 0, `${width}x${height} anchor ${i} starts in viewport`);
      assert.ok(a.x + a.width <= width && a.y + a.height <= height,
        `${width}x${height} anchor ${i} stays in viewport`);
      for (let j = i + 1; j < anchors.length; j += 1) {
        assert.equal(overlaps(a, anchors[j]), false,
          `${width}x${height} anchors ${i}/${j} must not overlap`);
      }
    }
    for (const anchor of anchors) {
      assert.equal(overlaps(anchor, layout.centerSafe), false,
        `${width}x${height} keeps the central playfield clear`);
    }
    const covered = anchors.reduce((sum, r) => sum + r.width * r.height, 0);
    assert.ok(covered / (width * height) < 0.25,
      `${width}x${height} persistent HUD stays under the 25% playfield budget`);
  }
});

test('flight HUD and Mission Log paint one command instead of repeated story/mission stacks', () => {
  const hud = read('../src/ui/hud.js');
  const log = read('../src/ui/screens/missionLog.js');
  const target = read('../src/ui/targetPanel.js');
  assert.match(hud, /one-objective-one-action-one-threat/);
  assert.doesNotMatch(hud, /sf-objectives/,
    'legacy multi-mission HUD list is deleted from the flight HUD');
  // Behaviour (was a source regex for the old NO GOAL MARKER copy, now localised): an untracked
  // contract still paints exactly one recovery line naming the Mission Log track action.
  const untracked = flightDestinationSurface({}, { owner: 'untracked-mission', mission: { title: 'Test Contract' } });
  assert.equal(untracked.show, true);
  assert.match(untracked.line, /Mission Log · track Test Contract/,
    'untracked contracts must give one explicit recovery action');
  // (Deleted assertion: the /AMBER DIAMOND \/ GOAL/ source regex on hud.js — the marker is
  // now named in the Mission Log ('THE AMBER DIAMOND IS YOUR CURRENT GOAL', asserted below)
  // and by the tracker glyph itself, not by that hud.js spelling.)
  assert.match(hud, /travel\.distanceText/,
    'goal line must include live distance (travel readout, superseding mtWaypointDistance)');
  assert.match(hud, /travel\.etaText/,
    'goal line must include an honest arrival estimate');
  assert.match(hud, /objectiveBearingGlyph\(state, wp\)/,
    'goal line must include direction');
  assert.match(hud, /sf-objarrow--onscreen/,
    'an in-camera objective must retain a world-space diamond instead of disappearing');
  assert.match(hud, /sf-objarrow--edge/,
    'an off-camera objective must retain a labelled edge cue');
  // G05: pre-first-dock corridor idle is part of the one-command hierarchy (see
  // test/corridor-objective-hierarchy.test.mjs for full priority pin). Simplified HUD:
  // single paint arm via navWaypoint || buildCorridorOpeningWaypoint (gates first-dock inside).
  assert.match(hud, /state\.nav\.waypoint\) \|\| buildCorridorOpeningWaypoint\(state\)/,
    'tracker idle must paint corridor through the single navWaypoint arm (f9f9631e65)');
  assert.match(hud, /buildCorridorOpeningWaypoint\(state\)/,
    'tracker idle must build the corridor opening waypoint presenter');
  assert.match(log, /CURRENT ACTION/);
  assert.match(log, /recommendedActions\([^)]*\)\.slice\(0, 1\)/,
    'Mission Log may paint only the highest-priority action');
  assert.match(log, /this\._storyEl\.hidden = true/,
    'long-form story card must not compete beside current action');
  // (Deleted assertion: the `if (!isTracked) card.appendChild(...sf-mlog-next...)` guard.
  // a509ac679e put the next job step ahead of the contract and paints it on every card,
  // tracked or not; the one-command rule now lives in CURRENT ACTION above.)
  assert.match(log, /THE AMBER DIAMOND IS YOUR CURRENT GOAL/,
    'Mission Log must explain the exact goal glyph before opening the map');
  assert.match(target, /dataset\.hudSlot = 'current-threat'/,
    'the selected target must own the single current-threat detail slot');
  assert.equal((hud.match(/createTargetPanel\(ctx\)/g) || []).length, 1,
    'flight HUD must mount only one detailed target/threat card');
});

test('tutorial panel yields to the current spatial objective and returns when it clears', () => {
  const attributes = new Map();
  const title = {
    textContent: '', style: {},
    setAttribute: (key, value) => attributes.set(key, value),
    getAttribute: (key) => attributes.get(key) ?? null,
    hasAttribute: (key) => attributes.has(key),
    removeAttribute: (key) => attributes.delete(key),
  };
  const state = {
    // The rail is five beats since 10cedfea94 (old thrust/brake lessons folded away); 'rope'
    // is the spatial beat whose objective waypoint the panel must yield to.
    onboarding: { active: true, finished: false, beatDoneAt: {}, currentBeat: BEATS.findIndex((beat) => beat.key === 'rope') },
    nav: { waypoint: null },
  };
  const owner = Object.assign(Object.create(onboarding), {
    state, _panel: {}, _storyMode: false, _titleEl: title,
  });
  // Isolate the real update, waypoint and panel owners from unrelated teaching systems.
  for (const method of ['_speakCombatStickHint', '_noteBoostEdge', '_teachFieldEscapes',
    '_teachCadencePump', '_teachReleaseWindow', '_tickShelfVerbs', '_tickFitFelt', '_drainHintQueue',
    '_notePaceFlight', '_tryAdvanceBeat', '_resolveProximityDone', '_resolveRescueDone',
    '_resolveRaidDone', '_tickSwingClinic', '_tickClaimed',
    '_tickPowerSituations']) owner[method] = () => {};
  owner._setRescueWaypoint = () => false;
  // The update loop now calls once-only teaching owners (the store sentence, OPENING-1) before the
  // waypoint pass; without a bus they throw and the catch-all swallows the whole pass, so the
  // fixture supplies the bus those owners write to.
  owner.bus = { emit() {}, on() { return () => {}; } };
  let beacon = null;
  owner._findBeacon = () => beacon;
  owner._liveTrainingDerelict = () => beacon;
  const tick = () => owner.update(0.2, state);
  owner._refreshBeatPanel();
  assert.ok(title.textContent, 'the tutorial supplies an instruction without a spatial objective');
  assert.notEqual(title.style.display, 'none');
  assert.equal(title.hasAttribute('aria-hidden'), false);

  beacon = { pos: { x: 10, z: 20 }, label: 'Beacon' };
  tick();
  assert.equal(state.nav.waypoint.onboarding, true);
  assert.equal(title.style.display, 'none', 'the HUD already paints the tutorial waypoint');
  assert.equal(title.getAttribute('aria-hidden'), 'true', 'the duplicate is also hidden from assistive technology');

  for (const kind of ['nav', 'local']) {
    const waypoint = { kind, reason: 'Fly to the selected destination', pos: { x: 20, z: 30 } };
    state.nav.waypoint = waypoint;
    tick();
    assert.equal(state.nav.waypoint, waypoint, `${kind} player course remains selected`);
    assert.equal(resolveFlightObjectiveCommand(state).owner, 'navigation');
    assert.equal(title.style.display, 'none', `${kind} course owns the flight objective`);
    assert.equal(title.getAttribute('aria-hidden'), 'true', `${kind} does not leave a competing accessible command`);
  }

  beacon = null;
  state.nav.waypoint = null;
  tick();
  assert.notEqual(title.style.display, 'none', 'the lesson returns when no spatial objective owns the HUD');
  assert.equal(title.hasAttribute('aria-hidden'), false);
});

test('contact density prioritizes useful rows and truthfully summarizes responsive overflow', () => {
  assert.equal(contactDisplayLimit(1920, 1080), 5);
  assert.equal(contactDisplayLimit(1280, 720), 4);
  assert.equal(contactDisplayLimit(800, 600), 3);

  const selected = { e: { id: 'selected' }, hostile: false, ally: false, isWreck: true };
  const threat = { e: { id: 'threat' }, hostile: true, ally: false, isWreck: false };
  const ally = { e: { id: 'ally' }, hostile: false, ally: true, isWreck: false };
  const wreck = { e: { id: 'wreck' }, hostile: false, ally: false, isWreck: true };
  const ambient = { e: { id: 'ambient' }, hostile: false, ally: false, isWreck: false };
  assert.deepEqual(
    [ambient, wreck, ally, threat, selected]
      .sort((a, b) => contactDisplayBand(a, 'selected') - contactDisplayBand(b, 'selected'))
      .map((contact) => contact.e.id),
    ['selected', 'threat', 'ally', 'wreck', 'ambient'],
  );
  assert.equal(
    contactOverflowSummary([selected, threat, ally, wreck, ambient], 2),
    '+3 · 1 ALLY · 1 WRECK · 1 OTHER',
  );
});

test('tracked goal is brighter and wins map selection over ambient context', () => {
  const state = {
    world: { currentSectorId: 'helios' },
    ui: { trackedMissionId: 'mission-1' },
    nav: {
      route: { legs: [{ from: 'helios', to: 'ceres' }] },
      waypoint: {
        missionId: 'mission-1',
        sectorId: 'ceres',
        label: 'Recovery field',
        markerKind: 'mission-objective',
        pos: { x: 420, z: -180 },
      },
    },
    missions: {
      active: [{ id: 'mission-1', status: 'active', title: 'Recover the sample', destSectorId: 'ceres' }],
    },
  };
  const goal = activeMapGoal(state);
  assert.equal(goal.sectorId, 'ceres');
  assert.equal(goal.missionId, 'mission-1');
  assert.equal(goal.markerKind, 'mission-objective');

  const ambient = { id: 'station', kind: 'station', sx: 100, sy: 100, radiusPx: 20 };
  const goalHit = {
    id: goal.id,
    kind: 'sector',
    objective: true,
    markerKind: goal.markerKind,
    sx: 103,
    sy: 100,
    radiusPx: 27,
  };
  assert.equal(pickMapTargetAt([ambient, goalHit], 100, 100)?.id, 'active-map-goal');
});
