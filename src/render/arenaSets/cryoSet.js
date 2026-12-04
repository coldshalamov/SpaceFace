// Cryo Graveyard stage set — open zero-g glacial space, no deck.
//
// The level data owns every coordinate; `spaceStageSet` owns the root/center contract and the
// shared visual kit. Its mountBelowPlanePlanet, mountThermalPlume and perimeter-gate mounts
// consume these descriptors once, share the stage's preload/disposal lifetime, and add no deck.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { createSpaceStageSet } from './spaceStageSet.js';

function shelterApproachChevrons(level) {
  const approaches = [
    [level.islands.liner, level.start],
    [level.islands.cathedral, { x: 0, z: 0 }],
    [level.islands.reactor, { x: 0, z: 640 }],
  ];
  return approaches.flatMap(([island, toward]) => {
    const bearing = Math.atan2(toward.z - island.z, toward.x - island.x);
    const halfOpening = Math.asin(74 / island.warmRadius);
    return [-1, 1].map(side => {
      const angle = bearing + side * halfOpening;
      const radius = island.warmRadius - 12;
      return {
        x: island.x + Math.cos(angle) * radius,
        z: island.z + Math.sin(angle) * radius,
        yaw: Math.PI - angle,
        lengthWu: 9,
      };
    });
  });
}

export function createCryoSet(scene, opts = {}) {
  const level = spaceLevelFor('cryo_drift', { x: 0, z: 0 });
  // Salvage beacons bracket each sheltered approach and point into full-grip flight.
  // Their amber arms share the existing perimeter instance batch.
  return createSpaceStageSet(scene, 'cryo_drift', level, {
    ...opts,
    approachChevrons: shelterApproachChevrons(level),
  });
}

export function createCryoPrecompileNodes() {
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'BoxGeometry', 'CapsuleGeometry'];
}
