// SHIFT-47: a settled receipt stamps the last known destination names, so the
// archive still names the place after the static catalog entry is gone. Goes
// through the live producers: missionReceiptFor (settle writer) -> rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { missionReceiptFor } from '../src/systems/missions.js';
import { normalizeMissionReceipts } from '../src/systems/missionShared.js';
import { missionReceiptRows } from '../src/ui/screens/missionLog.js';
import { STATION_INFO, SECTOR_BY_ID } from '../src/ui/sim/missionRecap.js';

const baseMission = {
  id: 'inf47_run', type: 'bulk_trade', title: 'Tethys Food Run',
  factionId: 'faction_scn', stationId: 'station_helios',
  destStationId: 'station_tethys', destSectorId: 'sector_tethys_junction',
  reward_cr: 1200, collateral_cr: 300, riskTier: 2, params: {},
};
const rowFor = (receipt) => missionReceiptRows({ missions: { receipts: [receipt] } }, 1)[0];

test('SHIFT-47: settle stamps the destination names and the archive uses them after the catalog entry is gone', () => {
  const receipt = missionReceiptFor(baseMission, 'completed', null, { at_s: 220 });
  assert.equal(receipt.destStationName, STATION_INFO.get('station_tethys').name);
  assert.equal(receipt.destSectorName, SECTOR_BY_ID.get('sector_tethys_junction').name);

  // The save loader's one receipt normalizer carries the stamped names through.
  const restored = normalizeMissionReceipts([receipt])[0];
  assert.equal(restored.destStationName, receipt.destStationName);
  assert.equal(restored.destSectorName, receipt.destSectorName);

  const gone = { ...restored, destStationId: 'station_inf47_gone', destSectorId: 'sector_inf47_gone' };
  const row = rowFor(gone);
  assert.ok(row.meta.includes(receipt.destStationName), `archived meta names the last known place: ${row.meta}`);
  assert.doesNotMatch(row.meta, /inf47_gone/, `no raw id leaks into the archive: ${row.meta}`);
});

test('SHIFT-47: an old receipt without stamped names keeps today\'s blank fallback', () => {
  const receipt = missionReceiptFor(baseMission, 'completed', null, { at_s: 220 });
  const legacy = { ...receipt };
  delete legacy.destStationName;
  delete legacy.destSectorName;
  const gone = { ...legacy, destStationId: 'station_inf47_gone', destSectorId: 'sector_inf47_gone' };
  const row = rowFor(gone);
  assert.doesNotMatch(row.meta, /Tethys/, row.meta);
  assert.doesNotMatch(row.meta, /inf47_gone/, row.meta);
});

test('SHIFT-47: a sector-only destination stamps the sector name and no field appears when nothing resolves', () => {
  const sectorOnly = missionReceiptFor({
    ...baseMission, id: 'inf47_sector', destStationId: null, destSectorId: 'sector_helios_prime',
  }, 'expired', 'deadline', { at_s: 260 });
  assert.equal(sectorOnly.destStationName, undefined);
  assert.equal(sectorOnly.destSectorName, SECTOR_BY_ID.get('sector_helios_prime').name);
  const gone = rowFor({ ...sectorOnly, destSectorId: 'sector_inf47_gone' });
  assert.ok(gone.meta.includes(sectorOnly.destSectorName), gone.meta);
  assert.doesNotMatch(gone.meta, /inf47_gone/, gone.meta);

  const unresolved = missionReceiptFor({
    ...baseMission, id: 'inf47_none', destStationId: 'station_inf47_gone', destSectorId: 'sector_inf47_gone',
  }, 'failed', 'abandoned', { at_s: 300 });
  assert.equal('destStationName' in unresolved, false);
  assert.equal('destSectorName' in unresolved, false);
});
