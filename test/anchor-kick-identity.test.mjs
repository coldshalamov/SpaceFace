import test from 'node:test';
import assert from 'node:assert/strict';

import { impulseCharges } from '../src/systems/impulseCharges.js';
import { chargeCombo } from '../src/systems/powerVerbs.js';
import { IMPULSE_CHARGES } from '../src/data/impulseCharges.js';

function recordingBus() {
  const emitted = [];
  const listeners = new Map();
  return {
    emitted,
    on(id, fn) { if (!listeners.has(id)) listeners.set(id, []); listeners.get(id).push(fn); },
    emit(id, payload) {
      emitted.push({ id, payload });
      for (const fn of listeners.get(id) || []) fn(payload);
    },
  };
}

function heirdom() {
  const player = {
    id: 'player', type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, mass: 48, alive: true, hull: 100,
  };
  const shipA = {
    id: 5, type: 'ship', pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, mass: 30, alive: true, hull: 100, occupantGeneration: 0,
  };
  const entities = new Map([['player', player], [5, shipA]]);
  // The pilot entity IS state.player in flight: the tether mirror lives on it.
  player.tether = { active: true, targetId: 5 };
  const state = {
    mode: 'flight', playerId: 'player', player, entities,
    entityList: [player, shipA], tick: 100, simTime: 50, input: { actions: {} },
  };
  // A loaded plate carries only the durable hostId and its pose; the first tick binds it to the
  // live life (the same `bindHost` record `_tryStick` writes). It sits 8 wu off the hull centre.
  const charge = {
    id: 55, type: 'charge', alive: true, pos: { x: 108, z: 0 }, vel: { x: 0, z: 0 }, radius: 1, rot: 0,
    data: {
      chargeId: 'charge_standard', armed: true, hostId: 5, ownerId: 'player', spawnedAt: 40,
      localOffset: { x: 8, z: 0 }, localRot: 0,
    },
  };
  entities.set(charge.id, charge);
  state.entityList.push(charge);
  const impulses = [];
  const system = Object.create(impulseCharges);
  system.state = state;
  system.bus = recordingBus();
  system.helpers = { combatPhysics: { applyImpulse(request) { impulses.push(request); return true; } } };
  system.registry = { get: () => null };
  system._blastScratch = [];
  system._stickScratch = []; // a released plate falls into _tryStick, which borrows this
  system._resetChainState();
  return { state, player, shipA, charge, system, impulses, entities };
}

function step(ctx, { detonate = false } = {}) {
  const { system, state } = ctx;
  state.tick += 1;
  state.simTime += 1 / 60;
  state.input.actions.chargeDetonate = detonate;
  system.update(1 / 60, state);
}

function combos(ctx) {
  return ctx.system.bus.emitted.filter((e) => e.id === 'charge:combo').map((e) => e.payload);
}

// The pool hands ship A's slot to ship B: a new object, a new life, the same id.
function recycleSlot(ctx, { sameObject = false } = {}) {
  if (sameObject) {
    ctx.shipA.occupantGeneration = 1;
    return ctx.shipA;
  }
  ctx.shipA.alive = false;
  const shipB = {
    id: 5, type: 'ship', pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 },
    radius: 10, mass: 30, alive: true, hull: 100, occupantGeneration: 1,
  };
  ctx.entities.set(5, shipB);
  ctx.state.entityList[1] = shipB;
  return shipB;
}

test('same-life cast still kicks: the plate on the live tether anchor channels along the line', () => {
  const ctx = heirdom();
  step(ctx); // binds the plate to ship A's life and rides the host
  step(ctx, { detonate: true });
  const combo = combos(ctx)[0];
  assert.equal(combo?.combo, 'anchorKick', 'a plate on the live anchor is the anchorKick');
  assert.equal(combo.anchorId, 5);
  const kick = ctx.impulses.find((i) => i.entityId === 5);
  assert.ok(kick, 'the tethered hull takes the channeled impulse');
  // Along the line player -> anchor (+x), never the radial -x a free plate would give.
  assert.ok(kick.impulse.x > 0, 'channeled along the line, not radially');
  assert.ok(Math.abs(kick.impulse.z) < 1e-9, 'no off-axis component');
  const falloff = 1 - (8 / IMPULSE_CHARGES.charge_standard.radius);
  assert.ok(kick.impulse.x > IMPULSE_CHARGES.charge_standard.impulse * falloff, 'amplified past the radial base');
});

