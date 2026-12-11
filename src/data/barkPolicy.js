// CX-061 — one set of rules for every Bark Director line: the right mode, never twice,
// never over the action.
//
// SWARM-WORDS-1 proved the bug class: an Adventure voice ("Yardmaster: loose silicate rock in
// the lane…") read over a Swarm fight, a speaker said the same thing twice in one round, and a
// tell was clipped because radio stepped on it. It patched four call sites with
// `state.run.kind === 'survival'` checks. Those checks are gone; every line now carries a mode
// tag and the director refuses a line whose tag does not match the run.
//
// A line's tag is data. `BARK_SITUATION_MODES` tags every runtime situation the director can
// speak; `BARK_CATALOG_MODES` tags every authored corpus so a catalog test can enumerate every
// line in the game and prove it has a tag. A situation with no tag is refused, never defaulted:
// an untagged line is a line nobody decided the mode of.
//
// Modes:
//   swarm     — the Pit's own voices (arena receipts, physics-moment notices that only happen
//               inside a run).
//   adventure — the open world's voices (station desks, law, jobs, deeds, hull history). These
//               are the lines SWARM-WORDS-1 caught reading over a fight.
//   both      — contact chatter and physics moments that are true in either door.

export const BARK_MODE_SWARM = 'swarm';
export const BARK_MODE_ADVENTURE = 'adventure';
export const BARK_MODE_BOTH = 'both';

export const BARK_MODES = Object.freeze([
  BARK_MODE_SWARM, BARK_MODE_ADVENTURE, BARK_MODE_BOTH,
]);

/** A spoken line is never spoken twice inside this window (CX-061 target: 10 minutes). */
export const BARK_LINE_REPEAT_S = 600;

/** One speaker never holds the radio twice inside this window (CX-061 target: 20 s). */
export const BARK_SPEAKER_GAP_S = 20;

/** A single event (a kill, a spill) has one voice, chosen by the first speaker that fits. */
export const BARK_EVENT_WINDOW_S = 1.0;

/** Radio waits for this long after the last hostile attack telegraph — unless it is a warning. */
export const BARK_TELEGRAPH_LULL_S = 2;

/**
 * Runtime situations the Bark Director can voice.
 *
 * Every entry is a decision. `both` is contact-layer chatter: a hull that is in the room talks
 * in either door. `adventure` is the open world's apparatus — desks, law, jobs, deeds, the
 * living-hull record. Those are exactly the lines that must never read over a Pit round.
 */
