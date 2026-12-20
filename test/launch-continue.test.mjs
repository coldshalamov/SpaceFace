import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { session } from './helpers/continueFlight.mjs';
import { createBus } from '../src/core/eventBus.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { campaignStore } from './helpers/campaignStore.mjs';
import { pinSaveRevision, resolvePinnedSaveRevision } from '../src/save/store/saveFileStore.js';

const raw = readFileSync(new URL('./fixtures/saves/continue-v27-tether.json', import.meta.url), 'utf8');
for (const outcome of ['complete', 'superseded', 'lost pilot']) {
  test('Continue after delayed native tow restoration • ' + outcome, async t => {
    const h = await session();
    t.after(() => h.dispose());
    const { state, owner, sim, saver } = h;
    const actions = [], commits = [], errors = [];
    const prepared = await restorePrepareSaveJsonAsync(raw, CURRENT_VERSION);
    assert.equal(prepared.ok, true);
    const token = { generation: 17 };
    saver.helpers = {
      ...saver.helpers,
      beginLoadedGameTransition() { actions.push('reserve'); return token; },
      finalizeLoadedGame(args) { actions.push(args.transitionToken === token ? 'finalize' : 'wrong token'); },
    };
    sim.bus.on('save:loaded', () => actions.push('loaded'));
    sim.bus.on('save:restoreCommitted', e => {
      actions.push('commit');
      const pilot = state.entities.get(state.playerId);
      const target = state.entities.get(state.player.tether.targetId);
      commits.push({ ...e, pilotLive: owner._sg02.records.get(pilot.id)?.body.isValid(),
        targetLive: owner._sg02.records.get(target.id)?.body.isValid(),
        tow: target.data.fixtureMarker, mode: state.mode });
    });
    sim.bus.on('save:error', e => errors.push(e));
    const complete = owner.completeRestoreSteps;
    let first = true;
    owner.completeRestoreSteps = function* (...args) {
      if (!first) return yield* complete.apply(this, args);
      first = false;
      actions.push('adopting');
      yield 'waiting-for-native-world';
      const result = yield* complete.apply(this, args);
      actions.push('adopted');
      if (outcome === 'superseded') saver.deferRunTransition(() => actions.push('new route'));
      if (outcome === 'lost pilot') state.entities.get(state.playerId).pos.x = NaN;
      return result;
    };
    const ok = await saver._restorePreparedEnvelopeAsync(saver._prepareEnvelope(prepared.env), 'fixture');
    assert.deepEqual(actions.slice(0, 4), ['reserve', 'loaded', 'adopting', 'adopted']);
    if (outcome === 'complete') {
      assert.equal(ok, true);
      assert.deepEqual(actions.slice(4), ['commit', 'finalize']);
      assert.equal(commits.length, 1);
      const c = commits[0];
      assert.equal(c.mode, 'loading');
      assert.ok(c.pilotLive && c.targetLive);
      assert.equal(c.tow, 'continue-crate');
      assert.notDeepEqual(c.restoredMotion.pos, { x: 0, z: 0 });
      const { x, z } = state.entities.get(state.playerId).pos;
      assert.deepEqual(c.restoredMotion.pos, { x, z });
    } else {
      assert.equal(commits.length, 0);
      assert.deepEqual(actions.slice(4), outcome === 'superseded' ? ['new route'] : ['loaded']);
      if (outcome === 'lost pilot') {
        assert.equal(ok, false);
        assert.equal(errors.at(-1).rollback, 'restored');
        assert.equal(state.mode, 'flight');
        assert.equal(state.entities.get(state.playerId).pos.x, -200);
      }
    }
  });
}

test('LIFE-34: a staged Continue pins its save revision and refuses the next autosave revision', async t => {
  const { store } = await campaignStore(t);
  const handle = store.campaign('life34pin');
  const header = generation => ({
    kind: 'campaign', campaignId: 'life34pin', gameVersion: 'test', schema: 1,
    savedAt: '2026-12-20T00:00:00Z', generation, playtime: 0, card: { name: 'Pilot' },
  });
  const payload = value => new TextEncoder().encode(JSON.stringify(value));

  await handle.write('quick', header(1), payload({ rev: 1 }));
  const pin = await pinSaveRevision(handle, 'quick');
  assert.deepEqual({ ...pin }, { slot: 'quick', generation: 1, recovery: false });
  const resolved = await resolvePinnedSaveRevision(handle, pin);
  assert.equal(resolved.header.generation, 1);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(resolved.payload)), { rev: 1 });

  // A concurrent autosave moves the slot to generation 2: the staged
  // candidate must refuse instead of loading bytes it never opened.
  await handle.write('quick', header(2), payload({ rev: 2 }));
  await assert.rejects(resolvePinnedSaveRevision(handle, pin), /Save revision changed/);
  const freshPin = await pinSaveRevision(handle, 'quick');
  assert.equal((await resolvePinnedSaveRevision(handle, freshPin)).header.generation, 2);

  // An absent slot pins to no revision and resolves absent until one lands.
  const absent = await pinSaveRevision(handle, 'manual-1');
  assert.equal(await resolvePinnedSaveRevision(handle, absent), null);
  await handle.write('manual-1', header(1), payload({ rev: 1 }));
  await assert.rejects(resolvePinnedSaveRevision(handle, absent), /Save revision changed/);
});

test('exit disarms late worker success or failure before the next Continue', () => {
  const bus = createBus(), actions = [];
  const { track, take } = installWorkerContinueTransition(bus, {
    workerActive: () => true, isCurrent: () => true,
    finalize: e => actions.push(e.slot),
  });
  installGameStartRecovery(bus, { workerContinue: { take }, failRestore: () => actions.push('failed'),
  });
  track({ generation: 1 });
  bus.emit('game:exitToMenu');
  bus.emit('save:restoreCommitted', { continueAdmission: 1, slot: 'stale' });
  bus.emit('save:error', { continueAdmission: 1 });
  track({ generation: 2 });
  bus.emit('save:restoreCommitted', { continueAdmission: 2, slot: 'retry' });
  assert.deepEqual(actions, ['retry']);
});
