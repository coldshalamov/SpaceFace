// Combat target assist runs by default from the selected hostile. G separately enables the
// relative dynamic combat stick; Backspace releases the combat lock for free aim.
//
// THREE SEPARATE FACTS. Holding an enemy does not aim at it: a pilot swings A into B while shooting
// B, or lights the fire pot beside it.
//   state.player.targetId        — the player's SELECTION (panel, hails, wing orders). Never written here.
//   state.player.tether.targetId — the ATTACHED BODY, what the Massline is physically on.
//   resolvePlayerGunTarget()     — the GUN TARGET, derived below. The fire path, missile lock,
//                                  auto-aim and lead all ask it, so they cannot drift apart.
// A roped hostile is the gun target only when the pilot is aiming at it:
//   assist off, or a deflected stick        never: the shot is free
//   it is the locked hostile                yes
//   a live pointer, another hostile locked  no: that lock leads, as it does without a Rope
//   a live pointer, no hostile locked       only while the pointer is on its hull
//   no manual aim (idle pad, G, no pointer) yes, unless the pilot pressed a lock on another hostile.
//                                           G and an idle pad pick the nearest hostile by themselves,
//                                           and that pick must not take the guns off the catch.
import { finite } from '../core/math.js';
import { applyAimAssist, playerAimLeadSpeed } from './aimAssist.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { wrapAngle } from '../core/rng.js';
import { solveTetherLeadSolution, orbitalConstraintState, masslineOwnsGuns } from './tetherFireControl.js';
import { observeSelection } from './targetIdentity.js';
import { lockedHostileBody, resolveAimPoint } from './aimPoint.js';
import { selectionMadeByPlayerEdge } from './targetSelect.js';
import { isModelTruthCensusLoaded, modelTruthPlanarRadius, modelTruthSkinPrimitives } from '../data/modelTruth.js';
import { skinContains } from '../data/modelTruthMath.js';

export const AUTO_TARGET_REFRESH_S = 0.12;
const AUTO_TARGET_HEADING_SOFT_ANGLE = 0.42;

// VERB-17: the assist has an off and a strength (`settings.gameplay.targetAssistStrength`,
// Gameplay row beside the orbit assist). Full is today's authored correction — the default,
// so nothing already flying changes. Off yields zero aim correction; light/standard track
// the same solution lazily by converging a fraction of the remaining error per tick.
export const TARGET_ASSIST_SCALES = Object.freeze({ full: 1, standard: 0.75, light: 0.4, off: 0 });

/** 0..1 fraction of the aim correction applied this tick. Unknown values fail to full. */
export function targetAssistScale(state) {
  const key = state && state.settings && state.settings.gameplay
    ? state.settings.gameplay.targetAssistStrength
    : undefined;
  if (key == null) return 1;
  const scale = TARGET_ASSIST_SCALES[key];
  return typeof scale === 'number' ? scale : 1;
}


export function createAutoTargetRuntime() {
  return { refreshT: 0 };
}

export function toggleAutoTarget(state, bus, runtime = createAutoTargetRuntime()) {
  const inp = state && state.input;
  if (!inp) return false;
  inp.autoFire = !inp.autoFire;
  if (inp.autoFire) {
    runtime.refreshT = AUTO_TARGET_REFRESH_S;
    // The stick's body to follow comes from targetSelect.tickSelection (nearest hostile, unless the
    // pilot cleared the lock or turned the assist off).
  } else {
    runtime.refreshT = 0;
    if (inp.autoAim && inp.targetAssistDisabled === true) inp.autoAim = null;
  }
  if (bus) {
    bus.emit('toast', {
      text: inp.autoFire ? 'Combat stick ON' : 'Combat stick OFF',
      kind: 'info',
      ttl: 2,
    });
  }
  return inp.autoFire;
}

/**
 * The live hostile ship/drone on the player's Massline, or null: the body the guns MAY lead on the
 * Rope's arc. Rocks, friendlies, dead hulls and recycled ids never qualify.
 */
function ropedHostile(state) {
  const tether = state && state.player && state.player.tether;
  if (!tether || tether.targetId == null) return null;
  if (!state.entities || !state.entities.get) return null;
  const e = state.entities.get(tether.targetId);
  const player = state.entities.get(state.playerId);
  if (!e || !player) return null;
  const generation = e.occupantGeneration;
  if (generation && tether.targetGeneration && generation !== tether.targetGeneration) return null;
  if (generation && tether.attachmentId != null && state.combat?.attachments) {
    const attachments = state.combat.attachments;
    const a = attachments.byId?.[tether.attachmentId] ?? attachments[tether.attachmentId];
    if (a?.targetId === e.id && a.targetGeneration && generation !== a.targetGeneration) return null;
  }
  return masslineOwnsGuns(tether, e, isHostileToPlayer(e, player.team, state)) ? e : null;
}

