// Voice choices for travel, services, discovery and sector jobs.
import { clamp } from '../core/math.js';
import { MINE_CAP_REFUSAL_RECIPE } from '../data/audioCueRecipes.js';
import { heatLevelFor } from '../systems/heat.js';

export const FUEL_THIN_GAIN = 0.62;

/** Enemy anchor snare only. A player well keeps fields:deployed and must not double here. */
export function wantedHeatCaption(p) {
  if (!p) return null;
  const level = Number.isFinite(p.level) ? p.level : 0;
  if (p.wantedCrossed && !p.wanted) return Object.freeze({ text: 'Heat cleared.', assertive: false });
  const prevLevel = Number.isFinite(p.previousLevel)
    ? p.previousLevel
    : (Number.isFinite(p.previousValue) ? heatLevelFor(p.previousValue) : null);
  const escalated = level > 0
    && ((p.wantedCrossed && p.wanted) || (prevLevel != null && level > prevLevel));
  if (!escalated) return null;
  const band = Math.max(1, Math.min(5, level));
  return Object.freeze({ text: band === 1 ? 'Wanted.' : `Wanted — level ${band}.`, assertive: true });
}

/** Root, major third, fifth, each on a score-grid sixteenth, pitched in the sector key. */
export function discoveryMotifVoices(noteHz, gridTime, sixteenth, baseFreq = 523) {
  const steps = [
    ['C', 5, 0.7, 0],
    ['E', 5, 0.62, 1],
    ['G', 5, 0.55, 2],
  ];
  const base = baseFreq > 0 ? baseFreq : 523;
  const grid = Number.isFinite(gridTime) ? gridTime : 0;
  const step = Number.isFinite(sixteenth) && sixteenth > 0 ? sixteenth : 0.12;
  return steps.map(([note, oct, gain, n]) => Object.freeze({
    recipeId: 'sfx_discovery_plate_note',
    gain,
    rate: noteHz(note, oct) / base,
    startTime: grid + n * step,
    lockRate: true,
    critical: true,
  }));
}

// INST-27. A bastion raid warning uses the wanted-alert recipe under the heat-flip voice.
// Fixed so a test can pin the attenuation; the handler must not duck music.
export const CLAIM_RAID_WARNING_GAIN = 0.35;

// INST-29. Berth work uses the dock voices already authored for that place.
// INST-29. Berth work uses the dock voices already authored for that place. The family covers
// the whole lifecycle: the yard takes the paid order (queued — the same clunk stamped deeper and
// quieter than the welders arriving), work starts, a paid abort releases, and the finished hull
// or tank is handed back.
export const SERVICE_BERTH_CUES = Object.freeze({
  queued: 'sfx_dock_clunk',
  started: 'sfx_dock_clunk',
  aborted: 'sfx_undock_release',
  // The work finished: the dock's own confirm chime, once, when the yard hands the hull or tank
  // back. Berth work only — see serviceCompletedCue for which receipts count.
  completed: 'sfx_ui_confirm',
});

// One recipe, registers — never a second recipe for one event (the plunge-voice law): 'queued'
// is the stamp that takes the order; 'started' is the yard floor answering it.
export const SERVICE_BERTH_REGISTERS = Object.freeze({
  queued: Object.freeze({ gain: 0.26, rate: 0.82 }),
  started: Object.freeze({ gain: 0.4, rate: 1 }),
  aborted: Object.freeze({ gain: 0.35, rate: 1 }),
});

// The self-serve decant is the pilot's own pump: fuel moving cell by cell is a pressure
// release, not a dock clunk — the same hiss idiom the thrusters use, held lower and slower.
// A receipt that moved no cells stays silent (a pour that never happened must not sound).
export const SERVICE_DECANT_CUE = Object.freeze({ id: 'sfx_rcs_hiss', gain: 0.3 });

/** Pure. The decant pour for one `service:decanted` receipt, or null (silence). More cells
 *  read as a longer, lower release; the register is the pour, not a second recipe. */
export function serviceDecantCue(payload) {
  const cells = Number(payload && payload.cells);
  if (!Number.isFinite(cells) || cells <= 0) return null;
  const rate = clamp(1.05 - cells * 0.04, 0.85, 1.0);
  return Object.freeze({ id: SERVICE_DECANT_CUE.id, gain: SERVICE_DECANT_CUE.gain, rate });
}

/** Pure. The caption for one berth lifecycle receipt, or null. These moments have no toast of
 *  their own — the caption names the sound the yard just made. */
