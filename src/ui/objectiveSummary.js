// The saved-objective summary line the title Continue card and the Load list show.
import { INTERNAL_47A_TITLE, SAMPLE_JOB_TITLE } from '../data/contractTitle.js';
export { INTERNAL_47A_TITLE };

/** Older cards can still carry the filing title inside a longer summary. */
export function playerFacingObjectiveSummary(text) {
  const src = String(text || '');
  return src.replace(INTERNAL_47A_TITLE, SAMPLE_JOB_TITLE);
}
