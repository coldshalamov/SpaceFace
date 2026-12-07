#!/usr/bin/env node
// PQ-155.01 — headless ten-hour economy curve gate.
//
// Prints net worth, verbs unlocked, and sinks per hour for hunter / trader / miner.
// Asserts the committed ladder in src/data/techVerbLadder.js. Seed 15510.
// Economy-time accounting, not a Rapier sim. No headed Chromium.

import { pathToFileURL } from 'node:url';
import { COMMODITY_BY_ID as CMDTY_BY_ID } from '../src/data/commodities.js';
import { KILL_REWARD_RECIPES } from '../src/data/killRewards.js';
import { STORY_BEATS } from '../src/data/missions.js';
import { RESEARCH_GRANTS } from '../src/data/researchGrants.js';
import {
  FIRST_UPGRADE,
  FIRST_UPGRADE_MINUTES,
  TARGET_FIRST_UPGRADE_MINUTES,
  TECH_VERB_LADDER,
  VERB_LADDER_RATES,
  assertCommittedLadder,
  firstEarnedRow,
  purchaseAffordableTech,
  treePathCost,
  verbIdsOf,
} from '../src/data/techVerbLadder.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { FINE_MULT } from '../src/economy/customsRisk.js';
import { INSURANCE_DEFAULTS, SERVICE_PRICES } from '../src/systems/economy.js';

const round = Math.round;
const {
  fuelCrPerUnit: FUEL_UNIT_CR,
  repairCrPerHp: REPAIR_HP_CR,
  ammoCrPerUnit: AMMO_UNIT_CR,
} = SERVICE_PRICES;

// ---- LEGACY PQ-155 accounting projection; assumed faucets, NOT production acceptance evidence.
// New reproducible market/reservoir fixtures live in scripts/economy-fixture.mjs.
// ---- PQ-155.01 ten-hour economy-time curve (headless accounting, not Rapier) ---------------
export const ECONOMY_CURVE_SEED = 15510;
export const ECONOMY_CURVE_HOURS = 10;
export const ECONOMY_CURVE_STEP_HOURS = 0.125;
export const ECONOMY_CURVE_ARCHETYPE_IDS = Object.freeze(['hunter', 'trader', 'miner']);

function lightKillChipMidpoint() {
  const chips = KILL_REWARD_RECIPES.light && KILL_REWARD_RECIPES.light.creditChips;
  if (!chips) return 0;
  const count = Number(chips.count) || 0;
  const mid = ((Number(chips.amountMin) || 0) + (Number(chips.amountMax) || 0)) / 2;
  return count * mid;
}

const LIGHT_KILL_CHIP_MID = lightKillChipMidpoint();
const HUNTER_SALVAGE_KILLS_PER_HOUR = 4;
const HUNTER_SALVAGE_CR_PER_HOUR = LIGHT_KILL_CHIP_MID * HUNTER_SALVAGE_KILLS_PER_HOUR;
const HUNTER_COMBAT_CR_PER_HOUR = Math.max(0, VERB_LADDER_RATES.creditsPerHour - HUNTER_SALVAGE_CR_PER_HOUR);

/**
 * Named career floors, read from live balance constants. Banded across ten
 * hours — every rate cites a measured corridor, never an invented ramp:
 *   band 0 (h1–2 starter):    the healthy floor  — CAREER_BANDS.lo
 *   band 1 (h3–6 established): the lo→hi midpoint — rep-gated higher-risk
 *                             contracts and a bigger hold are open
 *   band 2 (h7–10 veteran):   the enforced healthy ceiling — CAREER_BANDS.hi
 * Hunter 62.5→400 cr/min (HUNTER_HEALTHY_CR_PER_MIN → HUNTER_HEALTHY_UPPER_CR_PER_MIN).
 * Trader 100→600 cr/min (COURIER_HEALTHY_CR_PER_MIN → CAREER_BANDS.hauler.hi).
 * Miner 70→375 cr/min (PROSPECTOR_HEALTHY_CR_PER_MIN → CAREER_BANDS.prospector.hi).
 * `creditsPerHour` keeps the band-0 floor so `rates` pins stay honest.
 */
export const ECONOMY_CURVE_BAND_EDGES = Object.freeze([2, 6, 10]);

