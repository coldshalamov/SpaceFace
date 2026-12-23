import { lineLessonBody } from '../data/lineProgression.js';
import { openingLessonRock } from '../onboarding/openingQuiet.js';

// The opening lesson has one rope speaker: until the first throw lands, only the lesson body may carry
// the floating latch verb, whether it was staged or is a loose rock the lesson moved to. Anything else
// the Rope can take (traffic, stations, ordinary rocks) stays unlabelled.
export function openingHushesLatchVerb(state, entity) {
  const ob = state && state.onboarding;
  return !!(ob && ob.active === true && ob.finished !== true && ob.firstThrowSeen !== true
    && !lineLessonBody(entity) && !(entity && entity === openingLessonRock(state)));
}
