// fh2-d-radio-town-lines — each first-hour town sounds like itself on the radio.
//
// Pure data + deterministic picker, in the house style of src/data/bandRadio.js:
// no DOM, no ambient randomness, no runtime side effects. A style card per town
// (register, favourite phrases, sign-off, how it counts) sits beside a line bank
// per traffic-radio event kind. The event kinds are the roles the traffic radio
// actually emits (src/systems/traffic.js TRAFFIC_RADIO_ROLES / TRAFFIC_RADIO_SITUATIONS
// in src/data/barks.js): hauler, courier, miner, patrol.
//
// The picker is the second key behind faction voice: callers that already hold a
// faction/deed line (a band eventKey report) speak that first — see selectBandLine
// in src/data/bandRadio.js — and only fall to this bank for generic rotation near
// a town. Town identity resolves by the town's real station/sector ids
// (src/data/sectors.js, src/data/frontierRegions/south.js, the town station list
// in src/systems/plants/radioObserver.js). Picks ride hash32 over the run seed,
// town, kind and sequence, and walk forward past any line in the caller's recent
// history, so a town never repeats itself inside its own recent window and the
// bark director's ten-minute line memory sees a fresh text every time.

import { hash32 } from '../core/rng.js';

export const TOWN_RADIO_EVENT_KINDS = Object.freeze(['hauler', 'courier', 'miner', 'patrol']);

function voice(townId, kind, texts) {
  return Object.freeze(texts.map((text, index) => {
    const n = String(index + 1).padStart(2, '0');
    return Object.freeze({ id: `town_${townId}_${kind}_${n}`, text });
  }));
}

function town(def) {
  const lines = {};
  for (const kind of TOWN_RADIO_EVENT_KINDS) lines[kind] = voice(def.townId, kind, def.lines[kind]);
  return Object.freeze({
    townId: def.townId,
    name: def.name,
    sectorId: def.sectorId,
    stationId: def.stationId,
    stationName: def.stationName,
    factionId: def.factionId,
    register: def.register,
    signOff: def.signOff,
    countsLike: def.countsLike,
    phrases: Object.freeze([...def.phrases]),
    lines: Object.freeze(lines),
  });
}

