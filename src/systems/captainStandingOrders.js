// Imported only by missions. Traffic owns remembered captains; missions owns history,
// ordinary board offers, acceptance, objective progress, payment, and standing-order cycles.
import { SECTORS } from '../data/sectors.js';
import { hash32 } from '../core/rng.js';
import { promotedPilotIdentity } from '../data/pilotCallsigns.js';
import { jsonClone } from '../core/jsonTree.js';
const STATIONS = new Map(SECTORS.flatMap(sector => (sector.stations || []).map(station => [station.id,
  { ...station, sectorId: sector.id, sector, factionId: station.factionId || sector.factionId }])));

/** Types that can earn a regular desk client. The three long-career types sit with the original seven. */
export const STANDING_CLIENT_TYPES = Object.freeze([
  'cargo_delivery', 'patrol_clear', 'bounty_hunt', 'mining_quota', 'recon_scan',
  'passenger_transport', 'escort', 'tow_recovery', 'bulk_trade', 'salvage_retrieval',
]);

/** Same-sector and neighbour berths, in catalog order. The relief run's first pick stays index 0. */
export function reliefDestinations(originId) {
  const origin = STATIONS.get(originId);
  if (!origin) return [];
  const neighbors = origin.sector?.neighbors || [];
  const out = [];
  for (const station of STATIONS.values()) {
    if (station.id === originId) continue;
    if (station.sectorId === origin.sectorId || neighbors.includes(station.sectorId)) out.push(station);
  }
  return out;
}

/**
 * One axis of the rescued captain's relief run. Cycle 0 and 1 stay food ×2 / 360 cr / first neighbour.
 * Cycle ≥3 changes exactly one axis from hash32(captainId, cycle).
 */
export function reliefOfferShape(captainId, cycle, originId) {
  return reliefRun(captainId, cycle, reliefDestinations(originId));
}

function reliefRun(captainId, cycle, destinations) {
  const base = {
    cmdtyId: 'cmdty_food',
    qty: 2,
    reward_cr: 360,
    dest: destinations[0] || null,
  };
  const n = Math.max(0, Math.floor(Number(cycle) || 0));
  if (n < 3 || !base.dest) return base;
  let axis = hash32(captainId, n) % 3;
  if (axis === 2 && destinations.length < 2) axis = 1;
  if (axis === 0) return { ...base, cmdtyId: 'cmdty_ice_water' };
  if (axis === 1) return { ...base, reward_cr: 480 };
  return { ...base, dest: destinations[1] };
}

/** Display name only. The desk id string stays `desk:<station>:<type>`. */
export function deskClientName(stationId, type) {
  return promotedPilotIdentity(hash32(stationId, type), `${stationId}:${type}`).name;
}

/** "N of 3" for a type that has started and has not pinned yet. Count 3 is the offer, not this line. */
export function standingOrderProgressLines(state, stationId) {
  if (!stationId) return [];
  const rows = state?.missions?.standingOrders;
  if (!Array.isArray(rows)) return [];
  const lines = [];
  for (const row of rows) {
    if (!row || row.stationId !== stationId) continue;
    const count = Number(row.count) || 0;
    if (count < 1 || count >= 3) continue;
    const label = String(row.type || 'contract').replaceAll('_', ' ');
    lines.push(`${count} of 3 ${label}`);
  }
  return lines;
}

export function normalizeStandingOrders(raw) {
  return Array.isArray(raw) ? raw.filter(row => row?.stationId && row?.type && row?.template)
    .slice(-24).map(row => ({ ...jsonClone(row), count: Math.max(0, Math.min(3, Number(row.count) || 0)),
      cycle: Math.max(0, Math.floor(Number(row.cycle) || 0)),
      seen: Array.isArray(row.seen) ? row.seen.map(String).slice(-8) : [] })) : [];
}

/** Relief cycles that earn the captain's gratuitous gift — the seed shape "a freighter you saved
 *  sends cargo later": the third completed run, then every fourth after. */
export function captainGratitudeDue(cycle) {
  const n = Math.max(0, Math.floor(Number(cycle) || 0));
  return n >= 3 && (n - 3) % 4 === 0;
}

