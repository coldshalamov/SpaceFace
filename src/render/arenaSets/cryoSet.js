// Cryo Graveyard stage set — open zero-g glacial space, no deck.
//
// The level data owns every coordinate; `spaceStageSet` owns the root/center contract and the
// shared visual kit. Its mountBelowPlanePlanet, mountThermalPlume and perimeter-gate mounts
// consume these descriptors once, share the stage's preload/disposal lifetime, and add no deck.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { createSpaceStageSet } from './spaceStageSet.js';
import { LOOK_SURFACE_UNIFORMS } from '../look.js';

const isHeatCore = row => row?.alive !== false && row?.data?.hazardTotem === 'heat';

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
        x: island.x + Math.cos(angle) * radius, y: -16,
        z: island.z + Math.sin(angle) * radius,
        yaw: Math.PI - angle,
        lengthWu: 9,
      };
    });
  });
}

// The liner's rescue launch ran from the ice pile to the split reactor.
// Give the pilot a bearing before the slide. The lamps converge on the
// existing pair at the warm lip, below the plume's southern edge on the map.
function rescueLights(level) {
  const reactor = level.islands.reactor;
  const approach = [
    [-750, 475], [-690, 420], [-568, 471], [-426, 490], [-250, 496],
    [-61, 516], [133, 541], [322, 580], [516, 617],
  ];
  const lamps = approach.map(([x, z], i) => {
    const [nx, nz] = approach[i + 1] || [reactor.x, reactor.z];
    return { x, z, y: -16, yaw: Math.atan2(z - nz, nx - x), lengthWu: 12 };
  });
  // Once the pilot has grip, either hold the channel or turn behind the
  // freighter. Each pair brackets an exit, leaving its centre unlit.
  for (const side of [-1, 1]) {
    lamps.push({ x: reactor.x - 55, z: reactor.z + side * 59, y: -16, yaw: 0, lengthWu: 10 },
      { x: 830 + side * 49, z: 806, y: -16, yaw: -Math.PI / 2, lengthWu: 10 });
  }
  return lamps;
}

export function createCryoSet(scene, opts = {}) {
  const level = spaceLevelFor('cryo_drift', { x: 0, z: 0 });
  // Salvage beacons bracket each sheltered approach and point into full-grip flight.
  // Their amber arms share the existing perimeter instance batch.
  const set = createSpaceStageSet(scene, 'cryo_drift', level, {
    ...opts,
    approachChevrons: [...shelterApproachChevrons(level), ...rescueLights(level)],
  });
  const frame = set.frame;
  const dispose = set.dispose;
  const local = { x: 0, z: 0 };
  set.frame = (dt, options = {}) => {
    frame(dt, options);
    const core = options.entities?.find(isHeatCore);
    const pos = core?.pos;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) && core.data.hazardReach > 0) {
      if (options.membrane?.toLocal) options.membrane.toLocal(pos, local);
      else { local.x = pos.x; local.z = pos.z; }
      LOOK_SURFACE_UNIFORMS.sfHeatCorePosition.value.set(local.x, 0, local.z);
      LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value = core.data.hazardReach;
    } else LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value = 0;
  };
  set.dispose = () => { LOOK_SURFACE_UNIFORMS.sfHeatCoreRadius.value = 0; dispose(); };
  return set;
}

export function createCryoPrecompileNodes() {
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'BoxGeometry', 'CapsuleGeometry', 'PlaneGeometry', 'BufferGeometry'];
}