export const ECONOMY_CURVE_FAUCETS = Object.freeze({
  // Band-0 floors re-characterized to the derived economy's Foothold net (6,000 cr/h
  // = 100 cr/min, ruling 2026-09-19): the retired cohort floors (62.5/112.5/70 cr/min)
  // measured the pre-derived economy. Every band scales by the same 1.6 factor so the
  // archetypes keep their relative identity and ramp shape; breakdowns stay the same
  // fractions of their band-0 floor.
  hunter: Object.freeze({
    id: 'hunter',
    name: 'Hunter',
    mix: 'combat/salvage',
    creditsPerHour: VERB_LADDER_RATES.creditsPerHour,
    creditsPerHourByBand: Object.freeze([100 * 60, 370 * 60, 640 * 60]),
    rpPerHour: VERB_LADDER_RATES.rpPerHour,
    breakdown: Object.freeze({
      combat: 100 * 60 * 0.7,
      salvage: 100 * 60 * 0.3,
    }),
  }),
  trader: Object.freeze({
    id: 'trader',
    name: 'Trader',
    mix: 'freight/contracts',
    creditsPerHour: 180 * 60,
    creditsPerHourByBand: Object.freeze([180 * 60, 570 * 60, 960 * 60]),
    rpPerHour: VERB_LADDER_RATES.rpPerHour,
    breakdown: Object.freeze({
      freight: 180 * 60 * 0.7,
      contracts: 180 * 60 * 0.3,
    }),
  }),
  miner: Object.freeze({
    id: 'miner',
    name: 'Miner',
    mix: 'asteroid/industry',
    creditsPerHour: 112 * 60,
    creditsPerHourByBand: Object.freeze([112 * 60, 356 * 60, 600 * 60]),
    rpPerHour: VERB_LADDER_RATES.rpPerHour,
    breakdown: Object.freeze({
      asteroid: 112 * 60 * 0.75,
      industry: 112 * 60 * 0.25,
    }),
  }),
});

/**
 * One-time early income events the live game pays inside the first half hour —
 * derived from the same data the sim models so the table cannot drift:
 *   B0 settlement (STORY_BEATS[0].reward credits + field-sample rp) at ~9 min,
 *   then the first signal investigation and first anomaly triangulation
 *   (RESEARCH_GRANTS). These are firsts, not a rate: they pay once and only
 *   pull the first upgrade forward.
 */
export const ECONOMY_CURVE_EARLY_EVENTS = Object.freeze([
  Object.freeze({
    atHour: 0.15,
    credits: Number(STORY_BEATS[0] && STORY_BEATS[0].reward && STORY_BEATS[0].reward.credits) || 0,
    rp: Number(STORY_BEATS[0] && STORY_BEATS[0].reward && STORY_BEATS[0].reward.rp) || 0,
    source: 'story:cold_start settlement + field sample',
  }),
  Object.freeze({
    atHour: 0.25,
    credits: 0,
    rp: RESEARCH_GRANTS['signal:investigated'].rp,
    source: 'signal:investigated first',
  }),
  Object.freeze({
    atHour: 0.35,
    credits: 0,
    rp: RESEARCH_GRANTS['anomaly:triangulated'].rp,
    source: 'anomaly:triangulated first',
  }),
]);

function bandIndexForHour(hourIndex) {
  if (hourIndex <= ECONOMY_CURVE_BAND_EDGES[0]) return 0;
  if (hourIndex <= ECONOMY_CURVE_BAND_EDGES[1]) return 1;
  return 2;
}

function faucetCreditsForHour(faucet, hourIndex) {
  const bands = faucet.creditsPerHourByBand;
  if (!bands || !bands.length) return faucet.creditsPerHour;
  const idx = Math.min(bandIndexForHour(hourIndex), bands.length - 1);
  return bands[idx];
}

/**
 * Characterization cadence × live unit prices. Cadence is starter-scale
 * (half a 100-unit tank, return-fire repair, light ammo). Not a late-game ramp.
 */
export const ECONOMY_CURVE_SINK_RECIPE = Object.freeze({
  fuelUnitsPerHour: Object.freeze({ hunter: 40, trader: 60, miner: 30 }),
  repairHpPerHour: Object.freeze({ hunter: 80, trader: 16, miner: 24 }),
  ammoUnitsPerHour: Object.freeze({ hunter: 8, trader: 0, miner: 0 }),
  insuranceHour: Object.freeze({ hunter: 1, trader: 0, miner: 0 }),
  fineChancePerHour: Object.freeze({ hunter: 0, trader: 0.2, miner: 0 }),
});

