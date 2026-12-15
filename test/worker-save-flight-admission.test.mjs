import test from 'node:test';
import assert from 'node:assert/strict';
import { bootRealPath, writeRealPathInput } from '../scripts/lib/bench/realPath.mjs';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { save } from '../src/save/saveSystem.js';
import { applyLaneMode } from '../src/core/simLaneCommands.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { focusLossPauseBlocked } from '../src/core/focusLossHold.js';
import { fnv1a } from '../src/save/checksum.js';
import { installSalvageTenderSaveAdapter } from '../src/features/salvageTender/saveAdapter.js';
import { addCargo } from '../src/systems/cargo.js';

import { campaignStore } from './helpers/campaignStore.mjs';

test('live Quick Save detaches the current flight before paced encoding and keeps the newest write', async t => {
  const { store } = await campaignStore(t);
  let run;
  let releaseAdapter;
  try {
    run = await bootRealPath({ seed: 4242,
      systems: [Object.create(save), 'flightV3', 'actions', 'physics'],
      hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }] });
    const { state, bus } = run;
    const owner = run.runtime.getSystem('save');
    owner.helpers.saveFileStore = store;
    releaseAdapter = installSalvageTenderSaveAdapter(owner);
    state.world.currentSectorId = 'sector_helios_prime';
    writeRealPathInput(state, { moveX: 1 });
    run.step(30);
    assert.equal(state.mode, 'flight');
    assert.equal(owner._frozenTickBoundary(), false);
    assert.ok(Math.hypot(run.player.vel.x, run.player.vel.z) > 10);
    const completed = [];
    bus.on('save:completed', receipt => completed.push(receipt));

    // Hold only the acknowledgement. The writer now owns accepted bytes,
    // even if another save or a restore retires the originating simulation.
    function holdQuick(label) {
      const write = owner._writeSnapshot;
      const gate = Promise.withResolvers();
      owner._writeSnapshot = async function (...args) {
        const receipt = await write.apply(this, args);
        await gate.promise;
        return receipt;
      };
      bus.emit('game:save', { slot: 'quick', label });
      owner._writeSnapshot = write;
      return { release: gate.resolve, promise: owner._activePacedSave.promise };
    }

    const xz = ({ x, z }) => ({ x, z });
    const bound = { tick: state.tick, playtimeS: Math.floor(state.meta.playtimeS),
      pos: xz(run.player.pos), vel: xz(run.player.vel) };
    state.player.credits = 2302;
    assert.equal(addCargo(state, 'cmdty_ore_iron', 7), 7);
    // Legacy bulletins can include nested, mutable details.
    const previousDockLine = { text: 'Original bulletin', detail: { severity: 1 } };
    state.worldNews = { dockLines: [previousDockLine] };
    const physics = run.runtime.getSystem('physics');
    const liveWorld = physics._sg02.world;
    const quick = holdQuick('Flying at capture');
    assert.equal(physics._sg02.world, liveWorld, 'F5 captures without replacing the active solver');
    assert.equal(focusLossPauseBlocked(state), false, 'a detached save can no longer block background pause');
    assert.ok(state.save.pendingWrite);
    assert.equal(completed.length, 0);
    state.player.credits = 3302;
    assert.equal(addCargo(state, 'cmdty_ore_iron', 1), 1);
    state.meta.playtimeS += 10;
    previousDockLine.detail.severity = 2;
    run.step(5);
    assert.ok(state.tick > bound.tick, 'real native flight advances with Quick still pending');
    assert.notDeepEqual(xz(run.player.pos), bound.pos);

    quick.release();
    assert.equal(await quick.promise, true);
    assert.equal(completed.length, 1);
    const { blockingSamples, serializerTimings } = completed[0];
    assert.deepEqual(serializerTimings.map(({ key }) => key), [
      'physics.export', 'otherSaveReaders',
    ]);
    assert.ok(serializerTimings.every(({ ms }) => Number.isFinite(ms) && ms >= 0));
    const capture = blockingSamples.find(({ phase }) => phase === 'serialize');
    assert.ok(capture && serializerTimings.reduce((sum, { ms }) => sum + ms, 0) <= capture.ms);
    const selected = JSON.parse(await owner.exportSlotAsync('quick'));
    assert.equal(selected.label, 'Flying at capture');
    assert.equal(selected.playtimeS, bound.playtimeS);
    assert.equal(selected.checksum, fnv1a(JSON.stringify(selected.data)));
    assert.equal(selected.data.entities.tick, bound.tick);
    assert.deepEqual(selected.data.entities.player.pos, bound.pos);
    assert.deepEqual(selected.data.entities.player.vel, bound.vel);
    const native = selected.data.physics;
    assert.equal(native.schema, 5);
    const playerBody = Object.values(native.bodies).find(body => body.isPlayer);
    assert.deepEqual({ x: playerBody.x, z: playerBody.z }, bound.pos);
    assert.deepEqual({ x: playerBody.vx, z: playerBody.vz }, bound.vel);
    assert.equal(selected.data.player.credits, 2302);
    assert.equal(selected.data.cargo.items.cmdty_ore_iron, 7);
    assert.equal(selected.data.worldNews.dockLines[0].detail.severity, 1);

    previousDockLine.legacyRuntimeHint = () => 'ignored by the existing JSON serializer';
    const legacy = holdQuick('Legacy JSON capture');
    previousDockLine.detail.severity = 3;
    delete previousDockLine.legacyRuntimeHint;
    legacy.release();
    assert.equal(await legacy.promise, true, 'clone-incompatible data the old writer could stringify still saves');
    const legacyLine = JSON.parse(await owner.exportSlotAsync('quick')).data.worldNews.dockLines[0];
    assert.deepEqual(legacyLine, { text: 'Original bulletin', detail: { severity: 2 } });

    const older = holdQuick('Older paced save');
    state.player.credits = 4302;
    assert.equal(owner.save('quick', { label: 'Newer Quick save' }), true);
    assert.equal(await owner._lastSaveDurability, true);
    const latestRaw = await owner.exportSlotAsync('quick');
    older.release();
    assert.equal(await older.promise, false);
    assert.equal(await owner.exportSlotAsync('quick'), latestRaw);
    assert.equal(JSON.parse(latestRaw).data.player.credits, 4302);

    const preRestore = holdQuick('Pre-restore save');
    assert.equal(await owner.load('quick'), true);
    const restoredRaw = await owner.exportSlotAsync('quick');
    assert.equal(JSON.parse(restoredRaw).data.player.credits, 4302);
    preRestore.release();
    assert.equal(await preRestore.promise, false, 'another restore boundary retires a waiting Quick save');
    assert.equal(await owner.exportSlotAsync('quick'), restoredRaw);
    assert.equal(state.save.pendingWrite, null, 'the retired Quick clears only its own pending marker');
  } finally {
    releaseAdapter?.();
    run?.dispose();
  }
});

