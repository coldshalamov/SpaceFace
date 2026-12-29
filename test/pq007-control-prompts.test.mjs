import assert from 'node:assert/strict';
import test from 'node:test';
import { setGamepadPromptBindings } from '../src/ui/bindings.js';
import { GAMEPAD_DEFAULT_BINDINGS } from '../src/systems/gamepad.js';

import {
  CONTROL_PROMPTS,
  controlPrompt,
  setPromptScheme,
} from '../src/ui/controlPrompts.js';

// The keyboard families teach the live bindings. The Line phrase is exactly "Rope: tap to latch, tap again to let go"
// (director 2026-11-23). Unbound verbs are omitted, so the strings follow the keys that are bound now.
const CLASSIC_KBM = Object.freeze({
  flight: 'W/Up thrust  •  X or S/Down brake  •  A D steer  •  Mouse aim  •  Hold LMB to fire  •  F Rope: tap to latch, tap again to let go  •  2 shove  •  3 pin  •  G select · hold to use  •  Space roll  •  Shift boost  •  Tab cycle targets  •  M local map  •  N star map  •  J log  •  K codex  •  I cargo  •  L comms',
  mining: 'G select · hold to mine  •  Release to cool  •  Fly through cargo drift  •  F rope, then B enter asteroid  •  Tab next signal',
  combat: 'Hold LMB to fire  •  F Rope: tap to latch, tap again to let go  •  2 shove  •  Mouse aim at target  •  Tab cycle targets  •  4 bomb, again to detonate  •  Space roll to dodge',
  station: 'E dock  •  Hub: arrows change tabs  •  Enter/Space act  •  E undocks',
  gate: 'N open Star Map  •  Select destination  •  Jump to travel between systems',
  tutorialFlight: 'Follow the GOAL arrow to the bad reading; red means brake. W / Up thrusts, A D steer, and the mouse aims.',
  tutorialMine: 'The Hitch is armed: LMB fires the Pulse Laser S. Hold G on the marked rock to mine the mass reading, then collect the drift.',
  tutorialDock: 'Follow the cyan station arrow. Press E at the dock prompt. Bring the 47-A sample back before someone edits it out.',
  firstFlight: 'W thrusts. A D steer. Mouse aims.',
  firstCombat: 'Hold LMB to fire. F Rope: tap to latch, tap again to let go. 2 shove.',
  firstStation: 'Review Departure Check before E or Escape undocks.',
  firstGate: 'Open the Star Map (N). Plot a gate route.',
});

const SCHEME_OVERRIDES = Object.freeze({
  classic: Object.freeze({}),
  pilot: Object.freeze({
    flight: 'W thrust  •  X or S/Down brake  •  A D turn  •  Mouse aim  •  Hold LMB to fire  •  G select · hold to use  •  Right mouse: telekinesis  •  F Rope: tap to latch, tap again to let go  •  2 shove  •  3 pin  •  Space roll  •  Shift boost  •  Tab cycle targets  •  M map  •  N chart',
    combat: 'Right mouse: telekinesis  •  F Rope: tap to latch, tap again to let go  •  2 shove  •  Hold LMB to fire  •  4 bomb, again to detonate  •  Space roll to dodge',
    tutorialFlight: 'Follow the GOAL arrow; red means brake. W thrusts; X or S/Down brakes; A/D turns; mouse aims; F Rope: tap to latch, tap again to let go.',
    firstFlight: 'W thrusts. X or S/Down brakes to a stop. A D turn. Mouse aims.',
    firstCombat: 'Hold LMB to fire. F Rope: tap to latch, tap again to let go. 2 shove.',
  }),
});