/** Template fields copied from a completed contract into the standing row, in template key order. */
const STANDING_TEMPLATE_FIELDS = Object.freeze([
  'type', 'factionId', 'destStationId', 'destSectorId', 'params', 'reward_cr', 'collateral_cr',
  'riskTier', 'preloadedCargo', 'duration_s', 'time_limit_s', 'distance', 'minRep', 'economyTerms']);

export function noteStandingOrderCompletion(state, mission) {
  if (!mission?.stationId || !mission.type) return;
  if (mission.source === 'captainStandingOrder') {
    const captainId = mission.cause?.captainId;
    if (captainId) {
      const cycles = state.missions.captainOrderCycles || (state.missions.captainOrderCycles = {});
      const previous = cycles[captainId];
      const rec = { cycle: (previous?.cycle || 0) + 1, dueAtS: (state.simTime || 0) + 600,
        gratitude: previous?.gratitude || null };
      // The gift rides the run's own goods, waiting at the captain's home dock. A full hold
      // keeps it waiting; a stamp already paid stays paid.
      if (captainGratitudeDue(rec.cycle)) {
        rec.gratitude = { stationId: mission.stationId, cmdtyId: mission.params?.cmdtyId || 'cmdty_food',
          qty: 2, paid: false };
      }
      cycles[captainId] = rec;
      while (Object.keys(cycles).length > 24) delete cycles[Object.keys(cycles)[0]];
    }
    const row = state.missions.standingOrders?.find(item => item.id === mission.cause?.standingOrderId);
    if (row) row.cycle++;
    return;
  }
  if (mission.storyTag || (mission.source && mission.source !== 'economyContract')
    || !STANDING_CLIENT_TYPES.includes(mission.type)) return;
  const rows = state.missions.standingOrders || (state.missions.standingOrders = []);
  const id = `standing:${mission.stationId}:${mission.type}`;
  let row = rows.find(item => item.id === id);
  if (!row) { row = { id, stationId: mission.stationId, type: mission.type, count: 0, cycle: 0, seen: [], template: {} };
    rows.push(row); if (rows.length > 24) rows.shift(); }
  if (row.seen.includes(String(mission.id))) return;
  row.seen.push(String(mission.id)); row.seen = row.seen.slice(-8); row.count = Math.min(3, row.count + 1);
  const template = {};
  for (const key of STANDING_TEMPLATE_FIELDS) {
    const value = mission[key];
    if (value !== undefined) template[key] = jsonClone(value);
  }
  row.template = template;
}

/** Re-read only positively obsolete unaccepted work; bounded forgetting is not a death. */
export function captainStandingOfferPreflight(state, offer) {
  if (offer?.source !== 'captainStandingOrder' || offer.cause?.tag !== 'remembered_captain') return { ok: true };
  const captainId = offer.cause.captainId;
  if (!captainId) return { ok: true };
  const captain = state.traffic?.captainRoster?.find(row => row.id === captainId);
  if (captain?.alive === false) return { ok: false, reason: 'That captain can no longer receive relief work. Choose current work from the board.' };
  const cycle = state.missions?.captainOrderCycles?.[captainId]?.cycle;
  const prefix = `captain-order:${hash32(captainId).toString(36)}:`;
  const suffix = typeof offer.id === 'string' && offer.id.startsWith(prefix) ? offer.id.slice(prefix.length) : '';
  // Malformed, unknown and future cycles retain their saved terms; only an older native cycle is stale.
  if (Number.isSafeInteger(cycle) && /^(0|[1-9]\d*)$/.test(suffix)
    && Number.isSafeInteger(Number(suffix)) && Number(suffix) < cycle) {
    return { ok: false, reason: 'That captain has a newer relief run. Choose current work from the board.' };
  }
  return { ok: true };
}