test('a paused save retakes the complete snapshot if flight advances and pauses again during capture', async t => {
  const { store } = await campaignStore(t);
  let run;
  try {
    run = await bootRealPath({ seed: 4242,
      systems: [Object.create(save), 'flightV3', 'actions', 'physics'],
      hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }] });
    const { state } = run;
    const owner = run.runtime.getSystem('save');
    owner.helpers.saveFileStore = store;
    state.world.currentSectorId = 'sector_helios_prime';
    state.player.credits = 2302;
    state.mode = 'paused';
    const originalSteps = owner._serializeDataSteps;
    owner._serializeDataSteps = function* () {
      const iterator = originalSteps.call(this);
      // Let the player prefix serialize before the first frame hop.
      let result = iterator.next();
      while (!result.done && result.value !== 'serialize:player') result = iterator.next();
      if (result.done) return result.value;
      yield result.value;
      return yield* iterator;
    };
    let resume;
    const originalYield = owner._restoreFrameYield;
    owner._restoreFrameYield = () => {
      owner._restoreFrameYield = originalYield;
      return new Promise(resolve => { resume = resolve; });
    };
    const clock = globalThis.performance;
    let time = 0;
    let pending;
    try {
      globalThis.performance = { now: () => (time += 20) };
      pending = owner.saveAsync('quick');
    } finally {
      globalThis.performance = clock;
    }
    assert.equal(typeof resume, 'function');
    state.mode = 'flight';
    state.player.credits = 4302;
    writeRealPathInput(state, { moveX: 1 });
    run.step(30);
    state.mode = 'paused';
    const { tick, simTime } = state;
    resume();
    assert.equal(await pending, true);

    const { data } = JSON.parse(await owner.exportSlotAsync('quick'));
    assert.equal(data.player.credits, 4302);
    assert.equal(data.entities.tick, tick);
    assert.equal(data.entities.simTime, simTime);
    const native = data.physics;
    const body = Object.values(native.bodies).find(row => row.isPlayer);
    assert.deepEqual({ x: body.x, z: body.z }, data.entities.player.pos);
  } finally {
    run?.dispose();
  }
});

