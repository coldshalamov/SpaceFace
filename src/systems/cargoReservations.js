// Cargo reservations shared by the inventory owner and detached mirrors.
import { entityIndexFresh, queryLane } from '../core/entityQuery.js';
import { entityIndexReady } from '../core/entityIndexRead.js';

export function isPersistentCargo(state, commodityId) {
  const locked = state && state.story && state.story.persistentCargo;
  return Array.isArray(locked) && locked.includes(commodityId);
}

/**
 * Sealed contract freight. A preloaded mission (`preloadedCargo:true` on cargo_delivery /
 * salvage_retrieval / smuggling_run) reserves units of `params.cmdtyId` until it delivers or ends;
 * units the player bought or salvaged on top of the manifest are their own. Persistent story cargo
 * and `fixtureSealed` ids seal the entire held lot. `bulk_trade`/`bulk_haul` commodities stay
 * sellable — those missions require selling generic goods at the destination.
 *
 * Plain state reads (no missions import) → no circular dependency. The canonical cargo writer
 * (`removeCargo`) is intentionally NOT gated: the missions system removes preloaded cargo through
 * the writer directly. The guards belong on player intent, not on the writer.
 */
function heldCargoQuantity(state, commodityId) {
  const items = state && state.player && state.player.cargo && state.player.cargo.items;
  return Math.max(0, Math.floor(Number(items && items[commodityId]) || 0));
}

/**
 * Remaining sealed claim for one preloaded contract.
 * An accounted `sealedRemaining` is the owner's record. A known `qty` with no delivery
 * record reserves the full obligation — old saves must not invent delivered progress.
 * No quantity at all is ambiguous: the whole held stack stays sealed.
 */
function preloadedClaim(mission, state, ctx = null) {
  if (!mission || mission.preloadedCargo !== true || !mission.params) return null;
  const commodityId = mission.params.cmdtyId;
  if (typeof commodityId !== 'string' || !commodityId) return null;
  const params = mission.params;
  if (params.sealAccounted === true && Number.isFinite(Number(params.sealedRemaining))) {
    return {
      commodityId,
      remaining: Math.max(0, Math.floor(Number(params.sealedRemaining)) - outboardUnits(state, mission, false, ctx)),
      explicit: true,
    };
  }
  const qty = Number(params.qty);
  if (Number.isFinite(qty) && qty > 0) {
    return { commodityId, remaining: Math.max(0, Math.floor(qty) - outboardUnits(state, mission, false, ctx)), explicit: true };
  }
  return { commodityId, remaining: null, explicit: false };
}

function activePreloadedClaims(state, commodityId, ctx = null) {
  const active = state && state.missions && state.missions.active;
  if (!Array.isArray(active)) return [];
  const claims = [];
  for (const mission of active) {
    if (!mission || mission.status !== 'active') continue;
    const claim = preloadedClaim(mission, state, ctx);
    if (!claim || claim.commodityId !== commodityId) continue;
    claims.push({ mission, claim });
  }
  return claims;
}

// The persistent body owns its seals. This live index only shortens the route from a
// contract to its bodies. Entity ids can change at load, and recycled ids prove nothing.
const outboard = new WeakMap();
function playerPod(state, pod) {
  const data = pod?.data, stamp = data?.playerJettisonOrigin;
  return pod?.type === 'payload' && pod.alive !== false && state.entities?.get(pod.id) === pod
    && data?.jettisonedCargo === true && data.kind === 'cargo' && data.amount > 0
    && stamp?.version === 1 && Number.isSafeInteger(stamp.ownerId) && stamp.ownerId > 0
    && stamp.ownerId === data.ownerId && (pod.ownerId == null || pod.ownerId === stamp.ownerId)
    && (data.cargoIdentity?.ownerId == null || data.cargoIdentity.ownerId === String(stamp.ownerId))
    && (!data.cargoIdentity?.commodityId || data.cargoIdentity.commodityId === data.commodityId);
}