// The same live-pointer test the mounts converge on (weapons.freeAimPoint). A stick, the G combat
// stick and an untouched input record supply no point.
function livePointer(input) {
  const point = input?.aimWorld;
  return input?.aimIntentActive && !input.aimFromStick && !input.autoFire
    && Number.isFinite(point?.x) && Number.isFinite(point.z) ? point : null;
}

// The measured hull at its live pose, with no margin. A body with no measured skin is its own circle.
function pointerOnHull(entity, point) {
  const measured = isModelTruthCensusLoaded();
  const reach = Math.max(finite(entity.radius), measured ? modelTruthPlanarRadius(entity) : 0);
  // In the chase view the pointer has a height, and can pass over a hull without touching it.
  if (Number.isFinite(point.y) && Math.abs(point.y - finite(entity.pos.y)) > reach) return false;
  const distance = Math.hypot(point.x - entity.pos.x, point.z - entity.pos.z);
  if (distance > reach * 2) return false; // clear of any hull, before building its shapes
  const skin = measured && modelTruthSkinPrimitives(entity);
  return skin ? skinContains(point.x, point.z, skin) : distance <= finite(entity.radius);
}

/**
 * The roped hostile while the pilot is aiming at it, or null: the case that takes the Rope's
 * constrained lead. See the table at the top of this file.
 * `lockIsDeliberate` is for a reader on the page, where the press that made a lock is not
 * remembered (targetTruth.js). The sim leaves it out.
 */
export function tetheredGunTarget(state, lockIsDeliberate) {
  const roped = ropedHostile(state);
  if (!roped) return null;
  const inp = state.input;
  if (inp?.targetAssistDisabled === true || inp?.aimFromStick === true || targetAssistScale(state) <= 0) return null;
  const locked = lockedHostileBody(state);
  if (locked && locked.id === roped.id) return roped;
  const point = livePointer(inp);
  if (point) return !locked && pointerOnHull(roped, point) ? roped : null;
  return locked && (lockIsDeliberate ?? selectionMadeByPlayerEdge(state)) ? null : roped;
}

/**
 * The single answer to "what are the player's guns shooting at", or null when only the pointer or
 * the stick says. Pure read — never writes state.player.targetId.
 */
export function resolvePlayerGunTarget(state, lockIsDeliberate) {
  return tetheredGunTarget(state, lockIsDeliberate) || lockedHostileBody(state);
}

// Representative projectile speed for the SHIP-LEVEL aim angle and the reticle lead pip — the
// primary (first) mount, deliberately, because the pip can only draw one lead and the primary is the
// gun the player reads as "mine". This is NOT the whole battery's solution: a mixed battery
// (pulse 320 / autocannon 420 / railgun 700) re-solves per mount inside
// weapons._serviceProjectileWeapon, which is why tickAutoTarget publishes `input.autoAim` below.
export function playerLeadSpeed(state) {
  return playerAimLeadSpeed(state);
}

export function computeLockedLeadPoint(state) {
  const tethered = tetheredGunTarget(state);
  if (!tethered) {
    // The one aim point: a locked hostile's lead, from combat/aimPoint.js.
    const aim = resolveAimPoint(state);
    return aim.kind === 'hostile' ? { x: aim.x, z: aim.z } : null;
  }
  const player = state && state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos || !tethered.pos) return tethered.pos || null;
  const shooter = { pos: player.pos, vel: player.vel || { x: 0, z: 0 }, mass: player.mass };
  const victim = { pos: tethered.pos, vel: tethered.vel || { x: 0, z: 0 }, mass: tethered.mass };
  // A hostile on the Line that is arcing about us: the pip must show the SAME constrained solution
  // the fire path uses (a linear lead over a circular solve is the reticle lying).
  const angle = solveTetherLeadSolution(shooter, victim, playerLeadSpeed(state), {
    taut: orbitalConstraintState(shooter, victim).constrained, stabilized: true,
  }).angle;
  const distance = Math.hypot(tethered.pos.x - player.pos.x, tethered.pos.z - player.pos.z) || 180;
  return {
    x: player.pos.x + Math.cos(angle) * distance,
    z: player.pos.z + Math.sin(angle) * distance,
  };
}

