// M3 Hunter origin chain — pure data (no systems, no Math.random, no wall clock).

import { CombatDoctrineId } from '../../ai/combatDoctrine.js';

export const HUNTER_ORIGIN_ID = 'hunter';
export const HUNTER_ORIGIN_SCHEMA_VERSION = 1;

// First warrant only. A reissue discounts both prices by the same proportion.
export const YARD_WRIT = Object.freeze({
  storyTag: 'origin.hunter.v1:yard_writ', targetId: 'origin_hunter_yard_mark',
  stationId: 'station_helios', threshold: 0.4, holdFireS: 1, rewardCr: 320,
});

export function yardAliveFee(deadFee) {
  return Math.round(deadFee * 1.5);
}

export function yardWritTerms(deadFee) {
  return `Rook Nine, outer yard. ${deadFee} cr dead, ${yardAliveFee(deadFee)} cr alive. Below 40% hull, hold fire one second. Reel him close and tow him to Helios. No pay for shooting a prisoner.`;
}

export function yardWritObjective(m) {
  if (m?.storyTag !== YARD_WRIT.storyTag) return null;
  if (m.params?.yardCustody === 'secured') return `Tow Rook Nine to Helios · ${m.reward_cr} cr`;
  if (m.params?.yardCustody) return 'He’s given up. Reel him close and tow him to Helios.';
  return 'Rook Nine · pause fire for 1 s below 40% hull to take him alive';
}

// A name, a copied event or a recycled entity id cannot claim a live writ.
export function yardWritFor(state, entity) {
  const id = state.careers?.origins?.__meta?.routes?.hunter?.activeMissionId;
  if (!id || !entity?.alive || state.entities.get(entity.id) !== entity
    || entity.data?.missionTag !== id || entity.data.missionTargetSlot !== 0) return null;
  return state.missions.active.find(m => m.status === 'active' && m.id === id
    && m.storyTag === YARD_WRIT.storyTag && m.storyTarget?.id === YARD_WRIT.targetId
    && m.targetEntityIds?.includes(entity.id)) || null;
}

/**
 * Three meaningful steps. Copy is terse working-space voice (MASTER_TASTE §5).
 * Each step names one verb and teaches combat readability.
 */
export const HUNTER_ORIGIN_STEPS = Object.freeze([
  Object.freeze({
    id: 'identify',
    index: 0,
    title: 'Pick the mark',
    verb: 'Identify',
    line: 'Lock a hostile. Leave patrols alone.',
    teach: 'target_identification',
    objective: 'Check the tag. A trader or patrol won’t pay.',
    successEvent: 'hunterOrigin:identified',
    failCodes: Object.freeze(['marked_lawful', 'marked_civilian', 'no_mark']),
  }),
  Object.freeze({
    id: 'pursuit',
    index: 1,
    title: 'Stay on the tail',
    verb: 'Pursue',
    line: 'Stick with them till they make their move.',
    teach: 'pursuit_under_doctrine',
    objective: 'Stay close. Watch for the turn.',
    // Fixed-timestep: 60 Hz × 4.5 s ≈ 270 ticks of sustained pursuit contact.
    pursuitContactTicks: 270,
    successEvent: 'hunterOrigin:pursuitHeld',
    failCodes: Object.freeze(['mark_lost', 'illegal_fire', 'heat_spiked']),
  }),
  Object.freeze({
    id: 'counterplay',
    index: 2,
    title: 'Finish the hunt',
    verb: 'Counter',
    line: 'Watch their guns. Keep yours off the traffic.',
    teach: 'counterplay_and_clean_finish',
    objective: 'Ride out the attack or kill the mark. Stay off the wanted list.',
    successEvent: 'hunterOrigin:counterplayDone',
    failCodes: Object.freeze(['illegal_kill', 'heat_spiked', 'counter_failed']),
  }),
]);

export const HUNTER_STEP_BY_ID = Object.freeze(
  Object.fromEntries(HUNTER_ORIGIN_STEPS.map((s) => [s.id, s])),
);

/** Visible reward: modest cash + ledger unlock. Must not dominate hauler/prospector. */
export const HUNTER_ORIGIN_REWARD = Object.freeze({
  credits: 650,
  reason: 'origin:hunter:complete',
  unlockId: 'hunter_ledger_starter',
  unlockLabel: 'Hunter Ledger',
  // Soft board bias only — not a weapon, hull, or exclusive career lock.
  boardBias: Object.freeze({ bounty_hunt: 0.12, patrol_clear: 0.08 }),
  // Ceiling note for balance lab: starter bank is 5000 cr; 650 is ~13% one-time.
  balanceNote: 'one_time_sub_15pct_starter_bank',
});

/** Doctrine pool for step 2–3 quarry picks — live M1.5 combat doctrine ids only. */
export const HUNTER_ORIGIN_DOCTRINE_POOL = Object.freeze([
  CombatDoctrineId.INTERCEPTOR_FLYBY,
  CombatDoctrineId.TETHER_CONTROL_RAIDER,
  CombatDoctrineId.RANGED_DISENGAGER,
]);

/** Contact words that are legal bounty marks for the identify step. */
export const HUNTER_LEGAL_MARK_WORDS = Object.freeze(['HOSTILE']);

/** Contact words that must never be marked (lawful / civilian identification drill). */
export const HUNTER_FORBIDDEN_MARK_WORDS = Object.freeze(['PATROL', 'TRADER', 'MINER', 'ALLY', 'WINGMAN']);

export const HUNTER_OFFER_STATUS = Object.freeze({
  LATENT: 'latent',
  OFFERED: 'offered',
  DECLINED: 'declined',
  ACCEPTED: 'accepted',
  ABANDONED: 'abandoned',
  COMPLETED: 'completed',
});

export const HUNTER_PHASE = Object.freeze({
  IDLE: 'idle',
  ACTIVE: 'active',
  FAILED: 'failed',
  RECOVERING: 'recovering',
  COMPLETE: 'complete',
});

/** Event names this candidate emits (lead wires UI / economy / missions). */
export const HUNTER_ORIGIN_EVENTS = Object.freeze({
  OFFERED: 'hunterOrigin:offered',
  DECLINED: 'hunterOrigin:declined',
  ACCEPTED: 'hunterOrigin:accepted',
  STEP_ENTER: 'hunterOrigin:stepEnter',
  STEP_COMPLETE: 'hunterOrigin:stepComplete',
  STEP_FAILED: 'hunterOrigin:stepFailed',
  RECOVERED: 'hunterOrigin:recovered',
  COMPLETED: 'hunterOrigin:completed',
  REWARD: 'hunterOrigin:reward',
  // Intent for economy single-writer — never mutates credits here.
  GRANT_CREDITS: 'economy:grantCredits',
});

/**
 * Recovery copy for lawful failure paths. One voice, actionable, and safe for the inline hint UI.
 */
export const HUNTER_RECOVERY_HINTS = Object.freeze({
  marked_lawful: 'That hull’s clean. Find a hostile.',
  marked_civilian: 'That’s a trader. Find a hostile.',
  no_mark: 'No mark locked. Pulse and try again.',
  mark_lost: 'Lost them. Get back on their tail.',
  illegal_fire: 'That hull’s clean. Hold fire.',
  illegal_kill: 'That’s piracy. Clear your name first.',
  heat_spiked: 'You’re wanted. No pay till that’s clear.',
  counter_failed: 'Missed it. Watch for the next move.',
});

export function stepDefAt(index) {
  if (!Number.isInteger(index) || index < 0 || index >= HUNTER_ORIGIN_STEPS.length) return null;
  return HUNTER_ORIGIN_STEPS[index];
}
