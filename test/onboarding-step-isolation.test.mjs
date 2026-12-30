// One broken lesson must not freeze the first hour: every step of the tutorial tick fails alone,
// says which step it was, and the beats and the objective marker carry on.
import test from 'node:test';
import assert from 'node:assert/strict';

import { onboarding } from '../src/systems/onboarding.js';

const STEPS = ['_teachFirstHostile', '_speakCombatStickHint', '_noteBoostEdge', '_offerStoreSentence',
  '_teachFieldEscapes', '_teachCadencePump', '_teachReleaseWindow', '_tickShelfVerbs', '_tickFitFelt',
  '_drainHintQueue', '_tryAdvanceBeat', '_resolveProximityDone', '_tickDockApproachCorrection',
  '_resolveOpeningSwing', '_resolveRaidDone', '_tickSwingClinic', '_tickPowerSituations',
  '_setObjectiveWaypoint', '_syncPanelOwnership'];

function tickWithBroken(broken) {
  const owner = Object.create(onboarding);
  const ran = [];
  owner._accum = 0;
  for (const name of STEPS) {
    owner[name] = () => {
      if (name === broken) throw new Error('broken lesson');
      ran.push(name);
    };
  }
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.map(String).join(' '));
  try {
    owner.update(0.25, { tick: 1, mode: 'flight', onboarding: { active: true, finished: false } });
  } finally { console.warn = warn; }
  return { ran, warnings };
}

test('a throwing step is named once and every other step still runs, in order', () => {
  for (const broken of STEPS) {
    const { ran, warnings } = tickWithBroken(broken);
    assert.deepEqual(ran, STEPS.filter((name) => name !== broken), `${broken} stops nothing else`);
    assert.equal(warnings.length, 1, `${broken} is reported once`);
    assert.match(warnings[0], new RegExp(broken));
  }
});

test('past the rail, a broken lesson still leaves the owned-goods read running', () => {
  const owner = Object.create(onboarding);
  let scans = 0;
  for (const name of STEPS) owner[name] = () => {};
  owner._teachFieldEscapes = () => { throw new Error('broken lesson'); };
  owner._scanOwnedGoods = () => { scans++; };
  owner._accum = 0;
  owner._ownedScanAt = 0;
  const warn = console.warn;
  console.warn = () => {};
  try { owner.update(0.25, { tick: 15, mode: 'flight', onboarding: { active: false, finished: true } }); } finally { console.warn = warn; }
  assert.equal(scans, 1);
});
