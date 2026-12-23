import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { FOUNDRY_GATE_LAMP_S, FOUNDRY_GATE_GRIND_S } from '../data/foundryHall.js';
import { getLoadSession } from '../core/loadSession.js';

// The first look at the hall uses the same lens as flight. At 1280 x 720 this
// position fits the live opening rocks, gate, throat, and near hearth rim.
export const FOUNDRY_OPENING_VIEW = Object.freeze({ x: -60, z: 150, distance: 880 });
const HOLD_MS = (FOUNDRY_GATE_LAMP_S + FOUNDRY_GATE_GRIND_S) * 1000;
// fh2.refvid.04 (C2) — an early pilot input eases back to normal flight framing over
// 0.45 s instead of snapping. Firing and steering stay live throughout the ease.
export const FOUNDRY_OPENING_EARLY_EASE_MS = 450;
const SETTLE_MS = FOUNDRY_OPENING_EARLY_EASE_MS;

function smoothstep(t) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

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
  let dismissAtMs = null;
  return {
    dismiss(run) {
      token = run?.retireToken ?? null;
      finished = true;
      dismissAtMs = null;
    },
    weight(state, center, mayFrame, pageNowMs, stern = false, gateOpen) {
      const run = state.run;
      if (run?.kind !== 'survival' || run.ruleset !== 'swarm' || run.arenaId !== FOUNDRY_ARENA_ID
        || run.wave !== 1 || run.practice || !Number.isSafeInteger(run.retireToken)) return 0;
      const fresh = run.retireToken !== token;
      if (fresh) {
        token = run.retireToken;
        finished = false;
        dismissAtMs = null;
      }
      if (finished || (state.mode !== 'loading' && state.mode !== 'flight')
        || (run.phase !== 'arena_intro' && run.phase !== 'wave_intro' && run.phase !== 'active')) return 0;
      // Reduced motion, a stern start and photo mode skip the establishing shot
      // cleanly and at once — no ease is owed there.
      if (!mayFrame || (fresh && stern)) {
        finished = true;
        return 0;
      }
      if (!Number.isFinite(center?.x) || !Number.isFinite(center?.z)) return 0;
      // The gate can be ahead of (or well behind) page time on reveal. Once
      // open, keep easing even if it closes again. A pilot can leave at any time.
      if (dismissAtMs == null && state.mode === 'flight') {
        const reveal = state.render ? getLoadSession(state.render).veil.liftCost : null;
        if (stern || pilotTakesControl(state.input) || state.player?.tether?.active === true) dismissAtMs = pageNowMs;
        else if (reveal?.release && Number.isFinite(reveal.at)) {
          if (!Number.isFinite(gateOpen)) {
            if (pageNowMs >= reveal.at + HOLD_MS) dismissAtMs = reveal.at + HOLD_MS;
          }
          else if (gateOpen >= 1) dismissAtMs = pageNowMs;
        }
      }
      if (dismissAtMs == null) return 1;
      const t = (pageNowMs - dismissAtMs) / SETTLE_MS;
      if (t >= 1) finished = true;
      return 1 - smoothstep(t);
    },
  };
}
