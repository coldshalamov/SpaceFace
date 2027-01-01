// src/systems/friendHold.js: the trial of "hold them" and "throw them" (?friendHold=1, off by default).
//
// Press 1: the friend catches what is near the hand, folds it into a knot and carries it there. 1 again,
// or HOLD.seconds, lets go: everything keeps the speed it had. Press 2 with a knot: it leaves straight
// away from the ship, light bodies faster than heavy ones.
//
// The only writer of `state.fields.hold`, which exists only once the trial has been used. Nothing here is
// saved: a load lets go. Bodies move only through the physics queue, as the Plow's do. A light enemy is
// taken as a full body, the way the Rope and telekinesis take it, and goes back into its row when calm.
// Deterministic: nearest first, state.simTime, no rng, and the recorded aim point (never tetherPointer).
import { finite } from '../core/math.js';
import { fieldTouchesHeight } from '../core/fields/fieldKernel.js';
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import { promoteAsteroidFieldRock } from '../world/asteroidField.js';
import { queryPhysicalBodies } from '../combat/physicalEffects.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { ensureCombatant } from '../combat/runtime.js';
import { TUMBLE_STATUS_ID, WEAPON_TUMBLE_KIND } from '../combat/tumbleStatus.js';
import { telekinesisEligible } from '../data/telekinesis.js';
import { stampPlayerThrow } from './collisionConsequences.js';
import { friendHoldOn } from '../core/friendHoldFlag.js';
import { oneFeelCooldownS } from '../data/swarmFeelProfile.js';
import { playerFieldSpec } from '../core/fields/fieldReadModel.js';
import { swarmFieldCooldownScale } from './runModifierReads.js';
import { plowFieldExclusionIds } from './plow.js';
import { pilotPowerCooldownScale, powerContact, powerOutcome } from './powerVerbs.js';

/** First guesses from the plan, then set in the rig (test/friend-hold.test.mjs). */
export const HOLD = Object.freeze({
  seconds: 3.2, bodies: 16, landMinS: 0.06, landMaxS: 0.15,
  force: 16000, accel: 800, helmMass: 100, leanAccel: 160,
  gatherSpeed: 180, omega: 10, gap: 2, width: 130,
  carrySpeed: 280, leash: 360, shipGap: 45, slip: 200,
  throwSpeed: 260, throwMass: 16, stunS: 0.5, throwStunS: 1.2, clearTicks: 30, flyTicks: 120,
});

const massOf = (body) => Math.max(0.1, finite(body.physicsBody?.mass ?? body.mass, 1));
/** What the friend's arm can do to this body, WU/s². */
export const holdAccel = (mass) => Math.min(HOLD.accel, HOLD.force / mass);
/** A knot's launch speed for one body, relative to the ship. */
export const holdThrowSpeed = (mass) => Math.min(HOLD.throwSpeed, HOLD.throwSpeed * Math.sqrt(HOLD.throwMass / mass));

const sameLife = (state, rec) => {
  const body = state.entities?.get(rec.id);
  return body && body.alive !== false && body.pos && body.occupantGeneration === rec.generation ? body : null;
};

/** Pull, Shove and wells leave alone what the Plow or the friend has, and a thrown knot until it is clear of the blast. */
export function heldExclusions(rt, tick, ids) {
  const plow = plowFieldExclusionIds(rt, tick, ids), hold = rt.hold;
  if (!hold) return plow;
  for (const rec of hold.held) ids.add(rec.id);
  if (hold.clearUntil > tick) for (const row of hold.thrown) ids.add(row.id);
  return ids.size ? ids : null;
}

function free(state, body, aloft) {
  return telekinesisEligible(body, state.playerId) && body.type !== 'mine' && body.type !== 'projectile'
    && body.collides !== false && isDynamicPhysicsBodyEntity(body)
    && !body._haul && !body.flags?.docked && !body.data?.craneHeld && !body.data?.orbitHeld && !body.data?.yardReel
    && state.player?.tether?.targetId !== body.id
    && !state.fields?.plow?.held?.some((rec) => rec.id === body.id)
    && !state.player?.telekinesis?.coldHeld?.includes(body.id)
    && fieldTouchesHeight(aloft, body.pos.y, body.radius);
}

