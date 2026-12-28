// TIDY-3 packet items 2 and 3: the FLYBY chip clears the painted threat-halo edge tag, and the
// goal strip names the next step + distance (+ closing ETA), never the mission title or "ETA —".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  createHud,
  haloEdgeTagScreenBox,
  objectiveMarkerAria,
  objectiveMarkerLine,
  objectiveTravelReadout,
  resolveDoctrineTellPlacement,
  resolveObjectiveHudLayout,
} from '../src/ui/hud.js';
import { resolveObjectiveGatePresentation } from '../src/ui/navigationWaypoint.js';
import { createBus } from '../src/core/eventBus.js';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { GRAVITY_MARK_STATUS_ID, MOMENTUM_SINK_STATUS_ID } from '../src/data/combatDefs.js';

function overlaps(a, b) {
  return a.x < b.x + b.width
    && a.x + a.width > b.x
    && a.y < b.y + b.height
    && a.y + a.height > b.y;
}

function baseState() {
  const player = {
    id: 1, type: 'ship', team: 1, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angle: 0, angVel: 0,
    hull: 100, hullMax: 100, shield: 60, shieldMax: 60, cap: 100, capMax: 100, radius: 12,
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };
  const state = {
    mode: 'flight',
    playerId: player.id,
    simTime: 0,
    tick: 0,
    entities: new Map([[player.id, player]]),
    entityList: [player],
    player: {
      targetId: null, credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900, heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, pointerScreen: { active: true, x: 640, y: 360 } },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {},
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };
  return { state, player };
}

function mountHud({ width, height, state, worldToScreen }) {
  const dom = installDom();
  globalThis.window.innerWidth = width;
  globalThis.window.innerHeight = height;
  const bus = createBus();
  const hud = createHud({ state, bus, helpers: { worldToScreen } });
  return {
    dom, bus, hud, state,
    frame(dt = 1 / 30) {
      dom.advanceTime(dt * 1000);
      hud.frame(dt);
    },
    restore() {
      hud.destroy();
      dom.restore();
    },
  };
}

test('Gravity Mark and Momentum Sink follow the displayed hull between status scans', () => {
  const { state, player } = baseState();
  const position = { x: 17, y: 45, z: -10 };
  state.world.frameOrigin = { x: 100, y: -5, z: 10 };
  state.render = { meshes: new Map([[player.id, { visible: true, position }]]) };
  const status = { attackerId: player.id, expiresTick: 180 };
  state.combat = { entities: { [player.id]: { statuses: {
    [GRAVITY_MARK_STATUS_ID]: status, [MOMENTUM_SINK_STATUS_ID]: status,
  } } } };
  const fixture = mountHud({ width: 1280, height: 720, state,
    worldToScreen: v => ({ x: 640 + v.x, y: 360 - v.y + v.z, onScreen: true }),
  });
  try {
    for (const y of [45, -35, 5]) {
      position.y = y;
      state.tick++;
      fixture.frame();
      const source = fixture.hud.getWorldMarkerState().source;
      for (const mark of [source.gravityMarkOverlays[0], source.momentumSinkOverlays[0]]) {
        assert.equal(mark.visible, true);
        assert.equal(mark.x, 757);
        assert.equal(mark.y, 360 - (y - 5));
      }
    }
  } finally { fixture.restore(); }
});

const CERES = 'sector_ceres_belt';
const HELIOS = 'sector_helios_prime';
const TITLE_47A = 'Bring back the 47-A sample';

function crossSector47AState({ velX = 0 } = {}) {
  const { state, player } = baseState();
  player.vel = { x: velX, z: 0 };
  state.world.currentSectorId = CERES;
  const gate = {
    id: 'gate_helios', type: 'gate', alive: true, pos: { x: 11000, z: 0 },
    data: { isGate: true, gateTo: HELIOS },
  };
  state.entityList.push(gate);
  state.ui.trackedMissionId = 'm_47a';
  state.nav.waypoint = {
    kind: 'mission', missionId: 'm_47a', label: TITLE_47A, reason: TITLE_47A, pos: null,
  };
  state.missions.active = [{
    id: 'm_47a', status: 'active', type: 'salvage_retrieval', title: TITLE_47A,
    storyTag: 'campaign47a:b0:recovery', destStationId: 'station_helios', destSectorId: HELIOS,
    params: { contractId: '47-A', sampleRecovered: false },
  }];
  return { state, player, gate };
}

