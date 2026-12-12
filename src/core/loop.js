// The caller supplies a ready worker lane. Missing simulation is a boot
// failure. Never build another world on the presentation thread.
import { createPresentationRunner, LOOP_LIFECYCLE_STATES } from './presentationRunner.js';

export { advanceFixedTimestep, LOOP_FIXED_DT, MAX_CATCHUP_STEPS } from './simulationRunner.js';
export { createPresentationRunner, LOOP_LIFECYCLE_STATES };

export function startLoop(state, registry, deps = {}) {
  return createPresentationRunner(state, registry, deps.simulationRunner, deps);
}
