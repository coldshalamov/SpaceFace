// Split rounds inherit the hit point and unspent travel of their actual parent.
import { projectileContinuationPlan } from './projectileFlight.js';

export function scalePacketChannels(packet, scale) {
  if (!packet || !(scale > 0) || scale === 1) return packet;
  const next = { ...packet, channels: packet.channels ? { ...packet.channels } : {} };
  const keys = Object.keys(next.channels);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    next.channels[key] = (Number(next.channels[key]) || 0) * scale;
  }
  return next;
}

function cloneProjectileDataScaled(data, scale) {
  const next = { ...(data || {}) };
  next.damage = (Number(next.damage) || 0) * scale;
  if (next.damagePacket) next.damagePacket = scalePacketChannels(next.damagePacket, scale);
  return next;
}

function splitFanRad(index, count) {
  if (count <= 1) return 0;
  const spreadDeg = 12;
  const denom = Math.max(1, count - 1);
  const offsetDeg = (index - (count - 1) / 2) * (spreadDeg / denom);
  return offsetDeg * (Math.PI / 180);
}

function nudgeSpawnedAlongVelocity(body) {
  if (!body || !body.pos || !body.vel) return;
  const speed = Math.hypot(body.vel.x || 0, body.vel.z || 0, body.vel.y || 0);
  if (!(speed > 0)) return;
  const pad = (body.radius || 0.7) + 0.05;
  body.pos.x += (body.vel.x / speed) * pad;
  body.pos.z += (body.vel.z / speed) * pad;
  if (body.vel.y) body.pos.y = (body.pos.y || 0) + (body.vel.y / speed) * pad;
}

export function spawnSplitBolt(helpers, parent, payload, child, i, count, turn) {
  const vx = parent.vel && parent.vel.x || 0;
  const vz = parent.vel && parent.vel.z || 0;
  const vy = parent.vel?.y || 0;
  const speed = Math.hypot(vx, vz, vy) || 1;
  const horizontal = vy ? Math.hypot(vx, vz) : speed;
  const heading = Math.atan2(vz, vx);
  const pos = (payload && payload.pos) || parent.pos || { x: 0, z: 0 };
  const scale = Number.isFinite(child.payloadScale) ? child.payloadScale : 0.55;
  const normal = turn && (payload.normal || payload.receipt?.normal);
  let dir = heading + (turn || splitFanRad(i, count));
  // On a grazing bank the usual side of the fan can point back into rock.
  if (normal && Math.cos(dir) * normal.x + Math.sin(dir) * normal.z < 0) dir = heading - turn;
  const vel = { x: Math.cos(dir) * horizontal, z: Math.sin(dir) * horizontal };
  if (vy) vel.y = vy;
  const continued = projectileContinuationPlan(parent.data, pos, speed);
  const data = cloneProjectileDataScaled(parent.data, scale);
  data.spawnPos = continued.spawnPos;
  data.flightDistance = continued.flightDistance;
  const birth = { ...continued.spawnPos };
  // The twin joins this same sweep. Give both its present and previous
  // positions the surface clearance, or it hits its own rock at t=0.
  if (normal) {
    birth.x += normal.x * 0.05;
    birth.z += normal.z * 0.05;
    if (normal.y) birth.y = (birth.y || 0) + normal.y * 0.05;
  }
  const spawned = helpers.spawnEntity({
    type: 'projectile',
    pos: birth,
    vel,
    rot: dir,
    radius: parent.radius || 0.7,
    mass: parent.mass || 0.1,
    team: parent.team,
    ownerId: parent.ownerId,
    factionId: parent.factionId,
    ttl: continued.ttl,
    collides: true,
    data,
  });
  if (!spawned) return null;
  if (!normal) nudgeSpawnedAlongVelocity(spawned);
  return spawned;
}
