// Four heavy hulls, one trick each. A trick is a block of numbers in the hull's `signature`
// (src/data/ships.js) and one short rule here; nothing in this file asks which ship it is.
//
//   trawl      a body on the Rope makes the hull pull like one three times its weight, and a taut line
//              takes along every loose ship and lump it sweeps through (the Hawser)
//   brace      hands off the throttle drops anchor: the hull stops dead, weighs eight times as much, and
//              what it was carrying goes down the line into the load (the Ironback)
//   broadside  a shot shoves the hull the other way and blows clear what stands behind it (the Atlas)
//   mark       the hostile last pointed at stays marked, and what the pilot lets go curves to it (the Ranger)
//
// collisionConsequences steps this once a tick just before physics, lends it the pilot's credit for a
// thrown body (`credit`) and publishes what it returns on the bus as `hull:trick`. Everything held here
// lasts seconds and is rebuilt by flying; only the mark is shown, as `state.player.hullMark`, unsaved.
import { isDynamicPhysicsBodyEntity, queuePhysicsImpulse, writePhysicsBodyResponse } from '../core/physicsAuthority.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { queryPhysicalBodies } from './physicalEffects.js';
import { finite } from '../core/math.js';
import { resolveAimPoint } from './aimPoint.js';

const WORK = new WeakMap();
const HEFT = new WeakMap();
const num = (value) => Number(value) || 0;
const massOf = (body) => num(body.physicsBody?.mass) || num(body.mass) || 1;
const generationOf = (body) => body.occupantGeneration ?? null;
const living = (state, id, generation) => {
  const body = id == null ? null : state.entities.get(id);
  return body && body.alive !== false && body.pos && body.vel && generationOf(body) === generation ? body : null;
};
const rulesOf = (player) => player?.data?.derived?.signature || null;

/** How many times its own weight this hull pulls and holds with right now. 1 for everyone else. */
export function heftOf(entity) {
  return HEFT.get(entity)?.pull ?? 1;
}

/** How many times its own weight it hits like: only a braced hull is more than itself in a crash. */
export function bracedHeftOf(entity) {
  return HEFT.get(entity)?.crash ?? 1;
}

function workOf(state, player) {
  let work = WORK.get(state);
  if (!work || work.player !== player || work.generation !== generationOf(player)) {
    WORK.set(state, work = {
      player, generation: generationOf(player), idleS: 0, planted: false, whipS: 0, whipTo: 0,
      charge: 1, swept: new Map(), thrown: null, pulseTick: 0,
    });
  }
  return work;
}

/** Hands on the ship: not docked, not flown by a machine. */
function flying(state, player) {
  return player && player.alive !== false && player.pos && player.vel && !player.flags?.docked && !state.ui?.docked;
}

function push(body, dvx, dvz, tick, player, kind) {
  const mass = massOf(body);
  return queuePhysicsImpulse(body, { x: dvx * mass, y: 0, z: dvz * mass }, { tick, kind, actorId: String(player.id) });
}

/** What a sweep or a blast may move: loose lumps, and ships that are the pilot's enemies. Never a shot, nor his loot. */
function fairGame(state, player, body, maxMass) {
  if (body === player || body.type === 'projectile' || body.type === 'pickup' || !isDynamicPhysicsBodyEntity(body) || massOf(body) > maxMass) return false;
  const ship = body.type === 'ship' || body.type === 'drone';
  return !ship || isHostileToPlayer(body, player.team, state);
}

const _near = [], _centre = { x: 0, z: 0 }, _aim = { x: 0, z: 0, targetId: null, targetGeneration: null, kind: null, lead: false };
const _turned = { x: 0, z: 0 };

// ---- trawl ----------------------------------------------------------------------------------------