// The gamepad family reads live glyphs from the bindings (6ff452c31 / 2f0604176): the default pad names
// the pause button Menu and the Massline A; a connected PlayStation pad reads its own glyphs at runtime.
const PRESERVED_NON_KBM = Object.freeze({
  gamepad: Object.freeze({
    flight: 'Left stick fly  •  Right stick aim  •  Hold RT to fire  •  ← mine / selected Site beam  •  RB roll  •  L3 boost  •  → brake  •  B shove  •  LB + A countermeasure  •  LT Rope: tap to latch, tap again to let go  •  ↑ dock when prompted  •  LB + R3 target  •  LB + flick right stick lock enemy  •  LB + B release lock  •  View star map  •  Menu → More → Mission Log',
    mining: '← hold to mine  •  Release to cool  •  Fly through cargo drift  •  LB + R3 next signal',
    combat: 'Hold RT to fire  •  Right stick aim at target  •  LB + R3 cycle targets  •  LB + flick right stick lock enemy  •  LB + B release lock  •  LB + A countermeasure  •  Y bomb, again to detonate  •  RB roll to dodge  •  Menu pause',
    station: '↑ dock when prompted  •  Hub: LB/RB tabs  •  D-pad/left stick focus  •  A act  •  B leave once aboard',
    gate: 'View open Star Map  •  Select destination  •  Jump to travel between systems',
    tutorialFlight: 'Follow the GOAL arrow to the bad reading; red means brake. Left stick flies and right stick aims.',
    tutorialMine: 'The Hitch is armed: RT fires the Pulse Laser S. Hold ← on the marked rock to mine the mass reading, then collect the drift.',
    tutorialDock: 'Follow the cyan station arrow. Press ↑ at the dock prompt. Bring the 47-A sample back before someone edits it out.',
    firstFlight: 'Left stick flies. Right stick aims.',
    firstCombat: 'Hold RT to fire. LB + R3 cycles targets.',
    firstStation: 'Review Departure Check before ↑ undocks.',
    firstGate: 'Open the Star Map with View. Plot a gate route.',
  }),
  touch: Object.freeze({
    flight: 'Left side: drag to fly  •  Hold the right side to fire, drag to aim  •  Rope key: tap to rope, tap again to let go, hold and slide up to reel in  •  Boost key  •  Dock key when a station is in range  •  Pause  •  More: maps and missions',
    mining: 'Drag the right side to aim at a rock and hold to fire  •  Fly through the cargo drift  •  Rope key ropes a rock to tow it',
    combat: 'Hold the right side to fire, drag to aim  •  Rope key: tap to rope, tap again to let go  •  Tap Bomb again to detonate  •  Flick the left side sideways twice to dodge',
    station: 'Dock key docks near stations  •  Hub: tap tabs/actions  •  Tap Undock when ready',
    gate: 'More → Star map opens the chart  •  Select destination  •  Jump to travel between systems',
    tutorialFlight: 'Follow the GOAL arrow to the bad reading; red means brake. Drag the left side to fly and the right side to aim.',
    tutorialMine: 'The Hitch is armed: Hold your thumb on the right side to shoot the Pulse Laser S at the marked rock and break out the mass reading, then collect the drift.',
    tutorialDock: 'Follow the cyan station arrow. Tap the Dock key when the station prompt appears. Bring the 47-A sample back before someone edits it out.',
    firstFlight: 'Drag the left side to fly. Drag the right side to aim.',
    firstCombat: 'Hold the right side to fire. Drag to aim.',
    firstStation: 'Review Departure Check, then tap Undock.',
    firstGate: 'Tap More, then Star map. Plot a gate route.',
  }),
});

function promptFamily(scheme) {
  setPromptScheme(scheme);
  return Object.fromEntries(
    Object.keys(CLASSIC_KBM).map((key) => [key, controlPrompt(key, 'kbm')]),
  );
}

test('all active keyboard prompt families teach the shipped control semantics', () => {
  for (const scheme of ['classic', 'pilot']) {
    assert.deepEqual(
      promptFamily(scheme),
      { ...CLASSIC_KBM, ...SCHEME_OVERRIDES[scheme] },
      `${scheme} keyboard prompts must remain complete and truthful`,
    );
  }
});

test('Pilot prompts contain no rejected pursuit-slot teaching; a stored helm-assist reads as Pilot', () => {
  const rejected = /MMB[^•]*(?:pursue|course)|pursue locked ship|flight keys break pursuit/i;
  assert.deepEqual(promptFamily('helm-assist'), promptFamily('pilot'), 'the deleted scheme prompts as Pilot');
  for (const scheme of ['pilot']) {
    const prompts = promptFamily(scheme);
    for (const [key, prompt] of Object.entries(prompts)) {
      assert.doesNotMatch(prompt, rejected, `${scheme}.${key} resurrects rejected pursuit copy`);
    }
  }
});

