import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptedMissionDossierHtml,
  contractTimeLabel,
  contractTimeLimitSeconds,
  missionDossierHtml,
} from '../src/ui/station/screens/contracts.js';

test('contract time rows read the offer deadline fields instead of calling timed work flexible', () => {
  assert.equal(contractTimeLimitSeconds({ duration_s: 1200 }), 1200);
  assert.equal(contractTimeLabel({ duration_s: 1200 }), '20 min');
  assert.equal(contractTimeLabel({ duration_s: 900 }), '15 min');
  assert.equal(contractTimeLabel({ time_limit_s: 900 }), 'Flexible');
  assert.equal(contractTimeLabel({}), 'Flexible');
  assert.equal(contractTimeLabel({ timeLabel: 'Window left', time_limit_s: 900 }), 'Window left');
});

test('an accepted contract instance keeps its original clock from accepted-at to deadline', () => {
  assert.equal(contractTimeLimitSeconds({ acceptedAt_s: 100, deadline_s: 1300 }), 1200);
  assert.equal(contractTimeLabel({ acceptedAt_s: 100, deadline_s: 1300 }), '20 min');
});

test('the dossier prints the contract clock in its Time term', () => {
  const html = missionDossierHtml({
    id: 'offer_timed',
    type: 'cargo_delivery',
    title: 'Ice Volatiles for Ceres Refinery',
    reward_cr: 1000,
    duration_s: 1200,
    destStationId: 'station_ceres_refinery',
    destSectorId: 'sector_ceres',
    params: { commodityId: 'cmdty_volatiles', qty: 10 },
  }, {});
  assert.match(html, /Time/);
  assert.match(html, /20 min/);
  assert.equal(html.includes('Flexible'), false);
});

test('the Job taken receipt prints the same clock the sim enforces', () => {
  const html = acceptedMissionDossierHtml({ id: 'm_1', type: 'cargo_delivery', title: 'Ice Volatiles', reward_cr: 1000, acceptedAt_s: 100, deadline_s: 1300, destStationId: 'station_ceres_refinery', destSectorId: 'sector_ceres', params: { commodityId: 'cmdty_volatiles', qty: 10 } }, {});
  assert.match(html, /20 min/);
  assert.equal(html.includes('Flexible'), false);
});
