// M1.5 readable combat doctrines. Pure deterministic transient records: no world root, RNG stream,
// wall clock, action execution, physics mutation, or presentation ownership lives here.
import {
  ContactKind,
  ManeuverKind,
  ObjectiveKind,
  distance2,
  finite,
  hashUnit,
  memberObservedTarget,
  stableId,
  wrapAngle,
} from './contracts.js';
import { normalizeFactionBehaviorProfile } from './factionBehavior.js';
import { VENT_PRESS_REASON, ventPressRange } from './ventPress.js';
import { SWARM_SPECIALIST_TUNING } from '../data/swarmSpecialists.js';
import { CAPITAL_BOSS_CHOREOGRAPHY } from '../data/combatDefs.js';
import { capitalOpeningAnnouncement, resolveCapitalOpening } from '../combat/subsystems.js';
import { SCISSORWAKE } from '../data/scissorwake.js';
import { validMothlightGunCadence } from '../data/mothlight.js';

export const CombatDoctrineId = Object.freeze({
  INTERCEPTOR_FLYBY: 'interceptor_flyby',
  BRAWLER_COMMIT: 'brawler_commit',
  TETHER_CONTROL_RAIDER: 'tether_control_raider',
  SCISSORWAKE: 'scissorwake',
  FIELD_ANCHOR_CONTROLLER: 'field_anchor_controller',
  RANGED_DISENGAGER: 'ranged_disengager',
  RANGED_STALKER: 'ranged_stalker',
  CAPITAL_BROADSIDE: 'capital_broadside',
  CAPITAL_BROADSIDE_TOLLMAN: 'capital_broadside_tollman',
  CAPITAL_BROADSIDE_ALA: 'capital_broadside_ala',
  ESCORT_SCREEN: 'escort_screen',
  SWARM_PACK: 'swarm_pack',
  PACK_PURSUIT: 'pack_pursuit',
  MINE_LAYER_WAKE: 'mine_layer_wake',
  SHIELD_BREAKER: 'shield_breaker',
  DETONATOR_RUN: 'detonator_run',
});

// CW-TELLS (INV-21 item 3): every attack telegraphs at least 0.6 s (design/overhaul/03_COMBAT.md
// §9, doc 19) — 36 fixed ticks, not the old 0.5 s adventure beat. The Swarm floor below is the
// same number, so the two doors now read one tell clock.
export const DOCTRINE_TELEGRAPH_TICKS = 36;
// S7 — the Crucible Swarm character sheet promises every dangerous ability a visible tell at
// least 0.6 s (36 fixed ticks) before it lands. Cohort hulls carry data.ai.swarmTellFloor
// (stamped at swarm materialization); their cue beats stretch to the floor while adventure
// hulls keep the authored beat (now the same 36-tick floor).
export const SWARM_TELL_FLOOR_TICKS = 36;
export function doctrineTellTicks(record) {
  return record && record.swarmTellFloor === true
    ? Math.max(DOCTRINE_TELEGRAPH_TICKS, SWARM_TELL_FLOOR_TICKS)
    : DOCTRINE_TELEGRAPH_TICKS;
}

const IDS = new Set(Object.values(CombatDoctrineId));
const INTERCEPTOR_STRIKE_MIN_TICKS = 24;
const INTERCEPTOR_STRIKE_MAX_TICKS = 54;
// SF-2b (#4): the strike's max clock only runs once the pass is inside its band. A run that has not
// closed yet keeps closing (bounded by STRIKE_CLOSE_CAP_TICKS) instead of timing out at 290 WU and
// "extending" from a pass that never happened.
const INTERCEPTOR_STRIKE_BAND_WU = 225;
const SWARM_STRIKE_BAND_WU = 180;
const STRIKE_CLOSE_CAP_TICKS = 240;
// SF-2b (#4): an egress leg (extend / breakaway / peel / disengage / escape) must point out of the
// target's reach: its heading is clamped into a cone of this cosine around the away-from-target
// bearing, keeping the run's sweep side. Master followed the current velocity, which on a pass that
// had not crossed yet pointed straight back into the target (wasp extend closed 118 -> 66 WU).
const EGRESS_AWAY_MIN_COS = 0.8;
const EGRESS_PHASES = new Set(['extend', 'breakaway', 'peel', 'disengage', 'escape']);
// Row 491 intent cycle. Every everyday doctrine already flies approach → telegraphed wind-up →
// committed attack → egress; these three sets name those beats so the rest of the AI reads ONE
// vocabulary instead of re-deriving phase lists. They are doctrine STATE, not new behaviors:
//   windup           — the telegraph cue beat. The hull settles onto its attack line (reduced
//                      turn, no weave): the readable pre-attack tell.
//   committed attack — wind-up + the fire/commit phases. The doctrine owns the hull; lateral
//                      reflexes stand down so the pass holds its announced line.
//   exposed recovery — the post-attack egress legs. Guns are already dark (no fireWindow); the
//   hull flies its escape line without maneuver-flavored jinking, so the beat reads as the
//   player's punish window before the next approach begins.
export const WINDUP_PHASES = Object.freeze(new Set([
  'engine_flare', 'charge_cue', 'lance_cue', 'fuse_cue', 'wake_cue', 'spool_cue',
  'field_spool', 'screen_deploy', 'broadside_charge',
]));
export const ATTACK_PHASES = Object.freeze(new Set([
  'strike', 'commit', 'fire_window', 'press', 'anchor_hold', 'broadside_fire',
  'screen_hold', 'shield_dart', 'lance', 'mine_drop', 'attach_window', 'control',
]));
export const EXPOSED_RECOVERY_PHASES = Object.freeze(new Set([
  'extend', 'breakaway', 'escape', 'recover', 'retreat', 'disengage', 'peel',
  'regroup', 'broadside_shift', 'relocate', 'reset',
]));

/** Row 491: the doctrine is mid committed-attack cycle (wind-up or the attack itself). */
export function committedAttackPhase(phase) {
  return WINDUP_PHASES.has(phase) || ATTACK_PHASES.has(phase);
}

/** Row 491: the doctrine is in its exposed post-attack recovery beat. */
export function exposedRecoveryPhase(phase) {
  return EXPOSED_RECOVERY_PHASES.has(phase);
}
const INTERCEPTOR_EXTEND_TICKS = 75;
const INTERCEPTOR_EXTEND_MAX_TICKS = 180;
const INTERCEPTOR_REFORM_TICKS = 45;
// How far a flyby runs before it wheels back. 520 carried the whole pack off-screen at the default
// chase camera, so every pass read as flies leaving and returning; 380 keeps the gap readable
// but the pack in frame.
const INTERCEPTOR_EXTEND_DISTANCE_WU = 380;
// Below this speed the target cannot maneuver out of a re-attack: a parked or drifting craft
// gains nothing from the flyby's long extend leg, so the run wheels straight back into reform.
// Only a CONTROL-dispatched responder takes that shortcut (securityDispatched). Every other
// interceptor stays PQ-140.00's positioning problem and extends-and-returns even past a parked
// player: applied to everyone, the shortcut erased the readable gap between passes whenever the
// player came to rest, which hands-off assisted flight does by design.
const INTERCEPTOR_STATIONARY_TARGET_SPEED = 8;
const BRAWLER_COMMIT_MIN_TICKS = 90;
const BRAWLER_COMMIT_MAX_TICKS = 120;
// The commit drive is a mass-committed charge through a fixed forecast point: the run solves the
// target's position at arrival using a nominal approach speed, then extends well past it so the
// arrival brake can never engage mid-run. A late sidestep leaves the hull blowing through the
// corridor — overshoot and breakaway recovery are the honest consequences.
const BRAWLER_CHARGE_LEAD_SPEED = 160;
const BRAWLER_CHARGE_OVERSHOOT_WU = 420;
// A committed firing corridor allows only bounded correction: the anchor is the true lead at cue
// time, and the window may refine inside ±cap but never re-track a dodge.
const SNIPER_AIM_CORRECTION_RAD = 0.1;
const SNIPER_CORRIDOR_NOMINAL_SPEED = 340;
// LW-03: the committed-approach doctrines telegraph a FIRING lane, not a hull heading. The
// wind-up's first tick stamps the forecast fire solution (the same corridorBearing machinery
// the ranged corridor uses); the whole run — cue, drawn attackLine, and released volley —
// refines only inside a bounded wedge of that line. All three read the same stamp, so the
// warning is the real shot.
//   Cap sizing: a dodge beats the corridor once the target's lateral offset L outgrows the
//   wedge — |fresh - stamped| ≈ atan(L / range). The cue is 30 ticks, so a ~60 WU/s lateral
//   burn puts an early dodge ~30+ WU off the announced line before the run even commits:
//   interceptor_flyby — a crossing pass; honest fire lands early in the strike band
//     (~150-300 WU release range). 0.20 rad keeps a held-course pass inside the wedge while
//     a ~30-45 WU early dodge walks out (30 WU escapes under ~148 WU; 45 WU under ~222).
//   brawler_commit — a mass-committed collision course: the charge itself compresses range,
//     so the same offset subtends far more at release. 0.40 rad is the modest mid-run
//     correction the heavy hull needs to keep a held-course target covered through the pass;
//     a sustained dodge still escapes (~100 WU beats it under ~245 WU).
//   A dodge started only a few ticks before release displaces too little to leave either
//   wedge — that dodge eats the volley.
const INTERCEPTOR_AIM_CORRECTION_RAD = 0.2;
const BRAWLER_AIM_CORRECTION_RAD = 0.4;
// The run corridor spans the wind-up cue and the committed attack phase — the same span the
// ranged corridor gets across charge_cue -> fire_window. Membership is checked against the
// record's doctrine id so shared phase names (swarm engine_flare/strike, detonator commit)
// stay untouched.
const RUN_CORRIDOR_PHASES = Object.freeze(new Set(['engine_flare', 'strike', 'commit']));
const BRAWLER_BREAKAWAY_TICKS = 105;
// Distance-gated egress exits also need a clock: a breakaway that requires separation never
// happens when the target keeps chasing, and without a hatch the "break" inverts into a hull
// that runs from a pursuer forever and never re-commits. Same pattern as INTERCEPTOR_EXTEND_MAX.
const BRAWLER_BREAKAWAY_MAX_TICKS = 240;
const BRAWLER_REFORM_TICKS = 60;
const TETHER_ATTACH_TICKS = 15;
const TETHER_CONTROL_TICKS = 90;
const TETHER_ESCAPE_TICKS = 90;
const TETHER_ESCAPE_MAX_TICKS = 240;
const TETHER_REFORM_TICKS = 45;
const FIELD_ANCHOR_HOLD_TICKS = 180;
const FIELD_ANCHOR_RECOVER_TICKS = 75;
const FIELD_ANCHOR_RECOVER_MAX_TICKS = 200;
const RANGED_REPOSITION_TICKS = 45;
const RANGED_FIRE_TICKS = 18;
const RANGED_RESET_TICKS = 18;
// The panic leg's clock (same bound the interceptor extend hatch uses). Its authored exit demands
// the pursuer fully ease off — 520 WU AND press < 10 — so any sustained closing speed would hold
// the hull in retreat forever, guns dark, and the break would never re-commit.
const RANGED_RETREAT_MAX_TICKS = 180;
// Panic floor for the disengager ring. Post-A5 the shared engagement envelope is ~240-280 WU and
// faction presence standoffs sample inside it, so the press trigger must sit below the lowest
// authored standoff band (170 WU) instead of above the doctrine's own 240 WU default orbit.
export const RANGED_PRESS_FLOOR_WU = 140;
// A committed corridor is owed its volley once announced. A window measured in ticks assumed the
// standoff's faceTarget tracking left the nose nearly aligned at cue time; a heavy hull handed the
// telegraph mid heading-flip (an enemy-mind crossing can carry well over 1 rad/s) slews onto the
// announced line long after 18 ticks — every such cycle ended committed_aim_off_bore and the
// volley never existed. While the corridor is still unborne the window stays open so the shot
// releases the moment a mount cone covers the line, bounded so a corridor the hull can never
// reach still ends the cycle.
const RANGED_CORRIDOR_BORE_RAD = 0.3;
const RANGED_FIRE_MAX_TICKS = 160;
// FB-017 ghost stalker: the quiet_ghost's problem is geometry, not stats — it only opens a
// corridor from beyond the player's practical lock band, and every shot is followed by a
// relocation leg to a new flank before the next charge cue.
const STALKER_MIN_FIRE_RANGE_WU = 520;
const STALKER_REJOIN_RANGE_WU = 580;
const STALKER_RELOCATE_MAX_TICKS = 75;
// Swarm pack: the light-hull identity. Short synchronized passes instead of the raider flyby's
// measured cycle — the fight reads as a swarm, not as three lone interceptors taking turns.
// The strike window has to outlive the action cooldown race (burst cooldown 12t + executor
// blocked-retry backoff) or the pass ends before a single salvo lands.
const SWARM_STRIKE_MIN_TICKS = 20;
const SWARM_STRIKE_MAX_TICKS = 44;
const SWARM_EXTEND_TICKS = 30;
// SF-2b (#4): 90 ticks was shorter than a light hull needs to turn off a pass and open range, so
// most swarm extends ended still inside the strike band. The 320 WU exit is unchanged.
const SWARM_EXTEND_MAX_TICKS = 150;
const SWARM_REFORM_TICKS = 24;
// Start the full half-second cue before the close pass, while a light hull still has room to
// line up its fixed gun. At 200 WU the target crosses most of the firing band during the cue;
// return fire then knocks the fragile attacker off aim before its first useful salvo.
const SWARM_INGRESS_RANGE_WU = 340;
// Pack pursuit stays inside the fight. No breakaway, no 960 WU egress point.
const PACK_PRESS_RANGE_WU = 200;
const PACK_ORBIT_RANGE_WU = 130;
// Owner playtest (swarm mass): one 130-WU press ring under a 15-hull wave reads as
// cluster-jiggle — every hull weaves and fights separation for the SAME radius. The pack
// flies three deterministic ring bands instead, biased inward so the staggered press keeps
// closing rather than backing off: -40% / -10% / +15% of base, plus a ±4% per-hull jitter so
// ringmates never share one exact radius. (seed, entityId) hash only — stable per hull per
// run, no rng draw, no wall clock; the press-entry range above stays the flat 200.
const PACK_ORBIT_RING_OFFSETS = Object.freeze([-0.4, -0.1, 0.15]);
const PACK_ORBIT_RING_JITTER = 0.08; // ±4% of base radius inside a ring band

