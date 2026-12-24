// Read the live sector graph from the map, station or simulation without advancing it.
import { SECTOR_BY_ID, dangerIndex, dangerTier } from '../data/sectors.js';
import { readSectorField } from './dangerModel.js';
import { clamp } from '../core/math.js';

const SECURITY_MIN = 0.02, SECURITY_MAX = 0.99;
const DENSITY_MIN = 0, DENSITY_MAX = 0.80;

/**
 * Read-only projection consumed by world.js. The field is authoritative; legacy `drift` is only the
 * save/back-compat mirror. Returning a new object keeps authored data immutable.
 */
export function effectiveSectorFor(state, sectorId) {
  const base = SECTOR_BY_ID.get(sectorId);
  if (!base) return null;
  const fieldNode = state && state.sectorSim && state.sectorSim.field
    && state.sectorSim.field.nodes && state.sectorSim.field.nodes[sectorId];
  if (fieldNode) return { ...base, ...projectNodeToSector(base, fieldNode) };
  const rec = state && state.sectorSim && state.sectorSim.sectors && state.sectorSim.sectors[sectorId];
  return rec && rec.drift ? { ...base, security: rec.drift.security, enemyDensity: rec.drift.enemyDensity } : base;
}

export function effectiveDangerTierFor(state, sectorId) {
  const sector = effectiveSectorFor(state, sectorId);
  return sector ? dangerTier(sector) : 0;
}

/** Stable legibility contract: every modeled quantity and its causal/trend metadata in one packet. */
export function sectorSignalFor(state, sectorId) {
  const base = SECTOR_BY_ID.get(sectorId);
  if (!base) return null;
  const field = state && state.sectorSim && state.sectorSim.field;
  const read = readSectorField(field, sectorId);
  const runtimeOwner = state && state.world && state.world.sectors && state.world.sectors[sectorId]
    && state.world.sectors[sectorId].owner;
  const ownerId = runtimeOwner || base.factionId || null;
  if (!read) {
    return {
      sectorId, ownerId,
      danger: dangerIndex(base),
      pricePressure: 0,
      influence: ownerId ? { [ownerId]: 1 } : {},
      dominantFactionId: ownerId,
      dominantInfluence: ownerId ? 1 : 0,
      contestMargin: ownerId ? 1 : 0,
      trend: { danger: 0, pricePressure: 0, influence: 0 },
      driver: { danger: 'structural_baseline', pricePressure: 'market_balance', influence: 'territorial_anchor' },
      encounterLoad: 0.65 + 1.35 * dangerIndex(base),
      marketFlowUnitsPerDay: 0,
    };
  }
  const lanePressure = clamp(read.pricePressure + (read.danger - dangerIndex(base)) * 0.18 + (read.danger - 0.45) * 0.035, -1, 1);
  return {
    sectorId, ownerId,
    ...read,
    encounterLoad: 0.65 + 1.35 * read.danger,
    marketFlowUnitsPerDay: -Math.round(lanePressure * 72),
  };
}

/**
 * Pure forecast shared by the UI and the actual jump-arrival resolver. A faster ship spends less time
 * exposed; a thicker shield/armor/hull stack has a larger survival margin. No hidden UI-only math.
 */
export function forecastTransitFor(state, sectorId, opts = {}) {
  const via = opts.via === 'drive' ? 'drive' : 'gate';
  const destination = sectorSignalFor(state, sectorId);
  const source = opts.fromSectorId ? sectorSignalFor(state, opts.fromSectorId) : null;
  const danger = clamp(Math.max(destination ? destination.danger : 0, source ? source.danger * 0.72 : 0), 0, 1);
  const player = resolvePlayerEntity(state);
  const maxSpeed = Math.max(0, Number(player && player.maxSpeed) || Number(state && state.player && state.player.maxSpeed) || 100);
  const threatSpeed = 78 + danger * 122;
  const speedRatio = maxSpeed / Math.max(1, threatSpeed);
  const speedMitigation = clamp((speedRatio - 0.42) * 0.58, 0, 0.72);
  const routeFactor = via === 'drive' ? 1 : 0.30;
  const incidentChance = clamp((danger - 0.10) * 1.08 * routeFactor * (1 - speedMitigation), 0, 0.92);
  const expectedDamage = Math.max(0, Math.round((16 + danger * 92) * routeFactor * (1 - speedMitigation * 0.55)));
  const effectiveHp = Math.max(0,
    (Number(player && player.shield) || 0)
    + (Number(player && player.armorHp) || 0)
    + (Number(player && player.hull) || 0));
  return {
    sectorId, via, danger, maxSpeed, threatSpeed,
    speedMitigation, incidentChance, expectedDamage,
    effectiveHp, survivalMargin: effectiveHp - expectedDamage,
  };
}

export function projectNodeToSector(base, node) {
  const desiredDanger = clamp(Number(node.danger) || dangerIndex(base), 0, 1);
  const invert = 1 - (desiredDanger - 0.05 - 0.22 * (base.tier || 0)) / 0.25;
  // Blend the exact inverse with baseline-relative drift. The inverse preserves danger semantics in
  // low tiers; the delta term stays useful where high-tier dangerIndex is structurally saturated.
  const delta = desiredDanger - dangerIndex(base);
  const security = clamp(Number.isFinite(invert) ? invert : (base.security - delta * 0.70), SECURITY_MIN, SECURITY_MAX);
  const density = clamp((base.enemyDensity || 0) + delta * 0.82 + Math.max(0, node.pricePressure || 0) * 0.05, DENSITY_MIN, DENSITY_MAX);
  return { security, enemyDensity: density };
}

export function resolvePlayerEntity(state) {
  if (!state) return null;
  if (state.entities && typeof state.entities.get === 'function') return state.entities.get(state.playerId) || null;
  if (Array.isArray(state.entityList)) return state.entityList.find((e) => e && e.id === state.playerId) || null;
  return null;
}
