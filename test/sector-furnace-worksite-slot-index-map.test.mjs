import test from 'node:test';
import assert from 'node:assert/strict';

import { syncFurnaceWorksite, prepareFurnaceSettlement } from '../src/missions/furnaceWorksiteRuntime.js';
import { FURNACE_MITE_KEYS } from '../src/missions/furnaceWorksite.js';

const MISSION_ID = 'fh2-furnace-1';
const OLD_MISSION_ID = 'fh2-furnace-old';

function pod(id, slot, missionId = MISSION_ID, extra = {}) {
  return {
    id, type: 'payload', alive: true,
    pos: { x: 100 + slot, z: 200 + slot }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 220,
    ...extra,
    data: {
      persistenceOwner: 'missionFurnaceWorksite', furnaceLotVersion: 1,
      furnaceMissionId: missionId, furnaceLotSlot: slot,
    },
  };
}

function lot(slot, extra = {}) {
  return {
    slot, received: false, lost: false, entityId: `pod-${slot}-live`,
    pos: { x: 100 + slot, z: 200 + slot }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, hull: 220,
    sectorId: 'sector_ceres_belt', ...extra,
  };
}

function mite(id = 'mite-0') {
  return {
    id, type: 'fauna', alive: true, pos: { x: 0, z: 0 },
    data: { ecology: { speciesId: 'suture_mite', faunaKey: FURNACE_MITE_KEYS[0] } },
  };
}

function rock(id) {
  return { id, type: 'rock', alive: true, pos: { x: 0, z: 0 }, data: {} };
}

// Producer fixture: the real sync/prepare functions run against a counted entityList.
// The proxy counts one index read per element visited, so a single pass over N
// bodies reads exactly N indices; helpers below work on the raw array so their
// own bookkeeping does not inflate the sync's traversal count.
function fixture({ entities, lots, progress = 0, cleared = false, aftermath } = {}) {
  const rawList = [...entities];
  const counter = { reads: 0, passes: 0 };
  const counted = new Proxy(rawList, {
    get(target, prop, receiver) {
      if (prop === Symbol.iterator) counter.passes++;
      else if (typeof prop === 'string' && /^(0|[1-9]\d*)$/.test(prop)) counter.reads++;
      return Reflect.get(target, prop, receiver);
    },
  });
  const deadFauna = {};
  if (cleared) for (const key of FURNACE_MITE_KEYS) deadFauna[key] = true;
  const state = {
    entities: new Map(rawList.map((e) => [e.id, e])),
    entityList: counted,
    missions: { active: [] },
    world: {
      currentSectorId: 'sector_ceres_belt',
      alienEcology: { sites: { closed_refinery: { deadFauna } } },
    },
  };
  if (aftermath) state.missions.furnaceWorksiteAftermath = aftermath;

  const events = [];
  const removals = [];
  const spawns = [];
  const completions = [];
  const owner = {
    state,
    bus: { emit(type, payload) { events.push({ type, payload }); } },
    helpers: {
      removeEntity(id) {
        removals.push(id);
        const entity = state.entities.get(id);
        state.entities.delete(id);
        const index = entity ? rawList.indexOf(entity) : -1;
        if (index >= 0) rawList.splice(index, 1);
      },
      spawnEntity(spec) {
        spawns.push(spec);
        const entity = { ...spec, id: `spawn-${spawns.length}`, alive: true };
        state.entities.set(entity.id, entity);
        rawList.push(entity);
        return entity;
      },
    },
    _bookExtrasSatisfied: () => true,
    _completeMission(m, index) {
      completions.push({ id: m.id, index });
      state.missions.active.splice(index, 1);
    },
    _sayStoryLine: () => {},
  };

  const mission = {
    id: MISSION_ID, status: 'active', storyTag: 'campaign47a:b1:infested',
    destSectorId: 'sector_ceres_belt', objectiveProgress: progress, objectiveTarget: 4,
    reward_cr: 480,
    params: { furnaceWorksiteVersion: 1, furnaceFeedsNeeded: 3 },
  };
  if (lots) mission.params.furnaceLots = lots;
  state.missions.active.push(mission);

  const initialCount = rawList.length;
  const resetCounter = () => { counter.reads = 0; counter.passes = 0; };
  const assertOnePass = () => {
    assert.equal(counter.passes, 1, 'sync entered entityList iteration exactly once');
    assert.equal(counter.reads, initialCount, 'sync visited each present body exactly once');
  };
  return { state, owner, mission, rawList, counter, events, removals, spawns, completions, resetCounter, assertOnePass };
}