/** Per-hull pack orbit radius: a deterministic ring assignment plus a small jitter. */
function packOrbitRangeFor(record) {
  const seed = record ? record.seed : 1;
  const entityId = record ? record.entityId : 'anonymous';
  const ring = Math.min(PACK_ORBIT_RING_OFFSETS.length - 1,
    Math.floor(hashUnit(seed, entityId, 'pack_orbit_ring') * PACK_ORBIT_RING_OFFSETS.length));
  const jitter = hashUnit(seed, entityId, 'pack_orbit_jitter') - 0.5;
  return PACK_ORBIT_RANGE_WU
    * (1 + PACK_ORBIT_RING_OFFSETS[ring] + jitter * PACK_ORBIT_RING_JITTER);
}
// SF-056 wounded fallback: damage to a meaningful subsystem breaks the press into a bounded
// retreat toward a perceived affordance (the nearest friendly hull — the pack IS the cover — or
// the shadow of a hazard), never toward a fresh firing line. Enter at a subsystem half-dead; the
// latch re-arms only when it is repaired past the exit band, so a crippled hull cannot flicker
// press/retreat on the same wound. The run is bounded: arrive-and-settle or a max-tick cap, then
// it fights hurt rather than kiting forever.
const PACK_WOUND_ENTER_FRACTION = 0.5;
const PACK_WOUND_EXIT_FRACTION = 0.75;
const PACK_RETREAT_ARRIVE_WU = 90;
const PACK_RETREAT_MIN_TICKS = 60;
const PACK_RETREAT_MAX_TICKS = 60 * 14;
const PACK_RETREAT_FLEE_WU = 700;
const PACK_RETREAT_COVER_DEPTH_WU = 60;
const PACK_WOUND_SUBSYSTEMS = Object.freeze([
  'subsystem_drive', 'subsystem_weapon', 'subsystem_sensor', 'subsystem_power',
]);
// Mine-layer wake: flank, telegraph the salted wake, fly the drop line, disengage.
// PQ-205.02: the drop line is the pursuit-lane bomb doctrine — npcBombMirror calls
// bombs.drop / commandDetonate after the wake_mines telegraph. Physical mines still
// seed from mineLayerVerb during the same phase.
const MINE_FLANK_RANGE_WU = 340;
const MINE_DROP_TICKS = 70;
const MINE_DISENGAGE_TICKS = 45;
const MINE_DISENGAGE_MAX_TICKS = 180;
const MINE_REFORM_TICKS = 40;
// Shield-breaker: close through the engagement band, telegraph the lance, land the ion/plasma
// burst, peel while the target's capacitor is scrambled. Hit-and-run rhythm, never a grind.
const SHIELD_CLOSE_RANGE_WU = 300;
const SHIELD_LANCE_TICKS = 36;
const SHIELD_PEEL_TICKS = 36;
const SHIELD_PEEL_MAX_TICKS = 150;
const SHIELD_REFORM_TICKS = 30;
// detonator_run: a kamikaze dart's whole fight is WHERE it dies. Close to fuse range, read a
// telegraphed wind-up (the dart keeps closing while lit), then commit to one straight final
// run. There is no fire window — the hull is the payload and impulseCharges owns the pop.
const DETONATOR_FUSE_RANGE_WU = 240;
const DETONATOR_FUSE_TICKS = DOCTRINE_TELEGRAPH_TICKS;
const DETONATOR_COMMIT_MIN_TICKS = 20;
const DETONATOR_COMMIT_MAX_TICKS = 150;
// A run only counts as a completed pass once the dart has actually carried its line through the
// blast envelope AND is receding again. runHasPassed's velocity-vector clause reads a terrain
// dodge's tangential heading as a fly-past — the Ceres dart's commit ended at closest 119 while
// it was still rounding the rock on its run line and still closing (measured: 162→119 in 50
// ticks). A genuine fly-past transits the authored fuse/blast ring first and then separates, so
// for this doctrine the miss is the distance derivative, not the heading; a run turned away
// before the envelope never counts as a pass and keeps driving until the commit cap.
const DETONATOR_PASS_ENVELOPE_WU = 120;
const DETONATOR_PASS_SEPARATION_WU = 32;
const DETONATOR_BREAKAWAY_TICKS = 50;
const DETONATOR_REFORM_TICKS = 50;
// The fuse announce covers the whole armed window — the cue beat plus the longest commit —
// because the dart is a live bomb for ALL of it: the halo keeps the edge mark lit through the
// terminal run, the hull's fuse-burn vfx inherits the same duration, and a pop anywhere inside
// the window still death-pairs its own cue. Egress without contact retires the announce early.
export const DETONATOR_TELEGRAPH_TICKS = DETONATOR_FUSE_TICKS + DETONATOR_COMMIT_MAX_TICKS;
// Identity doctrines own their engagement band: factionBehavior.preferredRange would otherwise
// re-flatten every identity onto its faction's sampled range and re-collapse the vocabulary.
// The boss choreographies are staged the same way — the act table owns the standoff.
export const IDENTITY_OWNED_RANGE_DOCTRINES = new Set([
  CombatDoctrineId.SCISSORWAKE,
  CombatDoctrineId.INTERCEPTOR_FLYBY,
  CombatDoctrineId.BRAWLER_COMMIT,
  CombatDoctrineId.SWARM_PACK,
  CombatDoctrineId.MINE_LAYER_WAKE,
  CombatDoctrineId.SHIELD_BREAKER,
  CombatDoctrineId.DETONATOR_RUN,
  CombatDoctrineId.CAPITAL_BROADSIDE,
  CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN,
  CombatDoctrineId.CAPITAL_BROADSIDE_ALA,
]);
// Escort screen: the warden's job is the WARD, not the kill. It holds a point between its nearest
// friendly and the pressed threat, and darts only when the threat actually breaches the ward.
// SF-048 (PB-TAC-B): the ward is CUSTODY — a sticky bind to an actual carrier (sensor cargo
// band), not "whoever is nearest right now" — and the dart's chase is leashed to it.
const ESCORT_APPROACH_RANGE_WU = 160;
const ESCORT_APPROACH_TICKS = 60;
const ESCORT_HOLD_TICKS = 150;
const ESCORT_DART_TICKS = 36;
const ESCORT_REGROUP_TICKS = 45;
const ESCORT_BREACH_WU = 260;
const ESCORT_THREAT_RING_WU = 900;
// The dart answers pressure on the ward, but the load outranks the chase: a lunge that would
// drag the screen this far off its custody carrier ends and the hull returns to the hold.
const ESCORT_DART_LEASH_WU = 420;
// Sensor cargo bands rank actual haulers over empty hulls (contact.cargoBand).
const CARGO_BAND_RANK = new Map([['rich', 3], ['valuable', 2], ['light', 1], ['empty', 0]]);
const RUN_EGRESS_DISTANCE = 960;
// Pressure break: a hurt or heat-soaked fighter diverts to its authored egress phase instead of
// grinding one continuous attack_run until death. The break ends through the ordinary
// egress→reform cycle, so the enemy re-commits on a fresh pass — press, break, re-press — instead
// of every engagement resolving as a single relentless pursuit. Cornered hulls (< CORNERED
// hull) never break: the morale/flee layer owns the death spiral.
const PRESSURE_HULL_FRACTION = 0.45;
const PRESSURE_HEAT_FRACTION = 0.8;
const CORNERED_HULL_FRACTION = 0.2;
// The opening beat is always committed: no break before the current offensive phase has lived a
// little, so contact never collapses instantly.
const PRESSURE_MIN_PHASE_TICKS = 45;
const PRESSURE_BREAK_OUTCOME = 'pressure_break';
// A contact already on the end of a line is anchored, slowed, and predictable. That reads as a free
// kill, so it should DRAW the swarm rather than repel it. See targetScore() for why this replaced a
// flat -100 veto and how the magnitude is derived.
const TETHERED_PREY_BONUS = 8;

export function normalizeCombatDoctrineId(value, fallback = null) {
  const id = String(value || '');
  if (IDS.has(id)) return id;
  return fallback && IDS.has(String(fallback)) ? String(fallback) : null;
}

