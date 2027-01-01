// A ram hull arms its blade on a dash or a straight run at speed.
// Swarm's Plating 3 hangs one on any hull for as long as boost is held.
// While it is armed, a body the blade meets leaves as the pilot's thrown body. Which inch of the
// blade met it decides the lane: the centre sends it straight ahead, a cheek peels it outward.
//
// The blade is part of the hull's measured outline, so everything here starts from a
// native contact. The solver has already answered that contact when it is published, so the charge
// remembers the speed it went into the step with and asks for one impulse to carry on through.
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { holdLentSpeed } from '../core/flight/lentSpeed.js';
import { HAUL } from '../data/haul.js';
import { SWARM_PLATING_BLADE, SWARM_PLATING_BLADE_RANK, SWARM_RANK_PLATING_ID, swarmRunRank } from '../data/swarmRanks.js';
import { noteHaulScrap } from './haulState.js';

import { BOW, GLANCE, bowForFit } from '../core/flight/bow.js';
import { heldAhead, heldTurn } from '../core/flight/kick.js';
import { pilotBowReady, spendPilotLaunch } from './pilotStrike.js';

// Both solvers leave the first ship alive for what it hits next.
export const BLADE_SPARES = 0.1;
const CHARGES = new WeakMap();
const num = (value) => Number(value) || 0;

const bladeOf = (body) => body?.data?.derived?.signature?.blade || null;
const plated = (state) => swarmRunRank(state.run, SWARM_RANK_PLATING_ID) >= SWARM_PLATING_BLADE_RANK;
const massOf = (body) => num(body.physicsBody?.mass) || num(body.mass) || 1;

/** A dash has a timed charge. A run-up earns the next step from its actual approach speed. */
export function armBlade(state, player, blade = player && player.alive !== false && bladeOf(player), rolling = false) {
  if (!blade) return false;
  CHARGES.set(state, {
    blade, generation: player.occupantGeneration ?? null, until: num(state.simTime) + blade.armS, rolling,
    vx: num(player.vel?.x), vz: num(player.vel?.z), asked: false, thrown: 0,
  });
  return true;
}

function runningStraight(player, blade) {
  if (!(blade?.runUpSpeed > 0)) return false;
  const vx = num(player.vel?.x), vz = num(player.vel?.z);
  const cos = Math.cos(num(player.rot)), sin = Math.sin(num(player.rot));
  const forward = vx * cos + vz * sin;
  return forward >= blade.runUpSpeed && Math.abs(vz * cos - vx * sin) <= forward * blade.maxSlipRatio;
}

/** Is the bow armed for this step? The solver reads the same mark (pilotBlow in contactResponse.js). */
export function bowArmedNow(state, player) {
  return player._bowTick === state.tick;
}

/**
 * Once a tick, just before physics. A brief flash on the cheek teeth marks the instant
 * a run-up engages. This confers none of Plating 3's damage protection.
 */
export function rememberBladeVelocity(state) {
  const player = state.entities.get(state.playerId);
  let shown = null;
  const prior = CHARGES.get(state);
  if (prior && (!player || player.alive === false || prior.generation !== (player.occupantGeneration ?? null)
    || (!prior.rolling && num(state.simTime) > prior.until))) CHARGES.delete(state);
  if (!player || player.alive === false) return null;
  const ready = pilotBowReady(state, player);
  if (ready) player._bowTick = state.tick;
  const live = CHARGES.get(state);
  if (player.flags?.boosting === true && plated(state)) {
    const until = num(state.simTime) + SWARM_PLATING_BLADE.armS;
    if (!live || state.tick % SWARM_PLATING_BLADE.showTicks === 0) shown = { trick: 'plate', fresh: !live };
    if (!live || live.rolling) armBlade(state, player, bladeOf(player) || SWARM_PLATING_BLADE);
    else if (live.until < until) live.until = until;
  } else if (!live || live.rolling) {
    const fitted = bladeOf(player);
    const blade = runningStraight(player, fitted) ? fitted
      : !fitted && ready ? bowForFit(player.data?.derived) : null;
    if (!blade) {
      if (live) CHARGES.delete(state);
      return null;
    }
    const fresh = !live || live.blade !== blade;
    if (fresh) armBlade(state, player, blade, true);
    if (blade === BOW) {
      if (fresh || state.tick % 5 === 0) shown = { trick: 'bow', fresh };
    } else if (fresh) shown = { trick: 'plate', fresh: true };
  }
  const charge = CHARGES.get(state);
  if (!charge) return shown;
  player._bowTick = state.tick;
  if (!charge.asked) {
    charge.vx = num(player.vel?.x);
    charge.vz = num(player.vel?.z);
  }
  charge.asked = false;
  return shown;
}

/**
 * Plating 3: while boost is held, a wall (no `other`) or anything the blade can throw does the pilot's
 * hull no harm. Only the bow is covered: a ship that rams your side or your tail still hurts. Read
 * from the boost, not the charge: a wall has already ended the charge by now.
 */