test('all three fed lots settle in one entity pass, twins retired before their live pod', () => {
  const f = fixture({
    cleared: true,
    lots: [0, 1, 2].map((slot) => lot(slot, { received: true })),
    entities: [
      pod('pod-2-twin', 2), pod('pod-0-twin', 0), rock('rock'),
      pod('pod-1-live', 1), pod('pod-0-live', 0), mite(),
      pod('pod-2-live', 2), pod('pod-1-twin', 1),
    ],
  });
  f.resetCounter();
  syncFurnaceWorksite(f.owner, f.mission);

  f.assertOnePass();
  // Per slot the extras (in entityList order) are retired first, then the chosen
  // live body — slot 0/2 prove the lot.entityId match wins over the first twin.
  assert.deepEqual(f.removals, [
    'pod-0-twin', 'pod-0-live', 'pod-1-twin', 'pod-1-live', 'pod-2-twin', 'pod-2-live',
  ]);
  assert.equal(f.spawns.length, 0);
  for (const id of f.removals) assert.equal(f.state.entities.has(id), false, id);
  assert.deepEqual(f.rawList.map((e) => e.id), ['rock', 'mite-0']);
  assert.deepEqual(f.mission.targetEntityIds, ['mite-0']);

  assert.equal(f.mission.params.furnaceFeeds, 3);
  assert.equal(f.mission.params.furnaceLosses, 0);
  assert.equal(f.mission.reward_cr, 480);
  assert.equal(f.mission.params.furnaceOutcome, 'full_disposal');
  assert.deepEqual(f.completions, [{ id: MISSION_ID, index: 0 }]);
  assert.deepEqual(f.state.missions.active, []);
  const toast = f.events.find((e) => e.type === 'toast');
  assert.equal(toast.payload.kind, 'success');
  assert.match(toast.payload.text, /received 3\/3 pods; 0 destroyed\. Disposal payment: 480 cr\./);
});

test('pending live pod keeps its twins retired while lost and received lots lose their bodies', () => {
  const live0 = pod('pod-0-live', 0, MISSION_ID, {
    pos: { x: 999, z: 888 }, vel: { x: 3, z: 4 }, rot: 1.5, angVel: 0.25, hull: 123,
  });
  const f = fixture({
    lots: [lot(0), lot(1, { lost: true }), lot(2, { received: true })],
    entities: [
      pod('pod-0-twin', 0), pod('pod-1-twin', 1), live0, rock('rock'),
      pod('pod-1-live', 1), pod('pod-0-twin2', 0), pod('pod-2-live', 2), pod('pod-2-twin', 2),
    ],
  });
  f.resetCounter();
  syncFurnaceWorksite(f.owner, f.mission);

  f.assertOnePass();
  assert.deepEqual(f.removals, [
    'pod-0-twin', 'pod-0-twin2',
    'pod-1-twin', 'pod-1-live',
    'pod-2-twin', 'pod-2-live',
  ]);
  assert.equal(f.spawns.length, 0);
  assert.equal(f.state.entities.get('pod-0-live'), live0, 'pending live pod survives');
  for (const id of f.removals) assert.equal(f.state.entities.has(id), false, id);
  // Snapshot copied the surviving body's pose into its lot, nothing else moved.
  const pending = f.mission.params.furnaceLots[0];
  assert.equal(pending.entityId, 'pod-0-live');
  assert.deepEqual(pending.pos, { x: 999, z: 888 });
  assert.deepEqual(pending.vel, { x: 3, z: 4 });
  assert.equal(pending.hull, 123);
  assert.equal(f.mission.params.furnaceLots[1].lost, true);
  assert.equal(f.mission.params.furnaceLots[2].received, true);
  assert.deepEqual(f.completions, []);
  assert.deepEqual(f.mission.targetEntityIds, []);
});