export function selectDoctrineTarget(doctrineId, perception) {
  const doctrine = normalizeCombatDoctrineId(doctrineId);
  if (!doctrine || !perception || !Array.isArray(perception.contacts)) return null;
  // The escort scores hostiles by how hard they press its WARD, so resolve the ward (nearest
  // visible friendly) once per selection. Fail-closed: no ward, standard threat scoring.
  const ward = doctrine === CombatDoctrineId.ESCORT_SCREEN ? escortWard(perception, null) : null;
  let best = null;
  let bestScore = -Infinity;
  for (const contact of perception.contacts) {
    const fortifyObjective = contact?.kind === ContactKind.OBJECTIVE && contact.fortifyTarget === true;
    if (!contact || (contact.kind !== ContactKind.SHIP && !fortifyObjective) || contact.hostile !== true) continue;
    // A CONTROL/ambush-dispatched assignment arrives as a reported track — the responder is
    // ordered onto the offender on the jurisdiction's word, beyond its own sensor reach, so the
    // doctrine may close on the unseen contact. Ordinary remembered contacts stay excluded; a
    // stale memory cannot advance a telegraph into attack.
    if (contact.alive !== true || contact.valid !== true
      || (contact.visible !== true && contact.dispatchedTarget !== true)) continue;
    if (finite(contact.confidence, 0) < 0.55) continue;
    const score = targetScore(doctrine, contact, ward);
    if (score > bestScore || (score === bestScore && best && compareIds(contact.id, best.id) < 0)) {
      best = contact;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The escort's ward: the nearest visible friendly hull. Hostile-only target streams never produce
 * one, so every escort branch must tolerate `null` (fail-closed to ordinary threat behavior).
 */
function escortWard(perception, self) {
  if (!perception || !Array.isArray(perception.contacts)) return null;
  const selfPos = self && self.pos ? self.pos : perception.self && perception.self.pos;
  let best = null;
  let bestDist = Infinity;
  for (const contact of perception.contacts) {
    if (!contact || contact.kind !== ContactKind.SHIP || contact.hostile === true) continue;
    if (contact.alive !== true || contact.visible !== true || !contact.pos) continue;
    const d = selfPos
      ? Math.hypot(contact.pos.x - selfPos.x, contact.pos.z - selfPos.z)
      : 0;
    if (d < bestDist || (d === bestDist && best && compareIds(contact.id, best.id) < 0)) {
      best = contact;
      bestDist = d;
    }
  }
  return best;
}

// Both the pack and the squad planner advance the same persistent records through this step.
// It reads perception only. The caller publishes the resulting order to the hull's current pilot.
//
// `perception.self` fields read here (the core's frameFor must fill exactly these): id, team, pos,
// rot, vel, radius, hullFraction, heatFraction, roe, activity { kind, reason, targetId,
// startedTick }, factionBehavior, ramAuthorized, swarmTellFloor, swarmHunt, swarmLastStand,
// swarmWardTargetId, swarmSpecialistKind, operationalMassBand, noFireResponseWindowS, woundedFallbackSpent,
// subsystemFractions, turretPhaseEdges, turretsLost, aimProjectileSpeed, mothlightGunCadence, and
// ai.{swarmTellFloor, noFireResponseWindowS, swarmLastStand}.
export function stepCombatDoctrine(record, {
  seed = 1,
  tick,
  entityId,
  doctrineId: doctrineValue,
  perception,
  directive = null,
  disabledNonlethalTargetId = undefined,
} = {}, frame = null) {
  const doctrineId = normalizeCombatDoctrineId(doctrineValue);
  if (!doctrineId || entityId == null || !Number.isInteger(tick) || tick < 0) return null;
  if (!combatActorEligible(perception)) return null;
  const target = selectDoctrineTarget(doctrineId, perception);
  if (conditionalHostilityActor(perception) && !target && !(record && record.targetId != null)) {
    return null;
  }
  const self = perception && perception.self || null;
  const factionBehavior = normalizeFactionBehaviorProfile(self && self.factionBehavior);
  if (frame) {
    frame.target = target;
    frame.factionBehavior = factionBehavior;
  }
  const flightProfile = flightProfileFor(doctrineId, self);
  if (!record || record.doctrineId !== doctrineId || record.targetId !== (target && target.id) ||
    record.flightProfile !== flightProfile) {
    record = makeRecord(frame ? frame.seed : seed, tick, entityId, doctrineId, target && target.id, flightProfile);
  }
  record.lastTick = tick;
  record.ramAuthorized = self && self.ramAuthorized === true;
  record.swarmTellFloor = !!(self && (self.swarmTellFloor === true
    || (self.ai && self.ai.swarmTellFloor === true)));
  // S11: the wave owner's last-few hunt order rides the same snapshot as the doctrine so
  // every layer (movement, egress, enemy mind) reads one owner for the hull's intent.
  record.swarmHunt = !!(self && self.swarmHunt === true);
  record.outcome = null;
  record.fallbackRearmed = false;
  record.telegraphStartedTick = null;

  // AL-HF-01: an npc_grudge assignment retaliates inside the law's response window. Without
  // this hold the fresh record telegraphs and strikes before the window arms — the shot is
  // denied and the doctrine spends a whole egress cycle before its next fire phase. Hold the
  // cycle dormant until the armed tick so the first strike lands in the armed window.
  const selfActivity = self && self.activity;
  const grudgeHeld = target
    && String(selfActivity && selfActivity.reason || '').startsWith('npc_grudge:')
    && selfActivity.targetId === target.id;
  if (record.holdUntilTick == null && grudgeHeld) {
    const windowS = Number(self.noFireResponseWindowS
      ?? (self.ai && self.ai.noFireResponseWindowS));
    const armedTick = (Number.isFinite(selfActivity.startedTick) ? selfActivity.startedTick : tick)
      + Math.ceil((Number.isFinite(windowS) && windowS >= 1 ? windowS : 1) * 60);
    if (armedTick > tick) record.holdUntilTick = armedTick;
  }
  // The hold dies with the grudge that armed it: the activity can be replaced (a fresh
  // offender, a flee/dock order) while this doctrine record survives on the same target —
  // a stale hold would park the hull dormant under work it was never ordered to do.
  if (record.holdUntilTick != null && !grudgeHeld) record.holdUntilTick = null;
  if (record.holdUntilTick != null && tick < record.holdUntilTick) {
    return record;
  }
  record.holdUntilTick = null;

  if (!target) {
    enter(record, initialPhase(doctrineId), tick, null);
    return record;
  }

  const distance = self && self.pos ? distance2(self.pos, target.pos) : Infinity;
  // Fodder that was stamped to stay packed never takes the flyby egress, including the
  // disabled-target and pressure-break hatches that aim a point 960 WU away.
  if (doctrineId === CombatDoctrineId.PACK_PURSUIT) {
    updatePackPursuit(record, tick, self, target, distance, perception);
    return record;
  }
  // Production supplies this from aiPorts' live combat-runtime query. The contact fallback keeps
  // the pure/worldless doctrine API usable for fixtures and non-production adapters that have no
  // state port; an explicit null is authoritative and must not be replaced by cached perception.
  const disabledNonlethalTarget = disabledNonlethalTargetId === undefined
    ? !!(factionBehavior && (factionBehavior.disableThenRun || factionBehavior.destroyTarget === false)
      && target.disabled === true)
    : disabledNonlethalTargetId != null && stableId(disabledNonlethalTargetId) === stableId(target.id);
  if (disabledNonlethalTarget) {
    // The disabled-target egress must name a phase the doctrine's own update loop advances —
    // egressPhaseFor owns that mapping for a PRESSURE break, but a completed disable is not a
    // disengage leg: an interceptor's 'extend' re-approaches for another pass, which would
    // loop back onto the disabled hull it was sent to spare. Completion takes 'breakaway'.
    const egressPhase = doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY
      ? 'breakaway' : egressPhaseFor(record);
    if (record.phase !== egressPhase) beginEgress(record, egressPhase, tick, self, target, 'target_disabled');
    return record;
  }
  if (pressureBreakDue(record, self, tick)) {
    beginEgress(record, egressPhaseFor(record), tick, self, target, PRESSURE_BREAK_OUTCOME);
    return record;
  }
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY) {
    updateInterceptor(record, tick, self, target, distance, securityDispatched(directive, self));
  } else if (doctrineId === CombatDoctrineId.BRAWLER_COMMIT) {
    updateBrawler(record, tick, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.SCISSORWAKE) {
    updateScissorwake(record, tick, perception, self, target);
  } else if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER) {
    updateTetherRaider(record, tick, entityId, perception, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) {
    updateFieldAnchor(record, tick, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) {
    updateCapitalBroadside(record, tick, self, distance);
  } else if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) {
    updateEscort(record, tick, perception, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.SWARM_PACK) {
    updateSwarmPack(record, tick, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) {
    updateMineLayer(record, tick, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.SHIELD_BREAKER) {
    updateShieldBreaker(record, tick, self, target, distance);
  } else if (doctrineId === CombatDoctrineId.DETONATOR_RUN) {
    updateDetonator(record, tick, self, target, distance);
  } else {
    updateRanged(record, tick, self, target, distance);
  }
  trackEgressPoint(record, self, target);
  return record;
}

// The runtime owns storage. A single reusable result holds the two values needed
// for the snapshot so no per-hull wrapper, second target search or profile copy is needed.
export class CombatDoctrineRuntime {
  constructor({ seed = 1 } = {}) {
    this.seed = (Number(seed) >>> 0) || 1;
    this.byEntity = new Map();
    this.frame = { seed: this.seed, target: null, factionBehavior: null };
  }

  update(args = {}, order = null) {
    const { entityId, perception, directive = null } = args;
    const previous = this.byEntity.get(entityId);
    const frame = this.frame;
    frame.seed = this.seed;
    const record = stepCombatDoctrine(previous, args, frame);
    if (!record) {
      // Invalid inputs leave the store alone. Ineligible former actors lose their record.
      if (previous && normalizeCombatDoctrineId(args.doctrineId)
          && Number.isInteger(args.tick) && args.tick >= 0) this.byEntity.delete(entityId);
      return null;
    }
    if (record !== previous) this.byEntity.set(entityId, record);
    const result = projectOrder(record, frame.target, directive, frame.factionBehavior, perception.self, order);
    frame.target = frame.factionBehavior = null;
    return result;
  }

  forget(entityId) {
    this.byEntity.delete(entityId);
  }

  reset() {
    this.byEntity.clear();
  }

  inspect(entityId = null) {
    if (entityId != null) return frozenRecord(this.byEntity.get(entityId));
    const out = {};
    for (const id of [...this.byEntity.keys()].sort(compareIds)) out[String(id)] = frozenRecord(this.byEntity.get(id));
    return Object.freeze(out);
  }
}

export function overrideDirectiveForCombatDoctrine(directive, doctrine, perception = null) {
  if (!directive || !doctrine || doctrine.targetId == null) return directive;
  if (directive.objective && directive.objective.reason === 'wounded_corridor') return directive;
  let kind = ObjectiveKind.FOCUS;
  if (doctrine.doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER) {
    kind = doctrine.phase === 'flank' || doctrine.phase === 'escape' || doctrine.phase === 'reform'
      ? ObjectiveKind.ENGAGE
      : ObjectiveKind.TUG;
  } else if (doctrine.doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) {
    // anchor_hold must be ENGAGE, not SCREEN: canFireByDoctrine and the fire-intent adapter only
    // pass FOCUS/ENGAGE objectives, so a SCREEN hold silently discarded the anchor_hold burst
    // window this doctrine advertises. Approach/field_spool/reform stay SCREEN so the anchor
    // reads as area control until its telegraph completes.
    kind = doctrine.phase === 'recover' || doctrine.phase === 'anchor_hold'
      ? ObjectiveKind.ENGAGE
      : ObjectiveKind.SCREEN;
  } else if (doctrine.doctrineId === CombatDoctrineId.ESCORT_SCREEN) {
    // Same gate as the anchor: screen_hold's guns are real, so it and the breach dart read ENGAGE;
    // approach/deploy/regroup stay SCREEN (area denial around the ward).
    kind = doctrine.phase === 'screen_hold' || doctrine.phase === 'shield_dart'
      ? ObjectiveKind.ENGAGE
      : ObjectiveKind.SCREEN;
  }
  const targetId = doctrine.actionTargetId != null ? doctrine.actionTargetId : doctrine.targetId;
  // SF-057: this rebuild must not launder a stale mark into a firing solution. Same target → the
  // squad's merged verdict carries; a re-pointed target (a doctrine-selected contact, dispatched
  // or stale) → the member's own contact decides. Pass the perception the doctrine ran on.
  const observed = directive.objective && directive.objective.targetId != null
    && stableId(directive.objective.targetId) === stableId(targetId)
    ? directive.objective.targetObserved
    : memberObservedTarget(perception, targetId);
  return Object.freeze({
    ...directive,
    focusTargetId: doctrine.targetId,
    objective: Object.freeze({
      kind, targetId, reason: `combat_doctrine:${doctrine.doctrineId}:${doctrine.phase}`,
      ...(observed !== undefined ? { targetObserved: observed } : {}),
    }),
    formation: Object.freeze({
      ...directive.formation,
      breakFormation: true,
      breakReason: `combat_doctrine:${doctrine.phase}`,
    }),
  });
}

export function applyCombatDoctrineToSelection(selected, doctrine) {
  if (!selected || !doctrine) return selected;
  if (doctrine.targetId == null) {
    return { ...selected, actionId: null, targetId: null, targetContact: null, forceInterrupt: true };
  }
  const allowed = doctrine.allowedActionId;
  const actionId = allowed && selected.actionId === allowed ? selected.actionId : null;
  const corridor = selected.maneuver && selected.maneuver.squadCorridor === true
    ? selected.maneuver.flightPoint
    : null;
  // S11: a hunted hull's order is an ATTACK_RUN focused on the pilot. It must not keep flying
  // a formation point, an egress leg or a wounded retreat while the tail is still far out; the
  // maneuver layer owns the boost approach once the range is closed. Bosses never carry the
  // order (the wave owner exempts them), so no boss choreography is disturbed here.
  const hunt = doctrine.hunt === true && doctrine.targetId != null;
  const huntKind = hunt && doctrine.maneuverKind === ManeuverKind.RETREAT
    ? ManeuverKind.INTERCEPT
    : doctrine.maneuverKind;
  return {
    ...selected,
    actionId,
    targetId: actionId ? doctrine.actionTargetId ?? doctrine.targetId : null,
    targetContact: actionId ? selected.targetContact : null,
    maneuver: {
      ...(selected.maneuver || {}),
      kind: corridor ? ManeuverKind.RETREAT : huntKind,
      targetId: hunt ? doctrine.targetId : doctrine.maneuverTargetId,
      preferredRange: doctrine.preferredRange,
      lateralSign: doctrine.lateralSign,
      faceTarget: doctrine.faceTarget === true,
      faceAngle: Number.isFinite(doctrine.faceAngle) ? doctrine.faceAngle : null,
      ramAuthorized: doctrine.ramAuthorized === true,
      // The detonator's body is the weapon: its named target is a hull it must reach, so the
      // anti-contact layers (crossing lane, pass-around, closing-speed caps, mass clearance)
      // treat it like an authorized ram approach for that target only.
      contactRun: doctrine.doctrineId === CombatDoctrineId.DETONATOR_RUN,
      flightPoint: hunt ? (corridor || null) : (corridor || doctrine.flightPoint),
      squadCorridor: corridor ? true : selected.maneuver && selected.maneuver.squadCorridor === true,
      formationLocked: corridor ? false : doctrine.formationLocked,
      breakFormation: corridor ? true : (hunt ? true : !doctrine.formationLocked),
      attackLine: doctrine.attackLine || null,
      crossingLane: (doctrine.doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY &&
          (doctrine.phase === 'engine_flare' || doctrine.phase === 'strike'))
        || (doctrine.phase === 'commit' && (doctrine.doctrineId === CombatDoctrineId.BRAWLER_COMMIT
          || doctrine.flightProfile === 'brawler_commit')),
      // Row 491 intent cycle, stamped so the maneuver planner and reflex stack read the same
      // beat the telegraph announces (see WINDUP_PHASES above).
      windup: doctrine.windup === true,
      committedRun: doctrine.committedRun === true,
      exposedRecovery: doctrine.exposedRecovery === true,
      reason: `combat_doctrine:${doctrine.doctrineId}:${doctrine.phase}`,
      ...(hunt ? { hunt: true, huntRange: doctrine.preferredRange } : {}),
    },
  };
}

export function updateInterceptor(record, tick, self, target, distance, dispatched = false) {
  if (record.flightProfile === 'brawler_commit') {
    updateBrawler(record, tick, self, target, distance);
    return;
  }
  const age = tick - record.phaseStartedTick;
  if (record.phase === 'ingress' && distance <= 420) {
    enter(record, 'engine_flare', tick, 'engine_flare');
    // LW-03: the flare telegraph IS the firing-lane announcement — commit the corridor now.
    stampRunCorridor(record, tick, self, target, INTERCEPTOR_AIM_CORRECTION_RAD, STRIKE_CLOSE_CAP_TICKS);
  } else if (record.phase === 'engine_flare' && runCorridorEscaped(record, tick, self, target)) {
    // The announced lane is dead before the pass began — wave off into the authored egress.
    beginEgress(record, 'extend', tick, self, target, 'corridor_escaped');
  } else if (record.phase === 'engine_flare' && age >= doctrineTellTicks(record)) {
    record.closestDistance = distance;
    enter(record, 'strike', tick, null);
  } else if (record.phase === 'strike') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    const passed = runHasPassed(record, self, target, distance);
    if ((age >= INTERCEPTOR_STRIKE_MIN_TICKS && passed) || strikeTimedOut(record, tick, age, distance, INTERCEPTOR_STRIKE_MAX_TICKS, INTERCEPTOR_STRIKE_BAND_WU)) {
      if (dispatched && interceptorTargetStationary(target)) beginReform(record, tick);
      else beginEgress(record, 'extend', tick, self, target, 'attack_run_complete');
    }
    // No corridor-escape hatch here: once the pass is flying, the crossing geometry carries
    // the target off the stamped bearing anyway — the corridor keeps released shots honest
    // (they can only land inside the warned lane), and the authored pass/timeout ends the run.
  } else if (record.phase === 'extend' && age >= INTERCEPTOR_EXTEND_TICKS &&
    (distance >= INTERCEPTOR_EXTEND_DISTANCE_WU || age >= INTERCEPTOR_EXTEND_MAX_TICKS)) {
    beginReform(record, tick);
  } else if (record.phase === 'breakaway' && age >= INTERCEPTOR_EXTEND_TICKS &&
    (distance >= INTERCEPTOR_EXTEND_DISTANCE_WU || age >= INTERCEPTOR_EXTEND_MAX_TICKS)) {
    // A completed-disable egress lands here so the hull never re-approaches its spared target.
    // While the target stays disabled the caller re-pins this phase each tick; a repaired
    // target must release the ship back to its cycle instead of parking on a stale egress.
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= INTERCEPTOR_REFORM_TICKS) {
    advanceCycle(record, tick, 'ingress');
  }
}

export function updateBrawler(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  if (record.phase === 'ingress' && distance <= 460) {
    enter(record, 'engine_flare', tick, 'engine_flare');
    // LW-03: the flare telegraph IS the firing-lane announcement — commit the corridor now.
    stampRunCorridor(record, tick, self, target, BRAWLER_AIM_CORRECTION_RAD, BRAWLER_COMMIT_MAX_TICKS);
  } else if (record.phase === 'engine_flare' && runCorridorEscaped(record, tick, self, target)) {
    // The announced lane is dead before the charge began — wave off into the authored egress.
    beginEgress(record, 'breakaway', tick, self, target, 'corridor_escaped');
  } else if (record.phase === 'engine_flare' && age >= doctrineTellTicks(record)) {
    record.closestDistance = distance;
    // Mass commitment: the run drives at a fixed world point — the target's forecast position
    // extended past it — so the charge cannot re-plan around a late sidestep. Overshoot and a
    // possible wall/body meet are the authored payoff; beginEgress owns the recovery beat.
    record.flightPoint = committedChargePoint(self, target, distance);
    enter(record, 'commit', tick, null);
  } else if (record.phase === 'commit') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    const passed = runHasPassed(record, self, target, distance);
    if ((age >= BRAWLER_COMMIT_MIN_TICKS && passed) || age >= BRAWLER_COMMIT_MAX_TICKS) {
      beginEgress(record, 'breakaway', tick, self, target, 'brawler_commit_complete');
    }
    // No corridor-escape hatch here either: the mass-committed charge drives through a fixed
    // world point regardless — the corridor clamps the volley to the announced lane (honest
    // shots, possibly into empty space), and the overshoot/breakaway owns the recovery.
  } else if (record.phase === 'breakaway' && age >= BRAWLER_BREAKAWAY_TICKS &&
    (distance >= 600 || age >= BRAWLER_BREAKAWAY_MAX_TICKS)) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= BRAWLER_REFORM_TICKS) {
    advanceCycle(record, tick, 'ingress');
  }
}

/**
 * Kamikaze run: ingress -> fuse_cue (telegraphed, still closing) -> commit (one straight final
 * approach). The doctrine never advertises a weapon — `commit` sets fireWindow through enter()
 * so a hurt dart can pressure-break like any other committed attacker, but allowedActionId
 * stays null and engagementAuthority names no fire phase for this doctrine. The blast itself is
 * a physics fact owned by impulseCharges (proximity fuse + death pop), not a fire intent.
 * A missed run (overshot the target) egresses, reforms, and lights the fuse again — every pass
 * re-announces itself, which is the readable part.
 */
export function updateDetonator(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  if (record.phase === 'ingress' && distance <= DETONATOR_FUSE_RANGE_WU) {
    enter(record, 'fuse_cue', tick, 'detonator_fuse', DETONATOR_TELEGRAPH_TICKS);
  } else if (record.phase === 'fuse_cue' && age >= Math.max(DETONATOR_FUSE_TICKS, doctrineTellTicks(record))) {
    record.closestDistance = distance;
    enter(record, 'commit', tick, null);
  } else if (record.phase === 'commit') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    const passed = record.closestDistance <= DETONATOR_PASS_ENVELOPE_WU
      && distance > record.closestDistance + DETONATOR_PASS_SEPARATION_WU;
    if ((age >= DETONATOR_COMMIT_MIN_TICKS && passed) || age >= DETONATOR_COMMIT_MAX_TICKS) {
      beginEgress(record, 'breakaway', tick, self, target, 'detonator_missed');
    }
  } else if (record.phase === 'breakaway' && age >= DETONATOR_BREAKAWAY_TICKS
    && (distance >= 420 || age >= DETONATOR_BREAKAWAY_TICKS * 3)) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= DETONATOR_REFORM_TICKS) {
    advanceCycle(record, tick, 'ingress');
  }
}

export function updateTetherRaider(record, tick, entityId, perception, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  const tether = ownedTether(perception, entityId, target.id);
  if (record.phase === 'flank' && distance <= 140) enter(record, 'spool_cue', tick, 'attach_spool');
  else if (record.phase === 'spool_cue' && age >= doctrineTellTicks(record)) enter(record, 'attach_window', tick, null);
  else if (record.phase === 'attach_window' && tether) enter(record, 'control', tick, null);
  // "Contested" means another ship's control line is already ON this hull, so my attach would be a
  // second lasso on the same body. It does NOT mean the target is holding a line of its own. The
  // previous test was `target.tethered`, which is true whenever the contact is EITHER end of any
  // attachment — so the raider aborted its attach run and fled 700 wu every time the player's
  // Massline touched a rock. Same conflation as the score veto in targetScore(); this is the half
  // that fired unconditionally, and it is why enemies scattered the instant the player tethered.
  else if (record.phase === 'attach_window' && contestedByForeignLine(perception, entityId, target.id)) {
    beginEgress(record, 'escape', tick, self, target, 'target_contested');
  }
  else if (record.phase === 'attach_window' && age >= TETHER_ATTACH_TICKS) beginEgress(record, 'escape', tick, self, target, 'attach_failed');
  else if (record.phase === 'control' && !tether) beginEgress(record, 'escape', tick, self, target, 'line_lost');
  else if (record.phase === 'control' && hasTag(tether, 'slack')) beginEgress(record, 'escape', tick, self, target, 'slack_line');
  else if (record.phase === 'control' && vectorReversed(perception, target)) beginEgress(record, 'escape', tick, self, target, 'vector_reversal');
  else if (record.phase === 'control' && age >= TETHER_CONTROL_TICKS) beginEgress(record, 'escape', tick, self, target, 'control_complete');
  else if (record.phase === 'escape' && age >= TETHER_ESCAPE_TICKS &&
    (distance >= 700 || age >= TETHER_ESCAPE_MAX_TICKS)) beginReform(record, tick);
  else if (record.phase === 'reform' && age >= TETHER_REFORM_TICKS) advanceCycle(record, tick, 'flank');
  record.actionTargetId = tether ? (tether.attachmentId || tether.id) : target.id;
}

export function updateScissorwake(record, tick, perception, self, target) {
  const age = tick - record.phaseStartedTick;
  const lines = (perception.contacts || []).filter(c => c.kind === ContactKind.TETHER
    && c.alive === true && c.valid === true && c.visible === true && c.pos
    && (String(c.ownerId) === String(target.id) || String(c.targetId) === String(target.id)));
  if (record.phase === 'flank') {
    lines.sort((a, b) => distance2(self.pos, a.pos) - distance2(self.pos, b.pos) || compareIds(a.id, b.id));
    const line = lines[0];
    if (!line || distance2(self.pos, line.pos) > SCISSORWAKE.acquireRangeWu) return;
    const dx = line.pos.x - self.pos.x, dz = line.pos.z - self.pos.z, length = Math.hypot(dx, dz);
    if (!(length > SCISSORWAKE.bladeRadiusWu)) return;
    const dir = { x: dx / length, z: dz / length };
    record.cutterAttachmentId = line.attachmentId || line.id;
    record.cutterCorridor = Object.freeze({ origin: Object.freeze({ x: self.pos.x, z: self.pos.z }),
      dir: Object.freeze(dir), heading: Math.atan2(dir.z, dir.x),
      range: SCISSORWAKE.passRangeWu, halfWidth: SCISSORWAKE.bladeRadiusWu });
    record.flightPoint = { x: self.pos.x + dir.x * SCISSORWAKE.passRangeWu,
      z: self.pos.z + dir.z * SCISSORWAKE.passRangeWu };
    enter(record, 'spool_cue', tick, 'attach_spool');
    record.telegraph = Object.freeze({ ...record.telegraph, durationTicks: SCISSORWAKE.windupTicks });
  } else if (record.phase === 'spool_cue' || record.phase === 'attach_window') {
    if (!lines.some(c => String(c.attachmentId || c.id) === String(record.cutterAttachmentId))) {
      beginEgress(record, 'escape', tick, self, target, 'line_lost');
    } else if (record.phase === 'spool_cue' && age >= SCISSORWAKE.windupTicks) {
      enter(record, 'attach_window', tick, null);
    } else if (record.phase === 'attach_window' && age >= SCISSORWAKE.passTicks) {
      beginEgress(record, 'escape', tick, self, target, 'pass_complete');
    }
  } else if (record.phase === 'escape' && age >= SCISSORWAKE.recoveryTicks) {
    record.cutterCorridor = null; record.cutterAttachmentId = null;
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= TETHER_REFORM_TICKS) advanceCycle(record, tick, 'flank');
}

export function updateFieldAnchor(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  const swarm = self?.swarmSpecialistKind === 'anchor';
  const tuning = SWARM_SPECIALIST_TUNING.anchor;
  if (record.phase === 'approach' && distance <= 540) enter(record, 'field_spool', tick, 'field_spool');
  else if (record.phase === 'field_spool' && age >= (swarm ? Math.max(tuning.windupTicks, doctrineTellTicks(record)) : doctrineTellTicks(record))) enter(record, 'anchor_hold', tick, null);
  else if (record.phase === 'anchor_hold' && (age >= (swarm ? tuning.activeTicks : FIELD_ANCHOR_HOLD_TICKS) || (!swarm && distance < 220))) {
    beginEgress(record, 'recover', tick, self, target, 'field_cycle_complete');
  } else if (record.phase === 'recover' && age >= (swarm ? tuning.recoveryTicks : FIELD_ANCHOR_RECOVER_TICKS) &&
    (distance >= 520 || age >= (swarm ? tuning.recoveryMaxTicks : FIELD_ANCHOR_RECOVER_MAX_TICKS))) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= TETHER_REFORM_TICKS) {
    advanceCycle(record, tick, 'approach');
  }
}

