// Worker New Game prepares physics exactly once, and refuses the world when the backend is unavailable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runNewGameSimBoot } from '../src/core/newGameBoot.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

function element() {
  return {
    children: [], style: {}, dataset: {}, textContent: '', innerHTML: '',
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    appendChild() {}, prepend() {}, remove() {}, setAttribute() {},
    getAttribute: () => null, hasAttribute: () => false, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, querySelector: () => null,
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
  };
}

globalThis.document = {
  getElementById: () => null, querySelector: () => null,
  head: element(), body: element(), documentElement: null,
  createElement: () => element(),
};

function workerBoot(opts, physicsReady) {
  const state = createGameState(47);
  state.mode = 'loading';
  const bus = createBus();
  const calls = [];
  const systems = new Map([
    ['world', { enterSector() {} }],
    ['physics', { async prepareBackend() { calls.push('physics prepared'); return physicsReady; } }],
  ]);
  const helpers = { spawnEntity(spec) {
    const entity = { id: state.nextEntityId++, ...spec };
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  } };
  const boot = runNewGameSimBoot({ state, bus, helpers, registry: systems,
    opts: { seed: 47, ...opts }, awaitPhysicsPrep: true });
  return { boot, calls };
}

test('worker New Game refuses a physics preparation that settles false', async () => {
  const { boot, calls } = workerBoot({}, false);
  await assert.rejects(boot, {
    code: 'PHYSICS_BACKEND_UNAVAILABLE', stage: 'physics-authority',
  });
  assert.deepEqual(calls, ['physics prepared'], 'a refused world must not warm a capture');
});

test('worker Swarm and Adventure boots prepare physics once and run no capture warm-up', async () => {
  const swarm = workerBoot({ crucibleLaunch: true, crucibleSetup: {
    survivalRuleset: SWARM_RULESET, survivalSetup: { hullId: 'ship_kestrel' },
  } }, true);
  assert.deepEqual(await swarm.boot, { ok: true });
  assert.deepEqual(swarm.calls, ['physics prepared']);

  const adventure = workerBoot({}, true);
  assert.deepEqual(await adventure.boot, { ok: true });
  assert.deepEqual(adventure.calls, ['physics prepared']);
});
