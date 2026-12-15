// Drive the browser entry point with a real worker global, including Rapier's self.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { snapshotSimState } from '../../src/core/simSnapshot.js';
import { hashSnapshot } from '../../src/sim/runtime/simScenarioDriver.js';
import { createSimCommandRing, pushLaneCommand } from '../../src/sim/runtime/simCommandChannel.js';
import { plantsRuntime } from '../../src/systems/plants/plantsRuntime.js';

const { opts, prepareCount } = workerData;
const scenarioContract = JSON.parse(readFileSync(new URL('../../src/data/scenarios/47a.scenario.json', import.meta.url)));
let plants;
let starts = 0;
const initPlants = plantsRuntime.init;
plantsRuntime.init = function (ctx) {
  starts++;
  plants = this;
  return initPlants.call(this, ctx);
};

globalThis.self = globalThis;
const posts = [];
let pending;
globalThis.postMessage = message => {
  posts.push(message.kind);
  if (message.kind === 'error') pending.reject(new Error(message.stack || message.message));
  else if (pending && message.seq === pending.seq) pending.resolve(message);
};
await import('../../src/core/wholeSimBrowserWorker.js');
let seq = 0;
function send(data) {
  pending = { ...Promise.withResolvers(), seq: ++seq };
  self.onmessage({ data: { ...data, seq } });
  return pending.promise;
}

for (let i = 0; i < prepareCount; i++) {
  assert.deepEqual(await send({ kind: 'prepare' }), { kind: 'prepared', seq });
}
assert.deepEqual(posts, ['boot', ...Array(prepareCount).fill('prepared')]);
assert.equal(starts, 0);
assert.equal(typeof globalThis.localStorage, 'undefined');
const ready = await send({ kind: 'init', profile: 'production', seed: opts.seed, scenarioContract,
  clockMode: 'worker-local', timeScale: 0, settings: {} });
assert.equal(ready.kind, 'ready');
assert.equal(starts, 1);
const { state } = plants._ctx;
assert.equal(state.tick, 0);
const subscriptions = [...plants._eventHub.keys()].sort();
assert.ok(subscriptions.includes('physics:impact') && subscriptions.includes('entity:killed'));
assert.ok(plants._boundPlants.length > 0);
assert.equal(new Set(plants._boundPlants).size, plants._boundPlants.length);

const ring = createSimCommandRing();
let ackEnd = ready.initRebuild?.end ?? 0;
let tick = 0;
async function advance(steps, ...commands) {
  for (const command of commands) pushLaneCommand(ring, command);
  const reply = await send({ kind: 'tick', tick: ++tick, steps, ackEnd, commands: ring.drain() });
  assert.equal(reply.kind, 'tickDone');
  ackEnd = reply.journal?.end ?? reply.rebuild?.end ?? ackEnd;
  return reply;
}
const boot = await advance(0, { kind: 'mode', mode: 'loading' },
  { kind: 'rpc', id: 'start', op: 'newGameBoot', args: { opts } });
assert.equal(boot.rpcAcks.find(row => row.id === 'start')?.result?.ok, true);
const first = await advance(1, { kind: 'mode', mode: 'flight' });
assert.equal(first.stepsExecuted, 1);
assert.equal(state.tick, 1);
assert.equal(starts, 1);
const result = { hash: await hashSnapshot(snapshotSimState(state)), subscriptions,
  plants: plants._boundPlants.length, ruleset: state.run?.ruleset, mode: state.mode };
await send({ kind: 'shutdown' });
parentPort.postMessage(result);
