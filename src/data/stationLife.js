import { SECTORS } from './sectors.js';
import { FACTION_NAME_BY_ID } from './factions.js';
import { COMMODITY_NAME_BY_ID } from './commodities.js';
import { stationShiftAt, barPressureAt } from './worldCalendar.js';

const STATIONS = new Map(SECTORS.flatMap(s => (s.stations || []).map(st => [st.id, st])));
const TYPE = Object.freeze({
  trade_hub: ['Concourse', 'Keep purchases attended. Unclaimed freight is not a gift.', 820, .16],
  refinery: ['Smelter', 'Hot-work crews: pressure-test the line before the next pour.', 460, .10],
  mining: ['Claim', 'Dust seals stay shut until the assay crew clears the lock.', 530, .10],
  fab: ['Foundry', 'Tool lockers close at the bell. Count your fingers before signing.', 620, .12],
  military: ['Watch', 'Visitors remain inside the marked lanes. No exceptions for rank.', 980, .055],
  black_market: ['Backstairs', 'No names over the public address. Settle your berth before leaving.', 360, .09],
  research: ['Survey', 'Samples travel sealed. If the seal is talking, call containment.', 720, .065],
});

/** Reads existing station, standing and calendar owners; nothing here advances world time. */
export function stationLifeProfile(state, stationId) {
  const station = STATIONS.get(stationId);
  if (!station) return null;
  const rep = Number(state.factions?.[station.factionId]?.rep) || 0;
  const standing = rep < -20 ? 'guarded' : rep >= 30 ? 'welcome' : 'ordinary';
  const type = TYPE[station.type] || TYPE.trade_hub;
  const time = Math.max(0, Number(state.simTime) || 0);
  const shift = stationShiftAt(stationId, time);
  return {
    stationId, stationName: station.name, type: station.type, factionId: station.factionId,
    authority: FACTION_NAME_BY_ID.get(station.factionId) || 'Local authority', standing, shift,
    prefix: type[0], notice: type[1], crowdHz: type[2],
    crowdGain: type[3] * (.65 + barPressureAt(stationId, time)) * (standing === 'guarded' ? .7 : 1),
  };
}

export const BAY_PERIOD_S = 64;
export const BAY_SLOTS = Object.freeze([
  Object.freeze({ id: 'apron-seven', berth: 7, offset: 12, side: -1, fit: 18 }),
  Object.freeze({ id: 'apron-twelve', berth: 12, offset: 44, side: 1, fit: 16 }),
]);

/** An apron transfer, not a second live traffic/physics owner. out is caller-owned. */
export function stationBayPose(seconds, slot, out = {}) {
  const phase = ((seconds - slot.offset) % BAY_PERIOD_S + BAY_PERIOD_S) % BAY_PERIOD_S;
  const arriving = phase < 12;
  const moored = phase >= 12 && phase < 26;
  const leaving = phase >= 26 && phase < 38;
  const travel = arriving ? 1 - phase / 12 : leaving ? (phase - 26) / 12 : 0;
  out.visible = arriving || moored || leaving;
  out.phase = arriving ? 'arriving' : moored ? 'moored' : leaving ? 'departing' : 'away';
  // Foreground service aprons sit inside the berth's authored work lights. The old
  // rear-wall lane hid small dark craft behind the gantry and the seated hull.
  out.x = slot.side * (22 + travel * 65);
  out.y = -3 + travel * 9;
  out.z = 14 - travel * 46;
  out.yaw = arriving ? slot.side * .7 : leaving ? slot.side * .7 + Math.PI : slot.side * .7;
  return out;
}

export function stationLifeElapsed(clock, nowMs) {
  return clock ? clock.elapsedS + (clock.running ? Math.max(0, nowMs - clock.updatedAt) / 1000 : 0) : 0;
}

/** Events in a short presentation interval. Long covered intervals never replay a backlog. */
export function stationBayCalls(fromS, toS, profile) {
  if (!profile || toS < fromS || toS - fromS > 3) return [];
  const calls = [];
  for (const slot of BAY_SLOTS) {
    for (const [offset, direction] of [[0, 'inbound'], [26, 'outbound']]) {
      const base = slot.offset + offset;
      const cycle = Math.floor((toS - base) / BAY_PERIOD_S);
      const at = base + cycle * BAY_PERIOD_S;
      if (cycle < 0 || !(at > fromS && at <= toS)) continue;
      const callsign = `${profile.prefix} ${slot.berth}`;
      calls.push({ at, berth: slot.berth, direction, text: direction === 'inbound'
        ? `${callsign}, berth ${slot.berth} is clear. Bring her in at walking speed.`
        : `${callsign}, outbound lane is clear. Berth ${slot.berth} released.` });
    }
  }
  return calls.sort((a, b) => a.at - b.at);
}