/** Carry what the taut line has run into at the line's own speed. Returns a receipt for a fresh catch. */
function sweepLine(state, player, load, rule, work, tick, helpers, credit) {
  const dx = load.pos.x - player.pos.x, dz = load.pos.z - player.pos.z, length = Math.hypot(dx, dz);
  if (!(length > 1)) return null;
  const ux = dx / length, uz = dz / length, nx = -uz, nz = ux;
  _centre.x = player.pos.x + dx / 2; _centre.z = player.pos.z + dz / 2;
  queryPhysicalBodies(state, _centre, length / 2, helpers, _near, { excludeId: player.id, collisionRadii: true, promote: false });
  let fresh = null, carried = 0;
  for (const body of _near) {
    if (body === load || carried >= rule.most || !fairGame(state, player, body, rule.maxMass)) continue;
    const rx = body.pos.x - player.pos.x, rz = body.pos.z - player.pos.z;
    const share = (rx * ux + rz * uz) / length;
    if (share < 0.06 || share > 0.94) continue;
    const off = rx * nx + rz * nz, reach = num(body.radius) + rule.pad;
    // The line itself moves here, somewhere between its two ends.
    const lx = player.vel.x + (load.vel.x - player.vel.x) * share, lz = player.vel.z + (load.vel.z - player.vel.z) * share;
    const line = lx * nx + lz * nz, gain = line - (body.vel.x * nx + body.vel.z * nz);
    const held = work.swept.get(body);
    // It meets the line's front, or the line crossed it within this step.
    if (Math.abs(off) > reach + Math.abs(gain) / 60 || Math.abs(line) < rule.minSpeed) continue;
    if (!held && !(gain * Math.sign(line) > 0)) continue;
    carried++;
    // Sideways it goes with the line and is kept on its leading edge; along the line it is only slowed,
    // so a pack bunches up instead of sliding off the end.
    const lean = Math.sign(line) * reach * 0.6 - off;
    const across = gain + Math.max(-40, Math.min(40, lean * 4));
    const along = ((lx - body.vel.x) * ux + (lz - body.vel.z) * uz) * rule.grip;
    push(body, nx * across + ux * along, nz * across + uz * along, tick, player, 'trawl');
    // The weight is real: both ends of the line feel it.
    const mass = massOf(body), back = -gain * mass;
    queuePhysicsImpulse(load, { x: nx * back * share, y: 0, z: nz * back * share }, { tick, kind: 'trawl', actorId: String(player.id) });
    queuePhysicsImpulse(player, { x: nx * back * (1 - share), y: 0, z: nz * back * (1 - share) }, { tick, kind: 'trawl', actorId: String(player.id) });
    if (!held || tick - held >= 30) {
      credit(body, Math.abs(line), 'trawl');
      work.swept.set(body, tick);
      if (!held) fresh = { trick: 'trawl', targetId: body.id, x: body.pos.x, y: finite(body.pos.y), z: body.pos.z, dx: nx * Math.sign(line), dz: nz * Math.sign(line), speed: Math.abs(line), mass };
    }
  }
  if (fresh) fresh.count = carried;
  for (const [body, since] of work.swept) if (tick - since > 45) work.swept.delete(body);
  return fresh;
}

// ---- brace ----------------------------------------------------------------------------------------

function handsOff(state, player) {
  const input = state.input;
  // In Chase, W pitches down and launch thrust lives on the cruise servo.
  // Its idle-looking planar axes must not plant an anchor during a dive.
  const cruising = player._chaseFlight && player._chaseThrottle > 0;
  return !!input && !input.boost && !input.autopilot && input.travelDrive?.state !== 'engaged'
    && (input.brake || (!cruising && Math.abs(num(input.moveX)) < 0.08 && Math.abs(num(input.moveZ)) < 0.08));
}

function dropAnchor(state, player, load, rule, work, tick, dt) {
  const { vel } = player, speed = Math.hypot(vel.x, vel.z);
  work.idleS = handsOff(state, player) ? work.idleS + dt : 0;
  if (!(work.idleS >= rule.waitS)) {
    work.planted = false;
    return null;
  }
  let receipt = null;
  if (!work.planted) {
    work.planted = true;
    work.whipS = 0;
    if (speed >= rule.minSpeed) {
      if (load) {
        const dx = load.pos.x - player.pos.x, dz = load.pos.z - player.pos.z, length = Math.hypot(dx, dz) || 1;
        const round = Math.abs((load.vel.z - vel.z) * dx - (load.vel.x - vel.x) * dz) / length;
        work.whipS = rule.whipS;
        work.whipTo = Math.min(rule.whipMax, Math.max(round * rule.whip, round + speed));
      }
      receipt = { trick: 'brace', targetId: load?.id ?? null, x: player.pos.x, z: player.pos.z,
        dx: vel.x / speed, dz: vel.z / speed, speed, whipTo: load ? work.whipTo : 0 };
    }
  }
  const bite = 1 - Math.exp(-dt / rule.biteS);
  push(player, -vel.x * bite * rule.heft, -vel.z * bite * rule.heft, tick, player, 'brace');
  if (load && work.whipS > 0) {
    work.whipS -= dt;
    const dx = load.pos.x - player.pos.x, dz = load.pos.z - player.pos.z, length = Math.hypot(dx, dz) || 1;
    const nx = -dz / length, nz = dx / length;
    const round = (load.vel.x - vel.x) * nx + (load.vel.z - vel.z) * nz;
    // Only what already goes round is thrown round; a load hanging still stays where it hangs.
    if (Math.abs(round) > 12 && Math.abs(round) < work.whipTo) {
      const add = Math.min(work.whipTo - Math.abs(round), work.whipTo * dt / rule.whipRiseS) * Math.sign(round);
      push(load, nx * add, nz * add, tick, player, 'brace_whip');
    }
  }
  return receipt;
}

