// D-FH2-TIDY-B12 — the Help sheet only teaches pad routes that exist. The context wheel's slices
// are listed once, in src/ui/contextWheel.js (SLICES). A verb with no pad seat that is NOT one of
// those slices must say it is unset, never send a controller player to open a wheel it is not on.
import test from 'node:test';
import assert from 'node:assert/strict';

import { gamepadControlRows, rigStations } from '../src/ui/screens/help.js';
import { SLICES } from '../src/ui/contextWheel.js';
import { GAMEPAD_DEFAULT_BINDINGS, resolveGamepadBindings } from '../src/systems/gamepad.js';

const WHEEL = /context wheel/i;

function padSettings(bindings) {
  const settings = { controls: { gamepad: { enabled: true, deadzone: 0.12, invertY: false } } };
  if (bindings) settings.controls.gamepad.bindings = bindings;
  return settings;
}

function rowFor(rows, label) {
  const row = rows.find(([text]) => text === label);
  assert.ok(row, `the sheet has a "${label}" row`);
  return row;
}

test('a verb with no wheel slice never names the context wheel on the pad sheet', () => {
  const map = resolveGamepadBindings(padSettings({
    contextWheel: ['dDown'], gyreSnare: [], mine: [], scanPulse: [],
  }));
  const rows = gamepadControlRows(map);
  for (const label of ['Gather (hold: gather; release: throw)', 'Mine beam', 'Scanner pulse']) {
    const text = rowFor(rows, label)[2];
    assert.doesNotMatch(text, WHEEL, `${label} is not a wheel slice, so the sheet must not teach the wheel for it`);
    assert.match(text, /not set/i, `${label} is unbound by the player and says so`);
  }
  // The opposite case: a real slice with no pad seat still points at the wheel.
  assert.match(rowFor(rows, 'Deploy nav beacon')[2], WHEEL,
    'Deploy nav beacon is a wheel slice, so an unbound pad row names the wheel');
});

test('exactly the SLICES that have a pad row may name the context wheel', () => {
  const actions = Object.keys(GAMEPAD_DEFAULT_BINDINGS);
  const allBound = Object.fromEntries(actions.map((action) => [action, ['accept']]));
  const baseline = gamepadControlRows(allBound);
  assert.equal(baseline.some(([, , text]) => WHEEL.test(text || '')), false,
    'with every action on a button, no row names the wheel');
  // Unbind one action at a time and see which rows name the wheel. The row order is fixed, so the
  // probe itself identifies the action without a second hand-kept label→action table here.
  const named = new Set();
  for (const action of actions) {
    const probe = gamepadControlRows({ ...allBound, [action]: [] });
    probe.forEach(([label, , text], index) => {
      if (label !== baseline[index][0]) return;
      if (WHEEL.test(text || '')) named.add(action);
    });
  }
  const sheetSlices = [...new Set(SLICES.map((slice) => slice.action))].filter((action) => actions.includes(action));
  assert.deepEqual([...named].sort(), sheetSlices.sort(),
    'the sheet may name the wheel for exactly the wheel slices it has rows for — never a second list');
});

test('the controls rig does not send an unbound non-slice pad verb to the wheel either', () => {
  const state = { settings: padSettings({ mine: [] }) };
  const station = rigStations(state).find((entry) => entry.id === 'mine');
  assert.ok(station, 'the Mine beam station stays on the rig (its keyboard seat is live)');
  assert.doesNotMatch(`${station.pad.main} ${station.pad.alt}`, /wheel/i,
    'Mine beam is not a wheel slice, so its pad cell must not name the wheel');
});
