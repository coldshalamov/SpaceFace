// G15 — the flight help names the keys the player actually has for the verbs
// that were missing from the keyboard list: travel burn and charge detonate.

import test from 'node:test';
import assert from 'node:assert/strict';

import { controlSections } from '../src/ui/screens/help.js';
import { DEFAULTS } from '../src/data/inputBindingLabels.js';

test('flight help lists travel burn and the five powers from the live binding map', () => {
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  const flight = controlSections(state)
    .find((section) => section[0] === 'Flight');
  assert.ok(flight, 'flight section exists');
  const rows = new Map(flight[1].map((row) => [row[1], row[0]]));
  assert.equal(rows.get('travelBurn'), 'Travel burn (hold a long burn)');
  // The five powers (owner 2026-10-22) replaced the eight overlapping ordnance/field verbs; the
  // detonate and the charge throw now live inside SHOVE and BOMB, and the sheet says so.
  assert.match(rows.get('shove'), /sets? off every armed charge and bomb/);
  assert.match(rows.get('bomb'), /sticky charge/);
  for (const power of ['pull', 'shove', 'pin', 'bomb', 'rig']) assert.ok(rows.has(power), `${power} has a row`);
  for (const gone of ['chargeDetonate', 'chargeThrow', 'dropBomb', 'deployWell', 'deployRepulsor', 'deployMassSeed', 'toggleClearingCone', 'toggleSkimCollector']) {
    assert.equal(rows.has(gone), false, `${gone} is no longer its own row`);
  }
  // G18-02: the wheel teaches the overflow verbs — they ship unbound, and the sheet says
  // where they live rather than printing an em-dash.
  assert.ok(rows.has('contextWheel'), 'the wheel itself has a row');
  const travelRow = flight[1].find((row) => row[1] === 'travelBurn');
  assert.match(String(travelRow[2] || ''), /context wheel/, 'travel burn names the wheel');
  const brakeRow = flight[1].find((row) => row[1] === 'brake');
  // Tests follow a289310ab0: S and X brake. A bound brake names X at paint time;
  // the context-wheel note is only for verbs that ship with no key.
  assert.ok(brakeRow, 'brake has a flight row');
  assert.equal(brakeRow[2], undefined, 'the bound brake row does not carry a context-wheel note');
  assert.deepEqual(DEFAULTS.BINDINGS.brake, ['KeyX'], 'X is full stop');
  assert.deepEqual(DEFAULTS.BINDINGS.travelBurn, [], 'travel burn ships on the wheel');
  assert.deepEqual(DEFAULTS.BINDINGS.shove, ['Digit2'], 'the SHOVE hotbar seat is a real binding');
});

// FH1-HELP-SETTINGS-WORDS-1 review: no row a keyboard player cannot use, Tab taught once, one name per verb.
test('the flight sheet drops keyless reel rows, teaches Tab once and never says ordnance', () => {
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  const sections = controlSections(state);
  const flight = sections.find((section) => section[0] === 'Flight')[1];
  const actions = flight.map((row) => row[1]);
  for (const action of ['reelIn', 'reelOut', 'gyreSnare']) {
    assert.equal(actions.includes(action), false, `${action} ships with no key and no wheel seat: no dead row`);
  }
  const powers = actions.filter((a) => ['pull', 'shove', 'pin', 'bomb', 'rig'].includes(a));
  const first = actions.indexOf('pull');
  assert.deepEqual(actions.slice(first, first + 5), ['pull', 'shove', 'pin', 'bomb', 'rig'], 'the five powers read as one block');
  assert.equal(powers.length, 5);
  const all = sections.flatMap(([, rows]) => rows);
  assert.equal(all.filter((row) => /Tab/.test(String(row[2] || ''))).length, 1, 'Tab / Shift-Tab is taught once');
  assert.equal(all.some((row) => row[0] === 'Cycle combat lock'), false);
  assert.doesNotMatch(all.map((row) => row[0]).join(' | '), /ordnance/i, 'one name per verb: no "ordnance" on Help');
  state.settings.controls.bindings = { reelIn: ['BracketLeft'], reelOut: ['BracketRight'] };
  const bound = controlSections(state).find((section) => section[0] === 'Flight')[1].map((row) => row[1]);
  assert.ok(bound.includes('reelIn') && bound.includes('reelOut'), 'a bound reel key brings its row back');
  // A and D steer; the lateral thrusters keep a direct key of their own (the < > pair), so both
  // schemes teach them, and a pilot who unbinds them gets no keyless row (fh2-x-phone-verbs).
  for (const scheme of ['pilot', 'classic']) {
    const st = { settings: { controls: {}, gameplay: { controlScheme: scheme } }, mode: 'flight', ui: {} };
    const rows = controlSections(st).find((section) => section[0] === 'Flight')[1];
    const keyOf = (action) => rows.find((row) => row[1] === action);
    assert.ok(keyOf('strafeLeft') && keyOf('strafeRight'), `${scheme}: the lateral thruster rows are taught`);
    st.settings.controls.bindings = { strafeLeft: [], strafeRight: [] };
    const unbound = controlSections(st).find((section) => section[0] === 'Flight')[1].map((row) => row[1]);
    assert.equal(unbound.includes('strafeLeft') || unbound.includes('strafeRight'), false, `${scheme}: no keyless strafe rows`);
  }
});

