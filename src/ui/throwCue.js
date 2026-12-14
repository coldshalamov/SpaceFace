import { verbChip } from './controlPrompts.js';

// The Rope key on a held body lets it go (owner ruling 2026-12-13): 'F · LET GO' with the live
// binding, 'TAP · LET GO' on touch. There is no throw on the Rope and no release window to light.
export function throwActionCue(state) {
  return verbChip(state, 'tether', 'LET GO');
}
