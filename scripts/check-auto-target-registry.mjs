import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { tab } from '../test/helpers/tabSelect.mjs';
import { autoTargetAssist } from '../src/systems/autoTargetAssist.js';
import { applyFlightKeyEvent } from '../src/systems/input.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DT = 1 / 60;
const restoreGlobals = installHeadlessBrowserStubs();

try {
  assertMainLifecycleWiring();
  const { state, registry, ctx, listeners } = makeRegistryHarness();
  const player = makeShip({ id: 1, team: 0, x: 0, z: 0 });
  const target = makeShip({ id: 2, team: 1, x: 220, z: 0, vel: { x: 0, z: 30 } });
  state.playerId = player.id;
  state.mode = 'flight';
  state.entities.set(player.id, player);
  state.entities.set(target.id, target);
  state.entityList.push(player, target);

  // The auto-target seat ships unbound (pad: LB + D-pad up); the check binds G the way a player's rebind would.
  state.settings.controls = { ...(state.settings.controls || {}), bindings: { ...((state.settings.controls || {}).bindings || {}), autoFire: ['KeyG'] } };
  tab(state); // the one selection: Tab locks the hostile
  assert.equal(state.player.targetId, target.id, 'Tab must lock the hostile');
  const assist = registry.getSystem('autoTargetAssist');
  const inputSys = registry.getSystem('input');
  assert(assist, 'registry must expose the shipped G auto-target system');
  assert(inputSys, 'registry must expose the input reducer that samples G');

  const step = () => {
    inputSys.update(DT, state);
    assist.update(DT, state);
  };
  const pressG = () => {
    applyFlightKeyEvent(inputSys, { code: 'KeyG', pressed: true });
    step();
    applyFlightKeyEvent(inputSys, { code: 'KeyG', pressed: false });
    step();
  };
  pressG();
  assert.equal(state.input.autoFire, true, 'G must enable auto-target through the input reducer');

  assist.update(DT, state);
  // The pointer (aimWorld) is raw; the lead is published on state.player.aimLead.
  assert(state.player.aimLead.valid && state.player.aimLead.dz > 0,
    'the registry-owned update must lead a moving target');

  // Draw-to-fly was removed by the owner 12-07: the stick only leads aim, it flies no drawn path.
  console.log('[PASS] registry G toggle -> lead aim');

  pressG();
  assert.equal(state.input.autoFire, false, 'a second G press must disable auto-target');

  assert(!assist._onKeyDown && !assist._onKeyUp, 'the worker assist attaches no G DOM handlers');
  const keydownBeforeDestroy = listeners.get('keydown')?.size || 0;
  registry.dispose();
  assert((listeners.get('keydown')?.size || 0) <= keydownBeforeDestroy,
    'runtime.dispose leaves no G listener behind');
  autoTargetAssist.init.call(assist, ctx);
  const keydownAfterReinit = listeners.get('keydown')?.size || 0;
  autoTargetAssist.destroy.call(assist);
  assert((listeners.get('keydown')?.size || 0) <= keydownAfterReinit,
    're-init/destroy must not stack G listeners');
  console.log('[PASS] registry teardown + re-init listener lifecycle');
} finally {
  restoreGlobals();
}

console.log('Auto-target registry checks OK');

function busOn(bus, event, handler) {
  bus.on(event, handler);
}

function keyEvent(code) {
  return {
    code,
    target: null,
    preventDefault() {},
    stopImmediatePropagation() {},
  };
}

function assertMainLifecycleWiring() {
  const mainSource = readFileSync(join(ROOT, 'src/main.js'), 'utf8');
  // The runtime closer owns teardown order (detachProducers -> registry.destroy); beforeunload calls it.
  assert.match(mainSource, /detachProducers:\s*\(\)\s*=>\s*registry\.destroy\(\)/,
    'main.js must hand registry.destroy to the runtime closer');
  assert.match(mainSource, /beforeunload[\s\S]*closeRuntime\(\)/,
    'main.js must wire beforeunload -> the runtime closer');
  assert.match(mainSource, /resetCombatInputMode\(state, registry\)/,
    'main.js must clear auto-target on new/load entry');
  const bootSource = readFileSync(join(ROOT, 'src/core/newGameBoot.js'), 'utf8');
  assert.match(bootSource, /function resetCombatInputMode[\s\S]*input\.autoFire', false/,
    'resetCombatInputMode must turn auto-fire off');
  console.log('[PASS] main lifecycle resets auto-target and destroys listeners');
}

function makeShip({ id, team, x, z, vel = { x: 0, z: 0 } }) {
  return {
    id,
    type: 'ship',
    alive: true,
    collides: true,
    team,
    radius: 8,
    pos: { x, y: 0, z },
    prevPos: { x, y: 0, z },
    rot: 0,
    prevRot: 0,
    bank: 0,
    prevBank: 0,
    pitch: 0,
    prevPitch: 0,
    vel: { x: vel.x, z: vel.z },
    cap: 100,
    data: { weapons: [{ projSpeed: 360 }], combat: {}, ai: { huntPlayer: team === 1 }, derived: { cap: 100, mass: 120 } },
  };
}

function makeRegistryHarness() {
  const state = createGameState(0xa0701e01);
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  const registry = createAuthoritativeRuntime({ state, bus, helpers, nodeSafeOnly: true, stepMode: 'worker' });
  return { state, registry, ctx, listeners: globalThis.__sfListenerMap };
}

function installHeadlessBrowserStubs() {
  const previous = {
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    innerWidth: globalThis.innerWidth,
    innerHeight: globalThis.innerHeight,
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
  };
  const listeners = new Map();
  globalThis.__sfListenerMap = listeners;
  globalThis.addEventListener = (type, fn) => {
    let set = listeners.get(type);
    if (!set) listeners.set(type, set = new Set());
    set.add(fn);
  };
  globalThis.removeEventListener = (type, fn) => listeners.get(type)?.delete(fn);
  globalThis.innerWidth = 800;
  globalThis.innerHeight = 600;
  let now = 1000;
  globalThis.performance = { now: () => now };
  globalThis.__setRegistryNow = (value) => { now = value; };
  const elementStub = () => ({
    style: {},
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {},
    remove() {},
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
  });
  globalThis.document = {
    getElementById: elementStub,
    createElement: elementStub,
    addEventListener() {},
    removeEventListener() {},
    body: { classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
  };
  globalThis.window = globalThis;
  return () => {
    globalThis.addEventListener = previous.addEventListener;
    globalThis.removeEventListener = previous.removeEventListener;
    globalThis.innerWidth = previous.innerWidth;
    globalThis.innerHeight = previous.innerHeight;
    globalThis.document = previous.document;
    globalThis.window = previous.window;
    globalThis.performance = previous.performance;
    delete globalThis.__sfListenerMap;
    delete globalThis.__setRegistryNow;
  };
}