export const TOWN_RADIO_VOICES = Object.freeze({
  // Helios — the clean hub: numbered lanes, filed manifests, polite precision.
  helios: town({
    townId: 'helios', name: 'Helios', sectorId: 'sector_helios_prime', stationId: 'station_helios',
    stationName: 'Helios Station', factionId: 'faction_scn',
    register: 'clean hub control: numbered lanes, filed manifests, short polite calls',
    signOff: 'Helios control, lane clear.', countsLike: 'counts berths and minutes',
    phrases: Object.freeze(['lane number', 'manifest filed', 'to the minute']),
    lines: {
      hauler: [
        'Helios hauler, berth four, freight filed and lane clear. Mind the painted line.',
        'Heavy haul inbound on lane two. We brake early and arrive inside the minute.',
        'Convoy of three, manifests matched. Hold the number, keep the gap.',
        'Helios freight on approach. Transponder bright, paperwork brighter.',
        'Loaded hull, slow lane, all lights on. Give us the full berth width.',
        'Hauler docked at four. Next departure filed before this one settles.',
      ],
      courier: [
        'Helios courier, sealed packet, berth nine. The clock has a receipt here.',
        'Packet run, lane one, on the minute. Please do not pace the courier.',
        'Light hull, filed route, no stops. Helios control has the timing.',
        'Courier through the crescent. Sealed, scanned, and already counted.',
        'Fast lane, short words. This packet lands inside its window.',
        'Helios express to the hub dock. Clear the lane, watch the clock.',
      ],
      miner: [
        'Helios claim barge, starter seam. Cut small, count honest, lane held.',
        'Mining barge on the filed claim. Sweep clear, hold is paperwork-clean.',
        'Helios cutter working the outer face. Rock waits for the number.',
        'Barge on station, seals checked twice. Dust here gets logged.',
        'Claim work under hub control. Mind the sweep line, friend.',
        'Helios miner, short shift, full bucket. File the yield and hold.',
      ],
      patrol: [
        'Helios hub patrol on the lane. Transponder lit, manifest spotless.',
        'Control patrol passing berth six. Fly the number and keep it boring.',
        'Helios patrol, guns cold, logbook open. Nothing to file today.',
        'Hub lane watched, hub lane quiet. Keep your lights honest.',
        'Patrol on the painted line. Courtesy first, citation second.',
        'Helios beat hull, lane two. Everything insured, everything counted.',
      ],
    },
  }),
  // Ceres — the refinery work-line: shifts, tonnage, clamps and the scale.
  ceres: town({
    townId: 'ceres', name: 'Ceres', sectorId: 'sector_ceres_belt', stationId: 'station_ceres',
    stationName: 'Ceres Refinery', factionId: 'faction_dmc',
    register: 'refinery work-line: shift talk, tonnage calls, tired and exact',
    signOff: 'Ceres scale, clear.', countsLike: 'counts shifts and tonnes',
    phrases: Object.freeze(['third shift', 'by the tonne', 'scale is honest']),
    lines: {
      hauler: [
        'Ceres hauler, third shift, load weighed twice. Brake before the gantry.',
        'Refinery freight rolling slow. Rock pays late and the scale pays honest.',
        'Heavy haul off the refinery row. Keep clear of the wide turn, friend.',
        'Mule convoy on the belt lane. Plates first, small talk after docking.',
        'Loaded and counting tonnes. Ceres freight does not hurry the rock.',
        'Hauler on the work line. Shift bell decides when we move again.',
      ],
      courier: [
        'Ceres packet runner, shift-timed. Sealed pouch, scale receipt attached.',
        'Courier on the refinery lane. Fast hull, slow paperwork behind it.',
        'Light runner through the belt. Do not pace me — the shift clock is watching.',
        'Sealed run to the refinery desk. Counted at the gate, counted again inside.',
        'Ceres express, third shift. The pouch lands before the bell.',
        'Packet hull, clamp lights lit. Clear the lane and let the clock win.',
      ],
      miner: [
        'Ceres barge on the face, third shift. Rock pays slow, cuts pay honest.',
        'Miner working the claimed seam. Mind the sweep, keep off the clamp line.',
        'Belt barge, hold filling by the tonne. Dust in the seals, ore on the scale.',
        'Cutting now under refinery count. Slow hands, full bucket, no swagger.',
        'Ceres cutter on station. The face decides the pace, not the hail.',
        'Working barge, shift count running. Keep clear and let the rock talk.',
      ],
      patrol: [
        'Ceres yard patrol on the belt lane. Claim lines marked, guns cold.',
        'Refinery beat hull passing. Keep off claimed rock and the scale stays friendly.',
        'Patrol sweep, third shift. Manifest or move along, pilot.',
        'Belt patrol on station. The scale watches every lane here.',
        'Ceres patrol, eyes on the gantry lane. Fly honest, file clean.',
        'Yard patrol passing the refinery row. Nothing claimed, nothing taken.',
      ],
    },
  }),
  // Tethys — the freight yard at the junction: bills of lading, three lanes out.
  tethys: town({
    townId: 'tethys', name: 'Tethys', sectorId: 'sector_tethys_junction', stationId: 'station_tethys',
    stationName: 'Tethys Trade Hub', factionId: 'faction_mts',
    register: 'freight yard dispatch: bills of lading, lane assignments, priced courtesy',
    signOff: 'Tethys yard, lane assigned.', countsLike: 'counts bills and lanes',
    phrases: Object.freeze(['bill of lading', 'lane assigned', 'three lanes out']),
    lines: {
      hauler: [
        'Tethys hauler, bill checked, lane seven. Heavy freight, priced and patient.',
        'Junction convoy rolling. Three lanes out and ours is the honest one.',
        'Freight to the exchange dock. Brake early, hail late, hit nothing painted.',
        'Loaded hull through the junction. The bill says tonnes, the scale agrees.',
        'Tethys freight on the wide line. Give the junction its room, friend.',
        'Hauler departing lane three. Every crate accounted, every crate invoiced.',
      ],
      courier: [
        'Tethys courier, bill of lading sealed. Pouch first, questions priced after.',
        'Packet hull through the junction. Fast lane assigned, clock attached.',
        'Courier at the exchange dock. Sealed, summed, and already departing.',
        'Light hull, junction priority. Do not pace the pouch, pilot.',
        'Tethys express on lane five. The bill is paid and the minute is ours.',
        'Sealed run through three lanes. Tethys dispatch has the timing receipt.',
      ],
      miner: [
        'Tethys ore barge inbound, scale ticket ready. Rock priced at the junction.',
        'Barge on the yard face. Cut, weighed, billed — that order, every time.',
        'Ore carrier through the freight lane. Mind the sweep and the invoice both.',
        'Tethys cutter, hold weighed at docking. Dust first, credits second.',
        'Miner on the exchange lane. The yard buys honest and counts twice.',
        'Barge working the outer face, bill open. Slow cut, full bucket.',
      ],
      patrol: [
        'Tethys yard patrol on the junction lane. Bills ready, guns cold.',
        'Junction beat hull passing. Lane assigned is lane kept, pilot.',
        'Tethys patrol, exchange dock watched. Fly priced, fly polite.',
        'Yard patrol on station. Every lane out gets the same look.',
        'Patrol through the freight yard. Manifest up, transponder up.',
        'Tethys lane watch, bell on time. Nothing moves unread here.',
      ],
    },
  }),
  // Dione — the working yard on the toll lane: exact weights, gram by gram.
  dione: town({
    townId: 'dione', name: 'Dione', sectorId: 'sector_dione_lane', stationId: 'station_dione',
    stationName: 'Dione Exchange', factionId: 'faction_mts',
    register: 'working exchange yard: exact weights, toll-lane discipline, dry humour',
    signOff: 'Dione exchange, weighed and done.', countsLike: 'counts grams and toll plates',
    phrases: Object.freeze(['by the gram', 'toll plate', 'weighed honest']),
    lines: {
      hauler: [
        'Dione hauler on the toll lane. Weighed honest, billed to the gram.',
        'Exchange freight rolling. Lighten up or pay the difference at the plate.',
        'Heavy haul through Dione yard. Every kilo logged before it rolls.',
        'Convoy on the exchange lane. Brake early — the scale plate is proud.',
        'Loaded hull, toll plate paid. Dione freight arrives accounted.',
        'Hauler at the exchange dock. Mass read twice, arguments zero.',
      ],
      courier: [
        'Dione courier, toll plate cleared. Sealed pouch, gram-counted cargo.',
        'Packet run on the toll lane. Fast hull, exact paperwork behind it.',
        'Courier through the exchange yard. Pouch weighed, receipt printed.',
        'Light runner, plate paid. The lane is exact and so is the timing.',
        'Dione express to the dock. Small mass, hard minute, clean bill.',
        'Sealed packet, yard priority. Clear the plate and keep moving.',
      ],
      miner: [
        'Dione barge inbound, load weighed at the plate. Rock by the gram here.',
        'Cutter on the working face. Cut small, weigh everything, argue nothing.',
        'Ore barge through the exchange lane. The scale keeper counts first.',
        'Dione miner, hold full, ticket honest. Mind the sweep line, friend.',
        'Barge on station at the yard face. Dust, tonnage, and a clean receipt.',
        'Mining hull working the lane edge. Every bucket gets its gram count.',
      ],
      patrol: [
        'Dione toll patrol on the lane. Plate paid, transponder lit, pass.',
        'Exchange yard watch passing. Weighed honest beats fast and fined.',
        'Dione patrol, guns cold, scale warm. Keep the lane exact, pilot.',
        'Toll-lane beat hull on station. Manifest meets mass, every time.',
        'Yard patrol at the exchange dock. Nothing rolls unweighed here.',
        'Dione lane patrol passing. Pay the plate, keep the peace.',
      ],
    },
  }),
  // Pallas — the drift market: thin oversight, quiet lanes, careful counting.
  pallas: town({
    townId: 'pallas', name: 'Pallas', sectorId: 'sector_pallas_drift', stationId: 'station_drift',
    stationName: 'Drift Market', factionId: 'faction_mts',
    register: 'drift market quiet: open board, thin oversight, low voices and exact tallies',
    signOff: 'Drift Market, holding.', countsLike: 'counts hulls, then doors, then corrects',
    phrases: Object.freeze(['open board', 'quiet lane', 'counted twice']),
    lines: {
      hauler: [
        'Drift hauler on the quiet lane. Open board, full hold, low voice.',
        'Market freight rolling slow. The drift keeps what it catches — mind the trim.',
        'Loaded hull through Pallas. Counted twice at the market, billed once.',
        'Hauler on the fringe lane. Thin oversight, honest tonnage.',
        'Freight off the drift board. Brake early, hulls out here are tired.',
        'Convoy past the market lamps. Quiet lane, full hold, no fuss.',
      ],
      courier: [
        'Drift courier, quiet lane, sealed pouch. Board says paid, timing says now.',
        'Packet hull through the drift. Fast and low — the market dislikes a show.',
        'Courier at the market dock. Counted hulls, counted doors, counted pouch.',
        'Light runner on the fringe lane. Sealed, summed, and gone.',
        'Pallas express, open board. The minute is short and the lane is quiet.',
        'Sealed run past the drift lamps. Nothing logged that the board did not ask.',
      ],
      miner: [
        'Pallas barge on the drift face. Rock here is counted, not trusted.',
        'Cutter working the quiet seam. Slow cut, doors counted, bucket full.',
        'Drift miner on station. The market buys the yield, the lane keeps the risk.',
        'Barge in the fringe rocks. Mind the sweep — half this field is somebody\'s.',
        'Ore hull off the Pallas face. Counted twice, corrected once, loaded.',
        'Working barge, low lights. The drift does not forgive a fat hull.',
      ],
      patrol: [
        'Drift Market watch on the lane. Quiet is not the same as safe, pilot.',
        'Pallas patrol passing the market lamps. Transponder up, voice down.',
        'Market beat hull on station. The board is open and the guns are cold.',
        'Fringe patrol through the drift. Counted hulls, counted doors, proceed.',
        'Drift watch, lane held. Keep moving and keep it honest out here.',
        'Pallas patrol on the quiet beat. Nothing filed, nothing forgotten.',
      ],
    },
  }),
});

