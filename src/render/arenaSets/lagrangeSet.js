// Lagrange Rift stage set — open zero-g space, no deck.
//
// The level data owns every coordinate; `spaceStageSet` owns the root/center contract and the
// shared visual kit. This file only binds the two together so `arenaStageSet.js` can delegate.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { createSpaceStageSet } from './spaceStageSet.js';

export function createLagrangeSet(scene, opts = {}) {
  const level = spaceLevelFor('lagrange_crucible', { x: 0, z: 0 });
  return createSpaceStageSet(scene, 'lagrange_crucible', level, opts);
}

export function createLagrangePrecompileNodes() {
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'TetrahedronGeometry', 'BoxGeometry'];
}
