// The old between-run wallet. Nothing adds to it now: what it holds, and what it was spent on,
// counts as Scrap to spend on upgrades (swarmScrap.js). Bought ships stay owned.

import { SWARM_BOSS_EVERY, isSwarmBossWave } from './swarmMode.js';

const RANK_CREDIT = 500;
const OLD_RANKS = ['plating', 'shield', 'war_chest', 'broker', 'magnet', 'rerolls'];
const HULL_PRICES = Object.freeze({
  ship_kestrel: 400,
  ship_mule: 800, ship_pelican: 800, ship_wasp: 800,
  ship_drifter: 1300, ship_hawser: 1300, ship_hornet: 1300, ship_ironback: 1300,
  ship_atlas: 1900, ship_bastion: 1900, ship_ranger: 1900,
  ship_warden: 2600, ship_colossus: 2600,
  ship_leviathan: 3400,
});
const LOWEST_HULL_PRICE = 400;

export function emptyHangar() {
  return { bounty: 0, ranks: {}, settledKeys: [], ownedHulls: [] };
}

export function migrateHangar(raw) {
  const empty = emptyHangar();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const bounty = Math.max(0, Math.round(Number(raw.bounty) || 0));
  const ranks = {};
  const srcRanks = raw.ranks && typeof raw.ranks === 'object' ? raw.ranks : {};
  for (const id of OLD_RANKS) {
    const n = Math.round(Number(srcRanks[id]) || 0);
    if (n > 0) ranks[id] = Math.min(5, n);
  }
  const settledKeys = Array.isArray(raw.settledKeys)
    ? raw.settledKeys.filter((key) => typeof key === 'string').slice(-80)
    : [];
  const ownedHulls = Array.isArray(raw.ownedHulls)
    ? [...new Set(raw.ownedHulls.filter((id) => typeof id === 'string' && !/saucer/i.test(id)))]
    : [];
  return { bounty, ranks, settledKeys, ownedHulls };
}

/** What the old purchases cost: each bought ship at its listed price, 500 for each paid rank. */
function oldPurchases({ ranks, ownedHulls }) {
  return ownedHulls.reduce((sum, id) => sum + (Object.hasOwn(HULL_PRICES, id) ? HULL_PRICES[id] : LOWEST_HULL_PRICE), 0)
    + Object.values(ranks).reduce((sum, n) => sum + n * RANK_CREDIT, 0);
}

export function oldHangarCredit(raw) {
  const bag = migrateHangar(raw);
  return bag.bounty + oldPurchases(bag);
}

/**
 * Two copies of one wallet. Every ship, rank and finished run is kept. One copy may have spent
 * what the other still holds, so the balance is set to keep the larger total, not to add a refund.
 */
export function mergeHangar(a, b) {
  const x = migrateHangar(a), y = migrateHangar(b);
  const ranks = { ...y.ranks };
  for (const [id, n] of Object.entries(x.ranks)) ranks[id] = Math.max(n, ranks[id] || 0);
  const out = {
    bounty: 0,
    ranks,
    settledKeys: [...new Set([...y.settledKeys, ...x.settledKeys])].slice(-80),
    ownedHulls: [...new Set([...y.ownedHulls, ...x.ownedHulls])],
  };
  out.bounty = Math.max(0, Math.max(oldHangarCredit(x), oldHangarCredit(y)) - oldPurchases(out));
  return out;
}

export function bossWasCleared(result) {
  const cleared = Math.round(Number(result && (result.wavesCleared != null ? result.wavesCleared : result.wave)) || 0);
  if (cleared < SWARM_BOSS_EVERY) return false;
  for (let wave = SWARM_BOSS_EVERY; wave <= cleared; wave += SWARM_BOSS_EVERY) {
    if (isSwarmBossWave(wave)) return true;
  }
  return false;
}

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
