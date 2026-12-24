// frameMarks.js — one verdict for the world-space aiming marks over the card screens.
//
// When the hand of 3 opens (the run enters its `draft` breath) or the player dies (the ship is no
// longer alive), the red selection circle, the free pointer instrument and the hard lead glyph must
// get out of the cards' way. They fade over MARKS_FADE_SECONDS. At the next round start, or whenever
// the world is live again, they come back clean (no fade-in, no lock carried over): a fresh round
// starts with the marks fully on.
//
// Presentation only: this reads the sim state and never writes it. The pure predicate says which way
// the fade should go this frame; the stateful fade scalar owns the 0..1 value and is stepped on wall
// time (the caller passes the same wallDt the rest of the UI uses), so it keeps moving while the world
// is held behind the cards.

import { runHandUp } from '../data/swarmFloor.js';

export const MARKS_FADE_SECONDS = 0.2;

// A hitch must not snap the fade through itself.
const MAX_STEP_SECONDS = 0.1;

/**
 * Are the aiming marks wanted this frame? 1 = fully on, 0 = fully hidden.
 * Hand-open is runHandUp: once the cards close the pilot flies the floor and needs the pointer; death is a player that is no longer alive.
 * @param {object|null} state the live simulation state (read only).
 * @returns {number} 1 when marks should show, 0 when they should be gone.
 */
export function marksVisibility(state) {
  if (!state) return 1;
  const run = state.run;
  if (runHandUp(run)) return 0;
  const player = state.player;
  if (player && player.alive === false) return 0;
  return 1;
}

/**
 * The stateful fade behind the pure predicate. One instance lives in the target reticle (the single
 * owner of the pointer, sigil and lead glyph). `update` is stepped every frame with the frame clock's
 * wall step and returns the 0..1 multiplier the draw sites apply to their alpha.
 */
export function createMarksFade() {
  let value = 1;
  return {
    get value() { return value; },
    /**
     * Step the fade. Hidden fades 1 -> 0 over MARKS_FADE_SECONDS; visible snaps straight back to 1 so a
     * new round starts with clean marks (no half-faded glyph, no carried lock).
     * @param {object|null} state
     * @param {number} dt wall seconds for this frame.
     * @returns {number} the new 0..1 value.
     */
    update(state, dt) {
      const step = Math.min(Math.max(Number(dt) || 0, 0), MAX_STEP_SECONDS);
      if (marksVisibility(state) > 0) {
        value = 1;
      } else if (value > 0) {
        value = Math.max(0, value - step / MARKS_FADE_SECONDS);
      }
      return value;
    },
    /** Back to a clean, fully visible state (tests and reset paths). */
    reset() { value = 1; },
  };
}
