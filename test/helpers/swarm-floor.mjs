import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { createRunState } from '../../src/core/runState.js';
import { SHIPS } from '../../src/data/ships.js';
import { SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote } from '../../src/data/swarmFloor.js';
import { fields } from '../../src/systems/fields.js';
import { mining } from '../../src/systems/mining.js';
import { runSession } from '../../src/systems/runSession.js';
import { ships, buildSlotList } from '../../src/systems/ships.js';
import { survivalArena } from '../../src/systems/survivalArena.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';
import { planWave } from '../../src/systems/survivalWavePlanner.js';

export function floorRoom(t) {
  const seed = 7, wave = 3, arenaId = 'helios_core';
  const sim = createSimulation({ seed, systems: [fields, ships, runSession, mining, survivalRewards, survivalArena] });
  t.after(() => sim.dispose());
  const { bus, state } = sim;
  state.mode = 'flight';
  const defId = 'ship_hornet';
  const fittings = Array(buildSlotList(SHIPS.find(row => row.id === defId)).length).fill(null);
  fittings[0] = 'wpn_pulse_laser_s';
  const owned = { defId, fittings, fittedInstances: { 0: { defId: fittings[0], instanceId: 'starter', charges: 7 } } };
  state.player.ownedShips = [owned];
  state.player.activeShipIndex = 0;
  const pilot = sim.spawn({ type: 'ship', team: 1, isPlayer: true, pos: { x: 100, z: 80 },
    vel: { x: 0, z: 0 }, mass: 60, radius: 10, hull: 200, hullMax: 200, data: { defId, fittings } });
  state.playerId = pilot.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), phase: 'active', arenaId, wave };
  const sales = [], refused = [];
  bus.on('swarm:floorPadBought', sale => sales.push(sale));
  bus.on('swarm:floorPadRefused', refusal => refused.push(refusal));
  bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave, mode: 'swarm', playerOrigin: pilot.pos }) });
  const arena = sim.registry.get('survivalArena');
  function step(seconds) {
    state.simTime = seconds;
    state.tick = Math.round(seconds * 60);
    arena.update(1 / 60, state);
  }
  step(0);
  function pad(id) {
    const entity = [...state.entities.values()].find(e => e.alive && e.data?.swarmFloorPad?.padId === id);
    assert.ok(entity, id);
    return entity;
  }
  function arm(entity) {
    Object.assign(pilot.pos, entity.pos);
    bus.emit(SWARM_FLOOR_ARM_REQUEST, swarmFloorPadQuote(entity));
  }
  const contact = entity => bus.emit('pickup:collected', { pickupId: entity.id, collectorId: pilot.id });
  function buy(entity) { arm(entity); contact(entity); }
  const fund = credits => bus.emit('run:awardRequested', { credits, reason: 'test_stake' });
  return { state, bus, pilot, owned, arena, spawn: spec => sim.spawn(spec), sales, refused, arm, contact, pad, step, buy, fund };
}
