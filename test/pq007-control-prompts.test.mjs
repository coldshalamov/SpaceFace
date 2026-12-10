import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONTROL_PROMPTS,
  controlPrompt,
  setPromptScheme,
} from '../src/ui/controlPrompts.js';

// The keyboard families teach the live bindings. The Line phrase is exactly "Rope: hold to reel, let go to throw"
// (director 2026-11-23). Unbound verbs are omitted, so the strings follow the keys that are bound now.
const CLASSIC_KBM = Object.freeze({
  flight: 'W/Up thrust  •  X or S/Down brake  •  A D steer  •  Mouse aim  •  LMB fire  •  F Rope: hold to reel, let go to throw  •  2 shove  •  3 pin  •  G select · hold to use  •  Shift boost  •  Tab cycle targets  •  M local map  •  N star map  •  J log  •  K codex  •  I cargo  •  L comms',
  mining: 'G select · hold to mine  •  Release to cool  •  Fly through cargo drift  •  F rope, then B enter asteroid  •  Tab next signal',
  combat: 'LMB fire  •  F Rope: hold to reel, let go to throw  •  2 shove  •  Mouse aim at target  •  Tab cycle targets  •  4 bomb  •  Shift boost to dodge',
  station: 'E dock  •  Hub: move between tabs  •  press to act  •  E undocks',
  gate: 'N open Star Map  •  Select destination  •  Jump to travel between systems',
  tutorialFlight: 'Follow the yellow nav arrow to the bad reading. W / Up thrusts, A D steer, and the mouse aims.',
  tutorialMine: 'The Hitch is armed: LMB fires the Pulse Laser S. Hold G on the marked rock to mine the mass reading, then collect the drift.',
  tutorialDock: 'Follow the cyan station arrow. Press E at the dock prompt. Bring the 47-A sample back before someone edits it out.',
  firstFlight: 'W thrusts. A D steer. Mouse aims.',
  firstCombat: 'Fire with LMB. F Rope: hold to reel, let go to throw. 2 shove.',
  firstStation: 'Review Departure Check before E or Escape undocks.',
  firstGate: 'Open the Star Map (N). Plot a gate route.',
});

const SCHEME_OVERRIDES = Object.freeze({
  classic: Object.freeze({}),
  'helm-assist': Object.freeze({
    flight: 'Mouse steer+aim  •  W thrust  •  X or S/Down brake  •  A D strafe  •  LMB fire  •  G select · hold to use  •  Shift boost  •  F Rope: hold to reel, let go to throw  •  2 shove  •  3 pin  •  Right mouse: telekinesis  •  Tab cycle targets  •  M map  •  N chart',
    combat: 'Right mouse: telekinesis  •  F Rope: hold to reel, let go to throw  •  2 shove  •  LMB fire  •  X or S/Down brake  •  4 bomb',
    tutorialFlight: 'Follow the yellow nav arrow. Nose follows the mouse — W thrusts, X or S/Down brakes, F Rope: hold to reel, let go to throw.',
    firstFlight: 'Nose follows the mouse. W thrusts. X or S/Down brakes to a stop.',
    firstCombat: 'F Rope: hold to reel, let go to throw. 2 shove. Guns track lock.',
  }),
  pilot: Object.freeze({
    flight: 'W thrust  •  X or S/Down brake  •  A D turn  •  Mouse aim  •  LMB fire  •  G select · hold to use  •  Right mouse: telekinesis  •  F Rope: hold to reel, let go to throw  •  2 shove  •  3 pin  •  Shift boost  •  Tab cycle targets  •  M map  •  N chart',
    combat: 'Right mouse: telekinesis  •  F Rope: hold to reel, let go to throw  •  2 shove  •  LMB fire  •  4 bomb',
    tutorialFlight: 'Follow the yellow nav arrow. W thrusts; X or S/Down brakes; A/D turns; mouse aims; F Rope: hold to reel, let go to throw.',
    firstFlight: 'W thrusts. X or S/Down brakes to a stop. A D turn. Mouse aims.',
    firstCombat: 'F Rope: hold to reel, let go to throw. 2 shove. Guns track lock.',
  }),
});