/**
 * SF-048 custody: the escort's ward is a sticky bind to an actual carrier, chosen from the live
 * sensor facts — cargo band first (rich > valuable > light > empty), then nearest, then stable
 * id. The bind survives tick-to-tick (the escort visibly guards THAT hull) and revalidates
 * against the world every update: carrier died → next carrier; load delivered/transferred (the
 * band flattened) → rebind; no carrier facts at all → fail closed to the plain nearest-friendly
 * ward (the pre-SF-048 behavior).
 */
function escortCustody(record, perception, self) {
  if (self?.swarmSpecialistKind === 'warden') {
    // The bounded sensor hint comes from the same sticky candidate that owns the guard link.
    // No second nearest-friendly choice: that could screen another Warden or the wrong wave.
    const ward = self.swarmWardTargetId == null ? null : perception?.contacts?.find((contact) =>
      contact && contact.kind === ContactKind.SHIP && contact.hostile !== true
      && contact.alive === true && contact.visible === true && contact.pos
      && stableId(contact.id) === stableId(self.swarmWardTargetId));
    if (record) record.custodyTargetId = ward?.id ?? null;
    return ward || null;
  }
  if (!perception || !Array.isArray(perception.contacts)) return escortWard(perception, self);
  const selfPos = self && self.pos ? self.pos : perception.self && perception.self.pos;
  const candidates = [];
  for (const contact of perception.contacts) {
    if (!contact || contact.kind !== ContactKind.SHIP || contact.hostile === true) continue;
    if (contact.alive !== true || contact.visible !== true || !contact.pos) continue;
    const d = selfPos
      ? Math.hypot(contact.pos.x - selfPos.x, contact.pos.z - selfPos.z)
      : 0;
    candidates.push({ contact, d });
  }
  if (!candidates.length) {
    if (record) record.custodyTargetId = null;
    return null;
  }
  const rankOf = (row) => CARGO_BAND_RANK.get(row.contact.cargoBand) || 0;
  // The bind survives tick-to-tick — but only while the bound hull still CARRIES. A delivered
  // or transferred load ends the obligation (SF-048 revalidation): the ward rebinds, falling
  // back to the plain nearest-friendly ward when nothing carries anymore. The comparator is
  // idempotent while the world is unchanged, so the per-tick rebind never flaps.
  const bound = record && record.custodyTargetId != null
    ? candidates.find((row) => stableId(row.contact.id) === stableId(record.custodyTargetId))
    : null;
  if (bound && rankOf(bound) > 0) return bound.contact;
  let best = null;
  let bestKey = null;
  for (const row of candidates) {
    const key = [-rankOf(row), row.d, stableId(row.contact.id)];
    if (!best || compareKeys(key, bestKey) < 0) {
      best = row;
      bestKey = key;
    }
  }
  if (record) record.custodyTargetId = best ? best.contact.id : null;
  return best ? best.contact : null;
}

function compareKeys(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

export function updateEscort(record, tick, perception, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  const swarm = self?.swarmSpecialistKind === 'warden';
  const tuning = SWARM_SPECIALIST_TUNING.warden;
  const ward = escortCustody(record, perception, self);
  // The screen point floats between ward and threat while a ward exists. Without one the warden
  // holds a defensive orbit of the threat itself (no flightPoint, guns live in the hold) — the
  // honest fail-closed end state, not a chase/flee pendulum.
  if (record.phase !== 'shield_dart') {
    record.flightPoint = escortScreenPoint(self, ward, target);
  }
  if (record.phase === 'screen_approach') {
    // The maneuver planner flies the hull to the screen point; a hull that cannot reach it in
    // time (boxed in, spawn geometry) still deploys on the clock so the hold is never skipped.
    const inPosition = record.flightPoint
      ? pointWithin(self, record.flightPoint, ESCORT_APPROACH_RANGE_WU)
      : distance <= 420;
    if (inPosition || age >= ESCORT_APPROACH_TICKS) enter(record, 'screen_deploy', tick, 'engine_flare');
  } else if (record.phase === 'screen_deploy' && age >= (swarm ? Math.max(tuning.windupTicks, doctrineTellTicks(record)) : doctrineTellTicks(record))) {
    enter(record, 'screen_hold', tick, null);
  } else if (record.phase === 'screen_hold') {
    if (escortBreached(perception, ward)) {
      enter(record, 'shield_dart', tick, null);
      // The lunge closes on the breacher: drop the floating screen point so the planner honors
      // the dart's ORBIT-150 maneuver instead of committing to the spot we already hold.
      record.flightPoint = null;
    } else if (age >= (swarm ? tuning.activeTicks : ESCORT_HOLD_TICKS)) advanceCycle(record, tick, 'screen_approach');
  } else if (record.phase === 'shield_dart') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    // SF-048 leash: the load outranks the chase. A dart that would carry the screen beyond
    // leash range of its custody carrier breaks off and re-holds — the pilot has left the
    // cargo fight, and the escort has not.
    const leashed = !!(ward && ward.pos && self && self.pos
      && Math.hypot(self.pos.x - ward.pos.x, self.pos.z - ward.pos.z) > ESCORT_DART_LEASH_WU);
    if (leashed || age >= ESCORT_DART_TICKS || runHasPassed(record, self, target, distance)) {
      enter(record, 'screen_hold', tick, null);
    }
  } else if (record.phase === 'regroup' && age >= ESCORT_REGROUP_TICKS) {
    advanceCycle(record, tick, 'screen_approach');
  }
}

/**
 * Any hostile inside the breach ring counts — the dart answers the PRESSURE on the ward, not one
 * specifically-selected hull (a capital at 261wu must not suppress the dart an armed light at
 * 200wu deserves). The dart still flies at the doctrine target; selection already favors
 * ward-pressers, so target and breacher agree in the common case.
 */
function escortBreached(perception, ward) {
  if (!ward || !ward.pos || !perception || !Array.isArray(perception.contacts)) return false;
  return perception.contacts.some((contact) => contact
    && contact.kind === ContactKind.SHIP
    && contact.hostile === true
    && contact.alive === true
    && contact.visible === true
    && contact.pos
    && Math.hypot(contact.pos.x - ward.pos.x, contact.pos.z - ward.pos.z) <= ESCORT_BREACH_WU);
}

/** Point on the ward→threat line, ESCORT_APPROACH_RANGE_WU from the ward — the hull the threat must pass. */
function escortScreenPoint(self, ward, target) {
  if (!ward || !ward.pos || !target || !target.pos || !self || !self.pos) return null;
  const dx = target.pos.x - ward.pos.x;
  const dz = target.pos.z - ward.pos.z;
  const length = Math.hypot(dx, dz);
  if (length <= 1e-6) return null;
  return Object.freeze({
    x: ward.pos.x + (dx / length) * ESCORT_APPROACH_RANGE_WU,
    z: ward.pos.z + (dz / length) * ESCORT_APPROACH_RANGE_WU,
  });
}

function pointWithin(self, point, rangeWu) {
  if (!self || !self.pos || !point) return false;
  return Math.hypot(self.pos.x - point.x, self.pos.z - point.z) <= rangeWu;
}

// Non-offensive phases the break never fires from. This includes every doctrine's authored egress
// phase (egressPhaseFor) — the escort's 'regroup' is the one that bit: pressureBreakDue short-
// circuits updateEscort, so without the exclusion a damaged escort circled in regroup forever and
// never re-committed. The doctrine's own egress phase is excluded by name so the list cannot drift
// from egressPhaseFor again.
const PRESSURE_BREAK_EXCLUDED_PHASES = new Set([
  'extend', 'breakaway', 'escape', 'recover', 'retreat', 'reform', 'regroup', 'reset', 'broadside_shift',
  'disengage', 'peel', 'relocate',
]);

/**
 * True when the hull's own state (hull fraction, weapon heat) demands the bounded egress beat.
 * Only fires from an offensive phase — the egress/reform lull is exactly the recovery the break
 * exists to buy — and only after the phase has been lived in, so the opening beat always commits.
 */
function pressureBreakDue(record, self, tick) {
  if (!self || !Number.isFinite(self.hullFraction)) return false;
  const phase = record.phase;
  if (PRESSURE_BREAK_EXCLUDED_PHASES.has(phase)) return false;
  if (phase === egressPhaseFor(record)) return false;
  if (tick - record.phaseStartedTick < PRESSURE_MIN_PHASE_TICKS) return false;
  // Hull never recovers mid-fight, so without this gate a hurt ship would re-break at exactly
  // PRESSURE_MIN_PHASE_TICKS of every approach leg and never reach a fire window again — the
  // break must land during the actual grind (strike/commit/hold), not cancel the re-press.
  // Two doctrines never satisfy this gate and are deliberately break-proof: the tether raider
  // (its grind phase 'control' is not a fire window — a break mid-tow would strand the escape
  // machine's line-lost handling, and control already has four authored abort outcomes) and the
  // ranged disengager (its fire_window lasts RANGED_FIRE_TICKS=18 < PRESSURE_MIN_PHASE_TICKS, and
  // it already self-breaks on the closing_interrupt retreat).
  if (!record.fireWindow) return false;
  // A lit kamikaze run never pressure-breaks: the fuse cue is already the last warning, and the
  // authored counterplay is killing the dart outright ("put it down before it arrives"), not
  // waving it off its line. Measured: the Ceres hauler's rear gun bled the dart under 45% hull
  // mid-commit and the generic break cancelled a run that was still closing 60 WU short of the
  // fuse ring. Ingress/reform still break — a dart hurt before the run lights waves off like
  // any other attacker.
  if (record.doctrineId === CombatDoctrineId.DETONATOR_RUN && committedAttackPhase(phase)) return false;
  const hull = self.hullFraction;
  const heat = Number.isFinite(self.heatFraction) ? self.heatFraction : 0;
  if (hull < CORNERED_HULL_FRACTION) return false;
  return hull <= PRESSURE_HULL_FRACTION || heat >= PRESSURE_HEAT_FRACTION;
}

/** Each doctrine breaks to its own authored egress phase so the maneuver vocabulary stays coherent. */
function egressPhaseFor(record) {
  const doctrineId = record && record.doctrineId;
  // A heavy/capital-mass interceptor flies the brawler profile (flightProfileFor), so every phase
  // of its record is advanced by updateBrawler — which has no 'extend' branch. Breaking it to
  // 'extend' parked the hull on a stale egress point in a phase nothing would ever advance.
  // The break must name the egress phase of the PROFILE actually driving the record.
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY) {
    return record && record.flightProfile === 'brawler_commit' ? 'breakaway' : 'extend';
  }
  if (doctrineId === CombatDoctrineId.BRAWLER_COMMIT) return 'breakaway';
  if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER || doctrineId === CombatDoctrineId.SCISSORWAKE) return 'escape';
  if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) return 'recover';
  if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) return 'regroup';
  if (doctrineId === CombatDoctrineId.SWARM_PACK) return 'extend';
  if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) return 'disengage';
  if (doctrineId === CombatDoctrineId.SHIELD_BREAKER) return 'peel';
  if (doctrineId === CombatDoctrineId.DETONATOR_RUN) return 'breakaway';
  if (doctrineId === CombatDoctrineId.RANGED_STALKER) return 'relocate';
  // The capital has no generic retreat machine: broadside_shift is its authored reposition beat
  // (timer exit back to broadside_charge), so a broken-off capital re-enters its cycle instead of
  // parking on a stale flightPoint in a phase updateCapitalBroadside never advances.
  if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) return 'broadside_shift';
  return 'retreat';
}

