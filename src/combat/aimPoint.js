// One aim point (sel.targeting S3). Where the pilot is aiming, as one answer for every reader:
//   a locked hostile  -> the point where a round fired now meets it (solveLeadSolution at the
//                        current gun's projectile speed), kind 'hostile', lead true
//   a locked object   -> its position, kind 'object'
//   nothing locked    -> the pointer (state.input.aimWorld), kind null
// Guns, powers, the Line latch, the telekinesis throw, the aim assist and the reticle read this and
// nothing else; they keep no picker of their own. Pure and allocation-free when `out` is passed.
// The lock itself is made by combat/targetSelect.js (Tab / Shift-Tab) and read from
// state.player.targetId. The one write is `publishAimLead` below: the sim's lead, offered to the
// readers that live off the sim thread (the HUD, the radar, the reticle) as a mirrored offset.
import { finite } from '../core/math.js';
import { flightSocket, playerAimLeadSpeed, primaryProjectileMount, solveMountLead } from './aimAssist.js';
import { modelTruthShotOrigin } from '../data/modelTruth.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { concealedFromPlayer, selectionIsRecycled } from './targetIdentity.js';
import { occupantGenerationOf } from '../core/entity.js';
import { bodyOf } from '../core/battle/lightGrab.js';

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
  const e = bodyOf(state, id);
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
  const dest = out || { x: 0, z: 0, targetId: null, targetGeneration: null, kind: null, lead: false };
  const player = playerOf(state);
  const body = lockedBody(state);
  const spatial = !!(player?._chaseFlight || player?.pos?.y || body?._chaseFlight || body?.pos?.y);
  if (!spatial && dest.y != null) delete dest.y;
  if (body && player && player.pos) {
    const kind = lockedKind(state, body);
    dest.targetId = body.id;
    dest.targetGeneration = occupantGenerationOf(body) ?? null;
    dest.kind = kind;
    dest.lead = false;
    dest.x = body.pos.x;
    dest.z = body.pos.z;
    if (spatial) dest.y = body.pos.y || 0;
    if (kind === 'hostile') {
      const mount = primaryProjectileMount(state);
      const origin = flightSocket(player, mount && modelTruthShotOrigin(player, mount));
      const solution = solveMountLead(origin, player.vel, body, playerAimLeadSpeed(state), true, spatial);
      if (solution.valid && solution.aimPoint) {
        dest.x = solution.aimPoint.x;
        dest.z = solution.aimPoint.z;
        if (spatial) dest.y = solution.aimPoint.y;
        dest.lead = true;
      }
    }
    return dest;
  }
  dest.targetId = null;
  dest.targetGeneration = null;
  dest.kind = null;
  dest.lead = false;
  pointerPoint(state, player, dest);
  if (spatial) dest.y = state.input?.aimWorld?.y ?? player?.pos?.y ?? 0;
  return dest;
}

const _lead = { x: 0, z: 0, targetId: null, targetGeneration: null, kind: null, lead: false };

function ensureAimLeadRecord(player) {
  let rec = player.aimLead;
  if (!rec || typeof rec !== 'object') {
    rec = player.aimLead = {
      targetId: null,
      targetGeneration: null,
      kind: null,
      targetX: null,
      targetZ: null,
      aimX: 0,
      aimZ: 0,
      dx: 0,
      dz: 0,
      valid: false,
    };
  }
  return rec;
}

/** Clear the mirrored aim/target record on mode, dock or save transitions. */
export function resetAimLead(state) {
  const player = state && state.player;
  if (!player || !player.aimLead || typeof player.aimLead !== 'object') return null;
  const rec = player.aimLead;
  rec.targetId = null;
  rec.targetGeneration = null;
  rec.kind = null;
  rec.targetX = null;
  rec.targetZ = null;
  rec.aimX = 0;
  rec.aimZ = 0;
  if (rec.aimY != null) delete rec.aimY;
  rec.dx = 0;
  rec.dz = 0;
  rec.valid = false;
  return rec;
}

/**
 * Publish the sim's accepted target identity, target position, aim position and lead offset as
 * `state.player.aimLead`. The mirror carries it (a record far under 1 KB) so the HUD, the radar
 * and the reticle read the exact target and aim the guns use — pinned to the occupant generation
 * across incoming replies — instead of each solving their own. Unsaved: the save writer drops it
 * and the next tick rebuilds it. Deterministic: a pure function of the state.
 */
export function publishAimLead(state) {
  const player = state && state.player;
  if (!player) return null;
  const rec = ensureAimLeadRecord(player);
  const aim = resolveAimPoint(state, _lead);
  const body = lockedBody(state);
  rec.aimX = aim.x;
  rec.aimZ = aim.z;
  if (aim.y != null) rec.aimY = aim.y;
  else if (rec.aimY != null) delete rec.aimY;
  if (body) {
    rec.targetId = body.id;
    rec.targetGeneration = occupantGenerationOf(body) ?? null;
    rec.kind = aim.kind;
    rec.targetX = body.pos.x;
    rec.targetZ = body.pos.z;
    if (aim.kind === 'hostile' && aim.lead) {
      rec.dx = aim.x - body.pos.x;
      rec.dz = aim.z - body.pos.z;
      rec.valid = true;
    } else {
      rec.dx = 0;
      rec.dz = 0;
      rec.valid = false;
    }
  } else {
    rec.targetId = null;
    rec.targetGeneration = null;
    rec.kind = null;
    rec.targetX = null;
    rec.targetZ = null;
    rec.dx = 0;
    rec.dz = 0;
    rec.valid = false;
  }
  return rec;
}