/** 1, pressed with empty arms. Returns how many bodies it reached for. */
function startHold({ state, rt, player, spec, helpers }) {
  const center = spec.center, aloft = spec.filters?.planeY;
  const found = queryPhysicalBodies(state, center, spec.radius, helpers, [], {
    excludeId: player.id, collisionRadii: true, readOnly: true, includeAnchored: false, lightRows: HOLD.bodies,
    // A light ship is worth a hand. Its six-second scraps are not.
    contains: (body) => (body.lightRow ? body.type === 'ship' : !state.entities.get(body.id) || free(state, body, aloft)),
  });
  const held = [];
  for (const body of found) {
    if (held.length >= HOLD.bodies) break;
    const far = Math.hypot(body.pos.x - center.x, body.pos.z - center.z) / spec.radius;
    held.push({ id: body.id, generation: body.occupantGeneration ?? null, landed: false,
      at: state.simTime + HOLD.landMinS + (HOLD.landMaxS - HOLD.landMinS) * Math.min(1, far), mass: massOf(body), x: 0, z: 0 });
  }
  if (!held.length) return 0;
  const last = rt.hold;
  rt.hold = { held, x: center.x, z: center.z, vx: finite(player.vel?.x), vz: finite(player.vel?.z),
    radius: 0, side: 0, threwAt: last?.threwAt ?? -1, until: state.simTime + HOLD.seconds, aloft,
    thrown: last?.thrown || [], clearUntil: last?.clearUntil || 0, flyUntil: last?.flyUntil || 0 };
  return held.length;
}

/** An arm arrives: only now does the body belong to the friend. */
function land(state, hold, rec, helpers) {
  let body = state.entities.get(rec.id);
  if (!body) {
    body = typeof rec.id === 'string' && rec.id.startsWith('light:') ? lightGrabOf(state)?.take(rec.id)
      : promoteAsteroidFieldRock(state, rec.id, helpers, 'physical-effect');
  } else if (rec.generation != null && body.occupantGeneration !== rec.generation) return null;
  if (!body || !free(state, body, hold.aloft)) return null;
  rec.id = body.id;
  rec.generation = body.occupantGeneration;
  rec.mass = massOf(body);
  rec.landed = true;
  rec.x = body.pos.x - hold.x;
  rec.z = body.pos.z - hold.z;
  return body;
}

function credit(state, body, tag) {
  recordImpulseProvenance(body, { actorId: state.playerId, weaponId: null, tag, appliedTick: state.tick | 0, magnitude: 0,
    assistChain: { rootActorId: state.playerId, rootVerb: 'power_field', startedTick: state.tick, startedAt: state.simTime, hops: 0 } });
}

/** A ship in the grip has no helm. Its hull keeps the angle it was caught at. */
function loseHelm(state, body, kernel, seconds, source) {
  if (!kernel?.statuses || (body.type !== 'ship' && body.type !== 'drone') || massOf(body) >= HOLD.helmMass) return;
  const now = state.simTime;
  kernel.statuses.schedule(body, ensureCombatant(state, body, kernel.catalog), {
    id: TUMBLE_STATUS_ID, stacks: 1, durationTicks: Math.ceil(seconds * 60), applyTick: state.tick,
    data: { kind: WEAPON_TUMBLE_KIND, source, startedAt: now, until: now + seconds },
  }, { attackerId: state.playerId, actionId: null });
}

// Where each body sits in the knot. Every place falls toward the middle and no two overlap, so a body goes to
// the nearest gap and never has to pass through a neighbour.
function fold(rows, dt) {
  for (const { rec } of rows) {
    const d = Math.hypot(rec.x, rec.z);
    if (d > 0) { const k = Math.min(1, HOLD.gatherSpeed * dt / d, 0.12); rec.x -= rec.x * k; rec.z -= rec.z * k; }
  }
  for (let pass = 0; pass < 4; pass++) for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j];
    let dx = b.rec.x - a.rec.x, dz = b.rec.z - a.rec.z, d = Math.hypot(dx, dz);
    const need = a.body.radius + b.body.radius + HOLD.gap;
    if (d >= need) continue;
    if (d < 1e-3) { dx = Math.cos(i * 2.4); dz = Math.sin(i * 2.4); d = 1; }
    // The heavy one keeps the middle.
    const share = a.rec.mass / (a.rec.mass + b.rec.mass), push = (need - Math.min(d, need)) / d;
    a.rec.x -= dx * push * (1 - share); a.rec.z -= dz * push * (1 - share);
    b.rec.x += dx * push * share; b.rec.z += dz * push * share;
  }
}

