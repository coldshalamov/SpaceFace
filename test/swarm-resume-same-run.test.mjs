import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { runSession } from '../src/systems/runSession.js';
import { ships } from '../src/systems/ships.js';
import { bombs } from '../src/systems/bombs.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { loadCrucibleMeta, swarmResumeFor, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { swarmLegendaryByOfferId } from '../src/data/swarmDraft.js';
import * as sandbox from '../src/ui/sandbox/sandboxSetup.js';
import { swarmArcadeSeedFor } from '../src/data/swarmLadder.js';

const SEED = swarmArcadeSeedFor('helios_core');

function storageFor(t) {
  const bag = new Map();
  const storage = {
    getItem: (key) => bag.get(key) ?? null,
    setItem: (key, value) => bag.set(key, String(value)),
    removeItem: (key) => bag.delete(key),
  };
  useCrucibleMetaStorage(storage);
  t.after(() => useCrucibleMetaStorage(null));
  return storage;
}

/** One sitting: a run begun fresh, or from the kept slot. */
function sit(t, resume = null) {
  const sim = createSimulation({ seed: SEED, systems: [ships, bombs, runSession, survivalDraft, survivalRun, survivalResults] });
  t.after(() => sim.dispose());
  const { state, bus, registry } = sim;
  const run = registry.get('survivalRun');
  state.mode = 'loading';
  bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core',
    ...(resume ? { startWave: resume.wave, resume } : {}),
  });
  registry.get('ships').buyShip({ defId: 'ship_hornet', setActive: true, grant: true });
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, hull: 100, hullMax: 100,
    pos: { x: 0, z: 0 }, data: { defId: 'ship_hornet', fittings: [] } }).id;
  const go = (...phases) => {
    for (const nextPhase of phases) {
      bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: state.tick });
    }
  };
  return {
    sim, state, bus, go,
    clear(wave) {
      state.run.wave = wave;
      state.simTime += 30;
      bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'cohort', starved: false, admitted: 5 });
    },
    toBreak() {
      for (let i = 0; i < 600 && state.run.phase !== 'draft'; i += 1) run.update(1 / 60);
      assert.equal(state.run.phase, 'draft');
    },
    quit() { bus.emit('game:exitToMenu', { source: 'pause' }); return swarmResumeFor(loadCrucibleMeta()); },
  };
}

test('a run flown in two sittings banks the checkpoint it earned', (t) => {
  storageFor(t);
  const first = sit(t);
  first.state.mode = 'flight';
  first.go('arena_intro', 'wave_intro', 'active');
  first.bus.emit('run:waveStarted', { wave: 1 });
  for (const wave of [1, 2, 3]) first.clear(wave);
  first.toBreak();
  const kept = first.quit();
  assert.equal(kept.wave, 4);

  const second = sit(t, kept);
  second.state.mode = 'flight';
  second.go('arena_intro', 'wave_intro', 'active');
  second.bus.emit('run:waveStarted', { wave: 4 });
  for (const wave of [4, 5]) second.clear(wave);
  second.bus.emit('run:endRequested', { outcome: 'defeat', reason: 'player_death' });
  const [row] = loadCrucibleMeta().history.slice(-1);
  assert.equal(row.startWave, 1, 'the run opened at round 1');
  assert.equal(row.wavesCleared, 5);
  assert.ok(row.durationS >= 149, 'the first sitting is on the clock');
  assert.equal(loadCrucibleMeta().ladder.arenas.helios_core.checkpoint, 1, 'the first zone opens its checkpoint');
});

test('quitting before the boss card is picked comes back to that card', (t) => {
  storageFor(t);
  const first = sit(t);
  first.state.mode = 'flight';
  first.go('arena_intro', 'wave_intro', 'active');
  first.state.run.wave = 5;
  first.bus.emit('swarm:bossDown', { name: 'Iron Maw', wave: 5 });
  first.bus.emit('run:awardRequested', { xp: 900, reason: 'boss' });
  first.clear(5);
  first.toBreak();
  const hand = first.state.run.pilot.offer.cards;
  assert.ok(hand.some((id) => swarmLegendaryByOfferId(id)), 'the boss hand carries its trophy');
  const kept = first.quit();

  const second = sit(t, kept);
  second.bus.emit('run:loadoutReady', {});
  second.bus.emit('run:openingPrepareRequested', {});
  assert.equal(second.state.run.phase, 'draft', 'Resume opens the break, not round 6');
  const again = second.state.run.pilot.offer.cards;
  const trophy = again.findIndex((id) => swarmLegendaryByOfferId(id));
  assert.ok(trophy >= 0, 'the trophy is still in the hand');
  second.bus.emit('run:pilotCardRequested', { index: trophy, runToken: second.state.run.retireToken });
  assert.equal(second.state.run.telemetry.bossHandOwed, undefined, 'taking it settles it');
});