for (const deferred of [true, false]) {
  test(`paused save restore ${deferred ? 'waits for main flight admission' : 'retains standalone flight completion'}`, async t => {
    const { store } = await campaignStore(t);
    let run;
    try {
      run = await bootRealPath({ seed: 4242,
        systems: [Object.create(save), 'flightV3', 'actions', 'physics'],
        hulls: [{ hullId: 'ship_kestrel', pos: { x: 0, z: 0 }, isPlayer: true }] });
      const owner = run.runtime.getSystem('save');
      owner.helpers.saveFileStore = store;
      run.runtime.getHelpers().deferFlightAdmission = deferred;
      run.state.world.currentSectorId = 'sector_helios_prime';
      run.step(2);
      writeRealPathInput(run.state, { moveX: 1 });
      run.step(60);
      writeRealPathInput(run.state);
      assert(Math.hypot(run.player.vel.x, run.player.vel.z) > 10, 'real propulsion establishes a moving save');
      assert.equal(addCargo(run.state, 'cmdty_ore_iron', 52), 52);
      assert.equal(addCargo(run.state, 'cmdty_silicate', 7), 7);
      run.state.mode = 'paused';
      createTimeEffects(run.state).set('ui:pausing-screen', { scale: 0 });
      const writes = [];
      run.bus.on('save:completed', payload => writes.push(payload));
      run.bus.emit('game:save', { slot: 'quick', label: 'Paused flight' });
      assert.equal(await owner._activePacedSave.promise, true);
      assert.equal(writes.length, 1);
      const envelope = JSON.parse(await owner.exportSlotAsync('quick'));
      assert.equal(envelope.data.ui, undefined, 'pause overlays are transient');
      assert.equal(envelope.data.timeScale, undefined, 'save bytes carry no freeze scalar');
      assert.equal(envelope.data.timeEffects, undefined, 'save bytes carry no runtime freeze requests');

      run.state.mode = 'menu';
      const modes = [];
      const loaded = [];
      const committed = [];
      run.bus.on('mode:changed', payload => modes.push(payload.mode));
      run.bus.on('save:loaded', payload => loaded.push(payload));
      run.bus.on('save:restoreCommitted', payload => committed.push(payload));
      assert.equal(await owner.load('quick'), true);
      assert.equal(loaded.length, 1);
      assert.equal(loaded[0].visualGatePending, deferred);
      assert.equal(committed.length, 1);
      const motion = committed[0].restoredMotion;
      const savedPlayer = envelope.data.entities.player;
      assert.deepEqual(motion?.pos, { x: savedPlayer.pos.x, z: savedPlayer.pos.z });
      assert.deepEqual(motion?.vel, { x: savedPlayer.vel.x, z: savedPlayer.vel.z });
      const restoredPlayer = run.state.entities.get(run.state.playerId);
      assert.deepEqual(motion.pos, { x: restoredPlayer.pos.x, z: restoredPlayer.pos.z },
        'the committed receipt captures the completed native restore before gameplay');
      assert.deepEqual(motion.vel, { x: restoredPlayer.vel.x, z: restoredPlayer.vel.z },
        'the committed receipt captures native velocity before any gameplay step');
      assert(Object.isFrozen(motion) && Object.isFrozen(motion.pos) && Object.isFrozen(motion.vel));
      const bridgedMotion = projectBridgeEvent('save:restoreCommitted', committed[0]).flat?.restoredMotion;
      assert.deepEqual(bridgedMotion, motion, 'the actual event bridge keeps detached motion primitives');
      const immutableMotion = structuredClone(motion);
      assert.deepEqual(loaded[0].restoredEconomy, {
        credits: envelope.data.player.credits,
        cargoItems: envelope.data.cargo.items,
      }, 'the restore receipt reflects the selected save before resumed gameplay');
      const restoredEconomy = structuredClone(loaded[0].restoredEconomy);
      assert.equal(addCargo(run.state, 'cmdty_ore_iron', 1), 1);
      run.state.player.credits += 1;
      assert.deepEqual(loaded[0].restoredEconomy, restoredEconomy,
        'later changes to the canonical player cannot mutate the restore receipt');
      assert.equal(run.state.mode, deferred ? 'loading' : 'flight');
      assert.equal(modes.includes('flight'), !deferred,
        'the worker must not announce a transient flight before main visual admission');
      assert.deepEqual(createTimeEffects(run.state).describeRequests(), {},
        'restore releases its own freeze; the main loading owner holds the presentation gate');
      assert.equal(owner._restoring, false, 'the native restore has finished before visual handoff');
      if (deferred) {
        assert.equal(applyLaneMode(run.state, run.bus, 'flight'), true,
          'only the existing main-to-worker mode command admits completed flight');
        assert.equal(modes.at(-1), 'flight');
      }
      run.player = run.state.entities.get(run.state.playerId);
      const tick = run.state.tick;
      const simTime = run.state.simTime;
      run.step(2);
      writeRealPathInput(run.state, { brake: true });
      run.step(30);
      assert(Math.abs(Math.hypot(run.player.vel.x, run.player.vel.z)
        - Math.hypot(immutableMotion.vel.x, immutableMotion.vel.z)) > 2,
      'later real braking changes live speed beyond the restoration tolerance');
      assert.deepEqual(committed[0].restoredMotion, immutableMotion,
        'subsequent physics cannot rewrite the restore-boundary receipt');
      assert.deepEqual(bridgedMotion, immutableMotion,
        'event replay can retain the restore speed while live physics advances');
      assert(run.state.tick > tick);
      assert(run.state.simTime > simTime);
      run.assertBodies(run.player, 'restored admitted flight');
      assert.equal(run.proof().physicsBackend, 'rapier-dynamic');
    } finally {
      run?.dispose();
    }
  });
}
