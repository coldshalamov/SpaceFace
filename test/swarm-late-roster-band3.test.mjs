// THIRD-BAND — the wave-56+ plateau's second leg. The deep band's clock stops at 55 and
// nothing new answers until the wrapped champions at 140. Three more families keep the
// band's own law — flag recipes the engine already runs, folded out of the mite share on
// the same 6-8 wave cadence — each a problem the roster does not already pose:
//   * mirebulb (w61): hazard+slowRadius + primeRange/primeS + burst — the brake IS the bomb.
//   * clutchstone (w67): massOnly + splits — an egg only mass can hatch.
//   * poxsac (w75): blastOnly + births — a mother only a blast can stop.
// The engine's only new work: the split and mother hold-backs fund by FLAG, not by id,
// so these families reuse the same budget law instead of growing new machinery.
//
// C01-01: the course ends at wave 30 — all three debut gates (w61/67/75) are unreachable,
// so nothing in this band fields inside a run. The tests pin the honest validator flags
// and the in-course reserve law the waves a run can reach still hold.
import test from 'node:test';
import assert from 'node:assert/strict';

import { mulberry32 } from '../src/core/rng.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import {
  SWARM_BROOD_FAMILIES,
  SWARM_BROOD_MAX,
  SWARM_BROOD_MIN,
  swarmBroodIssues,
  swarmBroodNewcomerFor,
  swarmBroodPlan,
  swarmBroodPopulation,
} from '../src/data/swarmBrood.js';
import {
  SWARM_BROOD_LATE_FAMILIES,
  foldBroodLatePlan,
  swarmBroodLateFamily,
  swarmBroodLateIssues,
  swarmBroodLateReserve,
} from '../src/data/swarmBroodLate.js';
import {
  isSwarmBossWave,
  swarmNewcomerFor,
} from '../src/data/swarmMode.js';

const SEED = 4242;
const DT = 1 / 60;

const BAND3 = [
  { id: 'mirebulb', fromWave: 61, cohort: 4 },
  { id: 'clutchstone', fromWave: 67, cohort: 3 },
  { id: 'poxsac', fromWave: 75, cohort: 1 },
];
const BAND3_IDS = new Set(BAND3.map((b) => b.id));
// Every late gate before this band — pinned so the first two bands can never quietly drift.
const EARLIER_LATE = [
  { id: 'burrower', fromWave: 19 },
  { id: 'splitter', fromWave: 21 },
  { id: 'brood_mother', fromWave: 23 },
  { id: 'remora', fromWave: 31 },
  { id: 'gloomcap', fromWave: 37 },
  { id: 'ashwisp', fromWave: 43 },
  { id: 'keelback', fromWave: 49 },
  { id: 'undertow', fromWave: 55 },
];

function broodFold(wave, seed = 4242) {
  return foldBroodLatePlan(swarmBroodPlan(wave, mulberry32(seed + wave)), wave);
}

function step(h, ticks) {
  for (let i = 0; i < ticks; i++) {
    h.state.simTime += DT;
    h.state.tick = (h.state.tick || 0) + 1;
    h.engine.step(h.state);
  }
}

function slotOf(engine, familyId) {
  const idx = engine.census().body.liveFamilyId.indexOf(familyId);
  if (idx < 0) return -1;
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i] && engine.census().body.family[i] === idx) return i;
  }
  return -1;
}

function countFamily(engine, familyId) {
  const idx = engine.census().body.liveFamilyId.indexOf(familyId);
  if (idx < 0) return 0;
  let n = 0;
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i] && engine.census().body.family[i] === idx) n += 1;
  }
  return n;
}

function telegraphs(h, familyId) {
  return h.emitted.filter((e) => e.event === 'swarm:broodTelegraph'
    && e.payload.familyId === familyId);
}

/** Every body the wave is still owed: live + deferred + every held reserve lane. */
function budget(engine) {
  return engine.census().alive
    + engine.view.pendingCount
    + engine.census().hive.sacBudget
    + engine.census().splitter.reserve
    + engine.census().mother.reserve
    + engine.census().machine.reserve
    + engine.census().reserve.left;
}