// The gamepad family reads live glyphs from the bindings (6ff452c31 / 2f0604176): the default pad names
// the pause button Menu and the Massline A; a connected PlayStation pad reads its own glyphs at runtime.
const PRESERVED_NON_KBM = Object.freeze({
  gamepad: Object.freeze({
    flight: 'Left stick fly  •  Right stick aim  •  RT fire  •  ← mine / selected Site beam  •  RB boost  •  L3 brake  •  B shove  •  LB + A countermeasure  •  LT Rope: hold to reel, let go to throw  •  ↑ dock when prompted  •  LB + R3 target  •  LB + flick right stick lock enemy  •  LB + B release lock  •  View star map  •  Menu → Pause → Mission Log',
    mining: '← hold to mine  •  Release to cool  •  Fly through cargo drift  •  LB + R3 next signal',
    combat: 'RT fire  •  Right stick aim at target  •  LB + R3 cycle targets  •  LB + flick right stick lock enemy  •  LB + B release lock  •  LB + A countermeasure  •  Y bomb  •  RB boost to dodge  •  Menu pause',
    station: '↑ dock when prompted  •  Hub: LB/RB tabs  •  D-pad/left stick focus  •  A act  •  B leave once aboard',
    gate: 'View open Star Map  •  Select destination  •  Jump to travel between systems',
    tutorialFlight: 'Follow the yellow nav arrow to the bad reading. Left stick flies and right stick aims.',
    tutorialMine: 'The Hitch is armed: RT fires the Pulse Laser S. Hold ← on the marked rock to mine the mass reading, then collect the drift.',
    tutorialDock: 'Follow the cyan station arrow. Press ↑ at the dock prompt. Bring the 47-A sample back before someone edits it out.',
    firstFlight: 'Left stick flies. Right stick aims.',
    firstCombat: 'Fire with RT. LB + R3 cycles targets.',
    firstStation: 'Review Departure Check before ↑ undocks.',
    firstGate: 'Open the Star Map with View. Plot a gate route.',
  }),
  touch: Object.freeze({
    flight: 'Left side: drag to fly  •  Right side: drag to aim and fire  •  Rope key: tap to rope or throw, hold and slide up to reel in  •  Boost key  •  Dock key when a station is in range  •  Pause  •  More: maps and missions',
    mining: 'Drag the right side to aim at a rock and hold to fire  •  Fly through the cargo drift  •  Rope key ropes a rock to tow it',
    combat: 'Right side: drag to aim and fire  •  Rope key: tap to rope or throw  •  Boost key to dodge',
    station: 'Dock key docks near stations  •  Hub: tap tabs/actions  •  Tap Undock when ready',
    gate: 'More → Star map opens the chart  •  Select destination  •  Jump to travel between systems',
    tutorialFlight: 'Follow the yellow nav arrow to the bad reading. Drag the left side to fly and the right side to aim.',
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
  for (const scheme of ['classic', 'helm-assist', 'pilot']) {
    assert.deepEqual(
      promptFamily(scheme),
      { ...CLASSIC_KBM, ...SCHEME_OVERRIDES[scheme] },
      `${scheme} keyboard prompts must remain complete and truthful`,
    );
  }
});

test('Pilot and Helm prompts contain no rejected pursuit-slot teaching', () => {
  const rejected = /MMB[^•]*(?:pursue|course)|pursue locked ship|flight keys break pursuit/i;
  for (const scheme of ['helm-assist', 'pilot']) {
    const prompts = promptFamily(scheme);
    for (const [key, prompt] of Object.entries(prompts)) {
      assert.doesNotMatch(prompt, rejected, `${scheme}.${key} resurrects rejected pursuit copy`);
    }
  }
});

test('classic, gamepad, and touch prompt families remain unchanged', () => {
  assert.deepEqual(CONTROL_PROMPTS.kbm, CLASSIC_KBM);
  assert.deepEqual(CONTROL_PROMPTS.gamepad, PRESERVED_NON_KBM.gamepad);
  assert.deepEqual(CONTROL_PROMPTS.touch, PRESERVED_NON_KBM.touch);
});
