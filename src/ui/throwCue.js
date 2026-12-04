import { getPromptDevice } from './bindings.js';
import { verbChip } from './controlPrompts.js';

// The aimed release names the live Line binding or the touch flick gesture.
export function throwActionCue(state) {
  const device = getPromptDevice();
  if (device === 'touch') return 'FLICK · THROW';
  return verbChip(state, 'tether', 'THROW');
}

// The same tag can light up when the rope's release window opens on the aimed target.
export function releaseWindowOpen(state, targetId) {
  const throwState = state?.massline2?.throw;
  if (!throwState || (targetId !== undefined && throwState.aimTargetId !== targetId)) return false;
  const sol = throwState.solution;
  return !!(sol?.valid && sol.onSolution && !sol.decisionStale && !sol.degraded && sol.windowOpen !== false);
}