test('the Chase flight card teaches cruise, pitch and a separate brake on each device', () => {
  const bindings = { forward: ['KeyI'], reverse: ['KeyK'], brake: ['KeyZ'] };
  const state = { camera: { zoomView: 'racing' }, settings: { gameplay: {}, controls: { bindings } } };
  for (const controlScheme of ['classic', 'pilot']) {
    state.settings.gameplay.controlScheme = controlScheme;
    for (const key of ['tutorialFlight', 'firstFlight', 'flight']) {
      const keys = controlPrompt(key, 'kbm', state);
      assert.match(keys, /start cruising\. I dives\. K climbs\. A\/D bank\. Z brakes\./);
      assert.doesNotMatch(keys, /thrust|K brakes/);
      const pad = controlPrompt(key, 'gamepad', state);
      const touch = controlPrompt(key, 'touch', state);
      assert.match(pad, /Move left stick to cruise\. Push to dive, pull to climb\. Hold → to brake/);
      assert.match(touch, /Drag on the left to cruise\. Push to dive, pull to climb\. Hold Back to brake/);
      if (key === 'tutorialFlight') {
        for (const line of [keys, pad, touch]) assert.ok(line.length <= 128, line);
      }
    }
  }
  state.camera.zoomView = 'overhead';
  assert.match(controlPrompt('tutorialFlight', 'kbm', state), /I thrusts/);
});

test('held-fire and detonation hints follow the live pad and omit an unbound trigger', () => {
  try {
    setGamepadPromptBindings({ ...GAMEPAD_DEFAULT_BINDINGS, fire: ['alt'], bomb: ['r2'] });
    for (const key of ['firstCombat', 'combat', 'flight']) assert.match(controlPrompt(key, 'gamepad'), /Hold Y to fire/);
    assert.match(controlPrompt('combat', 'gamepad'), /RT bomb, again to detonate/);
    setGamepadPromptBindings({ ...GAMEPAD_DEFAULT_BINDINGS, fire: [], bomb: [] });
    for (const key of ['firstCombat', 'combat', 'flight']) {
      const words = controlPrompt(key, 'gamepad');
      assert.doesNotMatch(words, /Hold  |to fire|again to detonate|LMB/);
    }
  } finally { setGamepadPromptBindings(null); }
});

test('Left-handed touch swaps fly and aim prompts without changing either gamepad stick', () => {
  const touch = { layout: 'lefty' };
  const state = { camera: { zoomView: 'racing' }, settings: { gameplay: {}, controls: { touch } } };
  const tutorial = controlPrompt('tutorialFlight', 'touch', state);
  assert.match(tutorial, /Drag on the right to cruise.*Hold Back to brake.*Aim on the left/);
  assert.ok(tutorial.length <= 128);
  assert.match(controlPrompt('flight', 'touch', state), /Hold the left side to fire/);
  assert.match(controlPrompt('firstFlight', 'gamepad', state), /Move left stick.*Right stick aims/);
  state.camera.zoomView = 'overhead';
  assert.equal(controlPrompt('firstFlight', 'touch', state), 'Drag the right side to fly. Drag the left side to aim.');
  assert.match(controlPrompt('mining', 'touch', state), /Drag the left side to aim/);
  assert.match(controlPrompt('combat', 'touch', state), /Hold the left side.*Flick the right side/);
  touch.layout = 'compact';
  assert.equal(controlPrompt('firstFlight', 'touch', state), PRESERVED_NON_KBM.touch.firstFlight);
});

test('classic, gamepad, and touch prompts show the current controls', () => {
  assert.deepEqual(CONTROL_PROMPTS.kbm, CLASSIC_KBM);
  assert.deepEqual(CONTROL_PROMPTS.gamepad, PRESERVED_NON_KBM.gamepad);
  assert.deepEqual(CONTROL_PROMPTS.touch, PRESERVED_NON_KBM.touch);
});
