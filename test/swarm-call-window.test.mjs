import assert from 'node:assert/strict';
import test from 'node:test';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import {
  SWARM_BREATH_TICKS, resetSwarmPressureState, swarmPressureSuppressing,
} from '../src/data/swarmMode.js';
import { ARENA, room, tick, liveHostiles, kill } from './helpers/swarmCourse.mjs';

// Isolate the last two slots of Hot Potato. The Reaver is the real closer, with
// the same contract, stream and hatch as a full round.
function lastCall({ owed = 0, scheduled = false } = {}) {
  const wave = 3, seed = 73311, h = room(seed, wave);
  const source = planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  const schedule = [source.schedule.find(e => e.enemyId === 'reaver_pirate')];
  if (scheduled) schedule.push({ atTick: 30, count: 1, enemyId: 'wasp_swarmer', gateGroup: 'nw', role: 'mass' });
  const plan = { ...source, schedule, swarm: { ...source.swarm, killTarget: 1 + owed } };
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  const [caller] = liveHostiles(h);
  assert.equal(caller.data.lootTableId, 'reaver_pirate');
  const call = () => {
    caller.hull = 1;
    tick(h);
    assert.ok(h.events.some(e => e.event === 'ai:telegraph' && e.payload.kind === 'pack_call'));
  };
  const called = () => liveHostiles(h).filter(e => e.data.calledBy === caller.id);
  return { h, caller, call, called };
}

test('an earned breath ends on time when one scheduled Wasp covers the entire remaining quota', () => {
  const { h, caller } = lastCall({ owed: 1, scheduled: true });
  Object.assign(resetSwarmPressureState(), { holding: true, stored: 3, telegraphed: true });
  kill(h, caller);
  tick(h, SWARM_BREATH_TICKS - 1);
  assert.equal(liveHostiles(h).length, 0);
  assert.equal(swarmPressureSuppressing(), true);
  tick(h, 2);
  assert.equal(swarmPressureSuppressing(), false);
  const [last] = liveHostiles(h);
  assert.equal(last?.data.lootTableId, 'wasp_swarmer');
  kill(h, last);
  tick(h);
  assert.equal(h.sys._cleared, true);
  assert.ok(!h.events.some(e => e.event === 'swarm:stallReleased'));
});

test('killing a caller during its signal cancels only its incoming pack, even when its id is reused', () => {
  const { h, caller, call, called } = lastCall({ owed: 1, scheduled: true });
  call();
  kill(h, caller);
  const next = { ...caller, alive: true, data: {}, occupantGeneration: 2 };
  h.state.entities.set(caller.id, next);
  h.state.entityList.push(next);
  tick(h, h.sys._pending.find(item => item.entry.gateGroup === 'nw').entry.atTick);
  assert.equal(called().length, 0);
  assert.equal(next.data.calledPack, undefined);
  const survivors = liveHostiles(h);
  assert.equal(survivors.length, 1);
  assert.equal(survivors[0].data.swarmGateGroup, 'nw', 'the ordinary group is still owed');
  assert.equal(h.sys._resolved, 1, 'a canceled call pays nothing and kills nobody');
  assert.equal(h.sys._admittedTotal, 2);
  kill(h, survivors[0]);
  tick(h);
  assert.equal(h.sys._cleared, true);
});

test('silencing the final call cannot invent kills or forgive an ordinary reinforcement', () => {
  for (const owed of [0, 1]) {
    const { h, caller, call, called } = lastCall({ owed });
    call();
    kill(h, caller);
    tick(h);
    assert.equal(called().length, 0);
    assert.equal(h.sys._resolved, 1);
    assert.equal(h.sys._cleared, !owed);
    if (owed) {
      const rest = liveHostiles(h);
      assert.equal(rest.length, 1);
      assert.equal(rest[0].data.calledBy, undefined);
      kill(h, rest[0]);
      tick(h);
      assert.equal(h.sys._cleared, true);
    }
    assert.equal(h.sys._admittedTotal, 1 + owed);
    assert.ok(!h.events.some(e => e.event === 'swarm:stallReleased'));
  }
});

test('a lethal hit before its receipt still silences the horn', () => {
  const { h, caller, call, called } = lastCall();
  call();
  caller.alive = false;
  tick(h, 55);
  assert.equal(called().length, 0);
  assert.equal(h.sys._admittedTotal, 1);
  assert.equal(h.sys._cleared, true);
});

test('a routed pack cannot frighten a new ship using an old wingman’s id', () => {
  const { h, caller, call, called } = lastCall();
  call();
  tick(h, 55);
  const [first, second] = called();
  assert.ok(first && second);
  kill(h, first);
  const other = { ...first, alive: true, data: { ai: {} }, occupantGeneration: 2 };
  h.state.entities.set(other.id, other);
  h.state.entityList.push(other);
  h.bus.emit('survivalWave:cohortJoined', { wave: 3, ids: [other.id] });
  kill(h, caller);
  assert.equal(second.data.ai.swarmPanicked, true);
  assert.equal(other.data.ai.swarmPanicked, undefined);
  assert.equal(other.data.ai.forceFlee, undefined);
});
