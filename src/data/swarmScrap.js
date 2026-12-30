// The Scrap a pilot keeps between Swarm runs: what was earned, what was paid for each upgrade
// step, and which finished runs have already been added.

import { SWARM_UPGRADES, normalizeUpgradeSteps, swarmUpgradeById } from './swarmUpgrades.js';
import { oldHangarCredit } from './swarmHangar.js';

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
