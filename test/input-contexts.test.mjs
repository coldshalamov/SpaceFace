import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMBAT_ACTIONS,
  FLIGHT_ACTIONS,
  LOW_HULL_FRACTION,
  MAP_CONTEXT_SCREEN_IDS,
  contextActionAllowed,
  contextHelpRows,
  contextStockBindings,
  contextUiAllowed,
  inputContextFor,
  isCombatContext,
  isLowHull,
  topScreenId,
} from '../src/data/inputContexts.js';
import {
  SWARM_FLIGHT_ACTIONS,
  swarmFlightActionAllowed,
} from '../src/data/swarmControls.js';
import { resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { openGalaxyMap } from '../src/ui/mapAuthority.js';
import { chartScreen } from '../src/ui/chart/chartScreen.js';
import { contextWheelSlices } from '../src/ui/contextWheel.js';
import { controlSections, rigStations } from '../src/ui/screens/help.js';

const player = (extra = {}) => ({ id: 1, team: 0, hull: 100, hullMax: 100, ...extra });
const enemy = (extra = {}) => ({ id: 2, team: 1, alive: true, ...extra });

function state(over = {}) {
  return {
    mode: 'flight',
    playerId: 1,
    run: null,
    ui: {},
    settings: { gameplay: { controlScheme: 'pilot' }, controls: {} },
    player: { targetId: null },
    entities: { get: (id) => (id === 1 ? player() : id === 2 ? enemy() : null) },
    ...over,
  };
}

function lowHullState(over = {}) {
  return state({
    entities: { get: (id) => (id === 1 ? player({ hull: 10, hullMax: 100 }) : id === 2 ? enemy() : null) },
    ...over,
  });
}

test('the five contexts resolve from where the player is', () => {
  assert.equal(inputContextFor(state()), 'flight');
  assert.equal(inputContextFor(state({ mode: 'station' })), 'station');
  assert.equal(inputContextFor(state({ ui: { docked: true } })), 'station');
  assert.equal(inputContextFor(state({ ui: { mapOpen: true } })), 'map');
  assert.equal(inputContextFor(state({ player: { targetId: 2 } })), 'combat');
  assert.equal(inputContextFor(state({
    run: { kind: 'survival', phase: 'active', ruleset: 'swarm' },
  })), 'swarm');
});

test('X5 #8: the map wins over the station it is opened on top of', () => {
  const dockedWithChart = state({ ui: { docked: true, mapOpen: true } });
  assert.equal(inputContextFor(dockedWithChart), 'map');
  assert.equal(inputContextFor(state({ mode: 'station', ui: { mapOpen: true } })), 'map');
});

test('X5 #7: the live screen stack resolves the map context (the chart is the one map)', () => {
  assert.deepEqual([...MAP_CONTEXT_SCREEN_IDS], ['galaxyMap']);
  const stackState = state({ ui: { screenStack: ['station', 'galaxyMap'] } });
  assert.equal(topScreenId(stackState), 'galaxyMap');
  assert.equal(inputContextFor(stackState), 'map');
  // A non-map modal over flight keeps the flight context: the lifecycle owns modal freeze.
  assert.equal(inputContextFor(state({ ui: { screenStack: ['station'] } })), 'flight');
  assert.equal(inputContextFor(state({ ui: { screenStack: [] } })), 'flight');
  // objects with an id are accepted too
  assert.equal(topScreenId(state({ ui: { screenStack: [{ id: 'galaxyMap' }] } })), 'galaxyMap');
});

test('X5 #7 live route: the real map opener writes the latch and the map owner clears it', () => {
  const st = state();
  const bus = { emit() {} };
  assert.equal(openGalaxyMap({ state: st, bus }, { focus: 'galaxy', source: 'keyboard' }), true);
  assert.equal(st.ui.mapOpen, true, 'openGalaxyMap must set ui.mapOpen');
  assert.equal(inputContextFor(st), 'map', 'the opened map resolves Map from live state');
  // The screen manager calls onHide when the map pops; the map owner owns the clear.
  chartScreen._ctx = { state: st, bus };
  chartScreen.onHide();
  assert.equal(st.ui.mapOpen, false, 'map hide must clear ui.mapOpen');
  assert.equal(inputContextFor(st), 'flight');
});

test('a low hull is a combat context even with no target', () => {
  const st = lowHullState();
  assert.equal(isLowHull(st), true);
  assert.equal(isCombatContext(st), true);
  assert.equal(inputContextFor(st), 'combat');
  assert.equal(LOW_HULL_FRACTION, 0.25);
});

test('flight admits every flight verb; combat admits the fight set plus the low-hull flee', () => {
  const flight = state();
  for (const action of FLIGHT_ACTIONS) {
    assert.equal(contextActionAllowed(flight, action), true, action);
  }
  const combat = state({ player: { targetId: 2 } });
  for (const action of COMBAT_ACTIONS) {
    assert.equal(contextActionAllowed(combat, action), true, action);
  }
  for (const action of ['travelBurn', 'cruise', 'autoFire', 'siteBeam', 'deployBeacon', 'scanPulse']) {
    if (COMBAT_ACTIONS.includes(action)) continue;
    assert.equal(contextActionAllowed(combat, action), false, action);
  }
  // X5 #10: a targeted fight is not a low hull, so the long burn stays the fight's hostage.
  assert.equal(contextActionAllowed(combat, 'travelBurn'), false);
  // ... but a pilot under the line can always run.
  const wounded = lowHullState({ player: { targetId: 2 } });
  assert.equal(contextActionAllowed(wounded, 'travelBurn'), true, 'low-hull flee');
  assert.equal(contextActionAllowed(wounded, 'cruise'), false, 'the flee is one verb, not the flight set');
});

test('HUNT-FIX-LOCAL-1: a fight admits Auto-Aim and the wheel still seats it', () => {
  // Auto-Aim's own lock is what makes the combat context, so a fight that refuses it is the one
  // place the pilot cannot switch the stick off (and cannot switch it on mid-fight).
  const combat = state({ player: { targetId: 2 } });
  assert.equal(inputContextFor(combat), 'combat');
  assert.equal(contextActionAllowed(combat, 'autoFire'), true, 'a locked fight admits Auto-Aim');
  const slices = contextWheelSlices(combat).map((slice) => slice.action);
  assert.ok(slices.includes('autoFire'), `the Auto-Aim slice is reachable in combat: ${slices.join(',')}`);
});

test('station and map have no flight verbs', () => {
  for (const st of [state({ mode: 'station' }), state({ ui: { mapOpen: true } })]) {
    for (const action of FLIGHT_ACTIONS) {
      assert.equal(contextActionAllowed(st, action), false, action);
    }
  }
  // The station's E is the UI's undock, not a flight verb.
  const station = state({ mode: 'station' });
  assert.equal(contextActionAllowed(station, 'undock'), false);
  assert.equal(contextUiAllowed(station, 'undock'), true, 'the station card teaches E Undock');
});

test('Swarm admits the shared camera switch alongside the arcade actions', () => {
  const st = state({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });
  for (const action of FLIGHT_ACTIONS) {
    assert.equal(
      contextActionAllowed(st, action),
      swarmFlightActionAllowed(st, action),
      action,
    );
  }
  assert.equal(contextActionAllowed(st, 'steeringView'), true);
  for (const action of SWARM_FLIGHT_ACTIONS) {
    assert.equal(contextActionAllowed(st, action), true, action);
  }
  assert.equal(contextActionAllowed(st, 'travelBurn'), false);
  assert.equal(contextActionAllowed(st, 'cloak'), false);
});

test('stock bindings are Swarm-only; rebinds are consulted before them in input.js', () => {
  const swarm = state({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });
  assert.deepEqual(contextStockBindings(swarm)?.tether, ['KeyF']);
  assert.deepEqual(contextStockBindings(swarm)?.boost, ['ShiftLeft', 'ShiftRight']);
  assert.equal(contextStockBindings(state()), null);
});

test('a selected hostile or low hull keeps the advertised chart controls available', () => {
  const combat = state({ player: { targetId: 2 } });
  for (const current of [combat, lowHullState()]) {
    assert.equal(inputContextFor(current), 'combat');
    for (const action of ['map', 'localmap', 'starmap', 'pause', 'help', 'missionLog', 'cargo', 'comms', 'find']) {
      assert.equal(contextUiAllowed(current, action), true, action);
    }
    for (const action of ['techTree', 'codex', 'fleetCommand', 'claimBase', 'drill', 'ship']) {
      assert.equal(contextUiAllowed(current, action), false, action);
    }
  }
  // Out of the fight every instrument stays reachable; station and map screens keep their verbs.
  for (const st of [state(), state({ mode: 'station' }), state({ ui: { mapOpen: true } })]) {
    for (const action of ['pause', 'help', 'map', 'techTree', 'codex', 'missionLog', 'cargo', 'comms', 'undock']) {
      assert.equal(contextUiAllowed(st, action), true, action);
    }
  }
  assert.equal(contextUiAllowed(combat, 'not-a-verb'), false);
});

test('X5 P0: labels stay live in every context — the sheet never blanks a real verb', () => {
  const contexts = [
    state(),
    state({ player: { targetId: 2 } }),
    lowHullState(),
    state({ mode: 'station' }),
    state({ ui: { mapOpen: true } }),
  ];
  for (const st of contexts) {
    const ctx = inputContextFor(st);
    // G18-02: the taught seats keep a live label in every context — movement, Shift boost
    // and the held wheel key. Overflow verbs ship unbound and read as blank here BY DESIGN
    // (the sheet names the wheel for them, see keyLabel's wheel fallback).
    for (const action of ['forward', 'reverse', 'boost', 'contextWheel']) {
      const label = resolveActionLabel(st, action);
      assert.ok(label.length > 0, `${ctx}: ${action} label is blank`);
      assert.ok(resolveActionCodes(st, action).length > 0, `${ctx}: ${action} codes are empty`);
    }
    for (const action of ['travelBurn', 'cruise']) {
      assert.equal(resolveActionLabel(st, action), '', `${ctx}: ${action} is a wheel slice — no key label`);
    }
    // R17 (a289310ab0): X is the dedicated full-stop key in every scheme — brake is a real key
    // seat, so its label must stay live in every context like the rest of the taught set.
    assert.equal(resolveActionLabel(st, 'brake'), 'X', `${ctx}: brake is the X full-stop key`);
    // Fire is the left mouse button and the Line the right: no KeyboardEvent code, never blank.
    assert.equal(resolveActionLabel(st, 'fire'), 'LMB');
    assert.equal(resolveActionLabel(st, 'tether'), 'F');
  }
});

test('X5 #5: every context has a short Help card, and the card is derived from live keys', () => {
  const states = [
    state(),
    state({ player: { targetId: 2 } }),
    lowHullState(),
    state({ mode: 'station' }),
    state({ ui: { mapOpen: true } }),
    state({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } }),
  ];
  for (const st of states) {
    const rows = contextHelpRows(st, (action) => resolveActionLabel(st, action, { sep: ' ' }));
    // G18-02 added the Wheel row to the flight/combat cards — one line teaches every slice.
    // Swarm has one sheet including the camera controls and separate thrust, turn and brake rows,
    // plus the roll.
    const cap = inputContextFor(st) === 'swarm' ? 17 : 11;
    assert.ok(rows.length > 0 && rows.length <= cap, `${inputContextFor(st)} rows ${rows.length} (cap ${cap})`);
    for (const row of rows) {
      assert.equal(row.length, 2);
      assert.ok(String(row[0]).length > 0 && String(row[1]).length > 0);
    }
  }
  // The fight card teaches the target keys and hides the flee until the hull is low.
  const combat = state({ player: { targetId: 2 } });
  const combatCard = contextHelpRows(combat, (a) => resolveActionLabel(combat, a));
  assert.ok(combatCard.some(([keys, verb]) => /Tab/.test(keys) && /Target/.test(verb)), 'Tab target row');
  assert.ok(combatCard.some(([keys]) => /Backspace/.test(keys)), 'Backspace clear row');
  assert.ok(!combatCard.some(([, verb]) => /Flee/.test(verb)), 'no flee while healthy');
  const wounded = lowHullState({ player: { targetId: 2 } });
  // G18-02: travel burn ships unbound (it is a wheel slice), so the card resolver names the
  // wheel for it — the same fallback the Help screen passes (help.js wheelKey).
  assert.ok(contextHelpRows(wounded, (a) => resolveActionLabel(wounded, a) || 'Q wheel')
    .some(([keys, verb]) => /Flee/.test(verb) && /wheel/i.test(keys)), 'flee row names the wheel');
});

