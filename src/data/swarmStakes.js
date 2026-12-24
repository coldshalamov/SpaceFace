// Swarm stakes (design/swarm/SWARM_PROGRAM.md §S1) — the swarm run's difficulty contract.
//
// A stake is four numbers and a promise: the PURSE is the run wallet the armory opens with,
// the PRESSURE is the single multiplier on the swarm's concurrency curve and round quota, the
// EARN is the multiplier on what a cleared round pays, and the SCORE is the multiplier on every
// point the run tallies. Nothing here touches hull, damage or speed — pressure in this mode is
// concurrency, never stat inflation (see swarmMode.js).
//
// The purse is a runway, not a power axis: it is spent inside the run's own shop and dies with
// the run. A high purse is a practice purse — you walk in rich to learn the room or to demo a
// kit. A zero purse is the honest wager — everything you fly is taken off the pack.
//
// Pure frozen data. No bus, no RNG, no DOM.

// Every run starts at zero Scrap (04_SWARM.md §5: "Kiln's mood — pressure, earn and score only;
// purse fixed at 0"). The purse field stays so old records and the door still read it.
export const SWARM_STAKES = Object.freeze([
  Object.freeze({
    id: 'exhibition',
    label: 'Matinee',
    purse: 0,
    pressure: 0.65,
    earn: 0.75,
    score: 0.5,
    line: 'Fewer ships. Less Scrap. Half the sentence.',
    blurb: '35% fewer enemies than normal. Cleared rounds pay 25% less Scrap and half the years.',
    openingBlurb: '35% fewer enemies than normal. Cleared rounds pay 25% less Scrap and half the years.',
  }),
  Object.freeze({
    id: 'contender',
    label: 'House Rules',
    purse: 0,
    pressure: 1.0,
    earn: 1.0,
    score: 1.0,
    line: 'Full room. Full Scrap. Full sentence.',
    blurb: 'Normal enemy count. Cleared rounds pay normal Scrap and the full years.',
    openingBlurb: 'Normal enemy count. Cleared rounds pay normal Scrap and the full years.',
  }),
  Object.freeze({
    id: 'veteran',
    label: 'Late Show',
    purse: 0,
    pressure: 1.15,
    earn: 1.25,
    score: 1.5,
    line: 'More ships. More Scrap. Half as long again.',
    blurb: '15% more enemies than normal. Cleared rounds pay 25% more Scrap and 50% more years.',
    openingBlurb: '15% more enemies than normal. Cleared rounds pay 25% more Scrap and 50% more years.',
  }),
  Object.freeze({
    id: 'ironbound',
    label: 'No Refunds',
    purse: 0,
    pressure: 1.3,
    earn: 1.5,
    score: 2.0,
    line: 'Most ships. Most Scrap. Double time.',
    blurb: '30% more enemies than normal. Cleared rounds pay 50% more Scrap and double the years.',
    openingBlurb: '30% more enemies than normal. Cleared rounds pay 50% more Scrap and double the years.',
  }),
]);

export const SWARM_STAKE_BY_ID = Object.freeze(Object.fromEntries(
  SWARM_STAKES.map((stake) => [stake.id, stake]),
));

export const SWARM_DEFAULT_STAKE_ID = 'contender';

/** The stake for an id, defaulting to the tuning baseline. Unknown values never reach the run. */
export function normalizeSwarmStake(stakeId) {
  return typeof stakeId === 'string' && SWARM_STAKE_BY_ID[stakeId]
    ? stakeId
    : SWARM_DEFAULT_STAKE_ID;
}

/** The frozen stake row for an id (defaulted). */
export function swarmStakeFor(stakeId) {
  return SWARM_STAKE_BY_ID[normalizeSwarmStake(stakeId)];
}

/** A multiplier in plain words: 'normal', '25% more', '25% less', 'half', 'double'. */
function plainMultiplier(value) {
  if (value === 1) return 'normal';
  if (value === 0.5) return 'half';
  if (value === 2) return 'double';
  const pct = Math.round(Math.abs(value - 1) * 100);
  return value > 1 ? `${pct}% more` : `${pct}% less`;
}

/** One legible line for the door: what the run starts with and what it costs and pays. */
export function swarmStakePitch(stakeId, zeroScrapOpening = false) {
  const stake = swarmStakeFor(stakeId);
  // Plain words (design/overhaul/08_INTERFACE.md §5): no purse, no ×, no "% pressure".
  const start = zeroScrapOpening || !(stake.purse > 0) ? 'Start with 0 Scrap' : `Start with ${stake.purse} Scrap`;
  return `${start} · ${swarmStakePressure(stakeId)} · ${swarmStakeYield(stakeId)}`;
}

export function swarmStakePressure(stakeId) {
  const { pressure } = swarmStakeFor(stakeId);
  if (pressure === 1) return 'normal enemy count';
  const pct = Math.round(Math.abs(pressure - 1) * 100);
  return `${pct}% ${pressure < 1 ? 'fewer' : 'more'} enemies`;
}

/**
 * The tile's third line: what a cleared round pays and how score counts, spelled out once
 * ('25% more Scrap per cleared round · 50% more years'). The door's sentence keeps
 * only the blurb — one fact lives in exactly one place.
 */
export function swarmStakeYield(stakeId) {
  const stake = swarmStakeFor(stakeId);
  const years = { 0.5: 'half the years', 1: 'the full years', 1.5: '50% more years', 2: 'double the years' };
  return `${plainMultiplier(stake.earn)} Scrap per cleared round · ${years[stake.score]}`;
}

/** Data sanity, checkable without a DOM. */
export function validateSwarmStakes() {
  const issues = [];
  const seen = new Set();
  for (const stake of SWARM_STAKES) {
    if (!stake || typeof stake !== 'object') { issues.push('stake: not an object'); continue; }
    if (typeof stake.id !== 'string' || !stake.id) issues.push('stake: missing id');
    if (seen.has(stake.id)) issues.push(`${stake.id}: duplicate`);
    seen.add(stake.id);
    if (!Number.isInteger(stake.purse) || stake.purse < 0) issues.push(`${stake.id}: bad purse`);
    if (!(stake.pressure > 0)) issues.push(`${stake.id}: bad pressure`);
    if (!(stake.earn > 0)) issues.push(`${stake.id}: bad earn`);
    if (!(stake.score > 0)) issues.push(`${stake.id}: bad score`);
    if (typeof stake.line !== 'string' || !stake.line.trim()) issues.push(`${stake.id}: missing line`);
  }
  if (!SWARM_STAKE_BY_ID[SWARM_DEFAULT_STAKE_ID]) issues.push('default stake missing');
  return { ok: issues.length === 0, issues };
}
