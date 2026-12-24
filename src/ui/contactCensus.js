// One ship-like contact census per sim tick, shared by every presentation scan that used to
// re-walk the same bucket: the combat contact marks and the threat halo (30 Hz), the contact
// roster (5 Hz) and the automatic-lock refresh (~8 Hz). Membership and hostility are derived
// once per (tick, index version, player, team) epoch instead of once per consumer — those only
// change inside a sim step, so a cached answer is identical to a fresh walk.
//
// Distance is different: presentation harnesses (and worker mirrors between reads) can move a
// position inside a tick, so dx/dz/distSq are recomputed on every call — a handful of
// subtractions against the per-call predicate walks it replaces. Rows are pooled record
// objects ({ e, dx, dz, distSq, hostile }); callers must not retain them past the moment they
// were read, and keep their own type, range and legality predicates so behaviour is unchanged.

import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { entityIndexReady } from '../core/entityIndexRead.js';

const censuses = new WeakMap();

function contactPosition(e, player) {
  return e && e !== player && !(player && e.id != null && e.id === player.id)
    && e.alive !== false && e.pos;
}

function locate(row, pos, px, pz) {
  row.dx = pos.x - px;
  row.dz = pos.z - pz;
  row.distSq = row.dx * row.dx + row.dz * row.dz;
}

/**
 * The shared ship-like contact census for `state`'s current sim moment.
 * `playerRef` lets a caller hand over the player entity it already resolved (harnesses without
 * a state.entities Map, or a caller whose player is authoritative). Returns
 * { player, indexed, rows } — rows carry { e, dx, dz, distSq, hostile }; geometry is refreshed
 * on every call, membership and hostility once per epoch.
 */
export function contactCensus(state, playerRef) {
  return readContacts(state, playerRef, true);
}

// Sense pips need only e and hostile. Geometry may be stale until the next contactCensus call.
export function contactMembership(state, playerRef) {
  return readContacts(state, playerRef, false).rows;
}

function readContacts(state, playerRef, geometry) {
  const entities = state?.entities;
  const player = playerRef !== undefined ? playerRef
    : (typeof entities?.get === 'function' ? entities.get(state.playerId) : null);
  const index = state?.entityIndex;
  const ready = entityIndexReady(state);
  const indexed = ready && Array.isArray(index.shipLike);
  const version = ready && Number.isFinite(index.version) ? index.version : null;
  const count = version === null ? state?.entityList?.length : null;
  const tick = Number.isInteger(state?.tick) ? state.tick : null;
  const time = tick === null && Number.isFinite(state?.simTime) ? state.simTime : null;
  const team = player ? player.team : 0;
  const slot = censuses.get(state);
  const census = slot?.census ?? { player, indexed, rows: [] };
  const rows = census.rows;
  const px = geometry && player?.pos ? player.pos.x : 0;
  const pz = geometry && player?.pos ? player.pos.z : 0;
  if (slot && slot.tick === tick && slot.time === time && slot.version === version
    && slot.count === count && slot.team === team && census.player === player && census.indexed === indexed) {
    if (geometry) {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        // A contact can disappear between paints without another sim step.
        const pos = contactPosition(row.e, player);
        if (pos) locate(row, pos, px, pz);
        else {
          row.dx = row.dz = 0;
          row.distSq = Infinity;
        }
      }
    }
    return census;
  }

  census.player = player;
  census.indexed = indexed;
  const source = indexedShipLikeScan(state);
  let n = 0;
  for (let i = 0; i < source.length; i++) {
    const e = source[i];
    const pos = contactPosition(e, player);
    if (!pos) continue;
    const row = rows[n++] ??= { e: null, dx: 0, dz: 0, distSq: 0, hostile: false };
    row.e = e;
    row.hostile = isHostileToPlayer(e, team, state);
    if (geometry) locate(row, pos, px, pz);
  }
  rows.length = n;
  // Clockless mirrors must always rebuild. Keep clock and version domains separate.
  if (tick === null && time === null) censuses.delete(state);
  else censuses.set(state, { tick, time, version, count, team, census });
  return census;
}