// Spawn data still describes the original lot after a partial pickup. Only the
// worker's current seal list can tell the Market how much remains outside.
const mirroredSeals = new WeakMap();
function readMirroredSeals(pod) {
  const raw = pod.contractSealsPublic;
  if (typeof raw !== 'string' || raw.length > 1024) return null;
  const cached = mirroredSeals.get(pod);
  if (cached?.raw === raw) return cached.seals;
  let seals;
  try { seals = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(seals) || seals.length > 8
    || !seals.every(s => s?.missionId != null && Number.isSafeInteger(s.qty) && s.qty > 0)) return null;
  mirroredSeals.set(pod, { raw, seals });
  return seals;
}

const _cargoPodScratch = [];
const _restorePodScratch = [];

// Per-pass claim sharing: one sealed-unit resolution for a whole top-level
// call (or a caller-scoped transaction such as one jettison). The context is
// created fresh per transaction and discarded at its commit — never cached
// across calls, so a law or cargo change between calls is always re-read.
export function beginCargoClaims() {
  return { boundUnits: new Map(), unboundUnits: null };
}

// Unbound missions read the mirrored seal list. One pass over the pods
// accumulates every (missionId, commodityId) pair; a mission's answer is its
// own pair bucket, exactly the pods the per-mission walk would count.
function unboundSealedUnits(state, ctx) {
  if (ctx.unboundUnits) return ctx.unboundUnits;
  const byPair = new Map();
  ctx.unboundUnits = byPair;
  const pods = queryLane(state, 'payloads', [],
    entityIndexFresh(state) ? 'list'
      : (state?.entities && typeof state.entities.values === 'function' ? 'map' : 'list'));
  if (!pods) return byPair;
  for (const pod of pods) {
    if (!playerPod(state, pod)) continue;
    const seals = readMirroredSeals(pod);
    if (!Array.isArray(seals)) continue;
    for (const seal of seals) {
      if (!seal.qty) continue;
      let byCommodity = byPair.get(seal.missionId);
      if (!byCommodity) { byCommodity = new Map(); byPair.set(seal.missionId, byCommodity); }
      const commodityId = pod.data.commodityId;
      byCommodity.set(commodityId, (byCommodity.get(commodityId) || 0) + seal.qty);
    }
  }
  return byPair;
}

function outboardUnits(state, mission, first = false, ctx = null) {
  const bound = outboard.get(mission);
  if (ctx && !first) {
    if (bound) {
      const memo = ctx.boundUnits.get(mission);
      if (memo !== undefined) return memo;
      let units = 0;
      for (const pod of bound) {
        if (!playerPod(state, pod) || pod.data.commodityId !== mission.params.cmdtyId) continue;
        const seals = pod.data.contractSeals;
        if (!Array.isArray(seals)) continue;
        for (const seal of seals) {
          if (seal.missionId !== mission.id || !seal.qty) continue;
          units += seal.qty;
        }
      }
      ctx.boundUnits.set(mission, units);
      return units;
    }
    if (!state?.render?.scene) return 0;
    return unboundSealedUnits(state, ctx).get(mission.id)?.get(mission.params.cmdtyId) || 0;
  }
  if (!bound && !state?.render?.scene) return first ? null : 0;
  const pods = bound || (entityIndexFresh(state)
    ? queryLane(state, 'payloads', _cargoPodScratch, 'list')
    : queryLane(state, 'payloads', _cargoPodScratch,
      state?.entities && typeof state.entities.values === 'function' ? 'map' : 'list'));
  if (!pods) return first ? null : 0;
  let units = 0;
  for (const pod of pods) {
    if (!playerPod(state, pod) || pod.data.commodityId !== mission.params.cmdtyId) continue;
    const seals = bound ? pod.data.contractSeals : readMirroredSeals(pod);
    if (!Array.isArray(seals)) continue;
    for (const seal of seals) {
      if (seal.missionId !== mission.id || !seal.qty) continue;
      if (first) {
        if (pods === _cargoPodScratch) _cargoPodScratch.length = 0;
        return pod;
      }
      units += seal.qty;
    }
  }
  if (pods === _cargoPodScratch) _cargoPodScratch.length = 0;
  return first ? null : units;
}
export function droppedContractPod(state, mission) {
  return outboardUnits(state, mission, true);
}