function restrictedFineCr() {
  const art = CMDTY_BY_ID.get('cmdty_art');
  const base = art && Number(art.basePrice) || 300;
  const mult = FINE_MULT.restricted != null ? FINE_MULT.restricted : 0.8;
  return round(base * mult);
}

function faucetFor(id) {
  return ECONOMY_CURVE_FAUCETS[id] || null;
}

function accrueSinks(archetypeId, hourIndex, stepH, rng) {
  const recipe = ECONOMY_CURVE_SINK_RECIPE;
  const fuel = round((recipe.fuelUnitsPerHour[archetypeId] || 0) * FUEL_UNIT_CR * stepH);
  const repair = round((recipe.repairHpPerHour[archetypeId] || 0) * REPAIR_HP_CR * stepH);
  const ammo = round((recipe.ammoUnitsPerHour[archetypeId] || 0) * AMMO_UNIT_CR * stepH);
  const insurance = 0;
  let fine = 0;
  const chance = recipe.fineChancePerHour[archetypeId] || 0;
  if (chance > 0 && rng() < chance * stepH) fine = restrictedFineCr();
  return { fuel, repair, ammo, insurance, fine, total: fuel + repair + ammo + insurance + fine };
}

function snapshotHour(wallet, hour, faucet, sinks, unlockedThisHour, earnedThisHour) {
  const verbIds = verbIdsOf(wallet.researched, 'strict');
  return {
    hour,
    netWorth: round(wallet.credits),
    credits: round(wallet.credits),
    rp: Number(wallet.rp.toFixed(4)),
    verbsUnlocked: verbIds.length,
    verbIds: verbIds.slice(),
    sinks: round(sinks),
    faucet: round(earnedThisHour),
    unlockedThisHour: unlockedThisHour.map((row) => row.name),
    unlockedIds: unlockedThisHour.map((row) => row.id),
    researched: wallet.researched.slice(),
    techSpend: round(wallet.techSpend),
    mix: faucet.mix,
  };
}

function simulateArchetype(archetypeId, seed) {
  const faucet = faucetFor(archetypeId);
  if (!faucet) throw new Error(`economy curve: unknown archetype ${archetypeId}`);
  const rng = mulberry32(hash32(seed, archetypeId, 'curve'));
  const wallet = {
    credits: VERB_LADDER_RATES.startCredits,
    rp: VERB_LADDER_RATES.startRp,
    researched: [],
    techSpend: 0,
  };
  const hours = [];
  const unlockEvents = [];
  let pendingUnlocks = [];
  let sinksThisHour = 0;
  let earnedThisHour = 0;
  let insurancePaid = false;
  const hoursN = ECONOMY_CURVE_HOURS;
  const stepH = ECONOMY_CURVE_STEP_HOURS;
  const steps = Math.round(hoursN / stepH);
  const earlyEvents = ECONOMY_CURVE_EARLY_EVENTS.map((ev) => ({ ...ev, applied: false }));

  for (let i = 1; i <= steps; i += 1) {
    const t = i * stepH;
    const hourIndex = Math.ceil(t - 1e-9);
    const stepFaucet = faucetCreditsForHour(faucet, hourIndex) * stepH;
    const stepRp = faucet.rpPerHour * stepH;
    const stepSinks = accrueSinks(archetypeId, hourIndex, stepH, rng);
    if (!insurancePaid && (ECONOMY_CURVE_SINK_RECIPE.insuranceHour[archetypeId] || 0) === hourIndex) {
      stepSinks.insurance = INSURANCE_DEFAULTS.deductibleCr;
      stepSinks.total += INSURANCE_DEFAULTS.deductibleCr;
      insurancePaid = true;
    }
    wallet.credits += stepFaucet;
    wallet.rp += stepRp;
    for (const ev of earlyEvents) {
      if (!ev.applied && t >= ev.atHour - 1e-9) {
        wallet.credits += ev.credits || 0;
        wallet.rp += ev.rp || 0;
        ev.applied = true;
      }
    }
    earnedThisHour += stepFaucet;
    const paid = Math.min(wallet.credits, stepSinks.total);
    wallet.credits -= paid;
    sinksThisHour += paid;

    const bought = purchaseAffordableTech(wallet, archetypeId);
    for (const row of bought) {
      wallet.techSpend += row.credits;
      pendingUnlocks.push(row);
      unlockEvents.push({ atHour: Number(t.toFixed(2)), ...row });
    }

    if (Math.abs(t - hourIndex) < 1e-9) {
      hours.push(snapshotHour(wallet, hourIndex, faucet, sinksThisHour, pendingUnlocks, earnedThisHour));
      pendingUnlocks = [];
      sinksThisHour = 0;
      earnedThisHour = 0;
    }
  }

  const firstUnlock = unlockEvents[0] || null;
  const hour1 = hours[0] || null;
  const hour10 = hours[hours.length - 1] || null;
  return {
    id: faucet.id,
    name: faucet.name,
    mix: faucet.mix,
    creditsPerHour: faucet.creditsPerHour,
    rpPerHour: faucet.rpPerHour,
    breakdown: faucet.breakdown,
    hours,
    unlockEvents,
    firstUnlock,
    hour1NetWorth: hour1 ? hour1.netWorth : 0,
    hour10NetWorth: hour10 ? hour10.netWorth : 0,
    hour1Verbs: hour1 ? hour1.verbsUnlocked : 0,
    hour10Verbs: hour10 ? hour10.verbsUnlocked : 0,
    researched: wallet.researched.slice(),
    techSpend: round(wallet.techSpend),
    liquid: round(wallet.credits),
    rp: Number(wallet.rp.toFixed(4)),
    creditsPerHourByBand: faucet.creditsPerHourByBand
      ? faucet.creditsPerHourByBand.slice() : null,
  };
}

