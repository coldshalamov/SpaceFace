import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { defaultShipAppearance } from '../src/core/shipAppearance.js';
import { createSimulation } from '../src/core/sim.js';
import { createSimulationRunner, LOOP_FIXED_DT as DT } from '../src/core/simulationRunner.js';
import { physics } from '../src/core/physics.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';

test('main recovery presents only native-committed packets and retires their world ownership', async () => {
  const state = createGameState(91);
  state.mode = 'flight';
  state.timeScale = 1;
  state.world.currentSectorId = 'sector_helios_prime';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const localProjectiles = [];
  state.weaponVfxProjectiles = localProjectiles;
  const bus = createBus();
  const sim = createSimulation({ state, bus, systems: [physics] });
  const physicsSystem = sim.registry.get('physics');
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  physicsSystem._sg02 = owner;
  const ship = sim.spawn(makeShipEntitySpec('ship_kestrel', {
    isPlayer: true, factionId: 'faction_free', appearance: defaultShipAppearance('ship_kestrel'),
    fittings: fittingsFromDefaultModules('ship_kestrel', []), legacyWeaponFallback: false,
  }));
  state.playerId = ship.id;
  const target = sim.spawn({ type: 'payload', pos: { x: 80, z: 0 }, radius: 8, alive: true });
  const att = {
    id: 'att_000001', state: 'active', ownerId: ship.id, targetId: target.id,
    ownerGeneration: ship.occupantGeneration, targetGeneration: target.occupantGeneration,
    sourceAnchorLocal: { x: 0, z: 0 }, targetAnchorLocal: { x: 0, z: 0 },
  };
  state.combat = { ...state.combat, attachments: { byId: { [att.id]: att } } };
  state.player.tether = { active: true, attachmentId: att.id, targetId: target.id, restLength: 80 };
  const projectile = sim.spawn({
    type: 'projectile', pos: { x: 400, y: 0, z: 0 }, vel: { x: 10, y: 0, z: 0 }, radius: 1,
    data: { weaponId: 'wpn_pulse_laser_s' }, team: 0, ownerId: ship.id,
  });
  let rejectPacket = false;
  let startFuse = false;
  const gameplayTells = [];
  const presentedTells = [];
  bus.on('ai:telegraph', (tell) => gameplayTells.push(tell));
  bus.on('ai:telegraph', (tell) => presentedTells.push(tell), { committedPresentation: true });
  const registry = {
    ctx: { simLane: 'main', bus },
    runtimeManifest: { profileId: 'production' },
    get: sim.registry.get,
    step(dt, boundary) {
      // The production registry owns its input command boundary during keepalives.
      if (state.ui.screenStack.length) {
        state.tick++;
        boundary.publishInputCommand(state.input, state.tick);
        return 'keepalive';
      }
      const result = sim.stepWithResult(dt, boundary);
      if (startFuse) {
        startFuse = false;
        bus.emit('ai:telegraph', { entityId: target.id, targetId: ship.id, doctrineId: 'detonator_run',
          kind: 'detonator_fuse', phase: 'fuse_cue', durationTicks: 48, tick: state.tick });
      }
      if (rejectPacket) projectile.pos.y = NaN;
      return result;
    },
  };
  const runner = createSimulationRunner(state, registry);
  const draw = () => runner.consumeLatestCompletedTick({});
  try {
    physicsSystem._nativeRestoreDeferred = true;
    runner.stepOnce();
    draw();
    assert.equal(state.weaponVfxProjectiles, localProjectiles, 'advancing a tick without a native solve cannot take draw ownership');

    physicsSystem._nativeRestoreDeferred = false;
    runner.stepOnce();
    assert.equal(state.weaponVfxProjectiles, localProjectiles, 'publication is applied at the pre-draw consumption boundary');
    draw();
    const first = runner.getDiagnostics().combatDrawPackets;
    assert.equal(first.tick, state.tick);
    assert(state.render.combatActors.owns(ship.id, ship.occupantGeneration));
    assert.equal(state.render.combatActors.owns(ship.id, ship.occupantGeneration + 1), false);
    assert.equal(state.render.combatLine.tether.attachmentId, att.id);
    assert.equal(state.render.combatLine.tether.targetGeneration, target.occupantGeneration);
    assert.equal(state.weaponVfxProjectiles[0].id, projectile.id);

    rejectPacket = true;
    startFuse = true;
    runner.stepOnce();
    assert.equal(gameplayTells.length, 1, 'gameplay subscribers still settle on the authored step');
    draw();
    assert.equal(presentedTells.length, 0, 'the Fuse remains staged while its packet is invalid');
    assert.deepEqual(runner.getDiagnostics().combatDrawPackets, first, 'an invalid draw packet holds the previous accepted sample');
    rejectPacket = false;
    projectile.pos.y = 0;

    state.ui.screenStack.push('pause');
    const pausedTick = state.tick;
    runner.advance(DT, 1);
    assert.equal(state.tick, pausedTick + 1);
    draw();
    assert.deepEqual(runner.getDiagnostics().combatDrawPackets, first, 'keepalive ticks never publish gameplay packets');
    state.ui.screenStack.pop();

    runner.stepOnce();
    assert.equal(presentedTells.length, 0, 'a completed native step still waits for draw admission');
    draw();
    draw();
    assert.equal(presentedTells.length, 1);
    assert.equal(presentedTells[0].sourceGeneration, target.occupantGeneration);
    assert.equal(presentedTells[0].tick, gameplayTells[0].tick);
    assert.equal(runner.getDiagnostics().combatDrawPackets.requiredOutcomeSequence, 1);

    state.render.admissionRunGeneration = 9;
    draw();
    assert.equal(state.render.combatActors, undefined);
    assert.equal(state.render.combatLine, undefined);
    assert.equal(state.weaponVfxProjectiles, localProjectiles);
    runner.stepOnce();
    draw();
    assert(runner.getDiagnostics().combatDrawPackets.epoch > first.epoch);
    assert.equal(state.render.combatLine.tether.attachmentId, att.id);

    state.render.admissionRunGeneration = 10;
    state.mode = 'loading';
    const savedTick = state.tick;
    const restoredMotion = { tick: savedTick, simTime: state.simTime, pos: ship.pos, vel: ship.vel };
    bus.emit('save:restoreCommitted', { restoredMotion: { ...restoredMotion, tick: savedTick - 1 } });
    assert.equal(state.render.continueAdmission, undefined, 'a stale restore event cannot arm the gate');
    bus.emit('save:restoreCommitted', { restoredMotion });
    const restore = state.render.continueAdmission;
    assert.equal(restore.receipt.tick, savedTick);
    assert.equal(restore.picture, null, 'the staged receipt alone cannot open the gate');
    state.mode = 'flight';
    assert.equal(runner.stepOnce(), false, 'explicit ticks are blocked by the same admission');
    assert.equal(runner.advance(4 * DT, 1).steps, 0);
    assert.equal(state.accumulator, 0);
    draw();
    assert.deepEqual(restore.picture, {
      admission: 10, epoch: restore.receipt.epoch, packetSequence: restore.receipt.packetSequence,
      tick: savedTick, playerId: ship.id, playerGeneration: ship.occupantGeneration,
      sectorId: state.world.currentSectorId, enterSerial: state.world.enterSerial,
    });
    assert.equal(state.render.combatLine.tether.attachmentId, att.id);
    restore.submittedFrame = 3;
    assert.equal(runner.stepOnce(), false, 'a covered draw cannot open the gate');
    restore.uncoveredFrame = 3;
    assert.equal(runner.advance(DT, 1).steps, 1);
    assert.equal(state.tick, savedTick + 1);
    assert(physicsSystem.hasCompletedAuthoritativeStep(state, state.tick));

    state.render.admissionRunGeneration = 11;
    bus.emit('save:restoreCommitted', { restoredMotion: { ...restoredMotion, tick: state.tick, simTime: state.simTime } });
    assert.equal(runner.stepOnce(), false);
    state.render.admissionRunGeneration = 12;
    assert.equal(runner.stepOnce(), true, 'a superseding transition cannot inherit the hold');
    assert.equal(state.render.continueAdmission, undefined);
  } finally {
    runner.close();
    physicsSystem.destroy();
    sim.dispose();
  }
  assert.equal(state.render.combatActors, undefined);
  assert.equal(state.render.combatLine, undefined);
  assert.equal(state.weaponVfxProjectiles, localProjectiles);
});

test('main recovery discards a mutated step without a native receipt and locks save', () => {
  const state = createGameState(91);
  state.mode = 'flight';
  state.timeScale = 1;
  const bus = createBus();
  const unconfirmed = { canStepAuthoritativeWorld: () => true, hasCompletedAuthoritativeStep: () => false };
  let quarantined = 0;
  const save = { quarantineAuthority() { quarantined++; } };
  const registry = {
    ctx: { simLane: 'main', bus },
    runtimeManifest: { profileId: 'production' },
    get(name) { return name === 'physics' ? unconfirmed : name === 'save' ? save : null; },
    step(dt, boundary) {
      state.tick++;
      state.simTime += dt;
      boundary.publishInputCommand(state.input, state.tick);
      return 'gameplay';
    },
  };
  const runner = createSimulationRunner(state, registry);
  assert.throws(() => runner.stepOnce(), /Native physics did not complete/);
  assert.equal(quarantined, 1);
  assert.equal(runner.isClosed(), true);
  assert.equal(runner.getDiagnostics().combatDrawPackets, null);
  assert.equal(runner.getPendingCompletedTickCount(), 0);
});
