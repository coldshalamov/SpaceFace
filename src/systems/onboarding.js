// Onboarding / objective system. Gives a brand-new pilot a premise and a staged "learn the ropes"
// chain so the game makes sense instead of dropping them into space with no explanation. Entirely
// optional and non-blocking: it never freezes the sim, never steals movement, and respects
// state.settings.gameplay.tutorialHints. Runs in the simulation lane and owns the rail state,
// lesson progress, event queue and save record; the page-side HUD tracker and voice present it.
//
// CONTEXTUAL FIRST-TIME HINTS (Phase 2): on top of the staged tutorial, the system fires one-shot
// toast hints the first time the player encounters a new mechanic (combat, shield break, stations,
// gates, cargo full). Tracked in state.player.hints so they persist across saves and never repeat.
// These are independent of the tutorial chain — they fire even if the tutorial was skipped.
//
// CONTEXTUAL CONTROL BAR (Phase 2): the static bottom-center hint strip is updated each frame to
// show controls relevant to the player's current activity (mining, combat, near station, open flight).
//
// System contract: { name, init(ctx), update(dt, state) }. Wired into registry SYSTEMS + UPDATE_ORDER.
//
// STORY OBJECTIVE TRACKER (P2-14): once the paced tutorial finishes (or for a returning player on
// load), the same panel slot switches to "story mode" and persistently shows the CURRENT story beat's
// objective + direction hint, read from state.story.beatIndex + STORY_BEATS (data) + BEAT_CONTENT
// (narrative). A player who missed the ephemeral comms toast can always see "what should I do now"
// without opening a menu.

import { drawSeeded, hash32 } from '../core/rng.js';
import { readProfileSettings } from '../core/graphicsProfileBootstrap.js';
import { applyFirstHourDefaults } from '../data/firstHourProfileKeys.js';
import { loadCrucibleMeta } from './survivalRecords.js';
import { isFullHoldRefusal } from '../core/pickupAcceptance.js';
import { Masks, occupantGenerationOf } from '../core/entity.js';
import { firstUseLine, resolveFirstUseEntityId, RANGE_POINTER_LINE, shelfVerbLine } from '../onboarding/firstUse.js';
import { BINDINGS, getPromptDevice } from '../ui/bindings.js';
import { attentionAdmits } from '../ui/attentionGlass.js';
import { bindFirstHourFelt } from '../ui/firstHourFelt.js';
import { continueRecap } from '../ui/sim/missionRecap.js';
import { makeEnemySpawnSpec } from './combat.js';
import { claimJumperSpec } from '../onboarding/claimJumper.js';
import { readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { activeFieldSnapshot } from './fields.js';
import { STARTER_TICKET_OFFERED } from '../data/starterJobs.js';
import { STORY_PARTS, storyPartRows } from '../data/storyParts.js';
import { dockVoiceNow, openDockVoice } from '../missions/dockVoice.js';
import { CONTRACT_47A_B0_TAG } from './missionShared.js';
import { openingJob } from '../onboarding/openingQuiet.js';
import { isThrowableRock } from './masslineThrow.js';
import { WHIP_IMPACT_SOLID } from './masslineImpacts.js';
import { MODULES, MODULE_BY_ID } from '../data/modules.js';
import { DROP_KICK_CRUISE_SPEED } from './jettisonImpulse.js';
import { readCadencePair, rateCadenceTechnique, STRAIN_GLOW_DANGER_THRESHOLD } from './masslineControlLaw.js';
import { resolveActionLabel, MOUSE_ACTION_LABELS } from '../data/inputBindingLabels.js';
import { isChaseFlight } from '../core/flight/chaseFlight.js';
import { decoyAnswersLock } from './countermeasures.js';
import { fitFeelRowFor, pickFitFelt } from '../onboarding/fitFeel.js';
import { WEAPONS } from '../data/weapons.js';
import { buildSlotList, exclusivityRepMet, findMasslineHeadConflict, fits, getDerivedStats, outfitBudgetBlocker, stationShopOffer } from './ships.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { substanceFor } from '../core/physicsAuthority.js';
import { towClassMassFor } from './shipCapabilities.js';
import { asteroidColliderRadius } from '../data/asteroidColliders.js';
import { EGRESS } from '../data/aiBehaviours.js';
import { berthAnchorFor } from '../data/collisionProxyManifests.js';
import { isRacingCorridorSession } from '../world/racingCorridor.js';
import { isSelectableHostile, selectionMadeByPlayerEdge } from '../combat/targetSelect.js';
import { telekinesisOwned } from '../data/telekinesis.js';
import { forEachDressingRow } from '../world/dressingTable.js';
import { findSwarmArrival } from './swarmSafety.js';
import { MASS_ANCHOR_RATIO } from './tetherGameplay.js';
import {
  POWER_SITUATIONS, POWER_SITUATION_FIRST_S, POWER_SITUATION_GAP_S, POWER_SITUATION_TTL_S,
  POWER_SITUATION_WINDOW_S, normalizePowerSit, propWorldPos, propWorldVel, situationFor,
} from '../onboarding/powerSituations.js';

export { MASS_ANCHOR_RATIO, STRAIN_GLOW_DANGER_THRESHOLD };

// U5 — the planetary bands' first-contact lines. Instrument register, one line each: what
// the band is, and the law that governs it. Spoken once per band per body per save.
const PLANET_BAND_FIRST_LINES = Object.freeze({
  sling: 'The sling band — speed you carry out of this arc is yours to keep.',
  skim: 'The working band — the scoop harvests here, and hull heat is climbing.',
  danger: 'The danger band — drag owns the hull now. The recovery burn is the way back out.',
  reentry: 'Reentry — everything hot is real. Get the nose up and burn.',
});
// TEACH-06: FIELD_ESCAPES is the authored "you are never trapped without a verb" table, and until
// now nothing in src/ read it. The player had a named escape for every power and no way to learn it.
import { fieldEscapeOf, FIELD_KINDS } from '../data/fields.js';
import { fieldAffectsBody, fieldContainsPoint } from '../core/fields/fieldKernel.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { indexedShipLikeOrEntitiesScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { chargeableLotOwnerId } from './lawSecurity.js';
import {
  FIRST_TRADE_CONTRACT,
  FIRST_TRADE_CONTRACT_SOURCE,
} from '../data/economyContractTemplates.js';
import { gateTollFor } from '../data/travelChoices.js';
import { SECTORS, SECTOR_BY_ID } from '../data/sectors.js';
import { CORRIDOR_SECTOR_IDS, sectorMembershipAtGlobal } from '../data/sectorCoordinates.js';

// The swing clinic: three missed throws in a row open one short coaching rung. (Folded in from the
// retired firstHalfHourPace.js; the flight and gun drills it also paced are gone.)
const SWING_MISS_WINDOW_S = 6;
const SWING_CLINIC_AFTER_MISSES = 3;
const SWING_CLINIC_RUNG_ID = 'swing_do_not_pull';
const SWING_CLINIC_LINE = 'Swing Clinic: circle once, let go facing the rock.';

function freshPaceState({ flownBefore = false } = {}) {
  return { version: 1, flownBefore: flownBefore === true,
    swing: { misses: 0, pendingAtS: null, pendingLesson: null, clinicOpenedAtS: null, clinicLesson: null } };
}

function normalizePaceState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pace = freshPaceState({ flownBefore: raw.flownBefore });
  const finite = (n) => Number.isFinite(n) ? n : null;
  // 'rescue' is the retired second rail's swing; it folds into the rope beat.
  const lesson = (v) => v === 'raid' ? 'raid' : (v === 'rope' || v === 'rescue') ? 'rope' : null;
  const swing = raw.swing || {};
  pace.swing.misses = Number.isFinite(swing.misses) ? Math.max(0, Math.floor(swing.misses)) : 0;
  pace.swing.pendingAtS = finite(swing.pendingAtS);
  pace.swing.pendingLesson = lesson(swing.pendingLesson);
  pace.swing.clinicOpenedAtS = finite(swing.clinicOpenedAtS);
  pace.swing.clinicLesson = lesson(swing.clinicLesson);
  return pace;
}

function notePendingSwing(pace, lesson, atS) {
  if (pace.swing.pendingAtS != null) return;
  pace.swing.pendingAtS = atS;
  pace.swing.pendingLesson = lesson;
}

function settlePendingSwing(pace, { paidOff, atS }) {
  const swing = pace.swing;
  if (swing.pendingAtS == null) return null;
  const outcome = paidOff ? 'hit' : atS - swing.pendingAtS >= SWING_MISS_WINDOW_S ? 'miss' : null;
  if (!outcome) return null;
  if (outcome === 'miss') swing.misses++;
  swing.pendingAtS = null;
  swing.pendingLesson = null;
  return outcome;
}

function swingClinicDue(pace) {
  return pace.swing.misses >= SWING_CLINIC_AFTER_MISSES && pace.swing.clinicOpenedAtS == null;
}

// Keep the next first-use hint queued until the current seven-second HUD/toast window ends.
const FIRST_USE_HINT_DISPLAY_S = 7;
// The Tumbler's skill cue (fh2-converge-tumbler-gun-in-the-hand): spoken once per save the
// first time a hull the Tumbler knocked loose kills another hull — the flung hull is the
// projectile. The tag is wpn_tumbler_m's own impulseProvenance (src/data/weapons.js).
const TUMBLER_FLUNG_KILL_HINT_KEY = 'firstTumblerKill';
const TUMBLER_FLUNG_KILL_LINE = 'A tumbling hull is a bowling ball. Aim the knock at the pack.';
const TUMBLER_IMPULSE_TAG = 'tumbler_gravity_bolt';
// A queued tip older than this is dropped unseen: it is shown when relevant or not at all.
const FIRST_USE_HINT_STALE_S = 20;

// "Return fire." is for a gun pointed at the pilot: a rock that bumped the hull, a hazard cloud or
// the pilot's own thrown mass is not a fight (the first throw used to end on "Return fire.").
const RETURN_FIRE_ORIGINS = new Set(['weapon', 'bomb', 'missile']);
const RETURN_FIRE_ATTACKERS = new Set(['ship', 'drone', 'turret']);
export function damageIsHostileFire(state, p) {
  if (!state || !p) return false;
  const kind = p.origin && p.origin.kind;
  if (kind && !RETURN_FIRE_ORIGINS.has(kind)) return false;
  const id = p.attackerId != null ? p.attackerId : p.sourceId;
  if (id == null || id === state.playerId) return false;
  const attacker = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
  return !!(attacker && RETURN_FIRE_ATTACKERS.has(attacker.type));
}
import {
  RESCUE_ROCK_HIT_MIN_SPEED_WU,
  PRACTICE_GOAL_LEASH_WU, loosePracticeMass, trackedOpeningTicket,
  makeRescueCastSpecs,
  rescuePlayerLatchedTo,
  rescueRockHitDerelict,
  rescueSlotRespawnTransform,
} from '../onboarding/rescueOpening.js';
import {
  STORE_SENTENCE,
  STORE_FLIGHT_SENTENCE,
  buildFirstHourSentenceEvent,
  freshStoreSentenceState,
  stampStoreClause,
} from '../onboarding/storeSentence.js';
// FB-002/FB-116 — the verb shelf: every bound verb is spoken exactly once, in the player's own
// device vocabulary, on a real trigger. The five-verb rail teaches by doing; these seven teach
// by the moment the verb matters. Table + pure trigger checks live in src/onboarding/verbSpeech.js.
import {
  SHELF_LONG_STRAIGHT_S,
  SHELF_VERBS,
  shelfHintKey,
  shelfHostileChargeReady,
  shelfLongStraightActive,
  taughtLatchKey,
  verbBindingLabel,
} from '../onboarding/verbSpeech.js';
import { isHostileToPlayer, scannerProfileForState } from './scanner.js';
import { fittedCloakModule } from './cloak.js';
import { isPlayerWanted } from './heat.js';
import { lawfulPatrolOnGlass } from './lawSecurity.js';
import {
  ActivityKind,
  normalizeActivity,
} from '../ai/doctrine.js';

const FIT_FEEL_DEFS = new Map();
for (const def of [...MODULES, ...WEAPONS]) {
  if (def && def.id && fitFeelRowFor(def)) FIT_FEEL_DEFS.set(def.id, def);
}
const TAU = Math.PI * 2;

// ── Save/load helpers (FB-114) ────────────────────────────────────────────────
// Rail records are plain JSON-shaped data (beats, flags, actor id slots). Actor ids
// are session-local, so persisted records carry empty slots. A surviving physical
// actor must rejoin the rail through its current restored life.
function plainClone(v) {
  if (v == null || typeof v !== 'object') return v == null ? null : v;
  try { return JSON.parse(JSON.stringify(v)); } catch (_) { return null; }
}

function emptyIdSlots(ids) {
  const out = {};
  if (ids && typeof ids === 'object') {
    for (const k in ids) out[k] = Array.isArray(ids[k]) ? [] : null;
  }
  return out;
}

function railRecord(rec) {
  const copy = plainClone(rec);
  if (!copy || typeof copy !== 'object') return null;
  copy.ids = emptyIdSlots(rec && rec.ids);
  return copy;
}

// FND-PLAY-ONE-OPENER: the rescue rail's saved record maps onto the five-beat
// rail on load (deserialize). A save parked on 'swing' resumes at the rope
// beat with that beat reopened — the swing IS the rope beat now. 'shove'
// resumes at the raider beat and 'grab' at the dock beat, each reopened.
const RESCUE_SAVE_BEAT_MAP = Object.freeze({
  swing: 'rope', shove: 'raider', grab: 'dock',
});

function rescueSaveCurrentBeat(d) {
  if (!d || typeof d !== 'object') return null;
  const rescue = d.rescue;
  if (!rescue || typeof rescue !== 'object' || rescue.completed === true) return null;
  if (typeof rescue.current === 'string' && rescue.current) return rescue.current;
  const beats = rescue.beats;
  if (beats && typeof beats === 'object') {
    for (const key of Object.keys(RESCUE_SAVE_BEAT_MAP)) {
      if (beats[key] && beats[key].state === 'current') return key;
    }
  }
  return null;
}

// ── FIRST-HOUR PACING (spec2/03, reworked 2026-09-18: the thesis-first route) ────
// The fix for "the open teaches five things at once" is PACING, not deletion: one beat → one verb
// → ≥4 s of silence → next beat. This BEATS table is the single source of truth for the Adventure
// opening: five named beats (rope, raider, dock, ticket, free). Flight needs no drill — the rock
// teaches thrust and brake by being roped, reeled and thrown — and the raider beat teaches the
// throw against a real hostile hull. All tutorial lines are imperative, name ONE verb, and are
// ≤12 words. Each beat fires only when the previous beat's DONE fired AND ≥SILENCE_S of text
// silence passed. The sandbox stays intact: every beat guides, none walls (R16: the pilot
// chooses the first fight), and the rail simply moves on.
//
// `line`  : the verb bark shown at beat entry (the single tutorial voice in its window).
// `followups` : extra barks gated on in-beat events (latch/reel/cut, sold).
// `done`  : the kind of DONE condition this beat resolves on (handled in _resolveBeatDone and,
//           for raider, the dedicated _onRaid* handlers).
// Handoff: the dock beat offers the hull's starter ticket; accepting it ends the rail (_finish()).
const SILENCE_S = 4;          // ≥4 s of text silence between a beat's DONE and the next beat's text
const TETHER_REEL_MAX_WU = 60;// B1: reel target distance
const B1_DERELICT_OFFSET_WU = 80;   // tether lesson starts inside the stronger live latch envelope

// Raid tableau (the momentum kill). The raider is a real, hostile pirate hull — the taught swing
// turns it into a projectile against the rescue asteroid wall. Hull sits above a starter-gun
// burst (a gun kill is a long, deliberate refusal of the lesson) but under one honest throw into
// rock: whip recoil + tumble contact do the work the moment the player lets go at speed.
const RAID_RAIDER_OFFSET_WU = 240;   // from the player, near the rescue wall bearing
const RAID_THROW_MIN_SPEED_WU = 25;
const RAID_CLINIC_RAIDER_OFFSET_WU = 120;
const RAID_CLINIC_ROCK_GAP_WU = 110;
const RAID_ROCK_GAP_WU = 150;
const RAID_ROCK_RADIUS_WU = 48;
const RAID_ROCK_COLLIDER_RADIUS_WU = asteroidColliderRadius('ast_raid_throw_rock', RAID_ROCK_RADIUS_WU);
const RAID_THROW_PRACTICE_RANGE_WU = 350;
const RAID_WITHDRAW_RADIUS_WU = 700;
const RAID_WITHDRAW_SPEED_WU = 12;
const RAID_HAULER_OFFSET_WU = 190;   // the civilian the raider is working over (scene dressing)
// INF-062 — consecutive genuine latch denials before the one contextual hint.
const LATCH_DENIAL_HINT_AFTER = 3;

// The denial event already carries the cause. The hint used to collapse every cause
// except cooldown and a missing target into the range line; a second catch past the
// line's per-owner limit now names its own fix. Unknown causes still use the range
// line. Prefixes match the HUD strip.
function latchDenialHintLine(reason, swarmRun = false) {
  const raw = typeof reason === 'string' ? reason.replace(/^(snare|bridle)_/, '') : '';
  // In a Swarm run the thing roped is a wreck; in Adventure it is a rock.
  const body = swarmRun ? 'wreck' : 'rock';
  if (raw === 'cooldown') return 'Rope resetting. Wait a breath, then rope again.';
  if (raw === 'no-target' || raw === 'no_target') return `Aim at a ${body}.`;
  if (raw === 'protected') return 'That body is protected. Rope something else.';
  if (raw === 'scripted-body') return 'That body is locked in place. Rope something else.';
  if (raw === 'blocked') return 'The line of sight is blocked.';
  if (raw === 'owner_attachment_limit') return 'Let go of what you are towing, then rope the rock.';
  if (raw === 'spool_out') return 'Spool repairing. Hold on.';
  if (raw === 'target_socket_unavailable') return `Rope a ${body} instead.`;
  if (raw === 'out-of-range' || raw === 'out_of_range') return 'Fly closer, then rope.';
  return 'Fly closer, then rope.';
}
const RAID_WHIP_KILL_WINDOW_S = 12;  // kill credited to the throw inside this window after a whip

// B0 one-verb hierarchy (UIUX-B0-ONE-VERB):
//   1. HUD mission tracker (.sf-mission-tracker) is the sole persistent actionable objective
//      (fed by nav.waypoint.reason while onboarding waypoint is active).
//   2. #sf-onboarding panel is demoted during B0: progress/status only (no competing verb copy).
//   3. Transient tutorial voice (_sayTutorial) speaks the beat line once.
//   4. firstFlight control-hint wall is deferred until the staged rail is finished.
//   5. Mission Log / story longform stay on-demand context (not a second primary command).
// The authored first-hour route. Exported for focused tests that drive the beat FSM by key;
// the static pacing/one-voice checks still read this literal from source so the audit sees the
// authored copy, not the imported object.
export const BEATS = [
  { // 1. ROPE — the signature verb, first. The game opens in sight of Helios with the light loose
    // rock already on screen beside the seat; the first latch is the lesson and hands to the swing.
    // Flight needs no drill: the rock teaches thrust and brake by being roped, swung and let go.
    key: 'rope',
    line: 'Rope the loose rock.',
    followups: [
      { on: 'target:acquired', line: 'Rope it.' },
      { on: 'tether:latched', line: 'Rope again — let go.' },
      { on: 'tether:nearBreak', line: 'Ease off. Let the line settle.' },
    ],
    done: 'tether:released',
  },
  { // 2. RAIDER — a real hostile hull: rope it and swing it into the rock, or fly away. The beat
    // ends the moment the rope latches the raider or the raider is out of range (R16: the pilot
    // chooses the fight; nothing waits for a kill). The Rope never throws (owner 2026-12-13): a
    // let-go Raider flies on its own swing.
    key: 'raider',
    line: 'Rope the raider or fly away.',
    followups: [
      { on: 'raid:latched', line: 'Swing it at the rock. Rope again — let go.' },
    ],
    done: 'raidKill',
  },
  { // 3. DOCK — Helios: the arrival page, the shops and the board all live at the berth. The line
    // names the live fly-to-berth key. A pilot who docks before being asked has done it.
    key: 'dock',
    line: 'Dock at Helios Station.',
    done: 'docked',
  },
  { // 4. TICKET — Kessler's job is the only live ticket at the first dock: the
    // 47-A sample leg, already in the pilot's hands, turned in at this berth.
    // The hull's starter chain posts only after that turn-in (starterJobs
    // openingTicketSettled), so the board opens behind the rail's handoff.
    // Turning 47-A in ends the rail (mission:completed, source storyInstalled).
    key: 'ticket',
    line: "Take Kessler's job.",
    done: 'mission:completed',
  },
  { // 5. FREE — the rail is over; the ship is the pilot's. Entering this beat finishes the tutorial.
    key: 'free',
    line: '',
    done: 'finished',
  },
];
// The marked rock moves to the pilot at most this often, so a fast ship never trails a string of them.
const ROCK_MOVE_COOLDOWN_S = 6;
// The ticket beat is the last one the pilot acts on: accepting its offer hands them the ship.
const DOCK_BEAT_INDEX = BEATS.findIndex((beat) => beat.key === 'dock');
const TICKET_BEAT_INDEX = BEATS.findIndex((beat) => beat.key === 'ticket');
const FREE_BEAT_INDEX = BEATS.findIndex((beat) => beat.key === 'free');

// The step strip shows the four beats the pilot acts on; 'free' is the end of the strip.
const TRACKER_BEAT_KEYS = Object.freeze(['rope', 'raider', 'dock', 'ticket']);

// The five beat ids, in order. Saves written by older builds name beats this table no longer has.
export const BEAT_IDS = Object.freeze(BEATS.map((beat) => beat.key));
const LEGACY_BEAT_KEYS = Object.freeze({
  tether: 'rope', raid: 'raider', claimed: 'raider', berth: 'dock', seam: 'dock',
  thrust: 'dock', brake: 'dock', marker: 'dock', focus: 'dock', burst: 'dock', disengage: 'dock',
  choice: 'ticket',
});
const LEGACY_DONE_KEYS = Object.freeze({ tether: 'rope', raid: 'raider', berth: 'dock', choice: 'ticket' });

// Version 1 wrote an index into the original route. Keep this order independent of BEATS.
const V1_BEAT_KEYS = Object.freeze([
  'tether', 'raid', 'claimed', 'thrust', 'brake', 'marker',
  'focus', 'burst', 'disengage', 'seam', 'dock', 'choice',
]);

const DOCK_SAMPLE_ERRAND = 'Bring the 47-A sample to Helios Station.';

// SEED-ST-04 — the taught verbs print their key. Each rail line that teaches a control names
// that control's LIVE bound key once, resolved when the line is spoken or bound to the
// objective, never at table-authoring time (a rebind is honored on the next beat; touch
// resolves to no label and leaves the line exactly as authored).
const TAUGHT_VERB_LINE_ACTIONS = Object.freeze({
  // Beat lines, keyed by beat.key; followups, keyed by the firedFollowups id (beat.key + ':' + fu.on).
  // A string value appends that action's key; a function composes the whole line (SEED-ST-05).
  // Dock at Helios Station. — names the key that flies the approach to the berth. With the 47-A
  // sample aboard that berth is its delivery, so the line names the errand.
  dock: (state, line) => {
    const aboard = state?.missions?.active?.some((m) => m?.storyTag === CONTRACT_47A_B0_TAG
      && m.params?.sampleRecovered === true && m.params.blackLineTug?.phase !== 'lost');
    const said = aboard ? DOCK_SAMPLE_ERRAND : line;
    const key = verbBindingLabel(state, 'dock');
    return key ? `${said} Press ${key} to fly ${aboard ? 'there' : 'to Helios Station'}.` : said;
  },
  rope: (state, line) => latchTaughtLine(state, line),
  'rope:target:acquired': (state, line) => latchTaughtLine(state, line),
  // The Rope key is a plain toggle (owner 2026-12-13): press to latch, press again to let go.
  // The line is the live glyph and the verb, nothing else: '[F] again — let go.'
  'rope:tether:latched': (state) => {
    const key = verbBindingLabel(state, 'tether');
    return key ? `[${key}] again — let go.` : null;
  },
  raider: (state) => {
    const latch = taughtLatchKey(state);
    return latch ? `Rope the raider [${latch}] or fly away.` : null;
  },
  // The Raider on the line: swing it at the rock and let go; it flies on its own swing. Touch
  // names the Rope button, the other devices the live Rope key.
  'raider:raid:latched': (state) => {
    const device = state?.input?.promptDevice || getPromptDevice();
    if (device === 'touch') return 'Swing it at the rock. Rope again — let go.';
    const key = taughtLatchKey(state, device);
    return key ? `Swing it at the rock. [${key}] again — let go.` : null;
  },
});

function latchTaughtLine(state, line) {
  const key = taughtLatchKey(state);
  return key ? `${line} [${key}]` : line;
}

/** The beat line with its taught control's live key appended, or the line unchanged. */
export function taughtVerbLine(state, id, line) {
  const entry = TAUGHT_VERB_LINE_ACTIONS[id];
  if (!entry || !line) return line;
  if (typeof entry === 'function') return entry(state, line) || line;
  const label = verbBindingLabel(state, entry) || MOUSE_ACTION_LABELS[entry] || '';
  if (!label) return line;
  return `${line} (${label})`;
}

// FND-PLAY-ONE-OPENER: the rescue rail's three situations are folded into
// these beats — the swing is the rope beat's latch→reel→let-go through the
// wreck, the shove's hostile-body lesson is the raider beat, and the
// grab-and-run's tow is the 47-A sample leg the dock beat turns in. There is
// no second rail to gate or pace: one beat at a time, in order.
// The opening has no premise line of its own: KAEL's radio line (story cold start, t=0) is the
// first voice, already captioned on comms, and the rail's rope instruction is the first command
// (PLAY-ONE-OPENER). The tracker caption channel that carried the old premise is gone with it.

export const ONBOARDING_OBJECTIVE_MARKER = Object.freeze({
  markerKind: 'mission-objective',
  mapLabel: '◆ Objective',
});

// Canonical live waypoint builder shared with headless first-ten-minute acceptance. Marker identity
// is beat-stable and independent of ephemeral entity ids, so UI/radar/map surfaces agree after load.
const ONBOARDING_MARKER_KEYS = Object.freeze({ rope: 'tether', raider: 'raid', dock: 'berth', ticket: 'choice' });
export function buildOnboardingObjectiveWaypoint(beat, target) {
  if (!target || !target.pos) return null;
  const beatKey = String(beat && beat.key || 'objective').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
  // Marker ids are the radar/camera/map vocabulary and outlive beat renames.
  const markerKey = ONBOARDING_MARKER_KEYS[beatKey] || beatKey;
  const waypoint = {
    onboarding: true,
    pos: { x: target.pos.x, z: target.pos.z },
    label: target.label || 'Beacon',
    reason: (beat && beat.line) || target.label || 'Objective',
    markerId: `onboarding:${markerKey}`,
    markerKind: ONBOARDING_OBJECTIVE_MARKER.markerKind,
    mapLabel: ONBOARDING_OBJECTIVE_MARKER.mapLabel,
  };
  // The objective names its station by STABLE id, never by a runtime entity id: a waypoint
  // targetEntityId became a rope route anchor (masslineTargetScoring 'route-anchor'), so the
  // station outranked the hostile and tow contexts the lesson is actually about. berthOffer
  // matches the chip by stationId, which survives a re-materialized hull.
  if (target.stationId) waypoint.stationId = target.stationId;
  return waypoint;
}

function hasPlayerSelectedNavWaypoint(state) {
  const waypoint = state && state.nav && state.nav.waypoint;
  if (!waypoint || waypoint.onboarding === true) return false;
  // Both `nav` and `local` are canonical course kinds written by ui:setCourse. The local
  // waypoint is the durable player intent after flightV3 stops the autopilot and clears its
  // transient target bind. Tutorial objectives have their own onboarding:true ownership mark.
  return waypoint.kind === 'nav' || waypoint.kind === 'local';
}

function practiceRock(owner, body) {
  return !!body && owner.state?.onboarding?.openingCast?.rock === body.id;
}

function validTrainingDerelict(owner) {
  const wreck = owner._derelictId != null && owner.state?.entities?.get(owner._derelictId);
  return wreck && wreck === owner._derelictBody && wreck.alive !== false
    && occupantGenerationOf(wreck) === owner._derelictGeneration
    && ((wreck.data?.onboarding === true && (wreck.data?.kind === 'derelict' || wreck.data?.rescueRole === 'rock'))
      || (practiceRock(owner, wreck) && loosePracticeMass(wreck))) ? wreck : null;
}

function tetherLessonIsLocal(state, owner) {
  const home = state?.onboarding?.tetherSectorId;
  const current = state?.world?.currentSectorId;
  // Continuous corridor travel keeps both physical bodies in global coordinates. An actual
  // same-life wreck follows its canonical position, even after the player's membership changes.
  const wreck = validTrainingDerelict(owner);
  if (current && CORRIDOR_SECTOR_IDS.includes(current) && wreck?.pos
      && Number.isFinite(wreck.pos.x) && Number.isFinite(wreck.pos.z)) {
    return sectorMembershipAtGlobal(wreck.pos) === current;
  }
  return !home || !current || home === current;
}

