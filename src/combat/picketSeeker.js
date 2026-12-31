// The Picket has two visible cells and one firing solution. The second
// launch still goes through the mount's ordinary fire, cover and lock gates.
import { heightSweep } from '../core/physics/projectileSweep.js';
import { TICKS_PER_SECOND } from '../core/clock.js';
import { registerEntityTag } from '../core/entityQuery.js';
import { SWARM_FIGHT_PAIRS, pairReach } from '../data/aiBehaviours.js';

export const ORDNANCE_TAG = registerEntityTag('weaponOrdnance', e => e.type === 'projectile'
  && (e.data?.kind === 'missile' || !!e.data?.mortar || !!e.data?.returnArc));
const NEXT_CELL = TICKS_PER_SECOND / 4;
const MAX_SEEKERS = 3;
export const SEEKER_FUEL_S = 4;

export function rackMayLock(state, shooter, w) {
  const pilot = state.entities.get(state.playerId);
  if (!pilot?.alive || pairReach(shooter.pos.x - pilot.pos.x, shooter.pos.z - pilot.pos.z, SWARM_FIGHT_PAIRS.fire) > 1) return false;
  if (w.nextPairAt - state.tick > w.lockTimeS * TICKS_PER_SECOND && state.tick > w.secondCellAt) return false;
  return true;
}

export function rackMayFire(state, w) {
  if (state.tick < w.nextPairAt && state.tick !== w.secondCellAt) return false;
  const lane = state.entityIndex?.byTag?.get(ORDNANCE_TAG) || state.entityList;
  let count = 0;
  for (const p of lane) {
    if (p.alive && p.data?.seeker && !p.data.returned && p.data.targetId === state.playerId
      && (p.data.fuelS || 0) < SEEKER_FUEL_S && ++count >= MAX_SEEKERS) return false;
  }
  return true;
}

// Six seconds between leading missiles. A missed second window cannot
// queue a bonus missile for the following pass or fire after a lost lock.
export function spendCell(w, tick, interval) {
  if (w.secondCellAt === tick) return (w.nextPairAt - tick) / TICKS_PER_SECOND;
  w.secondCellAt = tick + NEXT_CELL;
  w.nextPairAt = tick + Math.round(interval * TICKS_PER_SECOND);
  return NEXT_CELL / TICKS_PER_SECOND;
}

// The nose lamps on the actual model are 3.6 units forward, +/-0.85
// apart from the axis, on a keel reaching 5.2 units behind the origin.
export function rackMuzzle(e, w, tick) {
  const side = w.secondCellAt === tick ? -0.17 : 0.17;
  const x = Math.cos(e.rot) * e.radius, z = Math.sin(e.rot) * e.radius;
  return { x: e.pos.x + x * 0.68 - z * side, y: e.pos.y || 0, z: e.pos.z + z * 0.68 + x * side };
}

// Work in each missile's moving frame over just this part of the tick.
// A ricochet or a pierce may have spent part of the segment already.
// heightSweep tests both radius and altitude. The cover tie goes to the wall.
const from = {}, to = {}, contact = {};
export function interceptSeeker(lane, bolt, start, end, flightEnd, dt, radius, stop) {
  let target = null, remaining, clipped;
  for (const p of lane) {
    if (!p.data?.seeker || p.data.returned || !p.alive || !p.collides || p.team === bolt.team) continue;
    if (remaining == null) {
      const distance = dt * Math.hypot(bolt.vel.x, bolt.vel.y || 0, bolt.vel.z);
      if (!(distance > 0)) return null;
      remaining = Math.min(1, Math.hypot(flightEnd.x - start.x, flightEnd.y - start.y, flightEnd.z - start.z) / distance);
      clipped = end.expired
        ? Math.min(remaining, Math.hypot(flightEnd.x - end.x, flightEnd.y - end.y, flightEnd.z - end.z) / distance) : 0;
    }
    const dx = p.pos.x - p.prevPos.x, dz = p.pos.z - p.prevPos.z;
    const dy = (p.pos.y || 0) - (p.prevPos.y || 0);
    from.x = start.x + dx * remaining; from.y = start.y + dy * remaining; from.z = start.z + dz * remaining;
    to.x = end.x + dx * clipped; to.y = end.y + dy * clipped; to.z = end.z + dz * clipped;
    if (heightSweep(contact, p, null, from, to, radius, radius + p.radius, false) && contact.t < stop) {
      target = p;
      stop = contact.t;
    }
  }
  return target && { target, t: stop };
}
