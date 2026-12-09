// D-FH2-TIDY-B12 — "each new verb is taught the moment you need it" closes through Help.
//
// The first-hour rail deliberately names TOOLS, never keys ("Lines name the tool, never the key
// — bindings are rebindable", hudAttention.js). Help is the at-need answer to "which key is that".
//
// The rule as it now stands:
// - every live flight verb has exactly one keyboard row in Help — whether it carries a key or
//   ships unbound on the context wheel;
// - a verb that ships unbound on the context wheel is taught as the wheel (hold Q), and a remap
//   re-labels the same row — the sheet projects the live bindings, never literals;
// - the Cloak rows follow the fitted shroud (ef07072ebc8): present for a pilot who has one, absent
//   for a pilot who does not, on both the keyboard and the gamepad sheet;
// - every keyed verb has a keyboard remap row and label in Settings.
//
// Fixed seed 4242. Live owners only: input.js bindings, help.js controlSections, settings.js
// remap grid. No goldens, no headed processes.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { DEFAULTS, formatBindingCode, resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { controlSections } from '../src/ui/screens/help.js';
import { REBIND_LABELS, REBINDABLE } from '../src/ui/screens/settings.js';
import { SLICES } from '../src/ui/contextWheel.js';

const SEED = 4242;

// Retired inert compatibility field (input.js VERB_BINDINGS): carries no codes, teaches nothing.
const RETIRED = new Set(['autopursuit']);

function keyboardActions(state) {
  const where = new Map();
  for (const [title, rows] of controlSections(state)) {
    for (const [label, action] of rows) {
      if (!action) continue;
      assert.ok(!where.has(action), `${action} is listed twice (also under ${title})`);
      where.set(action, title);
    }
  }
  return where;
}

function pilotState(fittedCloak) {
  const state = createGameState(SEED);
  state.settings.gameplay.controlScheme = 'pilot';
  // The Cloak row follows the fitted shroud (the Q wheel's own gate): a pilot with one has a key
  // for it, so the completeness law exercises the fitted case.
  if (fittedCloak) state.massline2 = { cloak: { available: true } };
  return state;
}

test('Help lists every live keyboard and wheel verb exactly once (seed 4242)', () => {
  const state = pilotState(true);
  const where = keyboardActions(state);
  // FH1-HELP-SETTINGS-WORDS-1 review: a verb with no key and no wheel seat (the reel keys and Gather
  // by default) gets no row, because a keyboard player cannot use it; it comes back once it has a key.
  // A verb that ships unbound on the wheel IS reachable and must be taught (G18-02), so it counts as
  // live here. Telekinesis is the right-mouse row, keyed by its sentence rather than an action.
  const wheel = new Set(SLICES.map((s) => s.action));
  const live = Object.keys(DEFAULTS.BINDINGS).filter((a) => !RETIRED.has(a) && a !== 'telekinesis'
    && (resolveActionCodes(state, a).length > 0 || wheel.has(a)));
  for (const action of live) {
    assert.ok(where.has(action), `${action} must be listed in Help's keyboard sections`);
  }
  assert.equal(where.get('scanPulse'), 'Flight', 'the scanner verb lives in the Flight band');
  assert.equal(where.get('mine'), 'Flight', 'the mining beam lives in the Flight band');
});

test('the wheel verbs ship unbound and the sheet names the wheel; a remap re-labels', () => {
  const state = pilotState(true);
  const flight = controlSections(state).find(([heading]) => heading === 'Flight');
  assert.ok(flight, 'the Flight section exists');
  const rows = new Map(flight[1].map((row) => [row[1], row]));
  // G18-02: the overflow verbs ship on the held-Q wheel, unbound by default. The sheet names the
  // wheel for them instead of printing a phantom key.
  for (const action of ['siteBeam', 'cruise', 'deployBeacon', 'jettisonLot', 'travelBurn',
    'countermeasure', 'cycleBomb', 'deployShieldPylon', 'scoop', 'autoFire']) {
    const row = rows.get(action);
    assert.ok(row, `${action} has a Flight row`);
    assert.match(String(row[2] || ''), /context wheel/, `${action} names the wheel it lives on`);
  }
  // Live bindings, not literals: a rebind moves the printed key (the ladder renders
  // resolveActionLabel — help.js keyLabel).
  assert.equal(resolveActionCodes(state, 'scanPulse')[0], 'KeyC', 'the scanner has a real key');
  assert.equal(resolveActionCodes(state, 'contextWheel')[0], 'KeyQ', 'the wheel holds the verbs');
  state.settings.controls.bindings = { scanPulse: ['KeyJ'] };
  assert.equal(formatBindingCode(resolveActionCodes(state, 'scanPulse')[0]), 'J');
  assert.equal(resolveActionLabel(state, 'scanPulse'), 'J', 'a remap re-labels the help row');
});

test('the Cloak rows follow the fitted shroud on both sheets', () => {
  const bare = controlSections(pilotState(false));
  const bareFlight = bare.find(([heading]) => heading === 'Flight')[1];
  assert.equal(bareFlight.some(([, action]) => action === 'cloak'), false,
    'no Cloak keyboard row without a fitted cloak');
  const barePad = bare.find(([heading]) => String(heading).startsWith('Gamepad'))[1];
  assert.equal(barePad.some(([label]) => label === 'Cloak'), false,
    'no Cloak gamepad row without a fitted cloak');

  const fitted = pilotState(true);
  const sections = controlSections(fitted);
  const flight = sections.find(([heading]) => heading === 'Flight')[1];
  assert.ok(flight.some(([, action]) => action === 'cloak'), 'the flight sheet lists Cloak for a fitted cloak');
  const pad = sections.find(([heading]) => String(heading).startsWith('Gamepad'))[1];
  assert.ok(pad.some(([label]) => label === 'Cloak'), 'the gamepad sheet lists Cloak for a fitted cloak');
  assert.equal(resolveActionLabel(fitted, 'cloak'), 'V', 'the row shows the live cloak key');
});

test('the scanner moment is answerable: a key and the wheel', () => {
  const state = createGameState(SEED);
  assert.equal(resolveActionLabel(state, 'scanPulse'), 'C', 'the scanner has a real key');
  assert.equal(resolveActionLabel(state, 'contextWheel'), 'Q',
    'the scanner moment is answerable: hold Q for the wheel');
  const flight = controlSections(state).find(([heading]) => heading === 'Flight')[1];
  assert.ok(flight.some(([, action]) => action === 'scanPulse'), 'Help lists the scanner verb');
});

test('every live bound verb has a keyboard remap row and label (the bomb-bay law, generalized)', () => {
  const rebindable = new Set(REBINDABLE);
  for (const [action, codes] of Object.entries(DEFAULTS.BINDINGS)) {
    if (!codes.length) continue; // fire is the mouse; autopursuit is the retired empty field
    assert.ok(rebindable.has(action), `${action} has a keyboard remap row`);
    assert.ok(REBIND_LABELS[action] && REBIND_LABELS[action].length > 0, `${action} has a remap label`);
  }
});