// TIDY9-HELP-CLOAK: the Q wheel seats its Cloak slice only for a pilot with a fitted cloak
// (10fa04f01fb), so the Help sheet must not teach the verb to a pilot who has none.
test('an unfitted pilot sees no Cloak row on the flight or gamepad sheet', () => {
  const state = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  const sections = controlSections(state);
  const flight = sections.find((section) => section[0] === 'Flight')[1];
  assert.equal(flight.some((row) => row[1] === 'cloak'), false, 'no Cloak verb row without a fitted cloak');
  const pad = sections.find((section) => section[0] === 'Gamepad (Xbox / PlayStation)')[1];
  assert.equal(pad.some((row) => row[0] === 'Cloak'), false, 'no Cloak gamepad row without a fitted cloak');
});

test('a fitted cloak brings exactly the Cloak rows back on both sheets', () => {
  const base = { settings: { controls: {}, gameplay: {} }, mode: 'flight', ui: {} };
  const fitted = { ...base, massline2: { cloak: { available: true } } };
  const sections = controlSections(fitted);
  const flight = sections.find((section) => section[0] === 'Flight')[1];
  const cloakRow = flight.find((row) => row[1] === 'cloak');
  assert.ok(cloakRow, 'the flight sheet lists the Cloak verb for a fitted cloak');
  assert.equal(cloakRow[0], 'Cloak toggle');
  const pad = sections.find((section) => section[0] === 'Gamepad (Xbox / PlayStation)')[1];
  assert.ok(pad.some((row) => row[0] === 'Cloak'), 'the gamepad sheet lists Cloak for a fitted cloak');
  // The gate affects exactly the cloak rows: remove them from both sheets and the fitted pilot's
  // Help is identical to the unfitted pilot's, so no other verb changed with it.
  const withoutCloak = (list) => list.map(([heading, rows]) => [heading, rows.filter((row) =>
    !(heading === 'Flight' && row[1] === 'cloak') && !(heading.startsWith('Gamepad') && row[0] === 'Cloak'))]);
  assert.deepEqual(withoutCloak(sections), withoutCloak(controlSections(base)));
});

test('a cloak fitted at a station shows its row before the next flight tick', () => {
  // The sim refreshes the cloak runtime only on a flight tick and a station freezes the sim, so
  // the runtime flag is still false at Outfitting. The sheet reads the fittings so the pilot who
  // just bought the cloak finds its verb on the same visit.
  const docked = (fittings) => ({
    settings: { controls: {}, gameplay: {} }, mode: 'station', ui: {},
    player: { activeShipIndex: 0, ownedShips: [{ fittings }] },
  });
  const fitted = controlSections(docked(['mod_cloak_mk1']));
  const flight = fitted.find((section) => section[0] === 'Flight')[1];
  assert.ok(flight.some((row) => row[1] === 'cloak'), 'a docked first fit teaches the Cloak verb');
  const pad = fitted.find((section) => section[0] === 'Gamepad (Xbox / PlayStation)')[1];
  assert.ok(pad.some((row) => row[0] === 'Cloak'), 'the gamepad sheet names it too');
  const bare = controlSections(docked([]));
  assert.equal(bare.find((section) => section[0] === 'Flight')[1].some((row) => row[1] === 'cloak'), false,
    'an unfitted docked pilot still sees no Cloak row');
});
