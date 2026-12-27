import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createTallyho } from '../src/systems/tallyho.js';
import { buildKillPresentationReceipt, combat } from '../src/systems/combat.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import {
  createRequiredCombatOutcomeConsumer, createRequiredCombatOutcomeProducer,
  presentedCombatCuePayload, snapshotCombatImpactCue,
} from '../src/runtime/requiredCombatOutcomes.js';

const victim = () => ({ id: 9, occupantGeneration: 3, pos: { x: 12, y: 45, z: 6 }, vel: { x: 3, y: -18, z: 4 } });

function lethalHit(route, y, vy, impactY) {
  const target = { ...victim(), type: 'ship', alive: true, team: 1, hull: 1, hullMax: 1, radius: 8 };
  target.pos.y = y;
  target.vel.y = vy;
  const state = { tick: 1, playerId: 1, combat: { traces: [] }, entities: new Map([[target.id, target]]) };
  const bus = createBus();
  const ctx = { state, bus, helpers: {}, catalog: createCombatCatalog() };
  let event;
  bus.on('entity:killed', p => { event = p; });
  const options = route === 'campaign' ? { onKill(t, id, lethal) {
    assert.deepEqual(lethal.packet.hit.pos, { x: 14, z: 7 });
    event = buildKillPresentationReceipt(state, t, id, lethal);
  } } : {};
  const damage = route === 'kernel' ? createCombatKernel(ctx).routeDamage
    : createDamageRouter(ctx, { schedule() {} }, options);
  damage({ targetId: 9, attackerId: 2, packet: {
    channels: { kinetic: 55 }, hit: { pos: { x: 14, y: impactY, z: 7 } },
  } });
  return event;
}

test('a measured breach overrides hull height without entering the simulation packet', () => {
  assert.deepEqual(lethalHit('campaign', -12, 8, 0).position, { x: 14, y: 0, z: 7 });
  assert.deepEqual(lethalHit('campaign', -12, 8).position, { x: 14, y: -12, z: 7 });
  assert.deepEqual(lethalHit('campaign', 0, 0, 4).position, { x: 14, y: 4, z: 7 });
});

test('standalone kills preserve center, breach and drift across the worker boundary', () => {
  for (const route of ['router', 'kernel']) {
    const { flat } = projectBridgeEvent('entity:killed', lethalHit(route, -12, 8, 0));
    assert.deepEqual(flat.pos, { x: 12, y: -12, z: 6 });
    assert.deepEqual(flat.breachPoint, { x: 14, y: 0, z: 7 });
    assert.deepEqual(flat.targetVelocity, { x: 3, y: 8, z: 4 });
    const planar = lethalHit(route, 0, 0, 0);
    assert.deepEqual(planar.pos, { x: 12, z: 6 });
    assert.ok(!('breachPoint' in planar) && !('targetVelocity' in planar));
  }
});

test('a rival poach snapshots the quarry at its own height', () => {
  const system = createTallyho();
  const quarry = victim();
  system.bus = createBus();
  system._closeHunt = () => {};
  let kill;
  system.bus.on('entity:killed', p => { kill = p; });
  system._poach({ simTime: 9 }, {}, {}, quarry, { id: 1 }, { id: 7 });
  quarry.pos.y = quarry.vel.y = 0;
  assert.equal(kill.pos.y, 45);
  assert.equal(kill.targetVelocity.y, -18);
});
function collision(position, targetVelocity) {
  return {
    origin: { kind: 'collision' },
    packet: { source: { kind: 'collision_terrain', collisionPresentation: { surface: 'terrain', position, targetVelocity } } },
  };
}

test('projectile contacts forward changed height even at identical XZ without mutating the authored packet', () => {
  const target = victim();
  const state = { playerId: 1, entities: new Map([[target.id, target]]) };
  const system = Object.assign(Object.create(combat), {
    state,
    _weakPointMult: () => 1,
    ensureKernel: () => ({ routeDamage: ({ packet }) => packet }),
  });
  const packet = { channels: { kinetic: 1 }, hit: { pos: { x: 12, y: 40, z: 6 } } };
  const route = (pos, damagePacket = packet) => system.onHit({ targetId: 9, ownerId: 1, pos, damagePacket });
  assert.equal(route({ x: 12, z: 6 }), packet);
  assert.equal(route({ x: 12, y: 40, z: 6 }), packet);
  assert.equal(route({ x: 12, y: 0, z: 6 }).hit.pos.y, 0);
  assert.equal(route({ x: 12, y: -8, z: 6 }).hit.pos.y, -8);
  assert.equal(route({ x: 13, z: 6 }).hit.pos.y, 40);
  assert.deepEqual(route({ x: 13, y: 47, z: 6 }, { channels: packet.channels }).hit.pos, { x: 13, y: 47, z: 6 });
  assert.deepEqual(packet.hit.pos, { x: 12, y: 40, z: 6 });
});

test('the kill snapshot preserves measured heights, including zero, and leaves planar events compact', () => {
  const target = victim();
  const hit = { pos: { x: 15, y: 48, z: 8 } };
  const shot = buildKillPresentationReceipt({}, target, 1, { packet: { hit } });
  assert.deepEqual(shot.position, hit.pos);
  assert.deepEqual(shot.targetVelocity, target.vel);
  assert.ok(Object.isFrozen(shot.position) && Object.isFrozen(shot.targetVelocity));
  const zero = buildKillPresentationReceipt({}, target, 1, collision({ x: 2, y: 0, z: 1 }, { x: 3, y: 0, z: -8 }));
  assert.equal(zero.position.y, 0);
  assert.equal(zero.targetVelocity.y, 0);
  target.pos.y = target.vel.y = 0;
  const planar = buildKillPresentationReceipt({}, target, 1);
  assert.deepEqual(planar.position, { x: 12, z: 6 });
  assert.deepEqual(planar.targetVelocity, { x: 3, z: 4 });
});

test('a planar collision carries the dying hull elevation and vertical velocity through the worker cue relay', () => {
  const target = victim();
  const state = { playerId: 1, entities: new Map([[target.id, target]]) };
  const lethal = collision({ x: 15, z: 8 }, { x: 70, z: -2 });
  const presentation = buildKillPresentationReceipt(state, target, 1, lethal);
  const kind = 'entity:killed';
  const event = { id: target.id, pos: { ...target.pos }, killerId: 1, presentation };
  const projected = projectBridgeEvent(kind, event);
  assert.equal(projected.dropped, false);
  const payload = snapshotCombatImpactCue(state, kind, event, projected.flat);
  const producer = createRequiredCombatOutcomeProducer({ capacity: 2 });
  producer.reset(1);
  const commit = { epoch: 1, coverageTick: 18, gameplayCommit: 1, outcomeSequence: 1 };
  assert.ok(producer.capture({ kind, tick: 18, payload }));
  assert.equal(producer.seal(commit), 1);
  state.entities.clear();
  target.pos.y = target.vel.y = 0;
  let shown;
  const consumer = createRequiredCombatOutcomeConsumer({
    capacity: 2,
    dispatch: record => { shown = presentedCombatCuePayload(record.kind, record.payload, state); },
  });
  assert.ok(consumer.accept(structuredClone(producer.pending())));
  consumer.cover(commit);
  assert.equal(shown.pos.y, 45);
  assert.deepEqual(shown.presentation.position, { x: 15, y: 45, z: 8 });
  assert.deepEqual(shown.presentation.targetVelocity, { x: 70, y: -18, z: -2 });
});
