// Read the live run ledger without loading combat, hull upkeep or registering a drive scaler.
import { liveSwarmRun, liveSwarmRunInProgress } from '../core/runState.js';
import { SWARM_RANK_LONG_REEL_ID, SWARM_RANK_LONG_REEL_PER_RANK, SWARM_RANK_MAX, swarmRunRank } from '../data/swarmRanks.js';
import { swarmUpgradeAmount } from '../data/swarmUpgrades.js';
import {
  EMPTY_SWARM_MODS, SWARM_TAP_MAX_PURCHASES, aggregateSwarmModifiers, swarmAvailableTapMods,
  swarmOwnedTapModDefinitions, swarmTapPurchaseCount,
} from '../data/swarmMods.js';

// ---- the aggregate ----------------------------------------------------------
// The ordered read and fold live with the modifier catalog (src/data/swarmMods.js) so the
// live owners, HUD and tests all consume one stable-id application of the run ledger.

// run.modifiers is cloned by the wallet on every commit, so identity changes the
// moment a purchase lands — the aggregate caches on the array, never on a tick.
const AGG_CACHE = new WeakMap();

/** The folded multiplier bag for the live swarm run (or the all-1 empty bag). */
export function swarmPlayerMods(state) {
  const run = liveSwarmRun(state);
  if (!run || !Array.isArray(run.modifiers)) return EMPTY_SWARM_MODS;
  let hit = AGG_CACHE.get(run);
  if (!hit || hit.modifiers !== run.modifiers) {
    hit = { modifiers: run.modifiers, agg: aggregateSwarmModifiers(run) };
    AGG_CACHE.set(run, hit);
  }
  return hit.agg;
}

/** Mods not yet owned on this run — the pool a tap may draw from. */
export function swarmTapAvailable(run, excludeIds = []) {
  return swarmAvailableTapMods(run, excludeIds);
}

/** How many tap purchases this run has committed — the price step index. */
export function swarmTapCount(run) {
  return swarmTapPurchaseCount(run);
}

/** Whether the till will sell another mod at all this run. */
export function swarmTapsSoldOut(run) {
  return swarmTapCount(run) >= SWARM_TAP_MAX_PURCHASES;
}

/** Owned tap mods in purchase order — the HUD's small row reads these. */
export function swarmOwnedTapMods(state) {
  const run = liveSwarmRun(state);
  if (!run || !Array.isArray(run.modifiers)) return [];
  return swarmOwnedTapModDefinitions(run).slice();
}

// ---- forge reads ------------------------------------------------------------

/** The forge receipt for a gun, or null — once per gun defId per run. */
export function swarmForgeRecord(state, defId) {
  return swarmPlayerMods(state).forged.get(defId) || null;
}

/** Cards, shops and the flown floor between rounds, up to the moment the next foes arrive. */
export function isSwarmBreakPhase(phase) {
  return phase === 'draft' || phase === 'refit' || phase === 'wave_intro';
}

// Read the deadline at launch even when weapons update before the drop owner.
// swarmDrops holds the deadline through a break, so the bonus waits with it.
export function swarmHeavyHandsActive(state) {
  return state?.swarmDropHeavyHandsUntil != null && state.simTime < state.swarmDropHeavyHandsUntil
    && !isSwarmBreakPhase(state.run?.phase) && !!liveSwarmRun(state);
}

// ---- timed drops ------------------------------------------------------------
// The deadlines stay with swarmDrops. This finds the owner from the state it runs, so nothing
// extra is written to the state, a save or a replay.
const DROP_OWNERS = new WeakMap();
const TIMED_DROP_IDS = Object.freeze(['heavy_hands', 'dead_weight', 'double_scrap', 'loose_cannon', 'magnet']);
const NO_DROP_TIMERS = Object.freeze([]);

export function bindSwarmDropOwner(state, owner) {
  if (state) DROP_OWNERS.set(state, owner);
}

/** End times by drop id, and when a break stopped the fighting clock. Null for none. The worker sends this. */
export function swarmDropClocks(state) {
  const owner = state && DROP_OWNERS.get(state);
  return owner?.state === state ? owner.dropClocks() : null;
}

/**
 * The timed Swarm bonuses the pilot has now: [{ id, remainingS, held }], always in the same order.
 * Works on the live state and on the page's copy of a worker's. Seconds are exact, so round up
 * only when drawing. `held` means a break has stopped this one. Magnet is never held.
 */
export function readSwarmDropTimers(state) {
  const clocks = swarmDropClocks(state) ?? state?.fields?.swarmDropClocks;
  if (!clocks) return NO_DROP_TIMERS;
  let timers = null;
  for (const id of TIMED_DROP_IDS) {
    if (clocks[id] == null) continue;
    const held = id !== 'magnet' && clocks.heldAt != null;
    const remainingS = clocks[id] - (held ? clocks.heldAt : state.simTime);
    // The page's clock can pass an end before the next packet says so.
    if (remainingS > 0) (timers ??= []).push({ id, remainingS, held });
  }
  return timers ?? NO_DROP_TIMERS;
}

export function swarmReelRateScale(state) {
  const ranks = Math.min(SWARM_RANK_MAX, swarmRunRank(liveSwarmRunInProgress(state), SWARM_RANK_LONG_REEL_ID));
  // The separate long_reel shop trade still slows this motor.
  return swarmPlayerMods(state).reelRateMult * (1 + ranks * SWARM_RANK_LONG_REEL_PER_RANK);
}
export function swarmFieldRadiusScale(state) {
  return swarmPlayerMods(state).powerRadiusMult;
}
/** Faster Powers is read here, not in the cached fold: a run can turn plain without a purchase. */
export function swarmFieldCooldownScale(state) {
  return swarmPlayerMods(state).powerCdMult * (1 - swarmUpgradeAmount(state?.run, 'powers'));
}
export function swarmMineMagnetRange(state) {
  return swarmPlayerMods(state).mineMagnetRange;
}
/** Bumper Rails take: contact/ram damage the player's hull pays, ×0.5 when owned. */
export function swarmRamTakenScale(state) {
  return swarmPlayerMods(state).ramTakenMult;
}
/** Bumper Rails give: authored ram packets (the swarm plate perk) pay ×2. */
export function swarmRamDealtScale(state) {
  return swarmPlayerMods(state).ramDealtMult;
}
/** Extra reach on the resolved magnet number: Magnet Hull in the run, plus Repair Magnet steps. */
export function swarmMagnetPickupBonus(state) {
  return swarmPlayerMods(state).magnetPickupRange + swarmUpgradeAmount(state?.run, 'repair', 'pull');
}
