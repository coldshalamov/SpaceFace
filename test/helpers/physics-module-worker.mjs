// Run the actual browser entry. A worker that reads/compiles a second copy
// instead of instantiating the posted modules must fail this test.
import assert from 'node:assert/strict';
import { parentPort, threadId } from 'node:worker_threads';
import { laneCore } from '../../src/core/crowdCore/loader.js';
import { laneBattle } from '../../src/core/battle/battleCore.js';
import { loadRapierCompatRuntime, rapierRawWasmExports } from '../../src/core/rapierCompatRuntime.js';

// Node 22's lazy HTTP parser compiles its own Wasm when Response is first read.
// Start it before trapping any game compilation. Its instantiation can finish later.
void globalThis.Response;
WebAssembly.compile = () => { throw new Error('worker recompiled physics'); };
const instantiate = WebAssembly.instantiate;
const instances = new Map();
WebAssembly.instantiate = (module, imports) => {
  assert.ok(module instanceof WebAssembly.Module);
  if (instances.has(module)) instances.set(module, instances.get(module) + 1);
  return instantiate(module, imports);
};

async function firstStep() {
  const core = laneCore();
  const battle = laneBattle(); // non-null only if the posted module was preloaded: compile is trapped above
  assert.equal(laneBattle(), battle);
  const R = await loadRapierCompatRuntime();
  const rapier = rapierRawWasmExports(R).memory;
  assert.deepEqual([...instances.values()], [1, 1], 'each posted physics module was instantiated exactly once');
  for (const memory of [rapier, core.memory]) assert.ok(memory.buffer instanceof ArrayBuffer);
  const world = new R.World({ x: 0, y: 0, z: 0 });
  const a = world.createRigidBody(R.RigidBodyDesc.dynamic().setLinvel(1, 0, 0));
  const b = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(1.9, 0, 0));
  const ca = world.createCollider(R.ColliderDesc.ball(1), a);
  const cb = world.createCollider(R.ColliderDesc.ball(1), b);
  world.step();
  let contacts = 0;
  world.contactPair(ca, cb, manifold => { contacts += manifold.numContacts(); });
  const slot = core.xfAlloc(123);
  const { pos, vel } = core.transformColumns();
  vel.x[slot] = 6;
  core.addShip(slot, 1, 1, 1);
  core.step(1 / 60);
  const sample = {
    bodies: world.bodies.len(), contacts, translation: a.translation(),
    slot, x: pos.x[slot], sizes: [rapier.buffer.byteLength, core.memory.buffer.byteLength, battle.memory.buffer.byteLength],
  };
  world.free();
  // Dirty both memories irreversibly before this realm exits. The next
  // worker must still start at the original sizes with the original columns.
  rapier.grow(1);
  core.memory.grow(1);
  battle.memory.grow(1);
  return sample;
}

globalThis.self = globalThis;
self.postMessage = (msg, transfer) => {
  if (msg.kind === 'ready') {
    firstStep().then(sample => parentPort.postMessage({ ...msg, sample, threadId }, transfer));
  } else parentPort.postMessage(msg, transfer);
};
await import('../../src/core/wholeSimBrowserWorker.js');
parentPort.on('message', data => {
  if (data.kind === 'init') {
    instances.set(data.physicsModules.rapier, 0);
    instances.set(data.physicsModules.crowd, 0);
  }
  self.onmessage({ data });
});
