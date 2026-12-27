// SWARM B5 — the late reserve: from wave 25 a non-Hive, non-champion wave holds one
// small late-band specialist group back out of the wave's OWN mite share and drops it
// mid-wave through the ordinary gate ring — the Hive's sac axis in miniature, for every
// other room. The population law is untouched (immediate + held = the authored total),
// the Hive is untouched (sacMode wins the reserve lane), and the drop speaks the held
// family's authored telegraph line so it never arrives silent.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import {
  SWARM_BROOD_FAMILIES,
  SWARM_BROOD_MAX,
  swarmBroodPopulation,
} from '../src/data/swarmBrood.js';
import {
  SWARM_BROOD_LATE_FAMILIES,
  SWARM_BROOD_RESERVE_DELAY_S,
  SWARM_BROOD_RESERVE_FROM_WAVE,
  SWARM_BROOD_RESERVE_MAX,
  swarmBroodLateFamily,
  swarmBroodLateReserve,
} from '../src/data/swarmBroodLate.js';
import { isSwarmBossWave } from '../src/data/swarmMode.js';
const DT = 1 / 60;
const SEED = 4242;

function step(h, ticks) {
  for (let i = 0; i < ticks; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    h.engine.step(h.state);
  }
}

function familyIndex(id) {
  const i = SWARM_BROOD_FAMILIES.findIndex((f) => f.id === id);
  if (i >= 0) return i;
  const j = SWARM_BROOD_LATE_FAMILIES.findIndex((f) => f.id === id);
  return j < 0 ? -1 : SWARM_BROOD_FAMILIES.length + j;
}

function countFamily(engine, famIdx) {
  let n = 0;
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i] && engine.census().body.family[i] === famIdx) n += 1;
  }
  return n;
}

/** Every body the wave is still owed: live + deferred + every held reserve lane. */
function budget(engine) {
  return engine.census().alive
    + engine.view.pendingCount
    + engine.census().hive.sacBudget
    + engine.census().splitter.reserve
    + engine.census().mother.reserve
    + engine.census().reserve.left;
}

// (a) The band law: below the gate, on champion waves, and in the Hive the picker is
// silent — and it never spends the stream for a wave it rejects.
test('the picker gates on band, champion and eligibility law', () => {
  // C01-03: the reserve band keeps on through the deep water — pre-band and champion rows
  // stay silent, deep non-champion rounds hold their drop.
  for (const w of [1, 20, SWARM_BROOD_RESERVE_FROM_WAVE - 1]) {
    assert.equal(swarmBroodLateReserve(w, () => 0.5), null, `wave ${w} keeps no reserve`);
  }
  for (const w of [25, 30, 40, 70, 80]) {
    assert.ok(isSwarmBossWave(w));
    assert.equal(swarmBroodLateReserve(w, () => 0.5), null, `champion wave ${w} keeps no reserve`);
  }
  // 341f9e9e1f: past round 30 a boss walks every fifth round, so 55 is a champion row now
  // (null above) and the deep-reserve samples sit on ordinary rounds either side of it.
  for (const w of [31, 37, 56]) {
    const deep = swarmBroodLateReserve(w, () => 0.9);
    assert.ok(deep, `wave ${w} holds a deep reserve`);
    const fam = swarmBroodLateFamily(deep.familyId);
    assert.ok(fam && fam.fromWave <= w, `${deep.familyId} not unlocked at wave ${w}`);
  }
  for (const w of [26, 27, 28, 29]) {
    const pick = swarmBroodLateReserve(w, () => 0.9);
    assert.ok(pick, `wave ${w} holds a reserve`);
    const fam = swarmBroodLateFamily(pick.familyId);
    assert.ok(fam && fam.fromWave <= w, `${pick.familyId} not unlocked at wave ${w}`);
    assert.ok(!fam.births && !fam.splits, `${fam.id} owns a hold-back already`);
    assert.ok(pick.count >= 1 && pick.count <= Math.min(SWARM_BROOD_RESERVE_MAX, fam.cohort || SWARM_BROOD_RESERVE_MAX),
      `wave ${w} reserve size ${pick.count} outside the authored band`);
  }
  // Deterministic: same stream position, same pick.
  const rngA = () => 0.314;
  assert.deepEqual(swarmBroodLateReserve(29, rngA), swarmBroodLateReserve(29, rngA));
});