test('the exported halo-tag blocker matches the painted tag geometry and is padded', () => {
  const rec = {
    show: true, tagShow: true, edge: 'right', tagSide: 'in', x: 1240, y: 300,
    tagKind: 'Wasp ×3',
  };
  const box = haloEdgeTagScreenBox(rec);
  assert.ok(box, 'a visible tag yields a screen box');
  assert.ok(box.x < 1240 && box.x + box.width < 1240,
    'a right-edge inward tag sits left of its arrow');
  assert.equal(box.height, 20, 'the marker canvas halo plate is 20 px tall');
  assert.equal(box.width, Math.ceil(8 + rec.tagKind.length * 8 + 8), 'the kind word alone sizes the plate');
  const padded = haloEdgeTagScreenBox(rec, 4);
  assert.ok(padded.x < box.x && padded.y < box.y
    && padded.x + padded.width > box.x + box.width
    && padded.y + padded.height > box.y + box.height, 'padding grows every side');
  assert.equal(haloEdgeTagScreenBox({ ...rec, tagShow: false }), null);
  assert.equal(haloEdgeTagScreenBox({ ...rec, show: false }), null);
});

test('resolveDoctrineTellPlacement seats the FLYBY chip clear of a Wasp halo tag at 720p and 1080p', () => {
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const rec = {
      show: true, tagShow: true, edge: 'right', tagSide: 'in',
      x: width - 40, y: 300 * (height / 720),
      tagKind: 'Wasp ×3',
    };
    const tag = haloEdgeTagScreenBox(rec);
    const blocker = haloEdgeTagScreenBox(rec, 4);
    const layout = resolveObjectiveHudLayout(width, height);
    const blockers = [layout.objective, layout.vitals, layout.action, layout.rightDock, layout.commandDeck, blocker];
    const placement = resolveDoctrineTellPlacement(
      width, height,
      { x: width + 40, y: 300 * (height / 720) - 10, onScreen: false },
      0, blockers, null, { width: 270, height: 30 },
      { edgeAnchor: true, origin: { x: width / 2, y: height / 2 } },
    );
    assert.ok(placement, `${width}x${height}: tell seats`);
    const chip = {
      x: placement.x - placement.width / 2,
      y: placement.y - placement.height / 2,
      width: placement.width,
      height: placement.height,
    };
    assert.equal(overlaps(chip, tag), false,
      `${width}x${height}: FLYBY chip does not cover the halo tag`);
    assert.ok(chip.x >= 0 && chip.y >= 0 && chip.x + chip.width <= width && chip.y + chip.height <= height,
      `${width}x${height}: chip stays on screen`);
  }
});