export function serviceMomentCaption(event) {
  if (event === 'service:queued') return 'The yard takes your job.';
  if (event === 'service:decanted') return 'Fuel cells decant into the tank.';
  return null;
}

// service:completed is also the receipt for loans, notes, rights and policies. Those are
// bookkeeping with their own success toast (a click); only physical berth work earns the chime.
// 'emergency_fuel' is deliberately absent: the dockless reserve grant is a debt WARNING that
// already sounds its own alert (key 'fuel:reserve'), and a confirm chime after it would contradict it.
const SERVICE_WORK_TYPES = Object.freeze(['repair', 'refuel', 'hull_wash']);

/** Pure. The completed-work chime for one `service:completed` receipt, or null (silence).
 * Gain follows how much of the hull/tank the job actually returned; a receipt that moved
 * nothing and cost nothing is silent. `fuelMax` is the tank size when the caller knows it. */
export function serviceCompletedCue(payload, fuelMax) {
  if (!payload || !SERVICE_WORK_TYPES.includes(payload.type)) return null;
  const positive = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  const cost = positive(payload.cost);
  const debt = positive(payload.debtCr);
  const restored = positive(payload.restoredHull) + positive(payload.restoredArmor);
  const units = positive(payload.units);
  if (cost <= 0 && debt <= 0 && restored <= 0 && units <= 0) return null;
  let share = 0.5;
  if (restored > 0) {
    const capacity = positive(payload.hullMax) + positive(payload.armorMax);
    share = capacity > 0 ? clamp(restored / capacity, 0, 1) : 1;
  } else if (units > 0 && positive(fuelMax) > 0) {
    share = clamp(units / positive(fuelMax), 0, 1);
  }
  return Object.freeze({ id: SERVICE_BERTH_CUES.completed, gain: 0.28 + 0.14 * share });
}

// A faction naming you a new rank is the standing moment the comms log and the news already
// carry in words. Up is the career chord; down is the refusal tick. One cue per window so a
// burst of kills that drags two ranks does not stutter. Going hostile is NOT voiced here: the
// same event raises heat (heat.js `faction:aggro`) and the wanted-escalation alert owns it.
export const FACTION_STANDING_CUES = Object.freeze({
  rankUp: Object.freeze({ id: 'sfx_promotion_chord', gain: 0.55 }),
  rankDown: Object.freeze({ id: 'sfx_ui_error', gain: 0.5 }),
});

export const FACTION_STANDING_WINDOW_S = 2;

/** Pure. The standing cue for one `faction:repChanged` payload, or null. Only `applyRep`
 * stamps `rankChanged`; spillover and direct writes carry tier-only payloads and stay silent. */
export function factionStandingCue(payload) {
  if (!payload || payload.rankChanged !== true) return null;
  const delta = Number(payload.delta);
  if (!Number.isFinite(delta) || delta === 0) return null;
  return delta > 0 ? FACTION_STANDING_CUES.rankUp : FACTION_STANDING_CUES.rankDown;
}

// INST-31. Three distinct existing recipes. Not the field-deploy accessibility voices.
export const UNIQUE_LOOT_CUES = Object.freeze({
  'uniqueLoot:choirBellPulse': 'sfx_eighth_bell_strike',
  'uniqueLoot:nestbreakerSplit': 'sfx_mining_fracture_break',
  'uniqueLoot:paleCoilBlink': 'sfx_scan_pulse',
});

// INST-32. A revealed build is the scan-resolve voice, once per target.
export const BUILD_IDENTITY_REVEAL_CUE = 'sfx_scan_pulse';

// FB-142 — the planet verbs have voices. One route per event: the collector mouth (on and off
// registers), the settled deposit (the shared mining yield — the same cargo idiom), a refused
// deposit on the capacity-refusal voice, the plunge ring's stage ladder, and the recovery burn.
export const PLANET_EVENT_AUDIO = Object.freeze({
  'planet:collector': { recipeId: 'sfx_planet_collector', gain: 0.55 },
  'planet:harvest': { recipeId: 'sfx_mining_yield', gain: 0.6 },
  'planet:harvestDenied': { recipeId: MINE_CAP_REFUSAL_RECIPE, gain: 0.65 },
  'planet:plungeStage': { recipeId: 'sfx_planet_plunge', gain: 0.7 },
  'planet:recoveryBurn': { recipeId: 'sfx_planet_recovery_burn', gain: 0.75 },
});

