import { commodityIsBiohazard } from '../data/commodities.js';

export const BIOHAZARD_DECLARATION_FEE = 100;
export const BIOHAZARD_DECLARATION_HOLD_MS = 3000;

/** Biohazard quantities in the player's actual hold, for the berth manifest. */
export function dockBiohazardCargo(state) {
  const items = state?.player?.cargo?.items || {};
  return new Map(Object.entries(items).filter(([id, qty]) => commodityIsBiohazard(id) && Number(qty) > 0));
}

import { ashCacheAccessRecord } from '../story/campaign47a/ashCacheAccess.js';
// The shared pure refusal selector used by UI docking commands, the denial banner and
// harbor service readouts. This extraction keeps the shipped station/faction rules unchanged.
import { dockDenyReason, stationMinRepFor } from '../data/dockDeny.js';
import { FACTION_BY_ID, LAWFUL_STATION_FACTIONS } from '../data/factions.js';
import { stationGrudgeRefusal } from '../economy/stationConditions.js';
import { fenceForStation, fenceAppearsAt } from '../data/fences.js';
import { LAW_DOCK_FINE_BASE_CR, LAW_DOCK_FINE_PER_LEVEL_CR } from '../data/lawDeskTariff.js';
import { heatLevelFor } from '../systems/heat.js';

/** Human label for a station (entity data name, else de-prefixed id). */
function stationLabel(station, stationId) {
  const name = (station && (station.name || (station.data && station.data.name))) || null;
  if (name) return name;
  return String(stationId || 'station').replace(/^station_/, '').replace(/_/g, ' ');
}

/** Find the live station entity's data by stationId (defensive; null if absent). */
function findStationData(state, stationId) {
  if (!state || !stationId) return null;
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && typeof byStationId.get === 'function' && byStationId.get(stationId);
  if (indexed && indexed.alive !== false && indexed.type === 'station') {
    const data = indexed.data || {};
    return { ...data, factionId: data.factionId || indexed.factionId || null };
  }
  const list = (state.entityIndex && state.entityIndex.stations) || state.entityList || [];
  for (const e of list) {
    if (!e || e.alive === false || e.type !== 'station') continue;
    const data = e.data || {};
    if (data.stationId === stationId) return { ...data, factionId: data.factionId || e.factionId || null };
  }
  return null;
}

/**
 * resolveDockDeny(state, stationRef) -> { stationId, label, reason, text, factionId } | null
 *
 * stationRef: a stationId string (resolved against live entities) or a station-like object.
 * PURE over its inputs: calls the SHIPPED dockDenyReason with a full factionMeta (meta + live
 * rep from state.factions) so the flavored line always wins for a factioned station.
 * null = dockable (surface nothing).
 */
export function resolveDockDeny(state, stationRef) {
  const stationId = typeof stationRef === 'string'
    ? stationRef
    : (stationRef && (stationRef.stationId || (stationRef.data && stationRef.data.stationId) || stationRef.id)) || null;
  const station = typeof stationRef === 'object' && stationRef !== null
    ? (stationRef.data ? { ...stationRef.data, factionId: stationRef.data.factionId || stationRef.factionId || null } : stationRef)
    : findStationData(state, stationId);
  if (!station) return null;

  const factionId = station.factionId || null;
  const meta = FACTION_BY_ID.get(factionId) || null;
  const rep = state && state.factions && factionId && state.factions[factionId]
    ? state.factions[factionId].rep : undefined;
  // ALWAYS pass factionMeta (flavored voice wins); carry live rep for the minRep gate.
  // OUTLAW-HOUR: also stamp the pilot's warrant for the wanted-at-the-dock rule in
  // dockDenyReason — level, the assessed fine at that level, the account balance, whether
  // this is a lawful berth, and whether an appeared fence hosts here (her berth never bars).
  const wantedLevel = heatLevelFor(state && state.player ? state.player.heat : 0);
  const stationFence = stationId ? fenceForStation(stationId) : null;
  const warrantMeta = {
    wantedLevel,
    fineDueCr: LAW_DOCK_FINE_BASE_CR + LAW_DOCK_FINE_PER_LEVEL_CR * wantedLevel,
    playerCredits: state && state.player ? Number(state.player.credits) || 0 : 0,
    lawfulBerth: !!factionId && LAWFUL_STATION_FACTIONS.has(factionId),
    hostsFence: !!stationFence && fenceAppearsAt(state, stationFence),
  };
  const factionMeta = meta
    ? { ...(Number.isFinite(rep) ? { ...meta, rep } : meta), ...warrantMeta }
    : (factionId ? { id: factionId, ...warrantMeta } : warrantMeta);

  // THE WORLD REMEMBERS: three slams in a day and the berth refuses the ring until the note is paid.
  const grudgeText = stationId ? stationGrudgeRefusal(state, stationId) : null;
  const access = ashCacheAccessRecord(state, station, stationId);
  const deny = grudgeText ? { reason: 'grudge', text: grudgeText } : dockDenyReason(access, factionMeta);
  if (!deny) return null;
  return {
    stationId: stationId || null,
    label: stationLabel(station, stationId),
    reason: deny.reason,
    text: deny.text,
    // A hostile flag or explicit ban cannot be solved with reputation.
    ...(deny.reason === 'hostile_rep' && !access.hostile && !access.dockDeny
        && Number.isFinite(stationMinRepFor(access))
      ? { minRep: stationMinRepFor(access) } : {}),
    factionId,
  };
}
