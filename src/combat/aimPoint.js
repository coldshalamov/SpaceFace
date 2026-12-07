// One aim point (sel.targeting S3). Where the pilot is aiming, as one answer for every reader:
//   a locked hostile  -> the point where a round fired now meets it (solveLeadSolution at the
//                        current gun's projectile speed), kind 'hostile', lead true
//   a locked object   -> its position, kind 'object'
//   nothing locked    -> the pointer (state.input.aimWorld), kind null
// Guns, powers, the Line latch, the telekinesis throw, the aim assist and the reticle read this and
// nothing else; they keep no picker of their own. Pure and allocation-free when `out` is passed.
// The lock itself is made by combat/targetSelect.js (Tab / Shift-Tab) and read from
// state.player.targetId; this file never writes state.
import { solveLeadSolution } from './leadAngle.js';
import { playerAimLeadSpeed } from './aimAssist.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { concealedFromPlayer, selectionIsRecycled } from './targetIdentity.js';

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function playerOf(state) {
  return state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
}

/**
 * The body the pilot has locked, or null: alive, on the sensors, and still the occupant that was
 * picked (a recycled id never inherits the lock).
 */
export function lockedBody(state) {
  const id = state && state.player && state.player.targetId;
  if (id == null || !state.entities || !state.entities.get) return null;
  const e = state.entities.get(id);
  if (!e || e.alive === false || !e.pos) return null;
  if (selectionIsRecycled(state, e)) return null;
  const player = playerOf(state);
  if (!player) return null;
  if (concealedFromPlayer(state, e)) return null;
  return e;
}

/** 'hostile' or 'object' for a locked body; the sim's targetKind wins, else derived from the body. */
export function lockedKind(state, body) {
  if (!body) return null;
  const kind = state.player && state.player.targetKind;
  if (kind === 'hostile' || kind === 'object') return kind;
  const player = playerOf(state);
  return player && (body.type === 'ship' || body.type === 'drone') && isHostileToPlayer(body, player.team, state)
    ? 'hostile' : 'object';
}

/** The locked hostile ship or drone, or null. */
export function lockedHostileBody(state) {
  const body = lockedBody(state);
  return body && lockedKind(state, body) === 'hostile' ? body : null;
}

/**
 * The pointer's world point, or a point ahead of the nose when no pointer has been read yet.
 */
function pointerPoint(state, player, out) {
  const aim = state && state.input && state.input.aimWorld;
  if (aim && Number.isFinite(aim.x) && Number.isFinite(aim.z)) {
    out.x = aim.x; out.z = aim.z;
  } else if (player && player.pos) {
    const rot = finite(player.rot);
    out.x = player.pos.x + Math.cos(rot) * 180;
    out.z = player.pos.z + Math.sin(rot) * 180;
  } else {
    out.x = 0; out.z = 0;
  }
}

/**
 * @param {object} state
 * @param {object} [out] reused record { x, z, targetId, kind, lead }
 * @returns {{x:number,z:number,targetId:*,kind:('hostile'|'object'|null),lead:boolean}}
 */
export function resolveAimPoint(state, out = null) {
  const dest = out || { x: 0, z: 0, targetId: null, kind: null, lead: false };
  const player = playerOf(state);
  const body = lockedBody(state);
  if (body && player && player.pos) {
    const kind = lockedKind(state, body);
    dest.targetId = body.id;
    dest.kind = kind;
    dest.lead = false;
    dest.x = body.pos.x;
    dest.z = body.pos.z;
    if (kind === 'hostile') {
      const speed = playerAimLeadSpeed(state);
      const solution = solveLeadSolution(
        { pos: player.pos, vel: player.vel || { x: 0, z: 0 } },
        { pos: body.pos, vel: body.vel || { x: 0, z: 0 } },
        speed,
      );
      if (solution.valid && solution.aimPoint) {
        dest.x = solution.aimPoint.x;
        dest.z = solution.aimPoint.z;
        dest.lead = true;
      }
    }
    return dest;
  }
  dest.targetId = null;
  dest.kind = null;
  dest.lead = false;
  pointerPoint(state, player, dest);
  return dest;
}
