// SWARM-01 — the persistent Hangar. Bounty bought between runs never enters the adventure wallet.

import { SHIPS } from './ships.js';
import { SWARM_BOSS_EVERY, isSwarmBossWave } from './swarmMode.js';

// Old paid ranks survive as profile history. No shop or combat system reads them.
const LEGACY_MARKS = ['plating', 'shield', 'war_chest', 'broker', 'magnet', 'rerolls'];

export function emptyHangar() {
  return { bounty: 0, ranks: {}, settledKeys: [], ownedHulls: [], rerollsUsed: 0 };
}

export function migrateHangar(raw) {
  const empty = emptyHangar();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const bounty = Math.max(0, Math.round(Number(raw.bounty) || 0));
  const ranks = {};
  const srcRanks = raw.ranks && typeof raw.ranks === 'object' ? raw.ranks : {};
  for (const id of LEGACY_MARKS) {
    const n = Math.round(Number(srcRanks[id]) || 0);
    if (n > 0) ranks[id] = Math.min(5, n);
  }
  const settledKeys = Array.isArray(raw.settledKeys)
    ? raw.settledKeys.filter((key) => typeof key === 'string').slice(-80)
    : [];
  const ownedHulls = Array.isArray(raw.ownedHulls)
    ? raw.ownedHulls.filter((id) => typeof id === 'string' && !/saucer/i.test(id))
    : [];
  return {
    bounty,
    ranks,
    settledKeys,
    ownedHulls,
    rerollsUsed: Math.max(0, Math.round(Number(raw.rerollsUsed) || 0)),
  };
}

export function bossWasCleared(result) {
  const cleared = Math.round(Number(result && (result.wavesCleared != null ? result.wavesCleared : result.wave)) || 0);
  if (cleared < SWARM_BOSS_EVERY) return false;
  for (let wave = SWARM_BOSS_EVERY; wave <= cleared; wave += SWARM_BOSS_EVERY) {
    if (isSwarmBossWave(wave)) return true;
  }
  return false;
}

/**
 * The mid-run banker's cut: at an extraction window a pilot may secure this share of the
 * purse and keep flying the rest. It is the death law's own fraction — banking half locks
 * in exactly what a fall would have paid anyway, while the remainder stays fully at risk.
 */
export const PARTIAL_BANK_FRACTION = 0.5;

/** A win banks all. Death banks half. A chosen cash-out after a boss banks all; early half. */
export function bankFraction(result) {
  if (!result) return 0;
  const outcome = String(result.outcome || '');
  const died = outcome === 'dead' || outcome === 'died' || outcome === 'death';
  const cashed = result.cashOut === true || outcome === 'extracted';
  if (outcome === 'victory') return 1;
  if (died) return 0.5;
  if (cashed && bossWasCleared(result)) return 1;
  if (cashed) return 0.5;
  return 0;
}

export function settleKey(result) {
  if (!result) return 'run:none';
  if (result.runId != null) return `run:${result.runId}`;
  return [
    'run',
    result.seed ?? 'na',
    result.endedAt ?? result.t ?? 'na',
    result.wave ?? result.wavesCleared ?? 0,
    result.outcome || 'open',
  ].join(':');
}

export function applyBank(hangar, result) {
  const bag = migrateHangar(hangar);
  const key = settleKey(result);
  const fraction = bankFraction(result);
  if (bag.settledKeys.includes(key)) {
    return {
      hangar: bag, banked: 0, hangarBounty: bag.bounty, cashOut: fraction === 1, duplicate: true,
    };
  }
  const credits = Math.max(0, Math.round(Number(result && result.credits) || 0));
  // Salvage a pilot already banked mid-run is out of the purse before the ending is decided:
  // it always comes home whole, and only the remainder answers to the ending's fraction.
  const secured = Math.max(0, Math.round(Number(result && result.securedCredits) || 0));
  const banked = secured + Math.floor(credits * fraction);
  if (banked > 0 || fraction > 0) bag.settledKeys.push(key);
  bag.bounty += banked;
  return {
    hangar: bag, banked, hangarBounty: bag.bounty, cashOut: fraction === 1, duplicate: false,
  };
}

export function buyHull(hangar, hullId, price) {
  const bag = migrateHangar(hangar);
  if (typeof hullId !== 'string' || /saucer/i.test(hullId)) {
    return { ok: false, reason: 'refused', hangar: bag };
  }
  if (bag.ownedHulls.includes(hullId)) return { ok: true, hangar: bag, duplicate: true };
  const cost = Math.max(0, Math.round(Number(price) || 0));
  if (bag.bounty < cost) return { ok: false, reason: 'short', hangar: bag };
  bag.bounty -= cost;
  bag.ownedHulls.push(hullId);
  return { ok: true, hangar: bag };
}

/* ---------------------------------------------------------------------------------------------- */
/* SWARM-05 §4.2 — the hull rack. A rack hull is bought ONCE with banked bounty and then rides   */
/* the manifest of every later swarm run: applyHangarToPlayer pushes it into player.ownedShips,   */
/* so the armory cradle lists it as a free switch, kit and all, forever. That is the purchase no   */
/* other door offers — the bare-hull pick owns nothing past its own launch and the armory's hull   */
/* sale dies with the run that paid for it.                                                        */
/*                                                                                                 */
/* The rack is the door's own hull list minus the earn-only rows: a swarmEarned hull (the Saucer)  */
/* is the crossover ledger's proof, never shop stock — the same law buyHull's refusal keeps.       */
/* Bounty prices run an order above the armory's per-run ladder for the same tier, because the     */
/* grant is permanent where that one is one run.                                                   */
/* ---------------------------------------------------------------------------------------------- */
export const HANGAR_HULL_PRICES = Object.freeze([400, 800, 1300, 1900, 2600, 3400]);

export function hangarHullPrice(shipDef) {
  const tier = Math.max(0, Math.min(HANGAR_HULL_PRICES.length - 1,
    Math.trunc(Number(shipDef && shipDef.tier) || 0)));
  return HANGAR_HULL_PRICES[tier];
}

/** Every hull the Hangar sells, cheapest first — the same order the door's own list takes. */
export function hangarHullRack() {
  return SHIPS
    .filter((ship) => ship && typeof ship.id === 'string' && !ship.swarmEarned)
    .map((ship) => ({
      hullId: ship.id,
      name: ship.name,
      tier: Math.max(0, Math.trunc(Number(ship.tier) || 0)),
      price: hangarHullPrice(ship),
    }))
    .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name));
}

/** The rack as the door paints it: each row with its live owned/afford state off the hangar bag. */
export function hangarHullRackView(hangar) {
  const bag = migrateHangar(hangar);
  return hangarHullRack().map((row) => ({
    ...row,
    owned: bag.ownedHulls.includes(row.hullId),
    buyable: !bag.ownedHulls.includes(row.hullId) && bag.bounty >= row.price,
  }));
}
