import test from 'node:test';
import assert from 'node:assert/strict';

// Row 1 — the Q wheel DRAWS nine or ten wedges.
//
// Every earlier wheel test pinned the exported contextWheelSlices() helper, which has always
// applied WHEEL_MAX_SLICES and the contextual-first order. The wheel itself drew
// SLICES.filter(sliceAllowed) with neither, so a pilot with a fitted cloak (the legal set is
// nine) got nine 86px slice labels crowding the ring and the pylon overflow seat the cap was
// meant to hold back. These cases mount the real wheel and drive its real hold path (tick with
// actions.contextWheel held), then count the wedge buttons a player actually sees.

import {
  WHEEL_MAX_SLICES,
  SLICES,
  contextWheelSlices,
  createContextWheel,
} from '../src/ui/contextWheel.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { contextActionAllowed } from '../src/data/inputContexts.js';
import { selectedWorldSiteTarget } from '../src/core/inputCapture.js';
import { PLANET_REGION_RANK } from '../src/data/planets.js';
import { installDom } from './helpers/mini-dom.mjs';

// The pre-fix ring source, mirrored: every SLICES entry whose gates pass, uncapped. Used only
// to prove the drawn count is not that number — the expected ring always comes from the helper.
function uncappedActions(state, callinPending = 0) {
  const cloakAvailable = !!(state.massline2 && state.massline2.cloak
    && state.massline2.cloak.available === true);
  return SLICES.filter((slice) => {
    if (!slice.uiEvent && !contextActionAllowed(state, slice.action)) return false;
    if (slice.needsCloak && !cloakAvailable) return false;
    if (slice.needsSite && !selectedWorldSiteTarget(state)) return false;
    if (slice.needsCallin && callinPending <= 0) return false;
    if (slice.needsRock) return false; // no case here parks beside a rock (rover-entry does)
    if (slice.needsBand) {
      const rec = state.planet && state.planet.active ? state.planet.player : null;
      if (!rec) return false;
      if (!(rec.collectorOn === true || Number(rec.regionRank) >= PLANET_REGION_RANK.skim)) return false;
    }
    return true;
  }).map((slice) => slice.action);
}

function flightState() {
  const state = createGameState(7);
  state.mode = 'flight';
  state.input.actions = {};
  return state;
}

// A world site the player has selected: the one read selectedWorldSiteTarget() makes.
function selectWorldSite(state) {
  state.entities.set(42, { id: 42, alive: true, data: { worldSiteTargetable: true } });
  state.player.targetId = 42;
  return state;
}

function mountWheel(state) {
  const dom = installDom();
  const doc = dom.document;
  // mini-dom's node predates replaceChildren, which the wheel uses to rebuild the wedge host
  // on every open/close. Wrap createElement so freshly minted elements carry it.
  const baseCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = baseCreate(tag);
    el.replaceChildren = (...kids) => {
      for (const kid of [...el.childNodes]) el.removeChild(kid);
      for (const kid of kids) el.appendChild(kid);
    };
    return el;
  };
  const host = doc.createElement('div');
  host.id = 'ui-root';
  doc.body.appendChild(host);
  const bus = createBus();
  const wheel = createContextWheel({ bus, state });
  return {
    doc,
    bus,
    wheel,
    restore() {
      wheel.destroy();
      dom.restore();
    },
  };
}

// The real hold path: the wheel opens from tick() while actions.contextWheel is held.
function holdOpen(state, wheel) {
  state.input.actions.contextWheel = true;
  wheel.tick();
}

function drawnRing(doc) {
  const overlay = doc.getElementById('sf-context-wheel');
  assert.ok(overlay, 'the wheel overlay mounted under #ui-root');
  assert.equal(overlay.hidden, false, 'holding Q opened the wheel');
  return [...overlay.querySelectorAll('.sf-cwheel__wedge')];
}