// ---- broadside ------------------------------------------------------------------------------------

/**
 * The pilot's gun went off along `dir`. The kick is an account that fills in `refillS`: the first shot
 * after a wait is a cannon, a held trigger is an engine, and both spend the same total.
 */
export function broadsideShot(state, dir, helpers, credit) {
  const player = state.entities.get(state.playerId);
  const rule = rulesOf(player)?.broadside;
  if (!rule || !flying(state, player) || !Number.isFinite(dir)) return null;
  const work = workOf(state, player), charge = work.charge;
  if (charge < rule.least) return null;
  work.charge = 0;
  const x = -Math.cos(dir), z = -Math.sin(dir), tick = state.tick;
  // The faster it already goes that way, the less a shot adds: guns are an engine with a top speed too.
  const kick = rule.kick * charge * Math.max(0, 1 - Math.max(0, player.vel.x * x + player.vel.z * z) / rule.topSpeed);
  push(player, x * kick, z * kick, tick, player, 'broadside');
  queryPhysicalBodies(state, player.pos, rule.reach + num(player.radius), helpers, _near, { excludeId: player.id, collisionRadii: true });
  let count = 0;
  const cone = Math.cos(rule.coneDeg * Math.PI / 180);
  for (const body of _near) {
    if (!fairGame(state, player, body, Infinity)) continue;
    const dx = body.pos.x - player.pos.x, dz = body.pos.z - player.pos.z, far = Math.hypot(dx, dz) || 1;
    if ((dx * x + dz * z) / far < cone) continue;
    const near = 1 - 0.6 * Math.min(1, Math.max(0, far - num(player.radius) - num(body.radius)) / rule.reach);
    const speed = rule.blast * charge * near * Math.min(1, rule.blastMass / massOf(body));
    // Half along the blast, half straight out from the hull, so a pack bursts open instead of sliding.
    const ox = x + dx / far, oz = z + dz / far, out = Math.hypot(ox, oz) || 1;
    push(body, ox / out * speed, oz / out * speed, tick, player, 'broadside');
    credit(body, speed, 'broadside');
    count++;
  }
  return { trick: 'broadside', targetId: null, x: player.pos.x, y: finite(player.pos.y), z: player.pos.z, dx: x, dz: z, speed: kick, charge, count };
}

// ---- mark -----------------------------------------------------------------------------------------

/** Remember the hostile the pilot last pointed at. A new one replaces it; death or distance forgets it. */
function pointOut(state, player, rule, tick, helpers) {
  const record = state.player, old = record.hullMark;
  let marked = old ? living(state, old.targetId, old.targetGeneration) : null;
  const held = record.tether?.active ? record.tether.targetId : null;
  if (marked && (marked.id === held || Math.hypot(marked.pos.x - player.pos.x, marked.pos.z - player.pos.z) > rule.forget)) marked = null;
  resolveAimPoint(state, _aim);
  let best = _aim.kind === 'hostile' ? living(state, _aim.targetId, _aim.targetGeneration) : null;
  if (!best) {
    queryPhysicalBodies(state, _aim, rule.reach, helpers, _near, { excludeId: player.id, collisionRadii: true, promote: false });
    // In a pack the mark stays put until the pointer is plainly on another ship.
    const reachOf = body => Math.hypot(body.pos.x - _aim.x, body.pos.z - _aim.z) - num(body.radius);
    let least = Math.min(rule.reach, marked ? reachOf(marked) - rule.cling : Infinity);
    for (const body of _near) {
      if ((body.type !== 'ship' && body.type !== 'drone') || body.id === held || !isHostileToPlayer(body, player.team, state)) continue;
      const far = reachOf(body);
      if (far < least) { least = far; best = body; }
    }
  }
  if (best && best.id !== held) marked = best;
  if (!marked) {
    if (old) record.hullMark = null;
    return null;
  }
  const same = old && old.targetId === marked.id && old.targetGeneration === generationOf(marked);
  if (!same) record.hullMark = { targetId: marked.id, targetGeneration: generationOf(marked) };
  // It ticks on the target for as long as it is marked.
  return !same || tick % rule.tickEvery === 0
    ? { trick: 'mark', targetId: marked.id, x: marked.pos.x, y: finite(marked.pos.y), z: marked.pos.z, dx: 0, dz: 0, speed: 0, fresh: !same } : null;
}

