// META-01: the small lasting upgrades a pilot buys between Swarm runs.
// One table. The profile keeps what was paid (swarmScrap.js), runSession stamps the step counts
// on the run once at the start, and every system asks swarmUpgradeSteps(run, id).

export const SWARM_UPGRADES = Object.freeze([
  Object.freeze({
    id: 'hull', name: 'Thicker Hull', line: 'Your ship can take more hits.',
    costs: Object.freeze([400, 1200, 3500, 9000, 24000, 60000]),
  }),
  Object.freeze({
    id: 'guns', name: 'Faster Guns', line: 'Your guns shoot faster.',
    costs: Object.freeze([500, 1500, 4500, 12000, 30000, 75000]),
  }),
  Object.freeze({
    id: 'powers', name: 'Faster Powers', line: 'Pull and Shove are ready sooner.',
    costs: Object.freeze([450, 1500, 6000, 20000]),
  }),
  Object.freeze({
    id: 'repair', name: 'Repair Magnet', line: 'Repair cells fly to you and mend more.',
    costs: Object.freeze([300, 1000, 4000, 15000]),
  }),
  Object.freeze({
    id: 'card', name: 'Extra Card', line: 'Start with one extra card.',
    costs: Object.freeze([8000]),
  }),
]);

const BY_ID = new Map(SWARM_UPGRADES.map((row) => [row.id, row]));

export function swarmUpgradeById(id) {
  return BY_ID.get(id) || null;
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