test('Manual detonation, after the pool reuses the id, the released plate is only a radial bomb', () => {
  const ctx = heirdom();
  step(ctx); // plate bound to ship A (id 5, gen 0)
  const shipB = recycleSlot(ctx);
  // The mirror still names 5: tetherGameplay reconciles AFTER impulseCharges in this tick.
  assert.equal(ctx.player.tether.targetId, 5);
  step(ctx, { detonate: true });
  assert.equal(ctx.charge.alive, false, 'the plate did detonate');
  assert.equal(combos(ctx).length, 0, 'no anchorKick for a plate that never touched ship B');
  const shove = ctx.impulses.find((i) => i.entityId === 5);
  assert.ok(shove, 'the heir still eats the radial blast if it is in reach');
  assert.ok(shove.impulse.x < 0, 'radial (away from the plate centre), not channeled along the line');
});

test('Manual detonation, the pool reusing the same object with a new life is also released', () => {
  const ctx = heirdom();
  step(ctx);
  recycleSlot(ctx, { sameObject: true });
  step(ctx, { detonate: true });
  assert.equal(ctx.charge.alive, false);
  assert.equal(combos(ctx).length, 0, 'a bumped occupantGeneration is a different life');
});

test('the release is what closes the window: the stale hostId is cleared before the press is read', () => {
  const ctx = heirdom();
  step(ctx);
  recycleSlot(ctx);
  step(ctx, { detonate: true });
  // Observable order inside one update(): _tickCharges released the plate first...
  assert.equal(ctx.charge.data.hostId, null, 'hostId cleared by the release');
  assert.equal(ctx.charge.data.localOffset, null, 'pose cleared by the release');
});

test('unknown generation keeps the kick: a body with no life stamp is trusted by id (legacy/fixture fallback)', () => {
  const ctx = heirdom();
  delete ctx.shipA.occupantGeneration; // occupantGenerationOf -> null
  step(ctx);
  step(ctx, { detonate: true });
  assert.equal(combos(ctx)[0]?.combo, 'anchorKick', 'no generation to contradict, so the id match stands');
});

test('characterisation: the pure helper is id-only by design — the producer owns the life check', () => {
  const ctx = heirdom();
  step(ctx);
  recycleSlot(ctx);
  // Handed a stale hostId directly, chargeCombo cannot tell the lives apart. This is why the
  // producer order above is the guard, and why no new detonation producer may skip the release.
  const stale = chargeCombo({ hostId: 5, ownerId: 'player' }, 'player', ctx.state);
  assert.equal(stale?.combo, 'anchorKick');
  // The system's own binding refuses the heir: that is the generation-safe read.
  assert.equal(impulseCharges.hasStickyCharge.call(ctx.system, ctx.entities.get(5)), false);
});

test('a burst fuse firing before release cannot kick a recycled target', () => {
  const ctx = heirdom();
  step(ctx);
  ctx.charge.data.burstAt = ctx.state.tick + 1; // what the haul:burst handler stamps
  recycleSlot(ctx);
  step(ctx); // no press: the fuse fires inside _tickCharges, before the release
  assert.equal(combos(ctx).length, 0, 'a plate that never touched ship B owes it no kick');
  const shove = ctx.impulses.find((i) => i.entityId === 5);
  assert.ok(shove.impulse.x < 0, 'radial, not channeled along the line');
});

test('two ticks out the release has already closed the haul_burst window', () => {
  const ctx = heirdom();
  step(ctx);
  ctx.charge.data.burstAt = ctx.state.tick + 2;
  recycleSlot(ctx);
  step(ctx);
  step(ctx);
  assert.equal(combos(ctx).length, 0);
  const shove = ctx.impulses.find((i) => i.entityId === 5);
  assert.ok(shove.impulse.x < 0, 'radial, not channeled along the line');
});
