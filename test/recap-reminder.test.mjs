import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { buildDefeatReceipt } from '../src/combat/playerDefeat.js';
import { clearCrucibleSetup, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { mountSwarmTeaching, queueSwarmRetryCounter, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';
import { installDom } from './helpers/mini-dom.mjs';

function lostToRaider(t) {
  const { document, restore } = installDom();
  const state = createGameState(42);
  state.playerId = 1;
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 }, data: { defId: 'ship_kestrel' } };
  state.entities.set(1, player);
  state.entities.set(2, { id: 2, type: 'ship', pos: { x: 40, z: 0 }, data: { lootTableId: 'tether_control_raider' } });
  const setup = swarmPlaySetup({ seed: 42, arenaId: 'helios_core' });
  const result = { ruleset: 'swarm', seed: 42, arenaId: setup.arenaId, wave: 9, outcome: 'defeat',
    defeat: buildDefeatReceipt(state, player, 2) };
  state.ui.screenStack = ['crucibleResults'];
  state.run = { ...result, kind: 'survival', phase: 'ended' };
  const bus = createBus();
  const lane = mountSwarmTeaching({ state, bus });
  t.after(() => {
    lane.destroy();
    resetSwarmTeachingSession();
    clearCrucibleSetup();
    restore();
  });
  function start(next) {
    state.run = { kind: 'survival', ruleset: 'swarm', seed: next.seed, arenaId: next.arenaId, wave: 1, phase: 'active' };
    bus.emit('run:started', { kind: 'survival', ruleset: 'swarm', seed: next.seed });
    bus.emit('run:waveStarted', { wave: 1 });
  }
  return { document, state, bus, result, setup, lane, start };
}

test('Again uses the one existing line for the confirmed hook counter and retires it on escape', t => {
  const { document, state, bus, result, setup, lane, start } = lostToRaider(t);
  requestCrucibleRun(bus, setup, 'swarm');
  const root = document.body.appendChild(document.createElement('div'));
  const screen = Object.create(crucibleResultsScreen);
  screen.mount(root, { state, bus, registry: { get: k => k === 'survivalResults' ? { lastResult: () => result } : null } });
  let next = null;
  bus.on('game:new', ({ crucibleSetup }) => { next = crucibleSetup.survivalSetup; });
  root.querySelector('.sf-runover__again').click();
  screen.dispose();
  start(next);
  assert.deepEqual(lane.liveIds(), ['swarm:round:1']);
  assert.match(lane.laneEl().textContent, /Tether-Control Raider.*Tow it into its own hazard/);
  bus.emit('tether:broken', { ownerId: 1, targetId: 2 });
  assert.equal(lane.visibleId(), 'swarm:round:1', 'cutting your own tether is not an escape');
  bus.emit('tether:broken', { ownerId: 2, targetId: 1 });
  assert.equal(lane.visibleId(), null);
  start(next);
  assert.equal(lane.visibleId(), null, 'no repeated hint or replayed first lesson');
});

test('a different room, leaving for home and an unknown cause each discard the reminder', t => {
  const { result, setup, bus, lane, start } = lostToRaider(t);
  queueSwarmRetryCounter(result, setup);
  start({ ...setup, arenaId: 'the_hive' });
  assert.doesNotMatch(lane.laneEl().textContent, /Tether-Control Raider/);
  start(setup);
  assert.equal(lane.visibleId(), null);
  queueSwarmRetryCounter(result, setup);
  bus.emit('game:exitToMenu');
  start(setup);
  assert.equal(lane.visibleId(), null);
  queueSwarmRetryCounter({ ...result, defeat: { source: { kind: 'unknown', label: 'Tether-Control Raider' } } }, setup);
  start(setup);
  assert.equal(lane.visibleId(), null);
});
