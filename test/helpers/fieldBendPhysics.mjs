import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { createBus } from '../../src/core/eventBus.js';
import { fields } from '../../src/systems/fields.js';
import { physics } from '../../src/core/physics.js';

export const SEED = 14701;
export const BEND_SPEED = 4;
export const BEND_TICKS = 40;

export function boot(seed = SEED, { withPhysics = false } = {}) {
  const sim = createSimulation({
    seed,
    bus: createBus(),
    systems: withPhysics ? [fields, physics] : [fields],
  });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, collides: true,
    vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    hull: 200, hullMax: 200,
    flightModel: { inertia: 88 }, flags: {},
    physicsBody: { schemaVersion: 1, radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { combatProfileId: 'combat_profile_standard_ship' },
  });
  state.playerId = player.id;
  const events = [];
  sim.bus.on('fields:deployed', (p) => events.push({ name: 'fields:deployed', p, tick: state.tick }));
  return { sim, state, player, events, fieldsSys: sim.registry.get('fields'), physicsSys: sim.registry.get('physics') };
}

export async function bootPhysics(seed = SEED) {
  const t = boot(seed, { withPhysics: true });
  t.state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  assert.equal(await t.physicsSys.prepareBackend(t.state), true, 'rapier-dynamic should initialize headless');
  t.cleanup = () => {
    if (typeof t.physicsSys._disableSg02DynamicAuthority === 'function') {
      t.physicsSys._disableSg02DynamicAuthority();
    }
  };
  return t;
}

export function speed(e) {
  return Math.hypot(e.vel.x, e.vel.z);
}

export function cargoPod(sim, x, z, mass = 0.4) {
  return sim.spawn({
    type: 'pickup', team: 9, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 3,
    collides: false,
    physicsBody: { schemaVersion: 1, radius: 3, mass, inertiaY: 1, dynamic: true, ccd: false, material: 'sensor', revision: 0 },
    data: { kind: 'cargo', commodityId: 'cmdty_scrap_metal', amount: 2, jettisonedCargo: true },
  });
}

export function debris(sim, x, z, mass = 2) {
  return sim.spawn({
    type: 'wreck', team: 9, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 4, collides: true,
    physicsBody: { schemaVersion: 1, radius: 4, mass, inertiaY: 4, dynamic: true, ccd: false, material: 'debris', revision: 0 },
    data: { majorDebris: true, parentType: 'debris' },
  });
}

export function wreckHull(sim, x, z, mass = 3) {
  return sim.spawn({
    type: 'wreck', team: 9, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 6, collides: true,
    physicsBody: { schemaVersion: 1, radius: 6, mass, inertiaY: 8, dynamic: true, ccd: false, material: 'debris', revision: 0 },
    data: { parentType: 'freighter', salvagePool: { cmdty_scrap_metal: 2 } },
  });
}

export function npcHull(sim, x, z, mass = 16) {
  return sim.spawn({
    type: 'ship', team: 1, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0, radius: 10, collides: true,
    hull: 80, hullMax: 80, flightModel: { inertia: 40 },
    physicsBody: { schemaVersion: 1, radius: 10, mass, inertiaY: 40, dynamic: true, ccd: true, material: 'ship', revision: 0 },
    data: { ai: { doctrine: 'balanced', passive: true }, combatProfileId: 'combat_profile_standard_ship' },
  });
}
