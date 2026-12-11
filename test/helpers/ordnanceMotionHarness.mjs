import { createOrdnanceMotionTracker as createTracker } from '../../src/render/ordnanceMotionPresentation.js';
import { applyLocalMotionPose } from '../../src/render/instanceLayer/poseOffsets.js';

// Use the same tracker -> per-entity submission sequence as the renderer.
export function createOrdnanceMotionTracker() {
  const tracker = createTracker();
  const sample = tracker.updateOrdnanceMotion.bind(tracker);
  tracker.updateOrdnanceMotion = (...args) => {
    const pose = sample(...args);
    if (pose) applyLocalMotionPose(args[1], pose);
    return pose;
  };
  return tracker;
}
