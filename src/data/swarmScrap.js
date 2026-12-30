// The Scrap a pilot keeps between Swarm runs: what was earned, what was paid for each upgrade
// step, and which finished runs have already been added.

import { SWARM_UPGRADES, normalizeUpgradeSteps, swarmUpgradeById } from './swarmUpgrades.js';
import { migrateHangar, oldHangarCredit } from './swarmHangar.js';
import { SWARM_RULESET } from './swarmRuleset.js';
import { swarmThreatScrapPct } from './swarmThreats.js';

export const SETTLED_RUN_LIMIT = 80;
const UPGRADE_ID = /^[a-z][a-z0-9_]{0,31}$/;

const whole = (value) => {
  const n = Math.round(Number(value) || 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const sum = (list) => list.reduce((total, n) => total + n, 0);

export function emptyScrap() {
  return { earned: 0, paid: {}, settled: [] };
}

export function migrateScrap(raw) {
  const out = emptyScrap();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  out.earned = whole(raw.earned);
  // An upgrade this build does not know still cost what it cost.
  if (raw.paid && typeof raw.paid === 'object') {
    for (const [id, prices] of Object.entries(raw.paid)) {
      if (UPGRADE_ID.test(id) && Array.isArray(prices) && prices.length) out.paid[id] = prices.map(whole);
    }
  }
  if (Array.isArray(raw.settled)) {
    out.settled = raw.settled.filter((key) => typeof key === 'string').slice(-SETTLED_RUN_LIMIT);
  }
  return out;
}

/** Two copies of one pilot: the larger earnings, the longer price list, every finished run. */
export function mergeScrap(a, b) {
  const x = migrateScrap(a), y = migrateScrap(b);
  const paid = { ...y.paid };
  for (const [id, prices] of Object.entries(x.paid)) {
    if (prices.length >= (paid[id]?.length || 0)) paid[id] = prices;
  }
  return {
    earned: Math.max(x.earned, y.earned),
    paid,
    settled: [...new Set([...y.settled, ...x.settled])].slice(-SETTLED_RUN_LIMIT),
  };
}

/** What a pilot can spend now. Two merged copies that both bought can owe more than they hold. */
export function scrapBalance(profile) {
  const scrap = migrateScrap(profile?.scrap);
  const paid = Object.values(scrap.paid).reduce((total, prices) => total + sum(prices), 0);
  return Math.max(0, scrap.earned + oldHangarCredit(profile?.hangar) - paid);
}

export function ownedUpgradeSteps(profile) {
  const { paid } = migrateScrap(profile?.scrap);
  return normalizeUpgradeSteps(Object.fromEntries(Object.entries(paid).map(([id, list]) => [id, list.length])));
}

/** The five upgrades as a screen shows them. `price` is null once the last step is owned. */
export function swarmUpgradeRows(profile) {
  const balance = scrapBalance(profile);
  const steps = ownedUpgradeSteps(profile);
  return SWARM_UPGRADES.map((row) => {
    const owned = steps[row.id] || 0;
    const price = row.costs[owned] ?? null;
    return {
      id: row.id, name: row.name, line: row.line, steps: owned, max: row.costs.length, price,
      buyable: price != null && balance >= price,
      toGo: price == null ? 0 : Math.max(0, price - balance),
    };
  });
}

/** Buy the next step of one upgrade. Returns the new record; the caller saves it. */
export function buyUpgradeStep(profile, id) {
  const row = swarmUpgradeById(id);
  if (!row) return { ok: false, reason: 'unknown' };
  const scrap = migrateScrap(profile?.scrap);
  const prices = scrap.paid[id] || [];
  const price = row.costs[prices.length];
  if (price == null) return { ok: false, reason: 'full' };
  if (scrapBalance(profile) < price) return { ok: false, reason: 'short', price };
  scrap.paid[id] = [...prices, price];
  return { ok: true, scrap, price };
}

/** The name a finished run is remembered by, so it can never pay twice. */
export function settleKey(result) {
  if (!result) return 'run:none';
  if (result.runId != null) return `run:${result.runId}`;
  return ['run', result.seed ?? 'na', result.endedAt ?? 'na', result.wave ?? 0, result.outcome || 'open'].join(':');
}

/** Finished runs from both records: the old wallet's list still names runs it paid. */
export function settledRunKeys(profile) {
  return [...migrateHangar(profile?.hangar).settledKeys, ...migrateScrap(profile?.scrap).settled];
}

/** Add one finished run's Scrap. The payout and its receipt are one record. */
export function settleScrap(raw, key, kept) {
  const scrap = migrateScrap(raw);
  scrap.earned += whole(kept);
  scrap.settled = [...scrap.settled.filter((old) => old !== key), key].slice(-SETTLED_RUN_LIMIT);
  return scrap;
}

// Scrap that comes back to the run without being earned: refunds, sell-backs, what a thief drops,
// Kiln's winnings, pacts and the opening funds. It can be spent in the run and ends with it.
const RUN_ONLY = new Set([
  'crucible:purchaseRefund', 'swarm_floor:refund', 'circuit_derelict_refund', 'circuit_repair_refund',
  'circuit_treasure_refund', 'swarm:sellBack', 'swarm:theft', 'kiln_wager', 'crucible:pact',
]);

export function isEarnedScrap(reason) {
  return !RUN_ONLY.has(reason) && !/^swarm:(stake|checkpoint):/.test(reason || '');
}

/**
 * All the Scrap this run has earned, spent or not. A run saved before the count existed starts at
 * what it could have taken home: its purse less run-only money, plus anything already put aside.
 */
export function runScrapEarned(run, credits = run?.credits) {
  const telemetry = run?.telemetry;
  const earned = telemetry?.scrapEarned;
  if (Number.isSafeInteger(earned) && earned >= 0) return earned;
  return Math.max(0, whole(credits) - whole(telemetry?.nonBankableCredits)) + whole(telemetry?.securedBounty);
}

/** How deep a run is. Today that is its round; a stage will carry its own depth. */
export function swarmDepth(run) {
  return Math.max(1, Math.trunc(Number(run?.wave) || 1));
}

/**
 * What depth does to the Scrap in a kill: 5% of the first round's pay more for every step down,
 * level after 30. The Circuit is one route at one price.
 */
export function swarmDepthPay(run) {
  if (run?.kind !== 'survival' || run.ruleset !== SWARM_RULESET || run.telemetry?.circuit) return 1;
  return 1 + 0.05 * (Math.min(30, swarmDepth(run)) - 1);
}

export const SCRAP_BONUS_PCT = 50;

/** What a finished run keeps: everything earned, half as much again for a win or a walk-out, and the Threats. */
export function scrapKept(earned, { bonus = false, threats = [] } = {}) {
  const extra = (bonus ? SCRAP_BONUS_PCT : 0) + Math.min(SCRAP_BONUS_PCT, swarmThreatScrapPct(threats));
  return Math.round(whole(earned) * (100 + extra) / 100);
}