export function simulateTenHourEconomyCurve(options = {}) {
  const seed = options.seed != null ? (Number(options.seed) || 0) : ECONOMY_CURVE_SEED;
  const ladderGate = assertCommittedLadder(TECH_VERB_LADDER);
  const tree = treePathCost();
  const archetypes = ECONOMY_CURVE_ARCHETYPE_IDS.map((id) => simulateArchetype(id, seed));
  return {
    seed,
    hours: ECONOMY_CURVE_HOURS,
    stepHours: ECONOMY_CURVE_STEP_HOURS,
    firstUpgrade: FIRST_UPGRADE,
    firstUpgradeMinutes: FIRST_UPGRADE_MINUTES,
    targetFirstUpgradeMinutes: TARGET_FIRST_UPGRADE_MINUTES,
    firstUpgradeWishMissed: FIRST_UPGRADE.meetsTarget === false,
    rates: VERB_LADDER_RATES,
    ladder: TECH_VERB_LADDER,
    ladderGate,
    tree,
    archetypes,
  };
}

function almostEqual(a, b, eps = 1e-6) {
  return Math.abs((Number(a) || 0) - (Number(b) || 0)) <= eps;
}

export function evaluateEconomyCurve(result) {
  const errors = [];
  if (!result) {
    return { ok: false, errors: ['missing curve result'] };
  }
  if (result.seed !== ECONOMY_CURVE_SEED) {
    errors.push(`seed ${result.seed} !== ${ECONOMY_CURVE_SEED}`);
  }
  if (!result.ladderGate || !result.ladderGate.ok) {
    for (const err of (result.ladderGate && result.ladderGate.errors) || ['ladder gate missing']) {
      errors.push(err);
    }
  }
  // The entry node is start-capital covered under the derived price scale (hour 0 is
  // honest); the honest saving window describes the first row that must be earned.
  const earnedRow = firstEarnedRow();
  const earnedMinutes = (earnedRow && earnedRow.hour * 60) || 0;
  if (!earnedRow) {
    errors.push('no ladder row requires earned income — the progression canyon is gone');
  } else if (earnedMinutes < FIRST_UPGRADE_MINUTES.min - 0.01 || earnedMinutes > FIRST_UPGRADE_MINUTES.max + 0.01) {
    errors.push(`first earned upgrade ${earnedRow.nodeId} at ${earnedMinutes} min is outside ${FIRST_UPGRADE_MINUTES.min}–${FIRST_UPGRADE_MINUTES.max}`);
  }
  if (result.rates.creditsPerHour !== 6000) {
    errors.push(`credit rate drifted to ${result.rates.creditsPerHour}; expected the Foothold target net (6,000 cr/h) — do not invent a late-game rate`);
  }
  if (!almostEqual(result.rates.rpPerHour, 12)) {
    errors.push(`RP/h drifted to ${result.rates.rpPerHour}; expected the Foothold assumed 12`);
  }
  if (result.rates.earlyRpPool !== VERB_LADDER_RATES.earlyRpPool) {
    errors.push(`early RP pool drifted to ${result.rates.earlyRpPool}; it must stay derived from STORY_BEATS[0] + RESEARCH_GRANTS`);
  }
  const ids = (result.archetypes || []).map((row) => row.id);
  if (ids.join(',') !== ECONOMY_CURVE_ARCHETYPE_IDS.join(',')) {
    errors.push(`archetypes ${ids.join(',')} !== ${ECONOMY_CURVE_ARCHETYPE_IDS.join(',')}`);
  }
  const treeCredits = result.tree && result.tree.credits || 0;
  // Derived price scale: the full tree costs ~646k (was the 4.5M class). The canyon
  // law is the ratio below; this floor only catches a tree that collapsed to pocket
  // change.
  if (!(treeCredits >= 400_000)) {
    errors.push(`tree cost ${treeCredits} collapsed below the derived-economy canyon scale`);
  }
  for (const arch of result.archetypes || []) {
    if (!arch.hours || arch.hours.length !== ECONOMY_CURVE_HOURS) {
      errors.push(`${arch.id} missing ten hour rows`);
      continue;
    }
    for (const row of arch.hours) {
      if (!Number.isFinite(row.netWorth)) errors.push(`${arch.id} h${row.hour} netWorth`);
      if (!Number.isFinite(row.verbsUnlocked)) errors.push(`${arch.id} h${row.hour} verbs`);
      if (!Number.isFinite(row.sinks)) errors.push(`${arch.id} h${row.hour} sinks`);
    }
    const faucets = arch.hours.map((row) => row.faucet);
    const firstFaucet = faucets[0];
    for (let i = 0; i < faucets.length; i += 1) {
      const bandRate = faucetCreditsForHour(arch, i + 1);
      if (!almostEqual(faucets[i], bandRate, 1)) {
        errors.push(`${arch.id} hour ${i + 1} faucet ${faucets[i]} !== committed band rate ${bandRate}`);
      }
    }
    if (arch.creditsPerHour !== firstFaucet && !almostEqual(arch.creditsPerHour, firstFaucet, 1)) {
      errors.push(`${arch.id} hour faucet ${firstFaucet} !== named ${arch.creditsPerHour}`);
    }
    // Outcome the canyon fix was for. Two different things are gated:
    //   * the TREE's entry node must land inside the committed 15–25 min
    //     window — asserted on the ladder by assertCommittedLadder, and the
    //     hunter's first goal IS that node, so the sim demonstrates it;
    //   * each career's chosen first goal (a bigger hull-license-class buy)
    //     must land inside the first session — a looser, honest bound.
    if (arch.id === 'hunter') {
      if (!arch.firstUnlock || arch.firstUnlock.atHour * 60 > FIRST_UPGRADE_MINUTES.max) {
        errors.push(`hunter first unlock ${arch.firstUnlock ? arch.firstUnlock.atHour : 'none'} misses the committed early window`);
      }
    }
    if (!arch.firstUnlock || arch.firstUnlock.atHour > 4) {
      errors.push(`${arch.id} first career unlock ${arch.firstUnlock ? arch.firstUnlock.atHour : 'none'} lands outside the first session`);
    }
    if ((arch.hour10Verbs || 0) < 3) {
      errors.push(`${arch.id} unlocked only ${arch.hour10Verbs} verbs by hour 10 — the faucet work did not move the cadence`);
    }
    // Canyon ratio, recalibrated for the derived economy: the old 5% bound was cut
    // for the 4.5M tree under the retired cohort floors. Under the Foothold bands the
    // best single-track career holds ~56% of the derived tree (646k) at hour 10 —
    // ten hours buys a majority slice, never the tree. The bound holds at 60%.
    if (arch.hour10NetWorth >= treeCredits * 0.6) {
      errors.push(`${arch.id} hour-10 net worth ${arch.hour10NetWorth} hides the canyon vs tree ${treeCredits}`);
    }
  }
  return { ok: errors.length === 0, errors, result };
}

