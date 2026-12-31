// D57: save/load inside a reinforcement call→arrival window used to drop the pending
// squad silently — and the caller's persisted _calledReinforcements latch meant it could
// never call again. The load pass now clears the latch only for callers whose call never
// produced a surviving squad (delivered stamp, caller-tagged member, or a member inside
// the leash for saves written before the tag), preserving the once-ever contract for
// callers whose squads did arrive.
//
// Harness mirrors test/sg06-reinforcement-arrival-tell.test.mjs.

import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { aiEncounter } from '../src/systems/aiEncounter.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { save } from '../src/save/saveSystem.js';
import * as tacticalSave from '../src/ai/tacticalRuntimeSave.js';
import { DT, makeShipSpec, step, eventsOf } from './helpers/tacticalIngress.mjs';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { loadScenarioContract } from '../src/sim/runtime/simScenarioDriver.js';

function makeHarness() {
  const state = createGameState(0x4706e057);
  state.mode = 'flight';
  const busEvents = [];
  const bus = {
    on() { return () => {}; },
    emit(event, payload) { busEvents.push({ event, payload }); },
    queue(event, payload) { this.emit(event, payload); },
    flush() {},
  };
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  const h = {
    state, bus, busEvents, helpers, ctx,
    core: Object.create(core),
    aiPorts: Object.create(aiPorts),
    aiEncounter: Object.create(aiEncounter),
  };
  h.core.init(ctx);
  h.aiPorts.init(ctx);
  h.aiEncounter.init(ctx);
  const player = h.helpers.spawnEntity(makeShipSpec({ team: 0, x: 25, z: -15, role: 'player_anchor' }));
  state.playerId = player.id;
  buildStepSpatialQuery(state);
  return h;
}

function makeCaller(h, { x = 400, z = 0 } = {}) {
  const caller = h.helpers.spawnEntity(makeShipSpec({ team: 1, x, z, role: 'sg06_caller' }));
  caller.data.reinforcements = { packageId: 'fixture_wing_pair', hullThreshold: 0.3 };
  caller.hull = Math.floor(caller.hullMax * 0.2);
  buildStepSpatialQuery(h.state);
  return caller;
}

function reconcile(state, remap = null) {
  const saver = Object.create(save);
  saver.state = state;
  saver._reconcileReinforcementLatches(remap);
}

test('a spawned squad member stamps its caller and carries the caller link', () => {
  const h = makeHarness();
  const caller = makeCaller(h);
  h.aiEncounter.update(DT, h.state); // authored scan: hull below threshold → the call fires
  step(h, 1); // fixture delayTicks 1 → squad lands

  assert.equal(caller.data.ai._reinforcementsDelivered, true, 'arrival stamps the caller');
  const member = h.state.entityList.find((e) => e.data && e.data.ai && e.data.ai.spawnContext === 'sg06_reinforcement');
  assert.ok(member, 'squad member exists');
  assert.equal(member.data.encounter.callerId, caller.id, 'the spawned member links back to its caller');
});

test('reconcile clears the latch only when the call produced no surviving squad', () => {
  const h = makeHarness();
  const lost = makeCaller(h, { x: 400 });
  lost.data.ai = { _calledReinforcements: true }; // announced, pending queue died in the rebuild

  const delivered = makeCaller(h, { x: 4000 });
  delivered.data.ai = { _calledReinforcements: true, _reinforcementsDelivered: true }; // squad arrived (and maybe died) before the save

  const tagged = makeCaller(h, { x: 8000 });
  tagged.data.ai = { _calledReinforcements: true };
  const oldTaggedId = 'save_id_of_tagged';
  const taggedMember = h.helpers.spawnEntity(makeShipSpec({ team: 1, x: 9999, z: 0, role: 'sg06_member' }));
  taggedMember.data.ai = { spawnContext: 'sg06_reinforcement' };
  taggedMember.data.encounter = { owner: 'sg06', commandSeq: 7, packageId: 'fixture_wing_pair', callerId: oldTaggedId };
  const remap = new Map([[String(oldTaggedId), tagged.id]]);

  const legacy = makeCaller(h, { x: 12000 });
  legacy.data.ai = { _calledReinforcements: true };
  const legacyMember = h.helpers.spawnEntity(makeShipSpec({ team: 1, x: 12050, z: 0, role: 'sg06_member' }));
  legacyMember.data.ai = { spawnContext: 'sg06_reinforcement' };
  legacyMember.data.encounter = { owner: 'sg06', commandSeq: 3, packageId: 'fixture_wing_pair' }; // pre-tag save: no callerId

  const far = makeCaller(h, { x: 20000 });
  far.data.ai = { _calledReinforcements: true };
  const farMember = h.helpers.spawnEntity(makeShipSpec({ team: 1, x: 20000 + 5000, z: 0, role: 'sg06_member' }));
  farMember.data.ai = { spawnContext: 'sg06_reinforcement' };
  farMember.data.encounter = { owner: 'sg06', commandSeq: 9, packageId: 'fixture_wing_pair' }; // untagged, outside leash

  h.state.aiEncounter = { schemaVersion: 1, nextSeq: 4, commands: [{ type: 'request_reinforcement' }], owner: {} };
  buildStepSpatialQuery(h.state);
  reconcile(h.state, remap);

  assert.deepEqual(h.state.aiEncounter.commands, [], 'a call from before the load is never answered after it');
  assert.equal(h.state.aiEncounter.owner, undefined, 'the encounter owner starts clean after a load');
  assert.equal(lost.data.ai._calledReinforcements, false, 'lost squad re-arms the call');
  assert.equal(delivered.data.ai._calledReinforcements, true, 'delivered stamp keeps the once-ever latch');
  assert.equal(tagged.data.ai._calledReinforcements, true, 'caller-tagged member counts through the id remap');
  assert.equal(taggedMember.data.encounter.callerId, tagged.id, 'the next save names the rebound caller');
  assert.equal(h.state.aiEncounter.nextSeq, 10, 'advance past the highest live squad, regardless of order');
  assert.equal(legacy.data.ai._calledReinforcements, true, 'untagged member inside the leash counts (pre-tag saves)');
  assert.equal(far.data.ai._calledReinforcements, false, 'untagged member outside the leash does not count');
});

