import { createAsteroidMotionTracker as createTracker } from '../../src/render/asteroidMotionPresentation.js';
import { submitAsteroidPose } from '../../src/render/instanceLayer/instanceLayer.js';

// Drive the same tracker -> pool submission sequence as the renderer.
export function createAsteroidMotionTracker() {
  const tracker = createTracker();
  const sample = tracker.updateAsteroidMotion.bind(tracker);
  tracker.updateAsteroidMotion = (...args) => {
    const pose = sample(...args);
    if (pose) submitAsteroidPose(args[4]?.instancePool, pose.body, pose);
    return pose;
  };
  return tracker;
}
