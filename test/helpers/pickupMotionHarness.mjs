import { createPickupMotionTracker as createTracker, globalPickupMotion as globalTracker, pickupMotionTarget } from '../../src/render/pickupMotionPresentation.js';
import { applyLocalMotionPose } from '../../src/render/instanceLayer/poseOffsets.js';

// Use the same tracker -> direct/credit-chip submission sequence as the renderer.
function liveTracker(tracker) {
  const adapter = Object.create(tracker);
  adapter.updatePickupMotion = (...args) => {
    const pose = tracker.updatePickupMotion(...args);
    if (pose) applyLocalMotionPose(pickupMotionTarget(args[1]), pose);
    return pose;
  };
  return adapter;
}
export function createPickupMotionTracker() { return liveTracker(createTracker()); }
export const globalPickupMotion = liveTracker(globalTracker);
