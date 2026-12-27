// F05: producer-side aux diff behavior on the real production simulation host.
// Each turn is a real createSimHost projection reply with the production dirty
// journals; no wire substitute or second diff implementation is involved.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimHost } from '../../scripts/lib/simWorkerHost.mjs';
import { insertAsteroidFieldRock } from '../../src/world/asteroidField.js';
import { refreshAsteroidFieldRow, removeFieldRecord } from '../../src/world/asteroidFieldRows.js';
import {
  dropDressingRow, insertDressingRow, markDressingRowPoseDirty,
} from '../../src/world/dressingTable.js';
import {
  insertFarActor, removeFarRecord, restoreFarActorTable, serializeFarActorTable,
} from '../../src/world/farActorTable.js';
import { markAuxRowDirty } from '../../src/world/auxRowJournal.js';
import SCENARIO from '../../src/data/scenarios/47a.scenario.json' with { type: 'json' };
const BOOT = [{ t: 'rpc', seq: 1, p: { id: 'f05-boot', op: 'newGameBoot', payload: { opts: { seed: 4242 }, newGamePlus: null } } }];
const FLIGHT = [{ t: 'mode', seq: 2, p: { mode: 'flight' } }];

test('F05 aux diff covers family moves in both traversal orders, deletes, catch-up and table replacements', { timeout: 120000 }, async () => {
  const lane = createSimHost();
  try {
    const init = await lane.init({ profile: 'production', seed: 4242, scenarioContract: SCENARIO });
    assert.equal(init.profile, 'production', 'the host booted a real production world');
    const host = lane.host;
    let directiveTick = 0;
    const turn = async (commands = [], steps = 0) => lane.tick({
      tick: ++directiveTick, steps, commands, generation: 0,
    });
    const boot = await turn(BOOT, 0);
    assert.equal(boot.rpcAcks.find((ack) => ack.id === 'f05-boot')?.ok, true);
    await turn(FLIGHT, 0);
    const state = host.state;
    assert.ok(state.world.asteroidField, 'the boot created the asteroid field table');
    assert.equal(Object.hasOwn(host, 'auxRetiredScratch'), false,
      'diff pass keeps retirement scratch local and re-entrancy safe');

    const counters = () => ({ upserts: host.auxUpsertsTotal, removals: host.auxRemovalsTotal });
    let before = counters();
    const idle = await turn([], 0);
    assert.deepStrictEqual(idle.auxUpserts, []);
    assert.deepStrictEqual(idle.auxRemovals, []);
    assert.deepStrictEqual(counters(), before, 'an idle turn emits no aux rows and moves no counters');

    const rock = insertAsteroidFieldRock(state, {
      id: 900011, homeSectorId: 'sector_f05_move', pos: { x: 24, z: 18 }, radius: 7,
    });
    const dressing = insertDressingRow(state, {
      id: 900012, pos: { x: 10, z: 10 }, radius: 5, data: { homeSectorId: 'sector_f05_move' },
    });
    insertFarActor(state, {
      id: 900013, type: 'ship', pos: { x: 5, z: 5 }, vel: { x: 1, z: 0 }, radius: 6,
      data: { homeSectorId: 'sector_f05_move' },
    }, state.simTime);
    before = counters();
    const seeded = await turn([], 0);
    assert.deepStrictEqual(seeded.auxUpserts.map((entry) => [entry.id, entry.kind]), [
      [rock.id, 'rock'], [900013, 'far'], [dressing.id, 'dressing'],
    ], 'a catch-up turn emits each changed family row once in AUX_FAMILIES order');
    assert.deepStrictEqual(seeded.auxRemovals, [], 'new rows are not also retired');
    assert.deepStrictEqual(counters(), { upserts: before.upserts + 3, removals: before.removals });

    // Earlier family -> later family (rock traversed before dressing): the new family's
    // writeRow clears the id from retired before the final removal pass.
    removeFieldRecord(state.world.asteroidField, rock);
    insertDressingRow(state, {
      id: rock.id, pos: { x: 33, z: 44 }, radius: 8, data: { homeSectorId: 'sector_f05_move' },
    });
    before = counters();
    const rockToDressing = await turn([], 0);
    assert.deepStrictEqual(rockToDressing.auxUpserts.map((entry) => [entry.id, entry.kind, entry.x]), [
      [rock.id, 'dressing', 33],
    ], 'an id moved from rock to dressing ships one upsert in its new family');
    assert.deepStrictEqual(rockToDressing.auxRemovals, [], 'a family move is not a removal');
    assert.deepStrictEqual(counters(), { upserts: before.upserts + 1, removals: before.removals });

    // Later family -> earlier family (dressing traversed after rock): the new rock membership
    // already exists when the final removal scan runs, so the id is not retired.
    dropDressingRow(state, dressing.id);
    insertAsteroidFieldRock(state, {
      id: dressing.id, homeSectorId: 'sector_f05_move', pos: { x: 12, z: 34 }, radius: 6,
    });
    before = counters();
    const dressingToRock = await turn([], 0);
    assert.deepStrictEqual(dressingToRock.auxUpserts.map((entry) => [entry.id, entry.kind, entry.x]), [
      [dressing.id, 'rock', 12],
    ], 'an id moved from dressing to rock ships one upsert in its new family');
    assert.deepStrictEqual(dressingToRock.auxRemovals, [], 'the earlier traversal does not remove the moved id');
    assert.deepStrictEqual(counters(), { upserts: before.upserts + 1, removals: before.removals });

    // Deletes in two families: each removed id ships once in deterministic family order.
    removeFarRecord(state.world.farActors, state.world.farActors.byId.get(900013));
    dropDressingRow(state, rock.id);
    before = counters();
    const deleted = await turn([], 0);
    assert.deepStrictEqual(deleted.auxUpserts, []);
    assert.deepStrictEqual(deleted.auxRemovals, [900013, rock.id]);
    assert.deepStrictEqual(counters(), { upserts: before.upserts, removals: before.removals + 2 });
    const settled = await turn([], 0);
    assert.deepStrictEqual(settled.auxUpserts, []);
    assert.deepStrictEqual(settled.auxRemovals, [], 'removals retire exactly once');

    // A rock delete keeps its own single removal.
    const extra = insertAsteroidFieldRock(state, {
      id: 900014, homeSectorId: 'sector_f05_del', pos: { x: 1, z: 1 }, radius: 4,
    });
    assert.deepStrictEqual((await turn([], 0)).auxUpserts.map((entry) => entry.id), [extra.id]);
    removeFieldRecord(state.world.asteroidField, extra);
    const removedRock = await turn([], 0);
    assert.deepStrictEqual(removedRock.auxUpserts, []);
    assert.deepStrictEqual(removedRock.auxRemovals, [extra.id]);

    // Catch-up: several producer mutations accumulate before one turn. All ship in the same
    // deterministic family order, with the removal after the upserts.
    const catchA = insertAsteroidFieldRock(state, {
      id: 900021, homeSectorId: 'sector_f05_catch', pos: { x: 1, z: 2 }, radius: 4,
    });
    const catchB = insertAsteroidFieldRock(state, {
      id: 900022, homeSectorId: 'sector_f05_catch', pos: { x: 3, z: 4 }, radius: 4,
    });
    const seededCatch = await turn([], 0);
    assert.deepStrictEqual(seededCatch.auxUpserts.map((entry) => entry.id), [catchA.id, catchB.id]);
    catchB.pos.x = 50;
    assert.equal(refreshAsteroidFieldRow(state, catchB), true);
    const catchDressing = insertDressingRow(state, {
      id: 900023, pos: { x: 7, z: 80 }, radius: 5, data: { homeSectorId: 'sector_f05_catch' },
    });
    assert.equal(markDressingRowPoseDirty(state, catchDressing.id), true);
    insertFarActor(state, {
      id: 900024, type: 'ship', pos: { x: 9, z: 10 }, vel: { x: 0, z: 0 }, radius: 6,
      data: { homeSectorId: 'sector_f05_catch' },
    }, state.simTime);
    removeFieldRecord(state.world.asteroidField, catchA);
    before = counters();
    const caughtUp = await turn([], 0);
    assert.deepStrictEqual(caughtUp.auxUpserts.map((entry) => [entry.id, entry.kind, entry.x, entry.z]), [
      [900022, 'rock', 50, 4], [900024, 'far', 9, 10], [900023, 'dressing', 7, 80],
    ], 'one catch-up turn ships every dirty row once in family order');
    assert.deepStrictEqual(caughtUp.auxRemovals, [900021]);
    assert.deepStrictEqual(counters(), {
      upserts: before.upserts + 3, removals: before.removals + 1,
    });
    const caughtUpSettled = await turn([], 0);
    assert.deepStrictEqual(caughtUpSettled.auxUpserts, []);
    assert.deepStrictEqual(caughtUpSettled.auxRemovals, []);

    // Roster/table replacement: a fresh asteroidField table object (as restore/new game swaps in)
    // full-diffs against the shipped rows. Changed/new rows upsert once; ids old in the table and
    // absent from the replacement retire once; an id kept in the replacement is not removed.
    const oldField = state.world.asteroidField;
    const previousRockIds = [...host.auxTables.get('rock').ids];
    assert.ok(previousRockIds.includes(900022));
    assert.ok(previousRockIds.includes(900012));
    state.world.asteroidField = null;
    const keepRock = insertAsteroidFieldRock(state, {
      id: 900022, homeSectorId: 'sector_f05_catch', pos: { x: 77, z: 88 }, radius: 4,
    });
    insertAsteroidFieldRock(state, {
      id: 900012, homeSectorId: 'sector_f05_catch', pos: { x: 12, z: 34 }, radius: 6,
    });
    const newRock = insertAsteroidFieldRock(state, {
      id: 900025, homeSectorId: 'sector_f05_catch', pos: { x: 3, z: 3 }, radius: 3,
    });
    assert.notEqual(state.world.asteroidField, oldField, 'the replacement is a fresh table object');
    const expectedRemoved = previousRockIds.filter((id) => id !== keepRock.id && id !== 900012);
    before = counters();
    const replaced = await turn([], 0);
    assert.deepStrictEqual(replaced.auxUpserts.map((entry) => entry.id), [keepRock.id, 900012, newRock.id]);
    assert.deepStrictEqual(replaced.auxRemovals, expectedRemoved);
    assert.equal(new Set(replaced.auxRemovals).size, replaced.auxRemovals.length, 'each retired id ships once');
    assert.deepStrictEqual([...host.auxTables.get('rock').ids].sort((a, b) => a - b), [900012, 900022, 900025]);
    assert.deepStrictEqual(counters(), {
      upserts: before.upserts + 3, removals: before.removals + expectedRemoved.length,
    });
    const replacedSettled = await turn([], 0);
    assert.deepStrictEqual(replacedSettled.auxUpserts, []);
    assert.deepStrictEqual(replacedSettled.auxRemovals, []);

    // Restoring an identical far-actor table object replaces the table without emitting anything;
    // the fresh table then arms its journal and ships a later dirty row once.
    insertFarActor(state, {
      id: 900026, type: 'ship', pos: { x: 15, z: 16 }, vel: { x: 0, z: 0 }, radius: 6,
      data: { homeSectorId: 'sector_f05_catch' },
    }, state.simTime);
    assert.deepStrictEqual((await turn([], 0)).auxUpserts.map((entry) => entry.id), [900026]);
    const oldFarTable = state.world.farActors;
    const savedFar = serializeFarActorTable(oldFarTable);
    assert.ok(savedFar);
    restoreFarActorTable(state, savedFar);
    assert.notEqual(state.world.farActors, oldFarTable, 'restore swapped in a fresh far table object');
    const identical = await turn([], 0);
    assert.deepStrictEqual(identical.auxUpserts, [], 'an identical replacement table re-emits no rows');
    assert.deepStrictEqual(identical.auxRemovals, [], 'an identical replacement table removes no rows');
    const restoredFar = state.world.farActors.byId.get(900026);
    restoredFar.pos.x = 123;
    markAuxRowDirty(state.world.farActors, restoredFar.id);
    const restoredDirty = await turn([], 0);
    assert.deepStrictEqual(restoredDirty.auxUpserts.map((entry) => [entry.id, entry.kind, entry.x]), [
      [900026, 'far', 123],
    ], 'the replacement table journal reaches the diff after its arm pass');
    assert.deepStrictEqual(restoredDirty.auxRemovals, []);
  } finally {
    lane.shutdown();
  }
});
