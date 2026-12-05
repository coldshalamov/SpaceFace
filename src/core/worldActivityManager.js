// One per-tick activity authority. Physics, AI, and presentation consume this
// frame; they do not rebuild membership themselves.

export {
  ensureActivityClassified,
  entityNeedsAiThink,
  entityNeedsPhysics,
  getActivityOwnerEntities,
  getActivityTransitionEntities,
  getActivityInitialInactiveEntities,
  getActivityWakeEvents,
  physicsReachWuFromState,
  registerActivityPresentationMirror,
} from '../world/activityRuntime.js';

import {
  ensureActivityClassified as classify,
  isActivityPresentationMirror,
  maintainPresentationActivity,
} from '../world/activityRuntime.js';
import { leanEnabled } from '../runtime/renderPath.js';
// Track D's one default (src/ui/hudLeanInputs.js imports only renderPath, so this stays pure).
import { PRESENTATION_LEAN_DEFAULT } from '../ui/hudLeanInputs.js';

export { getLeanPresentationActivityStats, maintainPresentationActivity } from '../world/activityRuntime.js';

/**
 * Lean presentation, step D2 (SF_RENDER_PATH): the render lane's activity frame is maintained
 * on change (spawn, despawn, state change, a 64 wu cell crossing, a spent validity margin) instead
 * of rescanning the mirrored world. Only the main lane's mirror takes it; the authoritative sim
 * always runs ensureActivityClassified, so simulation behaviour cannot move.
 */
export function activityPresentationLean(state) {
  return isActivityPresentationMirror(state) && leanEnabled(PRESENTATION_LEAN_DEFAULT);
}

function classifyFor(state) {
  return activityPresentationLean(state) ? maintainPresentationActivity(state) : classify(state);
}

export function publishActivityFrame(state) {
  return classifyFor(state);
}

export function getActivityFrame(state) {
  const runtime = classifyFor(state);
  if (!runtime) return null;
  const frame = runtime.frame || (runtime.frame = {
    exactIds: runtime.exactIds,
    nearIds: runtime.nearIds,
    abstractIds: runtime.abstractIds,
    dormantIds: runtime.dormantIds,
    activeAiEntities: runtime.activeAiEntities,
    activeTrafficEntities: runtime.activeTrafficEntities,
    activityTransitionAiEntities: runtime.activityTransitionAiEntities,
    renderGlassIds: runtime.glassIds,
    renderRunwayIds: runtime.runwayIds,
    exactDynamicEntities: runtime.physicsDynamics,
    exactStaticCells: runtime.physicsStatics,
    physicsReachWu: runtime.physicsReachWu,
    counts: runtime.counts,
    reasonsById: runtime.reasonsById,
    changedIds: runtime.changedIds,
    wakeEventsById: runtime.wakeEventsById,
    wakeTokensById: runtime.wakeTokensById,
  });
  frame.exactIds = runtime.exactIds;
  frame.nearIds = runtime.nearIds;
  frame.abstractIds = runtime.abstractIds;
  frame.dormantIds = runtime.dormantIds;
  frame.activeAiEntities = runtime.activeAiEntities;
  frame.activeTrafficEntities = runtime.activeTrafficEntities;
  frame.activityTransitionAiEntities = runtime.activityTransitionAiEntities;
  frame.renderGlassIds = runtime.glassIds;
  frame.renderRunwayIds = runtime.runwayIds;
  frame.exactDynamicEntities = runtime.physicsDynamics;
  frame.exactStaticCells = runtime.physicsStatics;
  frame.physicsReachWu = runtime.physicsReachWu;
  frame.counts = runtime.counts;
  frame.reasonsById = runtime.reasonsById;
  frame.changedIds = runtime.changedIds;
  frame.wakeEventsById = runtime.wakeEventsById;
  frame.wakeTokensById = runtime.wakeTokensById;
  frame.classifyVisits = runtime.classifyVisits;
  frame.classifyMode = runtime.classifyMode;
  return frame;
}
