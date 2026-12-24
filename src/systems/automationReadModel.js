// Shared automation read model; the automation system remains the sole state writer.
// Screens read these projections and selectors without importing the simulation owner.
import { AUTO_BALANCE, DRONES } from '../data/automation.js';
import { TECH_NODES } from '../data/tech.js';
import { droneBayCompatibleSlotCount, droneBayCountForFittings } from './shipSpec.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const AUTOMATION_RECORD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/;
const DRONE_BY_ID = new Map(DRONES.map((d) => [d.id, d]));
const TECH_BY_ID = new Map(TECH_NODES.map((node) => [node.id, node]));

/** Read-only projection of the automation ledger with its empty-save shape. */
export function automationReadProjection(state) {
  return (state && state.automation) || {
    drones: [], traders: [], outposts: [], fleet: [], fleetCap: 0,
    meta: {}, accumulators: {}, balance: AUTO_BALANCE,
  };
}

/** Keep persisted automation identities stable when valid, and replace malformed identities with
 * a caller-supplied canonical fallback before UI/data-ref consumers can observe them. */
export function normalizeAutomationRecordId(value, fallback = null) {
  const candidate = typeof value === 'string'
    ? value.trim()
    : (Number.isSafeInteger(value) ? String(value) : '');
  if (candidate && AUTOMATION_RECORD_ID_RE.test(candidate)) return candidate;
  const safeFallback = typeof fallback === 'string' ? fallback.trim() : '';
  return safeFallback && AUTOMATION_RECORD_ID_RE.test(safeFallback) ? safeFallback : null;
}

/**
 * Resolve the active hull's durable drone capacity.
 *
 * Existing drone groups are never removed when a refit or ship swap lowers capacity; callers use
 * `available` only to authorize a new purchase. Research ids are deduplicated and resolved through
 * the canonical tech catalog so malformed save entries cannot inflate the multiplier.
 */
export function droneBayCapacityForState(state = {}) {
  const player = state && state.player;
  const ownedShips = player && Array.isArray(player.ownedShips) ? player.ownedShips : [];
  const activeShipIndex = player && player.activeShipIndex;
  const activeShip = Number.isInteger(activeShipIndex)
    && activeShipIndex >= 0
    && activeShipIndex < ownedShips.length
    ? ownedShips[activeShipIndex]
    : null;
  const bayCount = activeShip && typeof activeShip.defId === 'string'
    ? droneBayCountForFittings(activeShip.defId, activeShip.fittings)
    : 0;
  const compatibleSlotCount = activeShip && typeof activeShip.defId === 'string'
    ? droneBayCompatibleSlotCount(activeShip.defId)
    : 0;

  let extraPerBay = 0;
  const researched = new Set(player && Array.isArray(player.researchedNodes)
    ? player.researchedNodes.filter((id) => typeof id === 'string')
    : []);
  const droneControlResearched = researched.has('tech_drone_control');
  if (droneControlResearched) {
    for (const id of researched) {
      const node = TECH_BY_ID.get(id);
      const value = node && node.unlocks && node.unlocks.extraDronePerBay;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) continue;
      const next = extraPerBay + value;
      if (Number.isSafeInteger(next)) extraPerBay = next;
    }
  }

  const perBay = 1 + extraPerBay;
  const rawCapacity = bayCount * perBay;
  const capacity = Number.isSafeInteger(rawCapacity) && rawCapacity >= 0 ? rawCapacity : 0;
  const groups = state && state.automation && Array.isArray(state.automation.drones)
    ? state.automation.drones
    : [];
  const used = groups.length;
  return Object.freeze({
    bayCount,
    compatibleSlotCount,
    droneControlResearched,
    extraPerBay,
    perBay,
    capacity,
    used,
    available: Math.max(0, capacity - used),
  });
}

export function passiveCapPerMinForTier(balance = AUTO_BALANCE, tier = 1) {
  const bal = balance || AUTO_BALANCE;
  const ref = bal.activeRefByTier || AUTO_BALANCE.activeRefByTier || [];
  const maxTier = Math.max(1, ref.length);
  const safeTier = clamp(Math.round(tier) || 1, 1, maxTier);
  const active = ref[safeTier - 1] || ref[0] || 0;
  const frac = bal.passiveCapFrac != null ? bal.passiveCapFrac
    : (AUTO_BALANCE.passiveCapFrac != null ? AUTO_BALANCE.passiveCapFrac : 0.45);
  return active * frac;
}

/** Same whole-credit arrears and fuel tariff as the existing manual service paths. */
export function droneRecoveryCost(state, group) {
  const def = DRONE_BY_ID.get(group.defId) || group;
  const fuelCr = (Number(group.fuel) || 0) <= 0
    ? Math.round(Math.max(0, (def.fuelMax || group.fuelMax || 0) - (Number(group.fuel) || 0)) * 0.5) : 0;
  const upkeepCr = Math.max(0, Math.floor(Number(state.automation?.accumulators?.upkeepDebt) || 0));
  return { fuelCr, upkeepCr, totalCr: fuelCr + upkeepCr };
}
