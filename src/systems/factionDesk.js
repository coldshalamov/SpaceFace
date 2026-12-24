// Who runs this place: one standing line and one thing to do, for the faction that owns a berth.
//
// Each faction's own system answers `berthDesk(state, stationId)` with
// { line, action?: { id, label, reason? } | null, idle? } or null, and takes the choice back through
// `berthAct(state, actionId, stationId)`. factionPresence owns the published desk and calls these.

import { roadsideLead } from '../data/roadsideJobs.js';
import { BORROWED_SUN } from '../data/borrowedSun.js';
import { stationFactionIdFor } from '../data/conflictReactions.js';
import { factionBerthForStation } from '../data/factionBerths.js';
import { FACTION_NAME_BY_ID } from '../data/factions.js';
import { rankForState } from './factions.js';

/** The systems that may speak for a faction's berth, in the order they get to. */
const DESKS = Object.freeze({
  faction_pitborn: ['pitbornCull'],
  faction_understory: ['understoryGardens'],
  faction_mts: ['faction_meridian'],
  faction_choir: ['choirResonance'],
  faction_helix: ['faction_helix', 'lamplighter'], // LL-6 keeps its lamps at the Bureau's front door
  faction_quiet: ['pirateDisguise'],
  faction_reach: ['pirateDisguise'],
  faction_free: ['pirateDisguise'],
});

export function stationOwnerId(stationId) {
  return factionBerthForStation(stationId)?.factionId || stationFactionIdFor(stationId) || null;
}

/** The first system with business here; else the first with anything to say. */
function speakerFor(state, registry, stationId, factionId) {
  const names = stationId === BORROWED_SUN.stationId ? ['borrowedSun'] : DESKS[factionId] || [];
  let idle = null;
  for (const name of names) {
    const system = registry?.get?.(name);
    const said = system?.berthDesk?.(state, stationId);
    if (said && !said.idle) return { system, said };
    if (said && !idle) idle = { system, said };
  }
  return idle;
}

export function readFactionDesk(state, registry, stationId) {
  const factionId = stationOwnerId(stationId);
  const said = speakerFor(state, registry, stationId, factionId)?.said;
  const quiet = registry?.get?.('understoryGardens')?.quietDesk?.(state) || null;
  const lead = roadsideLead(state);
  if (!said && !factionId) return { stationId, factionId: null, name: '', line: '', action: null, quiet, lead };
  const rank = factionId ? rankForState(state, factionId) : null;
  return {
    stationId,
    factionId,
    name: stationId === BORROWED_SUN.stationId ? 'The Borrowed Sun' : FACTION_NAME_BY_ID.get(factionId) || '',
    line: said ? said.line : `Your standing: ${rank.name}. Work for them ${rank.step > 0 ? 'and it climbs' : 'to clear it'}.`,
    // No business of its own: the way to move the standing is that station's job board. A speaker
    // whose next step is outside says so with `action: null`.
    action: said?.action !== undefined ? said.action : { id: 'board', label: 'See their work' },
    quiet,
    lead,
  };
}

/** Send the pilot's choice to whoever is speaking, only while that choice still stands. */
export function actOnFactionDesk(state, registry, stationId, actionId) {
  const speaker = speakerFor(state, registry, stationId, stationOwnerId(stationId));
  const action = speaker?.said.action;
  if (action && action.id === actionId && !action.reason) speaker.system.berthAct(state, actionId, stationId);
}
