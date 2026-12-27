// The weapon owner retains its event bus, procedure graph, free slots and audio ring.
// Only occupied hardpoints, live shots and visible discharges cross with the pose.
import { EMERGENT_POOL, EMERGENT_HOST_FIELDS as hostFields } from '../../data/emergentPrimitives.js';

const idle = { picture: { hot: false } };

export function projectEmergent(world) {
  if (!world || world.picture) return world;
  let owners, n = 0;
  for (const id in world.owners) {
    const { grav, quantum } = world.owners[id];
    if (!grav && !quantum) continue;
    (owners ??= {})[id] = { grav, quantum };
    if (++n >= EMERGENT_POOL.links + EMERGENT_POOL.springs) break;
  }
  if (!world.hot && !owners) return idle;
  const picture = { hot: true };
  if (owners) picture.owners = owners;
  if (world.projectileLive) {
    const out = picture.projectiles = [];
    for (let i = 0; i < Math.min(world.projectiles.length, EMERGENT_POOL.projectiles); i++) {
      const s = world.projectiles[i];
      if (s?.alive) out.push({ alive: true, kind: s.kind,
        x: s.x, y: s.y, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz });
    }
  }
  for (const name in hostFields) {
    const rows = world[name];
    if (!rows?.length) continue;
    const out = picture[name] = [];
    for (let i = 0; i < Math.min(rows.length, EMERGENT_POOL[name]); i++) {
      const row = {}, source = rows[i];
      for (const key of hostFields[name]) row[key] = source[key];
      out.push(row);
    }
  }
  // The presentation owner snapshots discharge lifetimes along with the endpoints.
  const count = Math.min(world.presentationCount | 0, EMERGENT_POOL.presentation);
  if (count > 0) {
    const lines = picture.presentation = [];
    picture.presentationCount = count;
    for (let i = 0; i < count; i++) {
      const row = world.presentation[i];
      const sample = { kind: row.kind, x: row.x, y: row.y, z: row.z,
        x2: row.x2, y2: row.y2, z2: row.z2, scale: row.scale, yaw: row.yaw };
      if (row.ttl != null) sample.ttl = row.ttl;
      else sample.life = row.life;
      lines.push(sample);
    }
  }
  return { picture };
}