test('the live HUD clears the painted Wasp edge tag with the FLYBY tell chip', () => {
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    const { state, player } = baseState();
    const wasps = [2, 3, 4].map((id) => ({
      id, type: 'ship', alive: true, team: 3, radius: 10, occupantGeneration: id,
      pos: { x: 780 + id * 0.001, z: 0 }, vel: { x: 0, z: 0 },
      data: {
        enemyTypeId: 'wasp_swarmer', callsign: 'Wasp',
        ai: { forcePlayerTarget: true, lawful: false },
        weapons: [{ id: 'wasp_gun' }],
      },
    }));
    for (const wasp of wasps) {
      state.entities.set(wasp.id, wasp);
      state.entityList.push(wasp);
    }
    const worldToScreen = (point, out) => {
      const o = out || {};
      if (point && point.x === 0 && point.z === 0) {
        o.x = width / 2;
        o.y = height / 2;
      } else {
        o.x = width - 25;
        o.y = height * (300 / 720);
      }
      o.onScreen = false;
      return o;
    };
    const fixture = mountHud({ width, height, state, worldToScreen });
    try {
      const deck = document.createElement('div');
      deck.id = 'sf-prompt-deck';
      const decision = { x: width - 352, y: 104, width: 330, height: 304 };
      deck.getBoundingClientRect = () => ({ ...decision, left: decision.x, top: decision.y,
        right: decision.x + decision.width, bottom: decision.y + decision.height });
      document.body.appendChild(deck);
      fixture.bus.emit('ai:telegraph', {
        entityId: wasps[0].id, targetId: player.id,
        doctrineId: 'interceptor_flyby', phase: 'engine_flare', kind: 'engine_flare',
        durationTicks: 36, tick: state.tick,
      });
      fixture.frame(1 / 30);

      const halo = fixture.hud.getWorldMarkerState().source.threatHalo;
      assert.ok(halo, `${width}x${height}: lean halo records reach the marker canvas`);
      const rec = halo.hostiles.find((row) => row && row.show && row.tagShow);
      assert.ok(rec, `${width}x${height}: a visible Wasp edge tag paints`);
      assert.equal(rec.edge, 'right');
      assert.equal(rec.tagSide, 'in');
      assert.equal(rec.tagKind, 'Wasp ×3', 'the pack count joins the tag word');
      assert.ok(Math.abs(rec.x - (width - 25)) < 1, `${width}x${height}: tag rides the right edge`);
      // The placement solver may nudge the arrow a few px along the edge to clear reserved
      // rects (measured 298.6 for a 300 projection at 720p); the chip-clearance checks below
      // read the tag's real box, so this pin only needs the tag at the projected height.
      assert.ok(Math.abs(rec.y - height * (300 / 720)) <= 8, `${width}x${height}: tag sits at the projected height (y=${rec.y})`);

      const tell = fixture.dom.doc.querySelector('.sf-tell--FLYBY');
      assert.ok(tell, `${width}x${height}: the FLYBY chip mounts`);
      assert.equal(tell.hidden, false);
      assert.equal(tell.classList.contains('is-on'), true);
      assert.equal(tell.textContent.trim(), 'Slide off', 'the chip is the answer alone: no kind word, no count');
      const placed = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\)/.exec(tell.style.transform || '');
      assert.ok(placed, `${width}x${height}: the chip carries a screen seat`);
      const chip = {
        x: Number(placed[1]) - 120,
        y: Number(placed[2]) - 15,
        width: 240,
        height: 30,
      };
      assert.equal(overlaps(chip, decision), false, 'the live choice deck leaves the warning readable');
      const tag = haloEdgeTagScreenBox(rec);
      assert.equal(overlaps(chip, tag), false,
        `${width}x${height}: FLYBY chip does not cover "${rec.tagKind}"`);
      assert.ok(chip.x >= 0 && chip.y >= 0 && chip.x + chip.width <= width && chip.y + chip.height <= height,
        `${width}x${height}: the tell chip stays on screen`);
    } finally {
      fixture.restore();
    }
  }
});

test('a kind answers on the glass the first two times it attacks on this profile, then never', () => {
  const { state, player } = baseState();
  const wasp = {
    id: 2, type: 'ship', alive: true, team: 3, radius: 10, occupantGeneration: 2,
    pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 },
    data: { enemyTypeId: 'wasp_swarmer', callsign: 'Wasp', ai: { forcePlayerTarget: true, lawful: false } },
  };
  state.entities.set(wasp.id, wasp);
  state.entityList.push(wasp);
  const worldToScreen = (point, out) => {
    const o = out || {};
    o.x = 640 + (point?.x || 0) * 0.5; o.y = 360; o.onScreen = true;
    return o;
  };
  const fixture = mountHud({ width: 1280, height: 720, state, worldToScreen });
  const persisted = [];
  fixture.bus.on('settings:changed', (p) => { if (p?.key === 'tellsAnswered') persisted.push({ ...state.settings.tellsAnswered }); });
  const attack = () => {
    fixture.bus.emit('ai:telegraph', {
      entityId: wasp.id, targetId: player.id, doctrineId: 'interceptor_flyby',
      phase: 'engine_flare', kind: 'engine_flare', durationTicks: 36, tick: state.tick,
    });
    fixture.frame(1 / 30);
    const chip = fixture.dom.doc.querySelector('.sf-tell--FLYBY');
    return !!(chip && chip.hidden === false && chip.classList.contains('is-on'));
  };
  try {
    fixture.bus.emit('ai:telegraph', {
      entityId: 'survival-arena', targetId: player.id, phase: 'wake_mines', kind: 'wake_mines', tick: state.tick,
    });
    fixture.frame(1 / 30);
    assert.equal(state.settings.tellsAnswered, undefined, 'a tell from no live hull spends no showing');
    assert.equal(attack(), true, 'first attack: the answer shows');
    assert.equal(attack(), true, 'the same attack refreshing is still the first showing');
    fixture.bus.emit('run:ended', {});
    assert.equal(attack(), true, 'second attack: the answer shows again');
    fixture.bus.emit('run:ended', {});
    assert.equal(attack(), false, 'third attack: the glass stays quiet');
    assert.deepEqual(state.settings.tellsAnswered, { FLYBY: 2 });
    assert.deepEqual(persisted, [{ FLYBY: 1 }, { FLYBY: 2 }], 'each new showing is written to the profile once');
  } finally {
    fixture.restore();
  }
});

