import { sweepCollisionProxyInto } from '../../src/core/collisionProxySweep.js';
import { isFloorLawBody } from '../../src/data/arenaFloorLaw.js';
import { resolveCollisionProxyManifest } from '../../src/data/collisionProxyManifests.js';

const disc = { id: 'pilot:round', primitives: [{ kind: 'circle', id: 'hull', x: 0, z: 0, r: 1 }] };

// Read the same circular seats and hull outline the haul travels with.
// A glancing hit at the edge of a rotating pile can be a solid blow
// even when the core itself would go wide.
export function contactAhead(state, core, other, horizon = 0.28, physics) {
  const shape = state.haul?.shape;
  if (!shape || !other?.pos || !other.vel || !other.radius) return;
  const vx = core.vel.x - other.vel.x, vz = core.vel.z - other.vel.z;
  const x = other.pos.x - core.pos.x, z = other.pos.z - core.pos.z;
  const near = Math.min(horizon, Math.max(0, (x * vx + z * vz) / (vx * vx + vz * vz || 1)));
  if (Math.hypot(x - near * vx, z - near * vz) > shape.reach + 1.5 * other.radius) return;
  // The loaded Rope flies in the ships' plane, above much of the debris
  // on the deck. Sweep each seat against the loose body's real box there.
  const floor = physics?.sweepFloorBody && isFloorLawBody(other);
  const hull = floor ? null : resolveCollisionProxyManifest(other) ?? disc;
  const hit = {};
  let first;
  function at(part, t) {
    const angle = (core.rot ?? 0) + (core.angVel ?? 0) * t;
    const c = core.radius * Math.cos(angle), s = core.radius * Math.sin(angle);
    return { x: core.pos.x + vx * t + part.x * c - part.z * s,
      z: core.pos.z + vz * t + part.x * s + part.z * c };
  }
  for (let t = 0; t < horizon && !first; t += 0.04) {
    const dt = Math.min(0.04, horizon - t);
    for (const part of shape.manifest.primitives) {
      const a = at(part, t), b = at(part, t + dt);
      const r = part.r * core.radius;
      if (floor) {
        const vy = other.vel.y ?? 0;
        // Reject a whole segment only if even the box's enclosing
        // sphere cannot meet this seat at any point in the segment.
        const y = (other.pos.y ?? 0) + vy * t;
        if (Math.abs(y) > r + 1.5 * other.radius + Math.abs(vy) * dt) continue;
        a.y = -vy * t;
        b.y = -vy * (t + dt);
        if (!physics.sweepFloorBody(hit, other, a, b, r)) continue;
      } else if (!sweepCollisionProxyInto(hit, other, hull, a, b, r)) continue;
      const when = t + dt * hit.t;
      const vertical = floor ? (b.y - a.y) * (hit.ny ?? 0) : 0;
      const closing = -((b.x - a.x) * hit.nx + (b.z - a.z) * hit.nz + vertical) / dt;
      if (!first || when < first.when) first = { when, closing, seat: part.id, id: other.id };
    }
  }
  return first;
}

// Keep a few useful instants from the flight in rows.json, even if it ends
// without a release. Positions are relative to the start and speeds in WU/s.
export function watchLoad({ state, pilot, bus }, result) {
  const start = state.tick, x = pilot.pos.x, z = pilot.pos.z;
  const log = result.approachLog = { line: [], losses: [] };
  const time = () => state.tick - start;
  const at = body => body?.alive
    ? [body.id, Math.round(body.pos.x - x), Math.round(body.pos.z - z),
      Math.round(body.vel.x), Math.round(body.vel.z)] : null;
  for (const name of ['latched', 'released', 'broke']) bus.on('tether:' + name, e => {
    if (log.line.length < 12) log.line.push([time(), name, e.targetId, e.reason, state.entities.get(e.targetId)?.type]);
  });
  for (const name of ['shed', 'dropped']) bus.on('haul:' + name, e => {
    if (log.losses.length < 10) log.losses.push([time(), e.cause ?? name, e.count,
      Math.round(pilot.pos.x - x), Math.round(pilot.pos.z - z)]);
  });
  return (core, heavy, ready, release) => {
    const count = state.haul?.ships.length ?? 0;
    const held = state.player.tether?.active && state.player.tether.targetId === core?.id;
    const active = held && core?.alive && heavy?.alive;
    const gap = active && Math.round(Math.hypot(core.pos.x - heavy.pos.x, core.pos.z - heavy.pos.z));
    const snapshot = () => ({ tick: time(), pilot: at(pilot), core: at(core), heavy: at(heavy), count });
    if (heavy && !log.sighted) log.sighted = snapshot();
    if (ready && !log.loaded) log.loaded = snapshot();
    if (active && ready && gap < (log.closest?.gap ?? Infinity)) log.closest = { ...snapshot(), gap };
    if (release) log.letGo = snapshot();
    if (time() % 60 === 0) log.last = snapshot();
  };
}


// Time without a paid kill can be the setup for a throw or a pilot
// stuck behind cover. Keep the longest stretch and the shots it spent.
export function watchKills({ state, bus, pilot }, result) {
  const start = state.tick;
  let last = 0, shots = 0;
  function mark() {
    const now = state.tick - start, ticks = now - last;
    if (ticks >= 480 && ticks > (result.quiet?.ticks ?? 0)) {
      const gap = { from: last, ticks, shots: result.shots - shots };
      for (const e of state.entityList) {
        if (!e.alive || e.type !== 'ship' || e.data?.runCohort !== 'survival') continue;
        const range = Math.round(Math.hypot(pilot.pos.x - e.pos.x, pilot.pos.z - e.pos.z));
        if (range < (gap.range ?? Infinity)) Object.assign(gap, { range, id: e.id, enemy: e.data.lootTableId });
      }
      result.quiet = gap;
    }
    last = now;
    shots = result.shots;
  }
  bus.on('run:awarded', e => { if (e.reason === 'kill') mark(); });
  return mark;
}

// GitHub's compact view prints the start of each JSON row. Keep that
// legible and retain the raw events for replay comparisons.
export function flightRow(row) {
  const seconds = t => Math.round(t / 6) / 10 + 's';
  const fields = [row.play ? 'R4 ' + row.play : 'R' + row.wave,
    row.failure ?? (row.phase === 'cleanup' ? 'cleared' : 'observed'),
    row.kills + ' kills in ' + seconds(row.ticks)];
  const q = row.quiet;
  if (q) fields.push(seconds(q.ticks) + ' without a kill from ' + seconds(q.from) + ' (' + q.shots + ' shots)');
  if (row.impacts?.length) fields.push('first contact ' + row.impacts[0][1]);
  if (row.peak) fields.push('peak load ' + row.peak);
  if (row.release) fields.push('strength ' + row.heldStrength + ' to ' + row.release.strength);
  const cut = row.approachLog?.line.find(e => e[1] === 'broke');
  if (cut) fields.push('line broke ' + (cut[3] ?? 'at ' + seconds(cut[0])));
  const bonus = row.flourish ?? row.bonuses?.[0];
  if (bonus) fields.push('+' + bonus.credits + ' Scrap');
  return { summary: fields.join(' · '), ...row };
}
