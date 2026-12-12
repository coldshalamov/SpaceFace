import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { bindFirstHourVerbs, loadCrucibleMeta } from '../src/systems/survivalRecords.js';
import { collectSimInitStorageKeys } from '../src/runtime/simWorkerChannel.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { BEATS } from '../src/systems/onboarding.js';
import { fakeDom } from './helpers/fake-dom.mjs';
import { mountSwarmTeaching, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';

function storage() {
  const values = new Map();
  return { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) };
}

test('successful throws are saved and the next Swarm run skips their card', () => {
  const store = storage(); globalThis.localStorage = store;
  const state = createGameState(7); state.playerId = 1;
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 4 };
  const bus = createBus(); const unbind = bindFirstHourVerbs(bus, state);
  const doc = fakeDom(); doc.body = doc._make('body'); globalThis.document = doc;
  const lane = mountSwarmTeaching({ state, bus });
  try {
    bus.emit('run:waveStarted', { wave: 4 });
    assert.ok(lane.liveIds().includes('swarm:round:4'), 'fresh pilot sees the throw lesson');
    resetSwarmTeachingSession();
    for (let i = 0; i < 3; i++) bus.emit('combat:collisionConsequence', {
      targetId: 2, otherId: 3, provenance: { actorId: 1, tag: 'massline_throw', appliedTick: i },
    });
    assert.equal(loadCrucibleMeta().verbsDone.throw, 3);
    bus.emit('run:waveStarted', { wave: 4 });
    assert.ok(!lane.liveIds().includes('swarm:round:4'), 'returning pilot skips the throw lesson');
  } finally { lane.destroy(); unbind(); resetSwarmTeachingSession(); delete globalThis.document; delete globalThis.localStorage; }
});

test('saved uses reach Adventure on the first new game after worker startup', async () => {
  const store = storage(); globalThis.localStorage = store;
  const bus = createBus(); const unbind = bindFirstHourVerbs(bus, { playerId: 1 });
  for (let i = 0; i < 3; i++) {
    bus.emit('tether:latched', { targetId: 2, sourceId: 1 });
    bus.emit('combat:collisionConsequence', { targetId: 2, otherId: 3, provenance: { actorId: 1, tag: 'massline_throw', appliedTick: i } });
  }
  unbind();
  const snapshot = collectSimInitStorageKeys({ storage: store });
  const lane = createSimHost();
  try {
    const init = await lane.init({ profile: 'production', seed: 4242, ...snapshot, scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
    const ring = createSimCommandRing();
    pushLaneCommand(ring, { kind: 'mode', mode: 'loading' });
    pushLaneCommand(ring, { kind: 'rpc', id: 'new', op: 'newGameBoot', args: { opts: {} } });
    const boot = await lane.tick({ tick: 1, steps: 0, ackEnd: init.initRebuild?.end ?? 0, commands: structuredClone(ring.drain()) });
    assert.equal(boot.rpcAcks.find(row => row.id === 'new')?.ok, true);
    pushLaneCommand(ring, { kind: 'mode', mode: 'flight' });
    await lane.tick({ tick: 2, steps: 0, commands: structuredClone(ring.drain()) });
    const ob = lane.host.state.onboarding;
    assert.ok(ob.beatDoneAt.rope != null, 'saved rope use skipped the rescue lesson');
    assert.ok(ob.beatDoneAt.raider != null || BEATS[ob.currentBeat]?.key === 'dock', 'saved throws skip the raid lesson');
  } finally { lane.shutdown(); delete globalThis.localStorage; }
});
