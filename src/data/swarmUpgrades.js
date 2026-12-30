// META-01: the small lasting upgrades a pilot buys between Swarm runs.
// One table. The profile keeps what was paid (swarmScrap.js), runSession stamps the step counts
// on the run once at the start, and every system asks swarmUpgradeAmount(run, id).
// `each` is what one step adds: a share of the ship's own hull, a share of the fire rate, a share
// off the wait, a share of the hull a repair cell mends (and `pull` units of reach), a card.

export const SWARM_UPGRADES = Object.freeze([
  Object.freeze({
    id: 'hull', each: 0.06, name: 'Thicker Hull', line: 'Your ship can take more hits.',
    costs: Object.freeze([400, 1200, 3500, 9000, 24000, 60000]),
  }),
  Object.freeze({
    id: 'guns', each: 0.06, name: 'Faster Guns', line: 'Your guns shoot faster.',
    costs: Object.freeze([500, 1500, 4500, 12000, 30000, 75000]),
  }),
  Object.freeze({
    id: 'powers', each: 0.08, name: 'Faster Powers', line: 'Pull and Shove are ready sooner.',
    costs: Object.freeze([450, 1500, 6000, 20000]),
  }),
  Object.freeze({
    id: 'repair', each: 0.03, pull: 60, name: 'Repair Magnet', line: 'Repair cells fly to you and mend more.',
    costs: Object.freeze([300, 1000, 4000, 15000]),
  }),
  Object.freeze({
    id: 'card', each: 1, name: 'Extra Card', line: 'Start with one extra card.',
    costs: Object.freeze([8000]),
  }),
]);

const BY_ID = new Map(SWARM_UPGRADES.map((row) => [row.id, row]));

export function swarmUpgradeById(id) {
  return BY_ID.get(id) || null;
}

const pct = (id, steps) => Math.round(BY_ID.get(id).each * steps * 100);

/** What the pilot now has, said once a step is bought. */
export function swarmUpgradeAfter(id, steps) {
  switch (id) {
    case 'hull': return `Your hull is now ${pct(id, steps)}% stronger.`;
    case 'guns': return `Your guns now shoot ${pct(id, steps)}% faster.`;
    case 'powers': return `Pull and Shove now wait ${pct(id, steps)}% less.`;
    case 'repair': return `Repair cells now mend ${pct(id, steps)}% more hull, from farther away.`;
    case 'card': return 'You now start with one extra card.';
    default: return '';
  }
}

/** Known upgrades only, each at least one step and never past its last. */
export function normalizeUpgradeSteps(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const row of SWARM_UPGRADES) {
    const n = Math.trunc(Number(raw[row.id]) || 0);
    if (n > 0) out[row.id] = Math.min(n, row.costs.length);
  }
  return out;
}

/** How many steps in all: the figure a finished run files beside its score. */
export function swarmUpgradeCount(steps) {
  return Object.values(normalizeUpgradeSteps(steps)).reduce((sum, n) => sum + n, 0);
}

/**
 * Steps of one upgrade on the ship flying this run. Zero outside Swarm, on a plain ship, and in
 * the Circuit, which a run can enter after it has started.
 */
export function swarmUpgradeSteps(run, id) {
  if (run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.telemetry?.circuit) return 0;
  const n = run.telemetry?.upgrades?.[id];
  const row = BY_ID.get(id);
  return row && Number.isInteger(n) && n > 0 ? Math.min(n, row.costs.length) : 0;
}

/** What the steps on this run add up to. `field` is `each`, or `pull` for the Repair Magnet's reach. */
export function swarmUpgradeAmount(run, id, field = 'each') {
  return swarmUpgradeSteps(run, id) * (BY_ID.get(id)?.[field] || 0);
}
