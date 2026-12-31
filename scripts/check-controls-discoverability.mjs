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

const { settingsScreen, CONTROL_SHORTCUTS } = await import('../src/ui/screens/settings.js');
const { controlSections, rigStations, gamepadControlRows } = await import('../src/ui/screens/help.js');
assert.ok(Object.isFrozen(CONTROL_SHORTCUTS));
const shortcuts = new Map();
const notes = [];
settingsScreen._renderFixedShortcuts(null, {}, {
  break() {},
  header(title) {
    assert.equal(title, 'Ship and system shortcuts');
    return { parentElement: { classList: { add: name => assert.equal(name, 'sf-controls-fixed-shortcuts') } } };
  },
  shortcut(label, key) { shortcuts.set(label, key); },
  note(text) { notes.push(text); },
});
assert.match(settingsSource, /this\._renderFixedShortcuts\(pane, s\)/);
const requiredRows = [
  ['Drill / asteroid base', BINDINGS.drill.label],
  ['Claim / open base', BINDINGS.claimBase.label],
  ['Dock / interact', BINDINGS.dock.label],
  ['Mission log', BINDINGS.missionLog.label],
  ['Local map', BINDINGS.localmap.label],
  ['Star map', BINDINGS.starmap.label],
  ['Codex', BINDINGS.codex.label],
  ['Pilot Tree', BINDINGS.techTree.label],
  ['Cargo hold', BINDINGS.cargo.label],
  ['Comms log', BINDINGS.comms.label],
];

for (const [label, key] of requiredRows) {
  assert.equal(shortcuts.get(label), key, label + ' must display its shared interface binding');
}
assert.match(notes.join(' '), /fixed/i);
assert.match(notes.join(' '), /rebind/i);
assert.match(settingsSource, /tether: 'Rope: tap to rope, tap again to let go'/,
  'Settings must name the live Rope tap/hold grammar');
assert.match(settingsSource, /massline: 'Rope: tap to rope, tap again to let go'/,
  'Settings pad remap must teach the Rope verb');
assert.match(settingsSource, /dock: 'Dock \(when prompted\)'/,
  'Settings pad remap must disclose the Dock verb');
assert.match(settingsSource, /masslineBindingProfile\s*=\s*MASSLINE_BINDING_PROFILE_SPACE/,
  'Reset to defaults must explicitly adopt the current Space-primary profile');
const flightRows = controlSections({ settings: { controls: { bindings: { reelIn: ['KeyI'], reelOut: ['KeyK'] } } } }).flatMap(([, rows]) => rows);
for (const action of ['tether', 'reelIn', 'reelOut']) {
  assert.ok(flightRows.some(row => row[1] === action), 'Help must show the bound ' + action + ' action');
}
for (const steeringView of ['overhead', 'racing']) {
  for (const scheme of ['independent', 'twinstick', 'drive']) {
    const state = { settings: {
      gameplay: { steeringView, steeringViewChosen: true },
      controls: { gamepad: { scheme }, bindings: { forward: ['KeyI'] } },
    } };
    const sections = controlSections(state);
    const pad = sections.find(([title]) => title.startsWith('Gamepad'))[1];
    const rig = Object.fromEntries(rigStations(state).map(row => [row.action, row]));
    assert.equal(rig.forward.kb.main, 'I');
    assert.equal(rig.brake.kb.main, 'X');
    assert.match(rig.boost.kb.main, /shift/i);
    assert.equal(pad[0][2], 'Left stick');
    assert.equal(pad[1][2], 'Right stick');
    if (steeringView === 'racing') {
      assert.match(rig.forward.verb, /pitch down/i);
      assert.match(rig.reverse.verb, /pitch up/i);
      assert.match(pad[0][0], /bank.*dive.*climb/i);
      assert.match(pad[0][3], /aims independently/i);
    } else {
      assert.equal(rig.forward.verb, 'Throttle');
      assert.equal(rig.reverse.verb, 'Reverse');
      if (scheme === 'twinstick') assert.match(pad[1][0], /turn toward the sight/i);
      else assert.match(pad[0][0], scheme === 'drive' ? /yaw.*throttle/i : /turn toward the stick/i);
    }
  }
}
assert.match(flightRows.find(row => row[1] === 'tether')[0], /orbit/i);
assert.match(helpSource, /keyboardActionLabel/,
  'Help must resolve rebindable keys from src/systems/input.js');
// TEACH-09 turned the pad sheet from a hand-typed table into a projection of the resolved map, so
// the Rope cell no longer exists as a source literal. Assert what the sheet actually teaches
// instead: stronger than matching a string in the file, and it still fails if the projection ever
// stops naming the verb.
{
  const rope = gamepadControlRows(null).find(row => row[0] === 'Rope');
  assert.deepEqual(rope, ['Rope', null, 'LT / L2'],
    'Help must teach the gamepad Rope seat');
}
assert.match(hudSource, /mountOrreryCluster\(/,
  'the active flight HUD must mount the shared ORRERY instrument');
assert.match(clusterSource, /if \(tip\) setAttr\(sk\.el, 'data-why', tip\)/,
  'the active Line control context must reach the existing hover/focus reveal');
const line = readOrdnanceModel({ settings: { gameplay: { controlScheme: 'pilot' }, controls: { bindings: {
  tether: ['KeyP'], reelIn: ['KeyI'], reelOut: ['KeyK'],
} } }, player: { cargo: { items: {} }, tether: { active: true } }, entities: new Map() }, null)[String(POWER_SLOT.line)];
assert.equal(line.key, 'P', 'the Line socket must name the actual rebound key');
// Owner ruling 2026-12-13: the Rope key only latches and lets go; reeling is the wheel or bound reel keys.
assert.match(line.tip, /\nPress P again to let go · ROLL THE WHEEL TO REEL · I REEL IN · K PAY OUT$/,
  'the active tether HUD must teach the rebound let-go key and the bound reel keys');
assert.match(promptSource, /keyboardActionLabel/,
  'Persistent keyboard hints must resolve flight keys from input.js');

console.log('Settings Controls discoverability OK - fixed ship/system shortcuts are visible beside flight rebinds.');
