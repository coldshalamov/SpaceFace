import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { entityLocalPointToWorld, worldPointToEntityLocal } from '../combat/geometry.js';
import { occupantGenerationOf } from '../core/entity.js';
import { modelTruthRopeEnd } from '../data/modelTruth.js';

const TOW_TARGET_COM_TYPES = new Set(['wreck', 'ship', 'drone', 'payload', 'pickup']);

/** Does this body anchor a tow line at its center of mass? COM exists to keep the joint off a
 * lever arm: a hull-offset anchor torques a body the constraint can actually rotate and quietly
 * becomes an attitude controller. A COM-type body that cannot rotate under the joint — an
 * authored-static placed slab/cradle (`physicsBody.dynamic === false`), or `physicsBody: false`
 * (no live body at all) — keeps the readable hull endpoint the player latched, the same rule
 * terrain and stations already follow. */
export function towAnchorAtCenterOfMass(entity) {
  if (!entity || !TOW_TARGET_COM_TYPES.has(entity.type)) return false;
  if (entity.physicsBody === false) return false;
  return isDynamicPhysicsBodyEntity(entity);
}

/** Resolve physical world anchors once at latch time. Both ends of a dynamic attachment are
 * the bodies' centers of mass — the standing remoteAttachmentWorld contract: a constraint
 * hung on a hull socket applies steering torque by itself and becomes an accidental attitude
 * controller. A COM-type body the joint cannot rotate (authored-static socket-less wrecks —
 * placed aftermath slabs, the salvage cradle) falls back to the measured hardpoint or the
 * acquired surface endpoint, so the line lands on the hull instead of floating at body center.
 * Static/terrain anchors keep the readable surface endpoint the player latched. */
export function contextualAttachmentWorlds(player, target, acquiredTargetWorld) {
  const source = modelTruthRopeEnd(player);
  const sourceWorld = towAnchorAtCenterOfMass(player) && player.pos
    ? { x: player.pos.x, y: 0, z: player.pos.z }
    : (source ? { x: source.x, y: 0, z: source.z } : { x: player.pos.x, y: 0, z: player.pos.z });
  const targetWorld = target && towAnchorAtCenterOfMass(target) && target.pos
    ? { x: target.pos.x, y: 0, z: target.pos.z }
    : (modelTruthRopeEnd(target) || acquiredTargetWorld);
  return { sourceWorld, targetWorld };
}

// A centre-mounted physical joint still enters the hull through a face.
// Keep the actual joint position distinct from the bearing used to pick the face.
export function fractureFaceLocal(body, anchor, opposite) {
  if (anchor && Math.hypot(anchor.x, anchor.z) > 1e-6) return anchor;
  return opposite?.pos ? worldPointToEntityLocal(body, opposite.pos) : { x: 0, z: 0 };
}

// Rebuild the native joint in place. Both the controlled end of a bridle
// and a conventional tow can be on the body which just broke.
export function carryFractureSocket(state, service, line, body, pick) {
  if (!service?.rebind || !line || line.state !== 'active') return false;
  const owner = state.entities.get(line.ownerId), target = state.entities.get(line.targetId);
  const sourceEnd = owner === body;
  if (!owner?.pos || !target?.pos || (!sourceEnd && target !== body)
      || (line.ownerGeneration != null && line.ownerGeneration !== occupantGenerationOf(owner))
      || (line.targetGeneration != null && line.targetGeneration !== occupantGenerationOf(target))) return false;
  const local = sourceEnd ? line.sourceAnchorLocal : line.targetAnchorLocal;
  const carrier = pick(fractureFaceLocal(body, local, sourceEnd ? target : owner));
  if (!carrier?.alive) return false;
  const world = (entity, point) => point ? entityLocalPointToWorld(entity, point)
    : { x: entity.pos.x, y: 0, z: entity.pos.z };
  const rebound = service.rebind(line.id, line.controllerId ?? owner.id, {
    defId: line.defId, ownerId: sourceEnd ? carrier.id : owner.id,
    targetId: sourceEnd ? target.id : carrier.id,
    ...(line.controllerId != null ? { controllerId: line.controllerId } : {}),
    controlMode: line.controlMode,
    sourceSocketId: sourceEnd ? null : line.sourceSocketId,
    targetSocketId: sourceEnd ? line.targetSocketId : null,
    sourceWorld: world(owner, line.sourceAnchorLocal), targetWorld: world(target, line.targetAnchorLocal),
    restLength: line.restLength, carrySocket: true,
  });
  if (!rebound?.ok) return false;
  for (const mirror of [state.player?.tether, state.player?.remoteMassline]) {
    if (!mirror?.active || mirror.attachmentId !== line.id) continue;
    if (sourceEnd) mirror.sourceId = carrier.id;
    else mirror.targetId = carrier.id;
    if (mirror.caughtId === body.id) mirror.caughtId = carrier.id;
  }
  return true;
}