// The plunge ring's one recipe climbs a stage ladder: hotter stages speak louder and higher,
// 'clear' reads as quiet relief, 'aftermath' lands as the terminal thud. One recipe, six
// registers — never five recipes for one event.
export const PLANET_PLUNGE_VOICE = Object.freeze({
  skim: { gain: 0.4, rate: 1.0 },
  commit: { gain: 0.85, rate: 1.18 },
  breakup: { gain: 0.9, rate: 1.32 },
  descent: { gain: 0.9, rate: 0.82 },
  aftermath: { gain: 0.8, rate: 0.68 },
  clear: { gain: 0.32, rate: 0.78 },
});

// ECON-03 — the station's refusal word per `economy:tradeFailed` reason. The toast owns the
// sentence; the comms voice names the reason in one word the player can hear and read.
export const TRADE_REFUSAL_WORD = Object.freeze({
  not_docked: 'not docked',
  credits: 'insufficient credits',
  cargo_full: 'hold full',
  no_cargo: 'nothing aboard to sell',
  mission_cargo_locked: 'sealed contract cargo',
  black_market_locked: 'the den is not open to you',
  no_stock: 'out of stock',
  price_changed: 'the price moved',
  contamination_refusal: 'the lot is contaminated',
});

const CERES_JOB_ACTION_RECEIPT_SCHEMA = 'spaceface.trafficJobActionReceipt.v1';

const CERES_JOB_ACTION_SECTOR_ID = 'sector_ceres_belt';

const CERES_WORK_AUDIO_PROFILES = Object.freeze({
  ceres_refinery_hauler: Object.freeze({ jobKind: 'hauler', action: 'unload', recipeId: 'sfx_mining_cargo_settle', gain: 0.6, rates: Object.freeze([0.94, 1, 1.06]), preferTarget: true }),
  ceres_seam_miner: Object.freeze({ jobKind: 'miner', action: 'work', recipeId: 'sfx_mining_drill_contact', gain: 0.58, rates: Object.freeze([0.92, 1, 1.08]), preferTarget: true }),
  ceres_seam_surveyor: Object.freeze({ jobKind: 'surveyor', action: 'work', recipeId: 'sfx_mining_scan_return', gain: 0.46, rates: Object.freeze([0.96, 1, 1.04]), preferTarget: false }),
  ceres_ambush_loaded_hauler: Object.freeze({ jobKind: 'hauler', action: 'unload', recipeId: 'sfx_mining_cargo_settle', gain: 0.52, rates: Object.freeze([0.94, 1, 1.06]), preferTarget: false }),
  ceres_cathedral_salvor: Object.freeze({ jobKind: 'salvor', action: 'work', recipeId: 'sfx_mining_drill_break', gain: 0.54, rates: Object.freeze([0.9, 0.98, 1.06]), preferTarget: true }),
});

export function resolveCeresWorkAudioCue(receipt, state) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return null;
  if (receipt.schema !== CERES_JOB_ACTION_RECEIPT_SCHEMA
    || receipt.sectorId !== CERES_JOB_ACTION_SECTOR_ID) return null;
  if (typeof receipt.actorSlotId !== 'string'
    || !Object.hasOwn(CERES_WORK_AUDIO_PROFILES, receipt.actorSlotId)) return null;
  const profile = CERES_WORK_AUDIO_PROFILES[receipt.actorSlotId];
  if (receipt.jobKind !== profile.jobKind || receipt.action !== profile.action) return null;
  const entities = state && state.entities;
  if (!entities || typeof entities.get !== 'function') return null;
  const actor = entities.get(receipt.actorId);
  const actorPos = actor && actor.pos;
  if (!actor || actor.alive === false || !actorPos
    || !Number.isFinite(actorPos.x) || !Number.isFinite(actorPos.z)
    || !actor.data || actor.data.activityActorSlotId !== receipt.actorSlotId) return null;
  let position = actorPos;
  if (profile.preferTarget && receipt.targetId != null) {
    const target = entities.get(receipt.targetId);
    const targetPos = target && target.pos;
    if (target && target.alive !== false && targetPos
      && Number.isFinite(targetPos.x) && Number.isFinite(targetPos.z)) {
      position = targetPos;
    }
  }
  const sequence = Number.isSafeInteger(receipt.sequence) ? receipt.sequence : 0;
  const index = ((sequence % profile.rates.length) + profile.rates.length) % profile.rates.length;
  return {
    recipeId: profile.recipeId,
    position: { x: position.x, z: position.z },
    gain: profile.gain,
    rate: profile.rates[index],
  };
}
