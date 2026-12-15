import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { FMT, slotCardFromEnvelopeData } from '../src/save/slotCard.js';

import { playerFacingContractTitle } from '../src/ui/sim/missionRecap.js';
import { playerFacingObjectiveSummary } from '../src/ui/objectiveSummary.js';
import { pauseStatusLines } from '../src/ui/screens/pause.js';
import { slotObjectiveSummary } from '../src/ui/screens/saveLoad.js';

test('Pause names the 47-A job, not the filing title', () => {
  const mission = {
    id: 'mission-47a',
    title: 'Contract 47-A: Mass Variance Sample',
    type: 'salvage_retrieval',
    status: 'active',
    storyTag: 'campaign47a:b0:recovery',
    objectiveProgress: 0,
    objectiveTarget: 1,
    params: { contractId: '47-A', sampleRecovered: false },
  };
  const lines = pauseStatusLines({
    run: null,
    missions: { active: [mission] },
    ui: { trackedMissionId: 'mission-47a' },
    simTime: 30,
  });
  assert.match(lines.objective, /TRACKED · Bring back the 47-A sample/);
  assert.doesNotMatch(lines.objective, /Mass Variance Sample/);
  assert.equal(playerFacingContractTitle({ ...mission, params: { ...mission.params, sampleRecovered: true } }),
    'Bring back the 47-A sample');
});

test('Load rewrites a saved filing title to the job the player is flying', () => {
  assert.equal(playerFacingObjectiveSummary('Mission: Contract 47-A: Mass Variance Sample'),
    'Mission: Bring back the 47-A sample');
  assert.equal(slotObjectiveSummary({ objectiveSummary: 'Mission: Contract 47-A: Mass Variance Sample' }),
    'Mission: Bring back the 47-A sample');
  assert.equal(playerFacingObjectiveSummary('Mission: Contract 47-A: Mass Variance Sample', { params: { sampleRecovered: true } }),
    'Mission: Bring back the 47-A sample');
  assert.equal(slotObjectiveSummary({ objectiveSummary: 'Mission: Contract 47-A: Mass Variance Sample', sampleRecovered: true }),
    'Mission: Bring back the 47-A sample');
  assert.equal(playerFacingObjectiveSummary('Mission: Bring back the 47-A sample'),
    'Mission: Bring back the 47-A sample');
  assert.equal(slotObjectiveSummary({ objectiveSummary: 'Mission: Bring back the 47-A sample' }),
    'Mission: Bring back the 47-A sample');
});

test('saved cards, Load and the live mission reader use the same job title', () => {
  for (const [identity, expected] of [
    [{ title: 'Contract 47-A: Mass Variance Sample' }, 'Bring back the 47-A sample'],
    [{ storyTag: 'campaign47a:b0:recovery' }, 'Bring back the 47-A sample'],
    [{ params: { contractId: '47-A', sampleRecovered: true } }, 'Bring back the 47-A sample'],
    [{ title: 'Cut iron for the dock repairs' }, 'Cut iron for the dock repairs'],
    [{ type: 'salvage_retrieval' }, 'Salvage Retrieval'],
  ]) {
    const mission = { ...identity, status: 'active' };
    const card = slotCardFromEnvelopeData('2', {
      fmt: FMT, version: CURRENT_VERSION, data: { missions: { active: [mission] } },
    });
    assert.equal(playerFacingContractTitle(mission), expected);
    assert.equal(card.objectiveSummary, 'Mission: ' + expected);
    assert.equal(slotObjectiveSummary(card), card.objectiveSummary);
  }
});