function trackedActiveMission(state) {
  const id = state?.ui?.trackedMissionId;
  return id == null ? null : (state?.missions?.active || []).find((m) => m?.id === id && m.status === 'active');
}

export const onboarding = {
  name: 'onboarding',

  init(ctx) {
    // drop stale handlers from a previous init on a live bus
    for (const unsub of this._unsubs || []) { try { unsub(); } catch (_) {} }
    this._unsubs = [];
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this.gamepad = ctx.gamepad;
    this.touch = ctx.touch;
    this._firstHourFelt?.destroy();
    this._firstHourFelt = bindFirstHourFelt(this.bus, { say: (text, event) => {
      // The Range pointer already sits beside the current objective. It must
      // never replace the actionable verb on the tutorial's single voice floor.
      if (event !== 'onboarding:rangePrompt') this._sayTutorial(text);
    } });
    this._panel = null;
    this._bodyEl = null;
    this._titleEl = null;
    this._countEl = null;
    this._stepsEl = null;
    this._progressEl = null;
    this._flavorEl = null;
    this._kickerLabelEl = null;
    this._accum = 0;
    this._autoFireWasOn = null;
    this._combatStickHintOwed = false;
    this._deferredHints = null;
    this._firstUseHintUntilS = -Infinity;
    this._lastTextAtS = -Infinity;
    this._holdGrewBeforeFull = false;
    this._holdGrewClearQueued = false;

    this._dockControlInRange = false;
    // One correction per rejected berth approach (fh2-passage-berth). Session-local: a fresh
    // approach after docking, a load or leaving the pocket arms it again.
    this._dockCorrectionSpoken = false;
    this._gateControlInRange = false;
    this._derelictId = null;
    this._derelictBody = null;
    this._derelictGeneration = null;
    this._firstRunSplashPending = false;
    this._preparedCast = null;
    // The system object is a module singleton every runtime re-inits. Session-local ids and
    // resume/story latches from a previous run must not survive into the next world (prop ids
    // recycle; a stale resume latch would restage a tutorial the new run never saved).
    this._powerSitIds = null;
    this._resumeMainTutorial = false;
    this._awaitingRestoredBerthContract = false;
    this._storyMode = false;
    this._storySig = '';
    this._boxReofferDue = false;
    this._ownedScanAt = undefined;
    this._rangePromptEl = null;

    const bus = this.bus;
    // The first-run splash is the sole opening line. B0 waits until it is physically removed.
    this._unsubs.push(bus.on('ui:firstRunSplash:active', () => { this._firstRunSplashPending = true; }));
    this._unsubs.push(bus.on('ui:firstRunSplash:done', () => {
      this._firstRunSplashPending = false;
      try { this._tryAdvanceBeat(); } catch (_) { /* never let onboarding break the bus */ }
    }));
    this._unsubs.push(bus.on('game:scenePrepared', (p) => {
      const state = this.state;
      const player = state && state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(state.playerId)
        : null;
      const generation = state && state.render ? state.render.admissionRunGeneration : undefined;
      queueMicrotask(() => {
        try {
          const live = this.state;
          if (live !== state) return;
          const livePlayer = live && live.entities && typeof live.entities.get === 'function'
            ? live.entities.get(live.playerId)
            : null;
          if (livePlayer !== player) return;
          const liveGeneration = live && live.render ? live.render.admissionRunGeneration : undefined;
          if (liveGeneration !== generation) return;
          this.prepareStartingScene(p || {});
        } catch (_) {}
      });
    }));
    // Start only for a fresh game. Loaded saves emit save:loaded (no tutorial for a returning pilot).
    // The payload names a scenario slice for harness boots (47a sim, lab scenarios); those own
    // their cast, so the rescue opening only stages on the default route (no scenario payload).
    this._unsubs.push(bus.on('game:started', (p) => this._begin(p || {})));
    this._unsubs.push(bus.on('game:newGame', (p) => { this._pendingFlownBefore = !!(p && p.flownBefore === true); }));
    // The save says the telekinesis lesson was offered, not that the pilot ever saw it. Offer it once
    // more per load unless the persisted shown flag says the pilot did see it; the teaching lane takes
    // it only if it still owes this save the card (or the card never seated, after a relaunch).
    this._unsubs.push(bus.on('save:loaded', () => { this._boxReofferDue = true; }));
    // The teaching lane reports the moment the telekinesis card actually seats — the only honest
    // proof the pilot saw it. Stamp it into the persisted hints; the emit-time firstHostileBox flag
    // alone cannot tell a seen lesson from one that waited behind another card and never seated.
    this._unsubs.push(bus.on('swarm:teachShown', (p) => {
      if (!p || p.verbId !== 'firstHostileBox' || !this.state?.player) return;
      if (!this.state.player.hints) this.state.player.hints = {};
      const hints = this.state.player.hints;
      // A card seated for another save must not mark this save taught.
      if (p.saveToken == null || p.saveToken !== (hints.boxLessonToken ?? null)) return;
      hints.firstHostileBoxShown = true;
    }));
    // On load, a returning pilot doesn't get the tutorial — but they DO get the story objective
    // tracker (P2-14), so they can always see their current beat objective. Tear down any tutorial
    // state, then bring up the story panel.
    this._unsubs.push(bus.on('save:loaded', (p) => {
      this._pendingFlownBefore = false;
      // A real restore already brought back the saved cast rows (rescue pocket, raid cast):
      // keep them standing so the resume pass can adopt their exact ids and poses.
      const restoring = this.state?.restoreInProgress === true;
      this._teardown({ removeActors: !restoring });
      if (restoring) {
        // The restored cast stays standing for adoption below; training actors and
        // power-sit props are adopted by nothing, so they re-stage as before.
        this._removeTrainingActors();
        this._despawnPowerSituation(null);
      }
      this._dockControlInRange = false;
      this._dockCorrectionSpoken = false;
      this._fitFeltOwed = false;
      this._autoFireWasOn = null;
      this._combatStickHintOwed = false;
      this._gateControlInRange = false;
      this._lastControlMode = null;
      if (this._resumeAtCompletedBerth()) return;
      // FB-114: a first-hour rail serialized mid-flight resumes at its saved beat —
      // the returning-pilot path (story tracker + recap) is for finished rails only.
      if (this._resumeSavedRail()) return;
      this._beginStoryMode();
      this._speakContinueRecap(p);
    }));

    // Objective completion hooks (real events verified against the systems).
    this._unsubs.push(bus.on('dock:docked', (p) => {
      openDockVoice(this.state, p?.stationId, this.registry);
      this._dockControlInRange = false;
      // A pilot who has docked knows how: the approach tip ("Dock.") is spent, and a tip held from
      // the flight before this berth belongs to that flight (see _drainHintQueue).
      if (this.state && this.state.player) {
        if (!this.state.player.hints) this.state.player.hints = {};
        this.state.player.hints.firstStation = true;
      }
      this._dockEpoch = (this._dockEpoch || 0) + 1;
      this._dockCorrectionSpoken = false;
      this._creditEarlyBerth(p);
      this._retireArrivedBerthCourse(p);
      this._onBeatEvent('dock:docked', p);
      // A berth arrival after the rail still earns the rack pointer — during the rail the B5
      // line owns this same floor, so the sale/payout triggers below carry it there instead.
      if (!this._tutorialRailOwnsVoice()) this._maybeSpeakFitOffer(p && p.stationId);
    }));
    // The dock that buys a haul may name the first part it pays for: that is this pointer, said by someone else.
    this._unsubs.push(bus.on('haul:sold', (p) => {
      const player = this.state && this.state.player;
      if (!p || !p.pointsAt || !player) return;
      if (!player.hints) player.hints = {};
      player.hints.fitOffer = true;
      player.hints.fitOfferDefId = p.pointsAt;
    }));
    this._unsubs.push(bus.on('economy:tradeCompleted', (p) => {
      if (!p || p.side !== 'sell') return;
      // The earned rack pointer outranks the generic board pointer: a sale that closes an
      // offer's price gap names the exact module it buys. _maybeSpeakFitOffer spends the
      // static followup itself, so one sale never plays two guidance lines — including a
      // sale whose contract payout already spoke the pointer via economy:grantCredits.
      this._maybeSpeakFitOffer(p.stationId);
      this._onBeatEvent('sold', p);
    }));
    this._unsubs.push(bus.on('economy:grantCredits', () => this._maybeSpeakFitOffer()));
    this._unsubs.push(bus.on('mining:start', (p) => this._onBeatEvent('mining:start', p || {})));
    this._unsubs.push(bus.on('mission:accepted', (p) => this._onMissionAccepted(p || {})));
    // Taking the 47-A job from the board or the chart makes the sample the thing to rope: the goal
    // leads there, and the first Rope lands on it.
    this._unsubs.push(bus.on('ui:trackMission', (p) => {
      const ob = this.state && this.state.onboarding;
      const job = p && p.missionId != null ? openingJob(this.state) : null;
      if (!job || job.id !== p.missionId || !ob || !ob.active || ob.finished || BEATS[ob.currentBeat]?.key !== 'rope') return;
      ob.sampleLed = true;
      this._setObjectiveWaypoint(true);
    }));
    this._unsubs.push(bus.on('mission:completed', (p) => this._onMissionCompleted(p || {})));
    this._unsubs.push(bus.on('encounter:telegraph', (p) => {
      if (!p || p.kind !== 'first_haul_ambush') return;
      // One short line: the lane bark already says "Light hulls are mass", so the hint names the
      // two things to grab and the one thing to do with them. No key names: every device latches.
      this._showHint('firstHaulMassAmbush',
        'Rope a raider or a loose rock. Whip it into the pack.',
        { encounterId: p.encounterId || null });
    }));

    // ── First-hour beat events (spec2/03) ─────────────────────────────────────────────────
    this._unsubs.push(bus.on('massline:throw', (p) => { const o = this.state && this.state.onboarding; if (o) o.firstThrowSeen = true; this._onFirstThrow(p || {}); }));
    this._unsubs.push(bus.on('tether:latched', (p) => this._onBeatEvent('tether:latched', p || {})));
    // Production winch path (attachments.reel) emits tether:reel {before,after}. Gate the B1 cut
    // follow-up on rest length <= TETHER_REEL_MAX_WU so loose pay-out/early ticks do not teach cut.
    this._unsubs.push(bus.on('tether:reel', (p) => this._onTetherReel(p || {})));
    this._unsubs.push(bus.on('tether:released', (p) => this._onBeatEvent('tether:released', p || {})));
    this._unsubs.push(bus.on('tether:broke', (p) => this._onTetherBroken(p || {})));
    this._unsubs.push(bus.on('tether:nearBreak', (p) => this._onBeatEvent('tether:nearBreak', p || {})));

    // ── Rope-beat swing payoff (FND-PLAY-ONE-OPENER) ───────────────────────────────
    // The rescue rail's swing folds into the rope beat: a whipped lesson rock
    // through the cast derelict completes the beat here, on the production
    // whip stream. No second rail subscribes beside the drill any more.
    this._unsubs.push(bus.on('tether:whipImpact', (p) => this._onOpeningWhipImpact(p || {})));
    this._unsubs.push(bus.on('entity:killed', (p) => this._onTumblerFlungKill(p || {})));
    // The berth surface announces itself live: 'station' atop the screen stack is the
    // admitted dock surface. The paused sim produces no ticks to re-offer on, so the
    // offer is re-emitted on this forwarded signal — the round trip lands while the
    // receipt lane can still draw it.
    this._unsubs.push(bus.on('ui:screenTop', (p = {}) => {
      if (p.id === 'station') this._offerStoreSentence();
    }));
    // The admitted dock surface reports the sentence painted; the shown stamp lands here,
    // never at offer time, so a line nobody could draw is never marked shown.
    this._unsubs.push(bus.on('firsthour:sentencePresented', () => this._onStoreSentencePresented()));

    // TEACH-04 — fitting the transverse snare head speaks its deploy verb once, naming the
    // player's own bound key. The head does nothing until it is asked to lay the line, so the
    // lesson belongs at the fit, not before it and not at the first catch.
    this._unsubs.push(bus.on('module:equipped', (p) => {
      if (!p || p.defId !== 'mod_transverse_snare_m') return;
      const key = resolveActionLabel(this.state, 'tether', { empty: 'LATCH' });
      this._showHint('masslineSnareHead',
        `Snare head fitted — ${key} lays the line across their path.`,
        p);
    }));
    // Fitting the Repulsion Trap adds a verb beside the sticky plate instead of replacing it:
    // one line, once per profile, naming both verbs on the player's own bound keys.
    this._unsubs.push(bus.on('module:equipped', (p) => {
      if (!p || !MODULE_BY_ID.get(p.defId)?.mods?.repulsionTrap) return;
      const throwKey = resolveActionLabel(this.state, 'chargeThrow', { empty: 'THROW' });
      const brakeKey = resolveActionLabel(this.state, 'brake', { empty: 'BRAKE' });
      this._showHint('repulsionTrapVerbs',
        `Repulsion Trap fitted — ${throwKey} sticks a plate; ${brakeKey} + ${throwKey} drops the trap.`,
        p);
    }));
    // SFQ-B064: an unspent verb-changing fit is felt at the next undock, once per verb per
    // profile, through the same first-use voice.
    this._unsubs.push(bus.on('dock:undocked', () => {
      this._dockEpoch = (this._dockEpoch || 0) + 1;
      this._onUndockedFromChoice();
      this._maybeSpeakFitFelt();
    }));

    // ── Range pointer & funnel (PQ-163.01 — "The Range is the door") ─────────────────────
    this._unsubs.push(bus.on('tether:latched', (p) => this._onLatchPointer(p || {})));
    this._unsubs.push(bus.on('range:opened', (p) => this._onRangeOpened(p || {})));
    this._unsubs.push(bus.on('ship:boostStart', (p) => this._onBoostStart(p || {})));
    this._unsubs.push(bus.on('fields:deployed', (p) => this._onFieldDeploy(p || {})));
    this._unsubs.push(bus.on('fields:coneToggled', (p) => this._onConeToggle(p || {})));

    // ── Raider tableau (thesis-first route, 2026-09-18) ─────────────────────────
    // The momentum kill reads the production whip/tumble event stream; the wanted beat rides
    // the real heat owner (lawSecurity.reportIncident → heat.applyIncidentReceipt → heat:changed).
    this._unsubs.push(bus.on('tether:latched', (p) => this._onRaidLatched(p || {})));
    this._unsubs.push(bus.on('tether:released', (p) => this._onRaidReleased(p || {})));
    this._unsubs.push(bus.on('tether:cut', (p) => this._onRaidReleased(p || {})));
    this._unsubs.push(bus.on('tether:whipImpact', (p) => this._onRaidWhipImpact(p || {})));
    this._unsubs.push(bus.on('entity:killed', (p) => this._onRaidKilled(p || {})));
    this._unsubs.push(bus.on('player:death', () => this._onRaidPlayerDeath()));
    // TEACH-10 — the first wanted escalation teaches the stand-down path.
    this._unsubs.push(bus.on('heat:changed', (p) => this._onWantedStandDownLesson(p || {})));
    this._unsubs.push(bus.on('tether:released', (p) => this._onSwingRelease(p || {})));
    this._unsubs.push(bus.on('tether:cut', (p) => this._onSwingRelease(p || {})));

    // ── Contextual first-time hints (fire once per hint, persist across saves) ───────────────
    // These are independent of the tutorial chain: they fire for all players whose
    // settings.gameplay.tutorialHints is not explicitly false, including players who
    // skipped the staged tutorial.

    // First enemy encounter: triggered when the player first takes fire from another hull.
    this._unsubs.push(bus.on('combat:damage', (p) => {
      if (!p) return;
      const hitPlayer = !!(p.isPlayer || (this.state && p.targetId === this.state.playerId));
      if (!hitPlayer) return;
      if (!damageIsHostileFire(this.state, p)) return;
      this._showHint('firstCombat', firstUseLine('firstCombat'), {
        ...p,
        entityId: p.attackerId != null ? p.attackerId : p.sourceId,
      });
    }));

    // First shield break: triggered when shields drop to zero.
    this._unsubs.push(bus.on('combat:damage', (p) => {
      if (!p || !p.isPlayer || !p.brokeShield) return;
      this._showHint('firstShieldDrop', firstUseLine('firstShieldDrop'), {
        ...p,
        entityId: p.attackerId != null ? p.attackerId : p.sourceId,
      });
    }));

    // First hull bite: the shield regrows in front of the player; the hull never does.
    // The first hit that reaches plate teaches the survival rule once — plate stays hurt
    // until a repair berth welds it — so the hull bar is never silently persistent.
    // A killing hit stays quiet: the defeat screen owns that moment, lesson unspent.
    this._unsubs.push(bus.on('combat:damage', (p) => {
      if (!p || !(Number(p.hullDamage) > 0)) return;
      const hitPlayer = !!(p.isPlayer || (this.state && p.targetId === this.state.playerId));
      if (!hitPlayer) return;
      if (p.after && Number(p.after.hull) <= 0) return;
      this._showHint('firstHullBite', firstUseLine('firstHullBite'), {
        ...p,
        entityId: p.attackerId != null ? p.attackerId : p.sourceId,
      });
    }));

    // TEACH-13 — the first inbound lock with a decoy aboard names the bound key
    // once. An empty magazine stays silent. The MISSILE LOCK warning is not this line.
    this._unsubs.push(bus.on('combat:lockChanged', (p) => this._onInboundMissileLock(p || {})));

    // First station approach: enriches the existing dock prompt with what stations offer.
    this._unsubs.push(bus.on('dock:range', (payload) => {
      this._dockControlInRange = !!(payload && payload.inRange);
      if (!payload || !payload.inRange) return;
      this._showHint('firstStation', firstUseLine('firstStation'), payload);
    }));

    // First jump gate approach: teach the player how gates work. Holding the first trade run
    // upgrades the generic "Plot a jump." once — the tolls are part of the pay, so the gate
    // line quotes them and stamps firstGate so the generic line never follows.
    this._unsubs.push(bus.on('gate:range', (payload) => {
      this._gateControlInRange = !!(payload && payload.inRange);
      if (!payload || !payload.inRange) return;
      const run = this._firstTradeRun();
      if (run && payload.gateTo === run.destSectorId) {
        const out = gateTollFor(this._sectorById(run.destSectorId)) || 0;
        const home = gateTollFor(this._sectorById(this._runOriginSectorId(run))) || 0;
        const pay = Number(run.reward_cr) || FIRST_TRADE_CONTRACT.terms.paysCr;
        this._showHint('firstGateToll', `Toll ${out} out, ${home} home. The run pays ${pay}. Jump.`, payload);
        if (!this.state.player.hints) this.state.player.hints = {};
        this.state.player.hints.firstGate = true;
        return;
      }
      this._showHint('firstGate', firstUseLine('firstGate'), payload);
    }));

    // Name the delivery berth on the outbound leg.
    this._unsubs.push(bus.on('jump:arrive', (p) => {
      const run = this._firstTradeRun();
      if (!run || !p || p.sectorId !== run.destSectorId) return;
      if (p.fromSectorId !== this._runOriginSectorId(run)) return;
      const destination = this._sectorById(run.destSectorId)?.stations?.find((station) => station.id === run.destStationId);
      if (destination?.name) this._showHint('firstGateArrive', `Dock at ${destination.name} to deliver the sealed cargo.`, {});
    }));

    // An add that fit emits cargo:changed and, when it also overflowed, cargo:full
    // in the same turn. The flag dies with that turn: an exact fill never emits
    // cargo:full, and the pickup listener below clears it before the next rock.
    this._unsubs.push(bus.on('cargo:changed', () => this._noteHoldGrew()));
    // First cargo full still teaches the sale — unless the hold was already full
    // and this add took nothing. That refusal names the jettison key once (TEACH-11).
    this._unsubs.push(bus.on('cargo:full', (p) => this._onCargoFull(p || {})));
    this._unsubs.push(bus.on('pickup:collected', () => { this._holdGrewBeforeFull = false; }));

    // X-01: the salvage loop pays but the first-hour player cannot see it — say it once each,
    // on the fill and on the cash-in. _showHint defers while the rail owns the voice, so a 344
    // kill inside the rail speaks on the next post-rail fill or dock.
    this._unsubs.push(bus.on('salvage:changed', (p) => {
      if (p && p.cashIn) return;
      if ((p && p.used | 0) > 0) this._showHint('firstSalvageBay', firstUseLine('firstSalvageBay'), {});
    }));
    this._unsubs.push(bus.on('salvage:bayCashedIn', (p) => {
      // The arrival raises this one, so a flight tip's window must not queue it: it would be
      // dropped as stale at this berth and the pilot would leave without hearing it.
      if ((p && p.credits | 0) > 0) this._showHint('firstSalvageCashIn', firstUseLine('firstSalvageCashIn'), {}, { atBerth: true });
    }));

    // X-07: the vent pays a named lesson once each — a clean cut teaches the release, and a
    // beam that cooked at the peg learns the banked-ore stop. Each is one-time per profile.
    this._unsubs.push(bus.on('mining:ventBonus', (p) => {
      if (!p) return;
      if (p.clean === true) {
        this._showHint('miningCleanCut', 'Clean cut. Let go before the peg.', {});
      } else if ((p.peggedS || 0) >= 1) {
        this._showHint('miningPegged', 'Pegged beam stops banking. Let go in the amber.', {});
      }
    }));

    // X-03: buying the named module retires the chip id; hints.fitOffer stays true.
    this._unsubs.push(bus.on('module:purchased', (p) => {
      if (p && p.defId && this.state.player.hints
        && this.state.player.hints.fitOfferDefId === p.defId) {
        delete this.state.player.hints.fitOfferDefId;
      }
    }));

    // First frontier crossing (2026-09-28 INFERENCE): the first uncharted sector the player
    // enters gets ONE line — the chart ends here, the rim is theirs to name. Fires on
    // world's firstVisit flag so return trips never re-teach; player.hints keeps it once-only.
    this._unsubs.push(bus.on('sector:enter', (p) => {
      if (!p || !p.firstVisit) return;
      const sector = p.sector;
      if (!sector || sector.charted !== false) return;
      this._showHint('firstFrontier', firstUseLine('firstFrontier'), p);
    }));

    // ── Mid/late-game system onboarding (P1-10) ─────────────────────────────────────────────
    // The first-session rail covers flight + first dock/sell, but drill-mining, outfitting, the tech
    // tree, automation, claims/bases, and crafting are all un-onboarded — the player hits a steep
    // self-serve cliff the moment they dock. Each of these fires a ONE-TIME contextual hint on the
    // player's first interaction with that system, via the same player.hints mechanism as the
    // flight hints above. The hint explains what the system IS + the immediate next step, so the
    // player is never staring at an unfamiliar screen with no guidance.

    // First dock: orient the player to the station's LEFT RAIL. This is the single biggest "cliff"
    // moment — a new player docking for the first time meets a screen full of operations with no
    // explanation. (The comment used to describe an 8-tab hub across the top; that layout is gone,
    // and the live copy in firstUse.js already points at the rail and at Departure Check.) This fires on every first dock (not just
    // the tutorial's dock step) so returning players who skipped the tutorial still get oriented.
    this._unsubs.push(bus.on('dock:docked', (p) => {
      this._showHint('firstHub', firstUseLine('firstHub'), p);
    }));

    // Deep-drill (ant-farm mining): the first time the player activates a drill on an asteroid.
    this._unsubs.push(bus.on('drill:start', (p) => {
      this._showHint('firstDrill', firstUseLine('firstDrill'), p);
    }));

    // Outfitting: the first time the player equips OR buys a module at a station.
    this._unsubs.push(bus.on('ui:fitModule', (p) => {
      this._showHint('firstOutfit', firstUseLine('firstOutfit'), p);
    }));
    this._unsubs.push(bus.on('ui:buyModule', (p) => {
      this._showHint('firstOutfit', firstUseLine('firstOutfit'), p);
    }));

    // Tech tree: the first time the player researches a node.
    this._unsubs.push(bus.on('tech:researched', (p) => {
      this._showHint('firstTech', firstUseLine('firstTech'), p);
    }));

    // Automation: the first time the player deploys a drone.
    this._unsubs.push(bus.on('asset:deployed', (p) => {
      if (!p || p.kind !== 'drone') return;
      this._showHint('firstAutomation', firstUseLine('firstAutomation'), p);
    }));

    // Claims/bases: the first time the player claims a body.
    this._unsubs.push(bus.on('claim:claimed', (p) => {
      this._showHint('firstClaim', firstUseLine('firstClaim'), p);
    }));

    // Crafting: the first time the player queues a craft job (refine/assemble/augment).
    this._unsubs.push(bus.on('craft:queueChanged', (p) => {
      this._showHint('firstCraft', firstUseLine('firstCraft'), p);
    }));

    // Bomb bay: the first time the player releases a drift bomb. NPC droppers do not
    // exist yet; the owner filter keeps their future drops from spending the lesson.
    this._unsubs.push(bus.on('bombs:dropped', (p) => {
      const playerId = this.state && this.state.playerId;
      if (p && p.ownerId != null && playerId != null && p.ownerId !== playerId) return;
      this._showHint('firstBombDrop', firstUseLine('firstBombDrop'), p);
    }));

    // INF-062 — the latch lesson is taught by failure, not by interrupting success. The
    // old first-latch 'masslineThrow' bark lectured competent pilots mid-lesson (and doubled
    // the staged tether beat's own cut line), so it is gone. Instead, consecutive genuine
    // latch denials earn ONE contextual hint naming the block; any clean latch resets the
    // streak — success suppresses the pending lesson — and player.hints keeps it once-only.
    this._unsubs.push(bus.on('tether:latchDenied', (payload) => {
      this._latchDenialStreak = (this._latchDenialStreak || 0) + 1;
      if (this._latchDenialStreak < LATCH_DENIAL_HINT_AFTER) return;
      const line = latchDenialHintLine(payload && payload.reason, this.state?.run?.kind === 'survival');
      this._showHint('masslineLatchDenied', line, payload);
    }));
    this._unsubs.push(bus.on('tether:latched', () => {
      this._latchDenialStreak = 0;
    }));
    this._unsubs.push(bus.on('tether:latched', (payload) => {
      if (!payload || payload.targetId == null) return;
      const target = this.state.entities && this.state.entities.get(payload.targetId);
      if (!isHitchHintTarget(target)) return;
      this._showHint('masslineHitchhiking', firstUseLine('masslineHitchhiking'), { ...payload, entityId: payload.targetId });
    }));
    // SF-291 — the same rope, two careers. The fitting screen already grades the fit's tow
    // class and swing rating (shipCapabilities); these beats connect a MEASURED strain to that
    // number exactly once each: latching a movable load the drive cannot put under way, and
    // whipping a mass the same drive could never have towed. Each names the honest existing
    // fit that improves that specific difficulty; refusing it gates nothing — the physics
    // already worked, the line just says why it was hard.
    this._unsubs.push(bus.on('tether:latched', (payload) => {
      if (!payload || payload.targetId == null) return;
      const target = this.state.entities && this.state.entities.get(payload.targetId);
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      const load = ropeLoadMassT(target);
      // Anchored endpoints (stations, planet bodies, ordinary rocks) are hitch points, not tow
      // loads — latching one rides the hull, and a tow-class line would lie about a body that
      // cannot be moved. Only a dynamic mass strains the rating — and physicsBody===false
      // bodies (lane freighters, drift proxies) are kinematic-scripted: the line can't haul
      // them at all, so they don't strain it either. A hitchable hull is a ride, not freight:
      // the hitch hint owns that lesson (and a 55 t mule IS past class — the two lines must
      // never double-fire on one latch).
      if (!(load > 0) || target.physicsBody === false
        || substanceFor(target).dynamic !== true
        || isHitchHintTarget(target)) return;
      const towClass = towClassMassFor(player && player.data && player.data.derived);
      if (!(towClass > 0) || load <= towClass) return;
      this._showHint('masslineTowClass',
        'That load is past your drive\'s tow rating — it will haul, just slowly. A stronger drive raises the class.',
        { entityId: payload.targetId });
    }));
    // TEACH-12 — the first latch on a far heavier body teaches the brace once per profile.
    this._unsubs.push(bus.on('tether:latched', (payload) => this._onTetherLatchedBrace(payload || {})));
    // TEACH-14 — the first swing that loads the rope toward its limit names the release window once per profile.
    this._unsubs.push(bus.on('tether:nearBreak', (payload) => this._teachReleaseWindow(payload || {})));
    this._unsubs.push(bus.on('tether:strain', (payload) => this._teachReleaseWindow({ ...payload, actorId: this.state.playerId })));
    this._unsubs.push(bus.on('tether:whipImpact', (payload) => {
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      const towClass = towClassMassFor(player && player.data && player.data.derived);
      // Same stick as the tow gate: the thrown body's physics mass, resolved off the record's
      // targetId (the thrown mass — masslineImpacts emits it), falling back to the payload's
      // entity.mass copy when the body is already gone.
      const thrown = payload && payload.targetId != null
        ? this.state.entities && this.state.entities.get(payload.targetId)
        : null;
      const mass = ropeLoadMassT(thrown) || Number(payload && payload.mass);
      if (!(towClass > 0) || !(Number.isFinite(mass) && mass > towClass)) return;
      this._showHint('masslineThrowClass',
        'You just threw a mass your drive cannot tow — a winch kit cinches the next swing faster.',
        payload);
    }));
    this._unsubs.push(bus.on('massline:selfSling', (p) => {
      this._showHint('masslineSelfSling', firstUseLine('masslineSelfSling'), p);
    }));
    this._unsubs.push(bus.on('cargo:jettisoned', (p) => {
      // TEACH-01 — 'Dump aft to push' is the drop-kick lesson; it must be earned at cruise
      // speed. A parked dump teaches nothing about reaction mass, so it cannot spend the
      // one-per-profile line.
      const player = this.state.entities && this.state.entities.get(this.state.playerId);
      const speed = Math.hypot(
        Number(player && player.vel && player.vel.x) || 0,
        Number(player && player.vel && player.vel.z) || 0,
      );
      if (!(speed >= DROP_KICK_CRUISE_SPEED)) return;
      // FB-002: the shelf's jettisonLot listener runs after this one on the same emit — flag
      // when the kick line actually lands so one dump never speaks two lessons.
      const before = !!(this.state.player.hints && this.state.player.hints.masslineJettisonImpulse);
      this._showHint('masslineJettisonImpulse', firstUseLine('masslineJettisonImpulse'), p);
      this._dropKickJustSpoke = !before
        && !!(this.state.player.hints && this.state.player.hints.masslineJettisonImpulse);
    }));
    this._unsubs.push(bus.on('cloak:engaged', (p) => {
      this._showHint('masslineCloak', firstUseLine('masslineCloak'), p);
    }));
    this._unsubs.push(bus.on('charge:aftDropped', (p) => {
      this._showHint('bombPropulsion', firstUseLine('bombPropulsion'), p);
    }));
    // TEACH-05 — the first mass seed deploy is spoken with the warning-then-collapse rule
    // the seed lives by. Once per profile; a foreign owner's deploy never teaches it.
    this._unsubs.push(bus.on('massSeed:deployed', (p) => {
      const playerId = this.state && this.state.playerId;
      if (p && p.ownerId != null && playerId != null && p.ownerId !== playerId) return;
      this._showHint('massSeedDeploy', firstUseLine('massSeedDeploy'), p);
    }));

    // ── Verb shelf (FB-002/FB-116): every bound verb is spoken once, in the player's own
    // device vocabulary, on the moment the verb matters. The five-verb rail already teaches
    // by doing; these seven have no authored beat, so a real context fires them instead.
    // Each line is built at fire time so it names the LIVE binding — a rebind mid-career
    // can never strand the words — and player.hints keeps every line once-per-profile.
    // A trigger that lands while the staged rail owns the voice is NOT lost: it parks in
    // _shelfPending and the cadence tick re-tries until the hint actually speaks.
    this._shelfPending = null;
    this._shelfStraightS = 0;

    this._unsubs.push(bus.on('module:equipped', (p) => {
      if (!p || !this.state || p.shipId !== this.state.playerId) return;
      // cloak speaks only when the fit actually grants a shroud — teaching a verb with no
      // hardware behind it is the lie the trigger exists to prevent.
      if (fittedCloakModule(this.state)) this._speakShelfVerb('cloak');
    }));

    // First-use verbs speak on their own receipts — the player already did the thing, and the
    // line names the binding that did it.
    this._unsubs.push(bus.on('beacon:deployed', (p) => this._speakShelfVerb('deployBeacon', p)));
    this._unsubs.push(bus.on('planet:collector', (p) => {
      if (!p || p.on !== true) return; // toggling off is not the lesson
      this._speakShelfVerb('toggleSkimCollector', p);
    }));
    // The planet's bands speak the first time the player reaches them (U5): each band's
    // receipt names what the band is and the law that governs it — once per save.
    this._unsubs.push(bus.on('planet:bandFirst', (p) => this._speakBandFirst(p)));
    this._unsubs.push(bus.on('cargo:jettisoned', (p) => {
      // The drop-kick line owns an at-speed first dump; the shelf defers so the moment
      // never speaks two lessons. At rest or on later dumps the shelf names
      // the verb itself — jettisonLot stays a bound verb the player used.
      const deferredToKick = this._dropKickJustSpoke === true;
      this._dropKickJustSpoke = false;
      if (deferredToKick) return;
      this._speakShelfVerb('jettisonLot', p);
    }));

    this._lastControlMode = null;
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  // Speak one shelf verb once. When the staged rail owns the voice the moment parks in
  // _shelfPending and _tickShelfVerbs retries on the cadence tick until the hint lands —
  // a trigger suppressed by silence is deferred, never spent. Returns true when the line
  // actually fired (its player.hints stamp is set).
  _speakShelfVerb(verbId, payload) {
    const st = this.state;
    const verb = SHELF_VERBS.find((v) => v.key === verbId);
    if (!verb || !st) return false;
    const hints = st.player && st.player.hints;
    if (hints && hints[shelfHintKey(verbId)]) return false;
    if (this._tutorialRailOwnsVoice()) {
      if (!this._shelfPending) this._shelfPending = new Map();
      this._shelfPending.set(verbId, payload || null);
      return false;
    }
    const label = verbBindingLabel(st, verb.action);
    this._showHint(shelfHintKey(verbId), shelfVerbLine(verbId, label), payload);
    return !!(st.player.hints && st.player.hints[shelfHintKey(verbId)]);
  },

  // Cadence-tick the context triggers (same 0.2 s gate as the field-escape teacher):
  // travelBurn's long-straight timer, chargeThrow's first-hostile-with-a-racked-charge,
  // and any parked shelf lines retrying past the rail's voice.
  _tickShelfVerbs(dt, state) {
    if (!state || state.mode !== 'flight') { this._shelfStraightS = 0; return; }
    const playerEntity = state.entities && state.entities.get && state.entities.get(state.playerId);
    const playerTeam = playerEntity && playerEntity.team;
    const isHostile = (e) => isHostileToPlayer(e, playerTeam, state);
    if (shelfLongStraightActive(state, isHostile)) {
      this._shelfStraightS = (this._shelfStraightS || 0) + dt;
      if (this._shelfStraightS >= SHELF_LONG_STRAIGHT_S) this._speakShelfVerb('travelBurn');
    } else {
      this._shelfStraightS = 0;
    }
    if (shelfHostileChargeReady(state, isHostile)) this._speakShelfVerb('chargeThrow');
    if (this._shelfPending && this._shelfPending.size) {
      for (const [verbId, payload] of Array.from(this._shelfPending.entries())) {
        if (this._speakShelfVerb(verbId, payload)) this._shelfPending.delete(verbId);
        else if (!this._tutorialRailOwnsVoice()) this._shelfPending.delete(verbId); // spent or gated off
      }
      if (!this._shelfPending.size) this._shelfPending = null;
    }
  },

  // Show a one-time contextual hint via the toast system. The hint key corresponds to a flag in
  // U5 — one receipt per planetary band, per body, per save. The instrument shows the band
  // every frame; this is the one time the band explains itself.
  _speakBandFirst(p) {
    const st = this.state;
    if (!p || !st || p.isPlayer !== true) return false;
    const line = PLANET_BAND_FIRST_LINES[p.band];
    if (!line) return false;
    const key = `band_first_${p.siteId || 'body'}_${p.band}`;
    const hints = st.player && st.player.hints;
    if (hints && hints[key]) return false;
    this._showHint(key, line, p);
    return !!(st.player.hints && st.player.hints[key]);
  },

  // TEACH-11 — the first full-hold refusal names the bound jettison key, once per
  // profile. Later rocks stay quiet. A scoop that still accepted units is the sell
  // lesson above, not this one. No key to name (touch, unbound) leaves that lesson.
  _noteHoldGrew() {
    this._holdGrewBeforeFull = true;
    if (this._holdGrewClearQueued) return;
    this._holdGrewClearQueued = true;
    queueMicrotask(() => {
      this._holdGrewBeforeFull = false;
      this._holdGrewClearQueued = false;
    });
  },

  _onCargoFull(payload) {
    const grew = this._holdGrewBeforeFull === true;
    this._holdGrewBeforeFull = false;
    const cargo = this.state && this.state.player && this.state.player.cargo;
    if (isFullHoldRefusal(cargo, grew ? 1 : 0) && this._speakFullHoldJettison(payload)) return;
    this._showHint('firstCargoFull', firstUseLine('firstCargoFull'), payload);
  },

  _speakFullHoldJettison(payload) {
    const st = this.state;
    if (!st || !st.player) return false;
    if (st.player.hints && st.player.hints.firstFullHoldJettison) return true;
    const label = verbBindingLabel(st, 'jettisonLot');
    if (!label) return false;
    const text = /[.!?]$/.test(label)
      ? `Hold is full — jettison — ${label}`
      : `Hold is full — jettison — ${label}.`;
    this._showHint('firstFullHoldJettison', text, payload);
    return !!(st.player.hints && st.player.hints.firstFullHoldJettison);
  },

  // TEACH-13 — one hint, once per profile, on the first lock warning while a decoy
  // can still be dropped. Zero stock is the NXI-045 refusal, so it stays quiet and
  // does not spend the lesson. No key to name (touch, unbound) leaves it too.
  _onInboundMissileLock(payload) {
    if (!payload || payload.locked !== true) return;
    const st = this.state;
    if (!st || !st.player) return;
    const playerId = st.playerId;
    if (payload.targetId != null && playerId != null && payload.targetId !== playerId) return;
    if (st.player.hints && st.player.hints.firstDecoyLock) return;
    const player = st.entities && st.entities.get && st.entities.get(playerId);
    if (!player || player.alive === false) return;
    if (!decoyAnswersLock(player)) return;
    const label = verbBindingLabel(st, 'countermeasure');
    if (!label) return;
    const text = /[.!?]$/.test(label)
      ? `Missile locked — drop a decoy — ${label}`
      : `Missile locked — drop a decoy — ${label}.`;
    this._showHint('firstDecoyLock', text, payload);
  },

  // TEACH-12 — the first latch on a far heavier body teaches the brace once per profile.
  _onTetherLatchedBrace(payload) {
    if (!payload || payload.targetId == null) return;
    const st = this.state;
    if (!st || !st.player) return;
    if (st.player.hints && st.player.hints.masslineBrace) return;
    const playerId = st.playerId;
    if (payload.sourceId != null && playerId != null && payload.sourceId !== playerId) return;
    if (payload.actorId != null && playerId != null && payload.actorId !== playerId) return;
    if (payload.ownerId != null && playerId != null && payload.ownerId !== playerId) return;
    const target = st.entities && st.entities.get && st.entities.get(payload.targetId);
    const player = st.entities && st.entities.get && st.entities.get(playerId);
    if (!target || !player) return;
    if (target.id === player.id) return;
    const targetMass = ropeLoadMassT(target);
    const playerMass = ropeLoadMassT(player);
    const massRatio = Number.isFinite(payload.massRatio)
      ? payload.massRatio
      : (playerMass > 0 ? targetMass / playerMass : 0);
    if (massRatio < MASS_ANCHOR_RATIO) return;
    const label = verbBindingLabel(st, 'boost') || resolveActionLabel(st, 'boost', { empty: 'BOOST' });
    const text = label
      ? (/[.!?]$/.test(label)
        ? `Heavy body — boost and brace — ${label}`
        : `Heavy body — boost and brace — ${label}.`)
      : 'Heavy body — boost and brace.';
    this._showHint('masslineBrace', text, { ...payload, entityId: payload.targetId });
  },

  // state.player.hints. If the flag is already true (hint was shown before, even in a prior save),
  // this is a no-op. Respects the tutorialHints setting.
  _showHint(key, text, payload, { fromQueue = false, atBerth = false } = {}) {
    const st = this.state;
    if (isRacingCorridorSession(st)) return;
    if (st.run?.kind === 'survival' && st.run.phase !== 'inactive') return;
    if (st.settings && st.settings.gameplay && st.settings.gameplay.tutorialHints === false) return;
    if (!st.player.hints) st.player.hints = {};
    if (st.player.hints[key]) return;
    const now = Number.isFinite(st.simTime) ? st.simTime : 0;
    // The staged rail owns the voice first; after that, one contextual hint owns the HUD
    // for its full display window. Preserve FIFO order so same-tick event bursts cannot
    // mark several hints seen while the HUD only has room to show the last one.
    if (!fromQueue && (this._tutorialRailOwnsVoice()
      || (!atBerth && ((this._deferredHints && this._deferredHints.size > 0)
        || now < this._firstUseHintUntilS)))) {
      if (!this._deferredHints) this._deferredHints = new Map();
      if (this._deferredHints.size < 12 && !this._deferredHints.has(key)) {
        this._deferredHints.set(key, { text, payload, queuedAtS: now, dockEpoch: this._dockEpoch || 0 });
      }
      return;
    }
    st.player.hints[key] = true;
    const entityId = resolveFirstUseEntityId(st, payload || {});
    this.bus.emit('hud:firstUse', { verbId: key, text, entityId });
    this._firstUseHintUntilS = now + FIRST_USE_HINT_DISPLAY_S;
  },

  // Drain the deferred contextual hints the staged rail muted. Runs on the same 0.2 s
  // cadence the shelf pending queue uses; each key replays through _showHint so the
  // ordinary gates (settings, venue, once-per-profile) still apply at speak time.
  _drainHintQueue() {
    const queue = this._deferredHints;
    if (!queue || !queue.size || this._tutorialRailOwnsVoice()) return;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    if (now < this._firstUseHintUntilS) return;
    while (queue.size) {
      const [key, rec] = queue.entries().next().value;
      queue.delete(key);
      if (queue.size === 0) this._deferredHints = null;
      // A tip held past its moment is history, not help (a burst of stale tips used to drain at the
      // first dock). Drop it unseen, so it speaks the next time its situation comes round.
      if (Number.isFinite(rec.queuedAtS) && now - rec.queuedAtS > FIRST_USE_HINT_STALE_S) continue;
      // Sim time stands still at a berth, so age alone cannot see a dock or an undock: a station tip
      // ("Pick a service above") used to speak in open space after undocking, and a flight tip held
      // over a dock spoke on the way out. Either side of a berth is a different moment; drop it.
      if ((rec.dockEpoch || 0) !== (this._dockEpoch || 0)) continue;
      // Seen keys and hints whose settings/venue gate changed while queued are skipped;
      // the first hint that can speak claims the HUD window and leaves the tail queued.
      const before = this._firstUseHintUntilS;
      this._showHint(key, rec.text, rec.payload, { fromQueue: true });
      if (this._firstUseHintUntilS !== before) return;
    }
  },

  // The Tumbler skill cue: the first player-credited kill made by a hull the Tumbler knocked
  // loose (its impactor carries the tumbler_gravity_bolt provenance, or the kill receipt's
  // impact link names that tag for a ship collision) speaks one line, once per save. This is
  // spoken on the hud:firstUse path directly — not through _showHint, whose survival gate
  // would swallow it in the Swarm run where the gun is dealt — but through the same once-only
  // player.hints store, so the line can never repeat or double-speak a rail hint.
  _onTumblerFlungKill(payload) {
    const st = this.state;
    if (!st || !payload || st.playerId == null) return;
    if (payload.killerId !== st.playerId && payload.attackerId !== st.playerId) return;
    if (isRacingCorridorSession(st)) return;
    if (st.settings && st.settings.gameplay && st.settings.gameplay.tutorialHints === false) return;
    let tumbler = false;
    const link = payload.presentation && payload.presentation.impactLink;
    if (link && link.tag === TUMBLER_IMPULSE_TAG && link.actorId === st.playerId
      && payload.presentation.cause === 'ship_collision') {
      tumbler = true;
    }
    if (!tumbler && payload.impactorId != null && st.entities
      && typeof st.entities.get === 'function') {
      const impactor = st.entities.get(payload.impactorId);
      // The lesson is about a flung HULL: a Tumbler-kicked rock that kills must not spend
      // it. The striker must be a ship or drone, and when the kill receipt carries the
      // impactor's generation it must still name the body now holding that id (ids recycle).
      const sameOccupant = payload.impactorGeneration == null
        || occupantGenerationOf(impactor) === payload.impactorGeneration;
      if (impactor && (impactor.type === 'ship' || impactor.type === 'drone') && sameOccupant) {
        const tick = Number.isFinite(st.tick) ? st.tick : 0;
        const rec = readRecentImpulseProvenance(impactor, tick);
        tumbler = !!(rec && rec.tag === TUMBLER_IMPULSE_TAG && rec.actorId === st.playerId);
      }
    }
    if (!tumbler) return;
    if (!st.player) st.player = {};
    if (!st.player.hints) st.player.hints = {};
    if (st.player.hints[TUMBLER_FLUNG_KILL_HINT_KEY]) return;
    st.player.hints[TUMBLER_FLUNG_KILL_HINT_KEY] = true;
    this.bus.emit('hud:firstUse', {
      verbId: TUMBLER_FLUNG_KILL_HINT_KEY,
      text: TUMBLER_FLUNG_KILL_LINE,
      entityId: payload.impactorId ?? payload.id ?? null,
    });
  },

  // Leaving the B5 berth without taking a job is a choice too: the player flies their own plan.
  // The rail retires instead of pinning "Pick the work that fits" over open space; the offers
  // stay on the board as ordinary rows, and any owed fit-felt line speaks at this undock.
  _onUndockedFromChoice() {
    const ob = this.state && this.state.onboarding;
    const beat = ob && ob.active && !ob.finished && BEATS[ob.currentBeat];
    if (!beat) return;
    // Leaving inside the silence gap (B4 done at the berth, B5 not yet entered) is the same
    // decline: never let the choice beat open in flight with nothing to pick from.
    const nextBeat = BEATS[ob.currentBeat + 1];
    const choicePending = beat.key === 'dock' && ob.beatDoneAt && ob.beatDoneAt.dock != null
      && (!nextBeat || nextBeat.key === 'ticket');
    if (beat.key !== 'ticket' && !choicePending) return;
    this._finish();
  },

  _tutorialRailOwnsVoice() {
    const ob = this.state && this.state.onboarding;
    return !!(ob && ob.active && !ob.finished);
  },

  // SFQ-B064: re-derived at every undock from what is actually fitted and what has not yet been
  // felt, so a save/load mid-dock loses nothing. The most verb-changing unspent fit speaks; the
  // rest wait for later undocks. A line the tutorial rail deferred is owed and drains the moment
  // the rail releases the voice (see _tickFitFelt).
  _maybeSpeakFitFelt() {
    const st = this.state;
    const player = st && st.player;
    if (!player) return false;
    const owned = player.ownedShips && player.ownedShips[player.activeShipIndex || 0];
    const defId = typeof owned === 'string' ? owned : owned && owned.defId;
    const fittings = (owned && typeof owned === 'object' && owned.fittings) || [];
    if (!defId || !fittings.length) { this._fitFeltOwed = false; return false; }
    const defs = fittings
      .map((id) => (id ? FIT_FEEL_DEFS.get(id) : null))
      .filter(Boolean);
    const pick = pickFitFelt(defs, getDerivedStats(defId, fittings, player), player.hints);
    if (!pick) { this._fitFeltOwed = false; return false; }
    if (this._tutorialRailOwnsVoice()) { this._fitFeltOwed = true; return false; }
    const key = (action, empty) => resolveActionLabel(st, action, { empty });
    this._showHint(pick.hintKey, pick.row.line(key, pick.def), { shipId: st.playerId });
    this._fitFeltOwed = false;
    return !!(player.hints && player.hints[pick.hintKey]);
  },

  _tickFitFelt(state) {
    if (!this._fitFeltOwed || !state || state.mode !== 'flight') return;
    if (state.ui && state.ui.docked) return;
    if (this._tutorialRailOwnsVoice()) return;
    this._maybeSpeakFitFelt();
  },

  // SR-01 earned rack pointer. A berth event — a sale, a docked payout, or an arrival after
  // the rail — that leaves the pilot able to afford a verb-changing module on THIS station's
  // rack earns one line naming it. The pointer is earned, not scripted: the candidate must be
  // a real hull-compatible offer actually in reach under the same gates the purchase row
  // applies, unowned, and verb-changing, and the line spends itself once per profile.
  _fitOfferCandidate(stationId) {
    const st = this.state;
    const player = st && st.player;
    if (!stationId || !player) return null;
    const owned = Array.isArray(player.ownedShips) ? player.ownedShips[player.activeShipIndex || 0] : null;
    const shipDefId = typeof owned === 'string' ? owned : owned && owned.defId;
    const shipDef = SHIP_BY_ID.get(shipDefId);
    if (!shipDef) return null;
    const fittings = (owned && typeof owned === 'object' && Array.isArray(owned.fittings)) ? owned.fittings : [];
    const held = new Set();
    for (const hull of player.ownedShips || []) {
      for (const id of hull && typeof hull === 'object' && Array.isArray(hull.fittings) ? hull.fittings : []) if (id) held.add(id);
    }
    for (const item of player.moduleInventory || []) {
      const invId = item && typeof item === 'object' ? item.defId : item;
      if (invId) held.add(invId);
    }
    // Kessler's first payment is on its way to this hull: never send the pilot to buy it first.
    if (!(st.story?.beatIndex > 0)) held.add(storyPartRows(STORY_PARTS.kessler, shipDefId)[0].defId);
    const slots = buildSlotList(shipDef);
    const ships = this.registry && this.registry.get && this.registry.get('ships');
    const credits = Number.isFinite(player.credits) ? Math.max(0, player.credits) : 0;
    let best = null;
    for (const def of FIT_FEEL_DEFS.values()) {
      if (held.has(def.id)) continue;
      const offer = stationShopOffer(def, stationId);
      if (!offer) continue;
      // Same gates describeOutfittingPurchase applies: standing lock, research/offer unlock,
      // a slot this hull can take, and the real offer price against real credits.
      if (def.exclusivity && !exclusivityRepMet(def.exclusivity, st.factions)) continue;
      if (ships && typeof ships.isUnlocked === 'function' && !ships.isUnlocked(def)) continue;
      if (!slots.some((slot, slotIndex) => {
        if (!fits(slot, def)) return false;
        if (ships && typeof ships.moduleFitBlocker === 'function') {
          return !ships.moduleFitBlocker({ shipIndex: player.activeShipIndex || 0, slotIndex, def });
        }
        if (findMasslineHeadConflict(fittings, slotIndex, def)) return false;
        const prospective = fittings.slice(); prospective[slotIndex] = def.id;
        return !outfitBudgetBlocker(shipDef, prospective);
      })) continue;
      if (credits < offer.price) continue;
      // The swing drive extends the latch the tutorial already taught, so it leads; the
      // cheapest remaining verb-fit is the honest tiebreak.
      const rank = [def.mods && def.mods.swingDrive ? 0 : 1, offer.price];
      if (!best || rank[0] < best.rank[0] || (rank[0] === best.rank[0] && rank[1] < best.rank[1])) {
        best = { def, rank };
      }
    }
    return best && best.def;
  },

  _maybeSpeakFitOffer(stationId) {
    const st = this.state;
    const player = st && st.player;
    const ob = st && st.onboarding;
    if (!player) return '';
    const berth = st.ui && st.ui.dockedStationId;
    if (!berth || (stationId != null && stationId !== berth)) return '';
    if (!(st.ui.docked === true || st.mode === 'station')) return '';
    if (!ob || (!ob.active && !ob.finished)) return '';
    // The voice cannot speak in these modes — spending the flag first would eat the pointer
    // without ever showing it (same gates _showHint applies).
    if (st.settings && st.settings.gameplay && st.settings.gameplay.tutorialHints === false) return '';
    if (isRacingCorridorSession(st)) return '';
    if (st.physicsVenueSession || st.physicsVenue?.active) return '';
    if (st.run?.kind === 'survival' && st.run.phase !== 'inactive') return '';
    if (player.hints && player.hints.fitOffer) return '';
    // Somebody else has the floor for the whole of this visit. The pointer keeps for the next.
    if (['haul', 'claim'].includes(dockVoiceNow(st))) return '';
    const def = this._fitOfferCandidate(berth);
    if (!def) return '';
    if (!player.hints) player.hints = {};
    player.hints.fitOffer = true;
    // X-03: remember WHICH module the voice named so the yard row can wear its chip;
    // module:purchased clears the key, the boolean stays the once-ever flag.
    player.hints.fitOfferDefId = def.id;
    // The earned line supersedes B5's generic board followup whichever berth event spoke it
    // (a contract payout's grantCredits fires inside the same sale, before tradeCompleted
    // reaches this system).
    if (ob.firedFollowups) ob.firedFollowups['ticket:sold'] = true;
    const line = `Your credits cover the yard's ${def.name}.`;
    if (this._tutorialRailOwnsVoice()) ob.beatAction = line;
    this._sayTutorial(line);
    return line;
  },


  _begin(payload) {
    const flownBefore = this._pendingFlownBefore === true; this._pendingFlownBefore = false;
    const st = this.state;
    this._resumeMainTutorial = false;
    this._awaitingRestoredBerthContract = false;
    this._autoFireWasOn = null;
    this._combatStickHintOwed = false;
    // Temporary physics challenges share New Game, but own their actors and instructions.
    if (st.physicsVenueSession === true) {
      this._teardown({ removeActors: false });
      st.onboarding = { active: false, finished: false };
      return;
    }
    this._dockControlInRange = false;
    this._fitFeltOwed = false;
    this._gateControlInRange = false;
    this._lastControlMode = null;
    this._latchDenialStreak = 0;
    this._shelfPending = null;
    this._shelfStraightS = 0;
    this._deferredHints = null;
    this._firstUseHintUntilS = -Infinity;
    if (st.physicsVenueSession || isRacingCorridorSession(st) || payload?.crucibleLaunch === true
      || (st.run?.kind === 'survival' && st.run.phase !== 'inactive')) {
      // The fresh world may already have reused the old tutorial actor IDs.
      this._teardown({ removeActors: false });
      st.onboarding = { active: false, finished: false };
      return;
    }
    const hintsOn = !st.settings || !st.settings.gameplay || st.settings.gameplay.tutorialHints !== false;
    // First-hour pacing state (spec2/03). currentBeat is the beat the player is ON (its line has
    // fired); pendingBeat is the next one waiting for the silence gate. beatDoneAtS timestamps each
    // beat's DONE so the ≥SILENCE_S gate can enforce the one-verb cadence.
    st.onboarding = {
      pace: null,
      active: hintsOn, finished: false,
      currentBeat: -1,            // no beat's text has fired yet
      beatDoneAt: {},             // { beatKey: simTimeS }
      firedFollowups: {},         // { beatKey:eventName: true } — followup barks fire once
      oreCollected: 0,            // B2 progress
      trainingOre: 0,
      tetherReeled: false,
      tetherSectorId: null,
      tetherBreaks: 0,
      beatAction: '',
      firstLatchDone: false,
      firstLatchAt: null,
      rangePromptActive: false,
      rangePrompt: null,
      pointedAtRange: false,
      rangeOpened: false,
      rangeOpenedAt: null,
      rangeOpenedFromPrompt: false,
      rangeOpenedFromPromptAt: null,
      rangeFunnel: null,
      rangePromptRungId: null,
      // Row 546: one situation per power inside the first ten minutes. Plain JSON so a save in
      // the window resumes the ladder instead of replaying it.
      powerSit: normalizePowerSit(null),
      startedAt: st.simTime || 0,
    };
    const profile = applyFirstHourDefaults('profile', readProfileSettings());
    const completedFirstHour = profile.completedFirstHour === true;
    const verbs = loadCrucibleMeta().verbsDone;
    // Thesis-first tableau state (raid). Only staged on the default route — see
    // _beginOpeningCast for the scenario-payload carve-out the 47-A slice harness
    // depends on.
    st.onboarding.raid = null;
    // A fresh new game starts in tutorial mode (not story mode).
    this._storyMode = false;
    this._lastTextAtS = -Infinity;
    if (completedFirstHour) {
      if (st.settings) st.settings.completedFirstHour = true;
      this._releasePreparedCast();
      this._finish();
      return;
    }
    if (!hintsOn) {
      // Player opted out of the tutorial entirely — still give them the story objective tracker so
      // they're never without a "what now" (P2-14).
      this._releasePreparedCast();
      this._beginStoryMode();
      return;
    }
    // The opening tableau stages on the default route only: harness boots that name a scenario
    // slice (47a sim, lab scenarios) keep their own cast and their golden snapshots.
    if (!payload || payload.scenario == null) {
      st.onboarding.pace = freshPaceState({ flownBefore });
      // A Swarm pilot who can rope but has not thrown yet skips the rock, not the raider: that beat
      // needs the same cast on the glass.
      if (verbs.rope >= 3 && verbs.throw >= 3) this._releasePreparedCast();
      else this._beginOpeningCast();
      if (verbs.rope >= 3) {
        st.onboarding.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope');
        st.onboarding.beatDoneAt.rope = (st.simTime || 0) - SILENCE_S;
      }
      if (verbs.throw >= 3) st.onboarding.beatDoneAt.raider = (st.simTime || 0) - SILENCE_S;
      // DEMO-ADV-2 (item 1): the first instruction is on the glass before the first simulated
      // frame. missions installs and tracks the 47-A cold-start contract on this same event (it
      // inits before onboarding), so for the ~1.2 s until the rail's first update tick the tracker
      // and the minimap showed the contract objective before the rope lesson took the slot. The
      // beat itself still starts on the ordinary tick; only the objective slot is seated here.
      if (!(verbs.rope >= 3)) this._seatOpeningObjective();
    }
    else this._releasePreparedCast();
    // No intro modal (spec2/03 B0: "no modal"). The B0 line fires on the first update tick after the
    // 4 s silence gate (no predecessor → fires immediately).
    this._refreshBeatPanel();
  },

  // Seat the opening's first instruction on the glass now, without advancing the rail: the beat
  // line, its lesson body and its objective are the same ones the first update tick produces, so
  // the tick's write is a no-op. Nothing here speaks, stamps progress or moves currentBeat — the
  // rail owns all three.
  //
  // Scenario slices never reach here: `_begin` stages the opening cast only when the boot
  // payload names no scenario, and the cast gate below is the same fact read from state.
  _seatOpeningObjective() {
    const st = this.state;
    const ob = st && st.onboarding;
    if (!ob || !ob.active || ob.finished || !st.nav || ob.currentBeat >= 0) return false;
    if (!ob.openingCast) return false;
    // A scenario slice owns its own cast and its own nav (the 47-A sim, the labs): its authored
    // beats are the instruction, so no seat. Two facts matter, and the first version of this seat
    // got both wrong in production:
    //
    //  • `helpers.scenarioContract` is the 47-A contract DOCUMENT every boot loads (main.js), not a
    //    signal that this run is a slice — it is present on an ordinary New Game too. It cannot be
    //    the guard.
    //  • `state.scenario.active` is an OBJECT (id, hash, beat window) written by scenarioRuntime's
    //    first flight tick, not a boolean — truthiness is true on every production run. The slice
    //    signal is the boot payload, which is what `_begin` already reads to decide whether the
    //    rescue rail stages at all.
    //
    // So: no seat only when the rail itself did not start, which is exactly what the rescue gate
    // above and the boot payload already express. (`_begin` calls this only when the boot payload
    // names no scenario slice, so the slice case never reaches here.)
    const beat = BEATS[0];
    if (!beat) return false;
    if (beat.key === 'rope') {
      // Adopts the staged tableau's loose rock as the lesson body — the first instruction's
      // mark — and names the same verb line _enterBeat will name on the first tick.
      if (!ob.beatAction) ob.beatAction = taughtVerbLine(st, beat.key, beat.line);
      this._spawnDerelict();
      const body = this._liveTrainingDerelict();
      if (!body || !body.pos) return false;
      st.nav.waypoint = buildOnboardingObjectiveWaypoint({ ...beat, line: ob.beatAction }, {
        pos: body.pos,
        label: practiceRock(this, body) ? 'Loose rock' : 'Derelict',
      });
      return true;
    }
    this._setObjectiveWaypoint(true);
    return true;
  },

  // Enter story-mode (the persistent objective tracker) without the tutorial. Used by save:loaded
  // (returning pilots) and by players who skipped/disabled tutorial hints. Respects the tutorialHints
  // setting — a pilot who turned hints off still gets the tracker ONLY if they haven't also disabled
  // story cues; for simplicity we always show the story tracker (it's the objective, not a hint).
  _beginStoryMode() {
    this._storyMode = true;
    this._storySig = '';
    this._retireTutorialPanel();
    this._refreshStory();
  },

  // INF-070: Continue restores the pilot's intention. One dismissible flight-log recap
  // of restored state — active objective, current sector, one unresolved risk — on the
  // existing comms surface. Reads only (never a reward), fires once per load, leaves
  // controls untouched: no modal, no mode change.
  _speakContinueRecap(payload) {
    try {
      if (payload && (payload.scenario || payload.harness)) return; // harness boots own their cast
      const recap = continueRecap(this.state);
      if (!recap) return;
      const lines = [];
      if (recap.objective) lines.push(`Objective: ${recap.objective}`);
      if (recap.location) lines.push(`Position: ${recap.location}`);
      if (recap.risk) lines.push(`Risk: ${recap.risk}`);
      if (!lines.length) return;
      this.bus.emit('comms:popup', {
        sender: 'Flight Log',
        text: `Welcome back. ${lines.join(' ')}`,
        category: 'personal',
        ttl: 10,
      });
    } catch (_) { /* never let onboarding break the bus */ }
  },

  // ── Save/load (FB-114) ─────────────────────────────────────────────────────
  // The first-hour rail is durable run state: a save written mid-rail resumes at the
  // saved beat instead of stranding a pilot who was never taught the bound verbs.
  // Staged props are transient entities (flags.persistent unset) and never serialize,
  // so the record carries beat progress only — resume re-stages whatever the current
  // beat needs next to the restored player.

  serialize() {
    const ob = this.state && this.state.onboarding;
    if (!ob || typeof ob !== 'object') return null;
    const mainRailActive = (ob.active === true || this._awaitingRestoredBerthContract) && ob.finished !== true;
    // A finished or never-started first hour carries nothing durable; writing it would
    // risk a mature save re-firing the tutorial on load. The retired rescue record
    // is never written again (deserialize maps old saves onto these beats).
    if (!mainRailActive) return null;
    return {
      version: 2,
      mainRailActive,
      active: ob.active === true,
      finished: ob.finished === true,
      currentBeatKey: BEATS[ob.currentBeat]?.key ?? null,
      beatDoneAt: plainClone(ob.beatDoneAt),
      starterStep: typeof ob.starterStep === 'string' ? ob.starterStep : null,
      firedFollowups: plainClone(ob.firedFollowups),
      oreCollected: ob.oreCollected | 0,
      trainingOre: ob.trainingOre | 0,
      tetherReeled: ob.tetherReeled === true,
      // The staged tableau's entities never serialize, but whether the pocket
      // was staged must survive: a save after the rope DONE (before the
      // raider beat opened) resumes into _enterRaidBeat, which reads this
      // flag to decide between staging the raid cast and the scenario skip.
      castStaged: ob.castStaged === true,
      tetherSectorId: typeof ob.tetherSectorId === 'string' ? ob.tetherSectorId : null,
      tetherBreaks: ob.tetherBreaks | 0,
      sampleLed: ob.sampleLed === true,
      beatAction: typeof ob.beatAction === 'string' ? ob.beatAction : '',
      raid: ob.raid && typeof ob.raid === 'object' ? railRecord(ob.raid) : null,
      storeSentence: ob.storeSentence ? plainClone(ob.storeSentence) : null,
      pace: ob.pace ? normalizePaceState(ob.pace) : null,
      powerSit: ob.powerSit ? normalizePowerSit(ob.powerSit) : null,
      choiceStationId: typeof ob.choiceStationId === 'string' ? ob.choiceStationId : null,
      choiceOfferIds: Array.isArray(ob.choiceOfferIds) ? ob.choiceOfferIds.slice() : null,
      recommendedMissionId: ob.recommendedMissionId != null ? ob.recommendedMissionId : null,
      // A job taken mid-rail waits here and is handed over by _finish(); older saves simply lack it.
      deferredMissionId: ob.deferredMissionId != null ? ob.deferredMissionId : null,
    };
  },

  deserialize(d) {
    const st = this.state;
    if (!st) return;
    this._resumeMainTutorial = !!(d && d.mainRailActive === true && d.finished !== true);
    const ob = st.onboarding && typeof st.onboarding === 'object' ? st.onboarding : {};
    if (!d || typeof d !== 'object') {
      // Pre-rail saves carry no slice: reset to the pre-begin baseline so a live
      // session's rail cannot bleed into the loaded game.
      st.onboarding = { active: false, finished: false };
      return;
    }
    ob.active = d.active === true;
    ob.finished = d.finished === true;
    const rawBeatKey = d.version >= 2 ? d.currentBeatKey : V1_BEAT_KEYS[d.currentBeat];
    // Older builds named ten or more beats; every one of them lands on a beat this table has.
    const savedBeatKey = LEGACY_BEAT_KEYS[rawBeatKey] || rawBeatKey;
    ob.currentBeat = BEATS.findIndex((beat) => beat.key === savedBeatKey);
    ob.beatDoneAt = {};
    for (const [key, at] of Object.entries(plainClone(d.beatDoneAt) || {})) {
      const mapped = LEGACY_DONE_KEYS[key] || (BEAT_IDS.includes(key) ? key : null);
      if (mapped && ob.beatDoneAt[mapped] == null) ob.beatDoneAt[mapped] = at;
    }
    // Old saves that recorded a completed ticket predate the profile flag.
    if (ob.beatDoneAt.ticket != null) this._completeFirstHourProfile();
    // A save from the berth-first build (2026-11-21) can stand on the dock with the rope never
    // thrown. The rope comes first and the swing it starts gates the rest of the rail, so that
    // save resumes on the rope.
    const savedBerthBeforeRope = BEATS[ob.currentBeat]?.key === 'dock' && ob.beatDoneAt.rope == null;
    if (savedBerthBeforeRope) ob.currentBeat = BEATS.findIndex((beat) => beat.key === 'rope');
    if (typeof d.starterStep === 'string') ob.starterStep = d.starterStep; else delete ob.starterStep;
    ob.firedFollowups = plainClone(d.firedFollowups) || {};
    ob.oreCollected = d.oreCollected | 0;
    ob.trainingOre = d.trainingOre | 0;
    ob.tetherReeled = d.tetherReeled === true;
    ob.sampleLed = d.sampleLed === true;
    delete ob.rockMoveAt;
    ob.castStaged = d.castStaged === true;
    // Older ordinary saves did not retain the first-pull site; that opening began in Helios.
    ob.tetherSectorId = typeof d.tetherSectorId === 'string' ? d.tetherSectorId
      : (d.tetherSectorId === undefined && BEATS[ob.currentBeat]?.key === 'rope' && st.world?.currentSectorId
        ? 'sector_helios_prime' : null);
    ob.tetherBreaks = d.tetherBreaks | 0;
    ob.beatAction = savedBerthBeforeRope ? '' : (typeof d.beatAction === 'string' ? d.beatAction : '');
    ob.pace = normalizePaceState(d.pace);
    ob.powerSit = normalizePowerSit(d.powerSit);
    if (d.storeSentence) ob.storeSentence = plainClone(d.storeSentence); else delete ob.storeSentence;
    // B5's berth and offers survive a docked save, so the board keeps its choice framing.
    if (typeof d.choiceStationId === 'string') ob.choiceStationId = d.choiceStationId; else delete ob.choiceStationId;
    if (Array.isArray(d.choiceOfferIds)) ob.choiceOfferIds = d.choiceOfferIds.slice(); else delete ob.choiceOfferIds;
    if (d.recommendedMissionId != null) ob.recommendedMissionId = d.recommendedMissionId; else delete ob.recommendedMissionId;
    // The retired flight lessons resume in space. A legacy berth stamp alone never
    // means that the pilot is standing at the board or has seen its ticket.
    if (rawBeatKey !== savedBeatKey && (savedBeatKey === 'dock' || savedBeatKey === 'ticket')) {
      ob.beatAction = '';
      const { boards, active, starterJobStep } = st.missions || {};
      const starterOnBoard = boards?.station_helios?.slots?.some((offer) => offer?.source === 'starterJob');
      const starterTaken = active?.some((job) => job?.source === 'starterJob')
        || Object.values(starterJobStep || {}).some((step) => step > 0);
      if (savedBeatKey === 'ticket' || d.starterStep === STARTER_TICKET_OFFERED
        || ob.choiceOfferIds?.length > 0 || ob.beatDoneAt.ticket != null || starterOnBoard || starterTaken) {
        ob.currentBeat = FREE_BEAT_INDEX;
      } else {
        delete ob.beatDoneAt.dock;
        delete ob.recommendedMissionId;
      }
    }
    ob.deferredMissionId = d.deferredMissionId != null ? d.deferredMissionId : null;
    // FND-PLAY-ONE-OPENER save mapping: a record from the retired second rail
    // resumes at the beat its situation folded into, reopened. Saves past the
    // opening (rescue completed, or no rescue record) are untouched.
    delete ob.rescue;
    delete ob.openingCast;
    const rescueBeatKey = rescueSaveCurrentBeat(d);
    const mappedBeatKey = rescueBeatKey ? RESCUE_SAVE_BEAT_MAP[rescueBeatKey] : null;
    if (mappedBeatKey) {
      ob.currentBeat = BEATS.findIndex((beat) => beat.key === mappedBeatKey);
      if (ob.currentBeat >= 0) {
        delete ob.beatDoneAt[mappedBeatKey];
        ob.beatAction = '';
        ob.tetherReeled = false;
        // A pre-fold 'shove' save resumes at the raider beat with no raid
        // record to restage from: the pocket was staged for that pilot, so
        // the raider beat stages its cast instead of silently skipping.
        if (mappedBeatKey === 'raider') ob.castStaged = true;
      }
    }
    ob.raid = railRecord(d.raid);
    // The missing-three rail is gone: a save parked on one of its verbs must not keep that
    // verb's line or its Range pointer. The record itself is not carried forward.
    if (d.missingThree && d.missingThree.current) {
      ob.beatAction = '';
      ob.rangePromptActive = false;
      ob.pointedAtRange = false;
      ob.rangePrompt = null;
      ob.rangePromptRungId = null;
    }
    st.onboarding = ob;
  },

  _resumeAtCompletedBerth() {
    const st = this.state;
    const ob = st.onboarding;
    if (!this._resumeMainTutorial || st.settings?.gameplay?.tutorialHints === false || st.ui?.docked
      || BEATS[ob?.currentBeat]?.key !== 'dock' || ob.beatDoneAt?.dock == null) return false;
    // An already-started exercise keeps its saved verb and restages normally.
    const { raid, powerSit } = ob;
    if ((raid && ob.beatDoneAt.raider == null)
      || powerSit?.active) return false;
    const missions = this.registry?.get('missions');
    const offer = missions?.pendingAlloyRunOffer?.();
    if (!offer || ob.choiceStationId !== offer.stationId) return false;
    // Continue starts in flight without an undock event. Keep the completed berth
    // checkpoint until real work is accepted and let the story own the board marker.
    this._resumeMainTutorial = false;
    this._awaitingRestoredBerthContract = true;
    this._beginStoryMode();
    missions.releaseOnboardingNavigation();
    return true;
  },

  // Re-enter an unfinished rail after save:loaded tore the live tutorial down.
  // Every incomplete piece restages fresh beside the restored pilot (cast ids
  // never serialize): the opening tableau for the rope beat, the raid cast
  // for the raider beat. What the pilot hears afterwards is the saved
  // main-beat line — there is no second rail to outrank it.
  _resumeSavedRail() {
    const st = this.state;
    const ob = st && st.onboarding;
    // save:loaded runs this AFTER _teardown(), which clears ob.active and the
    // raid/claimed active flags — the resume gate is the rail records' completion
    // state, not flags the teardown just rewrote.
    if (!ob || ob.finished === true) return false;
    if (st.settings?.gameplay?.tutorialHints === false) {
      this._resumeMainTutorial = false;
      return false;
    }
    const ticketInFlight = ob.currentBeat === TICKET_BEAT_INDEX && !st.ui?.docked;
    if (this._resumeMainTutorial && (ob.currentBeat === FREE_BEAT_INDEX || ticketInFlight)) {
      this._resumeMainTutorial = false;
      this._finish();
      return true;
    }
    let resumed = false;
    // A saved latch is dead state: the tether itself never survives a restore,
    // so the rope beat's reel progress rewinds with the restaged cast. The
    // tableau restages only while its beat is still owed.
    const resumeBeatKey = BEATS[ob.currentBeat]?.key;
    const ropeOwed = resumeBeatKey === 'rope' && ob.beatDoneAt.rope == null;
    // A save taken after the rope DONE but before the raider beat opened (or
    // parked on the raider beat) lost its staged tableau entities on load:
    // restage the pocket beside the restored pilot so the raider beat that
    // opens next stages the Claim Jumper instead of silently skipping.
    const castOwed = ob.castStaged === true && !ob.openingCast
      && (resumeBeatKey === 'rope'
        || (resumeBeatKey === 'raider' && ob.beatDoneAt.raider == null));
    // Loaded away from the lesson's sector: nothing is staged here, it waits for the return home.
    const ropeAway = ropeOwed && !tetherLessonIsLocal(st, this);
    if ((ropeOwed || castOwed) && !ropeAway) {
      ob.active = true;
      if (ropeOwed) ob.tetherReeled = false;
      // Saved cast rows are adopted in place; only an older save without them restages.
      if (!this._adoptRestoredOpeningCast()) this._spawnOpeningCast();
      resumed = true;
    }
    const raid = ob.raid;
    let raidRestaged = false;
    if (raid && ob.beatDoneAt.raider == null) {
      ob.active = true;
      raid.active = true;
      if (!this._adoptRestoredRaidCast()) this._spawnRaidCast({ wing: 'keep' });
      raidRestaged = true;
      resumed = true;
    }
    // Side rails can finish while flight, mining or the first berth is still being taught.
    // save:loaded has cleared active; the saved marker retains the main rail's ownership.
    let speakMainBeat = false;
    if (this._resumeMainTutorial) {
      this._resumeMainTutorial = false;
      ob.active = true;
      this._storyMode = false;
      const beat = BEATS[ob.currentBeat];
      if (beat && ob.beatDoneAt[beat.key] == null) {
        // Raider stages through their restored records above; _enterBeat would
        // rebuild (and reset) the record the restore just preserved.
        const subrailStaged = beat.key === 'raider' && raidRestaged;
        const tetherAway = beat.key === 'rope' && !tetherLessonIsLocal(this.state, this);
        if (!subrailStaged && !tetherAway) {
          // The restaged derelict is a fresh body — a saved reel flag described a
          // wreck the restore could not keep, so the lesson asks for the reel again.
          if (beat.key === 'rope') ob.tetherReeled = false;
          this._enterBeat(beat);
        }
        if (!ob.beatAction) ob.beatAction = taughtVerbLine(this.state, beat.key, beat.line);
        speakMainBeat = !tetherAway;
      } else {
        // The completed beat advances on the normal cadence without replaying its setup.
        this._lastTextAtS = -Infinity;
      }
      resumed = true;
    }
    if (!resumed) return false;
    const ticket = trackedOpeningTicket(st);
    if (ticket) {
      this.registry?.get?.('missions')?.releaseOnboardingNavigation?.(ticket.id);
    } else if (speakMainBeat && ob.beatAction) {
      this._sayTutorial(ob.beatAction);
    }
    this._refreshBeatPanel();
    return true;
  },

  _retireTutorialPanel() {
    if (this._panel) this._panel.remove();
    this._panel = null;
    this._bodyEl = null;
    this._titleEl = null;
    this._countEl = null;
    this._stepsEl = null;
    this._progressEl = null;
    this._rangePromptEl = null;
    this._flavorEl = null;
    this._kickerLabelEl = null;
  },

  _teardown({ removeActors = true } = {}) {
    this._awaitingRestoredBerthContract = false;
    this._deferredHints = null;
    this._firstUseHintUntilS = -Infinity;
    const prepared = this._preparedCast;
    this._preparedCast = null;
    if (prepared && removeActors) this._discardPreparedCast(prepared);
    const ob = this.state.onboarding; if (ob) ob.active = false;
    if (removeActors) {
      this._removeTrainingActors();
      this._removeOpeningCast();
      this._removeRaidActors();
      // Props only — the record keeps its active slot: save:loaded restores powerSit
      // BEFORE this teardown, and the ghost check in _tickPowerSituations requeues a
      // prop-less setup for the next window (the Continue path must re-stage, not skip).
      this._despawnPowerSituation(null);
    }
    // Prop ids are session-local: even an actor-preserving teardown (a world swap whose
    // fresh ids may already collide) must forget them so the situation requeues cleanly.
    this._powerSitIds = null;
    if (ob && ob.raid) ob.raid.active = false;
    this._derelictId = null;
    this._derelictBody = this._derelictGeneration = null;
    this._latchDenialStreak = 0;
    if (this._panel) { this._panel.remove(); this._panel = null; }
    this._bodyEl = null;
    this._titleEl = null;
    this._countEl = null;
    this._stepsEl = null;
    this._progressEl = null;
    this._rangePromptEl = null;
    this._flavorEl = null;
    this._kickerLabelEl = null;
    this._clearObjectiveWaypoint();
    this._storyMode = false;
    this._storySig = '';
  },

  // ── The single tutorial-voice chokepoint (spec2/03 §5.2 one-voice audit) ──────────────────
  // EVERY first-hour tutorial line passes through here so the check can audit text overlap at one
  // place. Emits on the 'tutorial' tier (toast kind 'info'). Updates the silence-gate clock.
  _sayTutorial(text, { visual = true } = {}) {
    if (!text || this.state.physicsVenueSession === true || isRacingCorridorSession(this.state)) return;
    this._lastTextAtS = this.state.simTime || 0;
    // Record for the one-voice audit: { atS, text } appended to a session log on state.onboarding.
    const ob = this.state.onboarding;
    if (ob) {
      if (!Array.isArray(ob.tutorialLog)) ob.tutorialLog = [];
      ob.tutorialLog.push({ atS: this._lastTextAtS, text });
    }
    this.bus.emit('tutorial:say', { text, atS: this._lastTextAtS });
    // A matching onboarding waypoint already exposes this command through the persistent,
    // accessible HUD objective. Keep the canonical tutorial event (audio/audit/story cadence) but
    // do not repeat the exact imperative on the transient top-center visual floor.
    if (!visual) return;
    // One instruction at a time: when the live tracker objective already says this exact line,
    // the banner stays quiet (tracker if a step is live, else banner, never both).
    const liveObjective = this.state.nav && this.state.nav.waypoint;
    if (liveObjective && liveObjective.onboarding === true
      && String(liveObjective.reason || '').trim() === String(text).trim()) return;
    // Route the tutorial voice through the one-voice arbiter (channel 'tutorial'): it preempts
    // objective nudges + chatter but yields to danger and story. A stable id means a beat's followup
    // lines replace the beat line in place (one tutorial voice at a time). Fall back to a toast only
    // when the arbiter helper is unavailable (headless/unit contexts).
    const voice = this.helpers && this.helpers.voice;
    const said = voice && typeof voice.say === 'function'
      && voice.say({ channel: 'tutorial', text, kind: 'info', ttl: 6, id: 'tutorial:beat' });
    if (!said) this.bus.emit('toast', { text, kind: 'info', ttl: 6 });
  },

  // Fixed-seed proof events for the thesis-first route (measured by the public playthrough
  // pilot driver's ledger). Emitted only on real completions: first attach, the swing payoff,
  // the momentum kill, the wanted beat, and its resolution.
  _emitMilestone(milestone, extra = {}) {
    this.bus.emit('firsthour:milestone', {
      milestone: String(milestone),
      atS: this.state.simTime || 0,
      ...extra,
    });
  },

  // Try to advance to the next beat if the silence gate has passed since the previous beat's DONE.
  // Called from update(). Fires the new beat's entry line + spawns the beat's world content.
  _tryAdvanceBeat(opts = {}) {
    const ob = this.state.onboarding;
    if (!ob || !ob.active || ob.finished) return;
    let nextIndex = ob.currentBeat + 1;
    if (nextIndex >= BEATS.length) return;
    // First-run opening line owns the screen until its fade has completed. The page emits
    // ui:firstRunSplash:active/done on the bus; the worker never reads the page's DOM.
    if (nextIndex === 0 && this._firstRunSplashPending) return;
    // Silence gate: the previous beat must have DONE'd AND ≥SILENCE_S passed since the last text.
    if (nextIndex > 0) {
      const prev = BEATS[nextIndex - 1];
      const prevDoneAt = ob.beatDoneAt[prev.key];
      if (prevDoneAt == null) return;                 // predecessor not DONE yet
      const now = this.state.simTime || 0;
      // The station screen pauses sim time, so a beat DONE'd by docking opens at the berth.
      const gateFromS = Math.max(prevDoneAt, this._lastTextAtS);
      if (!opts.atBerth && now - gateFromS < SILENCE_S) return;
    }
    // A reordered route can put lessons this pilot already completed ahead of the current beat.
    while (nextIndex < BEATS.length && ob.beatDoneAt[BEATS[nextIndex].key] != null) nextIndex += 1;
    if (nextIndex >= BEATS.length) return;
    if (nextIndex === TICKET_BEAT_INDEX) {
      const { missions, ui } = this.state;
      // Kessler's job is already in hand: the ticket beat is owed only while
      // the 47-A sample leg is still live. Once it is turned in (story beat 1
      // or the beat-0 done flag), the rail hands over straight to free —
      // the starter chain and the board open behind it.
      const story = this.state.story;
      const ticketTurnedIn = (story?.beatIndex | 0) >= 1 || story?.flags?.beat_0_done === true;
      const sampleLegLive = missions?.active?.some((job) => job?.storyTag === CONTRACT_47A_B0_TAG && job.status === 'active');
      if (ticketTurnedIn || !sampleLegLive) {
        nextIndex = FREE_BEAT_INDEX;
      } else if (!opts.atBerth && (!ui?.docked || ui.dockedStationId !== 'station_helios')) {
        // Turning the ticket in takes the berth; an early visit still owes the dock beat.
        delete ob.beatDoneAt.dock;
        nextIndex = DOCK_BEAT_INDEX;
      }
    }
    if (opts.atBerth && nextIndex < TICKET_BEAT_INDEX) return;
    ob.currentBeat = nextIndex;
    const beat = BEATS[nextIndex];
    ob.beatAction = taughtVerbLine(this.state, beat.key, beat.line);
    this._enterBeat(beat);
    const waypoint = this.state.nav && this.state.nav.waypoint;
    // The tracked line is the plain verb: the tether's own authored line also counts, so the
    // first latch still recognizes its own waypoint when the beat speaks the taught key.
    const persistentObjectiveOwnsLine = !!(waypoint && waypoint.onboarding
      && (String(waypoint.reason || '').trim() === String(ob.beatAction || '').trim()
        || (beat.key === 'rope'
          && String(waypoint.reason || '').trim() === String(beat.line || '').trim())));
    if (ob.beatAction) this._sayTutorial(ob.beatAction, { visual: !persistentObjectiveOwnsLine });
    this._refreshBeatPanel();
  },

  // Stage the world content a beat needs as it is entered.
  _enterBeat(beat) {
    if (!beat) return;
    if (beat.key === 'rope') {
      this._spawnDerelict();
      this._setObjectiveWaypoint(true);
    }
    else if (beat.key === 'raider') this._enterRaidBeat();
    else if (beat.key === 'dock') this._setObjectiveWaypoint(true);
    else if (beat.key === 'free') this._finish();
  },

  // B1 reel follow-up: only when the production tether:reel payload shows a tight winch.
  // attachments.reel emits { before, after } rest lengths (wu). TETHER_REEL_MAX_WU is the
  // winched-enough teach-cut threshold (spec2/03 B1: reel <= 60 wu).
  _onTetherReel(payload) {
    if (!payload || payload.targetId !== this._derelictId) return;
    if (!this._liveTrainingDerelict()) return;
    const after = Number(payload && payload.after);
    if (!Number.isFinite(after) || after > TETHER_REEL_MAX_WU) return;
    if (this.state.onboarding) this.state.onboarding.tetherReeled = true;
    this._onBeatEvent('tether:reel', payload);
  },

  _onTetherBroken(payload) {
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!ob || !beat || beat.key !== 'rope' || payload.targetId !== this._derelictId) return;
    ob.tetherBreaks = (ob.tetherBreaks || 0) + 1;
    ob.tetherReeled = false;
    delete ob.firedFollowups['rope:tether:latched'];
    delete ob.firedFollowups['rope:tether:nearBreak'];
    delete ob.firedFollowups['rope:tether:reel'];
    ob.beatAction = 'Close distance. Rope the wreck again.';
    if (!trackedOpeningTicket(this.state)) this._sayTutorial(ob.beatAction);
    this._setObjectiveWaypoint(true);
    this._refreshBeatPanel();
  },

  _onMissionAccepted(payload) {
    const ob = this.state.onboarding;
    if (!ob || ob.finished) return;
    if (this._awaitingRestoredBerthContract) {
      this._finish();
      return;
    }
    if (payload.source === 'racingCircuit' && ob.active && !ob.finished) {
      this._finish();
      return;
    }
    if (!ob.active || payload.missionId == null) return;
    const beat = BEATS[ob.currentBeat];
    if (payload.source === FIRST_TRADE_CONTRACT_SOURCE && beat && (beat.key === 'dock' || beat.key === 'ticket')) {
      ob.recommendedMissionId = payload.missionId || null;
    }
    // The same handoff releases a job taken at the ticket beat or held through earlier lessons.
    ob.deferredMissionId = payload.missionId;
    if (beat?.key === 'ticket') {
      this._onBeatEvent('mission:accepted', payload);
      return;
    }
    // Accept already plotted this ticket through missions.trackMission. Keep
    // that route live while the earlier lessons remain available on the side.
    if (trackedOpeningTicket(this.state)) {
      this._refreshBeatPanel();
      return;
    }
    const wp = this.state.nav && this.state.nav.waypoint;
    if (wp && wp.kind === 'mission' && !wp.onboarding) {
      this.state.nav.waypoint = null;
      this.bus.emit('nav:waypoint', null);
    }
    this._setObjectiveWaypoint(true);
  },

  // X-04 — the first trade run carries its own toll math: the out leg is priced by the
  // destination's security, the home leg by the origin's. Everything below is computed at
  // speak time from gateTollFor — no literals.
  _firstTradeRun() {
    const missions = this.state && this.state.missions && this.state.missions.active;
    return Array.isArray(missions) ? missions.find((m) => m && m.source === FIRST_TRADE_CONTRACT_SOURCE) || null : null;
  },

  _sectorById(id) {
    return SECTOR_BY_ID.get(id) || null;
  },

  // X-05 — read the owner before the act. The first lot the player gets inside reach of
  // (220 wu — inside the 450 wu witness radius, outside contact range) that belongs to
  // somebody else speaks its consequence once, anchored to the lot itself.
  _scanOwnedGoods(state) {
    const hints = state.player && state.player.hints;
    if (!hints || hints.firstOwnedGoods) return;
    // The line is spent once; never spend it where _showHint would refuse or where the lot is a
    // venue/arena prop rather than the open world.
    if (state.physicsVenueSession === true) return;
    if (state.run && state.run.kind === 'survival' && state.run.phase !== 'inactive') return;
    if (state.settings && state.settings.gameplay && state.settings.gameplay.tutorialHints === false) return;
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const playerWr = state.player && state.player.worldRecordId;
    const isPlayers = (id) => String(id) === String(state.playerId) || id === 'player'
      || (playerWr != null && String(id) === String(playerWr));
    let found = null;
    // "You're wanted" must be true: speak only over exactly what lawSecurity would file as
    // payload_theft in sight of a lawful eye — `chargeableLotOwnerId` is the law's own read
    // (pod/chip doors, custody and priced-manifest exemptions, jurisdiction). Ships, stations,
    // wrecks and free loot never qualify.
    const visit = (e) => {
      if (found || !e || e.alive === false || !e.pos || e.id === state.playerId) return;
      const d2 = (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2;
      if (d2 > 220 * 220) return;
      const ownerId = chargeableLotOwnerId(state, e);
      if (ownerId == null || isPlayers(ownerId)) return;
      found = e;
    };
    const payloads = indexedTypeScan(state, 'payloads');
    const pickups = indexedTypeScan(state, 'pickups');
    for (let i = 0; i < payloads.length && !found; i++) visit(payloads[i]);
    if (pickups !== payloads) for (let i = 0; i < pickups.length && !found; i++) visit(pickups[i]);
    if (found) {
      this._showHint('firstOwnedGoods', firstUseLine('firstOwnedGoods'), { entityId: found.id });
    }
  },

  // The board station's sector is where the run started — the "gate home" toll is priced there.
  // At mission:completed the run is already off the active list (missions.js removes before
  // emitting), so a null run falls back to the contract's own board station before the
  // player's current sector — quoting the Tethys-side toll as "home" would read 180, not 246.
  _runOriginSectorId(run) {
    if (run && run.originSectorId) return run.originSectorId;
    const stationId = (run && run.stationId) || FIRST_TRADE_CONTRACT.stationId;
    if (stationId) {
      const home = SECTORS.find((s) => s && Array.isArray(s.stations)
        && s.stations.some((st) => st && st.id === stationId));
      if (home) return home.id;
    }
    return this.state.world && this.state.world.currentSectorId;
  },

  _onMissionCompleted(payload) {
    // A pilot may take and finish a paying ticket before the rail catches up.
    // The receipt, not a second visit to the Jobs screen, releases that pilot.
    const ob = this.state.onboarding;
    // The ticket beat's DONE is Kessler's job turning in: the 47-A sample leg
    // (storyInstalled) paid at this berth. Resolve through the beat so the
    // handoff (profile stamp + _finish in _beatDone) stays one path.
    if (ob && payload?.missionId != null && payload.source === 'storyInstalled'
      && BEATS[ob.currentBeat]?.key === 'ticket' && ob.beatDoneAt.ticket == null) {
      this._onBeatEvent('mission:completed', payload);
      return;
    }
    if (ob && payload?.missionId != null && payload.rewardCr > 0
      && (ob.deferredMissionId === payload.missionId || ob.recommendedMissionId === payload.missionId
        || payload.source === 'starterJob' || payload.source === FIRST_TRADE_CONTRACT_SOURCE
        || payload.source === 'storyInstalled')) {
      if (ob.active && !ob.finished) {
        this._completeFirstHourProfile();
        this._finish();
      }
      delete ob.finishedAt;
      ob.recommendedMissionId = null;
      if (ob.rangePromptActive) {
        ob.rangePromptActive = false;
        ob.rangePrompt = null;
        this.bus.emit('onboarding:rangePrompt', { active: false });
      }
    }
    // X-04: the paid line must speak even off-rail — accepting the run ends the rail, so the
    // dock-beat early-return below cannot carry it. "Keep the home toll" is the round trip's
    // last cost named at the moment the player has the purse for it.
    if (payload && payload.source === FIRST_TRADE_CONTRACT_SOURCE) {
      const run = this._firstTradeRun();
      const pay = Number(payload.rewardCr) || Number(run && run.reward_cr) || FIRST_TRADE_CONTRACT.terms.paysCr;
      const home = gateTollFor(this._sectorById(this._runOriginSectorId(run))) || 0;
      this._showHint('firstTradePaid', `Paid ${pay}. Keep ${home} for the gate home.`, {});
    }
  },

  _contract47aSampleTarget() {
    const missions = this.registry && this.registry.get && this.registry.get('missions');
    // OPENING-1: the mark survives the far-actor regime — a shelved bound body still owns its
    // recorded site fix, so the one visible mark never falls to a generic beacon mid-rail.
    if (missions && typeof missions.contract47aSampleSite === 'function') {
      const site = missions.contract47aSampleSite();
      return site && site.pos ? { pos: site.pos, label: '47-A sample' } : null;
    }
    const sample = missions && typeof missions.contract47aSampleEntity === 'function'
      ? missions.contract47aSampleEntity() : null;
    return sample && sample.pos ? { pos: sample.pos, label: '47-A sample' } : null;
  },

  // Route a gameplay event to the current beat's followups + DONE resolution.
  _onBeatEvent(eventName, payload) {
    const ob = this.state.onboarding;
    if (!ob || !ob.active || ob.finished) return;
    const beat = BEATS[ob.currentBeat];
    if (!beat) return;
    if (beat.key === 'rope' && eventName !== 'target:acquired') {
      if (!payload || (payload.ownerId != null && payload.ownerId !== this.state.playerId)
        || (payload.sourceId != null && payload.sourceId !== this.state.playerId)) return;
      if (eventName === 'tether:latched' && payload.targetId !== this._derelictId) {
        // A real player latch is stronger evidence than the original suggestion.
        // The line has already admitted this mass, even a large mineable rock
        // that would be too heavy for automatic throw practice.
        const body = this.state.entities.get(payload.targetId);
        if (!rescuePlayerLatchedTo(this.state, this.state.playerId, payload.targetId)) return;
        if (!ob.openingCast || !loosePracticeMass(body) || !(body.type === 'asteroid' || isThrowableRock(body))) {
          // Anything else on the end of the line (a hauler, a pod, the 47-A sample) is the
          // first Rope just the same: the pilot has done it, so the lesson is over.
          this._stampStoreClause('swing');
          this._beatDone(beat);
          this._refreshBeatPanel();
          return;
        }
        this._adoptPracticeRock(body);
      }
      if (payload.targetId !== this._derelictId) return;
      if (!this._liveTrainingDerelict()) return;
    }
    // Followup barks (fire once per beat). The loose-rock latch now speaks
    // '[key] again — let go.' inside the beat itself: the swing folded into
    // the rope beat, so the latch no longer hands off to a second rail.
    const rockTableau = beat.key === 'rope' && practiceRock(this, this._liveTrainingDerelict());
    const spent = rockTableau && ob.beatDoneAt[beat.key] != null;
    const raidLatch = eventName === 'raid:latched'; // the wing's withdrawal is the line on completion
    for (const fu of (spent || raidLatch ? [] : (beat.followups || []))) {
      if (fu.on !== eventName) continue;
      const fkey = beat.key + ':' + fu.on;
      if (ob.firedFollowups[fkey]) continue;
      ob.firedFollowups[fkey] = true;
      ob.beatAction = taughtVerbLine(this.state, fkey, fu.line);
      this._sayTutorial(ob.beatAction);
    }
    this._resolveBeatDone(beat, eventName, payload);
    this._refreshBeatPanel();
  },

  // Resolve the current beat's DONE condition. Each beat maps to a done-kind (see BEATS table).
  _resolveBeatDone(beat, eventName, payload) {
    const ob = this.state.onboarding;
    if (!ob || ob.beatDoneAt[beat.key] != null) return; // already DONE
    const done = beat.done;
    let resolved = false;
    // The rope beat's DONE is the folded swing: latch, reel tight, let go —
    // a deliberate release resolves here; the throw and the
    // rock-through-wreck hits resolve in _completeRopeBeat (same payoff).
    // tether:released fires only on a deliberate cut (tetherGameplay), never
    // on a break, so requiring a tight reel first stranded a pilot who did
    // exactly what the latch line says ('[key] again — let go.') on the
    // stationary lesson rock: released at rest, no reel, no throw speed,
    // beat stuck forever. Following the instruction completes the beat.
    if (done === 'tether:released' && eventName === 'tether:released') {
      resolved = true;
      this._ropeSwingPayoff();
    } else if (done === 'raidKill' && eventName === 'raid:latched') {
      // This is a successful latch, not a kill. The first-flight clock ends
      // here even if the pilot chooses to tow the raider all the way home.
      if (ob.beatDoneAt.raider == null) this._emitMilestone('raidLatched', { targetId: payload.targetId });
      resolved = true;
    } else if (done === 'mission:completed' && eventName === 'mission:completed') {
      // Kessler's job turned in at the berth (47-A sample leg, storyInstalled).
      resolved = !!(payload && payload.missionId != null && payload.source === 'storyInstalled');
    } else if (done === 'docked' && eventName === 'dock:docked') {
      // The intent names the station before the UI commits the berth.
      resolved = payload?.stationId === 'station_helios';
    }
    // Movement, heat recovery, distance, and ore collection resolve from deterministic state reads.
    if (resolved) {
      this._beatDone(beat);
      if (done === 'docked' && eventName === 'dock:docked') {
        this._tryAdvanceBeat({ atBerth: true });
      }
    }
  },

  // Stamp an early Helios visit as the dock beat's DONE while the pilot can
  // still be taught to turn Kessler's job in there. The current dock beat
  // resolves through its own DONE path; nothing posts at this berth yet —
  // the starter chain and board open only after 47-A is turned in.
  _creditEarlyBerth(payload) {
    if (payload?.stationId !== 'station_helios') return;
    const ob = this.state && this.state.onboarding;
    if (!ob || !ob.active || ob.finished || !ob.beatDoneAt || ob.beatDoneAt.dock != null) return;
    if (ob.currentBeat >= DOCK_BEAT_INDEX) return;
    ob.beatDoneAt.dock = this.state.simTime || 0;
  },

  // "[E] Fly to berth" lays a course to the station. Once the ship has docked there the course is
  // done; left standing it read as the pilot's own plan, so after the first undock the tracker kept
  // saying "Helios Station · 66 m" and the raid's instruction could not take the slot. The arrived
  // berth course is retired on every dock, rail or not: the pilot is standing on its destination.
  //
  // DEMO-ADV-2 (item 3): only the course the berth key laid is retired. ui/input.js stamps the
  // course it plots (berthAutopilot + the stable berth station id) and world carries the stamp onto
  // state.nav.waypoint; the retire matches on that stamp alone. The old test — any course within
  // station radius + 200 m — deleted a course the pilot had plotted to the same station, and it
  // wrote nav.waypoint = null without publishing nav:waypoint, leaving the HUD, radar and chart
  // drawing a marker the sim no longer held. The clear goes through missions' own write seam, the
  // same one _clearCompletedTradeWaypoint uses.
  _retireArrivedBerthCourse(payload) {
    const st = this.state;
    if (!st || !st.nav) return;
    const wp = st.nav.waypoint;
    if (!wp || wp.onboarding === true || wp.berthAutopilot !== true) return;
    if (wp.kind !== 'local' && wp.kind !== 'nav') return;
    const stationId = payload && payload.stationId;
    if (!stationId) return;
    // The stamp names the berth the course was laid to; a course that was retargeted elsewhere is
    // the pilot's course now, not the opening's run.
    if (wp.berthStationId != null && wp.berthStationId !== stationId) return;
    const target = wp.targetEntityId != null && st.entities && typeof st.entities.get === 'function'
      ? st.entities.get(wp.targetEntityId) : null;
    if (target) {
      const targetStationId = (target.data && target.data.stationId) || target.id;
      if (targetStationId !== stationId) return;
    } else if (wp.berthStationId == null) {
      return; // an unstamped station id and no bound body cannot prove this is the berth run
    }
    // A finished or never-started rail does not make a completed berth course truthful: the course
    // was laid by the berth key, and the pilot is at its berth now. Left standing it held the
    // tracker on "← 15 m" at the berth and kept the obsolete marker on chart and radar.
    this._clearNavWaypointThroughSeam();
  },

  // The one write path that clears the objective waypoint and publishes the same fact the HUD,
  // radar and chart read. missions._setNavWaypoint is the canonical seam; when it is absent (a
  // harness that never materialized missions) the waypoint is cleared and the event published
  // here, never a silent state write.
  _clearNavWaypointThroughSeam() {
    const st = this.state;
    const missions = this.registry && this.registry.get && this.registry.get('missions');
    if (missions && typeof missions._setNavWaypoint === 'function') {
      missions._setNavWaypoint(null);
      return;
    }
    if (st && st.nav && st.nav.waypoint) st.nav.waypoint = null;
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('nav:waypoint', null);
  },

  // Mark a beat DONE and, if it was the choice beat, finish the tutorial.
  // Dev/fixture only (`?sector=..&beat=raid`, src/systems/devSectorJump.js): stand the rail at an
  // arbitrary beat with every earlier beat recorded done and the rescue rail closed, so the demo route
  // can shoot beats 5-10 (raid, claimed, seam, dock) without playing the opening. Never called by play.
  devJumpToBeat(beatKey) {
    const ob = this.state && this.state.onboarding;
    const idx = BEATS.findIndex((b) => b.key === beatKey);
    if (!ob || idx < 0) return false;
    const now = this.state.simTime || 0;
    for (let i = 0; i < idx; i++) if (ob.beatDoneAt[BEATS[i].key] == null) ob.beatDoneAt[BEATS[i].key] = now;
    ob.active = true; ob.finished = false;
    this._removeOpeningCast();
    ob.currentBeat = idx;
    const beat = BEATS[idx];
    ob.beatAction = taughtVerbLine(this.state, beat.key, beat.line);
    this._enterBeat(beat);
    this._setObjectiveWaypoint(true);
    this._refreshBeatPanel();
    return true;
  },

  _beatDone(beat) {
    const ob = this.state.onboarding;
    if (!ob || ob.beatDoneAt[beat.key] != null) return;
    ob.beatDoneAt[beat.key] = this.state.simTime || 0;
    // X-02: the lesson landing releases the wing — it runs rather than fading out.
    if (beat.key === 'raider') this._stepRaidWing();
    if (beat.key === 'ticket') {
      this._completeFirstHourProfile();
      this._finish();
    }
  },

  _completeFirstHourProfile() {
    const settings = this.state.settings || (this.state.settings = {});
    const alreadyCompleted = applyFirstHourDefaults('profile', readProfileSettings()).completedFirstHour === true;
    settings.completedFirstHour = true;
    if (alreadyCompleted) return;
    this.bus.emit('settings:changed', { section: null, key: 'completedFirstHour' });
  },

  _finish() {
    const ob = this.state.onboarding;
    if (!ob || ob.finished) return;
    this._awaitingRestoredBerthContract = false;
    this._removeTrainingActors();
    this._removeOpeningCast();
    this._removeRaidActors();
    this._despawnPowerSituation(ob.powerSit);
    if (ob.raid) ob.raid.active = false;
    // Read by isOpeningSettling: the first job keeps the harbour calm for a few minutes of flight.
    if (ob.active === true) ob.finishedAt = this.state.simTime || 0;
    ob.finished = true;
    ob.active = false; // tutorial mode ends permanently (spec2/03 B5)
    ob.currentBeat = FREE_BEAT_INDEX;
    ob.beatAction = '';
    this._clearObjectiveWaypoint();
    // Tell the story system the rail has handed over, so Kessler can name the one live job.
    this.bus.emit('tutorial:finished', {});
    // The HUD mission tracker is the one persistent objective owner after B5. Retire this tutorial
    // panel so story prose cannot compete with verb + destination + radar-marker guidance.
    this._storyMode = true;
    this._retireTutorialPanel();
    this._refreshStory();
    // A job accepted mid-rail becomes the tracked job the pilot meets now that the rail is over.
    const deferred = ob.deferredMissionId;
    ob.deferredMissionId = null;
    if (deferred != null) {
      const missions = this.registry && this.registry.get && this.registry.get('missions');
      const activeDeferred = (this.state.missions && Array.isArray(this.state.missions.active)
        ? this.state.missions.active : []).find((m) => m && m.id === deferred && m.status === 'active');
      if (activeDeferred && this.state.ui) this.state.ui.trackedMissionId = deferred;
      if (missions && typeof missions.releaseOnboardingNavigation === 'function') missions.releaseOnboardingNavigation(deferred);
    }
  },

  // Story objectives persist through the HUD mission tracker. This system deliberately keeps no
  // second story/lore panel; the comms backlog remains available on demand.
  _refreshStory() {
    if (this._storyMode) this._retireTutorialPanel();
  },

  // per-frame: proximity check for the starter claim + contextual hints + control bar.
  update(dt, state) {
    if (isRacingCorridorSession(state)) return;
    this._teachFirstHostile(state, dt);
    try { this._speakCombatStickHint(state); } catch (_) { /* never let onboarding break the loop */ }

    // ── First-hour pacing (only while active) ────────────────────────────────────────────
    const ob = state.onboarding;
    if (!ob) return;
    try {
      this._accum = (this._accum || 0) + dt;
      if (this._accum < 0.2) return;
      const intervalS = this._accum;
      this._accum = 0;
      // W5/X3: the store sentence is glass-gated at the emit site; a refusal in flight defers
      // (not drops) delivery, so the once-only line lands on the first admitted surface — the
      // dock that owns the store page it hooks.
      this._noteBoostEdge();
      this._offerStoreSentence();
      this._teachFieldEscapes();
      this._teachCadencePump();
      this._teachReleaseWindow();
      this._tickShelfVerbs(intervalS, state);
      this._tickFitFelt(state);
      this._drainHintQueue();
      if (!ob.active || ob.finished) {
        // X-05: past the rail, one read before the act — the first owned lot the player gets
        // close enough to reach for names its consequence once. 15-tick cadence; the scan
        // retires for good once the hint has spoken.
        const scanTick = state.tick | 0;
        // A New Game / load rewinds the tick under this module-lifetime stamp — re-latch so
        // the scan never stalls until the clock catches back up.
        if (ob.finished && !(this._ownedScanAt <= scanTick)) this._ownedScanAt = scanTick;
        if (ob.finished && scanTick - this._ownedScanAt >= 15) {
          this._ownedScanAt = scanTick;
          this._scanOwnedGoods(state);
        }
        return;
      }
      this._tryAdvanceBeat();
      this._resolveProximityDone();
      this._tickDockApproachCorrection();
      this._resolveOpeningSwing();
      this._resolveRaidDone();
      this._tickSwingClinic();
      this._tickPowerSituations(state);
      this._setObjectiveWaypoint(false);
      // Course selection can change independently of tutorial beats. Reuse this update's existing
      // cadence, and only rebuild the panel when its objective ownership actually changes.
      if (this._panel && this._titleEl && !this._storyMode
        && this._beatPanelYields() !== (this._titleEl.style.display === 'none')) {
        this._refreshBeatPanel();
      }
      } catch (_) { /* never let onboarding break the loop */ }
  },

  _teachFirstHostile(state, dt) {
    if (state?.run?.kind !== 'adventure' || state.mode !== 'flight' || !state.player || !this.bus) return;
    const hints = state.player.hints || (state.player.hints = {});
    // A lesson the pilot actually saw (persisted shown flag) is never offered again on any path.
    // A merely-emitted lesson is offered once per load, waiting for a fresh lock below.
    if (hints.firstHostileLock && hints.firstHostileBox
      && (hints.firstHostileBoxShown === true || !this._boxReofferDue)) return;
    this._hostileTeachAccum = (this._hostileTeachAccum || 0) + dt;
    if (this._hostileTeachAccum < 0.2) return;
    this._hostileTeachAccum = 0;
    const player = state.entities?.get?.(state.playerId);
    if (!player?.pos) return;
    if (!hints.firstHostileLock) {
      // Maintained shipLike lane (ships+drones, the only types the predicate admits);
      // the Map fallback keeps the exact scan domain minimal states rely on.
      const rows = indexedShipLikeOrEntitiesScan(state);
      for (const enemy of rows) {
        if (!isSelectableHostile(state, player, enemy)) continue;
        if (Math.hypot(enemy.pos.x - player.pos.x, enemy.pos.z - player.pos.z) > 600) continue;
        hints.firstHostileLock = true;
        this.bus.emit('hud:firstUse', { verbId: 'firstHostileLock', text: 'Target the hostile.', entityId: enemy.id });
        break;
      }
    }
    const target = state.entities?.get?.(state.player.targetId);
    const lockedByPlayer = state.player.targetKind === 'hostile'
      && selectionMadeByPlayerEdge(state) && isSelectableHostile(state, player, target);
    if (hints.firstHostileLock && !hints.firstHostileLocked && lockedByPlayer) {
      hints.firstHostileLocked = true;
      this.bus.emit('hud:firstUse', { verbId: 'firstHostileLocked', text: 'Target locked.', entityId: target.id });
    }
    const reoffer = hints.firstHostileBox === true;
    if (hints.firstHostileLocked && telekinesisOwned(state) && hints.firstHostileBoxShown !== true
      && (!reoffer || (this._boxReofferDue && lockedByPlayer))) {
      // Only a first offer names the save. An older save that was offered the lesson without a token
      // stays unnamed, and the lane refuses to repeat it.
      if (!reoffer && hints.boxLessonToken == null) hints.boxLessonToken = mintLessonToken(state, player);
      hints.firstHostileBox = true;
      this._boxReofferDue = false;
      // `shown` is the persisted proof, not this emit: false here means the save was offered the
      // lesson but (as far as the save knows) never seated it — the lane may teach it after a
      // relaunch dropped its in-session debt. Pre-flag saves carry no shown flag and read as
      // emitted-but-unshown, so a legacy save re-offers once until the card seats and stamps it.
      this.bus.emit('hud:firstUse', { verbId: 'firstHostileBox', text: 'Hold to box targets.', entityId: target?.id ?? null,
        saveToken: hints.boxLessonToken ?? null, reoffer, shown: hints.firstHostileBoxShown === true });
    }
  },

  _onSwingRelease(p) {
    const ob = this.state.onboarding;
    if (!ob || !ob.active || ob.finished || !ob.pace) return;
    const now = this.state.simTime || 0;
    if (BEATS[ob.currentBeat]?.key === 'rope' && p.targetId === this._derelictId
      && ob.tetherReeled === true) {
      notePendingSwing(ob.pace, 'rope', now);
      return;
    }
    const raid = this._raid();
    const raider = this._raidActor('raider');
    if (BEATS[ob.currentBeat]?.key === 'raider' && ob.beatDoneAt.raider == null
      && raid && p.targetId === raid.ids.raider && raider && raider.vel
      && Math.hypot(raider.vel.x, raider.vel.z) >= RAID_THROW_MIN_SPEED_WU) {
      notePendingSwing(ob.pace, 'raid', now);
    }
  },

  _tickSwingClinic() {
    const ob = this.state.onboarding;
    if (!ob.pace) return;
    const lesson = ob.pace.swing.pendingLesson;
    const paidOff = lesson === 'rope' ? ob.beatDoneAt.rope != null
      : lesson === 'raid' && ob.beatDoneAt.raider != null;
    settlePendingSwing(ob.pace, { paidOff, atS: this.state.simTime || 0 });
    if (swingClinicDue(ob.pace)) this._openSwingClinic(lesson);
  },

  _openSwingClinic(lesson) {
    const ob = this.state.onboarding;
    const swing = ob.pace.swing;
    const now = this.state.simTime || 0;
    swing.clinicOpenedAtS = now;
    swing.clinicLesson = lesson;
    let instruction = SWING_CLINIC_LINE;
    if (lesson === 'raid' && this._raid()) {
      // A pilot can reattach during the preceding attempt's miss timer.
      // Keep that live line and cast. The waypoint guides them back to the rock.
      if (!this.state.player?.tether?.active) this._spawnRaidCast({ clinic: true });
      instruction = 'Swing Clinic. Reel in, swing the Raider, and let go facing the rock.';
    } else if (lesson === 'rope' && BEATS[ob.currentBeat]?.key === 'rope') {
      this._respawnOpeningRock();
      ob.tetherReeled = false;
      this._setObjectiveWaypoint(true);
    }
    ob.rangePromptActive = true;
    ob.pointedAtRange = true;
    ob.rangePrompt = RANGE_POINTER_LINE;
    ob.rangePromptRungId = SWING_CLINIC_RUNG_ID;
    this.bus.emit('onboarding:rangePrompt', {
      active: true, text: RANGE_POINTER_LINE, atS: now, rungId: SWING_CLINIC_RUNG_ID, reason: 'swingClinic',
    });
    ob.beatAction = instruction;
    this._sayTutorial(instruction);
    this.bus.emit('onboarding:swingClinic', { lesson, misses: swing.misses, atS: now });
    this._refreshBeatPanel();
  },

  // The rope beat re-stages its rock if the body is lost, and notices the first target lock so the
  // "Rope it." bark lands. Everything else resolves from events.
  // fh2-passage-berth: an ordinary imperfect approach gets ONE correction from the berth gate
  // itself. The gate facts are the prompt's: dockingCorridor publishes the hull's own dock anchor
  // and authored speed gate, so this speaks exactly when the Dock prompt is withheld for speed —
  // never on a valid approach, and never twice for the same approach. It touches no target,
  // course or beat, so braking keeps the lock, the mission and the conn.
  _tickDockApproachCorrection() {
    const st = this.state;
    const ob = st && st.onboarding;
    if (!ob || !ob.active || ob.finished) return;
    if (BEATS[ob.currentBeat]?.key !== 'dock' || ob.beatDoneAt?.dock != null) return;
    if (st.mode !== 'flight' || (st.ui && st.ui.docked)) return;
    const corridor = st.dockingCorridor;
    if (!corridor || corridor.stationId !== 'station_helios') return;
    const dock = corridor.dock;
    if (!dock || !(dock.radius > 0)) { this._dockCorrectionSpoken = false; return; }
    // Left the pocket: the next approach is a fresh one and earns its own single line.
    if (dock.dist > dock.radius * 1.6) { this._dockCorrectionSpoken = false; return; }
    if (!dock.overGate || this._dockCorrectionSpoken) return;
    this._dockCorrectionSpoken = true;
    const brake = verbBindingLabel(st, 'brake');
    this._sayTutorial(brake
      ? `Too fast for the berth. Press ${brake} to brake, then dock.`
      : 'Too fast for the berth. Brake, then dock.');
  },

  _resolveProximityDone() {
    const ob = this.state.onboarding;
    if (!ob || !ob.active || ob.finished) return;
    const beat = BEATS[ob.currentBeat];
    if (!beat || ob.beatDoneAt[beat.key] != null || beat.key !== 'rope') return;
    if (trackedOpeningTicket(this.state)) return;
    if (!tetherLessonIsLocal(this.state, this) && ob.tetherSectorId !== this.state.world?.currentSectorId) return;
    const player = this.state.entities.get(this.state.playerId);
    if (!player || !player.pos) return;
    const current = validTrainingDerelict(this);
    // The goal stays beside the pilot. A rock left far behind hands the lesson to one near the ship:
    // a loose one already there, or a fresh one on the ship's course. Not while a line is out, and not
    // for a pilot who chose the 47-A sample as the thing to rope.
    const now = this.state.simTime || 0;
    const leftBehind = !!current && practiceRock(this, current) && !this.state.player?.tether?.active
      && ob.sampleLed !== true && now >= (ob.rockMoveAt || 0)
      && Math.hypot(current.pos.x - player.pos.x, current.pos.z - player.pos.z) > PRACTICE_GOAL_LEASH_WU;
    if (!current || leftBehind) {
      ob.rockMoveAt = now + ROCK_MOVE_COOLDOWN_S;
      const oldId = this._derelictId;
      if (ob.openingCast && !this._borrowPracticeRock(player.pos, PRACTICE_GOAL_LEASH_WU)) {
        this._respawnOpeningRock();
      }
      this._spawnDerelict();
      if (this._liveTrainingDerelict()) {
        ob.tetherReeled = false;
        for (const key of Object.keys(ob.firedFollowups || {})) {
          if (key.startsWith('rope:')) delete ob.firedFollowups[key];
        }
        if (this.state.player.targetId === oldId) this.state.player.targetId = this._derelictId;
        this._setObjectiveWaypoint(true);
      }
      return;
    }
    if (this._derelictId != null && this.state.player.targetId === this._derelictId
      && !ob.firedFollowups['rope:target:acquired']) {
      this._onBeatEvent('target:acquired', { targetId: this._derelictId });
    }
  },

  // B1: spawn a derelict wreck near the beacon for the tether trio (latch/winch/cut).
  _spawnDerelict() {
    const st = this.state;
    if (!tetherLessonIsLocal(st, this)) return;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || !player.pos || !this.helpers || !this.helpers.spawnEntity) return;
    // Offset from the current ship so the stronger live massline can be learned without a chase.
    // The opening tableau's light rock (mass 220, derelict beyond it) is the first
    // latch target; the separate drill wreck is only the fallback when no tableau is staged.
    const castRockId = st.onboarding && st.onboarding.openingCast
      ? st.onboarding.openingCast.rock : null;
    const castRock = castRockId != null && st.entities ? st.entities.get(castRockId) : null;
    if (castRock && castRock.alive !== false && (castRock.data?.rescueRole === 'rock'
      || (loosePracticeMass(castRock) && isThrowableRock(castRock)))) {
      if (st.onboarding && !st.onboarding.tetherSectorId && st.world?.currentSectorId) {
        st.onboarding.tetherSectorId = st.world.currentSectorId;
      }
      this._derelictId = castRock.id;
      this._derelictBody = castRock;
      this._derelictGeneration = occupantGenerationOf(castRock);
      return;
    }
    const ang = onboardingRandom(st) * TAU;
    const pos = {
      x: player.pos.x + Math.cos(ang) * B1_DERELICT_OFFSET_WU,
      z: player.pos.z + Math.sin(ang) * B1_DERELICT_OFFSET_WU,
    };
    const wreck = this.helpers.spawnEntity({
      type: 'wreck', pos, vel: { x: 0, z: 0 }, radius: 14, mass: 900,
      hull: 1, hullMax: 1, // derelict — already dead, tether-only
      // SFQ-B025: the authored 900-mass derelict is the rope's real load — the body keeps the
      // named mass instead of normalizing to the wreck-density value.
      physicsBody: { shape: 'capsule', mass: 900 },
      data: { parentType: 'ship', proportions: WRECK_COLLIDER_PROPORTIONS, loot: [], salvagePool: {}, salvageTimeLeft: 0, onboarding: true, kind: 'derelict' },
    });
    if (wreck) {
      if (st.onboarding && !st.onboarding.tetherSectorId && st.world?.currentSectorId) {
        st.onboarding.tetherSectorId = st.world.currentSectorId;
      }
      this._derelictId = wreck.id;
      this._derelictBody = wreck;
      this._derelictGeneration = occupantGenerationOf(wreck);
    }
  },

  _liveTrainingDerelict() {
    if (!tetherLessonIsLocal(this.state, this)) return null;
    return validTrainingDerelict(this);
  },

  // B1 DONE: the vacuum shows itself — drop 2 salvage pickups, no line.
  _dropDerelictSalvage() {
    const st = this.state;
    if (this._derelictId == null || !this.helpers || !this.helpers.spawnEntity) return;
    const wreck = this._liveTrainingDerelict();
    if (!wreck || !wreck.pos || !wreck.vel
      || !Number.isFinite(wreck.pos.x) || !Number.isFinite(wreck.pos.z)
      || !Number.isFinite(wreck.vel.x) || !Number.isFinite(wreck.vel.z)) return;
    const angle = onboardingRandom(st) * TAU;
    for (let i = 0; i < 2; i++) {
      const ang = angle + i * Math.PI;
      const sp = 3;
      this.helpers.spawnEntity({
        type: 'pickup',
        pos: { x: wreck.pos.x + Math.cos(ang) * 17, z: wreck.pos.z + Math.sin(ang) * 17 },
        vel: { x: wreck.vel.x + Math.cos(ang) * sp, z: wreck.vel.z + Math.sin(ang) * sp },
        radius: 2.2,
        data: { kind: 'cargo', commodityId: 'cmdty_salvage_electronics', amount: 1, despawnAt: (st.simTime || 0) + 60 },
      });
    }
  },

  _removeTrainingActors() {
    const tetherBody = this._liveTrainingDerelict();
    const tetherIsTableau = practiceRock(this, tetherBody);
    for (const id of [tetherBody && !tetherIsTableau ? this._derelictId : null]) {
      if (id != null && this.helpers && typeof this.helpers.removeEntity === 'function') this.helpers.removeEntity(id);
    }
    this._derelictId = null;
    this._derelictBody = this._derelictGeneration = null;
    // Power-situation props are not training actors: a trainer restage must leave the
    // staged setup standing. Their record self-heals in _tickPowerSituations if the
    // props genuinely vanished; only _teardown/_finish despawn them.
  },

  // ── Row 546 (W-TEACH): teach by situation, not by lock ──────────────────────────────────
  // The first ten minutes place one physical setup per power — a loose pack for Pull, a drifter
  // on the bow for Shove, a tumbling pod for Pin, a scrap knot for Bomb, a debris fan for Rig.
  // The held-key preview (row 493) is the teacher: the one line names the key, the outlines show
  // the outcome, and trying the power resolves it. "I've flown before" skips all of it — the
  // pace flag gates the whole ladder before anything is placed. Specs live in
  // src/onboarding/powerSituations.js (pure); this tick owns placement, expiry, and the voice.
  _tickPowerSituations(state) {
    const ob = state && state.onboarding;
    if (!ob || !ob.active || ob.finished) return;
    if (ob.pace && ob.pace.flownBefore === true) return;
    if (state.mode && state.mode !== 'flight') return;
    const now = state.simTime || 0;
    const sit = ob.powerSit || (ob.powerSit = normalizePowerSit(null));
    // OPENING-1: the ladder's window opens behind the first dock (the 15–40 minute slot), so it
    // anchors to the dock beat's DONE rather than the rail's start. Pre-dock saves never placed
    // it; post-dock saves keep the same countdown they had.
    const dockDoneAt = ob.beatDoneAt && ob.beatDoneAt.dock;
    if (dockDoneAt == null) {
      // A save written before the ladder moved behind the dock can still carry a live setup
      // record. It has no place pre-dock — unwind it into a clean requeue instead of holding
      // a phantom lesson until a berth that may never come.
      if (sit.active) {
        const spec = situationFor(sit.active.power);
        const idx = spec ? POWER_SITUATIONS.indexOf(spec) : -1;
        this._despawnPowerSituation(sit);
        if (idx >= 0 && idx < sit.next && sit.doneAt[spec.power] == null) {
          sit.next = idx;
          sit.nextAtS = now + POWER_SITUATION_GAP_S;
        }
      }
      return;
    }
    // Past the window the ladder stands down: nothing new is placed and a live setup expires.
    if (now - dockDoneAt > POWER_SITUATION_WINDOW_S) {
      this._despawnPowerSituation(sit);
      sit.next = POWER_SITUATIONS.length;
      return;
    }
    const player = state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return;
    const acts = state.input && state.input.actions;

    const active = sit.active;
    if (active) {
      const spec = situationFor(active.power);
      if (!spec) { sit.active = null; return; }
      // The props are session-local bodies: a Continue (ids never serialize), a trainer
      // restage, or stray crossfire can leave this record pointing at nothing. An emptied
      // setup requeues its power for the next window instead of holding the ladder on
      // ghosts until TTL.
      const ids = this._powerSitIds;
      const propsLive = !!(ids && ids.length && state.entities
        && ids.some((id) => {
          const e = id != null && typeof state.entities.get === 'function'
            ? state.entities.get(id) : null;
          return !!(e && e.alive !== false);
        }));
      if (!propsLive) {
        this._powerSitIds = null;
        sit.active = null;
        const idx = POWER_SITUATIONS.indexOf(spec);
        if (idx >= 0 && idx < sit.next && sit.doneAt[spec.power] == null) {
          sit.next = idx;
          sit.nextAtS = now + POWER_SITUATION_GAP_S;
        }
        return;
      }
      const action = acts ? acts[spec.power] : null;
      const used = !!(action && (action === true || action.held === true || action.pressed === true));
      if (used) {
        // Tried it — the physical result IS the resolution. The props stay in the world as
        // ordinary rocks; what the pilot just threw or gathered does not vanish under them.
        this._powerSitIds = null;
        sit.doneAt[spec.power] = now;
        sit.active = null;
        sit.nextAtS = now + POWER_SITUATION_GAP_S;
        this._emitMilestone('powerSituation', { power: spec.power, used: true });
      } else if (now - active.placedAtS >= POWER_SITUATION_TTL_S) {
        // Ignored — the rail guides, it never walls. The unstaged props stand down.
        sit.doneAt[active.power] = now;
        sit.active = null;
        sit.nextAtS = now + POWER_SITUATION_GAP_S;
        this._despawnPowerSituation(sit);
        this._emitMilestone('powerSituation', { power: active.power, used: false });
      }
      return;
    }
    if (sit.next >= POWER_SITUATIONS.length) return;
    // The first setup waits out the stick drills; later ones ride the voice-pacing gap.
    const earliest = sit.next === 0 ? dockDoneAt + POWER_SITUATION_FIRST_S : sit.nextAtS;
    if (now < earliest) return;
    // One tutorial voice: a situation may only speak after the same ≥SILENCE_S of text silence
    // every rail beat obeys. A due setup waits for the next silent tick rather than speaking
    // over the line another teacher just placed — the placement slot is not consumed until it
    // lands, so the deferral retries cleanly.
    if (now - (this._lastTextAtS == null ? -Infinity : this._lastTextAtS) < SILENCE_S) return;
    const spec = POWER_SITUATIONS[sit.next];
    // Consume the ladder slot only when the setup actually lands in the world — a placement
    // failure (no spawn helper, despawned cast) retries the same power on the next window.
    if (this._placePowerSituation(spec, now, player)) sit.next += 1;
  },

  _placePowerSituation(spec, nowS, player) {
    const ob = this.state && this.state.onboarding;
    if (!ob || !spec || !this.helpers || typeof this.helpers.spawnEntity !== 'function') return false;
    const heading = Number.isFinite(player.rot) ? player.rot : 0;
    const pos = { x: 0, z: 0 };
    const vel = { x: 0, z: 0 };
    const ids = [];
    for (const p of spec.props) {
      propWorldPos(p, player.pos, heading, pos);
      propWorldVel(p, pos, player.pos, vel);
      // A seeded ±5 % jitter keeps each setup physical without moving the authored read —
      // deterministic through the onboarding rng, never ambient randomness.
      const j = p.distWu * 0.05;
      pos.x += (onboardingRandom(this.state) - 0.5) * 2 * j;
      pos.z += (onboardingRandom(this.state) - 0.5) * 2 * j;
      const rock = this.helpers.spawnEntity({
        type: 'asteroid',
        pos: { x: pos.x, z: pos.z },
        vel: { x: vel.x, z: vel.z },
        radius: p.radius,
        mass: p.mass,
        hull: p.radius * 4,
        hullMax: p.radius * 4,
        physicsBody: { radius: asteroidColliderRadius('ast_common_rock', p.radius) },
        data: {
          typeId: 'ast_common_rock', oreHP: 0, yieldU: 0,
          onboarding: true, powerSituation: spec.power,
        },
      });
      if (rock && rock.id != null) ids.push(rock.id);
    }
    if (!ids.length) return false;
    this._powerSitIds = ids;
    ob.powerSit.active = { power: spec.power, placedAtS: nowS };
    // One line names the ONE power and asks for the hold — the preview teaches the rest.
    this._sayTutorial(spec.line);
    this._emitMilestone('powerSituationPlaced', { power: spec.power });
    return true;
  },

  _despawnPowerSituation(sit) {
    const ids = this._powerSitIds;
    this._powerSitIds = null;
    if (sit && sit.active) sit.active = null;
    if (!ids || !ids.length || !this.helpers || typeof this.helpers.removeEntity !== 'function') return;
    const entities = this.state && this.state.entities;
    for (const id of ids) {
      if (id == null) continue;
      // Entity ids recycle between worlds: only remove a body still stamped as this
      // ladder's prop. A reissued id belongs to whatever the new world made of it.
      const e = entities && typeof entities.get === 'function' ? entities.get(id) : null;
      if (e && e.data && e.data.powerSituation != null) this.helpers.removeEntity(id);
    }
  },

  // ── Opening tableau (FND-PLAY-ONE-OPENER) ─────────────────────────────────────
  // One staged pocket for the rope beat: rock, derelict, asteroid wall. Ids
  // are session-local and never serialize; resume restages the pocket.

  _openingCast() {
    const ob = this.state && this.state.onboarding;
    return ob && ob.openingCast && !ob.finished ? ob.openingCast : null;
  },

  _openingActor(slot) {
    const cast = this._openingCast();
    if (!cast) return null;
    const id = cast[slot];
    if (id == null || !this.state.entities) return null;
    const entity = this.state.entities.get(id);
    return entity && entity.alive !== false ? entity : null;
  },

  prepareStartingScene(payload = {}) {
    const st = this.state;
    if (!st || st.mode !== 'loading') return false;
    if (st.physicsVenueSession === true) return false;
    if (isRacingCorridorSession(st)) return false;
    if (payload && payload.scenario != null) return false;
    // A Crucible/Swarm launch owns its arena; its run may begin only after this (worker lane).
    if (payload && payload.crucibleLaunch === true) return false;
    const run = st.run;
    if (run && (run.kind === 'survival' || run.kind === 'lab') && run.phase !== 'inactive') return false;
    if (st.settings && st.settings.gameplay && st.settings.gameplay.tutorialHints === false) return false;
    if (!this.helpers || typeof this.helpers.spawnEntity !== 'function') return false;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || player.alive === false || !player.pos) return false;
    const existing = this._preparedCast;
    if (existing && this._preparedCastIsAdoptable(existing)) return true;
    this._releasePreparedCast();
    const cast = { rock: null, derelict: null, asteroid: null };
    const actors = this._createOpeningCast(cast);
    if (!actors) return false;
    this._preparedCast = { state: st, player, cast, actors };
    this._warmScriptedCohort();
    return true;
  },

  // Mid-flight scripted beats spawn real GLB bodies with no lead: the raid raider and
  // trainer fly a reaver_pirate hull, the claims patrol a patrol_lawman, and the first
  // haul's lane-shadow pack (587-first-haul-ambush) a wasp_swarmer. Publish them
  // during 'loading' through the roster warm runway so each entity:spawned kick at the
  // glass is a cache hit; asteroid/wreck/drone/combat exemplars (the raid hauler,
  // throw rock, pickups) ride the handler's own appended families.
  _warmScriptedCohort() {
    const st = this.state;
    const bus = this.bus;
    if (!bus || typeof bus.emit !== 'function' || !st) return;
    const origin = (st.entities && st.entities.get(st.playerId) || {}).pos || { x: 0, z: 0 };
    const opts = { startedTick: st.tick };
    const specs = [];
    const raider = makeEnemySpawnSpec('reaver_pirate', 1, origin, opts);
    if (raider) { raider.id = 'onboarding_warm_raider'; specs.push(raider); }
    const patrol = makeEnemySpawnSpec('patrol_lawman', 1, origin, opts);
    if (patrol) { patrol.id = 'onboarding_warm_patrol'; specs.push(patrol); }
    const wasp = makeEnemySpawnSpec('wasp_swarmer', 1, origin, opts);
    if (wasp) { wasp.id = 'onboarding_warm_wasp'; specs.push(wasp); }
    bus.emit('onboarding:rosterPrewarm', { specs });
  },

  _preparedCastIsAdoptable(prepared) {
    const st = this.state;
    if (!prepared || !st || prepared.state !== st) return false;
    const entities = st.entities;
    if (!entities || typeof entities.get !== 'function') return false;
    if (entities.get(st.playerId) !== prepared.player) return false;
    const cast = prepared.cast;
    const actors = prepared.actors;
    if (!cast || !actors) return false;
    for (const slot of Object.keys(cast)) {
      const actor = actors[slot];
      if (!actor || actor.alive === false || actor.id == null) return false;
      if (entities.get(actor.id) !== actor) return false;
    }
    return true;
  },

  _discardPreparedCast(prepared) {
    const actors = prepared && prepared.actors;
    if (!actors) return;
    const entities = this.state && this.state.entities;
    const player = this.state && this.state.player;
    for (const slot of Object.keys(actors)) {
      const actor = actors[slot];
      if (!actor || actor.id == null) continue;
      if (!entities || entities.get(actor.id) !== actor) continue;
      if (this.helpers && typeof this.helpers.removeEntity === 'function') {
        this.helpers.removeEntity(actor.id);
      }
      if (player && player.targetId === actor.id) player.targetId = null;
    }
  },

  _releasePreparedCast(removeActors = true) {
    const prepared = this._preparedCast;
    this._preparedCast = null;
    if (prepared && removeActors) this._discardPreparedCast(prepared);
  },

  _beginOpeningCast() {
    const st = this.state;
    const ob = st.onboarding;
    const prepared = this._preparedCast;
    this._preparedCast = null;
    if (!ob || ob.openingCast) {
      if (prepared) this._discardPreparedCast(prepared);
      return;
    }
    const adopted = this._preparedCastIsAdoptable(prepared);
    if (prepared && !adopted) this._discardPreparedCast(prepared);
    ob.openingCast = adopted ? prepared.cast : { rock: null, derelict: null, asteroid: null };
    ob.castStaged = true;
    ob.storeSentence = freshStoreSentenceState();
    if (!adopted) this._spawnOpeningCast();
  },

  // PQ-163.03 dock delivery tick (HIDDEN_KEEPALIVE_SERVICES row, presentationFreeze.js). The
  // dock freeze skips every non-keepalive system, so update()'s flight-side caller cannot run
  // while berthed — this is the dock-side caller the deferral waits for: registry.step's frozen
  // branch hands it the once-only gate, and attentionAdmits admits exactly here (a docked
  // Adventure is not the flight glass). ui.docked keeps it silent under every other freeze.
  dockSentenceKeepalive(_dt, state) {
    const st = state || this.state;
    if (!st || !st.ui || st.ui.docked !== true) return;
    this._offerStoreSentence();
  },

  // PQ-163.03: the store-page sentence is offered to the admitted dock surface — the berth
  // comms receipt — and stamped `shown` only when that surface reports it presented
  // ('firsthour:sentencePresented'). The flight one-voice floor never carries it: the
  // arbiter is frozen while berthed, so a queued line could only speak after launch, over
  // the very glass the admission check exists to protect. Never hudAttention.
  _offerStoreSentence() {
    const ob = this.state && this.state.onboarding;
    if (!ob) return;
    if (!ob.storeSentence) ob.storeSentence = freshStoreSentenceState();
    if (ob.storeSentence.shown) return;
    if (!attentionAdmits(this.state, {
      source: 'tutorial',
      kind: 'info',
      text: STORE_FLIGHT_SENTENCE,
    })) return;
    // Re-offered until presented: the lane hop to the dock surface is asynchronous, and the
    // presenter dedupes on the offer id, so repeats while the receipt is still hidden are
    // harmless — an offer the surface cannot draw is not delivery.
    this.bus.emit('firsthour:sentenceOffer', {
      id: 'firsthour:sentence',
      channel: 'tutorial',
      kind: 'info',
      text: STORE_FLIGHT_SENTENCE,
    });
  },

  // The admitted dock surface painted the line: stamp it, log/speak it through the tutorial
  // channel (instructor audio + tutorialLog), then emit the once-only funnel receipt.
  _onStoreSentencePresented() {
    const st = this.state;
    const ob = st && st.onboarding;
    const rec = ob && ob.storeSentence;
    if (!rec || rec.shown) return;
    const atS = st.simTime || 0;
    rec.shown = true;
    rec.shownAt = atS;
    this._sayTutorial(STORE_FLIGHT_SENTENCE, { visual: false });
    this.bus.emit('firsthour:sentence', buildFirstHourSentenceEvent(atS));
  },

  _stampStoreClause(leftoverKey) {
    const rec = this.state && this.state.onboarding && this.state.onboarding.storeSentence;
    if (!rec) return;
    stampStoreClause(rec, leftoverKey, this.state.simTime || 0);
  },

  _createOpeningCast(cast) {
    const st = this.state;
    const player = st.entities && st.entities.get(st.playerId);
    if (!cast || !player || !player.pos
      || !this.helpers || !this.helpers.spawnEntity) return null;
    // Opening only. A restored lesson away from the harbour keeps its seeded bearing.
    const berth = st.entityList?.find(e => e.alive !== false && e.type === 'station'
      && e.data?.stationId === 'station_helios' && e.pos);
    const specs = makeRescueCastSpecs(player.pos, () => onboardingRandom(st), {
      beside: Number.isFinite(player.rot) ? player.rot : null,
      clearOf: berth?.pos,
    });
    makeRescueRockTowable(specs.rock);
    const actors = {};
    for (const slot of Object.keys(specs)) {
      const spawned = this.helpers.spawnEntity(specs[slot]);
      actors[slot] = spawned || null;
      cast[slot] = spawned && spawned.id != null ? spawned.id : null;
      if (spawned && spawned.data && slot === 'derelict') {
        spawned._invulnUntil = Infinity;
      }
    }
    return actors;
  },

  // Continue carries the three staged pocket bodies as saved rows; adopt those exact
  // carriers instead of spawning a fresh tableau under new ids.
  _adoptRestoredOpeningCast() {
    const st = this.state;
    const ob = st && st.onboarding;
    if (!ob || !st.entities) return false;
    const sector = st.world && st.world.currentSectorId;
    const found = {};
    for (const entity of st.entityList || []) {
      const data = entity && entity.data;
      if (!entity || entity.alive === false || !data || data.onboarding !== true || data.rescue !== true) continue;
      const home = entity.homeSectorId || data.homeSectorId;
      if (home && sector && home !== sector) continue;
      if (data.rescueRole === 'rock') found.rock = entity;
      else if (data.rescueRole === 'derelict') found.derelict = entity;
      else if (data.rescueRole === 'asteroid') found.asteroid = entity;
    }
    if (!found.rock || !found.derelict || !found.asteroid) return false;
    ob.openingCast = { rock: found.rock.id, derelict: found.derelict.id, asteroid: found.asteroid.id };
    ob.castStaged = true;
    this._derelictId = found.derelict.id;
    this._derelictBody = found.derelict;
    this._derelictGeneration = occupantGenerationOf(found.derelict);
    return true;
  },

  _spawnOpeningCast() {
    const st = this.state;
    const ob = st.onboarding;
    if (!ob) return;
    if (!ob.openingCast) ob.openingCast = { rock: null, derelict: null, asteroid: null };
    ob.castStaged = true;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || !player.pos || !this.helpers || !this.helpers.spawnEntity) return;
    // Remove any previous tableau before staging a fresh one (retry recovery, never a dupe).
    this._removeOpeningCast();
    this._createOpeningCast(ob.openingCast);
  },

  _removeOpeningCast() {
    const cast = this.state && this.state.onboarding && this.state.onboarding.openingCast;
    if (!cast) return;
    const player = this.state && this.state.player;
    for (const slot of Object.keys(cast)) {
      const id = cast[slot];
      // An adopted swing substitute is a world body the rail does not own — drop the
      // pointer, never the entity.
      const entity = id != null && this.state.entities ? this.state.entities.get(id) : null;
      if (id != null && this.helpers && typeof this.helpers.removeEntity === 'function'
        && (!entity || (entity.data && entity.data.rescue === true))) {
        this.helpers.removeEntity(id);
      }
      if (player && id != null && player.targetId === id) player.targetId = null;
      cast[slot] = null;
    }
  },

  // ── Range pointer & funnel (PQ-163.01 — "The Range is the door") ─────────────────────
  _onLatchPointer(payload) {
    const ob = this.state && this.state.onboarding;
    if (!ob || ob.finished) return;
    if (!ob.firstLatchDone) {
      ob.firstLatchDone = true;
      ob.firstLatchAt = this.state.simTime || 0;
      this._emitMilestone('attach', { beat: ob.currentBeat >= 0 ? BEATS[ob.currentBeat].key : null });
      ob.rangePromptActive = true;
      ob.pointedAtRange = true;
      ob.rangePrompt = RANGE_POINTER_LINE;

      this.bus.emit('onboarding:rangePrompt', {
        active: true,
        text: RANGE_POINTER_LINE,
        atS: ob.firstLatchAt,
        targetId: payload && payload.targetId,
      });
      this._refreshBeatPanel();
    }
  },

  _onRangeOpened(payload) {
    const ob = this.state && this.state.onboarding;
    if (!ob) return;
    const atS = Number.isFinite(payload && payload.atS) ? payload.atS : (this.state.simTime || 0);
    const fromPrompt = Boolean(payload && payload.fromPrompt);
    ob.rangeOpened = true;
    ob.rangeOpenedAt = atS;
    if (fromPrompt) {
      ob.rangeOpenedFromPrompt = true;
      ob.rangeOpenedFromPromptAt = atS;
      ob.rangePromptActive = false;
      ob.pointedAtRange = false;
    }
    ob.rangeFunnel = {
      opened: true,
      openedAt: atS,
      fromPrompt,
      rungId: (payload && payload.rungId) || null,
      rungIndex: payload && payload.rungIndex != null ? payload.rungIndex : 0,
    };

    this._refreshBeatPanel();
  },

  // A whipped lesson rock through the cast derelict completes the rope beat:
  // the folded swing's own payoff, on the production whip stream.
  _onOpeningWhipImpact(payload) {
    const ob = this.state && this.state.onboarding;
    if (!ob || BEATS[ob.currentBeat]?.key !== 'rope' || ob.beatDoneAt.rope != null || !payload) return;
    const cast = this._openingCast();
    if (!cast) return;
    if (payload.targetId === cast.rock && payload.victimId === cast.derelict) {
      this._completeRopeBeat();
    }
  },

  // The folded swing's payoff: scrap shakes loose off the wreck and the store
  // sentence's swing clause stamps, exactly as the rescue rail's done did.
  _ropeSwingPayoff() {
    const cast = this._openingCast();
    const derelict = cast ? this._openingActor('derelict') : null;
    if (derelict) this._dropSwingScrap(derelict);
    else this._dropDerelictSalvage();
    this._stampStoreClause('swing');
  },

  _completeRopeBeat() {
    const ob = this.state && this.state.onboarding;
    if (!ob || ob.beatDoneAt.rope != null) return;
    this._ropeSwingPayoff();
    this._beatDone(BEATS.find((beat) => beat.key === 'rope'));
    this._refreshBeatPanel();
  },

  // Proximity DONE for the folded swing on the 0.2 s tick: a rock released
  // after a tight reel that crosses the wreck at speed completes the rope
  // beat. A gone lesson rock is not a fail — _resolveProximityDone adopts or
  // restages the nearest loose throwable (retry, never a wall).
  _resolveOpeningSwing() {
    const ob = this.state && this.state.onboarding;
    if (!ob || ob.finished || BEATS[ob.currentBeat]?.key !== 'rope' || ob.beatDoneAt.rope != null) return;
    if (ob.tetherReeled !== true) return;
    const cast = this._openingCast();
    if (!cast) return;
    const rock = this._openingActor('rock');
    const derelict = this._openingActor('derelict');
    if (!rock || !derelict) return;
    const held = rescuePlayerLatchedTo(this.state, this.state.playerId, rock.id);
    if (held) return;
    if (trackedOpeningTicket(this.state)) return;
    if (rescueRockHitDerelict(rock, derelict, RESCUE_ROCK_HIT_MIN_SPEED_WU)) {
      this._completeRopeBeat();
      return;
    }
    // Player-scale tolerance: a close shake-down pass at speed also counts —
    // the lesson is cutting the rock across the wreck, and a near-pass
    // shakes it just the same.
    const dWreckRock = Math.hypot(rock.pos.x - derelict.pos.x, rock.pos.z - derelict.pos.z);
    const rockSpeed = Math.hypot(Number(rock.vel && rock.vel.x) || 0, Number(rock.vel && rock.vel.z) || 0);
    if (dWreckRock <= 70 && rockSpeed >= RESCUE_ROCK_HIT_MIN_SPEED_WU) {
      this._completeRopeBeat();
    }
  },

  // OPENING-1b folded in: the first real throw of the lesson rock completes
  // the rope beat. Waiting for latch -> reel -> cut -> contact stranded
  // pilots whose throw sailed past the wreck; the throw is the lesson.
  _onFirstThrow(p) {
    const ob = this.state && this.state.onboarding;
    if (!ob || ob.finished || BEATS[ob.currentBeat]?.key !== 'rope' || ob.beatDoneAt.rope != null) return;
    if (!practiceRock(this, this._liveTrainingDerelict())) return;
    this._completeRopeBeat();
  },

  _respawnOpeningRock() {
    const st = this.state;
    const cast = st.onboarding && st.onboarding.openingCast;
    if (!cast || !this.helpers || !this.helpers.spawnEntity) return;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || !player.pos) return;
    const oldId = cast.rock;
    // Same adoption guard as _removeOpeningCast: a world rock borrowed for
    // the swing is released, never deleted, before the authored retry.
    const oldEntity = oldId != null && st.entities ? st.entities.get(oldId) : null;
    if (oldId != null && typeof this.helpers.removeEntity === 'function'
      && (!oldEntity || (oldEntity.data && oldEntity.data.rescue === true))) {
      this.helpers.removeEntity(oldId);
    }
    const specs = makeRescueCastSpecs(player.pos, () => onboardingRandom(st));
    makeRescueRockTowable(specs.rock);
    const speed = Math.hypot(Number(player.vel?.x) || 0, Number(player.vel?.z) || 0);
    const clearance = (specs.rock.radius || 0) + 30;
    const placement = rescueSlotRespawnTransform('rock', player.pos, {
      derelict: this._openingActor('derelict'),
      course: speed > 20 ? Math.atan2(player.vel.z, player.vel.x) : player.rot,
      speed,
      isClear: (seat) => !(st.entityList || []).some((e) => e && e.alive !== false && e.pos && e.collides !== false
        && Math.hypot(e.pos.x - seat.x, e.pos.z - seat.z) < clearance + (Number(e.radius) || 0)),
    }, () => onboardingRandom(st));
    if (placement && specs.rock) {
      specs.rock.pos = placement.pos;
      specs.rock.vel = placement.vel;
    }
    const spawned = this.helpers.spawnEntity(specs.rock);
    cast.rock = spawned && spawned.id != null ? spawned.id : null;
    if (spawned) {
      this._derelictId = spawned.id;
      this._derelictBody = spawned;
      this._derelictGeneration = occupantGenerationOf(spawned);
    }
  },

  // The lesson rock is expendable: any loose throwable in reach stands in,
  // and ids follow it so latch, waypoint and kill reads stay honest. An
  // adopted body is the world's, not the tableau's: respawn/removal never
  // delete it. An empty pocket restages the authored rock — retry, no wall.
  _borrowPracticeRock(origin, reach) {
    const cast = this._openingCast();
    const substitute = cast && this._nearestSwingThrowable(origin, reach, cast.rock);
    if (!substitute) return false;
    this._adoptPracticeRock(substitute);
    return true;
  },

  _adoptPracticeRock(body) {
    const st = this.state;
    const cast = st.onboarding && st.onboarding.openingCast;
    if (!cast) return;
    const old = cast.rock != null && st.entities ? st.entities.get(cast.rock) : null;
    if (old && old !== body && old.data?.rescueRole === 'rock' && old.data.rescue === true
      && !rescuePlayerLatchedTo(st, st.playerId, old.id)) this.helpers?.removeEntity?.(old.id);
    cast.rock = this._derelictId = body.id;
    this._derelictBody = body;
    this._derelictGeneration = occupantGenerationOf(body);
    st.onboarding.tetherReeled = false;
  },

  _nearestSwingThrowable(origin, reach = 1800, skipId = null) {
    const st = this.state;
    if (!st || !origin) return null;
    let best = null;
    let bestD = reach;
    const asteroids = indexedTypeScan(st, 'asteroids');
    const wrecks = indexedTypeScan(st, 'wrecks');
    for (const lane of asteroids === wrecks ? [asteroids] : [asteroids, wrecks]) for (const e of lane) {
      if (e?.id === skipId || !loosePracticeMass(e) || !isThrowableRock(e)) continue;
      const dist = Math.hypot(e.pos.x - origin.x, e.pos.z - origin.z);
      if (dist < bestD) { bestD = dist; best = e; }
    }
    return best;
  },

  // The vacuum shows itself: swinging the rock through the derelict shakes loose scrap.
  _dropSwingScrap(derelict) {
    const st = this.state;
    if (!derelict || !derelict.pos || !this.helpers || !this.helpers.spawnEntity) return;
    for (let i = 0; i < 2; i++) {
      const ang = onboardingRandom(st) * Math.PI * 2;
      const sp = 12;
      this.helpers.spawnEntity({
        type: 'pickup',
        pos: { x: derelict.pos.x + Math.cos(ang) * 10, z: derelict.pos.z + Math.sin(ang) * 10 },
        vel: { x: Math.cos(ang) * sp, z: Math.sin(ang) * sp },
        radius: 2.2,
        data: { kind: 'cargo', commodityId: 'cmdty_salvage_electronics', amount: 1, despawnAt: (st.simTime || 0) + 60 },
      });
    }
  },

  // ── Raid beat (thesis-first route) — the enemy becomes a projectile ──────────────────
  // A real raider is working over a civilian hauler beside the rescue wall. The taught swing
  // applies unchanged: latch the raider, reel, orbit for speed, release at the rock. Whip
  // recoil + tumble contact can finish him. An ordinary kill or a clean getaway also counts.

  _raid() {
    const ob = this.state && this.state.onboarding;
    return ob && ob.raid && ob.raid.active && !ob.finished ? ob.raid : null;
  },

  _raidActor(slot) {
    const raid = this._raid();
    if (!raid) return null;
    const id = raid.ids && raid.ids[slot];
    if (id == null || !this.state.entities) return null;
    const entity = this.state.entities.get(id);
    if (slot === 'wing' && !(entity && entity.data && entity.data.onboardingRaidWing === true)) return null;
    if (slot === 'throwRock' && !this._isRaidThrowRock(raid, entity)) return null;
    return entity && entity.alive !== false ? entity : null;
  },

  _adoptRestoredRaidCast() {
    const state = this.state;
    const raid = this._raid();
    const player = state.entities?.get(state.playerId);
    if (!raid) return false;
    const sector = state.world?.currentSectorId;
    const mirror = state.player?.tether;
    const line = mirror?.active && state.combat?.attachments?.byId?.[mirror.attachmentId];
    // The physical endpoints are remapped before save:loaded; the HUD mirror is repaired later.
    const held = line?.id === mirror?.attachmentId && line?.state === 'active'
      && line.ownerId === state.playerId && player?.alive !== false
      && line.ownerGeneration != null && line.ownerGeneration === occupantGenerationOf(player)
      ? state.entities.get(line.targetId) : null;
    const selected = {};
    for (const entity of state.entities?.values?.() || []) {
      const data = entity.data;
      const home = entity.homeSectorId || data?.homeSectorId;
      if (entity.alive === false || entity.id === state.playerId || entity.isPlayer === true
        || entity.playerOwned === true || data?.playerOwned === true || data?.controlLease
        || data?.onboarding !== true || (home && sector && home !== sector)
        || !Number.isFinite(entity.pos?.x) || !Number.isFinite(entity.pos?.z)) continue;
      let slot;
      if (entity.type === 'ship' && data.onboardingRaid === true && data.ai?.passive === true) slot = 'raider';
      else if (entity.type === 'ship' && data.onboardingRaidWing === true && !raid.wingDone) slot = 'wing';
      else if (entity.type === 'asteroid' && data.raidRole === 'throwRock'
        && data.typeId === 'ast_raid_throw_rock') slot = 'throwRock';
      else if (entity.type === 'drone' && data.raidRole === 'hauler') slot = 'hauler';
      else continue;
      const heldLife = slot === 'raider' && entity === held && line.targetGeneration != null
        && line.targetGeneration === occupantGenerationOf(entity);
      const distance = heldLife ? -1 : Math.hypot(entity.pos.x - (player?.pos?.x ?? 0), entity.pos.z - (player?.pos?.z ?? 0));
      if (!selected[slot] || distance < selected[slot].distance) selected[slot] = { entity, distance };
    }
    const raider = selected.raider?.entity;
    const rock = raider ? selected.throwRock?.entity : null;
    raid.ids = {
      raider: raider?.id ?? null,
      wing: selected.wing?.entity.id ?? null,
      throwRock: rock?.id ?? null,
      hauler: raider ? selected.hauler?.entity.id ?? null : null,
    };
    raid.throwRockGeneration = occupantGenerationOf(rock);
    raid.lastWhipAt = null;
    // _resolveRaidDone restores just the missing target rock on the first eligible flight tick.
    return !!raider;
  },

  _isRaidThrowRock(raid, entity) {
    return entity?.type === 'asteroid' && entity.data?.onboarding === true && entity.data.raidRole === 'throwRock'
      && (raid.throwRockGeneration == null || occupantGenerationOf(entity) === raid.throwRockGeneration);
  },

  _enterRaidBeat() {
    const st = this.state;
    const ob = st.onboarding;
    if (!ob) return;
    // Scenario slices (47-A harness, lab boots) keep their own cast: resolve the beat silently
    // so the drill advances without staging anything.
    if (!ob.castStaged) {
      ob.beatDoneAt.raider = st.simTime || 0;
      return;
    }
    ob.raid = {
      active: true,
      enteredAt: st.simTime || 0,
      ids: { raider: null, hauler: null, throwRock: null },
      lastWhipAt: null,
      gunKills: 0,
    };
    this._spawnRaidCast();
  },

  _spawnRaidCast(opts = {}) {
    const st = this.state;
    const clinic = opts.clinic === true || !!(st.onboarding.pace && st.onboarding.pace.swing.clinicOpenedAtS != null && st.onboarding.pace.swing.clinicLesson === 'raid');
    const raid = this._raid();
    if (!raid || !this.helpers || !this.helpers.spawnEntity) return;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || !player.pos) return;
    this._removeRaidActors({ wing: opts.wing });
    // Reuse the rescue wall's bearing so the release line reads: raider between the player and
    // the big rock, the hauler dressed just off the raider's beam.
    const wall = st.onboarding.openingCast?.asteroid != null
      ? st.entities.get(st.onboarding.openingCast.asteroid)
      : null;
    const ang = wall && wall.pos
      ? Math.atan2(wall.pos.z - player.pos.z, wall.pos.x - player.pos.x)
      : onboardingRandom(st) * TAU;
    const at = (range, bearing) => ({
      x: player.pos.x + Math.cos(ang + bearing) * range,
      z: player.pos.z + Math.sin(ang + bearing) * range,
    });
    const raiderRange = clinic ? RAID_CLINIC_RAIDER_OFFSET_WU : RAID_RAIDER_OFFSET_WU;
    const raiderPos = at(raiderRange, 0);
    const haulerPos = at(RAID_HAULER_OFFSET_WU, 0.5);
    const raiderSpec = claimJumperSpec(false, raiderPos, st.tick);
    if (raiderSpec) {
      const raider = this.helpers.spawnEntity(raiderSpec);
      raid.ids.raider = raider && raider.id != null ? raider.id : null;
    }
    // X-02 — the Claim Jumper's wing. It stages off the tow on every non-clinic stage,
    // holds fire until the line latches, and once it has fled or died it never returns
    // (raid.wingDone). A kept slot (gun-kill/drift restage) is not re-spawned.
    if (!clinic && !raid.wingDone && raid.ids.wing == null) {
      const wingSpec = claimJumperSpec(true, at(480, -0.6), st.tick);
      if (wingSpec) {
        const wing = this.helpers.spawnEntity(wingSpec);
        raid.ids.wing = wing && wing.id != null ? wing.id : null;
      }
    }
    // A throw-target rock right downrange of the raider: the tow pass distance stays short
    // and readable, and the thrown body always has a solid near its release line.
    this._spawnRaidThrowRock(raid, at(raiderRange + (clinic ? RAID_CLINIC_ROCK_GAP_WU : RAID_ROCK_GAP_WU), 0));
    const hauler = this.helpers.spawnEntity({
      type: 'drone',
      name: 'Nervous Hauler',
      team: 2,
      factionId: 'faction_free',
      pos: haulerPos,
      vel: { x: 0, z: 0 },
      radius: 12,
      mass: 260,
      hull: 900,
      hullMax: 900,
      data: {
        weapons: [],
        ai: { passive: true, roe: 'hold_fire', spawnContext: 'onboarding_raid', motive: 'flee' },
        onboarding: true, raidRole: 'hauler',
      },
    });
    raid.ids.hauler = hauler && hauler.id != null ? hauler.id : null;
    raid.lastWhipAt = null;
  },

  _spawnRaidThrowRock(raid, pos) {
    const rock = this.helpers?.spawnEntity?.({
      type: 'asteroid',
      pos,
      vel: { x: 0, z: 0 },
      radius: RAID_ROCK_RADIUS_WU,
      mass: 4000,
      hull: 5000,
      hullMax: 5000,
      // The lesson uses a fixed target that passing traffic cannot knock out of the arena.
      physicsBody: { dynamic: false, radius: RAID_ROCK_COLLIDER_RADIUS_WU },
      data: {
        onboarding: true, raidRole: 'throwRock',
        typeId: 'ast_raid_throw_rock',
      },
    });
    if (rock?.id == null) return;
    raid.ids.throwRock = rock.id;
    raid.throwRockGeneration = occupantGenerationOf(rock);
  },

  _restoreRaidThrowRock(raid, player, raider) {
    const state = this.state;
    const sector = state.world?.currentSectorId;
    const raiderSector = raider.homeSectorId || raider.data?.homeSectorId;
    if ((state.mode && state.mode !== 'flight') || (sector && raiderSector && sector !== raiderSector)) return;
    const swing = state.onboarding.pace?.swing;
    const clinic = swing?.clinicOpenedAtS != null && swing.clinicLesson === 'raid';
    const gap = clinic ? RAID_CLINIC_ROCK_GAP_WU : RAID_ROCK_GAP_WU;
    const dx = raider.pos.x - player.pos.x;
    const dz = raider.pos.z - player.pos.z;
    const bearing = dx || dz ? Math.atan2(dz, dx) : (player.rot || 0);
    const proposed = { x: raider.pos.x + Math.cos(bearing) * gap, z: raider.pos.z + Math.sin(bearing) * gap };
    const reserved = [];
    forEachDressingRow(state, row => {
      if (row.collides && (!row.homeSectorId || !sector || row.homeSectorId === sector)) reserved.push(row);
    });
    const pos = findSwarmArrival(state, proposed, RAID_ROCK_COLLIDER_RADIUS_WU, { anchor: raider.pos, reserved });
    if (pos) this._spawnRaidThrowRock(raid, pos);
  },

  // opts.wing: 'keep' leaves the live wing armed as it stands (gun-kill/drift restage);
  // 'disarm' leaves it but puts it back on hold_fire (player-death restage); anything
  // else — including the bare call _finish/_teardown make — removes every slot.
  _removeRaidActors(opts = {}) {
    const raid = this.state && this.state.onboarding && this.state.onboarding.raid;
    if (!raid || !raid.ids) return;
    const player = this.state && this.state.player;
    for (const slot of Object.keys(raid.ids)) {
      const id = raid.ids[slot];
      if (slot === 'wing' && (opts.wing === 'keep' || opts.wing === 'disarm')) {
        if (opts.wing === 'disarm' && id != null && this.state.entities) {
          const wing = this.state.entities.get(id);
          // The same stamp gate _raidActor, _onRaidKilled, and the bare removal path below
          // enforce: entity ids recycle through freeIds, so a kept slot can name a foreign
          // hull wearing the routed wing's old id — it keeps its own orders and never takes
          // a stand-down the beat never authored.
          if (wing && wing.data && wing.data.onboardingRaidWing === true && wing.data.ai) {
            // A wing that already left honestly keeps its exit record through the restage —
            // restamping its FLEE/DISENGAGE as a LOITER would park a routed hull mid-field
            // instead of letting it finish running. wingDone is the same retirement: the
            // scripted 'onboarding_raid:withdrawn' DISENGAGE is no _raidWingExited shape, but
            // a wing the beat already released must finish running all the same. A merely
            // disengaged wing stands down.
            if (!raid.wingDone && !this._raidWingExited(wing)) {
              wing.data.ai.roe = 'hold_fire';
              // Stand the wing down with its record, not just its guns: a live 'onboarding_raid:'
              // ATTACK_RUN would keep overriding the squad's FOCUS and the silent hull would keep
              // stalking the player it can no longer shoot.
              wing.data.ai.activity = normalizeActivity({
                kind: ActivityKind.LOITER,
                reason: 'onboarding_raid:standdown',
                anchor: wing.pos,
                leashRadius: 0,
                startedTick: this.state.tick | 0,
                targetId: null,
              });
            }
            wing.data.ai.forcePlayerTarget = false;
            wing.data.ai.huntPlayer = false;
            const combat = wing.data.combat || (wing.data.combat = {});
            combat.targetId = null;
            if (combat.lockTarget === this.state.playerId) combat.lockTarget = null;
          }
        }
        continue;
      }
      // A dead or egressed wing keeps its slot (wingDone guards the respawn), and entity ids
      // recycle — never remove whatever hull now wears that id.
      if (slot === 'wing' && id != null && this.state.entities) {
        const held = this.state.entities.get(id);
        if (!held || !held.data || held.data.onboardingRaidWing !== true) {
          raid.ids[slot] = null;
          continue;
        }
      }
      if (slot === 'throwRock') {
        const rock = this.state.entities?.get(id);
        const owned = this._isRaidThrowRock(raid, rock);
        raid.throwRockGeneration = null;
        if (!owned) {
          raid.ids[slot] = null;
          continue;
        }
      }
      if (id != null && this.helpers && typeof this.helpers.removeEntity === 'function') {
        this.helpers.removeEntity(id);
      }
      if (player && id != null && player.targetId === id) player.targetId = null;
      raid.ids[slot] = null;
    }
  },

  // X-02: what "the wing honestly left" means. markFleeing/markSurrendered — and the custody,
  // surrender-recovery, sanctuary-withdrawal, and parley break-off paths built on the same
  // shape — stamp a durable denial every authority gate keeps honoring for the hull's life:
  // pirateDisengaged, motiveSatisfied, or the pirateDisengage record itself. A bare
  // forceFlee/fsm:'flee' is NOT that record: wingMorale's leader-killed scatter
  // (_wingMoraleUntil) and difficultyDirector's pin-release hold (_pacingFleeUntil) stamp
  // exactly those and are built to expire so the hull re-presses when the shock lapses.
  _raidWingExited(wing) {
    const data = wing && wing.data;
    const ai = data && data.ai;
    if (!ai) return false;
    if (ai.pirateDisengaged === true || ai.motiveSatisfied === true) return true;
    const rec = data.pirateDisengage;
    return !!(rec && (rec.phase === 'flee' || rec.phase === 'surrender'));
  },

  // Adopt that honest rout as the wing's done state: fled is done. Otherwise a later latch
  // would restamp a dead-letter ATTACK_RUN + weapons_free on a hull that can never fire, and
  // the sanctuary identity gate would keep exempting a wing that already left the lesson. A
  // wing merely scattered or paced off is not adopted — its hold lapses and it re-arms.
  _adoptRaidWingExit(raid, wing) {
    const ai = wing && wing.data && wing.data.ai;
    if (!raid || !ai || !this._raidWingExited(wing)) return false;
    raid.wingDone = true;
    // Drop the pins an earlier arming left (markFleeing shape) so the routed hull stops
    // resolving the player as its target anywhere downstream.
    ai.forcePlayerTarget = false;
    ai.huntPlayer = false;
    const combat = wing.data.combat;
    if (combat) {
      if (combat.targetId === this.state.playerId) combat.targetId = null;
      if (combat.lockTarget === this.state.playerId) combat.lockTarget = null;
    }
    return true;
  },

  _onRaidLatched(payload) {
    const raid = this._raid();
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!raid || !ob || !beat || beat.key !== 'raider') return;
    if (payload.targetId !== raid.ids.raider) return;
    // Roping the raider is the whole lesson: the beat ends on this latch and _beatDone sends the wing off.
    this._onBeatEvent('raid:latched', payload);
  },

  _onRaidWhipImpact(payload) {
    const raid = this._raid();
    if (!raid) return;
    if (payload.targetId !== raid.ids.raider && payload.victimId !== raid.ids.raider) return;
    raid.lastWhipAt = this.state.simTime || 0;
    // A solid or crushing Raider impact completes the lesson whether the Raider
    // hit the marked rock free of the line or was still being swung on it.
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!ob || !beat || beat.key !== 'raider') return;
    const wallId = this._raidActor('throwRock')?.id ?? (raid.ids.throwRock == null ? ob.openingCast?.asteroid : null);
    if (payload.victimId !== wallId) return;
    if (payload.rating !== 'solid' && payload.rating !== 'crushing') return;
    if (ob.beatDoneAt.raider == null) {
      this._beatDone(beat);
      const cause = payload.slung === false ? 'towSlam' : 'throwImpact';
      this._emitMilestone('momentumKill', { cause, rating: payload.rating, beat: 'raid' });
    }
  },

  // A release is the throw: stamp it too, because the fatal tumble impact can kill before
  // masslineImpacts' observer scan emits the whip event for that same contact tick.
  _onRaidReleased(payload) {
    const raid = this._raid();
    if (!raid) return;
    if (payload.targetId !== raid.ids.raider) return;
    const raider = this._raidActor('raider');
    const speed = raider && raider.vel
      ? Math.hypot(Number(raider.vel.x) || 0, Number(raider.vel.z) || 0)
      : 0;
    // A dropped line that barely moved is not a throw; anything genuinely moving counts.
    if (speed < RAID_THROW_MIN_SPEED_WU) return;
    raid.lastWhipAt = this.state.simTime || 0;
  },

  _onRaidKilled(payload) {
    const raid = this._raid();
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!raid || !ob || !beat || beat.key !== 'raider' || !payload) return;
    // X-02 review round 9: entity ids recycle through freeIds, and the wing keeps its slot
    // after it leaves (wingDone guards the respawn), so a bare raid.ids.wing match is not
    // proof. A live occupant of that id without the stamp is a foreign hull — its death is
    // not the wing's receipt and its kills are not wing strays. An EMPTY slot still honors
    // the match: a same-tick-swept wing body and a despawned killer leave no occupant, and
    // those receipts are the only honest close the slot gets.
    const wingId = raid.ids.wing;
    const occupant = wingId != null && this.state.entities
      ? this.state.entities.get(wingId) : null;
    const wingIdIsForeign = !!(occupant && (!occupant.data
      || occupant.data.onboardingRaidWing !== true));
    // X-02 review round 10: an UNSET slot is no wing either. ids.wing stays undefined on the
    // clinic stage (and if the wing spawn ever fails), so a shapeless receipt — no dead id, or
    // an uncredited raider kill — would equal it by absence: undefined === undefined latching
    // wingDone or silently counting a "wing stray" the beat never staged. A null slot is the
    // same non-wing. Only a recorded id may close or credit the wing.
    const wingRecorded = wingId != null;
    // X-02: the wing's own death ends its part — never a restage, never a beat result.
    if (wingRecorded && payload.id === wingId && !wingIdIsForeign) { raid.wingDone = true; return; }
    if (payload.id == null || payload.id !== raid.ids.raider || ob.beatDoneAt.raider != null) return;
    const raider = this.state.entities?.get(payload.id);
    if (raider && raider.data?.onboardingRaid !== true) return;
    // X-02 v3: a stray wing round into the towed raider converges like a gun kill — silently,
    // because "the raider broke off" is not what the player did.
    if (wingRecorded && !wingIdIsForeign && (payload.killerId === wingId || payload.ownerId === wingId)) {
      raid.strayKills = (raid.strayKills | 0) + 1;
      if (raid.strayKills >= 2) {
        this._beatDone(beat);
        this._emitMilestone('momentumKill', { cause: 'stray', beat: 'raid' });
      } else {
        this._respawnRaidRaider(null);
      }
      return;
    }
    const credited = payload.killerId === this.state.playerId || payload.ownerId === this.state.playerId;
    if (!credited) { this._respawnRaidRaider('The raider broke off.'); return; }
    const now = this.state.simTime || 0;
    const fromThrow = raid.lastWhipAt != null && (now - raid.lastWhipAt) <= RAID_WHIP_KILL_WINDOW_S;
    if (fromThrow) {
      this._beatDone(beat);
      this._emitMilestone('momentumKill', { cause: 'throw', beat: 'raid' });
      return;
    }
    // Do not resurrect a paid-for kill or award a momentum stunt for gunfire.
    raid.gunKills += 1;
    this._clearRaidLesson(beat, 'Raider down. Dock at Helios.');
  },

  _clearRaidLesson(beat, line) {
    const ob = this.state.onboarding;
    this._beatDone(beat);
    const swing = ob.pace?.swing;
    if (swing?.pendingLesson === 'raid') {
      swing.pendingAtS = null;
      swing.pendingLesson = null;
    }
    ob.beatAction = line;
    this._clearObjectiveWaypoint();
    this._sayTutorial(line);
    this._refreshBeatPanel();
  },

  _respawnRaidRaider(line, opts = {}) {
    const raid = this._raid();
    if (!raid) return;
    this._spawnRaidCast({ wing: opts.wing || 'keep' });
    if (line) {
      this.state.onboarding.beatAction = line;
      this._sayTutorial(line);
    }
    this._refreshBeatPanel();
  },

  _onRaidPlayerDeath() {
    const raid = this._raid();
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!raid || !beat || beat.key !== 'raider') return;
    // The wing survives the restage but stands down until the next first latch.
    this._respawnRaidRaider('Back in one piece. Latch the raider. Swing him into the rock.',
      { wing: 'disarm' });
  },

  // X-02 — the wing fights until the tow teaches its lesson or its own hull says enough:
  // the beat ending, or hull at 30%, tells it to run through the ordinary flee/egress path.
  // It is staged hostile, not morale-immune, so the same doctrine and egress rules apply.
  _stepRaidWing() {
    const raid = this._raid();
    if (!raid || raid.wingDone) return;
    const wing = this._raidActor('wing');
    if (!wing) return;
    // A morale scatter exits honestly through pirateDisengage without touching wingDone —
    // adopt it before the scripted checks so the slot closes within a tick and no later
    // latch can restamp a dead-letter ATTACK_RUN on a routed hull.
    if (this._adoptRaidWingExit(raid, wing)) return;
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    const beatDone = !!(ob && ob.beatDoneAt && ob.beatDoneAt.raider != null)
      || (beat && beat.key !== 'raider');
    const lowHull = wing.hullMax > 0 && (wing.hull / wing.hullMax) <= 0.30;
    if (!beatDone && !lowHull) return;
    raid.wingDone = true;
    if (wing.data && wing.data.ai) {
      wing.data.ai.forceFlee = true;
      wing.data.ai.fsm = 'flee';
      wing.data.ai.roe = 'hold_fire';
      // Retire the authoritative assignment honestly (pirateDisengage markFleeing pattern):
      // a DISENGAGE record kills the FOCUS override and the fire bridge with it — forceFlee is
      // the transient survival order, this is the durable one. The player-target flags go with
      // it: once the wing is running it is no longer hunting the pilot.
      wing.data.ai.forcePlayerTarget = false;
      wing.data.ai.huntPlayer = false;
      // A running hull that has lost sight of the pilot flies to its order's anchor, so the anchor
      // lies far past the exit range, straight away from the pilot: the wing is then still flying
      // while the exit fades it out. A near or own-seat anchor left it parked in reach for good.
      const pilot = this.state.entities?.get?.(this.state.playerId)?.pos || wing.pos;
      const dx = wing.pos.x - pilot.x, dz = wing.pos.z - pilot.z;
      const reach = EGRESS.distanceWu * 5 / (Math.hypot(dx, dz) || 1);
      wing.data.ai.activity = normalizeActivity({
        kind: ActivityKind.DISENGAGE,
        reason: 'onboarding_raid:withdrawn',
        anchor: { x: pilot.x + dx * reach, z: pilot.z + dz * reach },
        leashRadius: 0,
        startedTick: this.state.tick | 0,
        targetId: null,
      });
      const combat = wing.data.combat || (wing.data.combat = {});
      combat.targetId = null;
      if (combat.lockTarget === this.state.playerId) combat.lockTarget = null;
      const intent = wing.data.intent || (wing.data.intent = {});
      intent.fire = false;
      intent.fireGroup = null;
    }
    if (raid.pilotWithdrew) return;
    this.bus.emit('comms:popup', {
      sender: "Claim Jumper's Wing",
      text: "Not for his cut. I'm gone.",
      category: 'hostile',
      ttl: 5,
    });
    this._sayTutorial("He's running. Let him.");
  },

  _resolveRaidDone() {
    const raid = this._raid();
    const ob = this.state.onboarding;
    const beat = ob && BEATS[ob.currentBeat];
    if (!raid || !beat || beat.key !== 'raider') return;
    this._stepRaidWing();
    if (ob.beatDoneAt.raider != null) return;
    const raider = this._raidActor('raider');
    if (!raider) {
      // Kill handling stays event-driven (_onRaidKilled) and its emits are synchronous:
      // a slot with no LIVE occupant after them — emptied by a Continue's id wipe, a
      // sweep that never killed, or a cast that never landed — restages the lesson
      // instead of returning forever. A done beat never restages.
      const slotId = raid.ids && raid.ids.raider;
      const occupant = slotId != null && this.state.entities
        ? this.state.entities.get(slotId) : null;
      if (!(occupant && occupant.alive !== false)) {
        this._respawnRaidRaider();
      }
      return;
    }
    const player = this.state.entities && this.state.entities.get(this.state.playerId);
    if (!player?.pos || !raider.pos) return;
    const rock = this._raidActor('throwRock');
    const tetherMirror = this.state.player && this.state.player.tether;
    const towLatched = !!(tetherMirror && tetherMirror.active && tetherMirror.targetId === raider.id);
    const gap = Math.hypot(raider.pos.x - player.pos.x, raider.pos.z - player.pos.z);
    if (!towLatched && gap >= RAID_WITHDRAW_RADIUS_WU && rock?.pos && player.vel && player.alive !== false) {
      const dx = player.pos.x - rock.pos.x;
      const dz = player.pos.z - rock.pos.z;
      const range = Math.hypot(dx, dz);
      if (range >= RAID_WITHDRAW_RADIUS_WU
          && dx * player.vel.x + dz * player.vel.z >= range * RAID_WITHDRAW_SPEED_WU) {
        raid.pilotWithdrew = true;
        this._clearRaidLesson(beat, "You're clear. Dock at Helios.");
        this._emitMilestone('raidWithdrawn');
        return;
      }
    }
    // Breaking morale is a win. Never replace a fleeing hull under the pointer.
    const raiderAi = raider.data && raider.data.ai;
    const raiderFled = raider.alive === false
      ? false
      : raiderAi && (raiderAi.fsm === 'flee'
        || (raiderAi.activity && raiderAi.activity.kind === ActivityKind.DISENGAGE));
    if (!towLatched && (raiderFled || gap > 3000)) {
      this._clearRaidLesson(beat, 'Raider broke off. Dock at Helios.');
    } else if (!rock) {
      this._restoreRaidThrowRock(raid, player, raider);
    }
  },

  // TEACH-10 — the first wanted escalation teaches the stand-down path.
  _onWantedStandDownLesson(payload) {
    if (!payload || payload.wanted !== true || payload.wantedCrossed !== true) return;
    if (!lawfulPatrolOnGlass(this.state)) return;
    this._showHint('firstWantedStandDown',
      'WANTED — cut engines inside a patrol cone to surrender.',
      payload);
  },

  // TEACH-06 — FIELD_ESCAPES had no consumer: the first time a field volume actually owns the
  // player hull, speak that power's authored escape once (player.hints keeps it once per kind per
  // profile). Player-deployed fields exclude their source hull in the kernel, so this can only
  // fire on NPC/environmental traps — a hostile well, an anchor snare, a stranger's cone.
  _teachFieldEscapes() {
    const st = this.state;
    if (!st || !st.player) return;
    const player = st.entities && st.entities.get(st.playerId);
    if (!player || !player.pos) return;
    const snapshot = activeFieldSnapshot(st);
    const hints = st.player.hints || {};
    const profile = this._fieldEscapeProfile
      || (this._fieldEscapeProfile = { id: null, type: null, team: null });
    profile.id = player.id;
    profile.type = player.type;
    profile.team = player.team;
    for (const field of snapshot) {
      // The kernel records a skim sheet by its volume kind ('sheet'); the escape table keys
      // the power id ('skim'). Every other kind is already the power's own key.
      const key = field && field.kind === FIELD_KINDS.SHEET ? 'skim' : (field && field.kind);
      const escape = fieldEscapeOf(key);
      if (!escape || hints['fieldEscape:' + escape.id]) continue;
      if (!fieldContainsPoint(field, player.pos.x, player.pos.z)) continue;
      if (!fieldAffectsBody(field, profile)) continue;
      this._showHint('fieldEscape:' + escape.id, escape.name + ' — ' + escape.sentence);
      return; // one lesson per pass — a stack of fields must not stack toasts in one tick
    }
  },

  /** TEACH-03 — the cadence winch lesson is earned by the first swing that could actually
   *  pump: the line is live and the pair's own technique rating reads 'swing'. A straight
   *  tow, a slack line, or a dead payload never qualifies — and player.hints keeps the
   *  lesson once-per-profile so later swings stay silent. */
  _teachCadencePump() {
    const st = this.state;
    if (!st || !st.player) return;
    if (st.player.hints && st.player.hints.masslineCadenceWinch) return;
    const tether = st.player.tether;
    if (!tether || tether.active !== true || tether.targetId == null) return;
    const owner = st.entities && st.entities.get(st.playerId);
    const payload = st.entities && st.entities.get(tether.targetId);
    if (!owner || !payload || payload.alive === false) return;
    const pair = readCadencePair(owner, payload, Number(tether.restLength) || 0);
    const rated = rateCadenceTechnique(pair, { phase: tether.phase });
    if (rated.technique !== 'swing') return;
    this._showHint('masslineCadenceWinch', firstUseLine('masslineCadenceWinch'), { entityId: tether.targetId });
  },

  /** TEACH-14 — the first swing that loads the rope toward its limit names the release
   *  window. Earned when the pair's technique rating reads 'swing' and line strain or
   *  strain-glow crosses the danger band (STRAIN_GLOW_DANGER_THRESHOLD). Once per profile
   *  via player.hints.masslineReleaseWindow so later swings stay silent. */
  _teachReleaseWindow(payload = null) {
    const st = this.state;
    if (!st || !st.player) return;
    if (st.player.hints && st.player.hints.masslineReleaseWindow) return;
    const tether = st.player.tether;
    if (!tether || tether.active !== true || tether.targetId == null) return;
    if (payload) {
      if ((payload.actorId ?? payload.ownerId) !== st.playerId) return;
      if (payload.ownerId != null && payload.ownerId !== st.playerId) return;
      if (payload.targetId != null && payload.targetId !== tether.targetId) return;
      if (payload.attachmentId != null && payload.attachmentId !== tether.attachmentId) return;
    }
    const owner = st.entities && st.entities.get(st.playerId);
    const targetId = tether.targetId;
    const target = st.entities && st.entities.get(targetId);
    if (!owner || !target || target.alive === false) return;
    const pair = readCadencePair(owner, target, Number(tether.restLength) || 0);
    const rated = rateCadenceTechnique(pair, { phase: tether.phase });
    if (rated.technique !== 'swing') return;
    const eventRatio = Number(payload && payload.ratio);
    const strain = Math.max(
      Number.isFinite(eventRatio) ? eventRatio : 0,
      Number(tether.strainGlow) || 0,
      Number(tether.strain) || 0,
      Number(tether.load) || 0,
    );
    if (strain < STRAIN_GLOW_DANGER_THRESHOLD && tether.phase !== 'overload') return;
    const label = verbBindingLabel(st, 'tether') || resolveActionLabel(st, 'tether', { empty: 'RELEASE' });
    const text = label
      ? (/[.!?]$/.test(label)
        ? `Line near limit — release early — ${label}`
        : `Line near limit — release early — ${label}.`)
      : 'Line near limit — release early.';
    this._showHint('masslineReleaseWindow', text, { entityId: targetId });
  },

  // SFQ-I008 — on a keyboard the G combat stick is a relative stick whose origin is
  // the cursor, which nothing else says. One hint names the live-bound key and that
  // cursor origin the first time the stick toggles on in flight. The device comes from
  // state.input.promptDevice — worker-visible and kept current by the worker lane (D214) —
  // never the main-thread-only prompt-device flag. A pad names its own toggle button
  // but has no cursor origin to explain, so it stays quiet, and touch (no key to name)
  // stays quiet. While the staged rail owns the voice the lesson parks and speaks once
  // the rail lets go, if the stick is still on.
  _speakCombatStickHint(state) {
    const st = state || this.state;
    if (!st || !st.input) return;
    const on = st.input.autoFire === true;
    if (this._autoFireWasOn == null) {
      // A loaded save or a new game is not the pilot pressing the key: sample the
      // stick where it already is so only a later off-to-on counts as a toggle.
      this._autoFireWasOn = on;
      return;
    }
    const was = this._autoFireWasOn === true;
    this._autoFireWasOn = on;
    if (!on) return;
    const hintsOff = !!(st.settings && st.settings.gameplay && st.settings.gameplay.tutorialHints === false);
    const inFlight = st.mode === 'flight' && !(st.ui && st.ui.docked);
    const survival = !!(st.run && st.run.kind === 'survival' && st.run.phase !== 'inactive');
    const device = st.input.promptDevice === 'gamepad' || st.input.promptDevice === 'touch'
      ? st.input.promptDevice : 'kbm';
    const kbm = device === 'kbm';
    if (!was && inFlight && kbm && !hintsOff && !survival) this._combatStickHintOwed = true;
    if (!this._combatStickHintOwed) return;
    if (st.player && st.player.hints && st.player.hints.combatStickOrigin) {
      this._combatStickHintOwed = false;
      return;
    }
    if (!inFlight || !kbm || hintsOff || survival || this._tutorialRailOwnsVoice()) return;
    const label = verbBindingLabel(st, 'autoFire');
    if (!label) return;
    const text = `${label} — the cursor is the stick's center. Deflect from that center to fly.`;
    this._showHint('combatStickOrigin', text, { shipId: st.playerId });
    if (st.player && st.player.hints && st.player.hints.combatStickOrigin) this._combatStickHintOwed = false;
  },

  // First-use hints for the three powers the opening used to lecture. Each speaks once (the
  // hint ledger keeps it once per profile) and never holds anything; the verb-use event feeds
  // telemetry.
  _noteVerbUse(verb) {
    if (!this.state?.onboarding?.storeSentence) return;
    const atS = this.state.simTime || 0;
    this._stampStoreClause(verb);
    this.bus.emit('verb:used', { verb, atS, prompted: false });
  },

  // Boost is noted once per press, from the sim event or the input edge, whichever lands first.
  _noteBoostEdge() {
    const st = this.state;
    const player = st.entities && st.entities.get(st.playerId);
    const boosting = !!((st.input && st.input.boost) || (player && player.flags && player.flags.boosting));
    if (boosting && !this._boostWas) this._noteVerbUse('boost');
    this._boostWas = boosting;
  },

  _onBoostStart(payload) {
    if (payload && this.state.playerId != null && payload.shipId != null && payload.shipId !== this.state.playerId) {
      return;
    }
    if (this._boostWas) return;
    this._boostWas = true;
    this._noteVerbUse('boost');
  },

  _onFieldDeploy(payload) {
    if (!payload || payload.npc) return;
    const kind = payload.kind;
    if (kind !== 'well' && kind !== 'repulsor') return;
    const source = this.state?.entities?.get ? this.state.entities.get(payload.sourceId) : null;
    const isPlayer = payload.isPlayer
      || payload.sourceId === this.state?.playerId
      || (source && source.ownerId === this.state?.playerId)
      || (!payload.planted && (payload.sourceId == null || payload.sourceId === this.state?.playerId));
    if (!isPlayer) return;
    this._noteVerbUse(kind);
    if (kind === 'well') {
      this._showHint('firstWellDrop', firstUseLine('firstWellDrop') || 'Well deployed. Pull the scrap.', payload);
    } else {
      this._showHint('firstRepulsorDrop', firstUseLine('firstRepulsorDrop') || 'Repulsor out.', payload);
    }
  },

  _onConeToggle(payload) {
    if (!payload || payload.active !== true || payload.npc) return;
    if (payload.sourceId != null && payload.sourceId !== this.state?.playerId) return;
    this._noteVerbUse('cone');
    this._showHint('firstConeOn', firstUseLine('firstConeOn') || 'Cone on.', payload);
  },

  _setObjectiveWaypoint(force) {
    const st = this.state;
    const ob = st.onboarding;
    if (!ob || !ob.active || ob.finished || !st.nav) return;
    // The dock line is kept from the way in. Once the black ship has the sample, stop asking for it.
    if (BEATS[ob.currentBeat]?.key === 'dock' && ob.beatAction?.startsWith(DOCK_SAMPLE_ERRAND)
      && st.missions?.active?.some((m) => m?.storyTag === CONTRACT_47A_B0_TAG
        && m.params?.blackLineTug?.phase === 'lost')) {
      ob.beatAction = taughtVerbLine(st, 'dock', BEATS[ob.currentBeat].line);
    }
    // Entry/recovery stamps are automatic. Do not let them replace a player-selected local course
    // while its own autopilot/ribbon is still active; explicit map course actions can retarget it.
    if (hasPlayerSelectedNavWaypoint(st) || trackedOpeningTicket(st)) {
      const current = BEATS[ob.currentBeat];
      if (current?.key === 'rope') {
        const context = !tetherLessonIsLocal(st, this) ? 'away' : trackedActiveMission(st) ? 'tracked' : 'lesson';
        if (this._tetherCueContext !== context) {
          this._tetherCueContext = context;
          this._refreshBeatPanel();
        }
      }
      return;
    }
    const beat = BEATS[ob.currentBeat];
    const existing = st.nav.waypoint;
    // DEMO-ADV-2 (item 1, review): the seat wrote the first beat's objective before the first
    // frame. While the first-run splash still gates B0 no beat is current, so `beat` is undefined
    // and the tail below read "no target" and nulled the seat — the tracker fell back to the
    // tracked 47-A contract for the splash's whole life, which is the flicker. The seat IS the
    // write the first unblocked tick makes, so leave it standing; the beat's own entry replaces it.
    if (ob.currentBeat < 0) {
      const firstKey = BEATS[0] && BEATS[0].key;
      if (firstKey && existing?.onboarding === true && existing.markerId === `onboarding:${ONBOARDING_MARKER_KEYS[firstKey] || firstKey}`) return;
    }
    if (beat?.key === 'rope') {
      if (ob.beatDoneAt.rope != null) {
        this._clearObjectiveWaypoint();
        return;
      }
      const away = !tetherLessonIsLocal(st, this);
      const tracked = trackedActiveMission(st);
      // Cold Start is tracked automatically. Give the local learner rock the single
      // objective slot until the first latch; the mission itself stays pinned.
      const teachingLatch = ob.beatDoneAt.rope == null
        && tracked?.storyTag === CONTRACT_47A_B0_TAG && tracked.params?.sampleRecovered !== true
        && ob.sampleLed !== true && practiceRock(this, this._liveTrainingDerelict());
      // A job taken mid-rail waits in deferredMissionId and its arrow is cleared on accept
      // (_onMissionAccepted), so yielding to it would leave the slot empty. Yield to a deferred job
      // only once a Track click has put its own arrow up; the 47-A path is unchanged.
      const jobArrowStands = !!tracked && existing?.kind === 'mission' && !existing.onboarding
        && existing.missionId === tracked.id;
      const deferredWithoutArrow = !!tracked && ob.deferredMissionId != null
        && ob.deferredMissionId === tracked.id && !jobArrowStands;
      const yielding = away || (!!tracked && !teachingLatch && !deferredWithoutArrow);
      const context = away ? 'away' : yielding ? 'tracked' : 'lesson';
      if (yielding && existing?.onboarding && existing.markerId === 'onboarding:tether') {
        st.nav.waypoint = null;
      }
      if (this._tetherCueContext !== context) {
        this._tetherCueContext = context;
        this._refreshBeatPanel();
      }
      if (yielding) {
        // While the tracked job is the 47-A recovery, the diamond stays on its bound rock with the
        // contract's own line instead of leaving the marker slot empty.
        const sampleTarget = tracked?.storyTag === CONTRACT_47A_B0_TAG ? this._contract47aSampleTarget() : null;
        if (sampleTarget) {
          st.nav.waypoint = {
            ...buildOnboardingObjectiveWaypoint(beat, sampleTarget),
            reason: 'Bring the 47-A sample to Helios Station',
          };
        }
        return;
      }
    }
    // The raid diamond marks the next physical action. The latch bark is history.
    if (beat && beat.key === 'raider') {
      const raider = this._raidActor('raider');
      if (!raider || ob.beatDoneAt.raider != null) {
        // Any onboarding mark still up here is spent (the raid's own, or the berth just reached).
        // Mid-restore the cast is not adopted yet: the restored waypoint must survive until
        // the stamp can re-derive it from the live cast, exactly as straight play left it.
        if (existing?.onboarding && st.restoreInProgress !== true) {
          st.nav.waypoint = null;
        }
        return;
      }
      // The Rope never throws (owner 2026-12-13): towing, the pilot thrusts past the rock so the
      // Raider swings into it, and a let-go Raider flies on its own swing.
      const line = st.player?.tether;
      const towingRaider = line?.active && line.targetId === raider.id;
      const rock = towingRaider ? this._raidActor('throwRock') : null;
      const target = rock || raider;
      let reason = taughtVerbLine(st, beat.key, beat.line);
      if (rock) {
        const rockDistance = Math.hypot(raider.pos.x - rock.pos.x, raider.pos.z - rock.pos.z);
        if (rockDistance > RAID_THROW_PRACTICE_RANGE_WU) reason = 'Tow back to the rock, or let go and fly away.';
        else if (Math.hypot(raider.vel?.x || 0, raider.vel?.z || 0) < WHIP_IMPACT_SOLID) {
          const chase = isChaseFlight(st);
          const thrust = verbBindingLabel(st, chase ? 'boost' : 'forward');
          reason = `${chase ? 'Boost' : 'Thrust'}${thrust ? ` (${thrust})` : ''} past one side of the rock to swing the Raider into it.`;
        } else reason = taughtVerbLine(st, 'raider:raid:latched', beat.followups[0].line);
      } else if (towingRaider) reason = 'Keep the Raider on the line.';
      else if (line?.active && line.targetId != null) reason = 'Let go of the current rope. Rope the raider.';
      st.nav.waypoint = {
        onboarding: true,
        pos: { x: target.pos.x, z: target.pos.z },
        label: rock ? 'Target rock' : 'Raider',
        reason,
        markerId: 'onboarding:raid',
        markerKind: ONBOARDING_OBJECTIVE_MARKER.markerKind,
        mapLabel: ONBOARDING_OBJECTIVE_MARKER.mapLabel,
      };
      if (rock?.data?.raidRole === 'throwRock' && rock.occupantGeneration != null) {
        st.nav.waypoint.presentationEntityId = rock.id;
        st.nav.waypoint.presentationEntityGeneration = rock.occupantGeneration;
      }
      return;
    }
    // A first-trade accept ends the dock beat's marker: never reclaim the real delivery's route
    // with the old Helios docking marker.
    if (beat && beat.key === 'dock' && ob.recommendedMissionId) {
      if (st.nav.waypoint && st.nav.waypoint.onboarding) st.nav.waypoint = null;
      return;
    }
    // While teaching, reclaim mission/story claims so the opening marker stays onboarding-owned.
    // Automatic stamps reach this point only when no manual nav course owns the waypoint. Mission
    // and story claims still yield to the opening objective while the tutorial is active.
    if (existing && !existing.onboarding && !force) {
      const foreignKind = existing.kind;
      if (foreignKind !== 'mission' && foreignKind !== 'story') return;
    }
    // Only the current physical lesson owns a waypoint; the marker identity stays beat-stable.
    let target = null;
    if (beat && beat.key === 'rope') {
      const derelict = this._liveTrainingDerelict();
      if (derelict) target = { pos: derelict.pos, label: practiceRock(this, derelict) ? 'Loose rock' : 'Derelict' };
    }
    else if (beat && beat.key === 'dock') target = this._findHelios();
    // The job pick waits at the same berth.
    else if (beat && beat.key === 'ticket') target = this._findHelios();
    if (!target || !target.pos) {
      if (existing && existing.onboarding && st.restoreInProgress !== true) st.nav.waypoint = null;
      return;
    }
    // HUD mission tracker reads wp.reason || wp.label as the sole persistent actionable line
    // (hud.js Tutorial Objective branch). Prefer the beat verb in reason; keep short nav label.
    // The loose rock is the game's first instruction (demo route 2026-11-23), so it is stated
    // plainly; the 47-A contract stays tracked underneath and takes the slot back after the latch.
    st.nav.waypoint = buildOnboardingObjectiveWaypoint({
      ...beat,
      line: ob.beatAction || beat.line,
    }, target);
  },

  _clearObjectiveWaypoint() {
    if (this.state && this.state.restoreInProgress === true) return;
    const nav = this.state && this.state.nav;
    if (nav && nav.waypoint && nav.waypoint.onboarding) nav.waypoint = null;
  },

  _findHelios() {
    const byStationId = this.state.entityIndex && this.state.entityIndex.byStationId;
    const indexed = byStationId && typeof byStationId.get === 'function'
      && byStationId.get('station_helios');
    if (indexed && indexed.alive && indexed.type === 'station' && indexed.pos) {
      const name = (indexed.data && (indexed.data.name || indexed.data.stationName)) || 'HELIOS';
      return this._stationObjectiveTarget(indexed, name);
    }
    const list = indexedTypeScan(this.state, 'stations');
    for (const e of list) {
      if (!e || !e.alive || e.type !== 'station' || (e.data && e.data.isGate)) continue;
      if (e.data && e.data.stationId === 'station_helios') {
        const name = e.data.name || e.data.stationName || 'HELIOS';
        return this._stationObjectiveTarget(e, name);
      }
    }
    // Fallback: nearest station.
    const p = this.state.entities.get(this.state.playerId);
    if (!p) return null;
    let best = null, bestD = Infinity;
    for (const e of list) {
      if (!e || !e.alive || e.type !== 'station' || (e.data && e.data.isGate)) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best ? this._stationObjectiveTarget(best, 'Station') : null;
  },

  _stationObjectiveTarget(station, label) {
    const hull = this.state.entities.get(this.state.playerId);
    // The same anchor the [E] chip measures to (one owner: data/collisionProxyManifests.js), so
    // the tracker and the chip cannot quote two distances to one berth.
    const anchor = berthAnchorFor(station, hull);
    return {
      pos: anchor || station.pos,
      label,
      // No targetEntityId here: see buildOnboardingObjectiveWaypoint. The stable stationId is the
      // only identity the berth objective may carry.
      stationId: station && station.data && station.data.stationId ? station.data.stationId : undefined,
    };
  },

  // ---- Tracker view projection ----------------------------------------------------------------
  // The worker rails own no page DOM. The HUD mission tracker paints the actionable objective from
  // nav.waypoint and the voice arbiter speaks the lines; these helpers remain pure view projections
  // (and keep the injected-panel contract used by the planning checks) without touching the page.
  _beatPanelYields() {
    const beat = BEATS[this.state.onboarding?.currentBeat];
    const waypoint = this.state.nav?.waypoint;
    return (beat?.key === 'rope' && (!tetherLessonIsLocal(this.state, this)
        || this.state.onboarding?.beatDoneAt?.rope != null))
      || !!waypoint?.onboarding || hasPlayerSelectedNavWaypoint(this.state)
      || !!trackedOpeningTicket(this.state);
  },

  // Render the current beat into the objective panel.
  // The HUD mission tracker owns the sole persistent actionable verb (via nav.waypoint.reason).
  // This panel yields whenever the HUD owns a spatial lesson; tutorial verbs speak once through the
  // voice arbiter and never become a second persistent command or assistive live region.
  _refreshBeatPanel() {
    if (!this._panel || this._storyMode) return;
    const ob = this.state.onboarding; if (!ob) return;
    const beat = BEATS[ob.currentBeat];
    const stepIndex = TRACKER_BEAT_KEYS.indexOf(beat?.key);
    const step = { index: stepIndex, number: stepIndex + 1, total: TRACKER_BEAT_KEYS.length };
    // Exactly one persistent command surface: spatial lessons use the HUD waypoint; non-spatial
    // lessons (thrust/brake/heat) use this compact panel title.
    const tetherYields = beat?.key === 'rope' && this._tetherCueContext === 'tracked';
    const demoteObjectiveCopy = this._beatPanelYields();

    if (this._kickerLabelEl) {
      const kicker = 'Tutorial';
      if (this._kickerLabelEl.textContent !== kicker) this._kickerLabelEl.textContent = kicker;
    }

    if (this._countEl) {
      const countText = step.number + ' / ' + step.total;
      if (this._countEl.textContent !== countText) this._countEl.textContent = countText;
      const stepLabel = 'step ' + step.number + ' of ' + step.total;
      if (this._countEl.getAttribute('aria-label') !== stepLabel) {
        this._countEl.setAttribute('aria-label', stepLabel);
      }
    }

    if (this._titleEl) {
      const line = tetherYields ? 'Practice roping the wreck.' : beat ? (beat.line || '') : '';
      // Keep textContent in sync for beat tests while hiding the duplicate verb from the visual and
      // assistive trees. The one transient tutorial line already routes through _sayTutorial().
      if (this._titleEl.textContent !== line) this._titleEl.textContent = line;
      if (demoteObjectiveCopy) {
        if (this._titleEl.style.display !== 'none') this._titleEl.style.display = 'none';
        if (this._titleEl.getAttribute('aria-hidden') !== 'true') {
          this._titleEl.setAttribute('aria-hidden', 'true');
        }
      } else {
        if (this._titleEl.style.display === 'none') this._titleEl.style.display = '';
        if (this._titleEl.hasAttribute('aria-hidden')) this._titleEl.removeAttribute('aria-hidden');
      }
    }

    if (this._stepsEl) {
      this._stepsEl.className = 'sf-ob-steps';
      this._stepsEl.innerHTML = '';
      const stepsDoc = this._stepsEl.ownerDocument;
      if (stepsDoc && typeof stepsDoc.createElement === 'function') {
        TRACKER_BEAT_KEYS.forEach((key, i) => {
          const d = stepsDoc.createElement('div');
          const isDone = ob.beatDoneAt?.[key] != null;
          d.className = 'sf-ob-dot' + (isDone ? ' done' : (i === step.index ? ' curr' : ''));
          this._stepsEl.appendChild(d);
        });
      }
    }

    // Range pointer affordance (PQ-163.01 — "The Range is the door").
    // After the first latch, onboarding points at the Range (F4). The panel is
    // pointer-events:none with no click path — the chip is a label, never a button,
    // so it carries no data-action for a dead affordance to advertise.
    if (ob.rangePromptActive) {
      if (!this._rangePromptEl && this._bodyEl) {
        const bodyDoc = this._bodyEl.ownerDocument;
        this._rangePromptEl = bodyDoc && typeof bodyDoc.createElement === 'function'
          ? bodyDoc.createElement('div') : null;
        if (this._rangePromptEl) {
          this._rangePromptEl.className = 'sf-ob-range-prompt';
          this._bodyEl.appendChild(this._rangePromptEl);
        }
      }
      const promptText = ob.rangePrompt || RANGE_POINTER_LINE;
      if (this._rangePromptEl && this._rangePromptEl.textContent !== promptText) {
        this._rangePromptEl.textContent = promptText;
      }
    } else if (this._rangePromptEl) {
      this._rangePromptEl.remove();
      this._rangePromptEl = null;
    }
  },
};

