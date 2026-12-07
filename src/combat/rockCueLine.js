// OVH-08 — Kick-gun rock cue line (design/overhaul/03_COMBAT.md §3.2).
// Pure simulation math: no Three.js, no DOM. With a Kick gun equipped, the rock under the
// cursor shows where one hit will send it — a 1.5 s horizon, the one rock only.
import { weaponRockKickFor } from '../data/vfxProfiles.js';
import { rockKickSpeed } from '../data/gunFamilies.js';

export const ROCK_CUE_HORIZON_S = 1.5;
const ROCK_TYPES = new Set(['asteroid', 'rock', 'boulder', 'chunk']);
// A projected shove shorter than this is noise; longer than this is off-screen theatrics.
const MIN_CUE_DISPLACEMENT_WU = 12;
const MAX_CUE_LENGTH_WU = 900;

function kickWeaponFor(id) {
  return weaponRockKickFor(id);
}

function kickRank(kick) {
  return kick.environmentImpulsePerHit > 0
    ? kick.environmentImpulsePerHit + kick.rockKickDv * 1e-3
    : kick.rockKickDv;
}

/**
 * The strongest equipped Kick weapon on `player` (from the canonical weapon identity table),
 * or null. Fittings ride on the live entity (`player.data.fittings`); the owned-ship record is
 * the fallback for harnesses that only fit the roster entry.
 */
export function playerKickWeapon(state, player) {
  if (!player) return null;
  const fittings = [];
  if (Array.isArray(player.data?.fittings)) fittings.push(...player.data.fittings);
  if (!fittings.length && state?.player?.ownedShips) {
    const active = state.player.ownedShips[state.player.activeShipIndex || 0];
    if (active && Array.isArray(active.fittings)) fittings.push(...active.fittings);
  }
  let best = null;
  for (const id of fittings) {
    const kick = kickWeaponFor(id);
    if (!kick) continue;
    if (!best || kickRank(kick) > kickRank(best)) best = kick;
  }
  return best;
}

function rockMass(rock) {
  return Math.max(1, Number(rock.physicsBody?.mass) || Number(rock.mass) || 1);
}

function isLooseRock(entity) {
  if (!entity || entity.alive === false) return false;
  if (!ROCK_TYPES.has(entity.type)) return false;
  if (entity.physicsBody && entity.physicsBody.dynamic === false) return false;
  return true;
}

/**
 * The one-rock cue: nearest loose dynamic rock to the cursor, the straight-line 1.5 s segment
 * one hit from the strongest equipped Kick weapon would send it on. Returns null when there is
 * nothing honest to show — no kick gun, dead player, empty space, or a shove too small to read.
 */
export function computeRockCueLine(state, player, cursorWorldPos) {
  if (!state || !player || player.alive === false || !cursorWorldPos) return null;
  if (!Number.isFinite(cursorWorldPos.x) || !Number.isFinite(cursorWorldPos.z)) return null;
  const weapon = playerKickWeapon(state, player);
  if (!weapon) return null;

  const range = Number(weapon.range) > 0 ? Number(weapon.range) : Infinity;
  let rock = null;
  let rockCursorDist = Infinity;
  const list = state.entityList || [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!isLooseRock(e) || !e.pos) continue;
    const cdx = e.pos.x - cursorWorldPos.x;
    const cdz = e.pos.z - cursorWorldPos.z;
    const cursorDist = Math.hypot(cdx, cdz);
    const reach = Math.max((e.radius || 0) + 36, 70);
    if (cursorDist > reach) continue;
    const pdx = e.pos.x - player.pos.x;
    const pdz = e.pos.z - player.pos.z;
    if (Math.hypot(pdx, pdz) - (e.radius || 0) > range) continue;
    if (cursorDist < rockCursorDist) {
      rock = e;
      rockCursorDist = cursorDist;
    }
  }
  if (!rock) return null;

  // Shot direction: muzzle to rock centre. A rock resting on the player is pushed outward along
  // +x rather than collapsing to a zero vector.
  let dirX = rock.pos.x - player.pos.x;
  let dirZ = rock.pos.z - player.pos.z;
  const dirLen = Math.hypot(dirX, dirZ);
  if (dirLen > 1e-6) { dirX /= dirLen; dirZ /= dirLen; } else { dirX = 1; dirZ = 0; }

  const mass = rockMass(rock);
  const dvSpeed = weapon.environmentImpulsePerHit > 0
    ? Number(weapon.environmentImpulsePerHit) / mass
    : (rockKickSpeed(weapon, rock.radius) || 0);
  const velX = (rock.vel?.x || 0) + dirX * dvSpeed;
  const velZ = (rock.vel?.z || 0) + dirZ * dvSpeed;
  let endX = rock.pos.x + velX * ROCK_CUE_HORIZON_S;
  let endZ = rock.pos.z + velZ * ROCK_CUE_HORIZON_S;
  const dispX = endX - rock.pos.x;
  const dispZ = endZ - rock.pos.z;
  const dispLen = Math.hypot(dispX, dispZ);
  if (dispLen < MIN_CUE_DISPLACEMENT_WU) return null;
  if (dispLen > MAX_CUE_LENGTH_WU) {
    const scale = MAX_CUE_LENGTH_WU / dispLen;
    endX = rock.pos.x + dispX * scale;
    endZ = rock.pos.z + dispZ * scale;
  }

  // Optional first-obstacle deflection: the nearest other solid whose body crosses the segment.
  let bounceEnd = null;
  let bestT = Infinity;
  const segX = endX - rock.pos.x;
  const segZ = endZ - rock.pos.z;
  const segLen = Math.hypot(segX, segZ);
  if (segLen > 1e-6) {
    const ux = segX / segLen;
    const uz = segZ / segLen;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e === rock || e.alive === false || !e.pos || e === player) continue;
      if (!(e.radius > 0)) continue;
      if (e.type === 'pickup' || e.type === 'debris') continue;
      const rx = e.pos.x - rock.pos.x;
      const rz = e.pos.z - rock.pos.z;
      const t = rx * ux + rz * uz;
      if (t <= 0 || t >= segLen || t >= bestT) continue;
      const perp = Math.abs(rx * uz - rz * ux);
      if (perp > e.radius + (rock.radius || 0)) continue;
      bestT = t;
      bounceEnd = { x: rock.pos.x + ux * t, z: rock.pos.z + uz * t, obstacleId: e.id };
    }
  }

  return {
    rockId: rock.id,
    start: { x: rock.pos.x, z: rock.pos.z },
    end: { x: endX, z: endZ },
    bounceEnd,
    dvSpeed,
    horizonS: ROCK_CUE_HORIZON_S,
    weaponId: weapon.id,
  };
}