export function stationPALine(profile, index = 0) {
  if (index % 3 === 1) return profile.notice;
  if (index % 3 === 2) return `${profile.authority} berth control. ${profile.standing === 'guarded'
    ? 'Additional manifest checks are in effect for this visitor. Keep your papers ready.'
    : profile.standing === 'welcome' ? 'Our trusted pilots have priority at the service desk. Thank you for coming back.'
      : 'Keep your manifest ready and the transfer lane clear.'}`;
  return `${profile.stationName} public address. ${profile.shift.name} has the floor. ${profile.shift.ending
    ? 'Relief crews, report to the locks. Outgoing crews, leave the lane clear.' : profile.notice}`;
}

// ── The market desk (inf-pa-market-desk) ────────────────────────────────────────────────
// The PA rings watch bells and clears berth lanes all day, but the one announcement a
// working station's public address would actually make — what its own market just did —
// never came over the speakers. The desk reads two earned voices, best first: an active
// shortage the world's news owner already recorded for THIS station, else the biggest
// listing move against a mid at least one watch old on the desk's own price history.

/** One station watch: three watches per the world's 600 s day (worldCalendar). */
export const MARKET_WATCH_S = 200;
/** A reference mid younger than this cannot ground a "since the last bell" claim. */
export const MARKET_REF_MIN_AGE_S = 120;
/** Noise floor: a move must clear both gates before the desk will name it. */
export const MARKET_MOVE_MIN_CR = 5;
export const MARKET_MOVE_MIN_FRAC = 0.08;

/**
 * The docked station's market desk line, or null when it has nothing true to say.
 * The station is the price authority while the pilot stands in it, so the live book is
 * the honest source — no memory, no survey packets, no invented movement. Pure read.
 */
export function stationMarketLine(state, stationId, observed = null) {
  if (!state || !stationId) return null;
  const starved = state.worldNews && state.worldNews.starved;
  if (starved && typeof starved === 'object' && !Array.isArray(starved)) {
    const names = [];
    for (const key of Object.keys(starved)) {
      if (!key.startsWith(`${stationId}:`)) continue;
      const name = COMMODITY_NAME_BY_ID.get(key.slice(stationId.length + 1));
      if (name) names.push(name);
    }
    if (names.length) {
      names.sort();
      return { text: `Market desk: ${names[0]} is starved at this berth. Haulers, the desk is listening.` };
    }
  }
  if (!observed || observed.stationId !== stationId || !Number.isFinite(observed.asOf)) return null;
  const market = observed.comparisons;
  if (!market || typeof market !== 'object' || Array.isArray(market)) return null;
  const now = Number(state.simTime) || 0;
  if (now < observed.asOf || now - observed.asOf > 5) return null;
  let best = null;
  for (const commodityId of Object.keys(market).sort()) {
    const entry = market[commodityId];
    const mid = Number(entry && entry.current);
    const ref = Number(entry && entry.reference);
    const observedAt = Number(entry && entry.observedAt);
    if (!Number.isFinite(mid) || !(ref > 0) || !Number.isFinite(observedAt)
      || observed.asOf - observedAt < MARKET_REF_MIN_AGE_S || observed.asOf > now) continue;
    const drift = mid - ref;
    if (Math.abs(drift) < MARKET_MOVE_MIN_CR) continue;
    if (Math.abs(drift) < Math.abs(ref) * MARKET_MOVE_MIN_FRAC) continue;
    const name = COMMODITY_NAME_BY_ID.get(commodityId) || commodityId;
    if (!best || Math.abs(drift) > Math.abs(best.drift)) {
      best = { name, drift, observedAt };
    }
  }
  if (!best) return null;
  const cr = Math.max(1, Math.round(Math.abs(best.drift)));
  return {
    text: `Market desk: ${best.name} is ${best.drift > 0 ? 'up' : 'down'} ${cr} compared with ${Math.floor(now - best.observedAt)} seconds ago. Trade at the counter, not on the floor.`,
  };
}

// ── Station parts (fh2-u-station-parts) ───────────────────────────────────────────────────────
// First slice: ONE part — the fuel tank — on ONE station kind (trade_hub: Helios on the ordinary
// new-game route, plus every other trade hub). The part is a real anchored body owned by
// src/systems/stationParts.js; this row is its durable state shape and price consequence numbers.
// A station with an intact tank has NO row at all (the stationConditions lazy-record posture):
// old saves carry no row, no mirror, and load with a full-hp tank by construction.
export const STATION_PART_FLAGS_KEY = 'station_parts_v1';