test('row 1: a fitted cloak draws eight wedges — the pylon overflow never reaches the ring', () => {
  const state = flightState();
  // The sim publishes the fitted shroud into the massline2 mirror every flight tick.
  state.massline2 = { cloak: { available: true } };
  const mounted = mountWheel(state);
  try {
    const uncapped = uncappedActions(state);
    assert.equal(uncapped.length, 10, 'free flight with a cloak is ten legal slices');
    assert.equal(uncapped.at(-1), 'deployShieldPylon', 'the pylon is the last, overflow seat');

    holdOpen(state, mounted.wheel);
    const wedges = drawnRing(mounted.doc);
    const drawn = wedges.map((w) => w.dataset.action);
    const expected = contextWheelSlices(state, 0).map((s) => s.action);

    assert.equal(drawn.length, WHEEL_MAX_SLICES, 'the drawn ring is capped at WHEEL_MAX_SLICES');
    assert.ok(drawn.length < uncapped.length, 'the drawn ring is not the uncapped legal list');
    assert.deepEqual(drawn, expected, 'the drawn ring is the helper\'s ring');
    assert.deepEqual(drawn, [
      'cargo', 'cloak', 'countermeasure', 'cycleBomb', 'autoFire',
      'travelBurn', 'cruise', 'deployBeacon',
    ]);
    assert.equal(drawn.at(-1), expected.at(-1), 'the last seat matches the helper\'s last seat');
    assert.ok(!drawn.includes('deployShieldPylon'), 'the pylon stays an overflow seat');
  } finally {
    mounted.restore();
  }
});

test('row 1: a selected world site plus a skim band seats contextual slices first, then caps at eight', () => {
  const state = flightState();
  state.massline2 = { cloak: { available: true } };
  selectWorldSite(state);
  state.planet = { active: true, player: { regionRank: PLANET_REGION_RANK.skim } };
  const mounted = mountWheel(state);
  try {
    const uncapped = uncappedActions(state);
    assert.equal(uncapped.length, 12, 'site beam and scoop join the ten: twelve legal slices');

    holdOpen(state, mounted.wheel);
    const drawn = drawnRing(mounted.doc).map((w) => w.dataset.action);
    const expected = contextWheelSlices(state, 0);
    const expectedActions = expected.map((s) => s.action);

    assert.equal(drawn.length, WHEEL_MAX_SLICES, 'the drawn ring is capped at WHEEL_MAX_SLICES');
    assert.ok(uncapped.length > drawn.length, 'twelve legal, eight drawn');
    assert.deepEqual(drawn, expectedActions, 'the drawn ring is the helper\'s ring');
    assert.deepEqual(drawn, [
      'siteBeam', 'scoop', 'cargo', 'cloak', 'countermeasure',
      'cycleBomb', 'autoFire', 'travelBurn',
    ]);
    // Contextual seats lead the ring in the helper's order: site beam, then skim scoop.
    assert.deepEqual(expected.slice(0, 2).map((s) => s.action), ['siteBeam', 'scoop']);
    assert.equal(expected[0].needsSite, true);
    assert.equal(expected[1].needsBand, true);
    assert.equal(drawn.at(-1), expectedActions.at(-1), 'the last seat matches the helper\'s last seat');
  } finally {
    mounted.restore();
  }
});

test('row 1: a pending Swarm call-in is drawn from the bus signal, and only while it waits', () => {
  const state = flightState();
  state.massline2 = { cloak: { available: true } };
  state.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  const mounted = mountWheel(state);
  try {
    // The wheel subscribes in its constructor; the director's publish is the live signal.
    mounted.bus.emit('swarm:callinQueued', { pending: 1 });
    holdOpen(state, mounted.wheel);
    const drawn = drawnRing(mounted.doc).map((w) => w.dataset.action);
    const expected = contextWheelSlices(state, 1);

    assert.equal(drawn.length, 1, 'one contextual seat is legal in a live Swarm run');
    assert.deepEqual(drawn, expected.map((s) => s.action), 'the drawn ring is the helper\'s ring');
    assert.deepEqual(drawn, ['callIn']);
    assert.equal(expected[0].needsCallin, true);

    // Hold released and pressed again with the charge spent: the ring refuses to open.
    state.input.actions.contextWheel = false;
    mounted.wheel.tick();
    mounted.bus.emit('swarm:callinQueued', { pending: 0 });
    state.input.actions.contextWheel = true;
    mounted.wheel.tick();
    assert.equal(mounted.wheel.isOpen, false, 'no legal seat: the wheel stays shut');
    assert.equal(mounted.doc.querySelectorAll('.sf-cwheel__wedge').length, 0,
      'no wedge is drawn for an empty legal set');
  } finally {
    mounted.restore();
  }
});