export const BARK_SITUATION_MODES = Object.freeze({
  // ── Contact chatter: BARKS + barkSituationFill cells ──────────────────────────────────
  scan: BARK_MODE_BOTH,
  warn: BARK_MODE_BOTH,
  'demand-cargo': BARK_MODE_BOTH,
  attack: BARK_MODE_BOTH,
  flee: BARK_MODE_BOTH,
  reinforce: BARK_MODE_BOTH,
  taunt: BARK_MODE_BOTH,
  'patrol-greeting': BARK_MODE_BOTH,

  // ── Physics moments true in either door ───────────────────────────────────────────────
  'body-near-miss': BARK_MODE_BOTH,
  'tumble-rake': BARK_MODE_BOTH,
  'thrown-wreck': BARK_MODE_BOTH,
  'adrift-confession': BARK_MODE_BOTH,
  'spill-notice': BARK_MODE_BOTH,
  'lane-horn': BARK_MODE_BOTH,
  'lane-horn-dock': BARK_MODE_BOTH,
  'npc-counterplay': BARK_MODE_BOTH,

  // ── The open world's apparatus ────────────────────────────────────────────────────────
  distress: BARK_MODE_ADVENTURE,
  'hull-recognition': BARK_MODE_ADVENTURE,
  'stunt-recognition': BARK_MODE_ADVENTURE,
  'dock-deed': BARK_MODE_ADVENTURE,
  'station-pa': BARK_MODE_ADVENTURE,
  'ore-flood': BARK_MODE_ADVENTURE,
  'hauler-rescue': BARK_MODE_ADVENTURE,
  'hauler-regroup': BARK_MODE_ADVENTURE,
  'empty-load': BARK_MODE_ADVENTURE,
  'rich-seam-help': BARK_MODE_ADVENTURE,
  'miner-seam': BARK_MODE_ADVENTURE,
  'law-pursuit': BARK_MODE_ADVENTURE,
  'law-surrender': BARK_MODE_ADVENTURE,
  'witness-crime': BARK_MODE_ADVENTURE,
  'law-intervention': BARK_MODE_ADVENTURE,
  'law-step': BARK_MODE_ADVENTURE,
  'freight-escape': BARK_MODE_ADVENTURE,
  'rival-claim': BARK_MODE_ADVENTURE,
  'rival-pressured': BARK_MODE_ADVENTURE,
  'rival-departed': BARK_MODE_ADVENTURE,
  'vulture-claim': BARK_MODE_ADVENTURE,
  'vulture-race': BARK_MODE_ADVENTURE,
  'vulture-departed': BARK_MODE_ADVENTURE,
  'gratitude-parcel': BARK_MODE_ADVENTURE,
  'memorial-scatter': BARK_MODE_ADVENTURE,
  'cargo-spill': BARK_MODE_ADVENTURE,
  'cargo_spill_restitution': BARK_MODE_ADVENTURE,
  'cargo_spill_bounty': BARK_MODE_ADVENTURE,
  'cargo_spill_thanks': BARK_MODE_ADVENTURE,
});

/**
 * Authored corpora, tagged at the corpus. Every line inherits its corpus's mode; a catalog test
 * enumerates every string under every one of these exports and asserts the tag exists and is a
 * live mode.
 */
export const BARK_CATALOG_MODES = Object.freeze({
  // src/data/barks.js
  KILN_ZONE_BARKS: BARK_MODE_SWARM,
  BARKS: BARK_MODE_BOTH,
  BARK_SITUATION_FILL: BARK_MODE_BOTH,
  CONTACT_VOICE_REGISTERS: BARK_MODE_ADVENTURE,
  HULL_RECOGNITION: BARK_MODE_ADVENTURE,
  HISTORY_RECOGNITION: BARK_MODE_ADVENTURE,
  VENT_PRESS_BARKS: BARK_MODE_BOTH,
  BAR_GREETING_BARKS: BARK_MODE_ADVENTURE,
  BAR_APPROACH_BARKS: BARK_MODE_ADVENTURE,
  WITNESS_CRIME_BARKS: BARK_MODE_ADVENTURE,
  PURSUIT_BARKS: BARK_MODE_ADVENTURE,
  SURRENDER_BARKS: BARK_MODE_ADVENTURE,
  PATROL_INTERVENTION_HAILS: BARK_MODE_ADVENTURE,
  ESCAPE_TAUNT_BARKS: BARK_MODE_BOTH,
  POD_HUNT_BARKS: BARK_MODE_BOTH,
  ORE_FLOOD_BARKS: BARK_MODE_ADVENTURE,
  STATION_PA_BARKS: BARK_MODE_ADVENTURE,
  TUMBLE_RAKE_BARKS: BARK_MODE_BOTH,
  THROWN_WRECK_BARKS: BARK_MODE_BOTH,
  ADRIFT_CONFESSION_BARKS: BARK_MODE_BOTH,
  DOCK_DEED_BARKS: BARK_MODE_ADVENTURE,
  LAW_STEP_BARKS: BARK_MODE_ADVENTURE,
  LAW_RESPONSE_BARKS: BARK_MODE_ADVENTURE,
  PASSENGER_WHY_LINES: BARK_MODE_ADVENTURE,
  PASSENGER_BEATS: BARK_MODE_ADVENTURE,
  TOURIST_HAIL_REGISTER: BARK_MODE_BOTH,
  HAULER_REGISTER: BARK_MODE_BOTH,
  GRANDEE_REGISTER: BARK_MODE_BOTH,
  RIVAL_SCAVENGER_REGISTER: BARK_MODE_ADVENTURE,
  SPILL_VULTURE_REGISTER: BARK_MODE_ADVENTURE,
  PILOT_PERSONALITY_HAILS: BARK_MODE_BOTH,
  GRATITUDE_PARCEL_REGISTER: BARK_MODE_ADVENTURE,
  FREIGHT_RAIDER_ESCAPE_REGISTER: BARK_MODE_ADVENTURE,
  COURIER_HAIL_REGISTER: BARK_MODE_BOTH,
  CUSTOMS_HAIL_REGISTER: BARK_MODE_BOTH,
  SALVOR_HAIL_REGISTER: BARK_MODE_BOTH,
  SURVEYOR_HAIL_REGISTER: BARK_MODE_BOTH,
  TENDER_HAIL_REGISTER: BARK_MODE_BOTH,
  TUG_HAIL_REGISTER: BARK_MODE_BOTH,
  RESCUE_HAIL_REGISTER: BARK_MODE_BOTH,
  TRAFFIC_RADIO_REGISTER: BARK_MODE_BOTH,
  SECTOR_GREETING_BARKS: BARK_MODE_ADVENTURE,

  // src/systems/barkDirector.js — corpora that live beside their listeners
  STUNT_BARKS: BARK_MODE_ADVENTURE,
  WITNESS_THEFT_BARKS: BARK_MODE_ADVENTURE,
  MINER_SEAM_WORKED_OUT_REGISTER: BARK_MODE_ADVENTURE,
  HAULER_RESCUE_THANKS: BARK_MODE_ADVENTURE,
  RICH_SEAM_HELP_LINES: BARK_MODE_ADVENTURE,
  HAULER_REGROUP_LINES: BARK_MODE_ADVENTURE,
  SPILL_NOTICE_LINES: BARK_MODE_BOTH,
  MEMORIAL_TOURIST_SCATTER: BARK_MODE_ADVENTURE,
  CARGO_SPILL_BARKS: BARK_MODE_ADVENTURE,
});