export function tickAutoTarget(state, dt, bus, runtime = createAutoTargetRuntime()) {
  const inp = state && state.input;
  // Clear only when the marker is actually present: assigning `null` unconditionally would mint the
  // key on every input object in the game and change the 47-A snapshot hash for a field nothing in
  // that replay reads.
  if (!inp || (state.mode && state.mode !== 'flight')
    || inp.blocked || state.ui?.screenStack?.length) {
    if (inp && inp.autoAim) inp.autoAim = null;
    runtime.refreshT = 0;
    return;
  }
  const player = state.entities && state.entities.get(state.playerId);
  if (!player || !player.pos) {
    if (inp.autoAim) inp.autoAim = null;
    return;
  }
  // Packet 02: bind the selection to its occupant and keep the sensor fix / last-known mark fresh
  // even when no HUD is mounted. Runtime memory only — GameState is untouched.
  observeSelection(state);

  const target = (inp.targetAssistDisabled === true || targetAssistScale(state) <= 0)
    ? null
    : resolvePlayerGunTarget(state);
  let assisted = null;
  // Mouse aim is the cursor's truth (W-1, 2026-12-06): with nothing locked the shot goes where the
  // cursor points, so a pilot can shoot the rock beside a Wasp, whatever is on the Rope. A locked
  // hostile, or a roped one under the pointer, is led. A pad or touch pilot with the aim stick idle has
  // no cursor, so their guns keep leading the target; a deflected stick has its own cone assist.
  if (target && !inp.aimFromStick) {
    const lead = computeLockedLeadPoint(state) || target.pos;
    const scale = targetAssistScale(state);
    assisted = applyAimAssist({
      state,
      player,
      target,
      device: 'mouse',
      targetLockOn: true,
      aimWorld: inp.aimWorld,
      currentAngle: inp.aimAngle,
      strengthScale: scale,
      leadPoint: lead,
    });
    if (assisted) {
      inp.aimAngle = assisted.angle;
      // The pointer (inp.aimWorld) is never overwritten: it is the raw pointer, and every reader asks
      // combat/aimPoint.resolveAimPoint for the aim point.
    }
  }
  // Publish WHOSE lead this aim angle is. inp.aimAngle can only carry one solution, and it is the
  // primary mount's; a mixed battery gimbaled to it fires every other barrel on the wrong intercept.
  // weapons re-solves per mount when this marker is present, and ONLY then — an aim angle the player
  // set with the cursor must never be silently re-led out from under their hand.
  // Transient per-frame aim provenance, never serialized: mutated in place so a 60 Hz auto-target
  // hold allocates nothing.
  if (assisted) {
    const marker = inp.autoAim && typeof inp.autoAim === 'object'
      ? inp.autoAim
      : (inp.autoAim = { targetId: null, leadSpeed: 0 });
    marker.targetId = target.id;
    marker.leadSpeed = playerLeadSpeed(state);
  } else if (inp.autoAim) {
    inp.autoAim = null;
  }

  const vector = inp.autoTargetVector;
  if (inp.autoFire && vector && vector.active
    && !inp.brake && !inp.actions?.brake && !inp.manualFlightInput) {
    const rawX = finite(vector.worldX);
    const rawZ = finite(vector.worldZ);
    const length = Math.hypot(rawX, rawZ);
    const magnitude = Math.max(0, Math.min(1,
      Number.isFinite(vector.magnitude) ? vector.magnitude : length));
    if (length > 1e-6 && magnitude > 0) {
      applyWorldFlightCommand(
        inp,
        player,
        rawX / length,
        rawZ / length,
        magnitude,
        rawX / length,
        rawZ / length,
        Math.sqrt(magnitude),
      );
    }
  }
}

function applyWorldFlightCommand(inp, player, worldX, worldZ, magnitude, headingX = worldX, headingZ = worldZ, turnScale = 1) {
  const rotation = finite(player.rot);
  const forwardX = Math.cos(rotation);
  const forwardZ = Math.sin(rotation);
  const rightX = -forwardZ;
  const rightZ = forwardX;
  inp.moveZ = Math.max(-1, Math.min(1,
    (worldX * forwardX + worldZ * forwardZ) * magnitude));
  inp.moveX = Math.max(-1, Math.min(1,
    (worldX * rightX + worldZ * rightZ) * magnitude));
  const desiredHeading = Math.atan2(headingZ, headingX);
  const headingError = wrapAngle(desiredHeading - rotation);
  inp.turnIntent = Math.max(-1, Math.min(1,
    headingError / AUTO_TARGET_HEADING_SOFT_ANGLE)) * Math.max(0, Math.min(1, finite(turnScale, 1)));
}