/** Where the middle of the knot should go: the hand, kept off the ship and inside the leash, going round the hull. */
function steerPoint(state, hold, player, clear) {
  const aim = state.input?.aimWorld;
  let gx = finite(aim?.x, player.pos.x + Math.cos(player.rot) * clear) - player.pos.x;
  let gz = finite(aim?.z, player.pos.z + Math.sin(player.rot) * clear) - player.pos.z;
  const px = hold.x - player.pos.x, pz = hold.z - player.pos.z, p = Math.hypot(px, pz) || 1;
  let g = Math.hypot(gx, gz);
  if (g < 1e-3) { gx = px / p; gz = pz / p; g = 1; }
  const reach = Math.max(clear, Math.min(HOLD.leash, g));
  gx *= reach / g; gz *= reach / g;
  // Does the straight way cross the hull's circle?
  const dx = gx - px, dz = gz - pz, d2 = dx * dx + dz * dz;
  const t = d2 > 0 ? Math.max(0, Math.min(1, -(px * dx + pz * dz) / d2)) : 0;
  const near = Math.hypot(px + dx * t, pz + dz * t);
  if (near >= clear - 1 || t <= 0) { hold.side = 0; return { x: gx, z: gz }; }
  if (!hold.side) hold.side = px * gz - pz * gx >= 0 ? 1 : -1;
  // Aim a quarter turn ahead along the circle, a little outside it.
  const a = Math.atan2(pz, px) + hold.side * Math.min(0.9, Math.acos(Math.max(-1, Math.min(1, (px * gx + pz * gz) / (p * reach)))));
  const r = Math.max(clear + 4, Math.min(p, clear * 1.25));
  return { x: Math.cos(a) * r, z: Math.sin(a) * r };
}