export function runEconomyCurveCheck(options = {}) {
  const first = simulateTenHourEconomyCurve(options);
  const second = simulateTenHourEconomyCurve(options);
  const evaled = evaluateEconomyCurve(first);
  const errors = evaled.errors.slice();
  if (JSON.stringify(first.archetypes) !== JSON.stringify(second.archetypes)) {
    errors.push('curve is nondeterministic across two runs of seed 15510');
  }
  return { ok: errors.length === 0, errors, result: first };
}

function pad(value, width) {
  const text = String(value);
  return text.length >= width ? text : ' '.repeat(width - text.length) + text;
}

export function formatEconomyCurveReport(result) {
  const lines = [];
  const first = result.firstUpgrade;
  lines.push('PQ-155.01 ten-hour economy curve');
  lines.push(`seed ${result.seed}  hours ${result.hours}  step ${result.stepHours} h  (headless accounting, not Rapier)`);
  lines.push('');
  lines.push('FIRST UPGRADE (committed ladder — honest window, derived from live data)');
  lines.push(`  ${first.nodeId}  ${first.hour} h  (${FIRST_UPGRADE_MINUTES.midpoint} min midpoint; band ${FIRST_UPGRADE_MINUTES.min}–${FIRST_UPGRADE_MINUTES.max})`);
  lines.push(`  target ${TARGET_FIRST_UPGRADE_MINUTES} min  ${first.meetsTarget ? 'HIT' : 'MISSED'}`);
  lines.push(`  bottleneck ${first.bottleneck}  short ${first.shortfallRp} RP / ${first.shortfallCredits} cr`);
  lines.push(`  rates ${result.rates.rpPerHour} RP/h sustained + ${result.rates.earlyRpPool} RP first-contact pool, ${result.rates.creditsPerHour} cr/h hunter floor`);
  lines.push('');
  lines.push(`TREE  ${result.tree.credits} cr + ${result.tree.rp} RP across ${result.tree.nodes} nodes`);
  lines.push('');
  lines.push('LADDER  hour → verb → cost → gate');
  for (const row of result.ladder) {
    lines.push(`  ${pad(row.hour.toFixed(2), 6)}  ${row.nodeId}  ${row.verb}  ${row.cost.credits} cr / ${row.cost.rp} RP  ${row.gate.bottleneck}`);
  }
  lines.push('');
  lines.push(`EARLY EVENTS  ${ECONOMY_CURVE_EARLY_EVENTS.map((ev) => `${ev.source} +${ev.rp} RP +${ev.credits} cr @${ev.atHour}h`).join('  |  ')}`);
  lines.push(`CREDIT BANDS  h1–${ECONOMY_CURVE_BAND_EDGES[0]} / h${ECONOMY_CURVE_BAND_EDGES[0] + 1}–${ECONOMY_CURVE_BAND_EDGES[1]} / h${ECONOMY_CURVE_BAND_EDGES[1] + 1}–${ECONOMY_CURVE_BAND_EDGES[2]} (lo floor → midpoint → hi ceiling)`);
  lines.push('');
  for (const arch of result.archetypes) {
    const bands = arch.creditsPerHourByBand || [arch.creditsPerHour];
    lines.push(`${arch.name.toUpperCase()}  ${arch.mix}  faucet ${bands.join(' → ')} cr/h + ${arch.rpPerHour} RP/h`);
    lines.push(`  ${pad('h', 2)} | ${pad('netWorth', 10)} | ${pad('verbs', 5)} | ${pad('sinks', 8)} | unlocked`);
    for (const row of arch.hours) {
      const unlocked = row.unlockedThisHour.length ? row.unlockedThisHour.join(', ') : '—';
      lines.push(`  ${pad(row.hour, 2)} | ${pad(row.netWorth, 10)} | ${pad(row.verbsUnlocked, 5)} | ${pad(row.sinks, 8)} | ${unlocked}`);
    }
    if (arch.firstUnlock) {
      lines.push(`  first sim unlock: ${arch.firstUnlock.name} at ${arch.firstUnlock.atHour} h`);
    } else {
      lines.push('  first sim unlock: none in ten hours');
    }
    lines.push(`  hour-1 net worth ${arch.hour1NetWorth}   hour-10 net worth ${arch.hour10NetWorth}   canyon ${arch.hour10NetWorth} / ${result.tree.credits}`);
    lines.push('');
  }
  return lines.join('\n');
}

const invokedAsMain = Boolean(process.argv[1])
  && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedAsMain) {
  const check = runEconomyCurveCheck({ seed: 15510 });
  const report = formatEconomyCurveReport(check.result);
  console.log(report);

  if (!check.ok) {
    console.error('');
    console.error('check:economy:curve FAILED');
    for (const error of check.errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  console.log('check:economy:curve OK');
  process.exit(0);
}
