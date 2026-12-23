// A press that comes down always bites. A later round holds the room for its first seconds, so the
// round's crusher is drawn at rest for as long as the sim holds it and strikes on the sim's tick
// afterwards. This drives the live room (the survival arena owner releasing and ticking its toys),
// the renderer's receiver for the press cues and the live Foundry set.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { getCombatKernel } from '../src/combat/kernel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { crusherPhase } from '../src/data/arenaModuleLibrary.js';
import { FOUNDRY_CRUSHER_WAVE_PERIOD, planFoundryToys } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_CRUSHER_PRESS, planFoundryHall } from '../src/data/foundryHall.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_LIVE_PRESS_IDS } from '../src/render/arenaSets/foundryStencils.js';
import { rendererFoundrySet } from '../src/render/rendererFoundrySet.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { FOUNDRY_PRESS_CUE_EVENT } from '../src/systems/foundryGate.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { survivalArena } from '../src/systems/survivalArena.js';

const DT = 1 / 60;
const HOLD_S = 6;

function room() {
  const hall = planFoundryHall({ at: { x: 700, z: -650 } });
  const wave = FOUNDRY_CRUSHER_WAVE_PERIOD;
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave, phase: 'active' });
  const bus = createBus();
  const ctx = { state, bus, helpers: {} };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: hall.start }), id: 1, alive: true };
  state.entities.set(pilot.id, pilot);
  state.playerId = pilot.id;
  getCombatKernel(ctx).setKillHandler((victim) => { victim.alive = false; });
  const toys = planFoundryToys({ phase: 'idle', at: hall.at,
    lane: { x: 1, z: 0 }, across: { x: 0, z: 1 }, spin: 0, wave, seed: 4, hall });
  const crusher = toys.find((toy) => toy.id === 'foundry_crusher');
  assert.ok(crusher && crusher.ram !== true, 'this round brings the crusher');
  const owner = Object.assign(Object.create(survivalArena), {
    ctx, bus, state, _hall: { hall, machineStartedAt: 0 }, _toys: toys, _installedAt: 0,
    _deferredFields: [], _deferredUntil: HOLD_S,
  });
  const tick = () => {
    state.tick += 1;
    state.simTime += DT;
    owner._releaseRoundFields(state);
    owner._tickToys(DT, state);
  };
  return { state, bus, toys, crusher, tick, held: () => owner._deferredFields != null };
}

/** A Foundry set with the room installed, read at the round crusher's ram. */
function drawn(t, toys) {
  const set = createFoundrySet(new THREE.Scene());
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 1, 5000);
  camera.position.set(0, 200, 220);
  camera.updateMatrixWorld();
  const rams = set.root.getObjectByName('Foundry press rams');
  const index = [...FOUNDRY_LIVE_PRESS_IDS].indexOf(FOUNDRY_CRUSHER_PRESS.id);
  const pose = new THREE.Matrix4();
  const height = () => { rams.getMatrixAt(index, pose); return pose.elements[13]; };
  const rest = height();
  set.installArenaToys(toys, 0, 0, []);
  return {
    set,
    frame(simTime) { set.frame(DT, null, { camera, simTime }); return height() - rest; },
  };
}

test('the round crusher waits while the room is held and strikes on the tick the sim does', (t) => {
  const { state, bus, toys, crusher, tick, held } = room();
  const view = drawn(t, toys);
  // What the same press looks like on the shared clock from the first tick: the sim never held it.
  const free = drawn(t, toys);
  free.set.pressSpoke(FOUNDRY_CRUSHER_PRESS.id);
  const renderer = { _foundrySet: view.set, _foundryArenaToyInstall: {} };
  const cues = [];
  bus.on(FOUNDRY_PRESS_CUE_EVENT, (payload) => {
    assert.equal(projectBridgeEvent(FOUNDRY_PRESS_CUE_EVENT, payload).dropped, false, 'the cue crosses from the worker');
    cues.push({ ...payload, at: state.simTime });
    rendererFoundrySet._onFoundryPressCue.call(renderer, payload);
  });

  let freeMovedWhileHeld = false;
  let firstMove = null;
  let firstSurge = null;
  let lowest = 0;
  while (state.simTime < 18) {
    tick();
    const drop = view.frame(state.simTime);
    const shared = free.frame(state.simTime);
    if (held()) {
      assert.equal(drop, 0, `the held press moved at ${state.simTime.toFixed(3)} s`);
      if (shared !== 0) freeMovedWhileHeld = true;
      continue;
    }
    if (drop !== 0) firstMove ??= state.simTime;
    if (firstSurge == null && crusherPhase(crusher, state.simTime).phase === 'surge') firstSurge = state.simTime;
    if (firstMove != null) assert.ok(Math.abs(drop - shared) < 1e-3, `off the shared clock at ${state.simTime.toFixed(3)} s`);
    lowest = Math.min(lowest, drop);
  }
  assert.equal(freeMovedWhileHeld, true, 'the clock ran a whole stroke while the room was held');
  const spoke = cues.filter((cue) => cue.id === FOUNDRY_CRUSHER_PRESS.id);
  const warning = spoke.find((cue) => cue.phase === 'warning');
  const surge = spoke.find((cue) => cue.phase === 'surge');
  assert.ok(warning && surge, 'the sim ran the press after the release');
  assert.ok(firstMove >= warning.at && firstMove < warning.at + 3 * DT, `drawn ${firstMove}, sim ${warning.at}`);
  assert.equal(surge.at, firstSurge);
  assert.ok(lowest < 0, 'the drawn ram came down');
});

test('a set rebuilt after the press has spoken still draws it', (t) => {
  const { toys } = room();
  const install = { toySpecs: toys, installedAtSim: 0 };
  const renderer = { _foundrySet: null, _foundryArenaToyInstall: install };
  rendererFoundrySet._onFoundryPressCue.call(renderer, { id: FOUNDRY_CRUSHER_PRESS.id, phase: 'warning' });
  const view = drawn(t, toys);
  rendererFoundrySet._replayFoundryPressCues.call(renderer, view.set);
  assert.notEqual(view.frame(1.5), 0, 'the warning cocks the ram up');
});
