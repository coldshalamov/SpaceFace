// Run selection and presentation resets also run on the main thread when
// the worker owns the scene. Keep scene creation out of this dependency tree.
import { SWARM_RULESET } from '../data/swarmRuleset.js';
import { GameStartReadinessError } from './newGameStartTransition.js';
import { laneInputWrite } from './simLaneCommands.js';
import { createRunUiState } from './runUiState.js';

export async function resolveNewGamePlusOverlay(registry, opts = {}) {
  const request = opts && opts.newGamePlus;
  if (!request) return null;
  const saveSystem = registry && typeof registry.get === 'function' ? registry.get('save') : null;
  const overlay = saveSystem && typeof saveSystem.prepareNewGamePlusAsync === 'function'
    ? await saveSystem.prepareNewGamePlusAsync(request)
    : (saveSystem && typeof saveSystem.prepareNewGamePlus === 'function'
      ? saveSystem.prepareNewGamePlus(request) : null);
  if (overlay) return overlay;
  throw new GameStartReadinessError(
    'NEW_GAME_PLUS_UNAVAILABLE',
    'new-game-plus',
    'The selected completed-run save is no longer available for New Run+.',
  );
}

export function resetCombatInputMode(state, registry) {
  if (!state || !state.input) return;
  laneInputWrite(state, 'input.autoFire', false);
  // The worker owns this system during the worker lane and its new-game boot already resets the
  // native owner. Do not ask the presentation registry for a missing facade (which would emit a
  // facade-miss warning); main-lane/test registries still use the real public seam when present.
  const workerLane = !!(registry && registry.ctx && registry.ctx.simLane === 'worker');
  const assist = workerLane || !registry || typeof registry.get !== 'function'
    ? null : registry.get('autoTargetAssist');
  if (assist && typeof assist.reset === 'function') {
    assist.reset();
  } else if (assist && assist._runtime) {
    assist._runtime.lastActive = false;
    assist._runtime.lastReason = 'runtime-reset';
  }
}

// Resolve before the worker constructs its world. Other Crucible rulesets
// still enter through the regular flight scene.
export function newGameDoor(opts) {
  return opts?.crucibleLaunch === true && opts.crucibleSetup?.survivalRuleset === SWARM_RULESET
    ? 'swarm' : 'flight';
}

// The screen manager holds the original stack. Both realms clear it in place.
export function resetRunUiState(state, freshUi = null) {
  const ui = state.ui || (state.ui = {});
  const screenStack = Array.isArray(ui.screenStack) ? ui.screenStack : [];
  screenStack.length = 0;
  Object.assign(ui, freshUi || createRunUiState(screenStack), { screenStack });
}
