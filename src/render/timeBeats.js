// The sim names each beat; presentation chooses whether and how long it bends time.
import { createTimeEffects } from '../core/timeEffects.js';
import { arcadeEffectsLevel } from '../data/swarmJuice.js';
import { HERO_BEAT_EVENT } from '../systems/heroBeat.js';
import { motionReducedFromSettings } from './vfxAccessibility.js';
import { createRamReader } from '../presentation/ramPicture.js';

const TIME_BEAT_ROWS = Object.freeze({
  hero: Object.freeze({ scale: 0.001, holdMs: 45, easeOutMs: 15 }),
  // Your death is a vanquish, not a cut: the world dips to 0.3 for 400 ms wall and eases
  // back over 100 ms while the wreck breaks up. Run Over still opens on sim seconds.
  death: Object.freeze({ scale: 0.3, holdMs: 400, easeOutMs: 100 }),
  // The boss going down gets MORE on top of the normal hero stop, not a different system:
  // the world drags at 0.35 for 600 ms wall and eases back over 150 ms while the stencilled
  // word and the horn land. Full effects only, like every row here.
  boss: Object.freeze({ scale: 0.35, holdMs: 600, easeOutMs: 150 }),
  bossReduced: Object.freeze({ scale: 0.35, holdMs: 300, easeOutMs: 150 }),
});
// A ram holds the world for as long as the thing it hit deserves: a Wasp is a tick, a wall is a thud.
const RAM_HOLD_MS = 20, RAM_HOLD_GROWS_MS = 55;
// Down a row only the heavy ones catch again, and half as long, so that it shudders and never stutters.
const ROW_HOLD_FROM = 0.5;
// In a fight somebody is always pressing something: only a press after this ends the boss hold.
const BOSS_HOLD_DEAF_MS = 450;
// The round's last kill gets the hero stop, unless the same blow just had one.
const LAST_KILL_GAP_MS = 400;
export const HERO_TIME_BEAT_SOURCE = 'beat:hero';
export const DEATH_TIME_BEAT_SOURCE = 'beat:death';
export const BOSS_TIME_BEAT_SOURCE = 'beat:boss';

export function beatEffectsAllowed(state) {
  return !!state && arcadeEffectsLevel(state.settings) === 'full'
    && !motionReducedFromSettings(state.settings);
}

export function registerTimeBeats({ state, bus, timeEffects = createTimeEffects(state), input = globalThis.window }) {
  let heroAt = -Infinity;
  let bossAt = -Infinity;
  let deathAt = -Infinity;
  const pilotDead = () => {
    const pilot = state.entities?.get?.(state.playerId);
    return pilot?.alive === false || performance.now() - deathAt < TIME_BEAT_ROWS.death.holdMs;
  };
  const endBossHold = () => {
    if (!Number.isFinite(bossAt)) return;
    bossAt = -Infinity;
    timeEffects.clear(BOSS_TIME_BEAT_SOURCE);
  };
  const onPress = (event) => {
    if (event?.repeat || !(performance.now() - bossAt >= BOSS_HOLD_DEAF_MS)) return;
    endBossHold();
  };
  input?.addEventListener?.('keydown', onPress);
  input?.addEventListener?.('pointerdown', onPress);
  const offHero = bus.on(HERO_BEAT_EVENT, () => {
    if (!beatEffectsAllowed(state)) return;
    // The hero receipt marks the impact chain's contact (t=0).
    heroAt = performance.now();
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.hero);
  });
  const rams = createRamReader();
  const holdRam = (hit) => {
    if (!hit || !beatEffectsAllowed(state)) return;
    const row = hit.later && !hit.stopped;
    if (row && !(hit.weight >= ROW_HOLD_FROM)) return;
    const holdMs = Math.round((RAM_HOLD_MS + RAM_HOLD_GROWS_MS * hit.weight) * (row ? 0.5 : 1));
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, { scale: 0.001, holdMs, easeOutMs: 15 });
  };
  const offBlade = bus.on('blade:struck', (p) => holdRam(rams.blade(p)));
  const offBow = bus.on('combat:collisionConsequence', (p) => holdRam(rams.bow(p, state.playerId)));
  const offRoundClear = bus.on('swarm:roundClear', (p) => {
    if (p?.lastOne !== true || !beatEffectsAllowed(state) || pilotDead()
      || performance.now() - Math.max(heroAt, bossAt) < LAST_KILL_GAP_MS) return;
    timeEffects.holdFor(HERO_TIME_BEAT_SOURCE, TIME_BEAT_ROWS.hero);
  });
  const requestDeathBeat = () => {
    deathAt = performance.now();
    endBossHold(); // Run Over wins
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
  // Reduced motion hears of it at half length; reduced or no effects ask for nothing.
  const offBossDown = bus.on('swarm:bossDown', () => {
    const video = state.settings?.video;
    if (arcadeEffectsLevel({ video: { arcadeEffects: video?.arcadeEffects } }) !== 'full' || pilotDead()) return;
    bossAt = performance.now();
    timeEffects.holdFor(BOSS_TIME_BEAT_SOURCE,
      motionReducedFromSettings(state.settings) ? TIME_BEAT_ROWS.bossReduced : TIME_BEAT_ROWS.boss);
  });
  return () => {
    input?.removeEventListener?.('keydown', onPress);
    input?.removeEventListener?.('pointerdown', onPress);
    offRoundClear();
    offHero();
    offBlade();
    offBow();
    offMawIntro();
    offDeath();
    offPlayerKilled();
    offBossDown();
    timeEffects.clear(HERO_TIME_BEAT_SOURCE);
    timeEffects.clear(DEATH_TIME_BEAT_SOURCE);
    timeEffects.clear(BOSS_TIME_BEAT_SOURCE);
  };
}
