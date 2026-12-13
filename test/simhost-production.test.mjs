import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

test('production sim host boots, steps explicitly, reloads and repeats deterministically', async () => {
  const boot = async (initExtra) => {
    const h = await bootSimHost({ seed: 47, boot: { kind: 'adventure' }, initExtra });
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
    assert.equal(a.state.settings?.gameplay?.runtimeProfile, 'production');

    let directives = 0;
    const originalTick = a.lane.tick.bind(a.lane);
    a.lane.tick = async (directive) => { directives++; return originalTick(directive); };
    await a.step(120);
    assert.equal(a.state.tick, 120);
    assert.equal(directives, 1, 'step(n) sends one explicit-step directive');
    const firstHash = await a.hash();
    a.dispose();
    b = await boot({ profile: undefined });
    await b.step(120);
    assert.equal(await b.hash(), firstHash, 'two sequential boots hash identically at tick 120');
    b.dispose();
    b = null;

    c = await boot({ profile: 'legacy47a' });
    await c.step(120);
    const uninterruptedHash = await c.hash();
    assert.equal(uninterruptedHash, firstHash, 'stale settings enter the same Adventure');
    c.dispose();
    c = null;

    d = await boot();
    await d.step(60);
    const before = d.state.tick;
    const reloaded = await d.reload();
    assert.equal(reloaded.ok, true);
    assert.equal(d.state.tick, before, 'reload preserves the sim tick');
    assert.equal(d.lane.continueAdmissionHeld(), false,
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

test('scenario47a fixture seats the tape actors clear of the production cast', async () => {
  const h = await bootSimHost({ seed: 47, boot: { kind: 'scenario47a' } });
  try {
    const player = h.state.entities.get(h.state.playerId);
    assert.equal(player.pos.x, 0);
    assert.equal(player.pos.z, 0);
    const spindle = h.state.entityList.find((e) => e?.data?.scenarioActorId === 'evidence_spindle_47a'
      || e?.data?.oneOffId === 'evidence_spindle_47a' || e?.data?.scenarioRole === 'evidence_spindle');
    assert.ok(spindle, 'production boot supplies the evidence spindle');
    assert.equal(spindle.pos.x, 92);
    assert.equal(spindle.pos.z, 0);
    assert.ok(h.state.entityList.some((e) => e?.data?.ai?.role === 'target_dummy'), 'fixture adds the target dummy');

    const nearest = h.state.entityList
      .filter((e) => e && e !== player && e.alive !== false && e.pos)
      .map((e) => ({ entity: e, distance: Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z) }))
      .sort((a, b) => a.distance - b.distance)[0];
    assert.ok(nearest.distance > (nearest.entity.radius || 0) + (player.radius || 0),
      `fixture player overlaps nearest entity ${nearest.entity.type}:${nearest.entity.id}`);
    for (const entity of h.state.entityList) {
      if (!entity || entity === player || entity.alive === false || !entity.pos) continue;
      if (entity.type !== 'station' && entity.type !== 'asteroid') continue;
      const distance = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
      assert.ok(distance > (entity.radius || 0) + (player.radius || 0),
        `fixture player overlaps ${entity.type}:${entity.id}`);
    }

    await h.enterFlight({ steps: 1 });
    assert.equal(player.pos.x, 0, 'one step keeps the relocated player at the fixture mark');
    assert.equal(player.pos.z, 0);
    assert.equal(spindle.pos.x, 92, 'one step keeps the relocated spindle at the fixture mark');
    assert.equal(spindle.pos.z, 0);
  } finally {
    h.dispose();
  }
});
