import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BINDINGS } from '../src/ui/bindings.js';
import { readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { POWER_SLOT } from '../src/ui/powerRail.js';

const settingsSource = readFileSync(new URL('../src/ui/screens/settings.js', import.meta.url), 'utf8');
const helpSource = readFileSync(new URL('../src/ui/screens/help.js', import.meta.url), 'utf8');
const hudSource = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const clusterSource = readFileSync(new URL('../src/ui/orrery/flightCluster.js', import.meta.url), 'utf8');
const promptSource = readFileSync(new URL('../src/ui/controlPrompts.js', import.meta.url), 'utf8');

assert.match(settingsSource, /import \{ BINDINGS \} from '\.\.\/bindings\.js';/,
  'Settings Controls must read fixed interface keys from the shared UI binding registry');
assert.match(settingsSource, /export const CONTROL_SHORTCUTS = Object\.freeze\(/,
  'Settings Controls must expose a testable fixed-shortcut roster');
assert.match(settingsSource, /_renderFixedShortcuts\(pane\)/,
  'Controls tab must render the fixed ship/system shortcut reference near rebinds');
assert.match(settingsSource, /sf-controls-fixed-shortcuts/,
  'Fixed shortcut reference needs a stable style/test hook');
assert.match(settingsSource, /Ship and system shortcuts/,
  'Fixed shortcut section needs a clear player-facing heading');

for (const action of ['dock', 'missionLog', 'localmap', 'starmap', 'codex', 'techTree', 'cargo', 'comms', 'drill', 'claimBase']) {
  assert.match(settingsSource, new RegExp(`BINDINGS\\.${action}\\.label`),
    `Controls shortcut reference must include ${action} from the binding registry`);
}

const requiredRows = [
  ['Dock / interact', BINDINGS.dock.label],
  ['Mission log', BINDINGS.missionLog.label],
  ['Local map', BINDINGS.localmap.label],
  ['Star map', BINDINGS.starmap.label],
  ['Codex', BINDINGS.codex.label],
  ['Pilot Tree', BINDINGS.techTree.label],
  ['Cargo hold', BINDINGS.cargo.label],
  ['Comms log', BINDINGS.comms.label],
];

for (const [label] of requiredRows) {
  assert.match(settingsSource, new RegExp(`label: '${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`),
    `Controls shortcut reference must label ${label}`);
}

assert.match(settingsSource, /Fixed shortcuts are listed below/,
  'Controls intro should explain why fixed shortcuts appear beside rebinds');
assert.match(settingsSource, /Flight keys above can be rebound here\. These interface shortcuts are for reference\./,
  'Controls footer should distinguish rebindable flight keys from fixed interface keys');
assert.match(settingsSource, /tether: 'Rope: tap to rope, tap again to let go'/,
  'Settings must name the live Rope tap/hold grammar');
assert.match(settingsSource, /massline: 'Rope: tap to rope, tap again to let go'/,
  'Settings pad remap must teach the Rope verb');
assert.match(settingsSource, /dock: 'Dock \(when prompted\)'/,
  'Settings pad remap must disclose the Dock verb');
assert.match(settingsSource, /masslineBindingProfile\s*=\s*MASSLINE_BINDING_PROFILE_SPACE/,
  'Reset to defaults must explicitly adopt the current Space-primary profile');
assert.match(helpSource, /reel\/pay out\/orbit/,
  'Help must teach the line-control axes without inventing separate default keys');
assert.match(helpSource, /resolveActionLabel/,
  'Help must resolve rebindable keys from src/systems/input.js');
// TEACH-09 turned the pad sheet from a hand-typed table into a projection of the resolved map, so
// the Rope cell no longer exists as a source literal. Assert what the sheet actually teaches
// instead: stronger than matching a string in the file, and it still fails if the projection ever
// stops naming the verb.
{
  const { gamepadControlRows } = await import('../src/ui/screens/help.js');
  const rope = gamepadControlRows(null).find(row => row[0] === 'Rope');
  assert.deepEqual(rope, ['Rope', null, 'LT / L2'],
    'Help must teach the gamepad Rope seat');
}
assert.match(hudSource, /mountOrreryCluster\(/,
  'the active flight HUD must mount the shared ORRERY instrument');
assert.match(clusterSource, /if \(tip\) sk\.el\.setAttribute\('data-why', tip\)/,
  'the active Line control context must reach the existing hover/focus reveal');
const line = readOrdnanceModel({ settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: {
  tether: ['KeyP'], reelIn: ['KeyI'], reelOut: ['KeyK'],
} } }, player: { cargo: { items: {} }, tether: { active: true } }, entities: new Map() }, null)[String(POWER_SLOT.line)];
assert.equal(line.key, 'P', 'the Line socket must name the actual rebound key');
// Owner ruling 2026-12-13: the Rope key only latches and lets go; reeling is the bound reel keys.
assert.match(line.tip, /\nPress P again to let go · I REEL IN · K PAY OUT$/,
  'the active tether HUD must teach the rebound let-go key and the bound reel keys');
assert.match(promptSource, /resolveActionLabel/,
  'Persistent keyboard hints must resolve flight keys from input.js');

console.log('Settings Controls discoverability OK - fixed ship/system shortcuts are visible beside flight rebinds.');
