import assert from 'node:assert/strict';
import test from 'node:test';

import { playerWreckOffer, WRECK_REEL_WU } from '../src/data/wreckMissions.js';
import { missionStoryOps } from '../src/systems/missionStoryOps.js';

const marker = { sectorId: 'sector_helios_prime', pos: { x: 120, z: 40 } };
const receipt = { stationId: 'station_helios', costCr: 500, wreckStakeCr: 150 };

test('the pod recovery offer distinguishes the paid fee from the available refund', () => {
  const offer = playerWreckOffer(marker, receipt, null);
  assert.equal(offer.type, 'wreck_recovery');
  assert.equal(offer.title, 'Recover your pod');
  assert.match(offer.brief, /500 cr recovery fee\./);
  assert.match(offer.brief, /150 cr refund\./);
  assert.equal(offer.summary, offer.brief);
  // Time and money are untouched by the wording.
  assert.equal(offer.reward_cr, 150);
  assert.equal(offer.duration_s, 180);
  assert.equal(offer.collateral_cr, 0);
  assert.ok(offer.brief.includes(`${WRECK_REEL_WU} m`) && offer.brief.includes('3 min'));
  assert.deepEqual({ x: offer.params.wreckPos.x, z: offer.params.wreckPos.z }, { x: 120, z: 40 });
  assert.equal(offer.params.priorMissionId, null);
  assert.deepEqual(Object.keys(offer.params), ['wreckPos', 'priorMissionId']);
});

test('a receipt without a paid fee states the stake alone and invents no total', () => {
  const none = playerWreckOffer(marker, { ...receipt, costCr: undefined }, null);
  assert.doesNotMatch(none.brief, /500/);
  assert.match(none.brief, /150 cr refund\./);
  assert.equal('recoveryFeeCr' in none.params, false);
  // A fee smaller than the stake cannot be the fee the stake came from: not shown.
  const odd = playerWreckOffer(marker, { ...receipt, costCr: 100 }, null);
  assert.doesNotMatch(odd.brief, /100 cr/);
});

test('a zero stake makes no claim (existing guard)', () => {
  const active = [];
  const self = { state: { missions: { active }, ui: {} } };
  missionStoryOps._beginWreckRecovery.call(self, { ...receipt, wreckStakeCr: 0 }, marker);
  assert.deepEqual(active, []);
});

// _finishWreckRace only settles and emits, so a stub owner is enough to read the popup.
function finish(params, reward_cr, reason) {
  const emitted = [];
  const m = { id: 'm_1', type: 'wreck_recovery', reward_cr,
    params: { wreckPos: marker.pos, priorMissionId: null, ...params } };
  const self = {
    state: { ui: {} },
    _failMission() {}, _completeMission() {},
    trackMission() { assert.fail('no prior mission to resume'); },
    bus: { emit: (name, payload) => emitted.push({ name, payload }) },
  };
  missionStoryOps._finishWreckRace.call(self, m, 0, reason);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].name, 'comms:popup');
  assert.equal(emitted[0].payload.id, 'wreck_claim');
  return emitted[0].payload.text;
}

test('the outcome reports a refund or missed opportunity without a second charge', () => {
  assert.equal(finish({}, 150), 'Pod recovered. 150 cr of your recovery fee refunded.');
  for (const reason of ['wreck_expired', 'salvor_claimed', 'wreck_lost']) {
    assert.match(finish({}, 150, reason), /missed the 150 cr refund\. No extra charge\./);
  }
});
