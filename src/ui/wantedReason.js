// wantedReason.js — the WANTED alert's incident trace (INF-077).
//
// Renders the heat owner's convicting-incident record as a compact reason suffix:
// kind, affected party, and the witness/jurisdiction basis the law actually
// established. Pure and DOM-free so the no-false-witness rule is unit-testable:
// suspicion without a receipt yields no reason, and a record carrying neither
// witnesses nor a jurisdiction renders the kind alone — never an invented witness.
import {
  heatClearSecondsForLevel,
  heatLevelFor,
  WANTED_TIER,
  wantedTierFor,
} from '../systems/heat.js';
import { SECTORS } from '../data/sectors.js';
import { FACTION_SHORT_BY_ID } from '../data/factions.js';
import { resolveKillVictimName } from './killFeed.js';

export const WANTED_KIND_LABELS = Object.freeze({
  payload_theft: 'CARGO THEFT',
  vessel_theft: 'SHIP THEFT',
  unlawful_kill: 'KILL',
  lawful_kill: 'Killed a patrol',
  reckless_kill: 'RECKLESS KILL',
});

// What the player did, in a verb, for the incident kinds where the victim is a named hull.
const WANTED_KIND_VERBS = Object.freeze({
  reckless_kill: 'rammed',
  unlawful_kill: 'killed',
  lawful_kill: 'killed',
});

// Docked, the hunt is not paused: the hunters wait at the ring and the undock resumes it.
export const WANTED_DOCKED_CLAUSE = ' · hunters wait outside — undocking resumes the hunt';
export const WANTED_LEAVE_ZONE_CLAUSE = ' · leave the search zone';

// Station ids the record carries are handles, not copy — the alert prints the place's name.
const STATION_NAME_BY_ID = new Map();
for (const sector of SECTORS) {
  for (const station of (sector && sector.stations) || []) {
    if (station && station.id && station.name) STATION_NAME_BY_ID.set(station.id, station.name);
  }
}

function jurisdictionName(id) {
  const known = STATION_NAME_BY_ID.get(id);
  if (known) return known;
  return String(id).replace(/^station_/, '').replace(/_/g, ' ');
}

export function wantedReasonText(packet, player) {
  // An explicit null incident on a heat packet is the answer: the explanation has
  // expired. Do not fall back to a player record the packet just superseded.
  let inc = null;
  if (packet && typeof packet === 'object' && Object.prototype.hasOwnProperty.call(packet, 'incident')) {
    inc = packet.incident;
  } else if (player && typeof player === 'object') {
    inc = player.heatLastIncident || null;
  }
  if (!inc || typeof inc !== 'object' || !inc.incidentReceiptId) return '';
  const parts = [WANTED_KIND_LABELS[inc.kind]
    || (typeof inc.kind === 'string' && inc.kind ? inc.kind.toUpperCase().slice(0, 32) : 'INCIDENT')];
  // The raw `affected` handle is never printed — a recorded label, or a station name when the
  // handle itself is a known station.
  const party = typeof inc.affectedLabel === 'string' && inc.affectedLabel.trim()
    ? inc.affectedLabel.trim()
    : STATION_NAME_BY_ID.get(inc.affected);
  if (party) parts.push(String(party).toUpperCase());
  if (Number(inc.witnessCount) > 0) {
    parts.push(inc.witnessCount + (inc.witnessCount === 1 ? ' WITNESS' : ' WITNESSES'));
  }
  if (typeof inc.jurisdiction === 'string' && inc.jurisdiction) {
    parts.push(jurisdictionName(inc.jurisdiction).toUpperCase());
  }
  return ' · ' + parts.join(' · ');
}

function resolveWantedPlayerEntity(context) {
  if (!context || typeof context !== 'object') return null;
  if (context.playerEntity && typeof context.playerEntity === 'object') return context.playerEntity;
  if (context.entities && typeof context.entities.get === 'function' && context.playerId != null) {
    return context.entities.get(context.playerId) || null;
  }
  return null;
}

function remainingWantedClearSeconds(level, zone) {
  if (!(level > 0)) return 0;
  const stepClearS = (zone && Number(zone.clearAfterS) > 0)
    ? Number(zone.clearAfterS)
    : heatClearSecondsForLevel(level);
  const outsideS = Math.max(0, Number(zone && zone.outsideS) || 0);
  let remaining = Math.max(0, stepClearS - outsideS);
  for (let l = level - 1; l >= 1; l -= 1) {
    remaining += heatClearSecondsForLevel(l);
  }
  return remaining;
}

