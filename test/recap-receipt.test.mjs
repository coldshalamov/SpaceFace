import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { crucibleResultsScreen, swarmBuildReceipt } from '../src/ui/screens/crucible.js';
import { installDom } from './helpers/mini-dom.mjs';

test('the last hand survives a delayed plate, stays private and can be copied without clipboard permission', async t => {
  const state = createGameState(4252591);
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.nextEntityId = 2;
  const bus = createBus();
  const ctx = { state, bus, helpers: {}, registry: { get: k => k === 'survivalResults' ? survivalResults : null } };
  runSession.init(ctx);
  survivalResults.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4252591, arenaId: 'helios_core' });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 'test', tick: 0 });
    from = next;
  }
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [], instanceId: 'PRIVATE-INSTANCE' }];
  state.run.wave = 5;
  state.run.pilot = { points: {}, banked: 0, offer: null, nodes: ['gunner_bounce',
    ...Array(4).fill('gunner_plus_shot'), 'PRIVATE-SAVE', ...Array(6).fill('conjurer_strong_mind')] };
  noteSwarmPilotAction(state);
  bus.emit('player:death', { direction: 'AFT', attacker: 'PRIVATE-PLAYER', recoverable: true });
  const result = survivalResults.lastResult();
  assert.equal(result.outcome, 'defeat');
  state.run.pilot.nodes.length = 0;
  const receipt = swarmBuildReceipt(result);
  assert.match(receipt, /Hitch.*Foundry.*Round 5/);
  assert.match(receipt, /Shot 3/);
  assert.match(receipt, /Bounce 1/);
  // 54e7f92e03 (CONTENT-CARDS-DO-TABLE): ranked cards stop at 3, Strong Mind included.
  assert.match(receipt, /Strong Mind 3/);
  assert.doesNotMatch(receipt, /PRIVATE|4252591|ship_|ROOM1|SFC1|\n/);
  assert.equal(swarmBuildReceipt({ ...result, swarmBuild: null }), null);

  const { document, restore } = installDom();
  const screen = Object.create(crucibleResultsScreen);
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    screen.dispose();
    restore();
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  });
  const writes = [];
  let permitted = true;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: {
    async writeText(text) {
      if (!permitted) throw new Error('denied');
      writes.push(text);
    },
  } } });
  const root = document.body.appendChild(document.createElement('div'));
  state.ui.screenStack = ['crucibleResults'];
  screen.mount(root, ctx);
  const again = root.querySelector('.sf-runover__again');
  assert.equal(document.activeElement, again);
  root.querySelector('.sf-runover__share-toggle').click();
  const copy = [...root.querySelectorAll('button')].find(button => button.textContent === 'Copy build');
  copy.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [receipt]);
  assert.equal(document.activeElement, again);
  permitted = false;
  copy.click();
  await new Promise(resolve => setImmediate(resolve));
  const field = root.querySelector('[aria-label="Build line"]');
  assert.equal(field.value, receipt);
  assert.equal(field.readOnly, true);
  assert.equal(document.activeElement, field);
});
