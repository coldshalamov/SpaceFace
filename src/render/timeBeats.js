// The sim names each beat; presentation chooses whether and how long it bends time.
import { createTimeEffects } from '../core/timeEffects.js';
import { arcadeEffectsLevel } from '../data/swarmJuice.js';
import { HERO_BEAT_EVENT } from '../systems/heroBeat.js';
import { motionReducedFromSettings } from './vfxAccessibility.js';

const TIME_BEAT_ROWS = Object.freeze({
  hero: Object.freeze({ scale: 0.001, holdMs: 45, easeOutMs: 15 }),
  // The ram blade: a short catch as it bites its first ship, a longer one when something stops it.
  bladeBite: Object.freeze({ scale: 0.001, holdMs: 25, easeOutMs: 15 }),
  bladeStop: Object.freeze({ scale: 0.001, holdMs: 45, easeOutMs: 15 }),
  // Your death is a vanquish, not a cut: the world dips to 0.3 for 400 ms wall and eases
  // back over 100 ms while the wreck breaks up. Run Over still opens on sim seconds.
  death: Object.freeze({ scale: 0.3, holdMs: 400, easeOutMs: 100 }),
  // The boss going down gets MORE on top of the normal hero stop, not a different system:
  // the world drags at 0.35 for 600 ms wall and eases back over 150 ms while the stencilled
  // word and the horn land. Full effects only, like every row here.
  boss: Object.freeze({ scale: 0.35, holdMs: 600, easeOutMs: 150 }),
});
export const HERO_TIME_BEAT_SOURCE = 'beat:hero';
export const DEATH_TIME_BEAT_SOURCE = 'beat:death';
export const BOSS_TIME_BEAT_SOURCE = 'beat:boss';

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
  const offBlade = bus.on('blade:struck', (p) => {
    // Once per charge, so that a pack does not stutter; a stop always speaks.
    if (!p || (p.count > 1 && !p.stopped) || !beatEffectsAllowed(state)) return;
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, p.stopped ? TIME_BEAT_ROWS.bladeStop : TIME_BEAT_ROWS.bladeBite);
    state.render?.cameraCtrl?.kickForHeroBeat?.({ cause: 'ramBlade', impactNormal: p.impactNormal });
  });
  const requestDeathBeat = () => {
    if (!beatEffectsAllowed(state)) return;
    timeEffects.holdFor(DEATH_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.death);
  };
  // combat.kill branches the player's own hull to player:death — it never emits
  // entity:killed for the player — while the damage fallback still names that kill
  // entity:killed. Either receipt for the player's own hull asks once, through the
  // one death source; NPC kills never ask.
  const offMawIntro = bus.on('swarm:bossIntro', (intro) => {
    if (intro?.wave === 5 && /iron maw/i.test(intro.name || '') && beatEffectsAllowed(state)) {
      timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.hero);
    }
  });
  const offDeath = bus.on('player:death', requestDeathBeat);
  const offPlayerKilled = bus.on('entity:killed', (p) => {
    const id = p?.id ?? p?.targetId ?? p?.entityId;
    if (state.playerId != null && id === state.playerId) requestDeathBeat();
  });
  // swarmJuice publishes exactly one swarm:bossDown per boss (its _bossDownSent
  // census verdict), so this asks once per boss. The hero stop for the same fall
  // still arrives through hero:beat (bossBreak); the lower scale wins while both
  // live, then this row carries the drag on its own. No camera look is requested.
  const offBossDown = bus.on('swarm:bossDown', () => {
    if (!beatEffectsAllowed(state)) return;
    timeEffects.holdFor(BOSS_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.boss);
  });
  return () => {
    offHero();
    offBlade();
    offMawIntro();
    offDeath();
    offPlayerKilled();
    offBossDown();
    timeEffects.clear(HERO_TIME_BEAT_SOURCE);
    timeEffects.clear(DEATH_TIME_BEAT_SOURCE);
    timeEffects.clear(BOSS_TIME_BEAT_SOURCE);
  };
}
