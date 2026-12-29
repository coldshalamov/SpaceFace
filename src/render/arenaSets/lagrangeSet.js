// Lagrange Rift stage set — open zero-g space, no deck.
//
// The level data owns the room geometry; `spaceStageSet` owns the root/center contract and the
// shared visual kit. It calls mountBelowPlanePlanet, mountLagrangeWell and
// mountPerimeterGatesAndBuoys once, with their resources, authored loads and frame handlers all
// inside the same lifetime. The room has one light, the dead star at the bottom of the well: it lights
// the hulls, the wrecks and the near side of the scorched planet. The reentry lip is a furnace hazard,
// never a thermal plume.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { setLookKeyTarget } from '../look.js';
import { createSpaceStageSet } from './spaceStageSet.js';

// Stay straight through the Jump-Ring before the trail branches around the rim.
// The final legs skim the core through the openings between its containment jaws.
const WEST_RUNWAY = [-1900, -1560].map(x => ({ x, z: 0, yaw: 0 }));
const WEST_APPROACH = [
  [-1440, 260], [-1320, 370], [-1050, 370],
];
const westApproachChevrons = [-1, 1].flatMap(side => WEST_APPROACH.map(([x, z], i) => {
  const [fromX, fromZ] = i + 1 < WEST_APPROACH.length ? WEST_APPROACH[i] : WEST_APPROACH[i - 1];
  const [toX, toZ] = WEST_APPROACH[Math.min(i + 1, WEST_APPROACH.length - 1)];
  return { x, z: side * z, yaw: Math.atan2(-side * (toZ - fromZ), toX - fromX) };
}));

// Keep the first marker off the launch sightline. The trail ends outside the ore pocket.
const SOUTH_COVE_APPROACH = [
  [119, 285], [100, 334], [187, 416], [170, 563],
];

// The ore haulers' return through the keel. Bend clear of the repair stand,
// then level out inside the slingshot band. The double head marks the cut.
// Keep these small running lamps below a tow and below the Chase sightline.
const ORE_RETURN = [
  [26, 556], [-78, 437], [-227, 456], [-372, 446], [-523, 450], [-681, 473],
  [-842, 490], [-864, 490],
].map(([x, z], i, route) => {
  const [nextX, nextZ] = route[i + 1] || [-1050, z];
  return { x, z, y: -12, yaw: Math.atan2(z - nextZ, nextX - x), lengthWu: i >= route.length - 2 ? 15 : 10 };
});

export function createLagrangeSet(scene, opts = {}) {
  const level = spaceLevelFor('lagrange_crucible', { x: 0, z: 0 });
  const southCove = level.debrisPockets.find(pocket => pocket.id === 'crucible-cove-south');
  const coveChevrons = southCove ? SOUTH_COVE_APPROACH.map(([x, z], i) => {
    const [nextX, nextZ] = SOUTH_COVE_APPROACH[i + 1] || [southCove.x, southCove.z];
    return { x, z, y: -12, yaw: Math.atan2(z - nextZ, nextX - x), lengthWu: 9 };
  }) : [];
  const set = createSpaceStageSet(scene, 'lagrange_crucible', {
    ...level,
    seed: 1,
    planet: { ...level.planet, sun: [-1, 0.35, 0.2], atm: [0.34, 0.50, 0.80] },
    plume: null,
    lights: level.lights.filter(({ id }) => id === 'core' || id === 'spine'),
  }, { ...opts, approachChevrons: [...WEST_RUNWAY, ...westApproachChevrons, ...coveChevrons, ...ORE_RETURN] });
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
  return ['IcosahedronGeometry', 'BoxGeometry', 'PlaneGeometry', 'BufferGeometry'];
}