export function updateRanged(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  // The ghost variant (ranged_stalker) is the disengager plus one authored difference: its fire
  // floor is the lock band — inside STALKER_MIN_FIRE_RANGE_WU it relocates instead of shooting,
  // and every spent window ends in a relocation leg to the opposite flank, never a plain reset.
  const stalker = record.doctrineId === CombatDoctrineId.RANGED_STALKER;
  const egressPhase = stalker ? 'relocate' : 'retreat';
  // The closing interrupt answers the TARGET's press — a hull must never read its own run-in as an
  // incoming charge. Mutual closure would count the disengager's approach speed too: any hull whose
  // cruise exceeds the threshold self-interrupted every ingress and orbited in retreat forever,
  // never reaching charge_cue (measured on fast survey hulls at cruise ~60+).
  const press = targetPressSpeed(self, target);
  const pressFloor = stalker ? STALKER_MIN_FIRE_RANGE_WU : RANGED_PRESS_FLOOR_WU;
  if (distance < pressFloor || press > 55) {
    if (record.phase !== egressPhase) {
      record.outcome = 'closing_interrupt';
      enter(record, egressPhase, tick, null);
    }
    return;
  }
  if (record.phase === 'relocate') {
    // The relocation leg ends once the hull is back outside the lock band; the timeout keeps a
    // pressed-forever stalker from circling in egress and never re-engaging. advanceCycle
    // re-picks the flank — the leg itself flipped the side at entry.
    if (distance >= STALKER_REJOIN_RANGE_WU || age >= STALKER_RELOCATE_MAX_TICKS) {
      advanceCycle(record, tick, 'outer_standoff');
    }
    return;
  }
  if (record.phase === 'retreat') {
    // Distance-gated egress exits need a clock (see INTERCEPTOR_EXTEND_MAX): a player who keeps
    // any MODERATE closing speed on the hull would otherwise pin it in retreat forever — one
    // volley, then a kite chase that never fights again. The hatch re-arms the cycle so a lazy
    // chase is answered with a fresh telegraphed volley. A constant hard press (>55) never
    // reaches this branch: the closing interrupt's early return preempts the whole leg, so the
    // hull simply stays running until the press eases — and because the clock keeps growing
    // through the leg, the re-arm lands on the first tolerated tick. Authored floor, unchanged:
    // inside RANGED_PRESS_FLOOR_WU the interrupt fires regardless of press, so a point-blank
    // chase (distance < 140) still pins the panic leg — outside this doctrine's volley envelope
    // by design.
    if ((distance >= 520 && press < 10) || age >= RANGED_RETREAT_MAX_TICKS) {
      // Release a stale egress point before re-arming: a disabled-target break pins this leg
      // with a flightPoint 960 WU out (beginEgress -> egressPoint), and a set flightPoint
      // outranks every maneuver in the planner — without the release the re-armed cycle
      // charges its volley while steering for the stale point. Same release beginReform and
      // advanceCycle make, and the same failure class the capital shift path fixes before
      // re-entering broadside_charge.
      record.flightPoint = null;
      enter(record, 'outer_standoff', tick, null);
    }
    return;
  }
  // Mothlight's iris is the sole warning clock. Keep the ordinary ranged press/retreat,
  // pressure, target and action gates, but do not race a second autonomous volley timer.
  const iris = self?.mothlightGunCadence;
  if (iris && !stalker) {
    if (!validMothlightGunCadence(iris, self, tick) || iris.targetId !== target.id
      || (target.occupantGeneration != null && iris.targetLife !== target.occupantGeneration)) {
      enter(record, 'reset', tick, null); return;
    }
    if (iris.phase === 'true_charge') {
      const firing = tick === iris.nextAttackTick;
      if (record.mothlightChargeStart !== iris.phaseStartTick) {
        record.mothlightChargeStart = iris.phaseStartTick;
        enter(record, 'charge_cue', iris.phaseStartTick, 'weapon_charge');
        record.telegraph = Object.freeze({ kind: 'weapon_charge', startedTick: iris.phaseStartTick,
          durationTicks: iris.nextAttackTick - iris.phaseStartTick });
        record.aimCommitBearing = corridorBearing(self, target);
      }
      if (firing) enter(record, 'fire_window', tick, null);
      else if (tick > iris.nextAttackTick) enter(record, 'reset', tick, null);
    } else {
      record.mothlightChargeStart = null;
      enter(record, iris.phase === 'retreat' || iris.phase === 'lost' ? 'retreat' : 'outer_standoff', tick, null);
    }
    return;
  }
  // The charge floor must meet the retreat trigger exactly: between them the doctrine had no
  // legal move — too close to fire, too far to flee — and a disengager parked inside the dead
  // band orbited in outer_standoff forever. Retreat is checked first, so the floor stays panic
  // territory; it lives below the 240-280 WU A5 envelope the authored standoff bands orbit in.
  if (record.phase === 'outer_standoff' && age >= RANGED_REPOSITION_TICKS
    && distance >= RANGED_PRESS_FLOOR_WU && distance <= 1100) {
    enter(record, 'charge_cue', tick, stalker ? 'sensor_ghost' : 'weapon_charge');
    // The corridor commits at the telegraph, not at the shot: the nose holds this forecast bearing
    // through the wind-up and the fire window can only refine inside a small bound, so a timed
    // lateral dodge or a line-of-sight break during the cue actually beats the volley.
    record.aimCommitBearing = corridorBearing(self, target);
  }
  else if (record.phase === 'charge_cue' && age >= doctrineTellTicks(record)) enter(record, 'fire_window', tick, null);
  else if (record.phase === 'fire_window' && age >= RANGED_FIRE_TICKS) {
    // While the announced corridor is still outside every mount cone the hull is mid-slew onto
    // the committed line — the window holds open so the volley releases the moment the guns
    // bear, instead of stranding the cue's commitment. Bounded: a corridor the hull can never
    // reach still ends the cycle.
    const corridorUnborne = Number.isFinite(record.aimCommitBearing)
      && Number.isFinite(self && self.rot)
      && Math.abs(wrapAngle(record.aimCommitBearing - self.rot)) > RANGED_CORRIDOR_BORE_RAD;
    if (!corridorUnborne || age >= RANGED_FIRE_MAX_TICKS) {
      if (stalker) {
        // Relocate-after-shot is the identity: the next volley always arrives from the other
        // flank, so the flip is deterministic, not hashed — the player can count on it.
        record.side = -record.side;
        enter(record, 'relocate', tick, null);
      } else {
        enter(record, 'reset', tick, null);
      }
    }
  }
  else if (record.phase === 'reset' && age >= RANGED_RESET_TICKS) advanceCycle(record, tick, 'outer_standoff');
}

/**
 * DUST P6 (BS-7): miniboss act variants for the shared `capital_broadside` line. The seven
 * miniboss capitals all fly the same doctrine id (their encounters stamp it — see
 * src/missions/capitalBossSpawn.js), so the seam that can differ PER BOSS is the authored
 * turret-loss edge set (`subsystems.phaseAtTurretsLost` on the enemy row — the only per-enemy
 * authored field on the doctrine's self view). Each variant row names its boss, matches that
 * exact edge authoring, and carries its own acts: fire cadence, shift cadence, standoff and
 * telegraph cue per stage. Bosses without a matching variant (including the Iron Maw, whose
 * authored [4, 10] edges drive the base table) keep the base CAPITAL_BOSS_CHOREOGRAPHY acts.
 */
export const CAPITAL_BROADSIDE_ACT_VARIANTS = Object.freeze({
  // NEST CARRIER — enemies.js authors phaseAtTurretsLost [1, 2] (her two gunwale mounts; "kill
  // a mount and that flank of the launch wash goes quiet"). The nest is the lightest hull on
  // the roster: she trades distance, not volume — long careful shifts while latched, shorter
  // beats once a bay is bare, and everything at once when both flanks are quiet.
  nest_carrier: Object.freeze({
    matchTurretPhaseEdges: Object.freeze([1, 2]),
    stages: Object.freeze([
      Object.freeze({ turretsLost: 0, fireTicks: 48, shiftTicks: 120, preferredRange: 300, cue: 'broadside_charge' }),
      Object.freeze({ turretsLost: 1, fireTicks: 60, shiftTicks: 84, preferredRange: 260, cue: 'wasp_wake' }),
      Object.freeze({ turretsLost: 2, fireTicks: 90, shiftTicks: 48, preferredRange: 210, cue: 'belly_launch' }),
    ]),
  }),
  // FURNACE MAW — enemies.js authors phaseAtTurretsLost [1, 3] (three jaw mounts; one cold jaw
  // is radiator trouble, all three is a starving battery). The maw EATS: long committed gnaw
  // windows with deliberate repositioning, tightening act by act as the jaws go quiet.
  furnace_maw: Object.freeze({
    matchTurretPhaseEdges: Object.freeze([1, 3]),
    stages: Object.freeze([
      Object.freeze({ turretsLost: 0, fireTicks: 84, shiftTicks: 96, preferredRange: 280, cue: 'heat_bloom' }),
      Object.freeze({ turretsLost: 1, fireTicks: 72, shiftTicks: 66, preferredRange: 240, cue: 'radiator_vent' }),
      Object.freeze({ turretsLost: 3, fireTicks: 108, shiftTicks: 36, preferredRange: 190, cue: 'feeding_frenzy' }),
    ]),
  }),
});

/** DUST P6: resolve a miniboss act variant by its authored turret-loss edge set, or null. */
function capitalActVariantFor(turretPhaseEdges) {
  if (!Array.isArray(turretPhaseEdges) || !turretPhaseEdges.length) return null;
  const key = turretPhaseEdges.join(',');
  for (const variant of Object.values(CAPITAL_BROADSIDE_ACT_VARIANTS)) {
    if (variant.matchTurretPhaseEdges.join(',') === key) return variant;
  }
  return null;
}

/** The stage list actually driving this capital: a DUST act variant when its edges match, else the choreography table. */
function resolveCapitalStages(record, self) {
  const table = CAPITAL_BOSS_CHOREOGRAPHY[record.doctrineId];
  if (record.doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE) {
    const variant = capitalActVariantFor(self && self.turretPhaseEdges);
    if (variant) return variant.stages;
  }
  return (table && table.stages) || CAPITAL_BOSS_CHOREOGRAPHY.capital_broadside.stages;
}

/**
 * Capital broadside + the three boss choreographies. The boss tables (CAPITAL_BOSS_CHOREOGRAPHY
 * in src/data/combatDefs.js) stage the fight by hull fraction: each stage has its own telegraph
 * cue, fire cadence and standoff, so a boss kill reads as acts — not one loop until death. A
 * stage transition interrupts the current act and re-enters broadside_charge with the new cue,
 * which is what the ai:telegraph / ai:doctrinePhase listeners (and the player) see.
 *
 * FB-020: the Iron Maw line stages on PHYSICAL mount loss — its enemy row authors
 * `phaseAtTurretsLost` edges, the self view carries `turretsLost`/`turretPhaseEdges`, and each
 * crossed edge advances one stage (swarmer vent, then the desperation battery). A hull without
 * authored turret edges keeps stage 0 regardless of hull damage — the health bar never drives
 * the fight. The other capital choreographies keep their hull-fraction acts.
 *
 * DUST P6: on the shared capital_broadside line, a matching act variant (above) supplies the
 * stages; the authored edges still drive stage advancement exactly as FB-020 describes.
 */
function capitalStageFor(record, self) {
  const edges = self && Array.isArray(self.turretPhaseEdges) ? self.turretPhaseEdges : [];
  const stages = resolveCapitalStages(record, self);
  if (record.doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE) {
    if (!edges.length) return stages[0];
    const lost = self && Number.isFinite(self.turretsLost) ? self.turretsLost : 0;
    let level = 0;
    for (const edge of edges) if (lost >= edge) level++;
    record.turretEdge = level;
    return stages[Math.min(level, stages.length - 1)];
  }
  const hull = self && Number.isFinite(self.hullFraction) ? self.hullFraction : 1;
  let stage = stages[0];
  for (const candidate of stages) {
    if (hull <= candidate.hullAtMost) stage = candidate;
  }
  return stage;
}

export function updateCapitalBroadside(record, tick, self, distance) {
  const stage = capitalStageFor(record, self);
  // DUST P6: the index must come from the stages actually driving this hull (a matched act
  // variant supplies its own list) — the base table's indexOf cannot see variant stage objects.
  const stageIndex = resolveCapitalStages(record, self).indexOf(stage);
  if (stageIndex > (record.bossStage || 0)) {
    // A new act begins: announce it through the charge telegraph even mid-broadside.
    record.bossStage = stageIndex;
    if (record.phase !== 'broadside_approach') {
      // An act that opens during the shift beat (a pressure break or disabled-target hatch just
      // put the hull on its egress point, then damage crossed the act threshold) completes that
      // shift exactly as its timer exit does: the cycle advances and the egress point is released.
      // Without this the boss charged and fired while steering for a point 960 WU away, because
      // a set flightPoint outranks every maneuver in the planner.
      if (record.phase === 'broadside_shift') record.cycle++;
      record.flightPoint = null;
      enter(record, 'broadside_charge', tick, stage.cue);
      return;
    }
  }
  const age = tick - record.phaseStartedTick;
  if (distance > 1100 && record.phase !== 'broadside_approach') {
    enter(record, 'broadside_approach', tick, null);
    return;
  }
  if (record.phase === 'broadside_approach' && distance <= stage.preferredRange + 640) {
    enter(record, 'broadside_charge', tick, stage.cue);
  } else if (record.phase === 'broadside_charge' && age >= DOCTRINE_TELEGRAPH_TICKS) {
    enter(record, 'broadside_fire', tick, null);
  } else if (record.phase === 'broadside_fire' && age >= stage.fireTicks) {
    record.side *= -1;
    enter(record, 'broadside_shift', tick, null);
  } else if (record.phase === 'broadside_shift' && age >= stage.shiftTicks) {
    record.cycle++;
    // Release the egress/shift steering point so the re-committed cycle steers on its own maneuver.
    record.flightPoint = null;
    enter(record, 'broadside_charge', tick, stage.cue);
  }
}

/**
 * The light-hull pack identity: short committed passes with a tight extend, so a swarm fight is
 * a rapid sequence of flank→flare→strike→extend beats instead of the raider flyby's long cycles.
 */
export function updatePackPursuit(record, tick, self, target, distance, perception) {
  // S10 last-three commit / S11 last-few hunt: a hull the wave marker says must come to the
  // pilot never buys a wounded retreat — the whole point of the commit is that the fight ends
  // here.
  const committed = !!(self && (self.swarmLastStand === true || self.swarmHunt === true
    || (self.ai && (self.ai.swarmLastStand === true || self.ai.swarmHunt === true))));
  const wound = committed ? 1 : woundedSubsystemFraction(self);
  // Hysteresis: a repaired-above-exit hull re-arms its one fallback; until then the spent wound
  // cannot re-trigger, so a crippled hull fights hurt instead of flickering press/retreat.
  if (wound >= PACK_WOUND_EXIT_FRACTION) {
    // The persisted latch counts as spent too: a record rebuilt after save:loaded starts armed,
    // so without the self flag here the re-arm pulse would never fire and the saved latch would
    // hold every later retreat closed.
    if (record.fallbackArmed === false || (self && self.woundedFallbackSpent === true)) {
      record.fallbackRearmed = true;
    }
    record.fallbackArmed = true;
  }
  if (record.phase === 'retreat' && committed) {
    enter(record, 'press', tick, null);
  } else if (record.phase === 'retreat') {
    // Allies move — re-resolve the anchor from current perception every tick rather than chasing
    // the position the packmate occupied when the run began.
    const anchor = retreatAnchorFor(self, target, perception);
    record.flightPoint = anchor || retreatFleePoint(self, target);
    const age = tick - record.phaseStartedTick;
    if ((anchor && pointWithin(self, anchor, PACK_RETREAT_ARRIVE_WU) && age >= PACK_RETREAT_MIN_TICKS)
      || age >= PACK_RETREAT_MAX_TICKS) {
      record.outcome = 'wounded_fallback';
      record.flightPoint = null;
      enter(record, 'press', tick, null);
    }
    return;
  }
  // The spent latch also lives on the entity (data.ai.woundedFallbackSpent): the doctrine record
  // is rebuilt empty after a save/load and a still-crippled hull must not buy a second retreat.
  const fallbackSpent = record.fallbackArmed === false
    || (self && self.woundedFallbackSpent === true);
  if (!fallbackSpent && wound <= PACK_WOUND_ENTER_FRACTION) {
    record.fallbackArmed = false;
    record.outcome = 'wounded_fallback';
    enter(record, 'retreat', tick, null);
    record.flightPoint = retreatAnchorFor(self, target, perception) || retreatFleePoint(self, target);
    return;
  }
  if (record.phase !== 'press' && distance <= PACK_PRESS_RANGE_WU) {
    enter(record, 'press', tick, null);
  }
}

/**
 * SF-056: damage to a meaningful subsystem — drive, teeth, eyes, or the power feeding all three.
 * A hull with no subsystem state reads intact and never takes the fallback.
 */
function woundedSubsystemFraction(self) {
  const fractions = self && self.subsystemFractions;
  if (!fractions || typeof fractions !== 'object') return 1;
  let min = 1;
  for (const id of PACK_WOUND_SUBSYSTEMS) {
    const fraction = Number(fractions[id]);
    if (Number.isFinite(fraction) && fraction < min) min = fraction;
  }
  return min;
}

/**
 * The pack's cover is its own hulls: nearest currently-visible friendly contact wins. Absent
 * friendlies, the shadow of the nearest hazard — put the rock between the hull and the shooter.
 * Both come from live perception only: a retreat toward a contact nobody holds is a guess at a
 * stale picture, not cover. Returns null when perception offers no affordance.
 */
function retreatAnchorFor(self, target, perception) {
  if (!perception || !Array.isArray(perception.contacts) || !self || !self.pos) return null;
  let ally = null, allyDistance = Infinity;
  let hazard = null, hazardDistance = Infinity;
  for (const contact of perception.contacts) {
    if (!contact || contact.alive === false || !contact.pos || contact.id === self.id) continue;
    const dx = contact.pos.x - self.pos.x;
    const dz = contact.pos.z - self.pos.z;
    const d = Math.hypot(dx, dz);
    if (contact.kind === ContactKind.SHIP && contact.hostile !== true
      && contact.team != null && self.team != null && contact.team === self.team
      && contact.visible === true) {
      if (d < allyDistance || (d === allyDistance && ally && compareIds(contact.id, ally.id) < 0)) {
        ally = contact; allyDistance = d;
      }
    } else if (contact.kind === ContactKind.HAZARD && contact.visible === true) {
      if (d < hazardDistance || (d === hazardDistance && hazard && compareIds(contact.id, hazard.id) < 0)) {
        hazard = contact; hazardDistance = d;
      }
    }
  }
  if (ally) return { x: ally.pos.x, z: ally.pos.z };
  if (hazard && target && target.pos) {
    // The cover shadow sits on the hazard's far side from the threat, one hull-width deep.
    const dx = hazard.pos.x - target.pos.x;
    const dz = hazard.pos.z - target.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const depth = (Number(hazard.radius) || 0) + PACK_RETREAT_COVER_DEPTH_WU;
    return { x: hazard.pos.x + (dx / len) * depth, z: hazard.pos.z + (dz / len) * depth };
  }
  return null;
}

