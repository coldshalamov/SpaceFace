// Lagrange Rift stage set — open zero-g space, no deck.
//
// The level data owns the room geometry; `spaceStageSet` owns the root/center contract and the
// shared visual kit. It calls mountBelowPlanePlanet, mountSingularityVortex and
// mountPerimeterGatesAndBuoys once, with their resources, authored loads and frame handlers all
// inside the same lifetime. Lagrange selects the scorched shelf and cyan shards here; the reentry
// lip is a furnace hazard, never a thermal plume.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { setLookKeyTarget } from '../look.js';
import { createSpaceStageSet } from './spaceStageSet.js';

// Two visual trails bend off the west gate's straight approach. The last
// legs run tangent to the core, inside the gaps between the containment jaws.
const WEST_APPROACH = [
  [-2012, 96], [-1900, 310], [-1600, 370], [-1320, 370], [-1050, 370],
];
const westApproachChevrons = [-1, 1].flatMap(side => WEST_APPROACH.map(([x, z], i) => {
  const [fromX, fromZ] = i + 1 < WEST_APPROACH.length ? WEST_APPROACH[i] : WEST_APPROACH[i - 1];
  const [toX, toZ] = WEST_APPROACH[Math.min(i + 1, WEST_APPROACH.length - 1)];
  return { x, z: side * z, yaw: Math.atan2(-side * (toZ - fromZ), toX - fromX) };
}));

// Keep the first marker off the launch sightline. The trail ends outside the ore pocket.
const SOUTH_COVE_APPROACH = [
  [126, 267], [157, 313], [187, 416], [170, 563],
];

export function createLagrangeSet(scene, opts = {}) {
  const level = spaceLevelFor('lagrange_crucible', { x: 0, z: 0 });
  const southCove = level.debrisPockets.find(pocket => pocket.id === 'crucible-cove-south');
  const coveChevrons = southCove ? SOUTH_COVE_APPROACH.map(([x, z], i) => {
    const [nextX, nextZ] = SOUTH_COVE_APPROACH[i + 1] || [southCove.x, southCove.z];
    return { x, z, yaw: Math.atan2(z - nextZ, nextX - x), lengthWu: 9 };
  }) : [];
  const set = createSpaceStageSet(scene, 'lagrange_crucible', {
    ...level,
    seed: 1,
    planet: { ...level.planet, planetType: 'scorched' },
    // The visible pull reads the sim's own well: same reach, falloff and throat as the core field.
    vortex: {
      ...level.vortex,
      shardTiers: 3,
      accentHex: 0x6ad4ff,
      pullRadius: level.ambient?.core?.radius,
      pullFalloff: level.ambient?.core?.falloff,
      throatRadius: level.ambient?.core?.innerThroat?.radius,
    },
    plume: null,
    lights: level.lights.filter(({ id }) => id === 'core' || id === 'spine'),
  }, { ...opts, approachChevrons: [...westApproachChevrons, ...coveChevrons] });
  const dispose = set.dispose;
  setLookKeyTarget(level.ambient.core.center.x, level.ambient.core.center.z);
  set.dispose = () => {
    setLookKeyTarget(null);
    dispose();
  };
  return set;
}

export function createLagrangePrecompileNodes() {
  // arenaStageSet adds createSpaceArenaPrecompileGroup for the shared kit before flight.
  // There are no Lagrange-only shader variants to compile a second time.
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'TetrahedronGeometry', 'BoxGeometry', 'PlaneGeometry', 'CircleGeometry'];
}
