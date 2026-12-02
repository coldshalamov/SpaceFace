// Cryo Graveyard stage set — open zero-g glacial space, no deck.
//
// The level data owns every coordinate; `spaceStageSet` owns the root/center contract and the
// shared visual kit. This file only binds the two together so `arenaStageSet.js` can delegate.

import { spaceLevelFor } from '../../data/swarmSpaceLevels.js';
import { createSpaceStageSet } from './spaceStageSet.js';

export function createCryoSet(scene, opts = {}) {
  const level = spaceLevelFor('cryo_drift', { x: 0, z: 0 });
  return createSpaceStageSet(scene, 'cryo_drift', level, opts);
}

export function createCryoPrecompileNodes() {
  return null;
}

/** Literal geometry classes the stage can mint (the audit's ring ban reads this without a GPU). */
export function stageGeometryKinds() {
  return ['IcosahedronGeometry', 'CylinderGeometry', 'TetrahedronGeometry', 'BoxGeometry'];
}