export const STATION_PART_DEFS = Object.freeze({
  fuelTank: Object.freeze({
    id: 'fuelTank',
    label: 'fuel tank',
    stationTypeId: 'trade_hub',
    hp: 220,
    radius: 13,
    // Structural mass the collision-damage law reads (a ram's share of the closing speed). The
    // anchor is physicsBody.dynamic:false, not this number — a ship-mass vessel shell that the
    // solver holds fixed beside its station.
    mass: 60,
    // Crew-replacement delay after the welder is shot down: two game hours on the 600 s day.
    welderReplaceS: 50,
    // Six game hours on the 600 s world day (25 s per game hour): long enough to read at the
    // pumps, short enough that a pilot who judges the yard sees the crew finish the job.
    repairS: 150,
    refuelMult: 1.8,      // docked refuel unit price while the tank is down (stationServiceMult)
    fuelBuyMult: 1.5,     // fuel-commodity buy price while down (economy quote fold)
    fuelCommodities: Object.freeze(['cmdty_fuel_cells', 'cmdty_gas_hydrogen']),
    blastDamage: 45,
    blastRadius: 70,
  }),
});

/** The part definition that applies to a station kind, or null (no part on this kind). */
export function stationPartDefForStationType(stationTypeId, partId = 'fuelTank') {
  const def = STATION_PART_DEFS[partId];
  return def && def.stationTypeId === stationTypeId ? def : null;
}

/** The live parts bag (state.stationParts[stationId][partId] = row). Lazy-creates the bag. */
export function stationPartsBag(state) {
  if (!state || typeof state !== 'object') return null;
  if (!state.stationParts || typeof state.stationParts !== 'object' || Array.isArray(state.stationParts)) {
    state.stationParts = {};
  }
  return state.stationParts;
}

/** Read-only row lookup — never creates state, so pure price reads stay pure. */
export function stationPartRow(state, stationId, partId = 'fuelTank') {
  const bag = state && state.stationParts;
  const byStation = bag && stationId ? bag[stationId] : null;
  const row = byStation && typeof byStation === 'object' ? byStation[partId] : null;
  return row && typeof row === 'object' ? row : null;
}

const partNum = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Shape one hostile/corrupt saved row into the live row, or null when it carries nothing live. */
export function normalizeStationPartRow(raw, def = STATION_PART_DEFS.fuelTank) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // Legacy 'destroyed' rows land as 'repairing': a destroyed tank is a tank under crew repair,
  // and only repairing rows ever complete (stationParts gives a null deadline a fresh one).
  const state = raw.state === 'repairing' || raw.state === 'destroyed' ? 'repairing'
    : raw.state === 'damaged' ? 'damaged' : null;
  if (!state) return null;
  const hpMax = Math.max(1, partNum(def && def.hp, 220));
  // Number(null) is 0, which is finite — a null field must read as absent, never as simTime 0.
  const fin = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const row = {
    hp: Math.min(hpMax, Math.max(0, partNum(raw.hp, state === 'damaged' ? hpMax : 0))),
    state,
    destroyedAt: fin(raw.destroyedAt),
    repairUntil: fin(raw.repairUntil),
    lastAttackerId: raw.lastAttackerId != null ? raw.lastAttackerId : null,
    // Crew-repair contest bookkeeping (fh2-u-station-parts-F): when the welder was lost and when
    // its replacement musters, plus the last sync the repair clock was accounted at.
    welderDownAt: fin(raw.welderDownAt),
    nextWelderAt: fin(raw.nextWelderAt),
    lastSyncAt: fin(raw.lastSyncAt),
  };
  if (row.state === 'damaged' && !(row.hp > 0)) row.hp = 1; // a damaged row that lost its hp reads near-dead, never dead-forever
  if (row.state !== 'damaged') row.hp = 0;
  return row;
}

/**
 * True while this berth's fuel tank is down (destroyed, or under crew repair before its
 * deadline). A repair whose deadline has passed reads UP even before the parts system sweeps
 * the row — the price consequence ends with the work, not with the bookkeeping.
 */
export function fuelTankDown(state, stationId, now = Number(state && state.simTime) || 0) {
  const row = stationPartRow(state, stationId, 'fuelTank');
  if (!row) return false;
  if (row.state === 'destroyed') return true;
  if (row.state === 'repairing') {
    // A null deadline is not due yet (Number(null) is 0, which would read as long past).
    const until = row.repairUntil != null && Number.isFinite(Number(row.repairUntil)) ? Number(row.repairUntil) : null;
    return !(until != null && now >= until);
  }
  return false;
}
