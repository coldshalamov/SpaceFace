import { SECTORS } from '../data/sectors.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

export const FIRST_ADVENTURE_GATE_KEY = 1_130_000_000;
const ARCHETYPE = 'place_gate_jump_ring';
const EMPTY_SERVICES = Object.freeze([]);
const sectors = new Map(SECTORS.map((sector) => [sector.id, sector]));
const keys = [];
const routes = new Map();

for (const sector of SECTORS) {
  const origin = sectorGlobalOrigin(sector.id);
  if (!origin) continue;
  const byDestination = new Map();
  for (const gate of sector.gates || []) {
    const destination = sectors.get(gate.to);
    if (!destination || !gate.pos || gate.wormhole || (gate.archetypeGlb && gate.archetypeGlb !== ARCHETYPE)) continue;
    const pos = sectorLocalToGlobalForSector(gate.pos, sector.id);
    const corridorBearingDeg = Math.atan2(origin.z - pos.z, origin.x - pos.x) * (180 / Math.PI);
    if (!Number.isFinite(corridorBearingDeg)) continue;
    const recipe = Object.freeze({
      key: FIRST_ADVENTURE_GATE_KEY + keys.length, type: 'station', isPlayer: false, radius: 32,
      factionId: sector.factionId ?? null,
      data: Object.freeze({
        stationId: null, isGate: true, gateTo: gate.to, dockRadius: 70,
        collisionProxy: 'skin:place_gate_jump_ring', corridorBearingDeg, placeScale: 70 / 14,
        homeSectorId: sector.id, collisionRadius: 32, services: EMPTY_SERVICES,
        factionId: sector.factionId, name: `Gate → ${destination.name}`, sectorId: sector.id,
        isWormhole: false, gatedBy: null, machineGate: null, archetypeGlb: ARCHETYPE,
      }),
    });
    keys.push(recipe);
    // Ambiguous duplicate routes cannot be reconstructed by destination.
    byDestination.set(gate.to, byDestination.has(gate.to) ? null : recipe);
  }
  routes.set(sector.id, byDestination);
}

export function adventureGateRecipe(key) {
  return keys[key - FIRST_ADVENTURE_GATE_KEY];
}

export function adventureGateRecipeForEntity(entity) {
  if (entity.type !== 'station' || entity.collides === false || entity.physicsBody === false) return undefined;
  const data = entity.data;
  const recipe = routes.get(data.homeSectorId)?.get(data.gateTo);
  if (!recipe || entity.radius !== recipe.radius || (entity.factionId ?? null) !== recipe.factionId) return undefined;
  // Only the native spawn shape is covered. New visual, discovery or interaction
  // overrides stay structural until the packet can reproduce them.
  for (const key of Object.keys(data)) {
    if (key === 'poiBehavior' && data.homeSectorId === 'sector_tethys_junction'
        && data.gateTo === 'sector_dione_lane'
        && data.poiBehavior?.sectorId === data.homeSectorId
        && data.poiBehavior.familyId === 'gravity_well_sounding'
        && data.poiBehavior.zoneId === 'zone_tethys_anvil') continue;
    if (!Object.hasOwn(recipe.data, key) && data[key] !== undefined) return undefined;
  }
  for (const key of Object.keys(recipe.data)) {
    if (key === 'services' ? !Array.isArray(data.services) || data.services.length : data[key] !== recipe.data[key]) {
      return undefined;
    }
  }
  return recipe;
}