/** No affordance perceived: run straight off the threat, bounded by PACK_RETREAT_MAX_TICKS. */
function retreatFleePoint(self, target) {
  const selfPos = self && self.pos ? self.pos : { x: 0, z: 0 };
  const from = target && target.pos ? target.pos : { x: selfPos.x, z: selfPos.z - 1 };
  let dx = selfPos.x - from.x;
  let dz = selfPos.z - from.z;
  const len = Math.hypot(dx, dz);
  if (!(len > 0.001)) { dx = 0; dz = 1; }
  else { dx /= len; dz /= len; }
  return { x: selfPos.x + dx * PACK_RETREAT_FLEE_WU, z: selfPos.z + dz * PACK_RETREAT_FLEE_WU };
}

export function updateSwarmPack(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  if (record.phase === 'ingress' && distance <= SWARM_INGRESS_RANGE_WU) enter(record, 'engine_flare', tick, 'engine_flare');
  else if (record.phase === 'engine_flare' && age >= doctrineTellTicks(record)) {
    record.closestDistance = distance;
    enter(record, 'strike', tick, null);
  } else if (record.phase === 'strike') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    const passed = runHasPassed(record, self, target, distance);
    if ((age >= SWARM_STRIKE_MIN_TICKS && passed) || strikeTimedOut(record, tick, age, distance, SWARM_STRIKE_MAX_TICKS, SWARM_STRIKE_BAND_WU)) {
      beginEgress(record, 'extend', tick, self, target, 'swarm_pass_complete');
    }
  } else if (record.phase === 'extend' && age >= SWARM_EXTEND_TICKS &&
    (distance >= 320 || age >= SWARM_EXTEND_MAX_TICKS)) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= SWARM_REFORM_TICKS) {
    advanceCycle(record, tick, 'ingress');
  }
}

/**
 * The mine-layer identity: flank to the wake band, telegraph the salted wake (cue `wake_mines`,
 * the same cue the minefield_wake encounter telegraphs), fly the drop line while the tacticalAI
 * verb port seeds mines behind the hull, then disengage and reform. Harassment, not commitment.
 */
export function updateMineLayer(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  const swarm = self?.swarmSpecialistKind === 'jackal';
  const tuning = SWARM_SPECIALIST_TUNING.jackal;
  if (record.phase === 'flank' && distance <= MINE_FLANK_RANGE_WU) enter(record, 'wake_cue', tick, 'wake_mines');
  else if (record.phase === 'wake_cue' && age >= (swarm ? Math.max(tuning.windupTicks, doctrineTellTicks(record)) : doctrineTellTicks(record))) enter(record, 'mine_drop', tick, null);
  else if (record.phase === 'mine_drop' && age >= (swarm ? tuning.activeTicks : MINE_DROP_TICKS)) {
    beginEgress(record, 'disengage', tick, self, target, 'wake_seeded');
  } else if (record.phase === 'disengage' && age >= MINE_DISENGAGE_TICKS &&
    (distance >= 520 || age >= MINE_DISENGAGE_MAX_TICKS)) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= MINE_REFORM_TICKS) {
    advanceCycle(record, tick, 'flank');
  }
}

/**
 * The shield-breaker identity: a committed closer that spears the shield layer (its burst carries
 * the ion channel + status_ionized) and peels BEFORE the grind — the counterplay is capacitor
 * discipline and catching the peel, not out-DPS-ing a committed brawler.
 */
export function updateShieldBreaker(record, tick, self, target, distance) {
  const age = tick - record.phaseStartedTick;
  if (record.phase === 'close' && distance <= SHIELD_CLOSE_RANGE_WU) enter(record, 'lance_cue', tick, 'shield_lance');
  else if (record.phase === 'lance_cue' && age >= doctrineTellTicks(record)) {
    record.closestDistance = distance;
    enter(record, 'lance', tick, null);
  } else if (record.phase === 'lance') {
    record.closestDistance = Math.min(record.closestDistance, distance);
    const passed = runHasPassed(record, self, target, distance);
    if ((age >= SHIELD_LANCE_TICKS && passed) || age >= SHIELD_LANCE_TICKS * 2) {
      beginEgress(record, 'peel', tick, self, target, 'shield_lanced');
    }
  } else if (record.phase === 'peel' && age >= SHIELD_PEEL_TICKS &&
    (distance >= 380 || age >= SHIELD_PEEL_MAX_TICKS)) {
    beginReform(record, tick);
  } else if (record.phase === 'reform' && age >= SHIELD_REFORM_TICKS) {
    advanceCycle(record, tick, 'close');
  }
}

function makeRecord(seed, tick, entityId, doctrineId, targetId, flightProfile) {
  const record = {
    doctrineId,
    flightProfile,
    phase: initialPhase(doctrineId),
    phaseStartedTick: tick,
    phaseChangedTick: tick,
    targetId: targetId == null ? null : targetId,
    actionTargetId: targetId == null ? null : targetId,
    cycle: 0,
    bossStage: 0,
    side: sideFor(seed, entityId, doctrineId, 0, targetId),
    telegraph: null,
    telegraphStartedTick: null,
    fireWindow: false,
    outcome: null,
    closestDistance: Infinity,
    strikeBandTick: null,
    flightPoint: null,
    ramAuthorized: false,
    preferredRange: null,
    aimCommitBearing: null,
    // LW-03: per-role corridor half-angle and the stamped commit's expiry tick (simTime).
    aimCommitCapRad: null,
    aimCommitUntilTick: null,
    // SF-056: the wounded fallback is armed until a subsystem wound spends it; it re-arms only
    // when the wounded subsystem is repaired past the exit band.
    fallbackArmed: true,
    // SF-048: the escort's sticky custody bind (carrier contact id), revalidated every update.
    custodyTargetId: null,
    _cachePosX: null,
    _cachePosZ: null,
    _cacheRot: null,
    _cachePhase: null,
    _cachedAttackLine: null,
    lastTick: tick,
    seed,
    entityId,
  };
  return record;
}

function enter(record, phase, tick, telegraphKind, telegraphTicks) {
  if (record.phase === phase && !telegraphKind) return;
  record.phase = phase;
  record.phaseStartedTick = tick;
  record.phaseChangedTick = tick;
  // telegraphTicks defaults to the cue beat alone; a doctrine whose announce IS the whole
  // armed window (the kamikaze fuse) declares the honest duration instead. A cohort hull's
  // tell floor stretches whichever beat it is handed, explicit or default.
  const durationTicks = Number.isFinite(telegraphTicks)
    ? Math.max(1, Math.floor(telegraphTicks), record.swarmTellFloor === true ? doctrineTellTicks(record) : 1)
    : doctrineTellTicks(record);
  record.telegraph = telegraphKind
    ? Object.freeze({ kind: telegraphKind, durationTicks, startedTick: tick })
    : null;
  record.telegraphStartedTick = telegraphKind ? tick : null;
    record.fireWindow = phase === 'strike' || phase === 'commit' || phase === 'fire_window'
    || phase === 'press'
    || phase === 'anchor_hold' || phase === 'broadside_fire'
    || phase === 'screen_hold' || phase === 'shield_dart'
    || phase === 'lance' || phase === 'mine_drop';
  // A committed firing corridor survives the charge_cue -> fire_window boundary (it IS the
  // corridor), but every other phase change drops it — retreat/reset must never hold a stale
  // forecast line. The committed-approach doctrines get the same span across their own
  // wind-up -> fire boundary (engine_flare -> strike/commit).
  const corridorPhase = phase === 'charge_cue' || phase === 'fire_window'
    || (runCorridorRecord(record) && RUN_CORRIDOR_PHASES.has(phase));
  if (!corridorPhase) {
    record.aimCommitBearing = null;
    record.aimCommitCapRad = null;
    record.aimCommitUntilTick = null;
  }
}

function advanceCycle(record, tick, phase) {
  record.cycle++;
  record.actionTargetId = record.targetId;
  record.closestDistance = Infinity;
  record.flightPoint = null;
  record.side = sideFor(record.seed, record.entityId, record.doctrineId, record.cycle, record.targetId);
  enter(record, phase, tick, null);
}

function beginEgress(record, phase, tick, self, target, outcome) {
  record.outcome = outcome;
  record.flightPoint = egressPoint(self, target, record.side);
  enter(record, phase, tick, null);
}

function beginReform(record, tick) {
  // The committed egress point owns only the overshoot/escape beat. Leaving it attached during
  // reform makes ManeuverPlanner prefer that stale world point over the live formation slot, so a
  // wing that says "regroup" continues flying away. Release it at the phase boundary.
  record.flightPoint = null;
  enter(record, 'reform', tick, null);
}