/** One step of a live knot. Returns null while it holds, or why it ended. */
function tickHold({ state, rt, player, dt, helpers, kernel }) {
  const hold = rt.hold;
  if (!hold || !hold.held.length || !(dt > 0)) return null;
  const landed = [], rows = [];
  for (let i = hold.held.length - 1; i >= 0; i--) {
    const rec = hold.held[i];
    if (!rec.landed) {
      if (state.simTime < rec.at) continue;
      const body = land(state, hold, rec, helpers);
      if (!body) { hold.held.splice(i, 1); continue; }
      credit(state, body, 'friend_hold');
      loseHelm(state, body, kernel, hold.until - state.simTime + HOLD.stunS, 'friend_hold');
      landed.push(powerContact(body, 0, 0, 'capture'));
    }
    const body = sameLife(state, rec);
    if (!body || !free(state, body, hold.aloft)) { hold.held.splice(i, 1); continue; }
    rows.push({ rec, body, accel: holdAccel(rec.mass) });
  }
  if (!hold.held.length) return 'empty';
  if (state.simTime >= hold.until) return 'time';
  if (!rows.length) return null;
  rows.reverse();
  const lean = Math.min(HOLD.leanAccel, Math.max(...rows.map((row) => row.accel)));
  const knot = rows.filter((row) => row.accel >= lean);
  fold(knot, dt);

  // The knot is as quick as its slowest member. One too heavy to carry only leans and is left behind.
  let radius = 0, best = HOLD.accel;
  for (const { rec, body, accel } of knot) {
    best = Math.min(best, accel);
    radius = Math.max(radius, Math.hypot(rec.x, rec.z) + body.radius);
  }
  hold.radius = radius;
  const clear = finite(player.radius, 15) + HOLD.shipGap + Math.min(radius, HOLD.width / 2);
  const to = steerPoint(state, hold, player, clear);
  const svx = finite(player.vel?.x), svz = finite(player.vel?.z);
  const ex = player.pos.x + to.x - hold.x, ez = player.pos.z + to.z - hold.z, far = Math.hypot(ex, ez);
  // Arrive, never overshoot: the speed from which this knot can still stop at the hand.
  const pull = best * 0.75;
  const speed = Math.min(HOLD.carrySpeed, Math.sqrt(2 * pull * 0.6 * far), far * 8);
  let ax = (svx + (far > 0 ? ex / far * speed : 0) - hold.vx) / dt, az = (svz + (far > 0 ? ez / far * speed : 0) - hold.vz) / dt;
  const a = Math.hypot(ax, az);
  if (a > pull) { ax *= pull / a; az *= pull / a; }
  hold.vx += ax * dt; hold.vz += az * dt;
  hold.x += hold.vx * dt; hold.z += hold.vz * dt;

  for (const { rec, body, accel } of rows) {
    if (accel < lean) {
      // Too heavy to carry: it is drawn to the knot's edge, whatever side it is on, never into the middle.
      const ox = body.pos.x - hold.x, oz = body.pos.z - hold.z, o = Math.hypot(ox, oz) || 1;
      const edge = radius + body.radius + HOLD.gap;
      rec.x = ox / o * edge; rec.z = oz / o * edge;
    }
    const bx = hold.x + rec.x - body.pos.x, bz = hold.z + rec.z - body.pos.z;
    // Left behind, by its weight or by a wall: the grip opens.
    if (bx * bx + bz * bz > HOLD.slip * HOLD.slip) {
      hold.held.splice(hold.held.indexOf(rec), 1);
      continue;
    }
    const w = HOLD.omega, d = Math.hypot(bx, bz) || 1;
    // Cross the gap at no more than the gathering speed, then sit in the place without a bounce.
    const want = Math.min(HOLD.gatherSpeed, w * d / 2);
    let fx = ax + 2 * w * (hold.vx + bx / d * want - finite(body.vel?.x));
    let fz = az + 2 * w * (hold.vz + bz / d * want - finite(body.vel?.z));
    const f = Math.hypot(fx, fz);
    if (f > accel) { fx *= accel / f; fz *= accel / f; }
    queuePhysicsImpulse(body, { x: fx * dt * rec.mass, z: fz * dt * rec.mass }, { tick: state.tick, provenance: 'plow_hold' });
  }
  if (landed.length) hold.landed = landed;
  return null;
}

/** Which way a throw goes: out along the line from the ship through the hand. A knot still on its way to the
 *  hand converges on that line instead of flying beside it, and never by way of the ship. */
function throwDir(state, hold, player) {
  const px = hold.x - player.pos.x, pz = hold.z - player.pos.z, p = Math.hypot(px, pz) || 1, aim = state.input?.aimWorld;
  const gx = finite(aim?.x, hold.x) - player.pos.x, gz = finite(aim?.z, hold.z) - player.pos.z, g = Math.hypot(gx, gz);
  if (g > 1 && px * gx + pz * gz > 0) {
    const far = Math.max(g, p) + 200, dx = gx / g * far - px, dz = gz / g * far - pz, d = Math.hypot(dx, dz);
    return { x: dx / d, z: dz / d };
  }
  return { x: px / p, z: pz / p };
}

/** Let go (1 again, the time, or anything that stops the friend), or throw (2). Returns the bodies as contacts. */
function endHold({ state, rt, player, kernel, thrown = false }) {
  const hold = rt.hold, contacts = [];
  if (!hold) return contacts;
  const dir = thrown ? throwDir(state, hold, player) : null;
  const svx = finite(player?.vel?.x), svz = finite(player?.vel?.z);
  hold.thrown.length = 0;
  for (const rec of hold.held) {
    const body = rec.landed && sameLife(state, rec);
    if (!body) continue;
    const vx = finite(body.vel?.x), vz = finite(body.vel?.z);
    let jx = 0, jz = 0;
    if (thrown) {
      const speed = holdThrowSpeed(rec.mass);
      jx = svx + dir.x * speed - vx;
      jz = svz + dir.z * speed - vz;
      if (!queuePhysicsImpulse(body, { x: jx * rec.mass, z: jz * rec.mass }, { tick: state.tick, provenance: 'friend_throw' })) continue;
    }
    loseHelm(state, body, kernel, thrown ? HOLD.throwStunS : HOLD.stunS, 'friend_throw');
    credit(state, body, thrown ? 'friend_throw' : 'friend_hold');
    // Let go in the middle of a swing and it flies on as his throw, as a cut Rope does.
    stampPlayerThrow(state, body);
    hold.thrown.push({ id: body.id, generation: body.occupantGeneration });
    contacts.push(powerContact(body, jx, jz, thrown ? 'launch' : 'release'));
  }
  if (thrown) Object.assign(hold, { dir, threwAt: state.tick, glowUntil: state.simTime + 1 });
  hold.held.length = 0;
  hold.clearUntil = (state.tick | 0) + HOLD.clearTicks;
  hold.flyUntil = (state.tick | 0) + HOLD.flyTicks;
  return contacts;
}