export function syncCaptainStandingOrders(host, info, board) {
  const state = host.state;
  if (!board?.slots || !info?.id) return false;
  let changed = false;
  // Reconcile only unaccepted relief offers whose remembered cause is positively obsolete.
  // Roster eviction is bounded forgetting, not evidence of death; unknown rows stay intact.
  // Accepted contracts live in missions.active and retain their recorded terms.
  // One pass preflights each row once and counts the surviving standing rows for
  // admission below. The copy starts only at the first removal (a hole counts, as
  // filter skipped holes), so a no-removal sync keeps the
  // board's array identity; a removal sync replaces it once, in the same order.
  let standingCount = 0;
  let currentSlots = null;
  const slotCount = board.slots.length;
  for (let i = 0; i < slotCount; i++) {
    const offer = board.slots[i];
    const standing = offer?.source === 'captainStandingOrder';
    if (!(i in board.slots) || (standing && !captainStandingOfferPreflight(state, offer).ok)) {
      if (!currentSlots) currentSlots = board.slots.slice(0, i);
      continue;
    }
    if (standing) standingCount++;
    if (currentSlots) currentSlots.push(offer);
  }
  if (currentSlots) { board.slots = currentSlots; changed = true; }
  // Existing valid offers, including legacy extras, keep their places. Stop before
  // walking the roster or cloning any desk contracts on an already-full board.
  if (standingCount >= 3) return changed;

  let unavailable, activeGivers, destinations;
  function canOffer(id, giver) {
    if (!unavailable) {
      unavailable = new Set();
      for (const slot of board.slots) unavailable.add(slot?.id);
    }
    if (unavailable.has(id)) return false;
    if (!activeGivers) {
      activeGivers = new Set();
      for (const mission of state.missions.active || []) activeGivers.add(mission?.giverId);
      for (const receipt of state.missions.receipts || []) unavailable.add(receipt?.sourceOfferId);
    }
    return !unavailable.has(id) && !activeGivers.has(giver);
  }
  function admit(offer) {
    board.slots.push(offer);
    unavailable.add(offer.id);
    standingCount++;
    changed = true;
  }

  for (const captain of state.traffic?.captainRoster || []) {
    const orderState = state.missions.captainOrderCycles?.[captain.id];
    if (!captain.alive || !(captain.outcomes?.rescued > 0) || captain.homeStationId !== info.id
      || (state.simTime || 0) < (orderState?.dueAtS ?? captain.orderDueAtS ?? 0)) continue;
    const cycle = orderState?.cycle || 0;
    const id = `captain-order:${hash32(captain.id).toString(36)}:${cycle}`;
    if (!canOffer(id, captain.id)) continue;
    const shape = reliefRun(captain.id, cycle, destinations ??= reliefDestinations(info.id));
    const destination = shape.dest;
    if (!destination) continue;
    const goods = shape.cmdtyId === 'cmdty_ice_water' ? 'ice water' : 'provisions';
    const runNo = cycle >= 2 ? ` #${cycle}` : '';
    admit({ id,
      source: 'captainStandingOrder', giverId: captain.id, clientId: captain.id,
      stationId: info.id, factionId: info.factionId, type: 'cargo_delivery',
      destStationId: destination.id, destSectorId: destination.sectorId,
      reward_cr: shape.reward_cr, collateral_cr: 0, preloadedCargo: true, riskTier: 1, minRep: -149,
      time_limit_s: 1800, duration_s: 1800,
      params: { cmdtyId: shape.cmdtyId, qty: shape.qty, taskTime: 20, fValue: 1 },
      title: `${captain.name} — standing relief run${runNo}`,
      // The offer speaks in the giver's own voice (W1): the captain who was rescued writes the
      // line, first person, with the route promise that makes it a standing order.
      summary: `${captain.name}: "You pulled my crew out of the black, so the route stays yours. `
        + `Haul two units of ${goods} to ${destination.name} for me — the standing rate, every cycle."`,
      cause: { tag: 'remembered_captain', captainId: captain.id },
    });
    if (standingCount >= 3) return true;
  }
  for (const row of state.missions.standingOrders || []) {
    if (row.stationId !== info.id || row.count < 3) continue;
    const id = `${row.id}:${row.cycle}`;
    const giverId = `desk:${info.id}:${row.type}`;
    if (!canOffer(id, giverId)) continue;
    const clientName = deskClientName(info.id, row.type);
    const typeLabel = row.type.replaceAll('_', ' ');
    admit({ ...jsonClone(row.template), id, source: 'captainStandingOrder',
      stationId: info.id, giverId, clientId: giverId,
      title: `${clientName} — standing ${typeLabel}`,
      // The desk regular speaks too: three finished runs is a working relationship, and the
      // line reads as theirs, not the board's.
      summary: `${clientName}: "Three runs finished — that is a working relationship. `
        + `Keep the ${typeLabel} run and I keep the desk open for you."`,
      cause: { tag: 'standing_client', standingOrderId: row.id },
    });
    if (standingCount >= 3) break;
  }
  return changed;
}
