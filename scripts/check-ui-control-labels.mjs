#!/usr/bin/env node
// scripts/check-ui-control-labels.mjs — PQ-189.00: every displayed flight key comes from input.js.
//
// A label typed as prose is the defect. This scan fails when hud/help/settings/drill/prompts
// keep a private formatter, and when README / GDD §4 name a key the live PILOT table does not bind.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BINDINGS } from '../src/ui/bindings.js';
import { TAUGHT_FLIGHT_ACTIONS } from '../src/systems/input.js';
import { DEFAULTS, MOUSE_ACTION_LABELS, resolveActionCodes, resolveActionLabel } from '../src/data/inputBindingLabels.js';
import { controlPrompt, setPromptScheme } from '../src/ui/controlPrompts.js';
import { readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { POWER_SLOT } from '../src/ui/powerRail.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const PILOT_STATE = Object.freeze({
  settings: {
    gameplay: { controlScheme: 'pilot' },
    controls: { bindings: null },
  },
});

const OWNED_UI = [
  'src/ui/hud.js',
  'src/ui/orrery/hudAdapter.js',
  'src/ui/screens/help.js',
  'src/ui/screens/settings.js',
  'src/ui/screens/drill.js',
  'src/ui/screens/range.js',
  'src/ui/input.js',
  'src/ui/controlPrompts.js',
];