/**
 * Move the subject far away, then kill every other live cell — isolation without chains.
 * Two kill causes cover the kill-gates: 'explosive' answers blastOnly cells (and ordinary
 * ones), 'terrain' answers the massOnly shells the blast pings off.
 */
function isolate(h, keep) {
  h.engine.census().body.px[keep] = 5000;
  h.engine.census().body.pz[keep] = 0;
  for (let k = 0; k < SWARM_BROOD_MAX; k++) {
    if (!h.engine.census().body.alive[k] || k === keep) continue;
    h.engine._killDirectForTest(k, 'explosive');
    if (h.engine.census().body.alive[k]) h.engine._killDirectForTest(k, 'terrain');
  }
}

// --- the tables stay honest and the clock keeps its cadence ------------------------------

test('the tables stay honest: base, late and the ten-clock all clean', () => {
  assert.deepEqual(swarmBroodIssues(), []);
  // C01-03: the strain debuts sit on real deep-course rows — the late table is clean.
  assert.deepEqual(swarmBroodLateIssues(), []);
  for (const band of BAND3) {
    const fam = swarmBroodLateFamily(band.id);
    assert.ok(fam, `${band.id} is not in the late table`);
    assert.equal(fam.fromWave, band.fromWave, `${band.id} gate moved`);
    assert.equal(swarmNewcomerFor(band.fromWave), null,
      `wave ${band.fromWave} shares its slam with a ship debut — the brood card must show`);
  }
  // The band's own cadence: at least 6 and at most 8 waves between consecutive gates,
  // measured from the deep band's last gate (undertow, 55).
  const gates = [55, ...BAND3.map((b) => b.fromWave)];
  for (let i = 1; i < gates.length; i++) {
    const gap = gates[i] - gates[i - 1];
    assert.ok(gap >= 6 && gap <= 8, `gate spacing ${gates[i - 1]}->${gates[i]} is ${gap}, outside 6-8`);
  }
});

// --- (a) each family debuts at its fromWave, with the folded-roster card ------------------

test('each third-band family resolves its debut through the folded roster', () => {
  for (const band of BAND3) {
    const newcomer = swarmBroodNewcomerFor(band.fromWave);
    assert.ok(newcomer, `wave ${band.fromWave} resolves no brood newcomer`);
    assert.equal(newcomer.id, band.id,
      `wave ${band.fromWave} names ${newcomer && newcomer.id}, not ${band.id}`);
    const before = swarmBroodNewcomerFor(band.fromWave - 1);
    assert.ok(before == null || before.id !== band.id, `${band.id} arrives before its gate`);
  }
});

test('each debut wave deals the brood slam card with the authored counter', () => {
  for (const band of BAND3) {
    const state = createGameState(SEED);
    const raw = createBus();
    const emitted = [];
    const bus = {
      on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
      emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
    };
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: SEED });
    state.run.phase = 'active';
    state.run.wave = band.fromWave;
    state.simTime = 0;
    swarmJuice.init({ state, bus, helpers: {} });
    bus.emit('run:wavePlanned', { wave: band.fromWave, plan: {} });
    swarmJuice.destroy();
    const slams = emitted.filter((e) => e.event === 'swarm:roundSlam');
    assert.equal(slams.length, 1, `wave ${band.fromWave} dealt no slam`);
    const card = slams[0].payload.newcomer;
    const fam = swarmBroodLateFamily(band.id);
    assert.ok(card, `wave ${band.fromWave} debut card missing — ship lane should be quiet`);
    assert.equal(card.enemyId, band.id);
    assert.equal(card.name, fam.name);
    assert.equal(card.counter, fam.counter, `${band.id} counter line did not ride the card verbatim`);
    assert.equal(card.brood, true, 'the brood lane marks its own card');
    // 341f9e9e1f put a champion on every fifth round, so a gate may share one (75 does): the
    // slam then deals the champion's card and the debut card together.
    assert.equal(!!slams[0].payload.boss, isSwarmBossWave(band.fromWave), `wave ${band.fromWave} champion card`);
  }
});

