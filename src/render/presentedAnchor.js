// Present an entity's anchor at the moment the drawn hull shows, not at the live sim tick.
//
// The one reader now lives in presentedFrameRecord.js (representative actor, Line root, snapshot
// fence, render table, then the prevPos->pos blend). These names stay as the call-site vocabulary
// for tethers, trails, beams and VFX; they add no second path.

import {
  beginPresentedFrame, endPresentedFrame, presentedFrameEpoch, readPresentedXZ, readPresentedRot,
} from './presentedFrameRecord.js';

/** Open the shared presented-pose cache for one drawn frame's effect update. */
export const beginPresentedAnchorFrame = beginPresentedFrame;
/** Close the frame cache; later reads resolve against the fence directly again. */
export const endPresentedAnchorFrame = endPresentedFrame;
/** Current open anchor-frame epoch, or 0 while no frame is open. */
export const presentedAnchorFrameEpoch = presentedFrameEpoch;
/** The entity's drawn anchor {x, z}; always writes `out`. */
export const presentedAnchorXZ = readPresentedXZ;
/** The entity's drawn heading. */
export const presentedAnchorRot = readPresentedRot;
