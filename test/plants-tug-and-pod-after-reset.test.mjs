// HUNT-FIX-RESET-2 (rows 26, 27) — after an in-session New Game (and, for the tug, any rewound
// clock), the lanes come back to life on the new timeline:
//   PL-09 The recovery tug must scan again from a fresh or rewound clock, and its campaign memory
//   (settled wreck ids, the live lease) must not survive a New Game.
//   PL-177 Snagged pods must be able to hang on a hull again on the new clock.
// Every case runs through the plant's own update and its real bus, never by setting a timer field.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  pl09RecoveryTug, PL09_DISPATCHED_EVENT, PL09_CUT_EVENT, PL09_TUNING,
} from '../src/systems/plants/pl09RecoveryTug.js';
import {
  snaggedPodPlant, PLANTS_SNAGGED_POD_EVENT, SNAGGED_TUNING,
} from '../src/systems/plants/snaggedPod.js';
import { plantLogBus as makeBus } from './helpers/eventBuses.mjs';

// Harness copied from test/inference-plants-batch9.test.mjs: a numeric-id flight state, a
// recording bus, and a spawnEntity helper. The plant instance is a copy so the module singleton
// is never left holding this test's state.

// What the moment host does to a moment on New Game and on a load: tear it down and boot it again
// (test/plants-restart-owner drives the real paths).
function startOver(plant, ctx) {
  plant.destroy();
  plant.init(ctx);
}

function boot(plant, { registryGet = null } = {}) {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1,
    meta: { seed: 4242 },
    player: { heat: null, tether: null, lineHeadId: null },
    world: { currentSectorId: 'sector_ceres_belt' },
    entities: new Map(),
    entityList: [],
    run: null,
    ui: {},
    combat: { attachments: { byId: {} } },
  };
  let nextId = 100;
  const bus = makeBus();
  const helpers = {
    spawnEntity(spec) {
      const e = {
        ...spec, id: spec.id ?? nextId++, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
        vel: spec.vel ? { x: spec.vel.x, z: spec.vel.z } : { x: 0, z: 0 },
        data: spec.data ? { ...spec.data } : {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
      return e;
    },
  };
  const inst = Object.assign(Object.create(Object.getPrototypeOf(plant)), plant);
  const registry = { get: registryGet || (() => null) };
  inst.init({ state, bus, helpers, registry });
  state.entities.set(1, helpers.spawnEntity({ id: 1, type: 'ship', team: 1, mass: 60, pos: { x: 0, z: 0 } }));
  return { state, bus, helpers, registry, inst };
}

// The same fake npcJobsRuntime seam test/inference-plants-batch9.test.mjs uses: a granted lease
// is a record, and releaseControl ends it.
function fakeNpcJobs() {
  const released = [];
  return {
    granted: [],
    released,
    requestTowAssist(workerId, targetId, destPos, opts) {
      this.granted.push({ workerId, targetId, destPos, opts });
      return { granted: true, jobId: `job:wreck-rec-${workerId}`, claimId: `claim-${workerId}`, targetId, feeCr: 0 };
    },
    releaseControl(jobId, claimId) { released.push({ jobId, claimId }); },
    towAssistState(jobId) {
      return this.granted.length && !released.length ? { phase: 'approach', targetId: 0 } : null;
    },
  };
}

function tugBoot() {
  const npc = fakeNpcJobs();
  const h = boot(pl09RecoveryTug, {
    registryGet: (name) => (name === 'npcJobsRuntime' ? npc : null),
  });
  return { ...h, npc };
}

// ─── Row 26 · PL-09 recovery tug ───

test('PL-09: Continue between scans dispatches on the same turn as uninterrupted flight', () => {
  const h = tugBoot();
  const s = h.state;
  const wreck = h.helpers.spawnEntity({ type: 'wreck', pos: { x: 50, z: 0 }, data: { wreck: true, killedAtS: 0 } });
  h.helpers.spawnEntity({ type: 'ship', pos: { x: 40, z: 0 }, data: {} });
  const scan = time => {
    s.simTime = time;
    h.inst.update(1 / 60, s);
  };
  scan(10.5); // Not yet old enough to tow. Next check due at 12.5.
  s.simTime = 11.5;
  const saved = structuredClone(s.story);
  scan(12.125);
  scan(12.5);
  assert.equal(h.npc.granted.length, 1);
  startOver(h.inst, h);
  s.story = saved;
  s.simTime = 11.5;
  h.bus.emit('save:loaded', {});
  scan(11.625);
  scan(12.125);
  assert.equal(h.npc.granted.length, 1, 'no early dispatch or revived lease');
  scan(12.5);
  assert.equal(h.npc.granted.length, 2);
  assert.equal(h.npc.granted[1].targetId, wreck.id);
  h.inst.destroy();
});

test('PL-09: New Game clears the tug memory — the next tick scans and dispatches again', () => {
  const h = tugBoot();
  const wreck = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });

  // A real scan at simTime 500 stamps the guard: 500 + scanPeriodS.
  h.state.simTime = 500;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1, 'the tug comes for the aged wreck');
  assert.equal(h.inst._nextScanAt, 500 + PL09_TUNING.scanPeriodS, 'stamp came from the real scan');

  startOver(h.inst, h);
  assert.equal(h.inst._lease, null, 'the previous campaign lease is dropped');
  assert.equal(h.inst._resolved.size, 0, 'settled wreck ids belong to the old campaign');

  h.state.simTime = 0;
  h.inst.update(1 / 60, h.state);
  const dispatches = h.bus.find(PL09_DISPATCHED_EVENT);
  assert.equal(dispatches.length, 2, 'the new campaign gets a recovery tug on its own clock');
  assert.equal(dispatches[1].payload.wreckId, wreck.id);
  assert.equal(h.inst._nextScanAt, PL09_TUNING.scanPeriodS, 'the stamp is on the new clock');
  h.inst.destroy();
});

