// SWARM-01 — the persistent Hangar. Bounty bought between runs never enters the adventure wallet.

import { SHIPS } from './ships.js';
import { SWARM_BOSS_EVERY, isSwarmBossWave } from './swarmMode.js';

export const HANGAR_TRACKS = Object.freeze([
  Object.freeze({ id: 'plating', name: 'Plating', stat: 'hull', perRank: 0.05, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
  Object.freeze({ id: 'shield', name: 'Shield capacitor', stat: 'shield', perRank: 0.05, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
  Object.freeze({ id: 'war_chest', name: 'War chest', stat: 'purse', perRank: 100, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
  Object.freeze({ id: 'broker', name: 'Broker', stat: 'price', perRank: 0.04, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
  Object.freeze({ id: 'rerolls', name: 'Rerolls', stat: 'reroll', perRank: 1, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
  Object.freeze({ id: 'magnet', name: 'Magnet', stat: 'magnet', perRank: 0.15, prices: Object.freeze([100, 250, 500, 900, 1400]) }),
]);

const TRACK_BY_ID = new Map(HANGAR_TRACKS.map((row) => [row.id, row]));
const RANK_CAP = 5;

// W3: with stat carryover retired (04_SWARM §5 / B30) the five stat tracks sell nothing.
// Only tracks whose effect is genuinely live may be bought; HANGAR_TRACKS stays intact for
// save-schema and legacy service marks.
const RETIRED_STAT_TRACK_IDS = new Set(['plating', 'shield', 'war_chest', 'broker', 'magnet']);

export function emptyHangar() {
  return { bounty: 0, ranks: {}, settledKeys: [], ownedHulls: [], rerollsUsed: 0 };
}

export function migrateHangar(raw) {
  const empty = emptyHangar();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const bounty = Math.max(0, Math.round(Number(raw.bounty) || 0));
  const ranks = {};
  const srcRanks = raw.ranks && typeof raw.ranks === 'object' ? raw.ranks : {};
  for (const track of HANGAR_TRACKS) {
    const n = Math.round(Number(srcRanks[track.id]) || 0);
    if (n > 0) ranks[track.id] = Math.min(RANK_CAP, n);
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

export function hangarRank(hangar, trackId) {
  const bag = hangar || emptyHangar();
  return Math.max(0, Math.min(RANK_CAP, Math.round(Number(bag.ranks && bag.ranks[trackId]) || 0)));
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

export function trackPrice(trackId, rank) {
  const track = TRACK_BY_ID.get(trackId);
  if (!track) return null;
  const next = Math.max(0, Math.round(Number(rank) || 0));
  if (next >= RANK_CAP) return null;
  return track.prices[next];
}

export function buyTrack(hangar, trackId) {
  const bag = migrateHangar(hangar);
  // Retired stat tracks sell nothing — legacy ranks stay preserved on the profile as
  // service marks, but the shop never takes new bounty for a dead effect.
  if (isRetiredHangarTrack(trackId)) return { ok: false, reason: 'retired', hangar: bag };
  const rank = hangarRank(bag, trackId);
  const price = trackPrice(trackId, rank);
  if (price == null) return { ok: false, reason: 'maxed', hangar: bag };
  if (bag.bounty < price) return { ok: false, reason: 'short', hangar: bag, price };
  bag.bounty -= price;
  bag.ranks[trackId] = rank + 1;
  return { ok: true, hangar: bag, rank: rank + 1, price };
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

// 04_SWARM.md §5 / B30: nothing makes the next run stronger. The tracks remain as cosmetic
// service marks on the profile; their stat carryover is retired.
export const HANGAR_STAT_CARRYOVER_ENABLED = false;

/**
 * The tracks a pilot may actually buy today. When stat carryover is retired the five stat
 * tracks are legacy service marks only — existing ranks stay on the profile untouched, but
 * no new rank is for sale. `rerolls` (and any future non-stat track) stays live.
 */
export function activeHangarTracks() {
  if (HANGAR_STAT_CARRYOVER_ENABLED) return HANGAR_TRACKS;
  return HANGAR_TRACKS.filter((track) => !RETIRED_STAT_TRACK_IDS.has(track.id));
}

/** True when the track is a retired stat track (service-mark only, never for sale). */
export function isRetiredHangarTrack(trackId) {
  return !HANGAR_STAT_CARRYOVER_ENABLED && RETIRED_STAT_TRACK_IDS.has(trackId);
}

export function purseBonusFor(hangar) {
  if (!HANGAR_STAT_CARRYOVER_ENABLED) return 0;
  return hangarRank(hangar, 'war_chest') * 100;
}

export function brokerMultiplier(hangar) {
  if (!HANGAR_STAT_CARRYOVER_ENABLED) return 1;
  const rank = hangarRank(hangar, 'broker');
  return Math.max(0, 1 - rank * 0.04);
}

export function magnetMultiplier(hangar) {
  if (!HANGAR_STAT_CARRYOVER_ENABLED) return 1;
  const rank = hangarRank(hangar, 'magnet');
  return rank > 0 ? 1 + rank * 0.15 : 1;
}

export function hangarRerollState(run) {
  const hangar = run && run.telemetry && run.telemetry.hangar;
  const free = hangarRank(hangar, 'rerolls');
  const used = Math.max(0, Math.round(Number(hangar && hangar.rerollsUsed) || 0));
  const left = Math.max(0, free - used);
  return {
    available: left > 0,
    reason: left > 0 ? 'hangar_reroll' : 'armory',
    freeRerolls: left,
  };
}

export function consumeHangarReroll(hangar) {
  const bag = migrateHangar(hangar);
  const state = hangarRerollState({ telemetry: { hangar: bag } });
  if (!state.available) return { ok: false, hangar: bag };
  bag.rerollsUsed += 1;
  return { ok: true, hangar: bag };
}
