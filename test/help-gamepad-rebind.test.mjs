// INF-059 — rebinding updates the game's own instructions. The Help screen's Controls tab read
// the LIVE keyboard bindings, but its gamepad section printed the stock button names as
// literals: after a pad remap (Settings → Controls, PQ-164.01) the dock chip re-labeled while
// the help kept teaching 'Fire: RT / R2'. The section is now a projection of the resolved pad
// map. These tests pin the stock table byte-for-byte, the remap re-label, the honest unbound
// row, and the screen wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { gamepadControlRows } from '../src/ui/screens/help.js';
import { resolveGamepadBindings, GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';

function padState(custom) {
  const settings = { controls: { gamepad: { enabled: true, deadzone: 0.12, invertY: false } } };
  if (custom) settings.controls.gamepad.bindings = custom;
  return { settings };
}

test('a stock (or missing) pad map keeps the authored dual-naming table byte for byte', () => {
  const stock = gamepadControlRows(null);
  assert.equal(new Set(stock.map(([label]) => label)).size, stock.length, 'each taught control has one row');
  assert.deepEqual(stock.find(([label]) => label === 'Chase / overhead camera'),
    ['Chase / overhead camera', null, 'R3']);
  assert.deepEqual(stock[2], ['Hold to fire', null, 'RT / R2']);
  // CONTROLLER-1: RT fire, LT the Line, RB rolls, L3 boost, D-pad right brakes, the five powers in rank order
  // (A Pull, B Shove, X Pin, Y Bomb, LB Plow), D-pad up interact, View map, hold-D-pad-down
  // the one context wheel, hold-LB the chord layer. Overflow verbs are wheel slices.
  assert.deepEqual(stock[3], ['Mine beam', null, 'D-Pad Left']);
  assert.deepEqual(stock[4], ['Boost', null, 'L3']);
  assert.deepEqual(stock[5], ['Context wheel (hold: aim a slice, release to choose)', null, 'hold D-Pad Down']);
  assert.deepEqual(stock[6], ['Brake / full stop', null, 'D-Pad Right']);
  assert.deepEqual(stock[7], ['Shove: blasts things back', null, 'B / ○']);
  assert.deepEqual(stock[8], ['Accept / confirm', null, 'A / Cross']);
  assert.deepEqual(stock[9], ['Rope', null, 'LT / L2']);
  assert.deepEqual(stock[11], ['Bomb (press again to detonate)', null, 'Y / △']);
  assert.deepEqual(stock[13], ['Target enemy (Tab)', null, 'LB / L1 + R3']);
  assert.deepEqual(stock[14], ['Open chart', null, 'View / Select']);
  assert.deepEqual(stock[18], ['Dock / activate', null, 'D-Pad Up (when prompted)']);
  assert.deepEqual(stock[19], ['Cancel / back', null, 'B / ○']);
  assert.deepEqual(stock[20], ['Station tab: previous', null, 'LB / L1']);
  assert.deepEqual(stock[21], ['Station tab: next', null, 'RB / R1']);
  assert.deepEqual(stock[22], ['Travel burn', null, 'hold D-Pad Down — context wheel']);
  assert.deepEqual(stock[23], ['Auto-target', null, 'LB / L1 + D-Pad Up']);
  assert.deepEqual(stock[27], ['Pin (anchor)', null, 'X / □']);
  assert.deepEqual(stock[28], ['Pull (gravity well)', null, 'A / Cross']);
  assert.deepEqual(stock[29], ['Plow (clearing wedge)', null, 'LB / L1 + X / □']);
  assert.deepEqual(stock[33], ['Cargo bag (open / close)', null, 'hold D-Pad Down — context wheel']);
  const taught = [
    ['fire', 'Hold to fire'], ['mine', 'Mine beam'], ['boost', 'Boost'], ['contextWheel', 'Context wheel (hold: aim a slice, release to choose)'],
    ['brake', 'Brake / full stop'],
    ['shove', 'Shove: blasts things back'], ['accept', 'Accept / confirm'], ['massline', 'Rope'],
    ['countermeasure', 'Countermeasure'], ['bomb', 'Bomb (press again to detonate)'], ['cycleBomb', 'Cycle bombs'],
    ['cycleTarget', 'Target enemy (Tab)'], ['map', 'Open chart'], ['codex', 'Open codex'],
    ['pause', 'Pause'], ['dock', 'Dock / activate'], ['cancel', 'Cancel / back'],
    ['tabPrev', 'Station tab: previous'], ['tabNext', 'Station tab: next'], ['travelBurn', 'Travel burn'],
    ['autoTarget', 'Auto-target'],
    ['scanPulse', 'Scanner pulse'], ['pin', 'Pin (anchor)'],
    ['pull', 'Pull (gravity well)'], ['rig', 'Plow (clearing wedge)'],
    ['siteBeam', 'World Site beam'],
    ['cloak', 'Cloak'],
    ['cruise', 'Cruise drive'], ['deployBeacon', 'Deploy nav beacon'],
    ['jettisonLot', 'Jettison cargo lot'], ['cargo', 'Cargo bag (open / close)'],
    ['gyreSnare', 'Gather (hold: gather; release: throw)'],
    ['deployShieldPylon', 'Shield pylons (place / link / recall)'],
    ['steeringView', 'Chase / overhead camera'],
    ['telekinesis', 'Telekinesis (opens one box; RT throws along your aim)'], ['cycleObject', 'Target object (Shift-Tab)'],
    ['breakRoll', 'Roll'],
    ['breakLeft', 'Roll left (flick the move stick left twice)'],
    ['breakRight', 'Roll right (flick the move stick right twice)'],
    ['reelIn', 'Reel the Rope in'], ['reelOut', 'Reel the Rope out'],
  ];
  assert.deepEqual(taught.map(([action]) => action).sort(), Object.keys(GAMEPAD_DEFAULT_BINDINGS).sort());
  for (const [, label] of taught) assert.equal(stock.some((row) => row[0] === label), true, label);
  assert.deepEqual(gamepadControlRows(GAMEPAD_DEFAULT_BINDINGS), stock, 'the frozen default map renders the same table');
});

test('a pad remap re-labels the help rows: the moved verb names its new button', () => {
  // Guide is the codex. Unbind it, then dock may take that button.
  const map = resolveGamepadBindings(padState({ codex: [], dock: ['home'] }).settings);
  assert.deepEqual(map.dock, ['home'], 'the remap took (share rules keep stolen-button overrides honest)');
  const rows = gamepadControlRows(map);
  assert.deepEqual(rows[18], ['Dock / activate', null, 'Home (when prompted)'], 'dock row follows the remap');
  // Untouched actions keep the stock buttons — named in the live single-glyph register.
  assert.deepEqual(rows[2], ['Hold to fire', null, 'RT'], 'fire row unchanged');
  assert.deepEqual(rows[9], ['Rope', null, 'LT'], 'the Rope row is unchanged');
});

test('a deliberately unbound action names itself instead of printing a phantom button', () => {
  const map = resolveGamepadBindings(padState({ fire: [] }).settings);
  assert.deepEqual(map.fire, [], 'explicit empty list stays an unbind');
  const rows = gamepadControlRows(map);
  assert.equal(rows[2][2], 'Not set. Set it in Settings');
  // A wheel slice keeps naming the wheel — unbinding its (empty) seat changes nothing.
  assert.deepEqual(map.cycleBomb, []);
  assert.match(rows[12][2], /context wheel/);
});

test('a chord names every button it holds', () => {
  const map = { ...GAMEPAD_DEFAULT_BINDINGS, fire: ['r2', 'r1'] };
  const rows = gamepadControlRows(map);
  assert.equal(rows[2][2], 'RT or RB');
});

test('the Help screen feeds the section from the live resolved map, not literals', () => {
  const source = readFileSync(new URL('../src/ui/screens/help.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /gamepadControlRows\(resolveGamepadBindings\(state && state\.settings\)\)/,
    'the Controls tab must project the resolved pad map',
  );
  assert.ok(
    !/\['Gamepad \(Xbox \/ PlayStation\)', \[/.test(source),
    'no inline literal row array in controlSections — the section must come from the projection',
  );
});
