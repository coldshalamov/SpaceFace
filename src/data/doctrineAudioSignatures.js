// Enemy-doctrine audio signatures, moved whole out of src/audio/audioSystem.js
// (FND-STRUCT-SPLIT-AUDIO). Same frozen table, same values; audioSystem re-exports
// it so existing imports do not move.
import { CombatDoctrineId } from '../ai/combatDoctrine.js';
import { LINE_STRAIN_COOLDOWN_S } from '../audio/elementaryVoices.js';

export const DOCTRINE_AUDIO_SIGNATURES = Object.freeze({
  [CombatDoctrineId.INTERCEPTOR_FLYBY]: Object.freeze({
    recipeId: 'sfx_doctrine_flyby', fireRate: 1.16, fireGain: 0.78, fireDetune: 7,
  }),
  [CombatDoctrineId.PACK_PURSUIT]: Object.freeze({
    recipeId: 'sfx_doctrine_flyby', fireRate: 1.32, fireGain: 0.66, fireDetune: 3,
  }),
  [CombatDoctrineId.SWARM_PACK]: Object.freeze({
    // Tight pass rhythm, not a siege: the fastest, lightest flyby voice so a swarm reads as a
    // school of strikes instead of one heavier interceptor (combat-variety vertical 2026-09-18).
    recipeId: 'sfx_doctrine_flyby', fireRate: 1.24, fireGain: 0.7, fireDetune: 12,
  }),
  [CombatDoctrineId.BRAWLER_COMMIT]: Object.freeze({
    // Heavy hull pressure recipe (not a retuned flyby pass).
    recipeId: 'sfx_doctrine_brawler_commit', fireRate: 0.78, fireGain: 1.0, fireDetune: -18,
  }),
  [CombatDoctrineId.TETHER_CONTROL_RAIDER]: Object.freeze({
    recipeId: 'sfx_doctrine_tether_spool', fireRate: 0.86, fireGain: 0.92, fireDetune: -9,
  }),
  [CombatDoctrineId.SCISSORWAKE]: Object.freeze({
    // Two crossing wake lines: a brittle double-pass shear, a half-step sharper and lighter than
    // the interceptor's flyby so the scissor reads as a cut, not a pass (the doctrine shipped
    // without a voice and fell back to the generic weapon sound).
    recipeId: 'sfx_doctrine_flyby', fireRate: 1.08, fireGain: 0.74, fireDetune: 15,
  }),
  [CombatDoctrineId.MINE_LAYER_WAKE]: Object.freeze({
    // The wake belongs to the winch: a slow mechanical churn under the drop line, distinct
    // from the raider's higher spool.
    recipeId: 'sfx_doctrine_tether_spool', fireRate: 0.74, fireGain: 0.82, fireDetune: -6,
  }),
  [CombatDoctrineId.RANGED_DISENGAGER]: Object.freeze({
    recipeId: 'sfx_doctrine_ranged_charge', fireRate: 0.94, fireGain: 0.84, fireDetune: -2,
  }),
  [CombatDoctrineId.RANGED_STALKER]: Object.freeze({
    // The stalker's charge reads patient: slower and lower than the disengager's kiter voice,
    // a watcher settling onto a new bearing rather than a kite backing off.
    recipeId: 'sfx_doctrine_ranged_charge', fireRate: 0.82, fireGain: 0.8, fireDetune: -14,
  }),
  [CombatDoctrineId.SHIELD_BREAKER]: Object.freeze({
    // The lance telegraph is a charge-up into an ion burst: brighter and faster than the
    // kiter's standoff charge, so the peel window is heard.
    recipeId: 'sfx_doctrine_ranged_charge', fireRate: 1.08, fireGain: 0.9, fireDetune: 22,
  }),
  [CombatDoctrineId.DETONATOR_RUN]: Object.freeze({
    // A fuse, not a gun charge: the fastest, hottest induction voice on the roster so the run
    // reads as a burning countdown instead of another spooling weapon.
    recipeId: 'sfx_doctrine_ranged_charge', fireRate: 1.42, fireGain: 0.95, fireDetune: 30,
  }),
  [CombatDoctrineId.FIELD_ANCHOR_CONTROLLER]: Object.freeze({
    // Hold-the-ring language: lower charge than ranged, distinct from brawler growl.
    recipeId: 'sfx_doctrine_ranged_charge', fireRate: 0.7, fireGain: 0.88, fireDetune: -22,
  }),
  [CombatDoctrineId.CAPITAL_BROADSIDE]: Object.freeze({
    recipeId: 'sfx_doctrine_capital_broadside', fireRate: 0.62, fireGain: 1.08, fireDetune: -30,
  }),
  [CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN]: Object.freeze({
    // The Tollman act tolls slower and heavier than the stock broadside.
    recipeId: 'sfx_doctrine_capital_broadside', fireRate: 0.56, fireGain: 1.12, fireDetune: -14,
  }),
  [CombatDoctrineId.CAPITAL_BROADSIDE_ALA]: Object.freeze({
    // The ALA act is the sharpest capital voice: higher and tighter as the grave pull opens.
    recipeId: 'sfx_doctrine_capital_broadside', fireRate: 0.68, fireGain: 1.04, fireDetune: -44,
  }),
  [CombatDoctrineId.ESCORT_SCREEN]: Object.freeze({
    // Even, unhurried defensive fire — a guard's cadence, not a hunter's.
    recipeId: 'sfx_doctrine_escort_screen', fireRate: 0.88, fireGain: 0.86, fireDetune: -4,
  }),
});

export const FIRST_HOUR_AUDIO_SIGNATURES = Object.freeze({
  masslineLatch: Object.freeze({
    sourceEvent: 'tether:attached', semanticId: 'presentation.tether.attach',
    recipeId: 'sfx.tetherLatch', priority: 0.78, cooldownS: 0.08, register: 'mechanical-mid',
  }),
  masslineStrain: Object.freeze({
    sourceEvent: 'tether:nearBreak', semanticId: 'presentation.tether.near_break',
    recipeId: 'sfx_tether_strain_creak', priority: 0.88, cooldownS: LINE_STRAIN_COOLDOWN_S,
    register: 'strained-mid', warning: true,
  }),
  masslineBreak: Object.freeze({
    sourceEvent: 'tether:broken', semanticId: 'presentation.tether.break',
    recipeId: 'sfx.tetherSnap', priority: 0.95, cooldownS: 0.12,
    register: 'mechanical-wide', warning: true,
  }),
  shieldBreak: Object.freeze({
    sourceEvent: 'shieldDown', semanticId: 'presentation.shield.collapse',
    recipeId: 'sfx.shieldBreak', priority: 0.94, cooldownS: 0,
    register: 'crystalline-high', warning: true,
  }),
  enemyKill: Object.freeze({
    sourceEvent: 'entity:killed[killerId=playerId]', semanticId: 'presentation.combat.player_kill',
    recipeId: 'sfx.killConfirmed', priority: 0.82, cooldownS: 0,
    register: 'sub-plus-rising-confirm',
  }),
});