export function plateTakesIt(state, other = null) {
  const player = state.entities.get(state.playerId);
  if (player?.flags?.boosting !== true || !plated(state)) return false;
  if (!other) return true;
  const { maxMassRatio } = bladeOf(player) || SWARM_PLATING_BLADE;
  const dx = num(other.pos?.x) - num(player.pos.x), dz = num(other.pos?.z) - num(player.pos.z);
  const ahead = dx * Math.cos(num(player.rot)) + dz * Math.sin(num(player.rot));
  return ahead >= 0 && (isDynamicPhysicsBodyEntity(other) && massOf(other) <= maxMassRatio * massOf(player));
}

export function ordinaryBowArmed(state) {
  return CHARGES.get(state)?.blade === BOW;
}

/** Give the light table the same live charge as the full solver. */
export function fittedBladeCharge(state, player) {
  const charge = CHARGES.get(state);
  if (!charge || charge.blade === BOW || !player || player.alive === false
    || charge.generation !== (player.occupantGeneration ?? null)) return null;
  return charge;
}

// Blood owns the throw. The running count also includes full-size ships in this pass.
export function noteBladeThrow(state, player) {
  const charge = fittedBladeCharge(state, player);
  return charge ? ++charge.thrown : 0;
}

/** Leave this step at (x, z): one impulse over what the solver, or an earlier ask, left behind. */
function carryOn(charge, player, x, z, tick) {
  const from = charge.asked ? { x: charge.vx, z: charge.vz } : player.vel;
  const mass = massOf(player);
  queuePhysicsImpulse(player, { x: (x - num(from.x)) * mass, y: 0, z: (z - num(from.z)) * mass },
    { tick, kind: 'blade_carry', actorId: String(player.id) });
  holdLentSpeed(player, Math.hypot(x, z));
  charge.vx = x;
  charge.vz = z;
  charge.asked = true;
}

/** A plow this fast breaks a ship of its own weight at burstSpeed and a lighter one sooner, down to 1 / BURST_LIGHT of it. */
const BURST_LIGHT = 1.4;
function bursts(blade, speed, mass, own) {
  return blade.burstSpeed > 0 && speed * Math.min(BURST_LIGHT, Math.sqrt(own / mass)) >= blade.burstSpeed;
}

/**
 * The pilot drove into a ship too heavy for his bow. The two part by one equal and opposite push: a little back
 * off each other, and more to the sides, so he goes past. A blow that is already sliding them past is left alone.
 * Square on, he goes to the side he is steering for, or the one he is on. (nx, nz) points from him to it.
 */
export function glanceOff(player, target, closing, nx, nz, tick) {
  const own = massOf(player), mass = massOf(target), shared = own * mass / (own + mass);
  if (!(closing >= GLANCE.minClosing) || mass <= own * BOW.maxMassRatio) return;
  const vx = num(target.vel?.x) - num(player.vel?.x), vz = num(target.vel?.z) - num(player.vel?.z);
  const beside = (num(target.pos.z) - num(player.pos.z)) * nx - (num(target.pos.x) - num(player.pos.x)) * nz;
  const slide = vz * nx - vx * nz, want = closing * GLANCE.aside; // where it goes, seen along the blow: + is right
  if (Math.abs(slide) >= want) return;
  const side = -heldTurn(player) || Math.sign(beside) || 1;
  const back = Math.max(0, closing * GLANCE.back - (vx * nx + vz * nz)) * shared;
  const aside = (want * side - slide) * shared;
  const x = nx * back - nz * aside, z = nz * back + nx * aside, actorId = String(player.id);
  queuePhysicsImpulse(target, { x, y: 0, z }, { tick, kind: 'glance', actorId });
  queuePhysicsImpulse(player, { x: -x, y: 0, z: -z }, { tick, kind: 'glance', actorId });
}

/** He is still against a ship that heavy and still pushing. It gives way sideways, or its guns have him for free. */
export function slipOff(player, target, tick) {
  const own = massOf(player), mass = massOf(target);
  if (mass <= own * BOW.maxMassRatio || !(heldAhead(player) || player.flags?.boosting === true)) return;
  const cos = Math.cos(num(player.rot)), sin = Math.sin(num(player.rot));
  const dx = num(target.pos.x) - num(player.pos.x), dz = num(target.pos.z) - num(player.pos.z);
  const vx = num(target.vel?.x) - num(player.vel?.x), vz = num(target.vel?.z) - num(player.vel?.z);
  if (dx * cos + dz * sin <= 0 || -(vx * cos + vz * sin) > GLANCE.slip / 2) return; // behind him, or he is getting by
  const slide = vz * cos - vx * sin, side = -heldTurn(player) || Math.sign(dz * cos - dx * sin) || 1;
  const push = Math.min(GLANCE.slipStep, GLANCE.slip - slide * side) * side * own * mass / (own + mass);
  if (!(push * side > 0)) return;
  const actorId = String(player.id);
  queuePhysicsImpulse(target, { x: -sin * push, y: 0, z: cos * push }, { tick, kind: 'glance', actorId });
  queuePhysicsImpulse(player, { x: sin * push, y: 0, z: -cos * push }, { tick, kind: 'glance', actorId });
}

