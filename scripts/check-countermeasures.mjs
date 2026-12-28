// check-countermeasures.mjs — guards the missile-countermeasure / EW contract (goal P1-7).
//
// Homing missiles are the biggest single combat threat, and before P1-7 the only counterplay was
// dodging. This check pins the full countermeasure contract so a refactor can't silently break the
// interception:
//   1. The countermeasure modules exist (chaff + ECM) with the required config fields.
//   2. systems/countermeasures.js exists, exports the system, and reads the module config.
//   3. The system is registered in UPDATE_ORDER (after weapons, before combat).
//   4. input.js exposes the deploy keybind + sets state.input.deployCountermeasure.
//   5. weapons.js homing-steering reads data.turnRate (so ECM jamming actually takes effect) and
//      data.targetId (so chaff diversion actually retargets missiles).
import { isWorkerLaneSystemId } from '../src/sim/schedule.js';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULES } from '../src/data/modules.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { resolveActionCodes } from '../src/data/inputBindingLabels.js';
import { applyFlightKeyEvent, input } from '../src/systems/input.js';
import { POWER_PAGES } from '../src/systems/mobile/catalog.js';
import { contextWheelSlices, sendWheelVerb } from '../src/ui/contextWheel.js';
import { controlPrompt } from '../src/ui/controlPrompts.js';
import { crucibleFittingDescription } from '../src/ui/crucibleCombatReadout.js';
import { controlSections } from '../src/ui/screens/help.js';
import { PRODUCTION_UPDATE_ORDER } from '../src/runtime/authoritativeSystemManifest.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// 1. Countermeasure modules exist with the required config.
const cms = MODULES.filter((m) => m.mods && m.mods.countermeasure);
assert.ok(cms.length >= 2, 'at least 2 countermeasure modules must exist (chaff + ECM)');
const chaff = cms.find((m) => m.mods.countermeasure.kind === 'chaff');
const ecm = cms.find((m) => m.mods.countermeasure.kind === 'ecm');
assert.ok(chaff, 'a chaff countermeasure module must exist');
assert.ok(ecm, 'an ECM countermeasure module must exist');
for (const m of cms) {
  const c = m.mods.countermeasure;
  assert.equal(m.slotType, 'utility', `countermeasure ${m.id} must use the utility slot`);
  for (const f of ['kind', 'radius', 'durationS', 'cooldownS', 'lockBreakPct']) {
    assert.ok(f in c, `countermeasure ${m.id} missing mods.countermeasure.${f}`);
  }
  assert.ok(c.radius > 0 && c.durationS > 0 && c.cooldownS > 0, `countermeasure ${m.id} has non-positive radius/duration/cooldown`);
}
// ECM must specify a turnRateMult (the jamming strength).
assert.ok('turnRateMult' in ecm.mods.countermeasure, 'ECM module must specify turnRateMult (jamming strength)');
// Chaff must specify a divertPct (fraction of missiles diverted to the decoy).
assert.ok('divertPct' in chaff.mods.countermeasure, 'chaff module must specify divertPct (missile diversion fraction)');

// 2. The countermeasures system exists + exports correctly.
assert.ok(existsSync(join(ROOT, 'src/systems/countermeasures.js')), 'src/systems/countermeasures.js must exist');
const cmSrc = read('src/systems/countermeasures.js');
assert.match(cmSrc, /export const countermeasures/, 'countermeasures.js must export the countermeasures system');
assert.match(cmSrc, /kind !== 'missile'/, 'countermeasures must target missile projectiles (skip non-missiles)');
assert.match(cmSrc, /lockProgress/, 'countermeasures must break attacker locks (read/write lockProgress)');
assert.match(cmSrc, /d\.targetId/, 'countermeasures must divert missiles (rewrite data.targetId)');
assert.match(cmSrc, /d\.turnRate/, 'countermeasures must jam guidance (write data.turnRate for ECM)');

// 3. Registered in UPDATE_ORDER (after weapons, before combat — so diversion happens pre-resolve).
assert.ok(isWorkerLaneSystemId('countermeasures'));
const weaponsIdx = PRODUCTION_UPDATE_ORDER.indexOf('weapons');
const countermeasuresIdx = PRODUCTION_UPDATE_ORDER.indexOf('countermeasures');
const combatIdx = PRODUCTION_UPDATE_ORDER.indexOf('combat');
assert.ok(weaponsIdx >= 0, 'weapons must appear in production UPDATE_ORDER');
assert.ok(countermeasuresIdx >= 0, 'countermeasures must appear in production UPDATE_ORDER');
assert.ok(countermeasuresIdx > weaponsIdx, 'countermeasures must run after weapons');
assert.ok(countermeasuresIdx < combatIdx, 'countermeasures must run before combat');