function bindSeals(state, pod, lots, ctx = null) {
  const data = pod.data;
  const claims = activePreloadedClaims(state, data.commodityId, ctx || beginCargoClaims());
  // First claim per mission id wins, exactly as the old per-lot find scan did.
  const claimByMission = new Map();
  for (const row of claims) {
    if (!claimByMission.has(row.mission.id)) claimByMission.set(row.mission.id, row);
  }
  let room = Math.floor(data.amount);
  data.contractSeals = [];
  for (const lot of lots) {
    const owner = claimByMission.get(lot?.missionId);
    if (!owner?.claim.explicit || !Number.isSafeInteger(lot.qty) || lot.qty <= 0) continue;
    const qty = Math.min(room, lot.qty, owner.claim.remaining);
    if (qty <= 0) continue;
    const { mission, claim } = owner;
    data.contractSeals.push({ missionId: mission.id, qty });
    if (!outboard.has(mission)) outboard.set(mission, new Set());
    outboard.get(mission).add(pod);
    claim.remaining -= qty;
    room -= qty;
  }
}

// The hold fills from the front, so excess stock goes first, then the newest seal.
export function markDroppedFreight(state, pod, sealedUnits) {
  if (!playerPod(state, pod)) return;
  // One claim pass serves both the lot plan and bindSeals below: nothing
  // mutates pods, seals or missions between the two reads.
  const ctx = beginCargoClaims();
  const lots = [];
  if (sealedUnits > 0) {
    for (const { mission, claim } of activePreloadedClaims(state, pod.data.commodityId, ctx).reverse()) {
      if (mission.id == null || !claim.explicit) continue;
      const qty = Math.min(sealedUnits, claim.remaining);
      if (qty > 0) lots.push({ missionId: mission.id, qty });
      sealedUnits -= qty;
      if (!sealedUnits) break;
    }
  }
  bindSeals(state, pod, lots, ctx);
}

export function recoverDroppedFreight(state, pod, commodityId, accepted) {
  if (!(accepted > 0) || !pod?.data?.contractSeals?.length
    || pod.data.commodityId !== commodityId || !playerPod(state, pod)) return false;
  for (const seal of pod.data.contractSeals) {
    const take = Math.min(accepted, seal.qty);
    seal.qty -= take;
    accepted -= take;
  }
  pod.data.contractSeals = pod.data.contractSeals.filter(s => s.qty);
  return true;
}

export function restoreDroppedFreight(state) {
  const floating = new Set(), legacy = [];
  for (const mission of state.missions?.active || []) outboard.delete(mission);
  const inspect = pod => {
    if (!playerPod(state, pod)) return;
    const { contractSeals, commodityId } = pod.data;
    floating.add(commodityId);
    if (contractSeals === undefined) legacy.push(pod);
    else bindSeals(state, pod, Array.isArray(contractSeals) ? contractSeals : []);
  };
  if (entityIndexReady(state)) {
    const payloads = queryLane(state, 'payloads', _restorePodScratch, 'list');
    for (let i = 0; i < payloads.length; i++) inspect(payloads[i]);
    _restorePodScratch.length = 0;
  } else if (state.sessionEntityIdRemap) {
    for (const id of state.sessionEntityIdRemap.values()) inspect(state.entities.get(id));
  }
  // Old saves lack lot ids. Allocate only a proven shortage, after honoring all tagged
  // pods. Persist even empty assignments so later trades cannot reclassify loose cargo.
  for (const pod of legacy) {
    const id = pod.data.commodityId;
    const shortage = reservedCargoQuantity(state, id) - heldCargoQuantity(state, id);
    markDroppedFreight(state, pod, Math.min(shortage, pod.data.amount));
  }
  return floating;
}