test('updateDoctrineTells reserves halo edge tags before the phone floor-label fallback', () => {
  const source = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const start = source.indexOf('function updateDoctrineTells');
  const end = source.indexOf('// ---- HUD meta-arc', start);
  assert.ok(start >= 0 && end > start);
  const section = source.slice(start, end);
  assert.match(section, /haloEdgeTagScreenBox\(hostiles\[i\], HALO_TAG_TELL_PAD\)/,
    'the live tell placement loop reads every visible lean halo tag');
  assert.match(section, /reserved\.push\(tellBlockerAt\(reserved\.length, box\.x, box\.y, box\.width, box\.height\)\)/,
    'the tag box joins the reserved blocker pool');
  const tagPush = section.indexOf('haloEdgeTagScreenBox');
  const floorStart = section.indexOf('const floorLabelStart');
  assert.ok(tagPush >= 0 && floorStart > tagPush,
    'tag blockers sit before the phone fallback so they are never spliced away');
});

test('47-A cross-sector goal strip shows the gate next step, distance, no title repeat and no ETA dash', () => {
  const { state, gate } = crossSector47AState();
  const gateFix = resolveObjectiveGatePresentation(state);
  assert.equal(gateFix.label, 'Gate → Helios Prime');
  const travel = objectiveTravelReadout(state, { pos: gate.pos });
  assert.equal(travel.distanceText, '11 km');
  assert.equal(travel.etaS, null);
  assert.equal(travel.etaText, 'ETA —');
  const parts = {};
  const line = objectiveMarkerLine(state, TITLE_47A, travel, parts);
  assert.equal(line, 'GOAL · GATE → HELIOS PRIME · 11 km');
  assert.deepEqual(parts, { name: 'GOAL · GATE → HELIOS PRIME', readings: ' · 11 km' });
  assert.doesNotMatch(line, /47-A|SAMPLE/, 'the strip never repeats the mission card title');
  assert.doesNotMatch(line, /ETA|—/, 'an unknown ETA is hidden, never a placeholder dash');
  assert.equal(objectiveMarkerAria(state, TITLE_47A, travel),
    'Current objective: GATE → HELIOS PRIME, 11 km');
});

test('the goal strip includes ETA only while closing', () => {
  const { state, gate } = crossSector47AState({ velX: 687.5 });
  const travel = objectiveTravelReadout(state, { pos: gate.pos });
  assert.ok(Number.isFinite(travel.etaS));
  assert.equal(travel.etaText, 'ETA 16s');
  const parts = {};
  const line = objectiveMarkerLine(state, TITLE_47A, travel, parts);
  assert.equal(line, 'GOAL · GATE → HELIOS PRIME · 11 km · ETA 16s');
  assert.deepEqual(parts, { name: 'GOAL · GATE → HELIOS PRIME', readings: ' · 11 km · ETA 16s' });
  assert.equal(objectiveMarkerAria(state, TITLE_47A, travel),
    'Current objective: GATE → HELIOS PRIME, 11 km, ETA 16s');
  assert.equal(
    objectiveMarkerLine(state, TITLE_47A, { distanceText: '11 km', etaS: null, etaText: 'ETA 16s' }),
    'GOAL · GATE → HELIOS PRIME · 11 km',
    'etaS null wins: a not-closing ship prints no ETA even if stale text rides the record',
  );
});

