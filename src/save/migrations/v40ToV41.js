import { adoptLegacyGear } from '../../systems/stationGear.js';

// Existing Adventure pilots keep every ordinary part they have already paid
// for, even when it is in storage or fitted on a parked hull.
export function migrateV40ToV41(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  if (!data.player || typeof data.player !== 'object' || Array.isArray(data.player)) data.player = {};
  if (data.run?.kind === 'survival') data.player.gearCollection = [];
  else adoptLegacyGear(data.player);
}