test('a resumed run brings back the ships and spare parts it paid for', (t) => {
  storageFor(t);
  const first = sit(t);
  const yard = first.sim.registry.get('ships');
  yard.grantModule({ defId: 'wpn_autocannon_s' });
  const { ownedShips, moduleInventory } = first.state.player;
  const parked = ownedShips.length - 1;
  yard.fitModule({ shipIndex: parked, slotIndex: 0, instanceId: moduleInventory.at(-1).instanceId, swarmGrant: true });
  yard.buyShip({ defId: 'ship_wasp', setActive: true, grant: true });
  yard.grantModule({ defId: 'wpn_autocannon_s' });
  first.go('arena_intro', 'wave_intro', 'active');
  first.clear(1);
  first.toBreak();
  const roster = (s) => s.player.ownedShips.map((row) => `${row.defId}:${row.fittings.filter(Boolean)}`).sort();
  const spares = (s) => s.player.moduleInventory.map((item) => item.defId).sort();
  const before = [roster(first.state), spares(first.state)];
  const kept = first.quit();

  const fresh = createSimulation({ seed: SEED, systems: [ships, runSession] });
  t.after(() => fresh.dispose());
  fresh.state.mode = 'loading';
  fresh.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: 'helios_core', startWave: kept.wave, resume: kept });
  const ctx = { state: fresh.state, bus: fresh.bus, registry: fresh.registry };
  fresh.registry.get('ships').buyShip({ defId: kept.ship.defId, setActive: true, grant: true });
  sandbox.restoreSwarmHangar?.(ctx, kept.ship);
  assert.deepEqual(roster(fresh.state), before[0]);
  assert.deepEqual(spares(fresh.state), before[1]);
  assert.equal(fresh.state.player.ownedShips[fresh.state.player.activeShipIndex].defId, 'ship_wasp');
});

test('a ship the new boot already has parked wears what the run left on it', (t) => {
  storageFor(t);
  const first = sit(t);
  const yard = first.sim.registry.get('ships');
  const boot = (s) => s.player.ownedShips.push({ defId: 'ship_wasp', fittings: ['wpn_pulse_laser_s'] }) - 1;
  const parked = boot(first.state);
  // The boot's own gun was taken off it and a paid one bolted on.
  yard.takeFittedModuleInstance(parked, 0);
  yard.grantModule({ defId: 'wpn_autocannon_s' });
  yard.fitModule({ shipIndex: parked, slotIndex: 0, instanceId: first.state.player.moduleInventory.at(-1).instanceId, swarmGrant: true });
  first.go('arena_intro', 'wave_intro', 'active');
  first.clear(1);
  first.toBreak();
  const kept = first.quit();

  const second = sit(t, kept);
  const at = boot(second.state);
  const ctx = { state: second.state, bus: second.bus, registry: second.sim.registry };
  const count = second.state.player.ownedShips.length;
  sandbox.restoreSwarmHangar(ctx, kept.ship);
  assert.deepEqual(second.state.player.ownedShips[at].fittings.filter(Boolean), ['wpn_autocannon_s']);
  assert.equal(second.state.player.ownedShips.length, count, 'and it is not granted twice');
  assert.deepEqual(second.state.player.moduleInventory, [], 'the gun it replaced is not a free spare');
  sandbox.restoreSwarmHangar(ctx, { ...kept.ship, parked: undefined, spares: undefined });
  assert.deepEqual(second.state.player.ownedShips[at].fittings.filter(Boolean), ['wpn_autocannon_s'], 'an older slot changes nothing');
});

test('after a Resume the free gun is still the free one, and the paid part still sells', (t) => {
  storageFor(t);
  const arm = (sitting) => {
    const yard = sitting.sim.registry.get('ships');
    const ids = {};
    for (const defId of ['wpn_pulse_laser_s', 'wpn_autocannon_s']) {
      yard.grantModule({ defId });
      ids[defId] = sitting.state.player.moduleInventory.at(-1).instanceId;
    }
    return ids;
  };
  const first = sit(t);
  const { wpn_pulse_laser_s: paid } = arm(first);
  // The old sitting's id for the free gun is the new sitting's id for the paid one.
  first.bus.emit('run:modifierRecordRequested', {
    record: { kind: 'catalog', defId: 'wpn_autocannon_s', slotIndex: 0, startingEquipment: true, instanceId: paid }, wave: 1,
  });
  first.go('arena_intro', 'wave_intro', 'active');
  first.clear(1);
  first.toBreak();
  const second = sit(t, first.quit());
  const ids = arm(second);
  assert.equal(ids.wpn_pulse_laser_s, paid);
  const free = new Set(second.sim.registry.get('survivalDraft').refitRows()
    .flatMap((row) => row.spares).filter((item) => item.startingEquipment).map((item) => item.instanceId));
  assert.deepEqual([...free], [ids.wpn_autocannon_s]);
});
