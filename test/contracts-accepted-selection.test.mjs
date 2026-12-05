import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptedMissionDossierHtml,
  contractSelectionIsLive,
} from '../src/ui/station/screens/contracts.js';

test('an accepted mission keeps the contract-board selection after it leaves the posted offers', () => {
  const posted = [{ id: 'offer_next' }];
  const active = [{ id: 'm_2', sourceOfferId: 'offer_taken', status: 'active' }];
  assert.equal(contractSelectionIsLive('offer_taken', posted, active), true);
  assert.equal(contractSelectionIsLive('m_2', posted, active), true);
  assert.equal(contractSelectionIsLive('offer_next', posted, active), true);
  assert.equal(contractSelectionIsLive('offer_missing', posted, active), false);
  assert.equal(contractSelectionIsLive(null, posted, active), false);
});

test('the accepted-contract receipt has the route and status but no fresh accept control', () => {
  const mission = {
    id: 'm_2',
    title: 'Ice Volatiles for Ceres Refinery',
    type: 'cargo_delivery',
    reward_cr: 1000,
    status: 'active',
    destStationId: 'station_ceres_refinery',
    destSectorId: 'sector_ceres',
    params: { commodityId: 'cmdty_volatiles', qty: 10 },
  };
  const html = acceptedMissionDossierHtml(mission, {}, { origin: 'Helios Station' });
  assert.match(html, /Job taken/);
  assert.match(html, /Active/);
  assert.match(html, /route marked on your chart/);
  assert.match(html, /1,000/);
  assert.equal(html.includes('data-accept'), false);
});
