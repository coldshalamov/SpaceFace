// OPENING-1b — the first minutes carry one guidance voice (design/game/20, rule 2). While the
// opening rail is live and the pilot has not yet docked, ambient notices (landmark IDs, crew
// chatter) stay off the screen: the objective line says what is next, the aim tag says the verb.
// Pure read of onboarding state; never mutates, never touches the RNG.
// The opening's first consequence is the claimed-salvage choice (after the raid), not a police
// report: until the raid is done, latching a hauler's loose cargo must not open a theft case.
export function openingBeforeClaim(state) {
  const ob = state && state.onboarding;
  return openingQuiet(state) && !(ob.beatDoneAt && ob.beatDoneAt.raider != null);
}

export function openingQuiet(state) {
  const ob = state && state.onboarding;
  if (!ob || ob.active !== true || ob.finished === true) return false;
  if (ob.beatDoneAt && ob.beatDoneAt.dock != null) return false;
  return true;
}

// The five-beat rail's current beat key (FND-PLAY-ONE-OPENER folded the old
// rescue rail into it). The index mirrors BEATS order in systems/onboarding.js,
// which this light read module does not import (the Range screen reads it).
const OPENING_BEAT_KEYS = ['rope', 'raider', 'dock', 'ticket', 'free'];

export function openingBeatKey(state) {
  const ob = state && state.onboarding;
  if (!ob || typeof ob !== 'object' || !Number.isInteger(ob.currentBeat)) return null;
  return OPENING_BEAT_KEYS[ob.currentBeat] || null;
}

// The mission `source` the story stamps on a contract it installs itself (the 47-A cold-start job
// every New Game carries in the background). The pilot never took it, so it never ends the grace.
export const STORY_INSTALLED_MISSION_SOURCE = 'storyInstalled';

// Opening grace (W1, 2026-12-07; fair start 2026-12-13): until the pilot takes a job or the dock
// beat ends, no lawful hunter and no hostile encounter is admitted and a contact is never a crime.
// The rail already ends when a contract is accepted, so `openingQuiet` is the one gate; the
// accepted-work read below only makes the same fact hold for a job taken off the board before the
// rail has noticed. A contract the story installed is not a job the pilot accepted.
export function openingFirstJobAccepted(state) {
  const active = state && state.missions && state.missions.active;
  if (!Array.isArray(active)) return false;
  for (const mission of active) {
    if (mission && mission.source !== STORY_INSTALLED_MISSION_SOURCE) return true;
  }
  return false;
}

/** No hostile body may be admitted, no warrant hunter or security dispatch may start. */
export function openingHostileQuiet(state) {
  return openingQuiet(state) && !openingFirstJobAccepted(state);
}

/** Damage origins that are contact, not fire: ramming and the pilot's thrown mass. */
const OPENING_CONTACT_ORIGINS = new Set(['collision', 'throw', 'thrown_mass']);
/**
 * THE opening grace, the one predicate every system reads (lawSecurity's hit and kill verdicts,
 * heat's suspicion), so a bump is an accident to all of them or to none. `originKind` is the damage
 * origin's kind ('collision', 'throw', 'thrown_mass'); a collision kill passes 'collision'. A
 * contact the pilot makes while the opening is quiet is an accident: it opens no incident, raises
 * no heat and costs no standing. Gunfire is never graced (crime stays a crime), and a collision
 * that ends a sustained assault is still an unlawful kill (SF-159, decided by the caller).
 * Pure read: no RNG, no mutation.
 */
export function openingContactGrace(state, originKind) {
  return OPENING_CONTACT_ORIGINS.has(originKind) && openingHostileQuiet(state);
}

// Demo route (2026-11-23): the game's first instruction is the loose rock. Until it has been latched
// and thrown, the "[E] Fly to berth" chip stays off the glass so the screen asks one thing at a time
// (the E key itself still flies to the berth; a pilot who docks early is credited the berth). Once
// the throw lands, the berth is the instruction and the chip returns with it.
export function openingHoldsBerthOffer(state) {
  if (!openingQuiet(state)) return false;
  const ob = state.onboarding;
  const done = ob.beatDoneAt || {};
  if (done.dock != null) return false;
  if (done.rope == null) return true;
  // The swing folded into the rope beat: once the rope beat is DONE the
  // throw has landed and the berth chip returns with the next instruction.
  return openingBeatKey(state) === 'rope' && done.rope == null;
}

// DEMO-ADV-2 (opening speaks with one voice): the swing lesson is the opening's throw — the authored
// rock is on the line and the one instruction on the glass names the throw. While that scripted beat
// is current the throw's own payoff receipts (a pilot level, a deed) wait for it to land. (The
// swing-threat read's words are gated for the WHOLE opening by presentationAdapters through
// openingQuiet — a later raid beat that wants the generic banner back switches that gate, not this
// predicate.) Pure read; the beat is written by systems/onboarding.js.
export function openingThrowLessonCurrent(state) {
  const ob = state && state.onboarding;
  if (!ob || ob.active !== true || ob.finished === true) return false;
  // The folded swing IS the rope beat: latch → reel → let go, current until
  // the rope beat's DONE lands.
  return openingBeatKey(state) === 'rope'
    && !(ob.beatDoneAt && ob.beatDoneAt.rope != null);
}

// DEMO-ADV-2 (item 2, review): a payoff waits for the whole moment, not only the beat flag. The
// throw completes the rope beat in the same dispatch that unlocks the deed it earned, so every
// listener that runs after the throw handler — the achievements ledger, then the caption and
// fanfare — saw the lesson already closed and spoke over the sentence asking for the throw. The
// wait therefore lasts until the instruction that asked for it has left the glass: onboarding
// leaves the rope beat's `onboarding:tether` marker standing through the throw and writes the
// next objective on its following tick. Both callers cap the hold (audio OPENING_PAYOFF_HOLD_MS,
// toast OPENING_HELD_HOLD_MS), so a stuck marker can never swallow a receipt. Pure read.
export function openingThrowPayoffWait(state) {
  if (openingThrowLessonCurrent(state)) return true;
  const ob = state && state.onboarding;
  if (!ob || ob.active !== true || ob.finished === true) return false;
  if (!(ob.beatDoneAt && ob.beatDoneAt.rope != null)) return false;
  const wp = state.nav && state.nav.waypoint;
  return !!(wp && wp.onboarding === true
    && wp.markerId === 'onboarding:tether');
}

// OPENING-1b: until the raid is done no NPC tractor may take a body the pilot is latched to, nor work
// within reach of the pilot's line (a passing hauler must not steal the first rock or the swing).
export const OPENING_NPC_TOW_KEEPOUT_WU = 420;
export function npcTowAllowedInOpening(state, target) {
  if (!openingBeforeClaim(state) && !(state && state.onboarding && state.onboarding.finished !== true
      && !(state.onboarding.beatDoneAt && state.onboarding.beatDoneAt.raider != null))) return true;
  if (!target) return true;
  const held = state.player && state.player.tether && state.player.tether.targetId;
  if (held != null && held === target.id) return false;
  const me = state.entities && state.entities.get && state.entities.get(state.playerId);
  if (me && me.pos && target.pos && Math.hypot(target.pos.x - me.pos.x, target.pos.z - me.pos.z) < OPENING_NPC_TOW_KEEPOUT_WU) return false;
  return true;
}