test('both live Help sheets teach the wheel (zoom, or the winch when roped) and the view toggle', () => {
  const swarm = state({ run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } });
  for (const st of [state(), swarm]) {
    const rows = controlSections(st).flatMap(([, list]) => list);
    assert.ok(rows.some(([verb, , keys]) => /zoom.*roped.*reels/i.test(verb)
      && /wheel.*pinch/i.test(keys)));
    const toggles = rows.filter(([verb]) => verb === 'Chase / overhead camera').map(([, , keys]) => keys);
    assert.ok(toggles.join(' ').includes('\\') && toggles.join(' ').includes('R3'));
  }
  swarm.settings.controls = { bindings: { brake: ['KeyJ'] }, gamepad: { bindings: { steeringView: ['l1+home'] } } };
  const rows = controlSections(swarm)[0][1];
  assert.deepEqual(rows.slice(0, 3), [
    ['Thrust', null, 'W S'], ['Turn', null, 'A D'], ['Brake / full stop', null, 'J'],
  ]);
  assert.equal(rows.find(([verb]) => verb === 'Chase / overhead camera')[2], 'Wheel click / \\ / LB + Home');
});

test('chase Help and diagram follow the chosen view and remaps, while races keep throttle', () => {
  const st = state({ camera: { zoomView: 'racing' } });
  st.settings.controls.bindings = { forward: ['KeyI'], reverse: ['KeyK'], yawLeft: ['KeyJ'], yawRight: ['KeyL'] };
  const flight = () => new Map(controlSections(st)[0][1].map(([label, action]) => [action, label]));
  assert.match(flight().get('forward'), /Pitch down/);
  assert.match(flight().get('reverse'), /Pitch up/);
  assert.match(flight().get('breakRoll'), /Evasive roll/);
  const bank = rigStations(st).find(s => s.action === 'yawLeft');
  assert.equal(bank.verb, 'Bank left');
  assert.equal(bank.kb.main, 'J');
  st.missions = { active: [{ type: 'race', status: 'active' }] };
  assert.equal(flight().get('forward'), 'Throttle forward');
  st.missions.active = [];
  st.run = { kind: 'survival', phase: 'active', ruleset: 'swarm' };
  const rows = controlSections(st)[0][1];
  assert.deepEqual(rows.slice(0, 2), [
    ['Pitch down · pitch up', null, 'I K'], ['Bank left · bank right', null, 'J L'],
  ]);
  assert.ok(rows.some(([verb, , keys]) => /push to dive/.test(verb) && keys === 'Left stick'));
  assert.match(rows.find(([verb]) => verb.startsWith('Boost: tap to kick'))[2], /Shift.*L3/);
  assert.match(rows.find(([verb]) => verb.startsWith('Evasive roll'))[2], /Space/);
});

test('X5 #5: a saved rebind moves the Help card', () => {
  const rebound = state({
    settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: { forward: ['KeyI'] } } },
  });
  const rows = contextHelpRows(rebound, (action) => resolveActionLabel(rebound, action, { sep: '' }));
  const move = rows.find(([, verb]) => verb === 'Move');
  assert.ok(move, 'Move row present');
  assert.match(move[0], /I/, `Move row reads ${move[0]}`);
  assert.doesNotMatch(move[0], /W/, `Move row still teaches W: ${move[0]}`);
});

test('without a resolver the card prints action ids, never blanks', () => {
  const rows = contextHelpRows(state());
  const move = rows.find(([, verb]) => verb === 'Move');
  assert.ok(move);
  // The Move row is thrust and turn (WASD); the sideways slide has its own < > keys and is taught
  // on the Help sheet's lateral thruster rows, so it does not crowd the Move row.
  assert.equal(move[0], 'forward yawLeft reverse yawRight');
});