test('ordinary objectives keep their step and distance, hide unknown ETA, and Swarm returns null', () => {
  const { state } = baseState();
  state.nav.waypoint = { kind: 'navigation', label: 'Ore Silo', pos: { x: 0, z: 600 } };
  const travel = objectiveTravelReadout(state, { pos: { x: 0, z: 600 } });
  assert.equal(travel.distanceText, '600 m');
  assert.equal(travel.etaText, 'ETA —');
  const parts = {};
  const line = objectiveMarkerLine(state, 'Ore Silo', travel, parts);
  assert.equal(line, 'GOAL · ORE SILO · 600 m');
  assert.deepEqual(parts, { name: 'GOAL · ORE SILO', readings: ' · 600 m' });
  assert.equal(objectiveMarkerAria(state, 'Ore Silo', travel), 'Current objective: ORE SILO, 600 m');
  assert.equal(objectiveMarkerAria(state, 'Ore Silo', travel, true), 'Current objective: ORE SILO',
    'in a fight the spoken goal is the name only: no distance, no ETA');
  assert.equal(
    objectiveMarkerLine(
      { ...state, run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } },
      'Ore Silo', travel,
    ),
    null,
    'a live Swarm run paints no goal strip',
  );
});

test('a moving local goal reads once on the tracker and keeps its precise spoken range', () => {
  const { state, player } = baseState();
  state.nav.waypoint = { kind: 'navigation', label: 'Loose rock', pos: { x: 200, z: 0 } };
  player.vel = { x: 40, z: 0 };
  const fixture = mountHud({
    width: 1280, height: 720, state,
    worldToScreen: (point, out) => Object.assign(out || {}, { x: 1400, y: 360, onScreen: false }),
  });
  try {
    fixture.frame();
    const tracker = fixture.dom.doc.querySelector('.sf-mt-compact-readings');
    const arrow = fixture.dom.doc.querySelector('.sf-objarrow');
    const label = arrow.querySelector('.sf-objarrow__label');
    assert.equal(tracker.textContent, '200 m · ETA 5s');
    assert.equal(label.textContent, 'GOAL · LOOSE ROCK');
    player.pos.x = 8;
    state.simTime += 1 / 24;
    fixture.frame(1 / 24);
    assert.equal(tracker.textContent, '192 m · ETA 5s');
    assert.equal(arrow.getAttribute('aria-label'), 'Current objective: LOOSE ROCK, 192 m, ETA 5s');
    fixture.dom.doc.documentElement.dataset.sfMobileFlight = '1';
    fixture.frame(1 / 24);
    assert.equal(label.textContent, 'GOAL · LOOSE ROCK · 192 m · ETA 5s', 'phone hides the tracker reading');
  } finally {
    fixture.restore();
  }
});

test('the mounted HUD arrow paints the 47-A cross-sector step and matching accessible name', () => {
  const { state } = crossSector47AState();
  const fixture = mountHud({
    width: 1280,
    height: 720,
    state,
    worldToScreen: (point, out) => {
      const o = out || {};
      o.x = 1400 + (point?.x || 0) * 0.001;
      o.y = 360;
      o.onScreen = false;
      return o;
    },
  });
  try {
    fixture.frame(1 / 30);
    const arrow = fixture.dom.doc.querySelector('.sf-objarrow');
    assert.ok(arrow, 'the objective arrow mounts');
    const label = arrow.querySelector('.sf-objarrow__label');
    assert.equal(label.textContent, 'GOAL · GATE → HELIOS PRIME · 11 km');
    assert.equal(arrow.getAttribute('aria-label'), 'Current objective: GATE → HELIOS PRIME, 11 km');
    assert.equal(arrow.title, 'Gate → Helios Prime', 'the hover title carries the same gate step as the painted strip, never the mission title');
  } finally {
    fixture.restore();
  }
});
