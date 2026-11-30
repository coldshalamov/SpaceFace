import { lineLessonBody } from '../data/lineProgression.js';
import { openingQuiet } from '../onboarding/openingQuiet.js';

// The opening lesson has one rope speaker: until the first throw lands, only the authored lesson
// body may carry the floating latch verb. Anything else the acquisition solver can physically take
// (traffic, stations, ordinary rocks) stays unlabelled so passing mass does not steal the lesson.
export function openingHushesLatchVerb(state, entity) {
  return !!(openingQuiet(state)
    && !(state.onboarding && state.onboarding.firstThrowSeen === true)
    && !lineLessonBody(entity));
}
