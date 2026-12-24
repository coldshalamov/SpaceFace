// The physical body of a Fortify structure, for its owner (swarmFortify.js) and for the floor shop's
// wall gun. Apart from the owner, so an Adventure flight never loads Swarm's build rules.

import { Masks } from '../core/entity.js';
import {
  SWARM_FORTIFY_SCHEMA_VERSION,
  swarmFortifyDevice,
  swarmFortifyReflectorGeometry,
} from '../data/swarmFortify.js';
import { foundryPlateProxy } from '../data/foundryPlate.js';

export function physicalStructureSpec({ run, device, position, socket, player, requestId, runToken, ordinal, endpointIndex = null, anchor = null, facing = null }) {
  const fieldId = `swarm-fortify-field-${runToken}-${ordinal}`;
  const pairId = device.id === 'tesla_pair' ? `swarm-fortify-pair-${runToken}-${ordinal}` : null;
  const fortifyData = {
    schemaVersion: SWARM_FORTIFY_SCHEMA_VERSION,
    deviceId: device.id,
    requestId,
    runWave: run.wave,
    socketId: socket.id,
    runToken,
    ordinal,
    operational: true,
    ...(device.effect ? { effect: { ...device.effect } } : {}),
    ...(device.pulse ? { pulse: { ...device.pulse } } : {}),
    ...(device.effect?.ammo != null ? { ammo: device.effect.ammo } : {}),
    ...(pairId ? { pairId, endpointIndex } : {}),
  };
  const spec = {
    type: 'beacon',
    pos: { x: position.x, z: position.z },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: device.colliderRadius,
    mass: device.bodyMass,
    hull: device.hull,
    hullMax: device.hull,
    collides: true,
    collisionMask: Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PROJECTILE,
    physicsBody: {
      schemaVersion: 1,
      radius: device.colliderRadius,
      mass: device.bodyMass,
      inertiaY: device.bodyMass * device.colliderRadius ** 2,
      dynamic: false,
      ccd: false,
      material: 'debris',
      // SWARM-GRIND-01 — a Fortify hull is never a contact weapon: no device description
      // promises contact damage, so the body's own surface scale zeroes what a hostile
      // loses for touching it (bounce, not grind). Authored device effects — the Tesla arc
      // and the turret's rounds — are untouched, and a thrown body still kills by the
      // same collision law everywhere else.
      impactDamageScale: 0,
      revision: 0,
    },
    team: player.team,
    ownerId: player.id,
    factionId: player.factionId,
    data: {
      swarmFortify: fortifyData,
      ...(device.field ? { fieldAnchor: {
        ...device.field,
        fieldId,
        presentationTag: 'environmental',
        filters: {
          excludeIds: [player.id],
          excludeOwnerIds: [player.id],
          ...(Number.isFinite(player.team) && player.team !== 0 ? { excludeTeams: [player.team] } : {}),
        },
      } } : {}),
    },
  };
  if (device.facings === true) {
    const geometry = facing && swarmFortifyReflectorGeometry(position, anchor, facing, device.plate);
    if (!geometry) return null;
    const shape = geometry.shape;
    spec.rot = shape.rot;
    spec.radius = shape.radius;
    spec.collisionMask = Masks.SHIP | Masks.ASTEROID | Masks.STATION | Masks.PROJECTILE | Masks.DRONE | Masks.PAYLOAD;
    spec.physicsBody.radius = shape.radius;
    spec.physicsBody.inertiaY = Math.max(8, Math.round(device.bodyMass * shape.radius * shape.radius * 0.4));
    spec.physicsBody.collisionProxyManifest = foundryPlateProxy(shape);
    spec.data.surfaceMaterial = 'plate';
    spec.data.foundryPlate = {
      referenceRadius: shape.referenceRadius,
      halfWidth: shape.halfWidth,
      halfDepth: shape.halfDepth,
      halfHeight: shape.halfHeight,
    };
    fortifyData.facing = facing.id;
    fortifyData.faceNormal = { x: geometry.face.x, z: geometry.face.z };
  }
  return spec;
}

/** An authored floor purchase uses the same stationary native body as the socket turret. */
export function makeFloorKineticTurretSpec({ run, player, position, padId, aimHeading, riseAt }) {
  const spec = physicalStructureSpec({
    run, player, position, device: swarmFortifyDevice('kinetic_turret'),
    socket: { id: padId }, runToken: run.retireToken, ordinal: 0,
  });
  const mark = spec.data.swarmFortify;
  mark.floorRiseAt = riseAt;
  mark.operational = false;
  mark.aimHeading = aimHeading;
  return spec;
}