/**
 * Honest wanted clear / hold clause for HUD, Departure Check, Fine card, and Save/Load.
 * Never freezes on a static tier duration: reports live remaining seconds only when heat is
 * actively decaying outside the active search zone in live flight, and otherwise names the
 * actual hold cause (impound yard, docked pause, off-sector hold, or inside search zone).
 */
export function wantedClearClause(value, context = null) {
  const heatValue = Number(value) || 0;
  const level = heatLevelFor(heatValue);
  if (!(level > 0)) return '';
  if (wantedTierFor(heatValue) === WANTED_TIER.IMPOUND) return ' · settle at yard';

  if (!context || typeof context !== 'object') return '';
  if (context.saved === true || context.snapshot === true) return ' · paused in save';

  const player = context.player && typeof context.player === 'object' ? context.player : null;
  const entity = resolveWantedPlayerEntity(context);
  const docked = Boolean(
    context.docked === true
    || (context.ui && context.ui.docked === true)
    || (player && player.flags && player.flags.docked === true)
    || (entity && entity.flags && entity.flags.docked === true)
  );
  if (docked) return WANTED_DOCKED_CLAUSE;

  const mode = typeof context.mode === 'string' ? context.mode : null;
  if (mode !== 'flight') return ' · paused';

  const rawZone = (context.zone && typeof context.zone === 'object')
    ? context.zone
    : (player && player.heatZone && typeof player.heatZone === 'object' ? player.heatZone : null);
  const currentSectorId = (typeof context.currentSectorId === 'string' && context.currentSectorId)
    || (context.world && typeof context.world.currentSectorId === 'string' && context.world.currentSectorId)
    || null;
  if (rawZone && rawZone.sectorId && currentSectorId && rawZone.sectorId !== currentSectorId) {
    return ' · held off-sector';
  }
  if (!rawZone || rawZone.active !== true) return '';

  const pos = (context.playerPos && typeof context.playerPos === 'object')
    ? context.playerPos
    : (entity && entity.pos && typeof entity.pos === 'object' ? entity.pos : null);
  const radius = Number(rawZone.radius) || 0;
  const hasCurrentPosition = !!(pos && rawZone.center && radius > 0
    && Number.isFinite(Number(pos.x)) && Number.isFinite(Number(pos.z))
    && Number.isFinite(Number(rawZone.center.x)) && Number.isFinite(Number(rawZone.center.z)));
  if (!hasCurrentPosition) return WANTED_LEAVE_ZONE_CLAUSE;
  const dx = Number(pos.x) - Number(rawZone.center.x);
  const dz = Number(pos.z) - Number(rawZone.center.z);
  const outside = dx * dx + dz * dz > radius * radius;
  if (!outside) return WANTED_LEAVE_ZONE_CLAUSE;

  // A countdown is live evidence, not a saved fact: current flight, current zone, current
  // outside-position geometry, and the zone owner's own outside-decay clock.
  const remainingS = remainingWantedClearSeconds(level, rawZone);
  if (!(remainingS > 0)) return ' · clears in 1s';
  return ` · clears in ${Math.max(1, Math.ceil(remainingS))}s`;
}

/** The flight alert's short why, as what you did and to whom: ' · rammed Inspection Cutter'
 *  (a reckless kill is only ever a collision kill), ' · killed <name>' for a gun kill, and the
 *  kind word alone (' · CARGO THEFT') for theft or when the record carries no readable name —
 *  never an invented party. The full trace (witnesses, jurisdiction) belongs to the screens that
 *  have room for it. Returns '' without a convicting receipt. */
export function wantedKindText(packet, player) {
  let inc = null;
  if (packet && typeof packet === 'object' && Object.prototype.hasOwnProperty.call(packet, 'incident')) {
    inc = packet.incident;
  } else if (player && typeof player === 'object') {
    inc = player.heatLastIncident || null;
  }
  if (!inc || typeof inc !== 'object' || !inc.incidentReceiptId) return '';
  const kind = WANTED_KIND_LABELS[inc.kind];
  const verb = WANTED_KIND_VERBS[inc.kind];
  const name = typeof inc.affectedLabel === 'string' ? inc.affectedLabel.trim() : '';
  if (inc.kind === 'payload_theft' && name) return ` · stole ${name}`;
  if (verb && name) return ` · ${verb} ${name}`;
  return kind ? ' · ' + kind : '';
}

