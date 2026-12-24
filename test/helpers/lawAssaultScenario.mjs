import { createSimulation } from '../../src/core/sim.js';
import { spawnBudget } from '../../src/systems/spawnBudget.js';
import { lawSecurity } from '../../src/systems/lawSecurity.js';
import { heat } from '../../src/systems/heat.js';
import { createTacticalAISystem } from '../../src/systems/tacticalAI.js';
import { aiEncounter } from '../../src/systems/aiEncounter.js';
import { actions } from '../../src/systems/actions.js';
import { aiPorts } from '../../src/systems/aiPorts.js';
import { weapons } from '../../src/systems/weapons.js';
import { physics } from '../../src/core/physics.js';
import { combat } from '../../src/systems/combat.js';
import { makeShipEntitySpec, fittingsFromDefaultModules } from '../../src/systems/ships.js';
import { NEW_GAME } from '../../src/data/newGameDefaults.js';
import { sectorLocalToGlobalForSector } from '../../src/data/sectorCoordinates.js';

const SEED = 47;
const HELIOS = 'sector_helios_prime';
// Coalition HQ's authored sector-local anchor (src/data/sectors.js). Sitting on its patrol ring
// keeps the player inside that jurisdiction for the whole exchange.
const COALITION_LOCAL = { x: -920, z: 1080 };
const POST_CAP_SIMTIME = 601;

export function boot() {
  const sim = createSimulation({
    seed: SEED,
    systems: [
      spawnBudget,
      lawSecurity,
      heat,
      createTacticalAISystem(),
      aiEncounter,
      actions,
      aiPorts,
      weapons,
      physics,
      combat,
    ],
  });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  state.world.sectors[HELIOS] = {
    id: HELIOS,
    factionId: 'faction_scn',
    security: 0.98,
    tier: 0,
  };
  state.simTime = POST_CAP_SIMTIME;
  state.tick = POST_CAP_SIMTIME * 60;
  state.player.credits = NEW_GAME.credits;

  const stationPos = sectorLocalToGlobalForSector(COALITION_LOCAL, HELIOS);
  const station = sim.spawn({
    type: 'station',
    team: 2,
    factionId: 'faction_scn',
    pos: { x: stationPos.x, z: stationPos.z },
    radius: 60,
    // Production stations spawn hull 1e6 (src/systems/world.js station bootstrap): the
    // jurisdictional anchor cannot die to a patrol's stray shot mid-incident. A paper hull
    // here let one friendly round kill the station, which froze lastDamageAt, collapsed the
    // protection lookup, and let the incident resolve 'disengaged' while the assault ran.
    mass: 1e6,
    hull: 1e6,
    hullMax: 1e6,
    data: {
      stationId: 'station_coalition',
      dockRadius: 90,
      factionId: 'faction_scn',
    },
  });

  const player = sim.spawn(makeShipEntitySpec(NEW_GAME.shipId, {
    team: 0,
    factionId: 'faction_free',
    isPlayer: true,
    player: state.player,
    fittings: fittingsFromDefaultModules(NEW_GAME.shipId, NEW_GAME.fittedModules || []),
    pos: { x: stationPos.x + 180, z: stationPos.z + 40 },
  }));
  state.playerId = player.id;

  const log = {
    incidents: [],
    dispatches: [],
    deaths: [],
    gameOvers: [],
    playerHits: [],
    fires: [],
    projectileHits: [],
    phases: [],
    fireBlocks: {},
    projSamples: [],
  };
  bus.on('law:incidentOpened', (p) => log.incidents.push({ cause: p && p.cause, stationId: p && p.stationId }));
  bus.on('law:dispatchStarted', (p) => log.dispatches.push({
    incidentId: p && p.id,
    responders: p && p.responderIds,
    arrivals: (p?.responderIds || []).map((id) => {
      const responder = state.entities.get(id);
      return { id, pos: { ...responder.pos }, radius: responder.radius };
    }),
  }));
  bus.on('player:death', (p) => log.deaths.push(p));
  bus.on('game:over', (p) => log.gameOvers.push(p));
  bus.on('combat:damage', (p) => {
    if (p && p.targetId === player.id) log.playerHits.push({ applied: p.applied, attackerId: p.attackerId, atTick: state.tick });
  });
  bus.on('combat:fire', (p) => log.fires.push({ ownerId: p && p.ownerId, atTick: state.tick }));
  bus.on('projectile:hit', (p) => log.projectileHits.push({ targetId: p && p.targetId, ownerId: p && p.ownerId, atTick: state.tick }));
  bus.on('ai:doctrinePhase', (p) => {
    if (log.phases.length < 200) log.phases.push({ id: p.entityId, phase: p.phase, fireWindow: p.fireWindow, atTick: p.tick });
  });

  return { sim, state, bus, station, player, log };
}

// Sustained LMB against the station: each landed round is a combat:damage the heat owner counts,
// which is what keeps WANTED hot and refreshes the incident's lastDamageAt.
export function sustainedFireOn(bus, playerId, stationId) {
  bus.emit('combat:damage', {
    attackerId: playerId,
    targetId: stationId,
    applied: 8,
    amount: 8,
    kind: 'energy',
  });
}
