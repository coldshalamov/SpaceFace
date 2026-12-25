import { queuePhysicsImpulse, queuePhysicsTorqueImpulse } from '../../src/core/physicsAuthority.js';

// Fixture setup moves the unloaded rig to a pickup position. Every metre of
// cargo travel after capture is solved by the actual native owner below; no
// cargo pose, travelled-distance ledger, or reward is forged by the test.
export function stageUnloadedRig(h, rig, holder, cargo, offset = { x: -5, z: 0 }) {
  const delta = { x: cargo.pos.x + offset.x - holder.pos.x, z: cargo.pos.z + offset.z - holder.pos.z };
  for (const id of rig.partIds) {
    const body = h.state.entities.get(id);
    body.pos.x += delta.x; body.pos.z += delta.z;
    body.vel.x = 0; body.vel.z = 0; body.angVel = 0;
  }
  h.player.pos.x = cargo.pos.x - 110; h.player.pos.z = cargo.pos.z + 95;
  h.native.syncFromEntities(h.state.entityList);
}

export function driveNativeRig(h, jobs, rig, destination, ticks = 4200) {
  const root = h.state.entities.get(rig.partIds[0]);
  const totalMass = rig.partIds.concat(rig.cargoIds).reduce((sum, id) => sum + h.state.entities.get(id).mass, 0);
  for (let i = 0; i < ticks; i++) {
    const dx = destination.x - root.pos.x, dz = destination.z - root.pos.z;
    const d = Math.hypot(dx, dz);
    const v = Math.min(22, d * 0.45);
    const desiredX = d > 0.01 ? dx / d * v : 0, desiredZ = d > 0.01 ? dz / d * v : 0;
    const jx = Math.max(-totalMass * 0.12, Math.min(totalMass * 0.12, (desiredX - root.vel.x) * totalMass * 0.025));
    const jz = Math.max(-totalMass * 0.12, Math.min(totalMass * 0.12, (desiredZ - root.vel.z) * totalMass * 0.025));
    queuePhysicsImpulse(root, { x: jx, z: jz });
    // Scripted helm applies bounded physical counter-torque to the frame. It
    // cannot freeze a cargo body or erase angular momentum through a pose write.
    queuePhysicsTorqueImpulse(root, { y: Math.max(-500, Math.min(500, -root.angVel * totalMass * 16)) });
    h.step();
    jobs.update(h.w);
    const loadSettled = rig.cargoIds.every((id) => {
      const body = h.state.entities.get(id);
      return Math.hypot(body.vel.x, body.vel.z) < 2 && Math.abs(body.angVel || 0) < 0.3;
    });
    if (d < 10 && Math.hypot(root.vel.x, root.vel.z) < 1 && loadSettled) return i + 1;
  }
  return ticks;
}