/** The docked head names the crime first, in sentence case: 'Wanted for ramming Inspection
 *  Cutter', 'Wanted for killing Hauler Mk2', 'Wanted for cargo theft'. `reason` is the existing
 *  law-record words from wantedKindText (' · rammed <name>', ' · killed <name>', ' · CARGO
 *  THEFT', or '' with no convicting receipt) — never a new field. Without a receipt the head is
 *  'Wanted' alone, never an invented crime. */
export function wantedDockedHead(reason) {
  const raw = String(reason || '').replace(/^ · /, '').trim();
  if (!raw) return 'Wanted';
  if (raw.startsWith('rammed ')) return `Wanted for ramming ${raw.slice('rammed '.length)}`;
  if (raw.startsWith('killed ')) return `Wanted for killing ${raw.slice('killed '.length)}`;
  if (raw.startsWith('stole ')) return `Wanted for stealing ${raw.slice('stole '.length)}`;
  if (raw === 'RECKLESS KILL') return 'Wanted for ramming';
  // The lawful-kill label is sentence case ('Killed a patrol'); compare folded so the
  // real producer path (wantedKindText with no readable victim) reads the same way.
  // An unnamed ordinary kill stays 'Wanted for killing': it was not a patrol.
  const folded = raw.toUpperCase();
  if (folded === 'KILL') return 'Wanted for killing';
  if (folded === 'LAW KILL' || folded === 'KILLED A PATROL') return 'Wanted for killing a patrol';
  return `Wanted for ${raw.toLowerCase()}`;
}

/** The flight HUD's WANTED line: a voice, so eight words at most (R18) — what, why, how long/hold. */
export function wantedAlertText(value, reason, refresh, context = null) {
  const clear = wantedClearClause(value, context);
  // Docked there is nothing to flee yet: the one useful sentence is that undocking resumes the hunt.
  if (clear === WANTED_DOCKED_CLAUSE) return 'WANTED' + clear;
  const why = reason || '';
  if (refresh) return 'WANTED · HUNTERS INBOUND' + why + clear;
  return 'WANTED' + why + clear;
}

// ── The suspicion line: a crime names itself the moment heat first moves ─────────────────────
// Heat below WANTED never reaches the red line, so each act that raises it speaks once in amber.
// The packet carries ids only (victimId, rammed, factionId); every word is built here.
const SUSPICION_TAIL = ' · Security is watching';
function suspicionVictimWords(victimId, state) {
  const entity = state && state.entities && typeof state.entities.get === 'function' && victimId != null
    ? state.entities.get(victimId) : null;
  const named = resolveKillVictimName({ id: victimId }, state);
  // The kill feed's last resort is the bare type word ("Ship"); a class word reads better here.
  if (named && !/^(ship|boss|base|drone)$/i.test(named)) return named;
  const d = (entity && entity.data) || {};
  const cls = typeof d.shipClass === 'string' ? d.shipClass.replace(/_/g, ' ').trim() : '';
  if (cls) return (/^[aeiou]/i.test(cls) ? 'an ' : 'a ') + cls.toLowerCase();
  return 'a ship';
}

/** The one amber line for a sub-WANTED heat rise, or null when the cause has no line. */
export function suspicionLineText(packet, state) {
  if (!packet || typeof packet !== 'object') return null;
  switch (packet.reason) {
    case 'unprovoked hit': {
      const who = suspicionVictimWords(packet.victimId, state);
      return packet.rammed === true
        ? `Rammed ${who}${SUSPICION_TAIL}`
        : `Fired on ${who}${SUSPICION_TAIL} · Hold fire`;
    }
    case 'smuggling bust':
      return `Contraband found${SUSPICION_TAIL}`;
    case 'customs weir bolt':
      return `Ran the customs weir${SUSPICION_TAIL}`;
    case 'faction hostile': {
      const id = packet.factionId;
      const name = (id != null && FACTION_SHORT_BY_ID.get(id)) || 'A faction';
      return `${name} turned hostile${SUSPICION_TAIL}`;
    }
    default:
      return null;
  }
}