/** The pilot let go of `targetId`: with a mark out, it is on its way there. */
export function hullLetGo(state, targetId) {
  const player = state.entities.get(state.playerId), rule = rulesOf(player)?.mark, mark = state.player?.hullMark;
  const body = targetId == null ? null : state.entities.get(targetId);
  if (!rule || !mark || !body || body.alive === false || !living(state, mark.targetId, mark.targetGeneration)) return null;
  if (!(Math.hypot(body.vel.x, body.vel.z) >= rule.minSpeed)) return null;
  workOf(state, player).thrown = { id: body.id, generation: generationOf(body), left: rule.steerS, ...mark };
  return { trick: 'curve', targetId: body.id, markId: mark.targetId, x: body.pos.x, y: finite(body.pos.y), z: body.pos.z, dx: 0, dz: 0, speed: Math.hypot(body.vel.x, body.vel.z) };
}

/**
 * One step of the curve: the velocity turned toward where the marked body will be, by no more than the
 * hull's rate, at the speed it has. The dotted throw path asks for the same turn.
 */
export function steerToward(rule, x, z, vx, vz, tx, tz, tvx, tvz, dt, out) {
  const speed = Math.hypot(vx, vz), far = Math.hypot(tx - x, tz - z), ahead = speed > 0 ? Math.min(1, far / speed) : 0;
  const dx = tx + tvx * ahead - x, dz = tz + tvz * ahead - z;
  const off = Math.atan2(vx * dz - vz * dx, vx * dx + vz * dz), most = rule.turnRate * dt;
  const turn = Math.max(-most, Math.min(most, off)), c = Math.cos(turn), s = Math.sin(turn);
  out.x = vx * c - vz * s;
  out.z = vx * s + vz * c;
  return out;
}

function steerThrown(state, player, rule, work, tick, dt) {
  const { thrown } = work;
  if (!thrown) return;
  const body = living(state, thrown.id, thrown.generation), goal = living(state, thrown.targetId, thrown.targetGeneration);
  const roped = state.player.tether?.active && state.player.tether.targetId === thrown.id;
  if (!body || !goal || roped || (thrown.left -= dt) <= 0 || Math.hypot(body.vel.x, body.vel.z) < rule.minSpeed / 2) {
    work.thrown = null;
    return;
  }
  steerToward(rule, body.pos.x, body.pos.z, body.vel.x, body.vel.z, goal.pos.x, goal.pos.z, goal.vel.x, goal.vel.z, dt, _turned);
  push(body, _turned.x - body.vel.x, _turned.z - body.vel.z, tick, player, 'mark_curve');
}

// ---- the tick -------------------------------------------------------------------------------------

/** Once a tick, just before physics. Returns the receipt of a trick that began this tick, or null. */
export function stepHullTricks(state, dt, helpers, credit) {
  const player = state.entities.get(state.playerId), rules = rulesOf(player);
  if (!rules || !(rules.trawl || rules.brace || rules.broadside || rules.mark) || !flying(state, player)) {
    if (player) HEFT.delete(player);
    if (state.player?.hullMark) state.player.hullMark = null;
    WORK.delete(state);
    return null;
  }
  const work = workOf(state, player), tick = state.tick;
  const line = state.player.tether;
  const load = line?.active ? state.entities.get(line.targetId) : null;
  const pulled = load && load.alive !== false && load.pos && load.vel ? load : null;
  const taut = pulled && line.phase !== 'slack' && line.phase !== 'idle' ? pulled : null;
  let pull = 1, crash = 1, receipt = null;
  if (rules.trawl && pulled) {
    pull = rules.trawl.heft;
    if (taut) receipt = sweepLine(state, player, taut, rules.trawl, work, tick, helpers, credit);
  }
  if (rules.brace) {
    receipt = dropAnchor(state, player, taut, rules.brace, work, tick, dt);
    if (work.planted) pull = crash = rules.brace.heft;
  }
  if (rules.broadside) work.charge = Math.min(1, work.charge + dt / rules.broadside.refillS);
  if (rules.mark) {
    receipt = pointOut(state, player, rules.mark, tick, helpers);
    steerThrown(state, player, rules.mark, work, tick, dt);
  }
  if (pull === 1) HEFT.delete(player);
  else {
    HEFT.set(player, { pull, crash });
    writePhysicsBodyResponse(player, { massScale: pull, inertiaScale: 1 });
  }
  return receipt;
}
