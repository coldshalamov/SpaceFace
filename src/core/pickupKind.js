// CX-093 — Single source of truth for pickup/canister classification across sim and render.
//
// Four glance-readable pickup kinds (every glow from its own material, zero drawn rims/rings):
//   scrap            — warm metal glint
//   repair_canister  — green-white lit band (thrown canisters heal whatever ship/drone they hit)
//   power_charge     — violet core
//   cargo            — amber placard light
//
// Pure module: no Three.js, no DOM, no RNG, no state mutation.

export const PICKUP_KIND = Object.freeze({
  SCRAP: 'scrap',
  REPAIR_CANISTER: 'repair_canister',
  POWER_CHARGE: 'power_charge',
  CARGO: 'cargo',
});

/** Small pickups within this range magnet-drift to the player ship; bigger ones require the Line. */
export const SMALL_PICKUP_MAGNET_RANGE_WU = 80;
export const SMALL_PICKUP_MAX_RADIUS_WU = 3.5;
export const SMALL_PICKUP_MAX_MASS = 5;

/** Default fraction of max hull restored by a repair canister (matches swarmSupply SWARM_REPAIR_FRACTION). */
export const REPAIR_CANISTER_HEAL_FRACTION = 0.22;
/** Default physical mass for a latchable/throwable repair canister. */
export const REPAIR_CANISTER_MASS = 12;

/** Minimum radius for a canister/cargo body to qualify for a Nocturne light-pool point light. */
export const LARGE_CANISTER_LIGHT_POOL_MIN_RADIUS_WU = 3.0;

function entityData(entity) {
  return (entity && entity.data) || null;
}

/** True when an entity is a repair canister (Swarm repair cell or Adventure/sandbox repair canister). */
export function isRepairCanisterEntity(entity) {
  if (!entity || (entity.type !== 'pickup' && entity.type !== 'payload')) return false;
  const d = entityData(entity);
  if (!d) return false;
  if (d.kind === 'repair_canister' || d.repairCanister === true) return true;
  if (entity.type === 'pickup' && (d.kind === 'swarm_repair' || d.swarmRepair === true)) return true;
  return false;
}

/** True when an entity is a power charge / charge cell. */
export function isPowerChargeEntity(entity) {
  if (!entity || (entity.type !== 'pickup' && entity.type !== 'payload')) return false;
  const d = entityData(entity);
  if (!d) return false;
  return d.kind === 'power_charge'
    || d.kind === 'charge_cell'
    || d.payloadType === 'charge_cell'
    || d.powerCharge === true
    || (d.chargeCell != null && typeof d.chargeCell === 'object');
}

/** True when an entity is a scrap pickup (scrap metal, scrap kind, or credit chip). */
export function isScrapPickupEntity(entity) {
  if (!entity || entity.type !== 'pickup') return false;
  const d = entityData(entity);
  if (!d) return false;
  if (isRepairCanisterEntity(entity) || isPowerChargeEntity(entity)) return false;
  if (d.freightCustodyPod === true || d.kind === 'cargo') return false;
  return d.kind === 'scrap'
    || d.kind === 'credit_chip'
    || d.kind === 'credits'
    || d.commodityId === 'cmdty_scrap_metal';
}

/** True when an entity is a cargo canister / freight pod (non-charge, non-repair, non-brood-remain). */
export function isCargoCanisterEntity(entity) {
  if (!entity || (entity.type !== 'pickup' && entity.type !== 'payload')) return false;
  if (isRepairCanisterEntity(entity) || isPowerChargeEntity(entity)) return false;
  const d = entityData(entity);
  if (entity.type === 'pickup') {
    return !!(d && (d.freightCustodyPod === true || d.kind === 'cargo'));
  }
  if (!d) return true;
  if (d.payloadType === 'brood_remains') return false;
  if (d.survivorPod === true || d.kind === 'survivor_pod' || d.payloadType === 'survivor_pod') return false;
  return true;
}

/** Resolve one of the 4 CX-093 pickup kinds, or null for unrelated entities. */
export function classifyPickupKind(entity) {
  if (!entity || (entity.type !== 'pickup' && entity.type !== 'payload')) return null;
  if (isRepairCanisterEntity(entity)) return PICKUP_KIND.REPAIR_CANISTER;
  if (isPowerChargeEntity(entity)) return PICKUP_KIND.POWER_CHARGE;
  if (isCargoCanisterEntity(entity)) return PICKUP_KIND.CARGO;
  if (isScrapPickupEntity(entity)) return PICKUP_KIND.SCRAP;
  return null;
}

/**
 * True when a pickup is small enough to magnet-drift into the player ship within 80 WU.
 * Bigger canisters, custody pods, and payloads require the Line (or direct hull scoop).
 */
export function isSmallMagnetPickup(entity) {
  if (!entity || entity.type !== 'pickup') return false;
  const d = entityData(entity) || {};
  if (d.requiresLine === true || d.largeCanister === true || d.freightCustodyPod === true) return false;
  if (isRepairCanisterEntity(entity)) return false;
  const radius = Number(entity.radius);
  if (Number.isFinite(radius) && radius > SMALL_PICKUP_MAX_RADIUS_WU) return false;
  const mass = Number(entity.mass);
  if (Number.isFinite(mass) && mass >= SMALL_PICKUP_MAX_MASS) return false;
  return true;
}

/**
 * True ONLY for large canisters and cargo pods that deserve a pooled Nocturne point light.
 * Small scrap/ore pickups glow strictly from their own material light with zero point-light cost.
 */
export function isLargeLightPoolPickup(entity) {
  if (!entity || entity.alive === false) return false;
  if (entity.type !== 'pickup' && entity.type !== 'payload') return false;
  const d = entityData(entity) || {};
  if (d.unlitDrop === true) return false;
  const kind = classifyPickupKind(entity);
  if (kind !== PICKUP_KIND.REPAIR_CANISTER && kind !== PICKUP_KIND.POWER_CHARGE && kind !== PICKUP_KIND.CARGO) {
    return false;
  }
  const radius = Number(entity.radius);
  if (d.largeCanister === true) return true;
  return Number.isFinite(radius) && radius >= LARGE_CANISTER_LIGHT_POOL_MIN_RADIUS_WU;
}

/** Compute hull restored when a repair canister heals a target ship/drone. Pure. */
export function repairCanisterHealAmount(canister, target) {
  const hullMax = Number(target && target.hullMax);
  if (!Number.isFinite(hullMax) || hullMax <= 0) return 0;
  const explicit = Number(canister && canister.data && canister.data.repairAmount);
  if (Number.isFinite(explicit) && explicit > 0) return Math.round(explicit);
  return Math.max(1, Math.round(hullMax * REPAIR_CANISTER_HEAL_FRACTION));
}