/** Whether this charge breaks what it meets in the light table, where everything is under half a plow's weight. */
export function chargeBursts({ blade }, player) {
  const own = num(player.data?.derived?.operationalMass) || massOf(player), yaw = num(player.rot);
  return bursts(blade, num(player.vel?.x) * Math.cos(yaw) + num(player.vel?.z) * Math.sin(yaw), own / BURST_LIGHT ** 2, own);
}

/**
 * The pilot's hull met `target`. Null when the blade had nothing to do with it. Otherwise
 * `{ stopped, side, speed, count, bursts }`: `stopped` when the body was too heavy and ended the charge, `side`
 * -1 / 0 / 1 for the cheek or the centre tooth, `speed` what the body leaves with, `bursts` when a ship breaks
 * on it instead of being thrown. `closing` is how hard
 * the two came together along the contact.
 */
export function bladeContact(state, player, target, pos, closing, tick) {
  const charge = CHARGES.get(state);
  if (!charge || !target || !pos) return null;
  const line = state.player?.tether;
  if (line?.active && line.targetId === target.id) return null;      // the trailer never hits its own truck
  const { blade } = charge;
  const starter = blade === BOW;
  // A slingshot approaches sideways. Hit along the flight path even when the
  // pilot is still pointing at the anchor or aiming the gun behind the ship.
  const heading = starter ? Math.atan2(charge.vz, charge.vx) : num(player.rot);
  const cos = Math.cos(heading), sin = Math.sin(heading);
  const dx = num(pos.x) - num(player.pos.x), dz = num(pos.z) - num(player.pos.z);
  const reach = num(player.physicsBody?.radius) || num(player.radius) || 1;
  const across = (dz * cos - dx * sin) / (reach * blade.halfWidth);
  // The hull has moved a step past the point by now, so the bow half of it counts as the blade.
  if ((dx * cos + dz * sin) / reach < -0.25 || Math.abs(across) > 1.15) return null;

  // What the blade was doing when it arrived. A second body in the same step meets what is left of it.
  const fixed = !isDynamicPhysicsBodyEntity(target);
  const speed = charge.vx * cos + charge.vz * sin;
  const mass = massOf(target), own = num(player.data?.derived?.operationalMass) || massOf(player);
  // Scraping along a wall is not running into it: the charge goes on.
  if (speed < blade.minClosing || ((fixed || charge.rolling) && num(closing) < blade.minClosing)) return null;
  if (!fixed && mass < HAUL.looseMinMass) {
    // A shard off the last ship: the hull goes through it, and it is nobody's throw.
    noteHaulScrap(state, player, target);
    carryOn(charge, player, charge.vx, charge.vz, tick);
    return null;
  }
  if (fixed || mass > blade.maxMassRatio * own) {
    // Too heavy: the charge is over. A body that can move takes the push; the pilot keeps nothing.
    CHARGES.delete(state);
    spendPilotLaunch(player);
    // Let the native solver handle the stop against a heavy. An ordinary bow
    // cannot pull a station or recast its own rebound as a second launch.
    if (starter) return null;
    if (!fixed) {
      const shove = speed * own / (own + mass);
      queuePhysicsImpulse(target, { x: cos * shove * mass, y: 0, z: sin * shove * mass },
        { tick, kind: 'blade_stop', actorId: String(player.id) });
      carryOn(charge, player, -cos * speed * blade.recoil, -sin * speed * blade.recoil, tick);
    }
    return { stopped: true, side: 0, speed: 0, count: charge.thrown };
  }
  // Two blunt noses meet along a line and the solver names any point of it, so the inch that counts
  // is the middle of that line: where the body's own centre sits across the blade.
  const inch = ((num(target.pos.z) - num(player.pos.z)) * cos - (num(target.pos.x) - num(player.pos.x)) * sin)
    / (reach * blade.halfWidth);
  const outward = Math.min(1, Math.abs(inch));
  const side = outward <= blade.centreShare ? 0 : Math.sign(inch);
  const spread = (outward - blade.centreShare) / (1 - blade.centreShare);
  const angle = heading + side * (blade.cheekDeg + (blade.peelDeg - blade.cheekDeg) * spread) * Math.PI / 180;
  const keep = 1 - blade.speedCost * mass / own;
  const leave = speed * blade.throwMult;
  queuePhysicsImpulse(target, {
    x: (Math.cos(angle) * leave - num(target.vel?.x)) * mass, y: 0,
    z: (Math.sin(angle) * leave - num(target.vel?.z)) * mass,
  }, { tick, kind: 'blade_throw', actorId: String(player.id) });
  carryOn(charge, player, charge.vx * keep, charge.vz * keep, tick);
  // It is leaving faster than the hull: the solver must not answer the same meeting twice.
  noteHaulScrap(state, player, target);
  charge.thrown++;
  return { stopped: false, side, speed: leave, vx: Math.cos(angle) * leave, vz: Math.sin(angle) * leave,
    count: charge.thrown, starter, heading, bursts: bursts(blade, speed, mass, own) };
}
