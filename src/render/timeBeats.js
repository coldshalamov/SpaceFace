// The sim names each beat; presentation chooses whether and how long it bends time.
import { createTimeEffects } from '../core/timeEffects.js';
import { arcadeEffectsLevel } from '../data/swarmJuice.js';
import { HERO_BEAT_EVENT } from '../systems/heroBeat.js';
import { motionReducedFromSettings } from './vfxAccessibility.js';

const TIME_BEAT_ROWS = Object.freeze({
  hero: Object.freeze({ scale: 0.001, holdMs: 45, easeOutMs: 15 }),
});
export const HERO_TIME_BEAT_SOURCE = 'beat:hero';

export function beatEffectsAllowed(state) {
  return !!state && arcadeEffectsLevel(state.settings) === 'full'
    && !motionReducedFromSettings(state.settings);
}

export function registerTimeBeats({ state, bus, timeEffects = createTimeEffects(state) }) {
  const off = bus.on(HERO_BEAT_EVENT, (beat) => {
    if (!beatEffectsAllowed(state)) return;
    // The hero receipt marks the impact chain's contact (t=0).
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.hero);
    state.render?.cameraCtrl?.kickForHeroBeat?.(beat);
  });
  return () => {
    off();
    timeEffects.clear(HERO_TIME_BEAT_SOURCE);
  };
}
