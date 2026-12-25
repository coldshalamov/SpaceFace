import assert from 'node:assert/strict';
import test from 'node:test';

import { input, TAUGHT_FLIGHT_ACTIONS } from '../src/systems/input.js';
import { flightBindingTable, resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { shouldNeutralizeFlightInput } from '../src/data/inputCapturePredicates.js';
import { BINDINGS } from '../src/ui/bindings.js';
import { resolveDrillControlMap } from '../src/ui/screens/drill.js';
import { controlPrompt, setPromptScheme } from '../src/ui/controlPrompts.js';
import { readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { POWER_SLOT } from '../src/ui/powerRail.js';

function pilotState(bindings = null) {
  return {
    mode: 'flight',
    playerId: 1,
    ui: { screenStack: [] },
    input: { blocked: false, actions: {}, pointerScreen: { x: 0, y: 0, active: false } },
    settings: {
      gameplay: { controlScheme: 'pilot' },
      controls: { bindings },
    },
  };
}

test('every taught PILOT action labels a bound key, and that key produces the action', () => {
  const state = pilotState();
  const host = Object.create(input);
  for (const action of TAUGHT_FLIGHT_ACTIONS) {
    const codes = resolveActionCodes(state, action);
    const label = resolveActionLabel(state, action);
    if (action === 'fire') {
      assert.equal(label, 'LMB', 'empty fire binding is the left mouse button');
      continue;
    }
    if (!codes.length) {
      // G18-02: a wheel slice — no key seat by default, but still taught (the wheel row)
      // and rebindable. A blank code list is the contract, not a missing key.
      assert.equal(label, '', `${action} ships unbound — it lives on the context wheel`);
      continue;
    }
    assert.ok(label.length > 0, `${action} must print a label`);
    host._keys = Object.create(null);
    host._keys[codes[0]] = true;
    assert.equal(host._held(state, action), true, `${label} must produce ${action}`);
  }
  assert.equal(resolveActionLabel(state, 'tether'), 'F', 'the Line is F');
  assert.equal(resolveActionLabel(state, 'telekinesis'), 'RMB', 'right mouse is telekinesis');
  // The taught table itself: WASD, Shift boost, F tether, the held wheel key, the five powers.
  for (const action of ['forward', 'reverse', 'yawLeft', 'yawRight', 'boost', 'tether', 'contextWheel',
    'pull', 'shove', 'pin', 'bomb', 'rig']) {
    assert.ok(resolveActionCodes(state, action).length > 0, `${action} keeps a real key seat`);
  }
});

test('sampling respects in-place changes to legacy power seats and the current input context', () => {
  const codes = ['Digit2'];
  const state = pilotState({ deployWell: codes });
  const host = Object.create(input);
  host._keys = { Digit2: true };
  host._sampleBindings = flightBindingTable(state);
  assert.equal(host._held(state, 'pull'), true);
  assert.equal(host._held(state, 'shove'), false);
  codes[0] = 'KeyW';
  host._sampleBindings = flightBindingTable(state);
  assert.equal(host._held(state, 'shove'), true);
  host._keys = { KeyW: true };
  assert.equal(host._held(state, 'forward'), false);
  assert.equal(host._held(state, 'pull'), true);
  state.ui.mapOpen = true;
  assert.equal(host._held(state, 'pull'), false);
});

test('a remap re-labels HUD, rover, and prompts, and the new key is the one that fires', () => {
  const state = pilotState();
  const before = resolveActionLabel(state, 'forward');
  assert.match(before, /^W\//);

  state.settings.controls.bindings = { forward: ['KeyY'] };
  assert.equal(resolveActionLabel(state, 'forward'), 'Y');

  const host = Object.create(input);
  host._keys = { KeyY: true };
  assert.equal(host._held(state, 'forward'), true);
  host._keys = { KeyW: true };
  assert.equal(host._held(state, 'forward'), false, 'the old W binding must not still fly after remap');

  const rover = resolveDrillControlMap(state);
  assert.ok(rover.up.includes('KeyY'), 'rover movement follows the remapped forward key');
  assert.match(rover.movementLabel, /\bY\b/);

  setPromptScheme('pilot');
  const prompt = controlPrompt('firstFlight', 'kbm', state);
  assert.match(prompt, /\bY thrusts\b/, 'onboarding copy follows the remapped forward key');
  assert.doesNotMatch(prompt, /^W thrusts/);
  const tutorial = controlPrompt('tutorialFlight', 'kbm', state);
  assert.match(tutorial, /\bY thrusts\b/);
  assert.doesNotMatch(tutorial, /\bUp\b/, 'a missing second bind must not invent an Up key');
});

test('focus loss and a flight→rover→flight handoff keep the same labelled keys', () => {
  const state = pilotState({ forward: ['KeyY'] });
  assert.equal(shouldNeutralizeFlightInput(state, false), false);

  state.input.blocked = true;
  assert.equal(shouldNeutralizeFlightInput(state, false), true, 'a blocked input fence drops flight keys');
  state.input.blocked = false;

  state.ui = { screenStack: ['drill'] };
  assert.equal(shouldNeutralizeFlightInput(state, false), true, 'rover overlay fences flight');
  const rover = resolveDrillControlMap(state);
  assert.equal(resolveActionLabel(state, 'forward'), 'Y');
  assert.ok(rover.up.includes('KeyY'), 'the rover still names the remapped key');

  state.ui = { screenStack: [] };
  assert.equal(shouldNeutralizeFlightInput(state, false), false, 'leaving the rover restores flight');
  assert.equal(resolveActionLabel(state, 'forward'), 'Y');
});

test('interface keys stay on the UI registry and do not drift from README-facing labels', () => {
  assert.equal(BINDINGS.dock.label, 'E');
  assert.equal(BINDINGS.localmap.label, 'M');
  assert.equal(BINDINGS.starmap.label, 'N');
  assert.equal(BINDINGS.codex.label, 'K');
  assert.equal(BINDINGS.missionLog.label, 'J');
});

// Owner ruling 2026-12-13: the Rope key only latches and lets go. The reveal names the let-go
// key and the two reel keys, and drops a reel key the pilot emptied. Nothing on the Line orbits, pumps or throws.
test('active ORRERY line controls name the Line key (never RMB) as the let-go key, teach the reel and omit unbound reel keys', () => {
  const state = pilotState({ forward: ['KeyI'], reverse: ['KeyK'], yawLeft: ['KeyJ'], yawRight: [], boost: ['ShiftLeft'] });
  state.player = { cargo: { items: {} }, tether: { active: true } };
  state.entities = new Map();
  const line = readOrdnanceModel(state, null)[String(POWER_SLOT.line)];
  assert.equal(line.key, 'F', 'the rail reads the binding table: the Line is F, right mouse is telekinesis');
  assert.match(line.tip, /\nPress F again to let go · ROLL THE WHEEL TO REEL · \[ REEL IN · \] PAY OUT$/);
  assert.doesNotMatch(line.tip, /Hold|ORBIT|PUMP|Space|SHIFT|KeyI/);

  Object.assign(state.settings.controls.bindings, { reelIn: [], reelOut: [] });
  assert.match(readOrdnanceModel(state, null)[String(POWER_SLOT.line)].tip, /\nPress F again to let go · ROLL THE WHEEL TO REEL$/);

  state.settings.controls.bindings.tether = ['KeyG'];
  const remapped = readOrdnanceModel(state, null)[String(POWER_SLOT.line)];
  assert.equal(remapped.key, 'G', 'a rebound Line key moves the rail label');
  assert.match(remapped.tip, /Press G again to let go/);

  // R17: "No prompt prints a blank or the word unbound" — the Line keeps right mouse when its
  // keyboard seat is cleared.
  state.settings.controls.bindings.tether = [];
  assert.equal(resolveActionLabel(state, 'tether', { empty: 'unbound' }), 'unbound',
    'an unbound Line key reads as unbound: right mouse is telekinesis and never the Line');
  state.settings.controls.bindings.tether = ['KeyG'];

  const host = Object.create(input);
  host._keys = { KeyI: true };
  assert.equal(host._held(state, 'forward'), true);
  host._keys = { KeyW: true };
  assert.equal(host._held(state, 'forward'), false);
});