test('PL-09: a rewound clock alone lets the scan through; a same-clock stamp still waits', () => {
  const h = tugBoot();
  // Aged wreck, no mover yet: the scan at 500 runs and stamps 502 without dispatching.
  h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  h.state.simTime = 500;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 0, 'no mover in reach, no lease');
  assert.equal(h.inst._nextScanAt, 500 + PL09_TUNING.scanPeriodS, 'stamped by the real scan');

  // The same clock still honours the period: this is today's behaviour, unchanged.
  h.state.simTime = 501;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 0, 'inside the period the guard still waits');

  // A rewound clock (an earlier save, a reset with no event) cannot leave the guard blind.
  h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });
  h.state.simTime = 0;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1, 'the scan runs despite the future stamp');
  assert.equal(h.inst._nextScanAt, PL09_TUNING.scanPeriodS, 'the stamp is repaired to the new clock');
  h.inst.destroy();
});

test('PL-09: a wreck id settled by a cut tow line can be towed again next campaign', () => {
  const h = tugBoot();
  const wreck = h.helpers.spawnEntity({
    type: 'wreck', pos: { x: 500, z: 500 }, data: { wreck: true, killedAtS: -20 },
  });
  const worker = h.helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 700, z: 500 }, data: {} });

  h.state.simTime = 500;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1);

  // The real settle path: the player cuts the tug's line.
  h.bus.emit('tether:cut', { ownerId: worker.id, targetId: wreck.id });
  assert.equal(h.bus.find(PL09_CUT_EVENT).length, 1);
  assert.ok(h.inst._resolved.has(wreck.id), 'the settled id is remembered this campaign');

  h.state.simTime = 502;
  h.inst.update(1 / 60, h.state);
  assert.equal(h.bus.find(PL09_DISPATCHED_EVENT).length, 1, 'settled this campaign: never re-dispatched');

  // New Game recycles the id into the fresh campaign; the old settle must not follow it.
  startOver(h.inst, h);
  h.state.simTime = 0;
  h.inst.update(1 / 60, h.state);
  const dispatches = h.bus.find(PL09_DISPATCHED_EVENT);
  assert.equal(dispatches.length, 2, 'the recycled wreck is offered a tug in the new campaign');
  assert.equal(dispatches[1].payload.wreckId, wreck.id);
  h.inst.destroy();
});

// ─── Row 27 · PL-177 snagged pod ───

test('PL-177: New Game lets a pod snag on a hull again on the new clock', () => {
  const h = boot(snaggedPodPlant);
  h.helpers.spawnEntity({
    type: 'ship', pos: { x: 500, z: 0 }, vel: { x: 30, z: 0 }, data: { cargo: { ore: 6 } },
  });

  h.state.simTime = 500;
  h.inst.update(); // hangs the first pod and stamps 500 + spawnIntervalS
  assert.equal(h.bus.find(PLANTS_SNAGGED_POD_EVENT).length, 1, 'a pod hangs off the hull');
  assert.equal(h.inst._snaggedNextSpawnAt, 500 + SNAGGED_TUNING.spawnIntervalS);

  // The old clock's stamp alone still holds the interval: no pod at t=1 before the reset.
  h.state.simTime = 1;
  h.inst.update();
  assert.equal(h.bus.find(PLANTS_SNAGGED_POD_EVENT).length, 1, 'the pre-reset stamp still waits');

  // New Game: the vignette memory belongs to the old campaign.
  startOver(h.inst, h);
  h.state.simTime = 1;
  h.inst.update();
  assert.equal(h.bus.find(PLANTS_SNAGGED_POD_EVENT).length, 2, 'a pod snags again in the new campaign');
  h.inst.destroy();
});
