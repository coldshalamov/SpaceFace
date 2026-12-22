// src/systems/relicLedger.js — relic bodies in the world: spawn spec, height
// restore, creep-to-ship steering, and the per-tick take check the relic
// sites call. A helper module, not a registered system: site systems own
// spawning and removal through their own helpers.removeEntity.
import { hasRelic, grantRelic, relicById } from '../data/relics.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';

/**
 * Spawn spec for a relic body. flags.invuln is the damage router's existing
 * gate (src/combat/damage.js), so a relic is never destroyed.
 */
export function relicBodySpec(id, pos, homeSectorId) {
  const row = relicById(id);
  return {
    type: 'debris',
    pos: { x: pos.x, y: Number(pos.y) || 0, z: pos.z },
    vel: { x: 0, y: 0, z: 0 },
    radius: 6,
    mass: 3,
    hull: 400,
    hullMax: 400,
    flags: { invuln: true },
    homeSectorId,
    data: {
      relicId: id,
      parentType: 'story_prop',
      callsign: 'OLD SIGNATURE',
      scanLabel: `${row ? row.name : id} — old signature`,
      scannerSignalKind: 'anomaly',
      homeSectorId,
    },
  };
}

/**
 * Spawn through the live spawner, then restore the authored height: the live
 * spawn drops y (`v3` in src/core/entity.js builds `(x, 0, z)`), so a raised
 * or sunken relic body would otherwise spawn on the lane plane.
 */
export function spawnAtHeight(spawnEntity, spec) {
  const e = spawnEntity(spec);
  if (e && e.pos) e.pos.y = Number(spec?.pos?.y) || 0;
  return e || null;
}

function velOf(body) {
  const v = (body && body.vel) || {};
  return { x: Number(v.x) || 0, y: Number(v.y) || 0, z: Number(v.z) || 0 };
}

/**
 * Steer a body toward a target in three dimensions (a missing y reads as 0).
 * Within 2 wu, queue the stop impulse and return true; otherwise queue a
 * quarter-gain velocity correction toward `speed` and return false. The 0.25
 * gain reaches speed in about four ticks with no overshoot.
 */
export function steerBodyToward(body, target, speed, dt) {
  void dt;
  if (!body || !body.pos || !target) return false;
  const mass = Number(body.mass) || 1;
  const vel = velOf(body);
  const dx = (Number(target.x) || 0) - (Number(body.pos.x) || 0);
  const dy = (Number(target.y) || 0) - (Number(body.pos.y) || 0);
  const dz = (Number(target.z) || 0) - (Number(body.pos.z) || 0);
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 2) {
    queuePhysicsImpulse(body, { x: -vel.x * mass, y: -vel.y * mass, z: -vel.z * mass });
    return true;
  }
  const ux = dx / dist; const uy = dy / dist; const uz = dz / dist;
  const dvx = ux * speed - vel.x;
  const dvy = uy * speed - vel.y;
  const dvz = uz * speed - vel.z;
  const gain = mass * 0.25;
  queuePhysicsImpulse(body, { x: dvx * gain, y: dvy * gain, z: dvz * gain });
  return false;
}

/**
 * Advance one relic body for a tick. Returns 'gone' | 'held' | 'creeping' |
 * 'taken'. The caller removes a taken body through its own removeEntity.
 */
export function tickRelicBody(state, bus, body, dt, { free = true } = {}) {
  void dt;
  if (!body || body.alive === false) return 'gone';
  if (!body.data || body.data.relicId == null) return 'gone';
  if (hasRelic(state, body.data.relicId)) return 'taken';
  if (!free) return 'held';
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player || !player.pos || !body.pos) return 'held';
  const dx = (Number(player.pos.x) || 0) - (Number(body.pos.x) || 0);
  const dy = (Number(player.pos.y) || 0) - (Number(body.pos.y) || 0);
  const dz = (Number(player.pos.z) || 0) - (Number(body.pos.z) || 0);
  const d3 = Math.hypot(dx, dy, dz);
  if (d3 <= body.radius + (player.radius || 12) + 4) {
    grantRelic(state, bus, body.data.relicId, 'touch');
    return 'taken';
  }
  if (d3 <= 150) {
    steerBodyToward(body, player.pos, 8, dt);
    return 'creeping';
  }
  return 'held';
}