test('after load reconciliation a stranded caller calls again and the squad arrives', () => {
  const h = makeHarness();
  const caller = makeCaller(h);
  h.aiEncounter.update(DT, h.state);
  assert.equal(eventsOf(h, 'ai:reinforcementScheduled').length, 1, 'first call fires');
  assert.equal(caller.data.ai._calledReinforcements, true);

  // The save/load seam: pending queue and owner state are rebuilt transient.
  h.state.aiEncounter = { schemaVersion: 1, nextSeq: 1, commands: [] };
  reconcile(h.state, null);
  assert.equal(caller.data.ai._calledReinforcements, false, 'lost squad re-arms the caller');

  h.aiEncounter.update(DT, h.state);
  assert.equal(eventsOf(h, 'ai:reinforcementScheduled').length, 2, 'the caller calls again after the rebuild');
  step(h, 1);
  assert.equal(eventsOf(h, 'ai:reinforcementSpawned').length, 2, 'the re-called squad lands');
  assert.equal(caller.data.ai._reinforcementsDelivered, true);
});

test('only a director call with nobody landed is refunded in the save, once and under the cap', () => {
  const director = budget => ({ config: { maxReinforcementBudget: 4 },
    state: { phase: 'build', reinforcementBudget: budget, reinforcementCooldown: 180, lastReinforceTick: 50 } });
  const saved = (d, pendingReinforcements, spawned = []) => {
    const state = tacticalSave.directorForSave(d, { owner: { pendingReinforcements, spawned } });
    return [state.reinforcementBudget, state.reinforcementCooldown];
  };
  const pair = (commandSeq, callerId = null) => [{ commandSeq, callerId }, { commandSeq, callerId }];
  const d = director(2);
  assert.deepEqual(saved(d, pair(5)), [3, 0], 'two ships of one call give back one point');
  assert.deepEqual(saved(d, pair(5)), [3, 0], 'a second save of the same moment reads the same');
  assert.deepEqual([d.state.reinforcementBudget, d.state.reinforcementCooldown], [2, 180]);
  assert.deepEqual(saved(d, []), [2, 180], 'nothing waiting, nothing back');
  assert.deepEqual(saved(d, pair(5, 'ship_9')), [2, 180], 'a ship made that call, so the director never paid for it');
  assert.deepEqual(saved(d, [pair(5)[0]], [{ commandSeq: 5 }]), [2, 180], 'half the pair landed, so the call was answered');
  assert.deepEqual(saved(director(4), pair(5)), [4, 0], 'never above the cap');
  assert.equal(tacticalSave.directorForSave(d, null), d.state);
});

test('Continue keeps the living Vael wing and gives the next arrivals a distinct squad', async t => {
  const host = await bootSimHost({
    seed: 47, boot: { kind: 'scenario47a' },
    scenarioContract: loadScenarioContract('src/data/scenarios/47a.scenario.json').document,
  });
  t.after(() => host.dispose());
  const { state, registry, runtime } = host;
  await host.enterFlight({ steps: 24 });
  const call = () => runtime.getHelpers().aiEncounter.issue({
    type: 'request_reinforcement', tick: state.tick, packageId: 'vael_wing_pair',
  });
  const wing = () => state.entityList.filter(e => e.alive && e.data?.ai?.spawnContext === 'sg06_reinforcement');
  call();
  await host.step(96);
  assert.equal(wing().length, 2);
  const [survivor, casualty] = wing();
  const first = survivor.data.ai.squadId;
  registry.get('combat').kill(casualty, state.playerId);
  call();
  await host.step(1);
  assert.equal(state.aiEncounter.owner.pendingReinforcements.length, 2);
  // The director has paid for the pair that is still on its way.
  const paid = registry.get('tacticalAI').brain.director.state;
  paid.reinforcementBudget = 1;
  paid.reinforcementCooldown = 200;
  const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('vael')));
  const carrier = envelope.data.entities.persistent.find(row => row.id === survivor.id);
  assert.equal(carrier.occupantGeneration, survivor.occupantGeneration,
    'assigning a world record on save must keep the life used by tactical memory');
  assert.equal(paid.reinforcementBudget, 1, 'saving takes nothing back in the game being flown');
  assert.equal(paid.reinforcementCooldown, 200);
  assert.ok((await host.reload(envelope)).ok);
  const refunded = registry.get('tacticalAI').brain.director.state;
  assert.notEqual(refunded, paid);
  assert.equal(refunded.reinforcementBudget, 2, 'the load drops the waiting call, so its price comes back');
  assert.equal(refunded.reinforcementCooldown, 0, 'and the director may call again');
  assert.deepEqual(wing().map(e => e.data.ai.squadId), [first]);
  assert.equal(wing()[0].hull, survivor.hull);
  assert.ok(wing()[0].data.worldRecordId);
  call();
  await host.step(96);
  const squads = wing().map(e => e.data.ai.squadId);
  assert.equal(squads.length, 3, 'only the survivor and the new pair arrive');
  assert.equal(squads.filter(id => id === first).length, 1);
  assert.equal(new Set(squads).size, 2);
});
