import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { hash32, mulberry32 } from '../../src/core/rng.js';
import { SHARD_SPHERE_SONG } from '../../src/data/landmarkMissions.js';
import { sectorLocalToGlobalForSector } from '../../src/data/sectorCoordinates.js';
import { SECTORS } from '../../src/data/sectors.js';
import { missions as missionsProto } from '../../src/systems/missions.js';
import { scanner as scannerProto } from '../../src/systems/scanner.js';
import { v2FlavorRuntime as flavorProto } from '../../src/systems/v2FlavorRuntime.js';
import { world as worldProto } from '../../src/systems/world.js';

export const SECTOR_ID = SHARD_SPHERE_SONG.sectorId;
export const POI_ID = SHARD_SPHERE_SONG.poiId;
export const STATION_ID = SHARD_SPHERE_SONG.stationId;
export const SIGNAL_ID = `signal:poi:${POI_ID}`;

export function sectorDefinition() {
  return SECTORS.find((sector) => sector.id === SECTOR_ID);
}

export function boot(seed = 6909) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.simTime = 10;
  state.tick = 600;
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.player.credits = 5000;
  state.player.stats = state.player.stats || {};
  state.factions.faction_vael = { ...(state.factions.faction_vael || {}), rep: 0 };

  const bus = createBus();
  const events = [];
  const spoken = [];
  const rawEmit = bus.emit.bind(bus);
  bus.emit = (event, payload) => {
    events.push({ event, payload });
    return rawEmit(event, payload);
  };

  let nextId = 1;
  const spawnEntity = (spec) => {
    const entity = {
      ...spec,
      id: nextId++,
      alive: spec.alive !== false,
      pos: { ...(spec.pos || { x: 0, z: 0 }) },
      vel: { ...(spec.vel || { x: 0, z: 0 }) },
      data: { ...(spec.data || {}) },
      flags: { ...(spec.flags || {}) },
    };
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const helpers = {
    hash32,
    mulberry32,
    spawnEntity,
    voice: {
      say(payload) {
        spoken.push(payload);
        return true;
      },
    },
    player: () => state.entities.get(state.playerId),
  };
  const scanner = Object.assign({}, scannerProto);
  const world = Object.assign({}, worldProto);
  const missions = Object.assign({}, missionsProto);
  const flavor = Object.assign({}, flavorProto);
  scanner.init({ state, bus, helpers, registry: { get: () => null } });
  world.init({ state, bus, helpers, registry: { get: () => null } });
  missions.init({ state, bus, helpers, registry: { get: (name) => name === 'world' ? world : null } });
  flavor.init({ state, bus, helpers, registry: { get: () => null } });

  const sector = sectorDefinition();
  const poi = sector.pois.find((row) => row.id === POI_ID);
  const targetPos = sectorLocalToGlobalForSector(poi.pos, SECTOR_ID);
  const player = spawnEntity({
    type: 'ship', team: 0, pos: { x: targetPos.x - 80, z: targetPos.z },
    vel: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const sphere = spawnEntity({
    type: 'anomaly', team: 2, pos: targetPos, vel: { x: 0, z: 0 }, radius: 24,
    mass: 0, collides: false,
    data: {
      poi: true,
      poiId: poi.id,
      poiType: poi.type,
      name: poi.name,
      scannerSignalKind: poi.scannerSignalKind,
      repeatableScannerSignal: poi.repeatableScannerSignal,
      flavorTargetRef: poi.flavorTargetRef,
      sectorId: SECTOR_ID,
    },
  });
  state.world.currentSectorId = SECTOR_ID;
  state.world.activeSector = {
    id: SECTOR_ID,
    stations: [], fields: [], gates: [],
    pois: [{ id: sphere.id, poiId: POI_ID, type: poi.type, pos: { ...sphere.pos } }],
  };
  state.world.discovery[SECTOR_ID] = {
    charted: false,
    pois: { [POI_ID]: { discovered: true, identified: true, identifiedAt: 10 } },
    fieldsDepleted: {},
  };
  return { state, bus, events, spoken, scanner, world, missions, flavor, player, sphere };
}

export function pulse(h, number) {
  h.state.simTime = 10 + number;
  h.scanner._pulse(h.state, h.player, h.state.simTime);
}
