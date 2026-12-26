import test from 'node:test';
import assert from 'node:assert/strict';
import { ready } from './fixtures/anvil-orchard-custody-ready.mjs';

// A load builds the physics world from scratch copies, so a change made while it builds has to land
// on the live pod to count. `during` runs once, from inside the first body the new world mints for it.
async function armed(during) {
  const h = await ready();
  const proto = Object.getPrototypeOf(h.owner), base = proto._createRecord;
  const save = h.sim.registry.get('save');
  const env = JSON.parse(JSON.stringify(save.serialize('cold-mid-build')));
  delete env.checksum;
  const run = { h, save, env, fired: false, errors: [] };
  h.sim.bus.on('save:error', (payload) => run.errors.push(payload));
  proto._createRecord = function (entity, ...rest) {
    const record = base.call(this, entity, ...rest);
    const live = h.sim.state.entities.get(entity.id);
    if (!run.fired && live && live !== h.pod && live.data?.orchardKind === 'pod') {
      run.fired = true;
      during(h, live, run);
    }
    return record;
  };
  run.disarm = () => { proto._createRecord = base; };
  run.close = () => { run.disarm(); h.close(); };
  return run;
}

const pods = (h) => [...h.sim.state.entities.values()].filter((e) => e.data?.orchardKind === 'pod');

function assertAdopted(h) {
  const [pod] = pods(h);
  assert.equal(h.facade._nativeRestorePending, false);
  assert.equal(h.facade.readOrchardPodReady(pod)?.provenance, 'cold-adopted');
}

for (const [label, tamper] of [
  ['the pod data is replaced', (h, pod) => { pod.data = { ...pod.data }; return pod.data; }],
  ['the pod body is replaced', (h, pod) => { pod.physicsBody = { ...pod.physicsBody }; return pod.physicsBody; }],
  ['a second pod of the same lot appears', (h, pod) => h.sim.spawn({
    type: 'payload', pos: { ...pod.pos }, rot: pod.rot, radius: pod.radius, hull: 100,
    flags: { persistent: true }, physicsBody: { ...pod.physicsBody }, data: { ...pod.data },
  })],
]) {
  test(`a Continue where ${label} mid-build is refused and rolled back, and the next one works`, async () => {
    let foreign;
    const run = await armed((h, pod) => { foreign = tamper(h, pod); });
    const { h, save, env, errors } = run;
    try {
      assert.equal(save.loadEnvelope(env), false);
      run.disarm();
      assert.equal(run.fired, true);
      assert.equal(errors.at(-1)?.rollback, 'restored', 'the game that was running comes back');
      assert.equal(pods(h).length, 1);
      const [pod] = pods(h);
      assert.ok(pod !== foreign && pod.data !== foreign && pod.physicsBody !== foreign);
      assert.equal(h.facade._nativeRestorePending, false);
      assert.equal(save.loadEnvelope(env), true);
      h.facade._finishNativeRestore();
      assert.equal(await h.facade.prepareBackend(h.sim.state), true);
      assertAdopted(h);
    } finally { run.close(); }
  });
}

test('an unrelated entity added during cold adoption does not invalidate the Orchard census', async () => {
  let foreign;
  const run = await armed((h) => { foreign = h.sim.spawn({ type: 'fx', physicsBody: false, data: { foreign: true } }); });
  const { h, save, env } = run;
  try {
    assert.equal(save.loadEnvelope(env), true);
    assert.equal(run.fired, true);
    assert.equal(h.sim.state.entities.get(foreign.id), foreign);
    assertAdopted(h);
    assert.ok(h.facade._sg02.readOrchardPodReady(pods(h)[0], h.sim.state));
  } finally { run.close(); }
});

for (const mode of ['save-error', 'invalid-envelope']) {
  test(`${mode} cannot reacquire a replaced live ready source`, async () => {
    const h = await ready();
    try {
      const save = h.sim.registry.get('save');
      const env = JSON.parse(JSON.stringify(save.serialize('save-rejection-ready')));
      const pod = h.pod;
      pod.data = { ...pod.data };
      const foreign = pod.data;
      if (mode === 'save-error') h.sim.bus.emit('save:error', { reason: 'test rejected save' });
      else { env.checksum = 'not-a-real-checksum'; assert.equal(save.loadEnvelope(env), false); }
      assert.equal(pod.data, foreign);
      assert.equal(h.facade._nativeRestoreContext, null);
      assert.equal(h.facade.readOrchardPodReady(pod), null);
      assert.equal(h.owner.readOrchardPodReady(pod, h.sim.state), null);
    } finally { h.close(); }
  });
}
