// Only the travelling front of the pilot's Shove turns a live Picket
// missile. Keep the actual projectile, remaining fuel, fuse and damage.
import { ORDNANCE_TAG } from '../combat/picketSeeker.js';
import { shovePunchAt } from '../combat/hullTopple.js';
import { queueProjectileContinuation } from '../core/physicsAuthority.js';
import { targetIdentityGeneration } from '../ai/perception.js';
import { stampPlayerThrow } from './collisionConsequences.js';

// A single pressure front can catch several rounds over successive ticks.
// Its sound is transient. The ledger still gets every returned missile.
const heardReturns = new WeakSet();

export function shoveSeekers(state, bus, field, deployed, now, dt) {
  const lane = state.entityIndex?.byTag?.get(ORDNANCE_TAG);
  if (!lane?.size || !deployed?.swarmFeelPhases) return;
  const ship = state.entities.get(state.playerId);
  if (!ship?.alive) return;
  const elapsed = now - (deployed.deployedAt ?? field.createdAt);
  for (const p of lane) {
    const d = p.data;
    if (!d?.seeker || d.returned || !p.alive || !p.collides || p.team === ship.team) continue;
    const r = Math.hypot(p.pos.x - field.center.x, p.pos.z - field.center.z);
    if (!shovePunchAt(deployed.swarmFeelPhases, elapsed, dt, r, field.radius)) continue;
    const rack = state.entities.get(d.lockShooterId);
    const track = rack?.alive && rack.occupantGeneration === d.rackLife;
    const yaw = track ? Math.atan2(rack.pos.z - p.pos.z, rack.pos.x - p.pos.x)
      : Math.atan2(-p.vel.z, -p.vel.x);
    if (!queueProjectileContinuation(p, { yaw, tick: state.tick,
      velocity: { x: Math.cos(yaw) * d.projSpeed, z: Math.sin(yaw) * d.projSpeed } })) continue;
    p.ownerId = d.ownerId = ship.id;
    p.team = ship.team;
    d.attackSource = { id: ship.id, team: ship.team, life: ship.occupantGeneration };
    d.returned = true;
    d.guidanceBroken = false;
    d.diverted = false;
    d.targetId = track ? rack.id : null;
    d.targetGeneration = track ? targetIdentityGeneration(rack) : null;
    stampPlayerThrow(state, p);
    bus.emit('seeker:turned', { missileId: p.id, missileGeneration: p.occupantGeneration,
      targetId: d.targetId, verb: 'shove', pos: { ...p.pos } });
    if (!heardReturns.has(field)) {
      heardReturns.add(field);
      bus.emit('audio:cue', { id: 'sfx_seeker_turned', gain: 0.4, position: { x: p.pos.x, z: p.pos.z } });
    }
  }
}