/** Units of `commodityId` ordinary sale and jettison must leave aboard. */
export function reservedCargoQuantity(state, commodityId, claimsCtx = null) {
  const held = heldCargoQuantity(state, commodityId);
  if (isPersistentCargo(state, commodityId)) return held;
  if (Array.isArray(state?.fixtureSealed) && state.fixtureSealed.includes(commodityId)) return held;
  const claims = activePreloadedClaims(state, commodityId, claimsCtx || beginCargoClaims());
  if (!claims.length) return 0;
  if (claims.some((row) => !row.claim.explicit)) return held;
  let reserved = 0;
  for (const row of claims) reserved += row.claim.remaining;
  return reserved;
}

function sellableWithClaims(state, commodityId, claims) {
  if (isPersistentCargo(state, commodityId)) return 0;
  if (Array.isArray(state?.fixtureSealed) && state.fixtureSealed.includes(commodityId)) return 0;
  const held = heldCargoQuantity(state, commodityId);
  if (!claims.length) return held;
  if (claims.some((row) => !row.claim.explicit)) return 0;
  let reserved = 0;
  for (const row of claims) reserved += row.claim.remaining;
  return Math.max(0, held - reserved);
}

/** Units the player may sell or dump. Held minus a valid reservation, never below zero. */
export function sellableCargoQuantity(state, commodityId, claimsCtx = null) {
  // Mirror reservedCargoQuantity: a persistent/fixture-sealed lot sells
  // nothing (sellableWithClaims' base return), so skip the claims walk.
  if (isPersistentCargo(state, commodityId)) return 0;
  if (Array.isArray(state?.fixtureSealed) && state.fixtureSealed.includes(commodityId)) return 0;
  return sellableWithClaims(state, commodityId,
    activePreloadedClaims(state, commodityId, claimsCtx || beginCargoClaims()));
}

/** NXB-025 published spellings — aliases of the canonical *Quantity readers above. */
export function reservedCargoQty(state, commodityId, claimsCtx = null) {
  return reservedCargoQuantity(state, commodityId, claimsCtx);
}

export function sellableCargoQty(state, commodityId, claimsCtx = null) {
  return sellableCargoQuantity(state, commodityId, claimsCtx);
}

/** True when a seal exists and leaves nothing the player may sell or dump. */
export function isUnsellableCargo(state, commodityId, claimsCtx = null) {
  // Persistent/fixture-sealed lots are unsellable outright (sellable is 0 in
  // sellableWithClaims' base return), so skip the claims walk, mirroring
  // reservedCargoQuantity's early return.
  if (isPersistentCargo(state, commodityId)) return true;
  if (Array.isArray(state?.fixtureSealed) && state.fixtureSealed.includes(commodityId)) return true;
  // One claim pass answers both halves in this call; the sellable half used
  // to re-resolve the same claims a second time.
  const claims = activePreloadedClaims(state, commodityId, claimsCtx || beginCargoClaims());
  return claims.length > 0 && sellableWithClaims(state, commodityId, claims) <= 0;
}

/**
 * Units this contract may take out of the hold without spending another contract's reservation.
 * Ambiguous rows (no quantity) release only the legacy single-unit obligation, capped by
 * explicit siblings. An explicit row releases its own remaining units, and nothing when an
 * ambiguous sibling still seals the whole stack.
 */
export function releasableContractUnits(state, mission, claimsCtx = null) {
  const ctx = claimsCtx || beginCargoClaims();
  const claim = preloadedClaim(mission, state, ctx);
  if (!claim) return 0;
  const held = heldCargoQuantity(state, claim.commodityId);
  let explicitOthers = 0;
  let ambiguousSibling = false;
  const active = state && state.missions && state.missions.active;
  if (Array.isArray(active)) {
    for (const other of active) {
      if (!other || other === mission || other.id === mission.id || other.status !== 'active') continue;
      const sibling = preloadedClaim(other, state, ctx);
      if (!sibling || sibling.commodityId !== claim.commodityId) continue;
      if (!sibling.explicit) ambiguousSibling = true;
      else explicitOthers += sibling.remaining;
    }
  }
  const room = Math.max(0, held - explicitOthers);
  if (!claim.explicit) {
    const qty = Math.max(1, Math.floor(Number(mission.params && mission.params.qty) || 1));
    return Math.min(qty, room);
  }
  if (ambiguousSibling) return 0;
  return Math.min(claim.remaining, room);
}