export const TOWN_RADIO_TOWNS = Object.freeze(Object.values(TOWN_RADIO_VOICES));

const bySector = new Map(TOWN_RADIO_TOWNS.map((entry) => [entry.sectorId, entry]));
const byStation = new Map(TOWN_RADIO_TOWNS.map((entry) => [entry.stationId, entry]));

export function townRadioTownById(townId) {
  return townId && Object.hasOwn(TOWN_RADIO_VOICES, townId) ? TOWN_RADIO_VOICES[townId] : null;
}

export function townRadioTownForSectorId(sectorId) {
  return bySector.get(sectorId) || null;
}

export function townRadioTownForStationId(stationId) {
  return byStation.get(stationId) || null;
}

function stationIdOf(row) {
  if (!row || typeof row !== 'object') return null;
  if (typeof row.stationId === 'string' && row.stationId) return row.stationId;
  if (row.data && typeof row.data.stationId === 'string' && row.data.stationId) return row.data.stationId;
  if (typeof row.id === 'string' && byStation.has(row.id)) return row.id;
  return null;
}

function posOf(row) {
  const pos = row && (row.pos || row.position);
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

/**
 * Resolve the town voice for a place. Explicit town/station ids win, then the
 * nearest live town station to `pos` within `rangeWu`, then the sector's own
 * town. Returns { town, stationId, entityId, distanceWu } or null when the
 * place has no town voice (most sectors — the generic pool keeps those).
 */
export function resolveTownRadioTown({
  townId = null, stationId = null, sectorId = null, pos = null, stations = null, rangeWu = 1500,
} = {}) {
  const explicit = townRadioTownById(townId) || townRadioTownForStationId(stationId);
  if (explicit) return { town: explicit, stationId: explicit.stationId, entityId: null, distanceWu: null };
  const origin = posOf({ pos });
  if (origin && Array.isArray(stations)) {
    let best = null;
    for (const row of stations) {
      const id = stationIdOf(row);
      const townEntry = id ? byStation.get(id) : null;
      const at = posOf(row);
      if (!townEntry || !at || (row && row.alive === false)) continue;
      const distanceWu = Math.hypot(at.x - origin.x, at.z - origin.z);
      if (!(distanceWu <= rangeWu)) continue;
      if (!best || distanceWu < best.distanceWu) {
        best = { town: townEntry, stationId: id, entityId: row.id != null ? row.id : null, distanceWu };
      }
    }
    if (best) return best;
    // A position was given and no town station is in range: the sector fallback
    // would put this town's voice across the whole sector, which is not "near
    // the town". Callers without station rows pass stations=null for the fallback.
    return null;
  }
  const sectorTown = townRadioTownForSectorId(sectorId);
  return sectorTown ? { town: sectorTown, stationId: sectorTown.stationId, entityId: null, distanceWu: null } : null;
}

/**
 * One deterministic town line for an event kind. `seed` is the run/programme
 * seed (never ambient randomness); `sequence` advances the pick. Lines named in
 * `recentTexts`/`recentLineIds` (and `lastText`/`lastLineId`) are walked past
 * while an unseen alternative remains, so a town does not repeat itself inside
 * its recent history. Returns a frozen { id, text, townId, eventKind } or null
 * for an unknown town/kind.
 */
export function pickTownRadioLine({
  townId = null, stationId = null, sectorId = null, kind = null, eventKind = null,
  seed = 1, sequence = 0, recentTexts = null, recentLineIds = null, lastText = null, lastLineId = null,
} = {}) {
  const townEntry = townRadioTownById(townId)
    || townRadioTownForStationId(stationId)
    || townRadioTownForSectorId(sectorId);
  const cleanKind = String(eventKind || kind || '').toLowerCase();
  if (!townEntry || !TOWN_RADIO_EVENT_KINDS.includes(cleanKind)) return null;
  const lines = townEntry.lines[cleanKind];
  if (!lines || !lines.length) return null;
  const seenTexts = new Set(Array.isArray(recentTexts) ? recentTexts.filter((t) => typeof t === 'string') : []);
  const seenIds = new Set(Array.isArray(recentLineIds) ? recentLineIds.filter((t) => typeof t === 'string') : []);
  if (lastText) seenTexts.add(lastText);
  if (lastLineId) seenIds.add(lastLineId);
  let index = hash32((seed >>> 0) || 1, 'town-radio', townEntry.townId, cleanKind, sequence | 0) % lines.length;
  for (let step = 0; step < lines.length; step++) {
    const candidate = lines[(index + step) % lines.length];
    if (!seenTexts.has(candidate.text) && !seenIds.has(candidate.id)) {
      return Object.freeze({ id: candidate.id, text: candidate.text, townId: townEntry.townId, eventKind: cleanKind });
    }
  }
  const only = lines[index];
  return Object.freeze({ id: only.id, text: only.text, townId: townEntry.townId, eventKind: cleanKind });
}

export default TOWN_RADIO_VOICES;
