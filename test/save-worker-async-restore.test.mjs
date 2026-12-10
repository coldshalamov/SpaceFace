/**
 * Budgeted async restore (fh2-engine-boot-save-input-36-save-restore-async-budget):
 *
 * The worker restore lane now runs the chunked async twin instead of one
 * synchronous task: the same validated prepare and restore order, but a task
 * boundary per RESTORE_YIELD_SLICE_MS slice. These tests drive the real
 * producer seams existing save suites use (bootRealPath + the save system's
 * own load routes) and pin three things:
 *
 *  - async and sync restore land byte-identical player-visible state;
 *  - a large fixture restores in slices (frame yields between slices, each
 *    slice bounded by the driver's slice budget) instead of one long task;
 *  - a previous-version envelope (v28, one migration behind current) loads
 *    through the same async lane and migrates to the same state.
 *
 * Premise note: job 36a's named validateEnvelope/adoptValidated split never
 * landed; the landed staged seam is _prepareEnvelopeString(Yielded) +
 * _restorePreparedEnvelope(Async). This job budgets that landed path; it does
 * not invent a second staged system.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootRealPath, writeRealPathInput } from '../scripts/lib/bench/realPath.mjs';
import { save } from '../src/save/saveSystem.js';
import { addCargo } from '../src/systems/cargo.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { fnv1a } from '../src/save/checksum.js';

function storage() {
  const previous = globalThis.localStorage;
  const rows = new Map();
  globalThis.localStorage = {
    getItem: key => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, String(value)),
    removeItem: key => rows.delete(key),
    key: index => [...rows.keys()][index] ?? null,
    get length() { return rows.size; },
  };
  return { rows, restore() {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  } };
}

function snapshotOf(state) {
  const player = state.entities.get(state.playerId);
  return {
    credits: state.player.credits,
    tick: state.tick,
    entities: state.entityList.length,
    pos: player ? { x: player.pos.x, z: player.pos.z } : null,
    sector: state.world.currentSectorId,
  };
}

async function bootWithFixture(store) {
  const run = await bootRealPath({ seed: 4242,
    systems: [Object.create(save), 'flightV3', 'actions', 'physics'],
    hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }] });
  const { state } = run;
  state.world.currentSectorId = 'sector_helios_prime';
  // A large fixture: hundreds of persisted rocks, so the restore's entity leg
  // cannot fit inside one slice budget.
  for (let i = 0; i < 600; i++) {
    const rock = run.spawnObstacle({ pos: { x: -3000 + (i % 60) * 100, z: -900 + Math.floor(i / 60) * 180 } });
    rock.flags = Object.assign({}, rock.flags, { persistent: true });
  }
  writeRealPathInput(state, { moveX: 1 });
  run.step(30);
  writeRealPathInput(state);
  state.player.credits = 4242;
  assert.equal(addCargo(state, 'cmdty_ore_iron', 37), 37);
  const owner = run.runtime.getSystem('save');
  assert.equal(owner.save('quick'), true, 'fixture save writes');
  const raw = store.rows.get('sf.save.quick');
  assert.equal(typeof raw, 'string', 'fixture bytes landed in the store');
  const env = JSON.parse(raw);
  assert.ok(env.data.entities.persistent.length >= 600,
    `fixture is actually large (persistent rows: ${env.data.entities.persistent.length})`);
  return { run, owner, raw, env };
}

test('async restore lands the identical state as the synchronous restore', async () => {
  const store = storage();
  let run;
  try {
    const fixture = await bootWithFixture(store);
    run = fixture.run;
    const { owner } = fixture;
    const { state } = run;

    const savedSnapshot = snapshotOf(state);

    // Synchronous lane first.
    state.player.credits = 1;
    run.step(5);
    assert.equal(owner.load('quick'), true, 'sync load accepts');
    const syncSnapshot = snapshotOf(state);
    assert.deepEqual(syncSnapshot, savedSnapshot, 'sync restore reproduced the saved state');

    // Async lane second, from a differently-mutated live world.
    state.player.credits = 7;
    run.step(5);
    assert.equal(await owner.load('quick', { preferAsync: true }), true, 'async load accepts');
    const asyncSnapshot = snapshotOf(state);
    assert.deepEqual(asyncSnapshot, syncSnapshot,
      'budgeted async restore lands the same final state as the sync restore (no semantic drift)');
    assert.equal(state.player.credits, 4242);
    // Cargo rides the restored state, proven through a fresh save's bytes
    // (the live cargo root's shape is the cargo system's own, not save's).
    assert.equal(owner.save('quick'), true, 're-save after async restore writes');
    const resaved = JSON.parse(store.rows.get('sf.save.quick'));
    assert.equal(resaved.data.cargo.items.cmdty_ore_iron, 37);
  } finally {
    run?.dispose();
    store.restore();
  }
});

test('a large fixture restores in bounded slices, never one long task', async () => {
  const store = storage();
  let run;
  try {
    const fixture = await bootWithFixture(store);
    run = fixture.run;
    const { owner } = fixture;
    const { state } = run;

    state.player.credits = 3;
    const originalYield = owner._restoreFrameYield;
    const yieldStamps = [];
    owner._restoreFrameYield = function () {
      yieldStamps.push(Date.now());
      return originalYield.call(this);
    };
    let restored;
    try {
      restored = await owner.load('quick', { preferAsync: true });
    } finally {
      owner._restoreFrameYield = originalYield;
    }
    assert.equal(restored, true, 'async load accepts the large fixture');
    assert.equal(state.player.credits, 4242);
    assert.ok(state.entityList.length >= 600,
      `restored world carries the fixture entities (${state.entityList.length})`);

    // The slice budget: the driver resumes a slice only after a frame yield,
    // and only once RESTORE_YIELD_SLICE_MS (16 ms) of work has been spent.
    // A one-task restore would show zero yields; a sliced restore shows many,
    // and no single slice runs unboundedly long (one chunk of overshoot past
    // the 16 ms budget is the driver's own contract, so allow generous
    // headroom — the binding assertions are the yield count and that the
    // longest slice is a small fraction of a whole-task restore).
    assert.ok(yieldStamps.length >= 3,
      `restore yielded between slices (${yieldStamps.length} yields), not one task`);
    let maxSliceMs = 0;
    for (let i = 1; i < yieldStamps.length; i++) {
      maxSliceMs = Math.max(maxSliceMs, yieldStamps[i] - yieldStamps[i - 1]);
    }
    assert.ok(maxSliceMs <= 250,
      `no slice ran unbounded (longest inter-yield gap ${maxSliceMs} ms over ${yieldStamps.length} yields)`);
  } finally {
    run?.dispose();
    store.restore();
  }
});

test('a previous-version envelope loads through the async lane and migrates', async () => {
  const store = storage();
  let run;
  try {
    const fixture = await bootWithFixture(store);
    run = fixture.run;
    const { owner, env } = fixture;
    const { state } = run;

    // Previous shape: the same valid data one version behind current. The
    // checksum covers data only, so the downgraded envelope stays honest;
    // the async lane's migration chain (28 -> 29) runs inside prepare.
    assert.ok(CURRENT_VERSION >= 29, 'fixture premise: a v28 predecessor exists');
    const previous = { ...env, version: CURRENT_VERSION - 1 };
    previous.checksum = fnv1a(JSON.stringify(previous.data));
    store.rows.set('sf.save.quick', JSON.stringify(previous));

    state.player.credits = 5;
    run.step(3);
    assert.equal(await owner.load('quick', { preferAsync: true }), true,
      'previous-version envelope restores through the budgeted async lane');
    assert.equal(state.player.credits, 4242, 'migrated restore lands the saved state');
    assert.ok(state.entityList.length >= 600, 'migrated restore carries the fixture entities');
  } finally {
    run?.dispose();
    store.restore();
  }
});
