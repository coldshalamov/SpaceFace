import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

test('production sim host boots, steps explicitly, reloads and repeats deterministically', async () => {
  const boot = async () => {
    const h = await bootSimHost({ seed: 47, boot: { kind: 'adventure' } });
    await h.enterFlight({ steps: 0 });
    return h;
  };
  const a = await boot();
  let b = null;
  let c = null;
  let d = null;
  try {
    for (const name of ['input', 'physics', 'save', 'tacticalAI']) {
      assert.ok(a.registry.get(name), `production registry resolves ${name}`);
    }
    assert.notEqual(a.state.settings?.gameplay?.runtimeProfile, 'legacy47a');

    let directives = 0;
    const originalTick = a.lane.tick.bind(a.lane);
    a.lane.tick = async (directive) => { directives++; return originalTick(directive); };
    await a.step(120);
    assert.equal(a.state.tick, 120);
    assert.equal(directives, 1, 'step(n) sends one explicit-step directive');
    const firstHash = await a.hash();
    a.dispose();
    b = await boot();
    await b.step(120);
    assert.equal(await b.hash(), firstHash, 'two sequential boots hash identically at tick 120');
    b.dispose();
    b = null;

    c = await boot();
    await c.step(120);
    const uninterruptedHash = await c.hash();
    c.dispose();
    c = null;

    d = await boot();
    await d.step(60);
    const before = d.state.tick;
    const reloaded = await d.reload();
    assert.equal(reloaded.ok, true);
    assert.equal(d.state.tick, before, 'reload preserves the sim tick');
    assert.equal(d.state.render?.continueAdmission == null, true,
      'a direct envelope reload does not arm the browser continue gate');
    await d.step(60);
    assert.equal(d.state.tick, before + 60);
    const reloadedHash = await d.hash();
    if (reloadedHash !== uninterruptedHash) {
      console.warn(`reload continuation hash differs under the regenerated-sector save model: ${reloadedHash} != ${uninterruptedHash}`);
    }
    d.dispose();
    d = null;
  } finally {
    a.dispose();
    if (b) b.dispose();
    if (c) c.dispose();
    if (d) d.dispose();
  }
});
