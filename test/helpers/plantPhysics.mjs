// The part of physics a roadside scene leans on, for tests that fly one without the solver:
// it applies the pushes the scene asked for and carries every body but the pilot along.
import { consumePhysicsCommand, resolvePhysicsBodySpec } from '../../src/core/physicsAuthority.js';

export function carryBodies(state, dt) {
  for (const body of state.entities.values()) {
    if (body.id === state.playerId || body.alive === false || !body.pos || !body.vel) continue;
    for (const push of consumePhysicsCommand(body)?.impulses ?? []) {
      const { mass } = resolvePhysicsBodySpec(body);
      body.vel.x += push.x / mass;
      body.vel.z += push.z / mass;
    }
    body.pos.x += body.vel.x * dt;
    body.pos.z += body.vel.z * dt;
  }
}

// The Rope's share of it: whatever the pilot has roped comes after the hull until the line is slack.
export function pullRopes(state, lineWu = 30, speedWuS = 40) {
  const pilot = state.entities.get(state.playerId);
  for (const rope of Object.values(state.combat.attachments.byId)) {
    const body = String(rope.ownerId) === String(state.playerId) && state.entities.get(rope.targetId);
    if (!body || body.alive === false) continue;
    const dx = pilot.pos.x - body.pos.x;
    const dz = pilot.pos.z - body.pos.z;
    const far = Math.hypot(dx, dz);
    const pull = far > lineWu ? speedWuS / far : 0;
    body.vel.x = dx * pull;
    body.vel.z = dz * pull;
  }
}
