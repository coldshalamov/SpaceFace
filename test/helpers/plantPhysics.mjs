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