test('two received and one lost lot settle at two-thirds payment in one pass', () => {
  const f = fixture({
    cleared: true,
    lots: [lot(0, { received: true }), lot(1, { received: true }), lot(2, { lost: true })],
    entities: [rock('rock-1'), mite(), rock('rock-2'), { id: 'bat', type: 'fauna', alive: true, pos: { x: 0, z: 0 }, data: { ecology: { speciesId: 'other' } } }, rock('rock-3')],
  });
  f.resetCounter();
  syncFurnaceWorksite(f.owner, f.mission);

  f.assertOnePass();
  assert.deepEqual(f.removals, []);
  assert.equal(f.spawns.length, 0, 'received/lost lots never respawn a body');
  assert.equal(f.mission.params.furnaceFeeds, 2);
  assert.equal(f.mission.params.furnaceLosses, 1);
  assert.equal(f.mission.reward_cr, 320);
  assert.equal(f.mission.params.furnaceOutcome, 'partial_disposal');
  assert.equal(f.mission.title, 'Refinery cleared — 2 pods received, 1 lost');
  assert.deepEqual(f.mission.targetEntityIds, ['mite-0']);
  assert.deepEqual(f.completions, [{ id: MISSION_ID, index: 0 }]);
});

test('adopting a prior aftermath record rewrites pod ownership within the same single pass', () => {
  const previousLots = [
    lot(0, { received: true }), lot(1, { lost: true }),
    lot(2, { pos: { x: 777, z: 666 } }),
  ];
  const foreign = {
    id: 'foreign', type: 'payload', alive: true, pos: { x: 0, z: 0 },
    data: { persistenceOwner: 'otherOwner', furnaceMissionId: OLD_MISSION_ID, furnaceLotSlot: 2 },
  };
  const f = fixture({
    // No furnaceLots on the mission yet: adoption supplies them from the record.
    lots: null,
    aftermath: { version: 1, missionId: OLD_MISSION_ID, lots: previousLots },
    entities: [
      pod('pod-0-live', 0, OLD_MISSION_ID), foreign,
      pod('pod-2-live', 2, OLD_MISSION_ID), pod('pod-1-live', 1, OLD_MISSION_ID), rock('rock'),
    ],
  });
  f.resetCounter();
  syncFurnaceWorksite(f.owner, f.mission);

  f.assertOnePass();
  assert.equal(f.state.missions.furnaceWorksiteAftermath, undefined);
  assert.equal(f.mission.params.furnaceLots, previousLots);
  assert.equal(f.mission.params.furnaceFeeds, 1);
  assert.equal(f.mission.params.furnaceLosses, 1);
  assert.deepEqual(f.removals, ['pod-0-live', 'pod-1-live']);
  assert.equal(f.spawns.length, 0, 'adopted pending pod is recognized, not respawned');
  const adopted = f.state.entities.get('pod-2-live');
  assert.ok(adopted);
  assert.equal(adopted.data.furnaceMissionId, MISSION_ID, 'ownership rewritten to the live mission');
  assert.equal(foreign.data.furnaceMissionId, OLD_MISSION_ID, 'foreign bodies are not rewritten');
  assert.deepEqual(f.mission.params.furnaceLots[2].pos, { x: 102, z: 202 },
    'snapshot copied the adopted live pod pose over the stored lot pose');
});

test('prepareFurnaceSettlement counts a received row as fed, never also as lost', () => {
  const f = fixture({
    progress: 4,
    lots: [
      lot(0, { received: true }),
      lot(1, { received: true }),
      lot(2, { received: true, lost: true }),
    ],
    entities: [],
  });
  prepareFurnaceSettlement(f.owner, f.mission);
  assert.equal(f.mission.params.furnaceFeeds, 3);
  assert.equal(f.mission.params.furnaceLosses, 0);
  assert.equal(f.mission.reward_cr, 480);
  assert.equal(f.mission.params.furnaceOutcome, 'full_disposal');
  assert.equal(f.mission.title, undefined);
});
