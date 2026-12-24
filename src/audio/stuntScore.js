// Presentation-only stunt phrasing. Reuse the two stunt recipes; never touch combo scoring.
import { scoreNoteHz } from './scoreDirector.js';

const NOTES = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
export function stuntLinkRate(acts, identity) {
  // The combo caps at 32 acts. A diatonic staircase stays audible across that whole range.
  const step = Math.max(0, Math.min(31, Math.floor(Number(acts) || 1) - 1));
  const index = step % 7;
  return scoreNoteHz(NOTES[index], 4 + Math.floor(step / 7) + (index > 1 ? 1 : 0), identity) / 880;
}

export function stuntBankTier(bank) {
  const points = Math.max(0, Number(bank && bank.points) || 0);
  return points >= 2000 ? 2 : points >= 500 ? 1 : 0;
}
