import assert from 'node:assert/strict';
import { SIM_DT } from '../../src/core/sim.js';
import { queuePhysicsImpulse, physicsBodyNativeReady } from '../../src/core/physicsAuthority.js';
import { SITE, sitePoint } from '../../src/features/industrialDisasters/scenarios.js';

export function kick(body, vx, vz) {
  assert.ok(physicsBodyNativeReady(body), 'intervention starts on an admitted native body');
  assert.equal(queuePhysicsImpulse(body, { x: vx * body.mass, z: vz * body.mass },
    { source: 'industrial-focused-fixture', reason: 'physical-intervention' }), true);
}

export function runUntil(h, predicate, seconds = 90, eachTick = null) {
  const count = Math.ceil(seconds / SIM_DT);
  for (let i = 0; i < count; i++) {
    if (predicate()) return i * SIM_DT;
    eachTick?.(i);
    h.sim.step(SIM_DT);
  }
  assert.ok(predicate(), `condition did not resolve after ${seconds}s: ${JSON.stringify({
    phase: h.record().phase, status: h.record().status, losses: h.record().losses,
  })}`);
  return seconds;
}

// Controlled test tug: acceleration is sent through the same impulse membrane as real tools.
// Speed/force are bounded and native contact constraints remain active during the entire tow.
export function towTick(body, goal, maxSpeed = 10) {
  const dx = goal.x - body.pos.x, dz = goal.z - body.pos.z;
  const d = Math.hypot(dx, dz), v = Math.min(maxSpeed, d);
  let x = ((d ? dx / d * v : 0) - body.vel.x) * body.mass;
  let z = ((d ? dz / d * v : 0) - body.vel.z) * body.mass;
  const j = Math.hypot(x, z), cap = body.mass * 25 * SIM_DT;
  if (j > cap) { x *= cap / j; z *= cap / j; }
  queuePhysicsImpulse(body, { x, z }, { source: 'industrial-focused-fixture', reason: 'tow', continuous: true, dt: SIM_DT });
}

export function recover(h, roles) {
  const berth = sitePoint(SITE.safeBerth);
  runUntil(h, () => roles.every((role) => ['safe', 'recovered'].includes(h.record().status[role])), 70,
    () => { for (const role of roles) { const body = h.bodies()[role]; if (body) towTick(body, berth); } });
}
