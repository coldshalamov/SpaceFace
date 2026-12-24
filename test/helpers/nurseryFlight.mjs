import { createGameState } from '../../src/core/gameState.js';
import { createBus } from '../../src/core/eventBus.js';
import { core } from '../../src/core/coreSystem.js';
import { world as worldSystem } from '../../src/systems/world.js';
import { asteroidSites } from '../../src/systems/asteroidSites.js';
import { ships } from '../../src/systems/ships.js';
import { sectorLocalToGlobalForSector } from '../../src/data/sectorCoordinates.js';

const SEED = 4242;
export const DT = 1 / 60;
export const CHARON = 'sector_charon_expanse';
export const NURSERY_SITE = 'cinder_nursery';
export const NURSERY_WORLD_SITE = 'world_site_charon_cinder_nursery';

export function bootGame(seed = SEED) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.meta.seed = seed;
  const bus = createBus();
  const events = [];
  const rawEmit = bus.emit.bind(bus);
  bus.emit = (type, payload) => {
    events.push({ type, payload });
    return rawEmit(type, payload);
  };
  const helpers = {};
  const systems = {};
  const registry = { get: (name) => systems[name] || null };
  const ctx = { state, bus, helpers, registry };
  core.init(ctx);
  const player = helpers.spawnEntity({
    type: 'ship', pos: { x: 0, z: 0 }, radius: 8, mass: 12,
    hull: 100, hullMax: 100, collides: true,
  });
  state.playerId = player.id;
  player.isPlayer = true;
  player.vel = player.vel || { x: 0, z: 0 };
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  systems.world = world;
  const sites = Object.assign(Object.create(asteroidSites), {});
  sites.init(ctx);
  systems.asteroidSites = sites;
  const shipsSys = Object.assign(Object.create(ships), {});
  shipsSys.init(ctx);
  systems.ships = shipsSys;
  return { state, bus, events, helpers, registry, world, sites, ships: shipsSys, player };
}

export function tick(h, seconds) {
  const steps = Math.ceil(seconds / DT);
  for (let i = 0; i < steps; i += 1) {
    h.state.tick += 1;
    h.state.simTime += DT;
    h.world.update(DT, h.state);
  }
}

export function siteGlobal(sectorId, local) {
  return sectorLocalToGlobalForSector({ x: local.x, z: local.z }, sectorId);
}

export function saveWorld(h) {
  return JSON.parse(JSON.stringify({
    world: h.world.serialize(),
    sites: h.sites.serialize(),
  }));
}

export function restoreGame(wire, seed = SEED) {
  const h = bootGame(seed);
  h.world.deserialize(wire.world);
  h.sites.deserialize(wire.sites);
  return h;
}
