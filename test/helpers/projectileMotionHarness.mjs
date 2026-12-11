import { createProjectileMotionTracker as createTracker } from '../../src/render/projectileMotionPresentation.js';
import { applyLocalMotionPose } from '../../src/render/instanceLayer/poseOffsets.js';

// Drive the renderer's tracker -> per-entity submission sequence.
export function createProjectileMotionTracker() {
  const tracker = createTracker();
  const sample = tracker.updateProjectileMotion.bind(tracker);
  tracker.updateProjectileMotion = (...args) => {
    const pose = sample(...args);
    if (pose) applyLocalMotionPose(args[1], pose);
    return pose;
  };
  return tracker;
}
