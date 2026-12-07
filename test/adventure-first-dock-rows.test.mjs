// FH1-WALK-ADVENTURE rows 6, 8 and 9 (owner calls, 2026-12-07).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { missionDockAttention } from '../src/missions/missionAttention.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';
import { STARTER_WORK_SITES } from '../src/missions/starterWorkday.js';

function stateWith(mission) {
  return { missions: { active: [mission], boards: {} }, ui: { trackedMissionId: mission.id },
    player: { cargo: { items: {} } } };
}
const coldStart = () => ({ id: 'm_1', status: 'active', type: 'salvage_retrieval', title: 'Bring back the 47-A sample',
  storyTag: CONTRACT_47A_B0_TAG, stationId: 'station_helios', destStationId: 'station_helios',
  params: { contractId: '47-A', sampleRecovered: false, cmdtyId: 'cmdty_47a_assay_sample', qty: 1 } });

test('row 6: the installed cold-start 47-A is not a missing-cargo turn-in before the sample is recovered', () => {
  const attention = missionDockAttention(stateWith(coldStart()), 'station_helios');
  assert.ok(!attention || (attention.badge !== '!' && !/missing|reserved|required cargo/i.test(attention.reason) && attention.autoOpen !== true),
    'the Jobs door never calls the never-asked 47-A a stuck turn-in: ' + JSON.stringify(attention));
  const recovered = coldStart();
  recovered.params.sampleRecovered = true;
  const held = stateWith(recovered);
  held.player.cargo.items.cmdty_47a_assay_sample = 1;
  const after = missionDockAttention(held, 'station_helios');
  assert.ok(after && after.kind === 'turn_in' && after.focusMissionId === 'm_1', 'with the sample aboard the 47-A is a turn-in again: ' + JSON.stringify(after));
});

test('row 8: every starter work site carries a short one-line HUD reason beside its authored brief', () => {
  for (const [jobId, sites] of Object.entries(STARTER_WORK_SITES)) {
    for (const site of sites) {
      assert.ok(site.line && site.line.length <= 56, `${jobId}: ${site.label} has a short line`);
      assert.ok(site.line.length < site.brief.length, 'the line is shorter than the dossier brief');
    }
  }
});

test('row 9: the claimed-salvage beat resolves as declined after 12 s of not taking it, not 120 s', async () => {
  const { BEATS, onboarding } = await import('../src/systems/onboarding.js');
  const beatIndex = BEATS.findIndex((b) => b.key === 'claimed');
  const state = { simTime: 100, playerId: 1, entities: new Map(),
    onboarding: { active: true, finished: false, currentBeat: beatIndex,
      claimed: { active: true, resolved: false, taken: false, wantedFired: false, enteredAt: 100, ids: { pickups: [] } } } };
  const owner = Object.create(onboarding);
  owner.state = state;
  const outcomes = [];
  owner._finishClaimed = (how) => { outcomes.push(how); state.onboarding.claimed.resolved = true; };
  state.simTime = 111; owner._tickClaimed();
  assert.deepEqual(outcomes, [], 'still inside the 12 s window');
  state.simTime = 112.1; owner._tickClaimed();
  assert.deepEqual(outcomes, ['declined'], 'the rail moves on after 12 s');
});
