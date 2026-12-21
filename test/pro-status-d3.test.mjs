import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { ensureCombatant } from '../src/combat/runtime.js';

function body(id, type, x, generation) {
  return { id, type, occupantGeneration: generation, alive: true, radius: 10, mass: 20,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, data: {},
    hull: 1000, hullMax: 1000, team: 1 };
}

function fixture({ burning = true, duration = 600 } = {}) {
  const rock = body(2, 'asteroid', 0, 7), target = body(3, 'ship', 10000, 8);
  const state = { tick: 0, simTime: 0, combat: {}, entities: new Map([[2, rock], [3, target]]),
    entityList: [rock, target], playerId: 1, meta: { seed: 4242 } };
  const bus = createBus();
  const kernel = createCombatKernel({ state, bus, helpers: {
    combatPhysics: { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true },
  } });
  const rockRuntime = ensureCombatant(state, rock, kernel.catalog);
  const targetRuntime = ensureCombatant(state, target, kernel.catalog);
  const tick = n => { state.tick = n; state.simTime = n / 60; };
  const ignite = () => {
    kernel.statuses.schedule(rock, rockRuntime, {
      id: 'status_burning', stacks: 1, durationTicks: duration, applyTick: state.tick,
    }, { attackerId: 1 });
    kernel.prePhysics(1 / 60);
  };
  if (burning) ignite();
  const release = (at = 10, overrides = {}) => {
    tick(at);
    bus.emit('tether:broken', { actorId: 1, ownerId: 1, targetId: rock.id,
      targetGeneration: 7, attachmentId: 'attachment_1', reason: 'tether_cut', ...overrides });
  };
  const impact = (at, overrides = {}) => {
    tick(at);
    bus.emit('physics:impact', { consequenceKernelVersion: 1, backend: 'rapier-dynamic',
      tick: at, aId: rock.id, bId: target.id, aGeneration: 7, bGeneration: 8,
      impulse: 100, dp: 100, preSolveClosingSpeed: 20, ...overrides });
  };
  return { state, bus, kernel, rock, target, rockRuntime, targetRuntime, tick, ignite, release, impact };
}

for (const elapsed of [119, 120, 121]) {
  test(`D3: thrown contact ${elapsed} ticks after release ${elapsed <= 120 ? 'ignites' : 'does not ignite'}`, () => {
    const h = fixture();
    h.release();
    h.impact(10 + elapsed);
    const applications = h.targetRuntime.pendingStatuses;
    assert.equal(applications.length, elapsed <= 120 ? 1 : 0);
    if (applications.length) {
      assert.equal(applications[0].id, 'status_burning');
      assert.equal(applications[0].stacks, 1);
      h.tick(h.state.tick + 1);
      h.kernel.prePhysics(1 / 60);
      assert.equal(h.targetRuntime.statuses.status_burning.stacks, 1);
    }
    h.kernel.dispose();
  });
}

test('D3: contacts use the existing impact receipt without a proximity query', t => {
  const h = fixture();
  const impacts = Object.create(physics);
  impacts.init({ state: h.state, bus: h.bus, helpers: {} });
  t.after(() => impacts.destroy());
  h.release();
  h.tick(11);
  const grid = buildStepSpatialQuery(h.state);
  const before = grid.counts.queries;
  assert.equal(impacts._emitOneSg02Impact(h.state, {
    aId: h.rock.id, bId: h.target.id,
    aGeneration: h.rock.occupantGeneration, bGeneration: h.target.occupantGeneration,
    impulse: 100, preSolveClosingSpeed: 20,
  }), true);
  assert.equal(grid.counts.queries, before, 'contact ignition did not issue a physics query');
  assert.equal(h.targetRuntime.pendingStatuses.length, 1);
  h.kernel.dispose();
});

test('D3: resting, separating and unmeasured contacts do not relay fire on impulse alone', () => {
  const h = fixture();
  h.release();
  for (const preSolveClosingSpeed of [0, -10, undefined]) {
    h.impact(11, { preSolveClosingSpeed });
    assert.equal(h.targetRuntime.pendingStatuses.length, 0);
  }
  h.impact(12);
  assert.equal(h.targetRuntime.pendingStatuses.length, 1, 'the next real hit can still ignite');
  h.kernel.dispose();
});

test('D3: the attachment owner’s deliberate cut arms its original target', () => {
  const h = fixture();
  const attached = h.kernel.attachments.create({
    defId: 'tether_standard', ownerId: h.target.id, targetId: h.rock.id,
  });
  assert.equal(attached.ok, true, attached.reason);
  h.tick(10);
  assert.equal(h.kernel.attachments.cut(attached.attachment.id, h.target.id, 'tether_cut').ok, true);
  h.impact(11);
  assert.equal(h.targetRuntime.pendingStatuses.length, 1);
  assert.equal(h.targetRuntime.pendingStatuses[0].attackerId, h.target.id);
  h.kernel.dispose();
});

test('D3: a body must be burning both at deliberate release and at contact', () => {
  const cold = fixture({ burning: false });
  cold.release(); cold.ignite(); cold.impact(11);
  assert.equal(cold.targetRuntime.pendingStatuses.length, 0);
  cold.kernel.dispose();

  const expired = fixture({ duration: 20 });
  expired.release(); expired.impact(20);
  assert.equal(expired.targetRuntime.pendingStatuses.length, 0);
  expired.kernel.dispose();

  const cleared = fixture();
  cleared.release();
  cleared.kernel.statuses.clear(cleared.rock, cleared.rockRuntime, 'status_burning');
  cleared.impact(11);
  assert.equal(cleared.targetRuntime.pendingStatuses.length, 0);
  cleared.kernel.dispose();
});

test('D3: incidental tether breaks and stale release generations never arm thrown fire', () => {
  for (const overrides of [{ reason: 'overstrain' }, { targetGeneration: 6 }]) {
    const h = fixture();
    h.release(10, overrides); h.impact(11);
    assert.equal(h.targetRuntime.pendingStatuses.length, 0);
    h.kernel.dispose();
  }
});

test('D3: stale contact generations and recycled source ids cannot carry another life’s fire', () => {
  const stale = fixture();
  stale.release(); stale.impact(11, { bGeneration: 6 });
  assert.equal(stale.targetRuntime.pendingStatuses.length, 0);
  stale.kernel.dispose();

  const reused = fixture();
  reused.release();
  const replacement = body(2, 'asteroid', 0, 90);
  reused.state.entities.set(2, replacement);
  reused.state.entityList[0] = replacement;
  const runtime = ensureCombatant(reused.state, replacement, reused.kernel.catalog);
  runtime.statuses.status_burning = { id: 'status_burning', stacks: 1, expiresTick: 600, appliedTick: 0 };
  reused.impact(11, { aGeneration: 90 });
  assert.equal(reused.targetRuntime.pendingStatuses.length, 0);
  reused.kernel.dispose();
});

test('D3: duplicate contact receipts add one stack; a later distinct contact can add another', () => {
  const h = fixture();
  h.release(); h.impact(11); h.impact(11);
  assert.equal(h.targetRuntime.pendingStatuses.length, 1);
  h.impact(12);
  assert.equal(h.targetRuntime.pendingStatuses.length, 2);
  h.tick(13); h.kernel.prePhysics(1 / 60);
  assert.equal(h.targetRuntime.statuses.status_burning.stacks, 2);
  h.kernel.dispose();
});

test('D3: disposed kernels leave no thrown-fire listeners on the shared bus', () => {
  const h = fixture();
  h.kernel.dispose();
  h.release(); h.impact(11);
  assert.equal(h.targetRuntime.pendingStatuses.length, 0);
});