// --- fold law: present at the gate, absent before it, earlier bands unchanged -------------

test('each third-band family folds into the cohort at its authored wave — and stays', () => {
  for (const band of BAND3) {
    assert.ok(!broodFold(band.fromWave - 1).some((p) => p.id === band.id),
      `${band.id} fields before wave ${band.fromWave}`);
    for (const w of [band.fromWave, band.fromWave + 2]) {
      const row = broodFold(w).find((p) => p.id === band.id);
      assert.ok(row, `wave ${w} plans no ${band.id}`);
      assert.ok(row.count >= 1 && row.count <= band.cohort,
        `wave ${w} ${band.id} count ${row.count} outside its cohort`);
    }
  }
});

test('no third-band id reaches any wave below the band — earlier bands unchanged', () => {
  for (let w = 1; w <= 60; w++) {
    for (const part of broodFold(w)) {
      assert.ok(!BAND3_IDS.has(part.id), `wave ${w} folds ${part.id} before the band`);
    }
  }
  // Waves between the new gates only carry families already unlocked: a wave-66 room has
  // mirebulb but no clutchstone, and the wave-55 plateau crest is untouched.
  assert.ok(broodFold(66).some((p) => p.id === 'mirebulb'));
  assert.ok(!broodFold(66).some((p) => p.id === 'clutchstone'));
  assert.ok(!broodFold(74).some((p) => p.id === 'poxsac'));
  for (const gate of EARLIER_LATE) {
    assert.ok(broodFold(gate.fromWave).some((p) => p.id === gate.id),
      `wave ${gate.fromWave} no longer folds ${gate.id}`);
  }
});

// --- (b) every authored flag is honored by the runtime — no dead spec ----------------------

// --- (c) population conservation across every held lane -----------------------------------

// --- the reserve picker: eligibility by flag, determinism --------------------------------

test('the late reserve takes burrower but never a hold-back owner', () => {
  // Versioned for C01-01: the course ends at round 30, so the deep probes (75/76) collapse
  // onto the champion row — the reserve law survives on the last ordinary rounds. Wave 25
  // is a champion round and keeps no reserve; waves 26–29 keep one, and the only family
  // eligible inside the course is the burrower (remora opens at 31, past the finish).
  assert.equal(swarmBroodLateReserve(25, () => 0.9), null, 'a champion round keeps no reserve');
  const pick = swarmBroodLateReserve(29, () => 0.9);
  assert.ok(pick, 'wave 29 keeps a reserve');
  assert.equal(pick.familyId, 'burrower', 'the newest eligible family never joins the draw');
  assert.ok(pick.count >= 1 && pick.count <= swarmBroodLateFamily('burrower').cohort);
  // Sweep the whole draw: the picker can never land on a splits or births family —
  // their unbudgeted children would grow the plan.
  const eligibleSeen = new Set();
  for (let d = 0; d < 1000; d++) {
    const p = swarmBroodLateReserve(29, () => d / 1000);
    assert.ok(p);
    eligibleSeen.add(p.familyId);
    const fam = swarmBroodLateFamily(p.familyId);
    assert.ok(!fam.births && !fam.splits, `${p.familyId} owns a hold-back and must stay out`);
    assert.ok(fam.fromWave <= 29, `${p.familyId} picked before its gate`);
  }
  assert.ok(eligibleSeen.has('burrower'), 'the sweep never drew the burrower');
  assert.ok(!eligibleSeen.has('splitter') && !eligibleSeen.has('brood_mother'));
  // Deterministic: the same (seed, wave) always picks the same group.
  assert.deepEqual(swarmBroodLateReserve(28, () => 0.314), swarmBroodLateReserve(28, () => 0.314));
});

// --- determinism: identical seeds reproduce the fold byte-for-byte -------------------------
