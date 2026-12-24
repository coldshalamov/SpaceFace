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
  mirroredRenderFrame,
  maintainPresentationActivity,
} from '../world/activityRuntime.js';

export { getLeanPresentationActivityStats, maintainPresentationActivity } from '../world/activityRuntime.js';

/**
 * Lean presentation, step D2 : the render lane's activity frame is maintained
 * on change (spawn, despawn, state change, a 64 wu cell crossing, a spent validity margin) instead
 * of rescanning the mirrored world. Only the main lane's mirror takes it; the authoritative sim
 * always runs ensureActivityClassified, so simulation behaviour cannot move.
 */
export function activityPresentationLean(state) {
  return isActivityPresentationMirror(state);
}

function classifyFor(state) {
  return activityPresentationLean(state) ? maintainPresentationActivity(state) : classify(state);
}

export function publishActivityFrame(state) {
  return classifyFor(state);
}

export function getRenderActivityFrame(state) {
  return mirroredRenderFrame(state) || getActivityFrame(state);
}

export function getActivityFrame(state) {
  const runtime = classifyFor(state);
  if (!runtime) return null;
  const frame = runtime.frame || (runtime.frame = {});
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
