// src/data/runOverVerdicts.js — Run Over plate verdicts, one frozen list per ending cause.
// Copied byte for byte from docs/worldbuilding/vibe/LINE-BANKS.md section 6. Line 0 of each
// list is the line that shipped first. The pick is a pure function of the settled result
// (seed + deepest wave), so the same run always shows the same line and a re-render never
// flickers, while the next run usually lands elsewhere in the list.
import { hash32 } from '../core/rng.js';

export const RUN_OVER_BRIEF_S = 45;

export const RUN_OVER_VERDICTS = Object.freeze({
  brief: Object.freeze([
    'Died as you lived. Briefly.',
    'Short show. Refunds denied.',
    'Blink and the crowd missed it.',
    'Fastest exit this week.',
  ]),
  wall: Object.freeze([
    'You hit the wall.',
    'The wall is undefeated.',
    'Wall one. Pilot nil.',
    'The wall didn\'t move. Walls don\'t.',
    'Found the wall. The hard way.',
    'Architecture wins again.',
  ]),
  thrown: Object.freeze([
    'They threw it back.',
    'Hit by your own idea.',
    'Killed by ammunition. Somebody else\'s.',
    'Caught it. With your face.',
    'The rocks learned from you.',
  ]),
  rammed: Object.freeze([
    'They rammed you.',
    'Run over. Literally.',
    'Traffic accident. Fatal paperwork.',
    'Head-on. They had a bigger head.',
  ]),
  blast: Object.freeze([
    'They blew you open.',
    'Opened like a tin.',
    'Loud ending. Good for business.',
    'Bang. Then the bill.',
    'They sent fireworks. You caught them.',
  ]),
  crush: Object.freeze([
    'You got crushed.',
    'Flat-packed.',
    'Folded like a receipt.',
    'Too heavy to argue with.',
  ]),
  self: Object.freeze([
    'You did that yourself.',
    'Own goal. The crowd loved it.',
    'Self-inflicted. Saves on paperwork.',
  ]),
  other: Object.freeze([
    'They got you.',
    'You keep the Scrap. Not the ship.',
    'Sweep up. Next pilot.',
    'Well. That happened.',
    'Your seat\'s already resold.',
  ]),
  extracted: Object.freeze([
    'You took the money and ran.',
    'Cashed out. Coward\'s money spends fine.',
  ]),
  win: Object.freeze([
    'Still standing.',
    'The house pays. Reluctantly.',
  ]),
});

/** The verdict for one list key, picked from the run's seed and deepest wave. */
export function runOverVerdictFrom(listKey, result) {
  const list = RUN_OVER_VERDICTS[listKey] || RUN_OVER_VERDICTS.other;
  return list[hash32('run-over', Number(result?.seed) || 0, Number(result?.deepestWave ?? result?.wave) || 0) % list.length];
}