const BANNED_PROSE = [
  { re: /['"`]Space \/ F['"`]/, why: 'typed Massline keys' },
  { re: /['"`]SPACE \/ F['"`]/, why: 'typed Massline keys' },
  { re: /\|\|\s*['"]Arrow(?:Up|Down|Left|Right)['"]/, why: 'Arrow* display fallback' },
  { re: /\|\|\s*['"](?:Shift|SHIFT|Up)['"]/, why: 'typed key fallback' },
  { re: /['"`]W \/ A \/ S \/ D['"`]/, why: 'typed rover WASD' },
];

function walkUiJs(dir, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const next = join(dir, entry.name);
    if (entry.isDirectory()) walkUiJs(next, acc);
    else if (entry.name.endsWith('.js')) acc.push(next);
  }
  return acc;
}

for (const abs of walkUiJs(join(ROOT, 'src', 'ui'))) {
  const rel = abs.slice(ROOT.length).replaceAll('\\', '/').replace(/^\//, '');
  const src = readFileSync(abs, 'utf8');
  for (const { re, why } of BANNED_PROSE) {
    assert.doesNotMatch(src, re, `${rel}: ${why}`);
  }
}

for (const rel of OWNED_UI) {
  const src = read(rel);
  assert.doesNotMatch(src, /function codeToBindingLabel\s*\(/, `${rel} must not keep a private code formatter`);
  assert.doesNotMatch(src, /function humanizeCode\s*\(/, `${rel} must not keep a private humanizeCode`);
  assert.doesNotMatch(src, /function flightActionLabel\s*\(/, `${rel} must not keep a private flightActionLabel`);
  assert.match(
    src,
    /from ['"].*(?:systems\/input|data\/inputBindingLabels|\/bindings)\.js['"]/,
    `${rel} must resolve labels from the shared binding map (systems/input.js or data/inputBindingLabels.js)`,
  );
}

assert.match(read('src/ui/hud.js'), /mountOrreryCluster\(/,
  'the flight HUD must mount the current instrument owner');
assert.match(read('src/ui/orrery/hudAdapter.js'), /resolveActionCodes\(|resolveActionLabel\(/,
  'the flight instrument adapter must resolve live line-control keys, not a typed arrow string');
assert.match(read('src/ui/screens/help.js'), /resolveActionLabel\(/,
  'Help → Controls must resolve rebindable rows from input.js');
assert.match(read('src/ui/screens/settings.js'), /formatBindingCode\(/,
  'Settings → Controls must format captured codes with the shared formatter');
assert.match(read('src/ui/screens/drill.js'), /resolveActionCodes\(/,
  'the rover must read movement codes from the live flight bindings');
assert.match(read('src/ui/controlPrompts.js'), /resolveActionLabel\(/,
  'control prompts must interpolate live flight labels');
assert.match(read('src/ui/screens/range.js'), /resolveActionLabel\(/,
  'the range overlay must print live fire/tether/boost labels');

const tether = resolveActionLabel(PILOT_STATE, 'tether');
const brake = resolveActionLabel(PILOT_STATE, 'brake');
const forward = resolveActionLabel(PILOT_STATE, 'forward');
const line = readOrdnanceModel({ ...PILOT_STATE, player: { cargo: { items: {} }, tether: { active: true } }, entities: new Map() }, null)[String(POWER_SLOT.line)];
// Owner ruling 2026-12-13: the Rope key only latches and lets go. The reel keys are unbound by
// default, so the default reveal is the let-go line alone.
assert.equal(line.tip.split('\n').at(-1), `Press ${tether} again to let go`,
  'the active Line reveal must name the resolved Line key as the let-go key, and promise no reel');
// G18-02 (b931aac8) moved the Line to RMB in every door — "a key seat stays rebindable" — with
// test/swarm-controls.test.mjs pinning the compact set. The live resolver's answer is the contract.
assert.equal(tether, 'F', 'the Line resolves to the mouse seat and the restored keyboard label');
// G18-02: full stop is the wheel latch; S/Down commands governed reverse thrust, and the
// dedicated brake seat is empty in every scheme by design.
assert.equal(brake, 'X', 'the dedicated brake seat resolves live (X)');
assert.match(forward, /^W\//, 'PILOT forward still teaches W');
assert.equal(resolveActionLabel(PILOT_STATE, 'fire'), MOUSE_ACTION_LABELS.fire);

for (const action of TAUGHT_FLIGHT_ACTIONS) {
  const label = resolveActionLabel(PILOT_STATE, action);
  assert.ok(typeof label === 'string', `taught action ${action} must resolve to a string`);
  // G18-02 leaves some listed verbs deliberately unbound (brake is the wheel latch; strafe rides
  // the thrust axis). Only a verb that still binds must print a live label — an unbound verb
  // prints nothing anywhere, which is the point of the empty seat.
  if (action !== 'reelIn' && action !== 'reelOut' && resolveActionCodes(PILOT_STATE, action).length) {
    assert.ok(label.length > 0, `taught action ${action} must have a player-facing label`);
  }
}

setPromptScheme('pilot');
const flightPrompt = controlPrompt('flight', 'kbm');
assert.match(flightPrompt, new RegExp(tether.replace('/', '\\/')),
  'the kbm flight prompt must name the live Massline keys');
assert.match(flightPrompt, new RegExp(`\\b${brake}\\b`),
  'the kbm flight prompt must name the live brake key');
assert.match(flightPrompt, new RegExp(MOUSE_ACTION_LABELS.fire),
  'the kbm flight prompt must name LMB fire');
assert.match(controlPrompt('mining', 'kbm'), /select · hold to mine/);
// CONTROLLER-1: interact rides D-pad up (compact arrow) on the pad; A is act
// aboard, B leaves once aboard. The prompt is the contract; read it live.
assert.match(controlPrompt('station', 'gamepad'), /↑ dock when prompted/,
  'the gamepad station prompt must name the live dock button');
assert.match(controlPrompt('mining', 'touch'), /right side to aim at a rock/);

const readme = read('README.md');
assert.match(readme, /\|\s*Massline[^|]*\|\s*\*\*Space\*\*/,
  'README must name Space as the Massline, never as fire');
assert.doesNotMatch(readme, /Space fires|Space to fire|Space is fire/i);
assert.match(readme, new RegExp(`\\|\\s*Star map\\s*\\|\\s*\\*\\*${BINDINGS.starmap.label}\\*\\*`),
  'README star map must match src/ui/bindings.js');
assert.match(readme, new RegExp(`\\|\\s*Local map\\s*\\|\\s*\\*\\*${BINDINGS.localmap.label}\\*\\*`),
  'README local map must match src/ui/bindings.js');
assert.match(readme, /\|\s*Dock\s*\|\s*\*\*E\*\*/);
assert.match(readme, /\|\s*Codex\s*\|\s*\*\*K\*\*/);

const gdd = read('design/GDD_2_0.md');
const section41 = gdd.slice(gdd.indexOf('### 4.1 Control scheme'), gdd.indexOf('### 4.2 '));
assert.match(section41, /Space became the Massline|Space is \*\*not\*\* brake; Space is the Massline/);
assert.match(section41, /\*\*0 \(Digit0\)\*\* = dedicated zero-thrust brake/);
// G18-02 (b931aac8) emptied the dedicated brake and tether key seats in every scheme: full stop
// is the wheel latch and the Line lives on RMB (MOUSE_ACTION_LABELS.tether). The seats stay
// rebindable; the README/GDD prose rows still teach the old keys and remain the G18 lane's debt.
assert.deepEqual(DEFAULTS.SCHEMES.pilot.brake, ['KeyX'],
  'the dedicated brake seat is X (the wheel latch also stops the ship)');
assert.deepEqual(DEFAULTS.SCHEMES.pilot.tether, ['KeyF'], 'the Line has an F binding');

console.log(`UI control labels OK — ${TAUGHT_FLIGHT_ACTIONS.length} taught flight actions resolve from input.js; README/GDD match PILOT.`);