// 4. Exercise real input sampling without starting a game or relying on source spelling.
function checkControls(zoomView, controlScheme) {
  const state = createGameState(1);
  state.mode = 'flight';
  state.camera.zoomView = zoomView;
  state.settings.gameplay.controlScheme = controlScheme;
  const host = Object.create(input);
  const ctx = { state, bus: createBus(), helpers: {}, registry: new Map([['input', host]]) };
  const key = (code, pressed) => applyFlightKeyEvent(host, { code, pressed });
  const step = (deploy = false, brake = false) => {
    state.input.deployCountermeasure = false; // normally consumed by countermeasures.update
    host.update(1 / 60, state);
    assert.equal(state.input.deployCountermeasure, deploy, `${zoomView} ${controlScheme} deployment at tick ${state.tick}`);
    assert.equal(state.input.brake, brake, `${zoomView} ${controlScheme} brake at tick ${state.tick}`);
    host.commitFlightActions(state.tick++);
  };
  const pad = (...held) => host.gamepad.applyLaneFrame({
    sampledAtMs: 1000 + state.tick * 17,
    pads: [{ id: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: Number(held.includes(i)) })) }],
  });
  host.init(ctx);
  try {
    assert.deepEqual(resolveActionCodes(state, 'countermeasure'), []);
    const help = controlSections(state).flatMap(([, rows]) => rows).filter(([name]) => name === 'Countermeasure');
    assert.ok(help.some(([, action, label]) => action === 'countermeasure' && /hold Q.*wheel/.test(label)));
    assert.ok(help.some(([, , label]) => /LB.*\+ A/.test(label)));
    assert.match(controlPrompt('combat', 'gamepad', state), /LB \+ A countermeasure/);
    assert.match(crucibleFittingDescription(chaff.id, state), /Q \(Counter\)/);
    key('KeyX', true);
    step(false, true);
    key('KeyX', false);
    key('KeyQ', true);
    step();
    assert.equal(state.input.actions.contextWheel, true);
    const counter = contextWheelSlices(state).find(s => s.action === 'countermeasure');
    assert.equal(counter?.label, 'Counter');
    assert.equal(sendWheelVerb(ctx, counter), true);
    key('KeyQ', false);
    step(true);
    step();
    state.settings.controls.bindings = { contextWheel: ['KeyJ'] };
    assert.match(crucibleFittingDescription(chaff.id, state), /J \(Counter\)/);
    state.settings.controls.bindings = { contextWheel: ['KeyJ'], countermeasure: ['Quote'] };
    assert.equal(crucibleFittingDescription(chaff.id, state), "Countermeasure — '");
    if (controlScheme === 'classic') assert.match(controlPrompt('combat', 'kbm', state), /' countermeasure/);
    key('Quote', true);
    key('Quote', false);
    step(true);
    step();
    pad();
    step();
    pad(4, 0); // standard LB + A
    step(true);
    assert.equal(state.input.fire, false);
    step();
    pad();
    step();
    pad(11); // R3 used to deploy
    step();
    pad();
    step();
    state.input.promptDevice = 'touch';
    const gear = POWER_PAGES.find(page => page.name === 'Gear');
    const decoy = gear.powers.find(power => power.label === 'DECOY');
    assert.match(crucibleFittingDescription(chaff.id, state), /More → Gear → Decoy/);
    host.touch.applyLaneFrame({ active: true, actions: { [decoy.id]: true } }, host);
    step(true);
    host.touch.applyLaneFrame({ active: true, actions: {} }, host);
    step();
  } finally {
    host.destroy();
  }
}
for (const view of ['overhead', 'racing']) {
  for (const scheme of ['pilot', 'classic']) checkControls(view, scheme);
}
assert.match(read('README.md'), /Context wheel.*Hold \*\*Q\*\*.*countermeasures/i);

// 5. weapons.js homing-steering reads the fields the countermeasure writes.
const weaponsSrc = read('src/systems/weapons.js');
assert.match(weaponsSrc, /d\.turnRate/, 'weapons.js homing-steering must read data.turnRate (ECM jamming target)');
assert.match(weaponsSrc, /d\.targetId/, 'weapons.js homing-steering must read data.targetId (chaff diversion target)');
assert.match(weaponsSrc, /'missile'/, "weapons.js must reference the 'missile' kind (homing-steering + projectile spawn)");

// 6. The deploy input flag is part of the default input state (so reading it never yields undefined).
const gsSrc = read('src/core/gameState.js');
assert.match(gsSrc, /deployCountermeasure/, 'gameState default input must include deployCountermeasure');

console.log(`Countermeasures OK — ${cms.length} modules (${cms.map((m) => m.mods.countermeasure.kind).join(', ')}), system registered, deploy keybind wired, homing-steering integration confirmed.`);