/** Keys 1 and 2 while the trial is on. 1 is the grip and never a well. 2 throws the knot even while Shove is
 *  still coming back, and is Shove as well when it is ready. `fields` is the fields system that read the keys. */
export function friendHoldKeys(fields, state, rt, actions) {
  if (!friendHoldOn(state)) return;
  const player = fields._player(state), now = state.simTime;
  if (fields._deployBlocked(state, player)) return;
  const live = rt.hold?.held.length > 0;
  if (actions.deployWell) {
    actions.deployWell = false;
    const readyAt = rt.cooldowns.well || 0;
    if (live) finish(fields, state, rt, 'released');
    else if (now < readyAt) {
      rt.lastDenial = { kind: 'well', reason: 'cooldown', at: now, readyAt };
      fields.bus.emit('fields:deployDenied', { kind: 'well', reason: 'cooldown', readyAt });
      powerOutcome(fields.bus, state, 'pull', 'cooldown', { readyAt });
    } else {
      const spec = playerFieldSpec('well', player, state);
      if (startHold({ state, rt, player, spec, helpers: fields.helpers })) {
        rt.cooldowns.well = now + oneFeelCooldownS('well') * swarmFieldCooldownScale(state) * pilotPowerCooldownScale(state, 'pull');
        rt.lastDenial = null;
        fields.bus.emit('audio:cue', { id: 'sfx_field_deploy_well', position: { x: rt.hold.x, z: rt.hold.z } });
      } else powerOutcome(fields.bus, state, 'pull', 'miss', { pos: spec.center });
    }
  }
  if (actions.deployRepulsor && rt.hold?.held.length > 0) {
    finish(fields, state, rt, 'launched');
    if (now < (rt.cooldowns.repulsor || 0)) actions.deployRepulsor = false;
  }
}

function finish(fields, state, rt, result) {
  const thrown = result === 'launched';
  const contacts = endHold({ state, rt, player: fields._player(state), kernel: fields._combatKernel, thrown });
  const pos = { x: rt.hold.x, z: rt.hold.z };
  powerOutcome(fields.bus, state, thrown ? 'shove' : 'pull', contacts.length ? result : 'folded',
    { contacts, pos, readyAt: rt.cooldowns.well });
  // Heard as Shove until the friend has a sound of its own.
  if (thrown && contacts.length) fields.bus.emit('audio:cue', { id: 'sfx_field_deploy_repulsor', position: pos });
}

export function stepFriendHold(fields, state, rt, dt) {
  if (!rt.hold.held.length) return;
  const player = fields._player(state);
  if (fields._deployBlocked(state, player)
      || tickHold({ state, rt, player, dt, helpers: fields.helpers, kernel: fields._combatKernel })) {
    return finish(fields, state, rt, 'released');
  }
  const { landed } = rt.hold;
  if (!landed) return;
  delete rt.hold.landed;
  powerOutcome(fields.bus, state, 'pull', 'captured', { contacts: landed, pos: { x: rt.hold.x, z: rt.hold.z }, readyAt: rt.cooldowns.well });
}

export const letHoldGo = (fields, state, rt) => { if (rt.hold?.held.length) finish(fields, state, rt, 'released'); };
/** The press already threw a knot: Shove's own front touching nothing more is no miss. */
export const knotJustThrown = (state) => state.fields?.hold?.threwAt === state.tick;
