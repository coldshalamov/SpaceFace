// Lagrange Rift stage set — open zero-g space, no deck.
//
// The level data owns every coordinate; `spaceStageSet` owns the root/center contract and the
// shared visual kit. It calls mountBelowPlanePlanet, mountSingularityVortex and
// mountPerimeterGatesAndBuoys once, with their resources, authored loads and frame handlers all
// inside the same lifetime. Lagrange selects the scorched shelf and cyan shards here; the reentry
// lip is a furnace hazard, never a thermal plume.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { createSpaceStageSet } from './spaceStageSet.js';

export function createLagrangeSet(scene, opts = {}) {
  const level = spaceLevelFor('lagrange_crucible', { x: 0, z: 0 });
  return createSpaceStageSet(scene, 'lagrange_crucible', {
    ...level,
    seed: 1,
    planet: { ...level.planet, planetType: 'scorched' },
    vortex: { ...level.vortex, shardTiers: 3, accentHex: 0x6ad4ff },
    plume: null,
  }, opts);
}

export function createLagrangePrecompileNodes() {
  // arenaStageSet adds createSpaceArenaPrecompileGroup for the shared kit before flight.
  // There are no Lagrange-only shader variants to compile a second time.
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'TetrahedronGeometry', 'BoxGeometry'];
}
