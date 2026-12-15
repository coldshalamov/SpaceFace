import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { getLoadSession } from '../core/loadSession.js';

// The first look at the hall uses the same lens as flight. At 1280 x 720 this
// position fits the live opening rocks, gate, throat, and near hearth rim.
export const FOUNDRY_OPENING_VIEW = Object.freeze({ x: -60, z: 130, distance: 760 });
const HOLD_MS = 1100;
const SETTLE_MS = 250;

function pilotTakesControl(input) {
  if (!input || input.blocked) return false;
  const actions = input.actions;
  return input.fire || input.boost || input.brake || input.manualFlightInput
    || actions?.tetherFire || actions?.tetherCut || actions?.throwTap || actions?.touchThrow
    || actions?.deployWell || actions?.deployRepulsor || actions?.dropBomb || actions?.gyreSnare
    || (!input.autoFire && (Math.abs(input.moveX || 0) > 0.08 || Math.abs(input.moveZ || 0) > 0.08
      || (!input.turnIntentFromAim && Math.abs(input.turnIntent || 0) > 0.08)));
}

export function createFoundryOpeningCamera() {
  let token = null;
  let finished = false;
  return {
    dismiss(run) {
      token = run?.retireToken ?? null;
      finished = true;
    },
    weight(state, center, mayFrame, pageNowMs) {
      const run = state.run;
      if (run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.arenaId !== FOUNDRY_ARENA_ID
        || run.wave !== 1 || run.practice || !Number.isSafeInteger(run.retireToken)) return 0;
      if (run.retireToken !== token) {
        token = run.retireToken;
        finished = false;
      }
      if (finished || (state.mode !== 'loading' && state.mode !== 'flight')
        || (run.phase !== 'arena_intro' && run.phase !== 'wave_intro' && run.phase !== 'active')) return 0;
      if (!mayFrame || state.mode === 'flight' && pilotTakesControl(state.input)) {
        finished = true;
        return 0;
      }
      if (!Number.isFinite(center?.x) || !Number.isFinite(center?.z)) return 0;
      const reveal = state.render ? getLoadSession(state.render).veil.liftCost : null;
      if (reveal?.release !== true || !Number.isFinite(reveal.at)) return 1;
      const age = pageNowMs - reveal.at;
      if (age >= HOLD_MS + SETTLE_MS) {
        finished = true;
        return 0;
      }
      const t = Math.max(0, (age - HOLD_MS) / SETTLE_MS);
      return 1 - t * t * (3 - 2 * t);
    },
  };
}