// The swing lesson's rock must be a DYNAMIC body or the tether can never move it:
// physicsAuthority.defaultDynamic only promotes asteroids flagged isChunk/tetherPayload.
// The rock gets tetherPayload so the taught swing is physically possible, not just authored.
function makeRescueRockTowable(rockSpec) {
  if (rockSpec && rockSpec.data) rockSpec.data.tetherPayload = true;
  return rockSpec;
}

// Names one save for the teaching lane. A new game restarts state.rng from the universe seed, so a draw
// there is the same for every save typed with that seed; by the first offer the pilot's own flying has
// told them apart. The stream position is read, never advanced, so no other system's draws move.
function mintLessonToken(state, player) {
  const stream = state.rng?.getState?.();
  return hash32('box-lesson', state.meta?.seed, state.tick, stream?.state, stream?.draws, player.pos.x, player.pos.z);
}

function onboardingRandom(state) {
  if (state && typeof state.rng === 'function') return state.rng();
  const onboardingState = state && state.onboarding && typeof state.onboarding === 'object'
    ? state.onboarding
    : {};
  return drawSeeded(onboardingState, '_rngSeed', hash32(state && state.meta && state.meta.seed, 'onboarding'));
}

// The mass the line actually feels: the physics body's authored mass, else the record's.
// Matches the cadence pair's own read so the rating check and the swing mechanics agree.
function ropeLoadMassT(entity) {
  if (!entity || entity.alive === false) return 0;
  const bodyMass = Number(entity.physicsBody && entity.physicsBody.mass);
  if (Number.isFinite(bodyMass) && bodyMass > 0) return bodyMass;
  const mass = Number(entity.mass);
  return Number.isFinite(mass) && mass > 0 ? mass : 0;
}

// The hitch hint teaches riding a latched hull. It gated on the express liner's
// itinerary flag, so the only ship that could teach it was the rarest one — the
// opening mule and every other ship_mule freight frame could never qualify. Any
// passive civilian on the mule hull (hauler, arclight, tanker, shuttle, express)
// is a real ride; the itinerary flag stays as the contract for future
// non-mule hitchable services.
function isHitchHintTarget(entity) {
  const data = entity && entity.data;
  const ai = data && data.ai;
  return !!(entity && entity.alive !== false
    && entity.team === 2
    && data && (data.defId === 'ship_mule'
      || (data.itinerary && data.itinerary.hitchable === true))
    && ai && ai.passive === true);
}
