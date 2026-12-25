// PL-367's stashed gift is given once. PL-27 must not melt a stranger that inherits a plate's id.
// A line rebuilt by a load gets its physics handle back on the next reconcile.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { pl27RejectedPlates, PL27_TUNING, PL27_MELTED_EVENT } from '../src/systems/plants/pl27RejectedPlates.js';
import {
  createPl367LingeringLift, liftPositions, LINGERING_LIFT_TUNING, PL_367_GIFT_TAKEN_FLAG,
} from '../src/systems/plants/mercies/pl367LingeringLift.js';

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

function boot(plant, sectorId, at) {
  const bus = createBus();
  const spawned = [];
  const player = { id: 1, type: 'ship', alive: true, pos: { x: at.x, z: at.z }, vel: { x: 0, z: 0 }, data: {} };
  const state = {
    mode: 'flight', simTime: 30, playerId: 1, player: {}, story: { flags: {} },
    world: { currentSectorId: sectorId }, entities: new Map([[1, player]]), entityList: [player],
  };
  let nextId = 100;
  const helpers = {
    spawnEntity(spec) {
      const e = { ...spec, id: nextId++, alive: true };
      state.entities.set(e.id, e);
      spawned.push(e);
      return e;
    },
    removeEntity(id) { state.entities.delete(id); },
  };
  plant.init({ state, bus, helpers });
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += 0.25) { state.simTime += 0.25; plant.update(0.25, state); }
  };
  return { bus, state, player, spawned, run, helpers };
}

function lift() {
  const plant = createPl367LingeringLift();
  const { dock } = liftPositions();
  const h = boot(plant, LINGERING_LIFT_TUNING.sectorId, dock);
  const ride = () => {
    h.player.pos.x = dock.x;
    h.player.pos.z = dock.z;
    h.run(LINGERING_LIFT_TUNING.spineLenWu / LINGERING_LIFT_TUNING.climbRateWuS + 2);
  };
  const gifts = () => h.spawned.filter((e) => e.data.plantsPl367Gift);
  return { ...h, plant, ride, gifts };
}

// What the hold does on the real payload: answers on it, then the collector retires the pod.
function collect(h, pod, accepted) {
  h.bus.emit('pickup:collected', {
    pickupId: pod.id, collectorId: 1, kind: 'cargo', amount: 1,
    acceptedAmount: accepted, rejectedAmount: 1 - accepted,
  });
  if (accepted > 0) h.state.entities.delete(pod.id);
}

test('PL-367: a taken gift is not stashed again, on this visit or after leaving and returning', () => {
  const h = lift();
  h.ride();
  assert.equal(h.gifts().length, 1);
  collect(h, h.gifts()[0], 1);
  h.ride();
  h.bus.emit('sector:exit', {});
  h.ride();
  assert.equal(h.gifts().length, 1);
  assert.equal(h.state.story.flags[PL_367_GIFT_TAKEN_FLAG], true);
  h.plant.destroy();
});

test('PL-367: a full hold leaves the one pod waiting', () => {
  const h = lift();
  h.ride();
  collect(h, h.gifts()[0], 0);
  h.ride();
  assert.equal(h.gifts().length, 1);
  assert.notEqual(h.state.story.flags[PL_367_GIFT_TAKEN_FLAG], true);
  h.plant.destroy();
});

test('PL-367: a pod the save restored is the gift: no second one, and taking it counts', () => {
  const h = lift();
  h.ride();
  startOver(h.plant, h);
  // The save carries the pod itself and brings it back under an id this run never held.
  const pod = { ...h.gifts()[0], id: 900, alive: true };
  h.state.entities.set(pod.id, pod);
  h.ride();
  assert.equal(h.gifts().length, 1);
  collect(h, pod, 1);
  h.ride();
  assert.equal(h.gifts().length, 1);
  assert.equal(h.state.story.flags[PL_367_GIFT_TAKEN_FLAG], true);
  h.plant.destroy();
});

test('PL-27: after a load a recycled id at the furnace is left alone, and the pile is stacked again', () => {
  const h = boot(pl27RejectedPlates, 'sector_vesta_forge', PL27_TUNING.pilePos);
  const melted = [];
  h.bus.on(PL27_MELTED_EVENT, (p) => melted.push(p));
  h.run(1);
  const oldId = h.spawned[0].id;
  const stranger = () => ({ id: oldId, type: 'ship', alive: true, pos: { ...PL27_TUNING.furnacePos }, data: {} });

  // A sector jump can hand the id on without any reset event.
  h.state.entities.set(oldId, stranger());
  h.run(1);
  assert.equal(h.state.entities.get(oldId).alive, true);

  startOver(pl27RejectedPlates, h);
  h.run(1);
  assert.equal(h.state.entities.get(oldId).alive, true);
  assert.equal(melted.length, 0);
  assert.equal(h.spawned.length, PL27_TUNING.plateCount * 2);
  pl27RejectedPlates.destroy();
});

test('a live line with no physics handle gets it back from the reconcile that reads it', () => {
  const attachment = {
    id: 'att_1', defId: 'tether_standard', state: 'active', ownerId: 1, targetId: 2,
    ownerGeneration: 0, targetGeneration: 0, restLength: 100, physicsHandle: null,
  };
  const ships = new Map([1, 2].map((id) => [id, { id, type: 'ship', alive: true, occupantGeneration: 0 }]));
  const state = { tick: 5, playerId: 1, entities: ships, combat: { attachments: { byId: { att_1: attachment } } } };
  let created = 0;
  const service = createAttachmentService({
    state,
    catalog: { attachments: new Map([['tether_standard', { id: 'tether_standard' }]]) },
    helpers: {
      combatPhysics: {
        createAttachment: () => { created++; return { id: 'att_1' }; },
        getAttachmentTelemetry: () => ({ tension: 0 }),
      },
    },
  });
  service.reconcilePhysics();
  assert.deepEqual(attachment.physicsHandle, { id: 'att_1' });
  assert.equal(created, 0, 'the joint physics already restored is kept');
});