// Only the persistent record advances the phase. Live consumers lend their existing order
// for this turn. A standalone reader gets an immutable value it may keep across turns.
function projectOrder(record, target, directive, factionBehavior, self, order) {
  const phase = record.phase;
  const doctrineId = record.doctrineId;
  // Row 491 intent-cycle classification (see WINDUP_PHASES above) — derived, never authored,
  // so a phase can never drift out of its cycle class.
  const windup = WINDUP_PHASES.has(phase);
  const committedRun = committedAttackPhase(phase);
  const exposedRecovery = exposedRecoveryPhase(phase);
  if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) {
    const opening = resolveCapitalOpening(self);
    const cue = capitalOpeningAnnouncement(record.openingTransitionId || null, opening);
    record.openingOpen = opening.open;
    record.openingCue = cue ? cue.cue : null;
    record.openingTransitionId = opening.open ? opening.transitionId : null;
    if (opening.open) record.fireWindow = false;
  }
  // A CONTROL dispatch (security_response) or an ambush's marked prey is an authoritative
  // singleton assignment: the member must close on its named offender, not hold the squad's
  // formation anchor. Without this release, an ingress-locked member's breakFormation=false
  // triggers the maneuver planner's mustRejoin, steering it back to the jurisdiction slot —
  // responders park in a deterrence ring hundreds of WU short of the fire gate while the
  // offender fires untouched.
  const assignedTargetBreak = !!(directive && directive.formation
    && (directive.formation.breakReason === 'security_response_target'
      || directive.formation.breakReason === 'ambush_snare_prey'
      || directive.formation.breakReason === 'wanted_warrant_target'
      || directive.formation.breakReason === 'heist_pressure_target'
      || directive.formation.breakReason === 'swarm_hunt_target'
      // X-02: the onboarding raid wing's 'onboarding_raid:' ATTACK_RUN is the same class of
      // authoritative singleton assignment — it must close on the player it is staged for, not
      // hold a formation anchor parked on the crippled crew leader ~370 WU short of the fire gate.
      || directive.formation.breakReason === 'onboarding_raid_target'));
  // A committed firing corridor owns the nose as well as the guns: while the cue/window holds a
  // corridor bearing, facing rides it instead of tracking the live contact, so a lateral dodge
  // leaves both the hull line and the volley stale. The committed-approach doctrines run the
  // same contract across their own cue -> fire span (engine_flare -> strike/commit).
  const runCorridor = runCorridorRecord(record) && RUN_CORRIDOR_PHASES.has(phase);
  const aimCommitted = (phase === 'charge_cue' || phase === 'fire_window' || runCorridor)
    && Number.isFinite(record.aimCommitBearing);
  const cutterCommitted = doctrineId === CombatDoctrineId.SCISSORWAKE
    && (phase === 'spool_cue' || phase === 'attach_window') && record.cutterCorridor;
  const faceAngle = cutterCommitted ? record.cutterCorridor.heading : aimCommitted ? record.aimCommitBearing : null;
  let maneuverKind = ManeuverKind.INTERCEPT;
  let preferredRange = 180;
  let allowedActionId = null;
  let formationLocked = false;
  let maneuverTargetId = target ? target.id : record.targetId;
  let lateralSign = record.side;
  let faceTarget = false;
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY || doctrineId === CombatDoctrineId.BRAWLER_COMMIT) {
    const brawler = doctrineId === CombatDoctrineId.BRAWLER_COMMIT || record.flightProfile === 'brawler_commit';
    formationLocked = phase === 'ingress' || phase === 'reform';
    lateralSign = phase === 'ingress' || phase === 'reform' ? 0 : record.side;
    if (phase === 'extend' || phase === 'breakaway') {
      maneuverKind = ManeuverKind.INTERCEPT;
      maneuverTargetId = null;
    } else if (phase === 'reform') {
      // A CONTROL dispatch has no squad slot to rejoin: its reform beat is a re-commit on the
      // named offender. Formation-steering it home between passes is the measured stand-off —
      // pursuers sat 645-724 WU out cycling reform while the offender sat untouched.
      if (assignedTargetBreak) {
        maneuverKind = ManeuverKind.INTERCEPT;
      } else {
        maneuverKind = ManeuverKind.FORMATION;
        maneuverTargetId = null;
      }
    } else maneuverKind = ManeuverKind.INTERCEPT;
    // C1 engagement scale: egress holds inside the camera envelope, not off-screen.
    preferredRange = phase === 'extend' || phase === 'breakaway' ? 240
      : (brawler && phase === 'commit' ? 140 : (brawler ? 190 : 150));
    if (phase === 'strike' || phase === 'commit') allowedActionId = 'action_burst';
  } else if (doctrineId === CombatDoctrineId.SCISSORWAKE) {
    formationLocked = false;
    lateralSign = 0;
    if (phase === 'spool_cue') { maneuverKind = ManeuverKind.HOLD; maneuverTargetId = null; }
    else if (phase === 'escape') { maneuverKind = ManeuverKind.RETREAT; maneuverTargetId = null; }
    else if (phase === 'reform') { maneuverKind = ManeuverKind.FORMATION; maneuverTargetId = null; }
    else { maneuverKind = ManeuverKind.INTERCEPT; if (phase === 'attach_window') maneuverTargetId = null; }
    preferredRange = phase === 'flank' ? 60 : phase === 'attach_window' ? 0 : 160;
  } else if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER) {
    formationLocked = phase === 'reform';
    if (phase === 'escape') {
      maneuverKind = ManeuverKind.RETREAT;
      maneuverTargetId = null;
    } else if (phase === 'reform') {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
    } else maneuverKind = phase === 'flank' ? ManeuverKind.INTERCEPT : ManeuverKind.APPROACH_SOCKET;
    preferredRange = phase === 'flank' ? 190 : 90;
    if (phase === 'attach_window') allowedActionId = 'action_attach';
    if (phase === 'control') allowedActionId = 'action_reel';
  } else if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) {
    formationLocked = phase === 'approach' || phase === 'field_spool' || phase === 'anchor_hold' || phase === 'reform';
    lateralSign = 0;
    faceTarget = true;
    if (phase === 'recover' || phase === 'retreat') {
      maneuverKind = ManeuverKind.RETREAT;
      maneuverTargetId = null;
      preferredRange = 320;
    } else if (phase === 'reform') {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
      preferredRange = 320;
    } else if (phase === 'anchor_hold' || phase === 'field_spool') {
      maneuverKind = ManeuverKind.HOLD;
      preferredRange = 220;   // C1 engagement scale: controller hold stays inside the frame
    } else {
      maneuverKind = ManeuverKind.INTERCEPT;
      preferredRange = 340;
    }
    if (phase === 'anchor_hold') allowedActionId = 'action_burst';
  } else if (doctrineId === CombatDoctrineId.PACK_PURSUIT) {
    formationLocked = false;
    lateralSign = record.side;
    if (phase === 'retreat') {
      // SF-056: the wounded fallback flies record.flightPoint (ally hull or hazard shadow) as a
      // real retreat leg — guns off, nose off the target.
      maneuverKind = ManeuverKind.RETREAT;
      maneuverTargetId = null;
      faceTarget = false;
    } else {
      faceTarget = true;
      maneuverKind = phase === 'press' ? ManeuverKind.ORBIT : ManeuverKind.INTERCEPT;
    }
    // S10 last-three commit: a marked hull presses the innermost ring — the edge
    // pointers and the pursuit are the promise that nothing waits off-frame.
    preferredRange = self && (self.swarmLastStand === true || (self.ai && self.ai.swarmLastStand === true))
      ? PACK_ORBIT_RANGE_WU * (1 + PACK_ORBIT_RING_OFFSETS[0])
      : packOrbitRangeFor(record);
    if (phase === 'press') allowedActionId = 'action_burst';
  } else if (doctrineId === CombatDoctrineId.SWARM_PACK) {
    formationLocked = phase === 'ingress' || phase === 'reform';
    lateralSign = phase === 'ingress' || phase === 'reform' ? 0 : record.side;
    faceTarget = phase === 'engine_flare' || phase === 'strike';
    if (phase === 'extend') {
      maneuverKind = ManeuverKind.INTERCEPT;
      maneuverTargetId = null;
    } else if (phase === 'reform') {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
    } else if (phase === 'strike') {
      // The pass itself is a committed close orbit, not a straight intercept: the nose stays on
      // the target while the hull crosses, so the burst lands inside the tight pack band.
      maneuverKind = ManeuverKind.ORBIT;
      faceTarget = true;
      allowedActionId = 'action_burst';
    } else maneuverKind = ManeuverKind.INTERCEPT;
    preferredRange = phase === 'extend' ? 240 : 120;   // swarm lives inside the composed frame
  } else if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) {
    formationLocked = phase === 'reform';
    if (phase === 'disengage') {
      maneuverKind = ManeuverKind.RETREAT;
      maneuverTargetId = null;
      preferredRange = 320;
    } else if (phase === 'reform') {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
      preferredRange = 320;
    } else if (phase === 'wake_cue') {
      maneuverKind = ManeuverKind.HOLD;
      faceTarget = true;
      preferredRange = 300;
    } else if (phase === 'mine_drop') {
      // The drop line: keep the nose off the target so the hull flies its wake PAST the player.
      // NPC bombs release through bombs.drop (npcBombMirror + action_drop_bomb); commandDetonate
      // commits the fuze after arming. INF-030 / PQ-205.02.
      maneuverKind = ManeuverKind.INTERCEPT;
      faceTarget = false;
      preferredRange = 340;
      allowedActionId = 'action_drop_bomb';
    } else {
      maneuverKind = ManeuverKind.INTERCEPT;
      preferredRange = 300;
    }
  } else if (doctrineId === CombatDoctrineId.SHIELD_BREAKER) {
    formationLocked = phase === 'reform';
    if (phase === 'close') {
      maneuverKind = ManeuverKind.INTERCEPT;
      preferredRange = 220;
    } else if (phase === 'lance_cue') {
      maneuverKind = ManeuverKind.INTERCEPT;
      faceTarget = true;
      preferredRange = 200;
    } else if (phase === 'lance') {
      maneuverKind = ManeuverKind.ORBIT;
      faceTarget = true;
      preferredRange = 180;
      allowedActionId = 'action_burst';
    } else if (phase === 'peel') {
      maneuverKind = ManeuverKind.INTERCEPT;
      maneuverTargetId = null;
      preferredRange = 300;
    } else {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
      preferredRange = 300;
    }
  } else if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) {
    maneuverKind = ManeuverKind.ORBIT;
    // B3b: the broadside ring fits inside the composed frame, tightened act by act — the boss
    // stage table owns the number, the composed-frame floor owns the minimum.
    const bossStage = capitalStageFor(record, self);
    preferredRange = Math.max(180, bossStage.preferredRange);
    lateralSign = record.side;
    faceTarget = true;
    formationLocked = true;
    if (phase === 'broadside_fire') allowedActionId = 'action_burst';
  } else if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) {
    // The screen point in record.flightPoint owns positioning; the nose stays on the threat so
    // the hold's guns bear without re-aiming. The dart is a short committed lunge.
    faceTarget = true;
    formationLocked = phase !== 'shield_dart';
    if (phase === 'shield_dart') {
      maneuverKind = ManeuverKind.ORBIT;
      preferredRange = 150;
      lateralSign = record.side;
    } else if (phase === 'regroup') {
      maneuverKind = ManeuverKind.FORMATION;
      maneuverTargetId = null;
      preferredRange = 320;
    } else {
      maneuverKind = phase === 'screen_approach' ? ManeuverKind.INTERCEPT : ManeuverKind.HOLD;
      preferredRange = 120;
    }
    if (phase === 'screen_hold' || phase === 'shield_dart') allowedActionId = 'action_burst';
  } else if (doctrineId === CombatDoctrineId.DETONATOR_RUN) {
    // The run is a body problem, not a gun problem: the nose stays on the target through the lit
    // fuse and the committed phase just closes distance. allowedActionId never gets set —
    // detonation is a physics fact owned by impulseCharges, not a fire intent.
    // lateralSign stays 0 in every phase: a nonzero sign steers the intercept into the
    // flyby crossing lane (min 55 WU abeam), a corridor whose whole purpose is NOT touching —
    // a kamikaze can never enter its own 56 WU fuse ring from inside it. The egress lateral
    // flavor still comes from record.side where the egress point is minted.
    formationLocked = phase === 'ingress' || phase === 'reform';
    lateralSign = 0;
    faceTarget = phase === 'fuse_cue' || phase === 'commit';
    if (phase === 'breakaway') {
      maneuverKind = ManeuverKind.INTERCEPT;
      maneuverTargetId = null;
    } else if (phase === 'reform') {
      // No squad slot to rejoin when the dispatch owns the target (survival cohorts, ambushes):
      // reform is a re-commit on the named hull, same rule the interceptor learned.
      if (assignedTargetBreak) {
        maneuverKind = ManeuverKind.INTERCEPT;
      } else {
        maneuverKind = ManeuverKind.FORMATION;
        maneuverTargetId = null;
      }
    } else {
      maneuverKind = ManeuverKind.INTERCEPT;
    }
    preferredRange = phase === 'commit' ? 24
      : phase === 'fuse_cue' ? 80
        : phase === 'breakaway' ? 240
          : phase === 'reform' ? 300
            : 170;
  } else {
    maneuverKind = phase === 'retreat' ? ManeuverKind.RETREAT
      : (phase === 'outer_standoff' || phase === 'reset' || phase === 'relocate' ? ManeuverKind.ORBIT : ManeuverKind.HOLD);
    preferredRange = phase === 'relocate' ? STALKER_REJOIN_RANGE_WU : 240;   // B3b: default standoff orbits inside the composed frame
    // The standoff orbit is translational: fixed-gun ships keep their nose on the target while
    // sliding around the engagement ring, so even high-inertia hulls are aligned before the cue.
    // Once the corridor commits the nose rides that bearing instead — a dodge during the wind-up
    // must leave the line stale, not pull it back onto the contact.
    faceTarget = phase !== 'retreat' && phase !== 'relocate' && !aimCommitted;
    if (phase === 'fire_window') allowedActionId = 'action_burst';
  }
  // Every phase egressPhaseFor can return: a doctrine parked on a disabled-target or pressure-break
  // egress must keep its egress range instead of falling back to the faction standoff band.
  const isEgress = phase === 'extend' || phase === 'breakaway' || phase === 'escape' || phase === 'recover'
    || phase === 'retreat' || phase === 'disengage' || phase === 'peel'
    || phase === 'regroup' || phase === 'broadside_shift' || phase === 'relocate';
  if (factionBehavior && !isEgress && !IDENTITY_OWNED_RANGE_DOCTRINES.has(doctrineId)) {
    preferredRange = factionBehavior.preferredRange;
  }
  // Vent press (src/ai/ventPress.js): a crew that saw the pilot's guns vent tightens whatever band
  // it is holding for the window. Egress keeps its egress range; the stamp self-expires.
  if (!isEgress && self && self.activity && self.activity.reason === VENT_PRESS_REASON) {
    preferredRange = ventPressRange(preferredRange);
  }
  if (assignedTargetBreak) formationLocked = false;
  const out = order ?? {};
  out.doctrineId = doctrineId;
  out.cutterAttachmentId = doctrineId === CombatDoctrineId.SCISSORWAKE ? record.cutterAttachmentId || null : null;
  out.flightProfile = record.flightProfile;
  out.phase = phase;
  out.phaseStartedTick = record.phaseStartedTick;
  out.targetId = target ? target.id : record.targetId;
  out.actionTargetId = record.actionTargetId;
  out.cycle = record.cycle;
  out.side = record.side;
  out.lateralSign = lateralSign;
  out.faceTarget = faceTarget;
  out.faceAngle = faceAngle;
  if (aimCommitted) {
    const bearing = record.aimCommitBearing;
    const capRad = Number.isFinite(record.aimCommitCapRad) ? record.aimCommitCapRad : SNIPER_AIM_CORRECTION_RAD;
    const untilTick = Number.isInteger(record.aimCommitUntilTick) ? record.aimCommitUntilTick : undefined;
    // Event listeners can retain this corridor after the hull changes course.
    if (!out.aimCommit || out.aimCommit.bearing !== bearing || out.aimCommit.capRad !== capRad
      || out.aimCommit.untilTick !== untilTick) {
      out.aimCommit = Object.freeze(untilTick === undefined ? { bearing, capRad } : { bearing, capRad, untilTick });
    }
  } else out.aimCommit = null;
  out.telegraph = record.telegraph;
  out.telegraphStarted = record.telegraphStartedTick === record.lastTick;
  // Row 491 intent cycle: the beat the hull is flying (see WINDUP_PHASES above).
  out.windup = windup;
  out.committedRun = committedRun;
  out.exposedRecovery = exposedRecovery;
  // FB-020: the boss stage + turret-loss edge ride the doctrinePhase emission so a transition
  // telegraphed by the stage cue is also identifiable as the physical loss that caused it.
  out.bossStage = record.bossStage || 0;
  out.turretEdge = record.turretEdge || 0;
  out.fireWindow = !!record.fireWindow;
  out.ramAuthorized = record.ramAuthorized === true;
  // S11: the last-few hunt order (see update()). Surface-only; the maneuver layer turns it
  // into the boost approach and the order's ACTIVITY remains the authoritative assignment.
  out.hunt = record.swarmHunt === true;
  out.phaseChanged = !!target && record.phaseChangedTick === record.lastTick;
  out.formationLocked = formationLocked;
  out.maneuverTargetId = maneuverTargetId;
  out.flightPoint = doctrineId === CombatDoctrineId.SCISSORWAKE && phase === 'spool_cue' ? null : record.flightPoint;
  out.openingOpen = record.openingOpen === true;
  out.openingCue = record.openingCue || null;
  out.openingTransitionId = record.openingTransitionId || null;
  out.maneuverKind = maneuverKind;
  out.preferredRange = preferredRange;
  out.allowedActionId = allowedActionId;
  out.outcome = record.outcome;
  out.fallbackSpent = record.fallbackArmed === false;
  out.fallbackRearmed = record.fallbackRearmed === true;
  out.contestKind = doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER && phase === 'control'
    ? 'tether-control-contest'
    : null;
  out.directiveTargetId = directive && directive.objective && directive.objective.targetId;
  record.preferredRange = preferredRange;
  out.attackLine = attackLineFor(record, self);
  return order ? out : Object.freeze(out);
}

/**
 * Computes the readable attack line / forward threat corridor for an interceptor or attacker.
 * Active during attack cue (engine_flare/charge_cue) and firing pass (strike/commit/fire_window).
 */
export function attackLineFor(record, self) {
  if (record?.doctrineId === CombatDoctrineId.SCISSORWAKE
    && (record.phase === 'spool_cue' || record.phase === 'attach_window')) return record.cutterCorridor || null;
  if (!self || !self.pos) return null;
  const phase = record && record.phase;
  const active = phase === 'strike' || phase === 'engine_flare'
    || phase === 'commit' || phase === 'fire_window' || phase === 'charge_cue';
  if (!active) return null;

  const px = finite(self.pos.x);
  const pz = finite(self.pos.z);
  const rot = Number.isFinite(self.rot) ? self.rot : 0;
  // LW-03: a committed-approach record draws its stamped firing corridor, not the hull's
  // transient heading — the announced lane IS the lane the volley can still correct inside.
  const charged = record.doctrineId === CombatDoctrineId.RANGED_DISENGAGER
    && (phase === 'charge_cue' || phase === 'fire_window');
  const heading = (charged || (runCorridorRecord(record) && RUN_CORRIDOR_PHASES.has(phase)))
    && Number.isFinite(record.aimCommitBearing) ? record.aimCommitBearing : rot;

  if (record && record._cachedAttackLine &&
      record._cachePosX === px &&
      record._cachePosZ === pz &&
      record._cacheRot === rot &&
      record._cachePhase === phase &&
      record._cacheAim === heading) {
    return record._cachedAttackLine;
  }

  const range = Number.isFinite(record && record.preferredRange) ? Math.max(480, record.preferredRange * 2.5) : 480;
  const halfWidth = Math.max(32, (self.radius || 14) + 18);
  const line = Object.freeze({
    origin: Object.freeze({ x: px, z: pz }),
    heading,
    dir: Object.freeze({ x: Math.cos(heading), z: Math.sin(heading) }),
    range,
    halfWidth,
  });

  if (record && !Object.isFrozen(record)) {
    record._cachePosX = px;
    record._cachePosZ = pz;
    record._cacheRot = rot;
    record._cachePhase = phase;
    record._cacheAim = heading;
    record._cachedAttackLine = line;
  }

  return line;
}

/**
 * Evaluates whether a point in space (e.g. the player's position) lies within the attack line threat corridor.
 */
export function isPointOnAttackLine(attackLine, point) {
  if (!attackLine || !attackLine.origin || !attackLine.dir || !point) return false;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
  const dx = point.x - attackLine.origin.x;
  const dz = point.z - attackLine.origin.z;
  const along = dx * attackLine.dir.x + dz * attackLine.dir.z;
  if (along < 0 || along > attackLine.range) return false;
  const cross = Math.abs(dx * (-attackLine.dir.z) + dz * attackLine.dir.x);
  return cross <= attackLine.halfWidth;
}

function targetScore(doctrineId, contact, ward = null) {
  const threat = finite(contact.threat, 0);
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY) {
    return threat * 5 + bandScore(contact.mobilityBand, ['low', 'medium', 'high']) * 2;
  }
  if (doctrineId === CombatDoctrineId.PACK_PURSUIT || doctrineId === CombatDoctrineId.SWARM_PACK) {
    // The pack votes for the closest soft thing: mobility over mass, so passes converge on one
    // hull instead of scattering across the formation.
    return threat * 5 + bandScore(contact.mobilityBand, ['high', 'medium', 'low']) * 3;
  }
  if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) {
    // The wake is the weapon: fast, valuable, predictable traffic outranks clean kills. Slow
    // heavies turn inside the seeded lane anyway.
    return threat * 2 + bandScore(contact.cargoBand, ['empty', 'light', 'valuable', 'rich']) * 3
      + bandScore(contact.mobilityBand, ['high', 'medium', 'low']) * 2;
  }
  if (doctrineId === CombatDoctrineId.SHIELD_BREAKER) {
    // Spear the biggest shield wallet first — the lance is worth most against a full capacitor.
    return threat * 4 + bandScore(contact.operationalMassBand, ['light', 'medium', 'heavy', 'capital']) * 2;
  }
  if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) {
    // Rate hostiles by how hard they press the ward, not by what they are worth to me: a light
    // scout sitting on the ward outranks a rich freighter far from it. No ward → plain threat.
    const base = threat * 4;
    if (!ward || !ward.pos || !contact.pos) return base;
    const d = Math.hypot(contact.pos.x - ward.pos.x, contact.pos.z - ward.pos.z);
    return base + Math.max(0, 1 - d / ESCORT_THREAT_RING_WU) * 6;
  }
  if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER) {
    // WAS: `if (contact.tethered) return -100;` — a flat veto, no comment, introduced by c875aa40
    // ("fix(combat): make the opening fair and controllable"), a 37-file 5138-line commit with an
    // EMPTY BODY and no cited failure. It is not an opening-fairness tweak that leaked; it shipped
    // with the doctrine file itself.
    //
    // Why it had to go: `contact.tethered` is true for any entity that is EITHER end of an active
    // attachment (src/systems/aiPorts.js:446-447 indexes by ownerId AND targetId). The player is
    // therefore "tethered" the moment his own Massline touches anything at all — a rock, a chunk,
    // a wingman. So the veto made a raider drop the player as a doctrine target for using the
    // game's signature verb, and the AI layer already disagreed with itself about it:
    // src/ai/squad.js:346 and :459 give a tethered contact a POSITIVE bonus.
    //
    // Sizing. The same fact already costs a lined contact the full six points of
    // `tetherabilityBand: 'poor'` (aiPorts.js:984) — the honest "a line is in the way, this is
    // harder for ME to attach" signal, which stays. The bonus has to clear that cost before it can
    // express anything, so +8 nets exactly one band-step (+2) of preference over the same contact
    // free. That is a nudge, not a hijack: a heavy, rich, easily-lassoed hull still outranks a
    // lined empty scout, and a raider never abandons a good target to chase a bad tethered one.
    return threat + (contact.tethered ? TETHERED_PREY_BONUS : 0) +
      bandScore(contact.operationalMassBand, ['light', 'medium', 'heavy', 'capital']) * 2 +
      bandScore(contact.cargoBand, ['empty', 'light', 'valuable', 'rich']) * 2 +
      bandScore(contact.tetherabilityBand, ['poor', 'fair', 'good', 'excellent']) * 2;
  }
  if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) {
    return threat * 4 + (3 - bandScore(contact.mobilityBand, ['low', 'medium', 'high'])) * 3 +
      bandScore(contact.cargoBand, ['empty', 'light', 'valuable', 'rich']);
  }
  return threat * 5 + (3 - bandScore(contact.mobilityBand, ['low', 'medium', 'high'])) * 2;
}

