// The sim names each beat; presentation chooses whether and how long it bends time.
import { createTimeEffects } from '../core/timeEffects.js';
import { arcadeEffectsLevel } from '../data/swarmJuice.js';
import { HERO_BEAT_EVENT } from '../systems/heroBeat.js';
import { motionReducedFromSettings } from './vfxAccessibility.js';

const TIME_BEAT_ROWS = Object.freeze({
  hero: Object.freeze({ scale: 0.001, holdMs: 45, easeOutMs: 15 }),
  // Your death is a vanquish, not a cut: the world dips to 0.3 for 400 ms wall and eases
  // back over 100 ms while the wreck breaks up. Run Over still opens on sim seconds.
  death: Object.freeze({ scale: 0.3, holdMs: 400, easeOutMs: 100 }),
});
export const HERO_TIME_BEAT_SOURCE = 'beat:hero';
export const DEATH_TIME_BEAT_SOURCE = 'beat:death';

export function beatEffectsAllowed(state) {
  return !!state && arcadeEffectsLevel(state.settings) === 'full'
    && !motionReducedFromSettings(state.settings);
}

export function registerTimeBeats({ state, bus, timeEffects = createTimeEffects(state) }) {
  const offHero = bus.on(HERO_BEAT_EVENT, (beat) => {
    if (!beatEffectsAllowed(state)) return;
    // The hero receipt marks the impact chain's contact (t=0).
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.hero);
    state.render?.cameraCtrl?.kickForHeroBeat?.(beat);
  });
  const requestDeathBeat = () => {
    if (!beatEffectsAllowed(state)) return;
    timeEffects.holdFor(DEATH_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.death);
  };
  // combat.kill branches the player's own hull to player:death — it never emits
  // entity:killed for the player — while the damage fallback still names that kill
  // entity:killed. Either receipt for the player's own hull asks once, through the
  // one death source; NPC kills never ask.
  const offDeath = bus.on('player:death', requestDeathBeat);
  const offPlayerKilled = bus.on('entity:killed', (p) => {
    const id = p?.id ?? p?.targetId ?? p?.entityId;
    if (state.playerId != null && id === state.playerId) requestDeathBeat();
  });
  return () => {
    offHero();
    offDeath();
    offPlayerKilled();
    timeEffects.clear(HERO_TIME_BEAT_SOURCE);
    timeEffects.clear(DEATH_TIME_BEAT_SOURCE);
  };
}
