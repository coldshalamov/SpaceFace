// ui-bench fixture: the price history a docked Market reads.
// The sim lane answers the screen's marketHistory request with marketHistoryFor (the economy's own
// closed-form backfill), so a docked player always has a trace. The bench has no lane: without this
// seed every listing has no samples and the exchange photographs a state no player docks on.
import { marketHistoryFor } from '../src/economy/marketModel.js';

export function seedMarketHistoryShot(state, on = true) {
  const sid = (state.ui && state.ui.dockedStationId) || 'station_helios';
  const market = state.economy && state.economy.markets && state.economy.markets[sid];
  if (!market) return 0;
  let seeded = 0;
  for (const [cid, entry] of Object.entries(market)) {
    if (!entry || typeof entry !== 'object') continue;
    if (!on) { delete entry.history; continue; }
    const history = marketHistoryFor(state, sid, cid);
    if (Array.isArray(history) && history.length) { entry.history = history; seeded += 1; }
  }
  return seeded;
}
