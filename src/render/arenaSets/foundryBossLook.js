// A boss turns the Foundry into a different room (fh2-look-world-boss-arena-entry-look).
//
// The one owner of that change: dread when a boss hull is in the hall, release when it falls.
// Pure state (no Three.js, no DOM, no clock of its own). Each frame the set hands it how many boss
// hulls are alive in the room and the round the run is on, and writes what comes back into the
// hall's lamp tint and light dials. The grade moves through the one look owner (look.js): this
// tells it the mood and the seconds.
//
// Two clocks, on purpose (src/render/worldFrame.js). The hall's light is lighting: it steps on the
// world frame the set is handed, like the floods and the doors beside it. The grade steps on the
// presentation frame, as every look mood does. In ordinary play both run the same curve over the
// same second. In bullet time, and through a kill's freeze, the hall slows and holds with the
// world, so the beat is still whole when the world releases; the grade keeps its own time.
//
//   idle ──a boss hull is in the hall──▶ in ──the boss falls──▶ white beat, 0.15 s ──▶ idle
//   ▲                                     │
//   └──── the pilot is down, or the run starts over ────┘  no beat: the hall simply comes back
//
// "Fell" is read, not announced: the set has no bus. A boss hull leaves the room's rows when it
// dies (every removal marks a hull dead), so the hull that leaves while the pilot is still flying
// has fallen, unless the run has gone back to an earlier round: a restart opens on round one. The
// round may jump ahead at the fall (a champion's round ends its stage there), which is still a fall.
//
// The hall is a closed room that takes none of the scene's light rig (foundryStoredLightMaterial),
// so "the room darkens" is its own stored light dimming. The mood row `boss_hall` carries the same
// moves as numbers for the picture; `houseGain` is its ambient, `lampAmber` its furnace key.

import { beginLookMood, currentLookMoodId } from '../look.js';

export const FOUNDRY_BOSS_LOOK = Object.freeze({
  mood: 'boss_hall',
  enterS: 1.2,     // dread: the hall eases over this long once a boss hull is in it
  restoreS: 0.5,   // release: the hall comes back over this long
  flashS: 0.15,    // the white lamp beat when the boss falls
  flashGain: 2.4,  // the beat's lamps: white and past the bloom knee
  houseGain: 0.6,  // the floods sit at 0.6 of their light while the boss is in the hall
  fireGain: 0.85,  // the furnaces and their pools barely dim: amber is what is left
  lampAmber: Object.freeze([1, 0.478, 0.188]), // 0xff7a30, as a tint on the white lamp set
});

const smooth = x => x * x * (3 - 2 * x);
// Lands on the authored number at either end, not on a rounding of the lerp.
const mix = (from, to, t) => t <= 0 ? from : t >= 1 ? to : from + (to - from) * t;

/** Where the beat stands 0..1 of its length: held, then away. Zero outside the beat. */
function beat(seconds) {
  const t = seconds / FOUNDRY_BOSS_LOOK.flashS;
  if (!(t >= 0) || t >= 1) return 0;
  return t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
}

export function createFoundryBossLook() {
  let phase = 'idle';
  // Position in the ease, 0..1 of the time. One position for both directions, so a boss that
  // returns mid-restore continues from where the hall is instead of starting over.
  let amount = 0;
  let round = null;
  let moodBefore = null;
  // Seconds since the boss fell; negative when no beat is running.
  let sinceFall = -1;
  const out = { house: 1, fire: 1, lamp: [1, 1, 1] };

  /**
   * Advance one frame. `bossHulls` is how many boss hulls are alive in the hall (zero: none),
   * `pilotFlying` whether the pilot's hull is up, and `runRound` the round the run is on.
   * Reduced flash drops the beat.
   */
  function step(dt, bossHulls, pilotFlying, runRound, { flashReduce = false } = {}) {
    const seconds = Number.isFinite(dt) && dt > 0 ? dt : 0;
    let fellNow = false;
    if (bossHulls > 0) {
      if (phase === 'idle') moodBefore = currentLookMoodId();
      // The hall holds its mood while the boss lives: a sector look applied over it is put back. The
      // grade resumes from where the hall's light already is, never over the whole ease again.
      if (phase !== 'in' || currentLookMoodId() !== FOUNDRY_BOSS_LOOK.mood) {
        beginLookMood(FOUNDRY_BOSS_LOOK.mood, Math.max(FOUNDRY_BOSS_LOOK.restoreS, FOUNDRY_BOSS_LOOK.enterS * (1 - amount)));
      }
      phase = 'in';
      round = runRound ?? null;
      sinceFall = -1;
      amount = Math.min(1, amount + seconds / FOUNDRY_BOSS_LOOK.enterS);
    } else if (phase === 'in') {
      beginLookMood(moodBefore, FOUNDRY_BOSS_LOOK.restoreS);
      phase = 'out';
      const runStartedOver = round != null && runRound != null && runRound < round;
      fellNow = pilotFlying && !runStartedOver && !flashReduce;
      sinceFall = fellNow ? 0 : -1;
    }
    if (phase === 'out') {
      amount = Math.max(0, amount - seconds / FOUNDRY_BOSS_LOOK.restoreS);
      // A fall lands on the frame that shows it. That frame is the death burst's, and often a long
      // one, so the beat starts on it rather than losing its length to it.
      if (!fellNow && sinceFall >= 0) sinceFall += seconds;
      if (amount <= 0) {
        phase = 'idle';
        sinceFall = -1;
      }
    }

    const eased = smooth(amount);
    const flash = beat(sinceFall);
    out.house = mix(1, FOUNDRY_BOSS_LOOK.houseGain, eased);
    out.fire = mix(1, FOUNDRY_BOSS_LOOK.fireGain, eased);
    for (let i = 0; i < 3; i++) {
      const tint = mix(1, FOUNDRY_BOSS_LOOK.lampAmber[i], eased);
      out.lamp[i] = mix(tint, FOUNDRY_BOSS_LOOK.flashGain, flash);
    }
    return out;
  }

  /** The hall is gone (the set is disposed): put the picture back now, with no ease and no beat. */
  function reset() {
    if (currentLookMoodId() === FOUNDRY_BOSS_LOOK.mood) beginLookMood(moodBefore, 0);
    phase = 'idle';
    amount = 0;
    round = null;
    sinceFall = -1;
  }

  return { step, reset, get inHall() { return phase === 'in'; } };
}