/** True while the run is the Pit. Every other run kind is the open world. */
export function runBarkMode(state) {
  return state && state.run && state.run.kind === 'survival'
    ? BARK_MODE_SWARM
    : BARK_MODE_ADVENTURE;
}

/** Does a line tagged `mode` belong in a run whose mode is `runMode`? */
export function barkModeAllows(mode, runMode) {
  return mode === BARK_MODE_BOTH || (mode != null && mode === runMode);
}

/**
 * The tag for a runtime situation. The `-hail` family is the pass-by register hails: a working
 * hull sounds the same in either door, so the family is tagged `both` by rule, not by list.
 * Anything else is null — untagged, and therefore refused.
 */
export function barkModeForSituation(situation) {
  if (typeof situation !== 'string' || !situation) return null;
  if (Object.hasOwn(BARK_SITUATION_MODES, situation)) return BARK_SITUATION_MODES[situation];
  if (situation.endsWith('-hail')) return BARK_MODE_BOTH;
  return null;
}

/** The tag for a voice request: an explicit override wins, else its situation, else its kind. */
export function barkModeForRequest(request) {
  if (!request) return null;
  if (BARK_MODES.includes(request.mode)) return request.mode;
  return barkModeForSituation(request.situation)
    || barkModeForSituation(request.kind)
    || null;
}

/** Warnings are the one class that may speak inside a telegraph window. */
export function isWarningSituation(situation) {
  if (typeof situation !== 'string' || !situation) return false;
  // A warning tells the player what is about to hurt them. Receipts (law-step, dock-deed) and
  // flavour do not qualify; a heave-to demand and a mayday do.
  return situation === 'warn'
    || situation === 'distress'
    || situation === 'law-surrender'
    || situation === 'law-intervention'
    || situation === 'law-pursuit';
}
