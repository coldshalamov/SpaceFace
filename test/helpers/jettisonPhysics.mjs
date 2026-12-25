import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createSimulation } from '../../src/core/sim.js';
import { physics } from '../../src/core/physics.js';
import { combat } from '../../src/systems/combat.js';
import { addCargo, cargo } from '../../src/systems/cargo.js';
import { JETTISONED_CARGO_PAYLOAD_TYPE, lootShards } from '../../src/systems/lootShards.js';

function findPods(state) {
  const list = state.entityList || [];
  return list.filter((entity) => entity
    && entity.alive !== false
    && entity.type === 'payload'
    && entity.data
    && entity.data.payloadType === JETTISONED_CARGO_PAYLOAD_TYPE);
}

export function shipSpec(extra = {}) {
  return {
    type: 'ship',
    team: extra.team != null ? extra.team : 0,
    pos: extra.pos || { x: 0, z: 0 },
    vel: extra.vel || { x: 0, z: 0 },
    rot: extra.rot || 0,
    angVel: 0,
    radius: extra.radius || 12,
    mass: extra.mass || 16,
    hull: extra.hull != null ? extra.hull : 80,
    hullMax: extra.hullMax != null ? extra.hullMax : 80,
    shield: 0,
    shieldMax: 0,
    armorHp: 0,
    armorMax: 0,
    collides: true,
    flags: {},
    physicsBody: {
      schemaVersion: 1,
      radius: extra.radius || 12,
      mass: extra.mass || 16,
      inertiaY: 40,
      dynamic: true,
      ccd: true,
      material: 'ship',
      revision: 0,
    },
    data: { defId: extra.defId || 'ship_wasp', combatProfileId: 'combat_profile_standard_ship' },
  };
}

function boot(seed, systems = [cargo, lootShards, combat, physics]) {
  const sim = createSimulation({ seed, bus: createBus(), systems });
  const { state, helpers } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const player = sim.spawn(shipSpec({
    defId: 'ship_kestrel',
    mass: 18,
    hull: 120,
    hullMax: 120,
    radius: 14,
  }));
  state.playerId = player.id;
  state.player.cargo.capVolume = 80;
  state.player.cargo.capMass = 80;
  return {
    sim,
    state,
    helpers,
    player,
    cargoSys: sim.registry.get('cargo'),
    lootSys: sim.registry.get('lootShards'),
    combatSys: sim.registry.get('combat'),
    physicsSys: sim.registry.get('physics'),
    cleanup() {
      const physicsSys = sim.registry.get('physics');
      if (physicsSys && typeof physicsSys._disableSg02DynamicAuthority === 'function') {
        physicsSys._disableSg02DynamicAuthority();
      }
      sim.dispose();
    },
  };
}

export async function bootPhysics(seed) {
  const t = boot(seed);
  const ready = await t.physicsSys.prepareBackend(t.state);
  assert.equal(ready, true, 'rapier-dynamic should initialize headless');
  return t;
}

export function jettisonPod(t, commodityId, amount = 8) {
  assert.equal(addCargo(t.state, commodityId, amount), amount);
  assert.equal(t.cargoSys.jettison(commodityId, amount), amount);
  const pods = findPods(t.state).filter((pod) => pod.data.commodityId === commodityId);
  assert.equal(pods.length, 1, `one ${commodityId} pod`);
  return pods[0];
}
