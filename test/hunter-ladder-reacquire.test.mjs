import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core } from '../src/core/coreSystem.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { createCareerLaddersSystem } from '../src/careers/ladders/careerLadders.js';
import { createLiveCareerLadderBranchesSystem } from '../src/careers/ladders/liveCareerLadderBranches.js';
import {
  HUNTER_LADDER_LOST_TICKS, HUNTER_LADDER_PURSUIT_CONTACT_TICKS,
} from '../src/careers/ladders/hunterLadderDefs.js';
import { makeHostilePirate } from './hunter-origin-fixtures.mjs';

function startPursuit() {
  const state = createGameState(7205);
  state.mode = 'flight';
  const bus = createBus();
  const helpers = {};
  const ladders = createCareerLaddersSystem();
  const branches = createLiveCareerLadderBranchesSystem();
  const ctx = { state, bus, helpers, ladders };
  core.init(ctx);
  state.playerId = helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  ladders.init(ctx);
  branches.init(ctx);
  const leaf = () => state.careers.ladders.hunter;
  const pursuit = () => leaf().steps.doctrine_pursuit.payload;
  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      state.tick++;
      state.simTime += 1 / 60;
      tickSelection(state);
      state.input.selectEdges = [];
      branches.update(1 / 60, state);
    }
  }
  function tabHostile(doctrineId) {
    const mark = helpers.spawnEntity({ ...makeHostilePirate({ doctrineId }), pos: { x: 120, z: 0 } });
    state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }];
    tick();
    assert.equal(state.player.targetId, mark.id);
    return mark;
  }

  assert.ok(ladders.accept('hunter', { ignorePrereqs: true }).ok);
  const first = tabHostile('interceptor_flyby');
  assert.equal(leaf().stepId, 'doctrine_pursuit');
  tick();
  assert.equal(pursuit().pursuitTicks, 1);
  return { state, bus, helpers, first, leaf, pursuit, tick, tabHostile };
}

test('RETRY drops the despawned mark and Tab carries a new legal mark into the next step', () => {
  const { state, bus, helpers, first, leaf, pursuit, tick, tabHostile } = startPursuit();
  helpers.removeEntity(first.id);
  tick(HUNTER_LADDER_LOST_TICKS);
  assert.equal(leaf().status, 'recovering');
  assert.equal(leaf().history.at(-1).code, 'mark_lost');

  state.simTime = leaf().recoverReadyAtS;
  bus.emit('career:ladder:recover', { careerId: 'hunter' });
  tick();
  assert.equal(pursuit().markEntityId, null);
  assert.equal(pursuit().doctrineId, null);
  assert.equal(pursuit().pursuitTicks, 0);
  const second = tabHostile('brawler_commit');
  assert.notEqual(second.id, first.id);
  assert.equal(pursuit().markEntityId, second.id);
  assert.equal(leaf().flags.markEntityId, second.id);
  assert.equal(pursuit().doctrineId, second.data.ai.combatDoctrineId);
  assert.equal(pursuit().lostTicks, 0);
  assert.equal(pursuit().pursuitTicks, 1);
  tick(HUNTER_LADDER_PURSUIT_CONTACT_TICKS - 1);
  assert.equal(leaf().stepId, 'escalation_package');
  assert.equal(leaf().steps.escalation_package.payload.markEntityId, second.id);
});

test('a pilot kill still loses the attempt even when a second hostile is available', () => {
  const { state, bus, helpers, first, leaf, tick } = startPursuit();
  helpers.spawnEntity({ ...makeHostilePirate({ id: 51 }), pos: { x: 130, z: 0 } });
  const hit = createDamageRouter({ state, bus, helpers, catalog: createCombatCatalog() });
  hit({ attackerId: state.playerId, targetId: first.id, packet: { channels: { kinetic: 100000 } } });
  tick(HUNTER_LADDER_LOST_TICKS);
  assert.equal(leaf().status, 'recovering');
  assert.equal(leaf().history.at(-1).code, 'mark_lost');
});