function combatActorEligible(perception) {
  const self = perception && perception.self;
  const activity = self && self.activity;
  const kind = activity && activity.kind;
  const roe = self && self.roe;
  if (roe === 'weapons_free') return kind === 'attack_run' || kind === 'reposition' || kind === 'screen';
  if (roe === 'lawful_wanted_only') return kind === 'patrol_route' || kind === 'scan_approach';
  return false;
}

function conditionalHostilityActor(perception) {
  return perception && perception.self && perception.self.roe === 'lawful_wanted_only';
}

function bandScore(value, ordered) {
  const index = ordered.indexOf(String(value || ''));
  return index < 0 ? 0 : index;
}

function initialPhase(doctrineId) {
  if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER || doctrineId === CombatDoctrineId.SCISSORWAKE) return 'flank';
  if (doctrineId === CombatDoctrineId.RANGED_DISENGAGER
    || doctrineId === CombatDoctrineId.RANGED_STALKER) return 'outer_standoff';
  if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) return 'approach';
  if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) return 'broadside_approach';
  if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) return 'screen_approach';
  if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) return 'flank';
  if (doctrineId === CombatDoctrineId.SHIELD_BREAKER) return 'close';
  return 'ingress';
}

function flightProfileFor(doctrineId, self) {
  if (doctrineId === CombatDoctrineId.BRAWLER_COMMIT) return 'brawler_commit';
  if (doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_TOLLMAN
    || doctrineId === CombatDoctrineId.CAPITAL_BROADSIDE_ALA) return 'capital_broadside';
  if (doctrineId === CombatDoctrineId.ESCORT_SCREEN) return 'escort_screen';
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY &&
    (self && (self.operationalMassBand === 'heavy' || self.operationalMassBand === 'capital'))) {
    return 'brawler_commit';
  }
  if (doctrineId === CombatDoctrineId.INTERCEPTOR_FLYBY) return 'flyby';
  if (doctrineId === CombatDoctrineId.TETHER_CONTROL_RAIDER || doctrineId === CombatDoctrineId.SCISSORWAKE) return 'tether_raider';
  if (doctrineId === CombatDoctrineId.FIELD_ANCHOR_CONTROLLER) return 'field_anchor';
  // The identity doctrines reuse published flight profiles: their motion vocabulary (a close
  // pass, a standoff wake line, a hit-and-run pass) is already expressed by the planner through
  // maneuverKind + preferredRange, and downstream consumers only know these profile strings.
  if (doctrineId === CombatDoctrineId.PACK_PURSUIT) return 'pack_pursuit';
  if (doctrineId === CombatDoctrineId.SWARM_PACK || doctrineId === CombatDoctrineId.SHIELD_BREAKER) return 'flyby';
  if (doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) return 'ranged_standoff';
  if (doctrineId === CombatDoctrineId.DETONATOR_RUN) return 'detonator_run';
  return 'ranged_standoff';
}

// A CONTROL dispatch names its offender twice: doctrine.js stamps the squad directive's formation
// with breakReason 'security_response_target', and the member's own activity is an attack_run
// whose reason is 'security_response:<incident>'. Either is enough; the activity survives an
// Enemy Mind formation rewrite that replaces the break reason.
function securityDispatched(directive, self) {
  const formation = directive && directive.formation;
  if (formation && (formation.breakReason === 'security_response_target' || formation.breakReason === 'wanted_warrant_target')) return true;
  const activity = self && self.activity;
  return !!(activity && activity.kind === 'attack_run' && activity.targetId != null
    && (String(activity.reason || '').startsWith('security_response:') || String(activity.reason || '').startsWith('wanted_warrant:')));
}

function interceptorTargetStationary(target) {
  const vel = target && target.vel;
  if (!vel || !Number.isFinite(vel.x) || !Number.isFinite(vel.z)) return false;
  return Math.hypot(vel.x, vel.z) <= INTERCEPTOR_STATIONARY_TARGET_SPEED;
}

// The strike's max clock starts when the pass first enters its band (re-armed per strike phase);
// a pass that never closes still ends at STRIKE_CLOSE_CAP_TICKS.
function strikeTimedOut(record, tick, age, distance, maxTicks, bandWu) {
  if (record.strikeBandTick == null || record.strikeBandTick < record.phaseStartedTick) {
    record.strikeBandTick = distance <= bandWu ? tick : null;
  }
  return (record.strikeBandTick != null && tick - record.strikeBandTick >= maxTicks) || age >= STRIKE_CLOSE_CAP_TICKS;
}

function runHasPassed(record, self, target, distance) {
  if (!self || !target) return false;
  if (record.closestDistance < 220 && distance > record.closestDistance + 32) return true;
  const vx = finite(self.vel && self.vel.x);
  const vz = finite(self.vel && self.vel.z);
  const speed = Math.hypot(vx, vz);
  const fx = speed > 8 ? vx / speed : Math.cos(finite(self.rot));
  const fz = speed > 8 ? vz / speed : Math.sin(finite(self.rot));
  const tx = finite(target.pos && target.pos.x) - finite(self.pos && self.pos.x);
  const tz = finite(target.pos && target.pos.z) - finite(self.pos && self.pos.z);
  return tx * fx + tz * fz < -24;
}

/**
 * The firing corridor a ranged disengager commits to at cue entry: the world bearing of where the
 * target will be when a bolt arrives. The forecast uses the shooter's fastest aim-following bolt
 * speed when the sensor frame carries it (aimProjectileSpeed, plumbed by aiPorts' sensorSelf), so
 * the telegraphed line and the released volley agree within the correction band; without the hint
 * the corridor falls back to a conservative nominal. Computed once — the corridor is never
 * re-solved, which is what makes the shot baitable.
 */
function corridorBearing(self, target) {
  if (!self || !self.pos || !target || !target.pos) return null;
  const dx = finite(target.pos.x) - finite(self.pos.x);
  const dz = finite(target.pos.z) - finite(self.pos.z);
  const projSpeed = finite(self.aimProjectileSpeed) > 0
    ? self.aimProjectileSpeed
    : SNIPER_CORRIDOR_NOMINAL_SPEED;
  const tof = Math.hypot(dx, dz) / projSpeed;
  return Math.atan2(
    dz + finite(target.vel && target.vel.z) * tof,
    dx + finite(target.vel && target.vel.x) * tof,
  );
}

/**
 * LW-03: the two committed-approach doctrines run a firing corridor across their own
 * wind-up -> fire boundary. Gated on doctrine id — never a shared phase name — so swarm
 * engine_flare/strike and the detonator's commit stay outside the corridor contract.
 */
function runCorridorRecord(record) {
  const id = record && record.doctrineId;
  return id === CombatDoctrineId.BRAWLER_COMMIT || id === CombatDoctrineId.INTERCEPTOR_FLYBY;
}

/**
 * Stamp the run's committed firing lane at wind-up entry: the forecast fire-solution bearing
 * (frozen for the whole run — it is never re-solved, which is what makes it baitable), the
 * role's correction cap, and a worst-case expiry tick. The phase clocks always land first;
 * the stamp lives in the record so a reload/inspect can see the commitment too.
 */
function stampRunCorridor(record, tick, self, target, capRad, runMaxTicks) {
  record.aimCommitBearing = corridorBearing(self, target);
  record.aimCommitCapRad = capRad;
  record.aimCommitUntilTick = Number.isInteger(tick)
    ? tick + DOCTRINE_TELEGRAPH_TICKS + runMaxTicks : null;
}

/**
 * Consulted during the wind-up only. The committed lane is dead when the live re-solved fire
 * bearing has left the wedge — a dodge carried it out; a held course never does — or the
 * stamped commit outlived its authored bound (defensive; the phase clocks land first). A dead
 * lane before release waves the run off into its authored egress: the telegraph promised that
 * corridor, and flying the pass anyway would spend bolts down a lane the dodge already beat.
 * Once the run is flying (strike/commit) this check is deliberately not consulted — closing
 * geometry makes a fixed lateral offset read as a growing angular escape, and the corridor
 * clamp already keeps those shots inside the announced lane.
 */
function runCorridorEscaped(record, tick, self, target) {
  if (!Number.isFinite(record.aimCommitBearing)) return false;
  if (Number.isInteger(record.aimCommitUntilTick) && tick > record.aimCommitUntilTick) return true;
  const fresh = corridorBearing(self, target);
  if (!Number.isFinite(fresh)) return false;
  const cap = Number.isFinite(record.aimCommitCapRad)
    ? Math.abs(record.aimCommitCapRad) : SNIPER_AIM_CORRECTION_RAD;
  return Math.abs(wrapAngle(fresh - record.aimCommitBearing)) > cap;
}

/**
 * The world point a brawler commits its mass to: the target's forecast position at arrival,
 * pushed past it along the approach line. Driving at a fixed point — not the live contact — is
 * what turns the hull into a committed moving obstacle instead of a sticky orbit.
 */
function committedChargePoint(self, target, distance) {
  const sx = finite(self && self.pos && self.pos.x);
  const sz = finite(self && self.pos && self.pos.z);
  const dx = finite(target && target.pos && target.pos.x) - sx;
  const dz = finite(target && target.pos && target.pos.z) - sz;
  const tof = Math.min(2, Math.max(0.2, distance / BRAWLER_CHARGE_LEAD_SPEED));
  const fx = sx + dx + finite(target && target.vel && target.vel.x) * tof;
  const fz = sz + dz + finite(target && target.vel && target.vel.z) * tof;
  const ex = fx - sx;
  const ez = fz - sz;
  const len = Math.hypot(ex, ez) || 1;
  return Object.freeze({
    x: fx + (ex / len) * BRAWLER_CHARGE_OVERSHOOT_WU,
    z: fz + (ez / len) * BRAWLER_CHARGE_OVERSHOOT_WU,
  });
}

// Unit heading (dx, dz) clamped into the away cone around the bearing from target to self,
// keeping its tangential sign (the run's sweep side). Returns null when already inside the cone.
function clampIntoAwayCone(dx, dz, ux, uz, minCos) {
  if (dx * ux + dz * uz >= minCos) return null;
  const sweep = -dx * uz + dz * ux >= 0 ? 1 : -1;
  const sin = Math.sqrt(Math.max(0, 1 - minCos * minCos));
  return { x: ux * minCos - uz * sin * sweep, z: uz * minCos + ux * sin * sweep };
}

// Keep a committed egress leg pointed out of the LIVE target's reach. The stored point is re-aimed
// only when its bearing has left the away cone (the target moved, or the hull is still carrying
// momentum past it); a leg that is already opening keeps its point.
function trackEgressPoint(record, self, target) {
  if (!record.flightPoint || !EGRESS_PHASES.has(record.phase) || !self || !self.pos || !target || !target.pos) return;
  const sx = finite(self.pos.x);
  const sz = finite(self.pos.z);
  const fx = record.flightPoint.x - sx;
  const fz = record.flightPoint.z - sz;
  const fl = Math.hypot(fx, fz);
  const ax = sx - finite(target.pos.x);
  const az = sz - finite(target.pos.z);
  const al = Math.hypot(ax, az);
  if (!(fl > 1) || !(al > 1)) return;
  const dir = clampIntoAwayCone(fx / fl, fz / fl, ax / al, az / al, EGRESS_AWAY_MIN_COS);
  if (!dir) return;
  record.flightPoint = Object.freeze({ x: sx + dir.x * RUN_EGRESS_DISTANCE, z: sz + dir.z * RUN_EGRESS_DISTANCE });
}

function egressPoint(self, target, side) {
  const sx = finite(self && self.pos && self.pos.x);
  const sz = finite(self && self.pos && self.pos.z);
  const vx = finite(self && self.vel && self.vel.x);
  const vz = finite(self && self.vel && self.vel.z);
  const speed = Math.hypot(vx, vz);
  let dx = speed > 8 ? vx / speed : Math.cos(finite(self && self.rot));
  let dz = speed > 8 ? vz / speed : Math.sin(finite(self && self.rot));
  if (speed <= 8 && target && target.pos) {
    const awayX = sx - finite(target.pos.x);
    const awayZ = sz - finite(target.pos.z);
    const length = Math.hypot(awayX, awayZ);
    if (length > 1) {
      dx = awayX / length;
      dz = awayZ / length;
    }
  }
  const lateral = side < 0 ? -1 : 1;
  if (target && target.pos) {
    const ax = sx - finite(target.pos.x);
    const az = sz - finite(target.pos.z);
    const al = Math.hypot(ax, az);
    if (al > 1) {
      const dir = clampIntoAwayCone(dx, dz, ax / al, az / al, EGRESS_AWAY_MIN_COS);
      if (dir) { dx = dir.x; dz = dir.z; }
    }
  }
  return Object.freeze({
    x: sx + dx * RUN_EGRESS_DISTANCE - dz * lateral * 80,
    z: sz + dz * RUN_EGRESS_DISTANCE + dx * lateral * 80,
  });
}

/**
 * True when a control line owned by somebody OTHER than this raider is already attached to the
 * body it is about to lasso. Reads the same TETHER contact stream `ownedTether` uses
 * (src/systems/aiPorts.js:748-778 publishes `ownerId` and `targetId` on every visible attachment),
 * so a foreign line is seen exactly when its midpoint is in sensor range or the raider is an
 * endpoint. Deliberately narrow: the player owning a line to something else is not contention.
 */
function contestedByForeignLine(perception, entityId, targetId) {
  if (!perception || !Array.isArray(perception.contacts) || targetId == null) return false;
  return perception.contacts.some((contact) => contact
    && contact.kind === ContactKind.TETHER
    && contact.targetId === targetId
    && contact.ownerId !== entityId);
}

function ownedTether(perception, entityId, targetId) {
  return perception && Array.isArray(perception.contacts)
    ? perception.contacts.find((contact) => contact && contact.kind === ContactKind.TETHER &&
      contact.ownerId === entityId && (targetId == null || contact.targetId === targetId)) || null
    : null;
}

function vectorReversed(perception, target) {
  const self = perception && perception.self;
  return closingSpeed(self, target) > 90;
}

function hasTag(contact, tag) {
  return !!contact && Array.isArray(contact.tags) && contact.tags.includes(tag);
}

function closingSpeed(self, target) {
  if (!self || !self.pos || !target || !target.pos) return 0;
  const dx = finite(target.pos.x) - finite(self.pos.x);
  const dz = finite(target.pos.z) - finite(self.pos.z);
  const length = Math.hypot(dx, dz);
  if (length <= 1e-6) return 0;
  const rvx = finite(target.vel && target.vel.x) - finite(self.vel && self.vel.x);
  const rvz = finite(target.vel && target.vel.z) - finite(self.vel && self.vel.z);
  return -(rvx * dx + rvz * dz) / length;
}

/** Positive when the target itself moves toward self — the press a disengager flees. */
function targetPressSpeed(self, target) {
  if (!self || !self.pos || !target || !target.pos) return 0;
  const dx = finite(target.pos.x) - finite(self.pos.x);
  const dz = finite(target.pos.z) - finite(self.pos.z);
  const length = Math.hypot(dx, dz);
  if (length <= 1e-6) return 0;
  const tvx = finite(target.vel && target.vel.x);
  const tvz = finite(target.vel && target.vel.z);
  return -(tvx * dx + tvz * dz) / length;
}

function sideFor(seed, entityId, doctrineId, cycle, targetId) {
  return hashUnit(seed, entityId, doctrineId, cycle, targetId) < 0.5 ? -1 : 1;
}

function frozenRecord(record) {
  if (!record) return null;
  return Object.freeze({
    doctrineId: record.doctrineId,
    flightProfile: record.flightProfile,
    phase: record.phase,
    phaseStartedTick: record.phaseStartedTick,
    targetId: record.targetId,
    cycle: record.cycle,
    side: record.side,
    fireWindow: record.fireWindow,
    outcome: record.outcome,
    lastTick: record.lastTick,
    // SF-048: the escort's sticky custody bind, for inspection surfaces.
    custodyTargetId: record.custodyTargetId,
  });
}

function compareIds(a, b) {
  const an = Number(a);
  const bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return an - bn;
  return stableId(a).localeCompare(stableId(b));
}
