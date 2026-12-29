import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { SHIPS } from '../src/data/ships.js';
import { TECH_NODES } from '../src/data/tech.js';
import {
  CAREER_IDS,
  CAREER_COHORT_SCHEMA,
  CAREER_BANDS,
  SEED_SETS,
  runCareerStrategy,
  assessLoadoutViability,
  auditUnaffordableTravelDenial,
  blockNondeterminism,
  restoreNondeterminism,
} from '../scripts/lib/balance/careerCohorts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT = path.join(ROOT, 'test', 'fixtures', 'm3-career-cohorts', 'cohort-report.v2.json');
const CAMPAIGN = path.join(ROOT, '.campaign', 'm3-career-cohorts', 'cohort-report.v2.json');
let gateRun = null;

function runGateOnce() {
  if (gateRun) return gateRun;
  const before = readFileSync(REPORT);
  const stdout = execFileSync(process.execPath, ['scripts/check-m3-career-cohorts.mjs'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.deepEqual(readFileSync(REPORT), before, 'normal checks must leave the tracked fixture alone');
  gateRun = { stdout, json: JSON.parse(readFileSync(CAMPAIGN, 'utf8')) };
  return gateRun;
}

test('production role-hull and combat-basics costs are pre-task values (no retune)', () => {
  const pelican = SHIPS.find((s) => s.id === 'ship_pelican');
  const mule = SHIPS.find((s) => s.id === 'ship_mule');
  const wasp = SHIPS.find((s) => s.id === 'ship_wasp');
  const tech = TECH_NODES.find((n) => n.id === 'tech_combat_basics');
  assert.equal(pelican.price, 15_000);
  assert.equal(mule.price, 35_000);
  assert.equal(wasp.price, 28_000);
  // Re-pinned 2026-10-04: tech_combat_basics has cost {1200, 0} since the Economy Pulse packet
  // (ff6a0cae9, 2026-09-19) — the {6000, 10} pin pre-dated that sanctioned retune and was
  // already red at HEAD. Hull prices above are unchanged.
  assert.deepEqual(tech.cost, { credits: 1200, rp: 0 });
});

test('starter and mid loadouts remain viable and identity-distinct', () => {
  const kits = new Set();
  for (const career of CAREER_IDS) {
    assert.equal(assessLoadoutViability(career, 'starter').viable, true);
    assert.equal(assessLoadoutViability(career, 'mid').viable, true);
    kits.add(assessLoadoutViability(career, 'starter').roleKitId);
  }
  assert.equal(kits.size, 3);
});

test('nine independent cells: each horizon has its own earnedValue rate', () => {
  const report = runGateOnce().json;
  assert.equal(report.schema, CAREER_COHORT_SCHEMA);
  assert.equal(report.table.length, 9);

  for (const career of CAREER_IDS) {
    const r30 = report.cells[career][30];
    const r60 = report.cells[career][60];
    const r90 = report.cells[career][90];
    assert.ok(r30 && r60 && r90, `${career} cells present`);
    assert.equal(r30.horizonMin, 30);
    assert.equal(r60.horizonMin, 60);
    assert.equal(r90.horizonMin, 90);
    assert.ok(Number.isFinite(r30.creditsPerMin));
    assert.ok(Number.isFinite(r60.creditsPerMin));
    assert.ok(Number.isFinite(r90.creditsPerMin));
    assert.ok(
      r30.endingCapital !== r90.endingCapital
      || r30.completedLoops !== r90.completedLoops,
      `${career} 30m and 90m must be independent outcomes`,
    );
    assert.ok(r30.completedLoops > 0 || r30.completedContracts > 0, `${career} 30m progress`);
    assert.ok(r60.completedLoops > 0 || r60.completedContracts > 0, `${career} 60m progress`);
    assert.ok(r90.completedLoops > 0 || r90.completedContracts > 0, `${career} 90m progress`);
  }

  assert.equal(report.cross.ok, true);
  assert.ok(report.cross.disparity);
  assert.equal(report.cross.bands, undefined);
  assert.equal(report.reloadProof.claimed, true);
  assert.equal(report.reloadProof.ok, true, JSON.stringify(report.reloadProof));
});

test('three independent seeds per career at 30 minutes', () => {
  const report = runGateOnce().json;
  for (const career of CAREER_IDS) {
    const seeds = SEED_SETS[career];
    const rows = report.multiSeed[career];
    assert.equal(seeds.length, 3, `${career} seed set size`);
    assert.deepEqual(rows.map((row) => row.seed), seeds, `${career} exact fixed seeds`);
    assert.equal(rows.every((row) => row.ok), true, `${career} held-out rows pass`);
    assert.ok(report.multiSeedDistinct[career] >= 2, `${career} seeds diversify outcomes`);
  }
});

test('a save round trip preserves the captured authority slice and simplified continuation', () => {
  const proof = runGateOnce().json.reloadProof;
  assert.equal(proof.claimed, true);
  assert.equal(proof.roundTripOk, true, proof.error);
  assert.deepEqual(proof.mismatchKeys, []);
  assert.equal(proof.continueEqual, true);
  assert.equal(proof.ok, true, proof.error);
  // The proof must go through the real save owner, not a copy of the books.
  assert.match(proof.seam, /save\.serialize\b.*save\.loadEnvelope/i);
});

test('constraint: unaffordable toll denies travel; action time advances; hunter owns weapons; damage persists', () => {
  blockNondeterminism();
  try {
    const hunter = runCareerStrategy('hunter', {
      horizonMin: 45, forceDeathAtLoop: 6, seed: 0xC0B0_B002,
    });
    assert.ok((hunter.time.actionS || 0) > 0, 'hunter action time advances');
    assert.ok((hunter.time.travelS || 0) > 0, 'hunter travel time advances');
    assert.ok(!(hunter.ownedWeapons || []).includes('wpn_autocannon_s')
      || (hunter.equipment.purchases || []).some((p) => p.id === 'wpn_autocannon_s'),
    'autocannon only if purchased');
    assert.ok(!((hunter.defects || []).includes('used_unowned_autocannon')));
    // Hunter settles bounties through missions board authority, not MISSION_TUNING grant.
    assert.ok((hunter.authorityReceipts || []).some((a) => a.type === 'bounty_hunt'
      && /missions/i.test(a.authority)), 'bounty authority path');
    assert.ok(!(hunter.adaptersUsed || []).some((a) => /bounty_reward/i.test(a.code)),
      'no bounty reward adapter');
    if (hunter.deaths > 0) {
      const deathLoop = (hunter.loops || []).find((l) => l.outcome === 'death_recovery');
      assert.ok(deathLoop, 'death recovery logged');
      assert.ok(deathLoop.readiness < 0.99, 'respawn is not full heal');
    }

    const denial = auditUnaffordableTravelDenial({ seed: 0xC0B0_A001 });
    assert.equal(denial.result.ok, false);
    assert.equal(denial.result.reason, 'unaffordable_toll');
    assert.ok(denial.result.need > denial.result.have);
    assert.deepEqual(denial.after, denial.before, 'denied travel changes no credits, sector, or time');
    assert.equal(denial.tollCost, 0);

    const hauler = runCareerStrategy('hauler', {
      horizonMin: 30, forceDeathAtLoop: -1, seed: 0xC0B0_A001,
    });
    assert.ok((hauler.time.actionS || 0) > 0, 'hauler market actions advance action time');
    assert.ok((hauler.time.simS || 0) >= (hauler.time.actionS || 0), 'action is subset of sim time');
    assert.ok(Array.isArray(hauler.bottlenecks));
  } finally {
    restoreNondeterminism();
  }
});

test('deterministic 30-minute re-runs match per career', () => {
  const determinism = runGateOnce().json.determinism;
  for (const career of CAREER_IDS) {
    assert.equal(determinism[career].equal, true, `${career} full stable receipt projection`);
    assert.deepEqual(determinism[career].mismatchKeys, []);
  }
});

test('authority matrix documents live missions+save; no balance retune claim', () => {
  const report = runGateOnce().json;
  assert.ok(report.authorityMatrix.live.some((s) => /missions/i.test(s)));
  assert.ok(report.authorityMatrix.live.some((s) => /save/i.test(s)));
  assert.ok(report.authorityMatrix.adapter_warning.some((s) => /combat TTK|mine TTK/i.test(s)));
  assert.ok(!report.authorityMatrix.adapter_warning.some((s) => /bounty rewards/i.test(s)),
    'bounty must not remain adapter');
  assert.match(report.authorityMatrix.balanceTuning, /none/i);
  assert.equal(report.ok, true, JSON.stringify({
    cross: report.cross,
    reload: report.reloadProof,
    fails: Object.fromEntries(CAREER_IDS.flatMap((c) =>
      [30, 60, 90].map((m) => [`${c}@${m}`, report.cells[c][m].assertionFails]))),
  }));
});

test('gate script publishes the campaign report without updating the fixture', () => {
  const { stdout, json } = runGateOnce();
  assert.match(stdout, /\[check-m3-career-cohorts\] PASS/);
  assert.equal(existsSync(REPORT), true);
  assert.equal(existsSync(CAMPAIGN), true);
  assert.equal(existsSync(path.join(ROOT, 'result.json')), false, 'root result.json must not exist');
  assert.equal(json.gate, 'check-m3-career-cohorts');
  assert.equal(json.ok, true);
  assert.equal(json.schema, CAREER_COHORT_SCHEMA);
  assert.equal(json.table.length, 9);
  assert.equal(json.reloadProof.ok, true);
  assert.equal(json.reloadProof.claimed, true);
  assert.equal(json.multiSeedOk, true);
  assert.deepEqual(json.multiSeedDistinct, { hauler: 3, hunter: 3, prospector: 3 });
  assert.equal('elapsedMs' in json, false, 'tracked fixture must not churn on wall-clock runtime');
});

test('research faucet: fighters and miners earn RP once they own their path entry node', () => {
  const report = runGateOnce().json;
  const rpOf = (id) => (TECH_NODES.find((n) => n.id === id).cost || {}).rp || 0;
  const hunter90 = report.cells.hunter[90];
  const prospector90 = report.cells.prospector[90];

  // A 90-minute bounty hunter can open Warship License (the scouts' bar: strike craft 8 RP and
  // the 16 RP license behind it).
  assert.ok(hunter90.researchPoints >= rpOf('tech_warship_license'),
    `hunter RP at 90m ${hunter90.researchPoints} < ${rpOf('tech_warship_license')}`);
  // The miner's faucet is one settled tier-0 mining quota = 2 RP (research:mining, rp 2 +
  // perRiskTier 1 x tier 0) PLUS the 4 RP story:cold_start reward — a real new-game player
  // carries the 47-A cold-start contract from launch, so mining and docking the Pit plays
  // the Skim and settles beat 0's ordered mine→skim→dock steps (ledger D266: the cohort
  // harness had wiped that contract and never docked at the sell station; it now keeps
  // the contract and docks like a live pilot). 2 + 4 reaches Focused Extraction's bar.
  assert.ok(prospector90.researchPoints >= rpOf('tech_focused_extraction'),
    `prospector RP at 90m ${prospector90.researchPoints} < ${rpOf('tech_focused_extraction')} ` +
    `(one settled mining quota + story:cold_start beat-0 grant)`);

  // The stranding guard: neither faucet is open without the entry node. Any horizon that banked
  // RP from these careers owns its path's first node.
  for (const m of [30, 60, 90]) {
    const hunter = report.cells.hunter[m];
    if (hunter.researchPoints > 0) assert.ok(hunter.researchedNodes.includes('tech_combat_basics'), `hunter@${m}`);
    const prospector = report.cells.prospector[m];
    if (prospector.researchPoints > 0) {
      assert.ok(prospector.researchedNodes.includes('tech_industrial_mining'), `prospector@${m}`);
    }
  }

  // The hauler is untouched by this faucet and stays inside its declared bands.
  for (const m of [30, 60, 90]) {
    const hauler = report.cells.hauler[m];
    assert.deepEqual(hauler.assertionFails, [], `hauler@${m}`);
    assert.ok(hauler.creditsPerMin >= CAREER_BANDS.hauler.lo && hauler.creditsPerMin <= CAREER_BANDS.hauler.hi,
      `hauler@${m} ${hauler.creditsPerMin} outside ${CAREER_BANDS.hauler.lo}..${CAREER_BANDS.hauler.hi}`);
  }
});

test('hunter income: bounty head money lifts the career inside its declared band, hauler and prospector stay put', () => {
  const report = runGateOnce().json;
  const band = CAREER_BANDS.hunter;
  const hunter = (m) => report.cells.hunter[m];

  // Every horizon sits inside the declared hunter band: no cell below the healthy floor (the old
  // 30m cell read 51 against 62.5) and none past the ceiling.
  for (const m of [30, 60, 90]) {
    const rate = hunter(m).creditsPerMin;
    assert.ok(rate >= band.lo && rate <= band.hi, `hunter@${m} ${rate} outside ${band.lo}..${band.hi}`);
    assert.deepEqual(hunter(m).assertionFails, [], `hunter@${m}`);
    assert.ok(!(hunter(m).assertionWarns || []).some((w) => /below_healthy_band/.test(w)),
      `hunter@${m} warns below the healthy band`);
  }

  // The career pays like a career: the old fixture read 51 / 119 / 130 cr/min. Floors are band
  // relative so a regression back to that range fails while the lift stays well under the ceiling.
  assert.ok(hunter(30).creditsPerMin >= band.lo * 1.5, `hunter@30 ${hunter(30).creditsPerMin}`);
  assert.ok(hunter(60).creditsPerMin >= band.lo * 3, `hunter@60 ${hunter(60).creditsPerMin}`);
  assert.ok(hunter(90).creditsPerMin >= band.lo * 3, `hunter@90 ${hunter(90).creditsPerMin}`);
  assert.ok(hunter(90).creditsPerMin > report.cells.prospector[90].creditsPerMin,
    'a bounty hunter out-earns a prospector at 90 minutes');
  assert.ok(hunter(90).creditsPerMin < report.cells.hauler[90].creditsPerMin,
    'the hauler stays the high-throughput career');

  // The luckiest held-out seed is the binding constraint on how large the premium can be: every
  // held-out hunter seed must also live inside the declared band.
  for (const row of report.multiSeed.hunter) {
    assert.ok(row.creditsPerMin >= band.lo && row.creditsPerMin <= band.hi,
      `hunter seed ${row.seed.toString(16)} ${row.creditsPerMin} outside ${band.lo}..${band.hi}`);
  }

  // Head money is bounty-only: the other two careers keep their own cells inside their own bands.
  for (const m of [30, 60, 90]) {
    const prospector = report.cells.prospector[m];
    assert.ok(prospector.creditsPerMin >= CAREER_BANDS.prospector.lo
      && prospector.creditsPerMin <= CAREER_BANDS.prospector.hi, `prospector@${m} ${prospector.creditsPerMin}`);
  }
});

test('research faucet: a 90-minute miner reaches Focused Extraction (6 RP) - beat 0 settles on the plain mine-and-dock route (ledger D266)', () => {
  const report = runGateOnce().json;
  const prospector90 = report.cells.prospector[90];
  const focusedCost = (TECH_NODES.find((n) => n.id === 'tech_focused_extraction').cost || {}).rp || 0;
  assert.equal(focusedCost, 6, 'Focused Extraction RP bar');
  assert.ok(prospector90.researchPoints >= focusedCost,
    `prospector RP at 90m ${prospector90.researchPoints} < ${focusedCost}`);
});

test('research faucet: the prospector buys the entry node first, then a settled quota pays RP', () => {
  blockNondeterminism();
  try {
    const receipt = runCareerStrategy('prospector', {
      horizonMin: 30, seed: SEED_SETS.prospector[0], forceDeathAtLoop: 10,
    });
    const unlock = receipt.authorityReceipts.find((a) => a.kind === 'tech_unlock');
    const accept = receipt.authorityReceipts.find((a) => a.kind === 'mission_accept');
    const done = receipt.authorityReceipts.find((a) => a.kind === 'mission_complete');
    assert.equal(unlock && unlock.techId, 'tech_industrial_mining');
    assert.ok(accept && accept.type === 'mining_quota', 'a mining quota is taken through the board');
    assert.ok(done && done.type === 'mining_quota', 'the quota settles through missions');
    assert.ok(unlock.atS <= accept.atS, 'the entry node is owned before the first quota is taken');
    assert.ok(receipt.researchedNodes.includes('tech_industrial_mining'));
    assert.ok(receipt.researchPoints >= 2, 'the settled quota paid at least the tier-0 base');
    assert.ok(receipt.creditsPerMin >= CAREER_BANDS.prospector.lo && receipt.creditsPerMin <= CAREER_BANDS.prospector.hi);
    assert.equal(receipt.equipment.beamM.acquired, false, 'Beam M stays research-gated');
  } finally {
    restoreNondeterminism();
  }
});
