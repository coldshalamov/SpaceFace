import { stepMassline, createMasslineRuntime, DEFAULT_MASSLINE_DEF } from '../../core/constraints/masslineController.js';
import { clamp, distance, drive, push, speed } from './bodies.js';

const spool = { ...DEFAULT_MASSLINE_DEF, maxLength: 660, maxTension: 2e6,
  reelInSpeed: 120, reelOutSpeed: 120, reelAcceleration: 600 };

function cast(site, aim) {
  const p = site.pilot;
  let best = 22, pick;
  for (const b of site.state.entities.values()) {
    if (b.kind === 'head' && !site.fist.end) continue;
    if (b.kind === 'breaker' && !site.tornAt) continue;
    if (!b.hook || distance(p.pos, b.pos) > spool.maxLength) continue;
    const miss = distance(b.pos, aim) - b.radius;
    if (miss < best) {
      best = miss;
      pick = b;
    }
  }
  const lines = site.lines;
  if (!pick && !lines.length && site.fist.end) pick = site.heads.find(h => h.fixed);
  const index = lines.findIndex(l => l.b === pick);
  if (pick && index < 0 && lines.length < 2 && (!lines.length || best < 3)) {
    const length = distance(p.pos, pick.pos);
    lines.push({ b: pick, runtime: createMasslineRuntime({ ...spool, defaultLength: length }),
      pull: 0, tension: 0, seat: { ...pick.pos } });
    pick.thrown = false;
    if (pick.tied) {
      pick.tied = false;
      if (!site.guards.some(g => g.tied)) site.bound = null;
    }
    pick.pos.y = 0;
    return;
  }
  if (!lines.length) return;
  const [{ b }] = lines.splice(index, 1);
  if (b.fixed) return;
  b.thrown = true;
  const d = distance(b.pos, aim);
  const v = speed(b);
  const dx = aim.x - b.pos.x, dz = aim.z - b.pos.z;
  if (d && (v < 25 || (dx * b.vel.x + dz * b.vel.z) > d * v * Math.cos(25 * Math.PI / 180))) {
    const launch = Math.max(v, 90);
    drive(b, dx * launch / d, dz * launch / d);
  }
}

function tear(site, line, dt, input, nx, nz) {
  const { b } = line;
  const effort = input.fire || input.pull || input.moveX * nx + input.moveZ * nz < -0.4;
  line.pull = clamp(line.pull + dt * (effort ? 3 : -5), 0, 1);
  const strain = line.pull * (site.breaker.mass - b.mass) * 25;
  line.tension = strain;
  if (b.kind === 'head') {
    const dx = b.pos.x - line.seat.x, dz = b.pos.z - line.seat.z;
    push(b, (-strain * nx - b.mass * (90 * dx + 15 * b.vel.x)) * dt,
      (-strain * nz - b.mass * (90 * dz + 15 * b.vel.z)) * dt);
  }
  if (line.pull === 0) line.loaded = false;
  if (line.pull < 1 || line.loaded) return;
  line.loaded = true;
  b.pulls++;
  site.bursts.push({ ...b.pos, at: site.state.simTime, size: 4 * b.pulls });
  if (b.pulls < 3) return;
  b.fixed = false;
  if (b.kind === 'head') {
    site.tornAt ??= site.state.simTime;
    site.breaker.mass -= b.mass;
    push(site.breaker, -site.breaker.mass * 40, 0);
  }
}

// The arm supplies torque, the winch sets radius. Equal opposing impulses
// leave the centre of mass still when the pilot lets go of the keys.
export function rope(site, dt, input) {
  if (input.rope) cast(site, input.aimWorld);
  const p = site.pilot;
  for (const line of site.lines) {
    const { b } = line;
    const d = distance(p.pos, b.pos) || 0.001;
    const nx = (b.pos.x - p.pos.x) / d, nz = (b.pos.z - p.pos.z) / d;
    const result = stepMassline({ dt, def: spool, runtime: line.runtime,
      telemetry: { distance: d, tension: line.tension },
      command: { reel: b.fixed ? (line.pull ? -1 : 1) : clamp((70 - line.runtime.restLength) / 15, -1, 1) },
      ownerBody: p, targetBody: b });
    line.runtime = result.runtime;
    if (b.fixed) {
      tear(site, line, dt, input, nx, nz);
      continue;
    }
    const { reducedMass } = result.telemetry.massResponse;
    const vx = b.vel.x - p.vel.x, vz = b.vel.z - p.vel.z;
    const a = Math.atan2(nz, nx);
    const error = p.rot - a;
    const cap = site.lines.length === 2 ? 80 : input.boost ? 140 : 90;
    const tangential = vz * nx - vx * nz;
    const desired = clamp(Math.atan2(Math.sin(error), Math.cos(error)) * 260, -cap, cap);
    const turn = clamp(desired - tangential, -550 * dt, 550 * dt);
    const length = clamp(line.runtime.restLength, 12, 70);
    const radial = clamp((length - d) * 12, -240, 130) - nx * vx - nz * vz
      - 0.5 * dt * tangential ** 2 / Math.max(12, d);
    const jx = (nx * radial - nz * turn) * reducedMass;
    const jz = (nz * radial + nx * turn) * reducedMass;
    line.tension = Math.abs(radial) * reducedMass / dt;
    push(b, jx, jz);
    push(p, -jx, -jz);
  }
}
