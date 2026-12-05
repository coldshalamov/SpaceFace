import { createOrchardEncounter } from '../world/anvilOrchardEncounter.js';
// BP-05.1/BARK-01 situational radio cadence.
//
// Observer-only voice surfacing for already-live ship state. It reads AI/contact transitions,
// routes faction-specific lines through voiceArbiter's bark channel, and writes only its own
// state.barkDirector receipt cache so combat/AI/economy behavior stays unchanged.
import {
  BARK_EVENT_SITUATIONS,
  BARK_SITUATIONS,
  adriftConfessionBarkFor,
  barkFor,
  dockDeedBarkFor,
  freightRaiderEscapeBarkFor,
  historyBarkFor,
  hullRecognitionBarkFor,
  lawResponseBarkFor,
  lawStepBarkFor,
  oreFloodBarkFor,
  stationPaBarkFor,
  patrolInterventionHailFor,
  pursuitBarkFor,
  rivalScavengerLineFor,
  spillVultureBarkFor,
  pilotPersonalityHailFor,
  gratitudeParcelBarkFor,
  sectorGreetingBarkFor,
  surrenderBarkFor,
  trafficRoleHail,
  tumbleRakeBarkFor,
  thrownWreckBarkFor,
  witnessCrimeBarkFor,
} from '../data/barks.js';
import { aceTrophyBarkFor } from '../data/conflictReactions.js';
import { SECTORS, trophyFromFittings } from '../data/sectors.js';
import { aceById, factionHistoryFromMemory } from '../data/namedAces.js';
import {
  CARGO_OWNER_REACTIONS,
  cargoIdentityOf,
  identityFromManifest,
  reactionForSpill,
} from '../data/cargoIdentity.js';
import { contactGrammarFor } from '../data/factionContactGrammar.js';
import { FACTION_META, LAWFUL_STATION_FACTIONS } from '../data/factions.js';
import { deedLine } from '../data/deedPhrases.js';
import { DEED_KINDS, markTold, peekDeedRecord, pickDeedToTell, standingWith } from './deedRecord.js';
import { markHaulerRescueThanked, rememberHaulerRescue, unreadHaulerRescue } from './moralMemory.js';
import { COMMODITIES } from '../data/commodities.js';
import { ORES } from '../data/mining.js';
import { playerBearingName } from '../core/playerCompass.js';
import { hash32 } from '../core/rng.js';
import { masslineCounterplayBarkFor } from '../data/masslineCounters.js';
import { isHostileToPlayer } from './scanner.js';
import { getOccupationalSilhouetteRule } from '../data/occupationalSilhouettes.js';
import { shouldOwnerThink } from '../core/activityScheduler.js';
import { shouldDrawTableVfx, tableLookAtDelta, tableSimAuthorityWuFromState, tableVfxDrawWuFromState } from '../render/tabletopPolicy.js';
import { ensureActivityClassified } from '../world/activityRuntime.js';
import { entityIndexVersion, entityIndexLaneVersion, forEachLivingWorldActor, indexedShipLikeOrEntitiesScan, indexedTypeScan } from '../world/livingWorldViews.js';
import { activeHullIdentity } from '../data/hullIdentity.js';
import {
  LANE_HORN_MAX_STEP,
  clampLaneHornStep,
  laneHornBarkFor,
  laneHornDockControlLine,
  laneHornRegisterFor,
} from '../data/laneHorns.js';
import { livingHullNotoriety } from '../core/livingHull.js';
import { adventureStunts, completeWitness, incidentIdentity, knownStuntTitles, observerProfile, STUNT_SITUATION_LINES, STUNT_TITLE_RULES, stuntSpecificLine, witnessLineOfSight } from '../combat/stuntWitnesses.js';
import { hintTextFor } from './survivalAnnounce.js';
import { HITSTUN_IMPULSE_EVENT } from '../combat/impulseKernel.js';
import { TUMBLE_RAKE_BARK_RANGE } from '../ai/tumbleRake.js';
import {
  BARK_EVENT_WINDOW_S,
  BARK_LINE_REPEAT_S,
  BARK_SPEAKER_GAP_S,
  BARK_TELEGRAPH_LULL_S,
  barkModeAllows,
  barkModeForRequest,
  isWarningSituation,
  runBarkMode,
} from '../data/barkPolicy.js';
import { barkSpeakerFor } from '../data/barkSpeakers.js';
import { ENEMY_TYPES } from '../data/enemies.js';
import { isOpeningSettling } from '../onboarding/opportunityAdmission.js';

/** Earshot for the thrown-wreck witness line — the same combat-radio reach as the rake bark. */
const THROWN_WRECK_BARK_RANGE = TUMBLE_RAKE_BARK_RANGE;

const BARK_SET = new Set([...BARK_SITUATIONS, ...BARK_EVENT_SITUATIONS]);
// Reading duration. The arbiter gives queued barks one additional inter-bark gap of
// patience, then starts this display lifetime on promotion; simultaneous lines can speak
// in order without leaving expired chatter queued indefinitely.
export const BARK_VOICE_TTL_S = 4;
const VOICE_TTL_S = BARK_VOICE_TTL_S;
// Ledger copy needs the player-facing cargo name (same union lookup fragileCargo uses —
// freight manifests can carry ore ids as well as market commodity ids).
const CARGO_NAME_BY_ID = new Map([...COMMODITIES, ...ORES].map((entry) => [entry.id, entry.name]));
const FACTION_SHORT_BY_ID = new Map(FACTION_META.map((entry) => [entry.id, entry.short || entry.name]));
const PLAYER_TEAM = 0;

// ADVENTURE-3: the counter hint is an order to fight. It must never point a new pilot at the law
// or at the lesson's own cast: the passive Helios Claims Cutter witnessing the claimed cargo, the
// roster-prewarm exemplars, any lawful patrol hull, or anything that spawns while the opening is
// still settling. The caller returns before the hint key is written, so a real sighting later
// still teaches once.
const LAWFUL_ENEMY_IDS = new Set(ENEMY_TYPES.filter((def) => def && def.factionLawful).map((def) => def.id));
function counterHintMustStayQuiet(state, entity, enemyId) {
  const data = entity.data || {};
  if (data.onboarding === true) return true;
  const ai = data.ai;
  if (ai && (ai.passive === true || ai.lawful === true)) return true;
  if (LAWFUL_ENEMY_IDS.has(enemyId)) return true;
  if (data.rosterPrewarm != null && data.rosterPrewarm !== false) return true;
  if (typeof entity.id === 'string' && entity.id.startsWith('onboarding_warm_')) return true;
  return isOpeningSettling(state);
}

export const POST_COMBAT_SILENCE_S = 8.0;
// A kill while other hostiles still press the player inside this reach is a confirmation, not
// the end of the fight: the room's aftermath breath waits for the last one.
export const AFTERMATH_CONTACT_WU = 900;
export const AMBIENT_BASE_GAP_S = 12.0;
export const AMBIENT_GAP_STEP_S = 12.0;

/** One line in the contestant's register. Null when the event is not a contest. */
export function npcCounterplayBark(payload, rng) {
  if (!payload || payload.actorId == null) return null;
  const role = payload.role === 'ace' ? 'ace' : 'specialist';
  if (role === 'ace') return { role, text: 'Ace on your line. Cutting it.', actorId: payload.actorId };
  return { role, text: masslineCounterplayBarkFor(rng), actorId: payload.actorId };
}

/** One departing line per disengage. Null when the event has no attacker. */
export function harasserDepartingBark(payload) {
  if (!payload || payload.attackerId == null) return null;
  return {
    attackerId: payload.attackerId,
    text: 'Breaking off. This chase is going nowhere.',
  };
}

// FIGHT-12 — one counterplay bark per engagement, in the specialist's register. The
// first countered latch speaks through the voice arbiter's bark channel; the rest of
// the engagement stays quiet. The aftermath census re-arms only once no hostile
// still presses the player. The ambient gap remains the cross-engagement spam floor.
export function admitNpcCounterplayBark(host, payload, now) {
  const bark = npcCounterplayBark(payload, payload && payload.actorId);
  if (!bark || !host) return null;
  const engagement = host._npcCounterplayEngagement != null
    ? host._npcCounterplayEngagement
    : 0;
  if (host._npcCounterplaySpokenAt === engagement) return null;
  const t = Number(now) || 0;
  if (host._npcCounterplayAt != null && t - host._npcCounterplayAt < AMBIENT_GAP_STEP_S
    && host._npcCounterplaySpokenAt != null) return null;
  host._npcCounterplayAt = t;
  host._npcCounterplaySpokenAt = engagement;
  if (!Array.isArray(host._npcCounterplayBarks)) host._npcCounterplayBarks = [];
  host._npcCounterplayBarks.push(bark);
  while (host._npcCounterplayBarks.length > 32) host._npcCounterplayBarks.shift();
  return bark;
}

// Witness-theft register: the theft-side sibling of WITNESS_CRIME_BARKS (which voices only
// homicides). When lawSecurity validates a witnessed THEFT (kind `payload_theft` — the door
// the pod, freight, mining-claim, heist and onboarding owners all report through), the
// watching voice names the taking in its own house register. Before this corpus existed the
// witness read a kill line for a scooped pod — the law's first response accused the player
// of a murder it had just recorded as a theft. Same contract as the barks.js event corpora:
// deterministic selector, faction_free fallback, one line per entity per situation.
// Placement: barks.js (the kill corpus's home) is not owned by the law units, so the theft
// sibling lives beside the law listeners that consume it. Known drift bait, accepted and
// documented: this selector reimplements barks.js pickIndex verbatim and the sibling corpora
// sit in two files. When a barks.js-owner session next touches that file, fold
// WITNESS_THEFT_BARKS + witnessTheftBarkFor in beside WITNESS_CRIME_BARKS and export/reuse
// pickIndex — behavior is identical (same numeric wrap, same fn clamp, same index-0 fallback).
export const WITNESS_THEFT_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Witness statement filed: cargo taken in controlled space. Ref 44-C, theft schedule.',
    'This channel confirms a theft of freight in jurisdiction. Statement logged.',
    'Concord advisory: we watched you take that cargo. The record watched it too.',
    'Pod observed going into your hold, timestamped. Your transponder is in the file.',
  ]),
  faction_mts: Object.freeze([
    'Meridian channel: somebody just walked freight off the book. Adjusting the spread.',
    'We saw the grab and the manifest behind it. That report has a price attached.',
    'Cargo lifted in the open market — bold, expensive, noted.',
    'Someone is about to learn what lifting freight costs. We already invoiced.',
  ]),
  faction_dmc: Object.freeze([
    "Saw that from the rig — somebody's freight just walked off, calling it in.",
    "That's a theft on my watch — great, more paperwork nobody pays me for.",
    'Whole crew saw you take it. Drift crews talk, friend — that story is already moving.',
    "Swiping cargo in front of working people. Report's gone up the shaft.",
  ]),
  faction_reach: Object.freeze([
    'Hooo — did you SEE that — scooped their cargo, seal and all!',
    'We watched you lift it. No charge for the show — the law pays for the tip.',
    'That was smooth and we loved it. Still selling your transponder though.',
    'Reach saw the take — Reach always sees, and Reach always bills somebody.',
  ]),
  faction_quiet: Object.freeze([
    'Taken. Reported.',
    'Counted. Missing.',
    'Taken. The channel knows.',
    'Logged. Cargo gone.',
  ]),
  faction_choir: Object.freeze([
    'The Pattern receives one less. We witnessed the taking.',
    'Freight carried off before its interval. We saw the hand that took it.',
    'The theft was witnessed. It is notated in your name.',
    'One more absence entered the Pattern. Your signature attends it.',
  ]),
  faction_free: Object.freeze([
    'Frontier channel — just watched somebody lift a cargo out here. Reporting it now.',
    'We saw what you took, friend. Whole lane saw it.',
    "That's stolen freight on the board. Frontier talks fast — it's already out.",
    'Saw the whole take. Around here, seeing means saying.',
  ]),
  faction_vael: Object.freeze([
    'Clause 14 observed: unlawful removal of freight. This-vessel files the breach.',
    'The taking is entered into evidence. Witness-terms satisfied.',
    'Appropriation witnessed under accord. The ledger does not unsee.',
    'This-vessel attests: the theft was observed. Attestation is binding.',
  ]),
  faction_archive: Object.freeze([
    'Cargo vanished in the open. The index files the taking under your name.',
    'The stacks saw the taking. The stacks file everything.',
    'Theft witnessed. Your chapter gains a red marginalia.',
    'The reading room watched the whole of it. Nothing goes missing unread.',
  ]),
  faction_fulfillment: Object.freeze([
    'Cargo removal logged at this waypoint. Incident attributed.',
    'Observation complete: freight diverted, outside sequence. A report generates itself.',
    'Your lifting has been appended to the route ledger. Retrieval is pending.',
    'Theft event filed. The manifest now includes the taker.',
  ]),
  faction_pitborn: Object.freeze([
    'Whole yard saw that, kin. Lifting cargo like that gets talked about.',
    "You just robbed the fence in front of the fence. Bold or stupid — we'll see.",
    "That cargo's got a price now. The yard always learns the price.",
    'We watched you pocket it. The fence decides what that means.',
  ]),
  faction_understory: Object.freeze([
    'The garden watched the cargo walk away. It knows the weight of taking.',
    'Something was carried off. The roots noticed who let it go.',
    'A theft is never wasted here. But it is always witnessed.',
    'The bloom saw. It keeps the memory of what you took.',
  ]),
  faction_verge_layers: Object.freeze([
    'The lattice observed the appropriation. The audit expands to include it.',
    'A cargo was carried off within sight of the prism. It is inscribed.',
    'The crossing registered a removal. Your signature is on it.',
    'Theft inside the audit is still an audit item. It is yours now.',
  ]),
  faction_helix: Object.freeze([
    'Helix watched the cargo leave its owner, and the filing names your registry.',
    'Freight taken in tariff space is a Helix filing, and the filing names you.',
    'Helix saw the hold open and the goods change hands, and the invoice saw it too.',
    'Helix witness statement: that taking is yours, and the fee follows the registry.',
  ]),
});

/**
 * One deterministic witness-theft line for the watching faction (numeric rng wraps into
 * range, same contract as the barks.js selectors). Falls back to the Frontier pack.
 */
export function witnessTheftBarkFor(factionId, rng) {
  const lines = (factionId && Object.hasOwn(WITNESS_THEFT_BARKS, factionId) && WITNESS_THEFT_BARKS[factionId])
    || WITNESS_THEFT_BARKS.faction_free;
  let index = 0;
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    index = ((Math.floor(rng) % lines.length) + lines.length) % lines.length;
  } else if (typeof rng === 'function') {
    const v = rng();
    const f = (typeof v === 'number' && Number.isFinite(v)) ? v : 0;
    index = Math.floor((f < 0 ? 0 : f >= 1 ? 0.9999999 : f) * lines.length);
  }
  const line = lines[index] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// WORLD-43 — the miner worked-out-seam register. A miner that works a seam out names it in its
// own work register and walks to the next rock: four short lines, deterministic pick, spoken by
// the relocating hull when npcJobsRuntime retargets it. Lives beside the law listeners like the
// witness-theft sibling above (barks.js is not owned by this unit), in the miner register.
export const MINER_SEAM_WORKED_OUT_REGISTER = Object.freeze([
  "Seam's worked out. Walking the claim to the next rock.",
  'This face is done. Taking the cut to fresh ground.',
  "Belt's thin here — moving to the next rock.",
  'Worked this seam out. Next rock, same shift.',
]);

/**
 * One deterministic worked-out-seam line (numeric rng wraps into range, same contract as the
 * barks.js selectors and witnessTheftBarkFor above).
 */
export function minerSeamWorkedOutBarkFor(rng) {
  const lines = MINER_SEAM_WORKED_OUT_REGISTER;
  let index = 0;
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    index = ((Math.floor(rng) % lines.length) + lines.length) % lines.length;
  } else if (typeof rng === 'function') {
    const v = rng();
    const f = (typeof v === 'number' && Number.isFinite(v)) ? v : 0;
    index = Math.floor((f < 0 ? 0 : f >= 1 ? 0.9999999 : f) * lines.length);
  }
  const line = lines[index] || lines[0];
  return typeof line === 'string' && line.length ? line : '...';
}

// WORLD-46 — the lane hauler you pulled out of a live raid. One thank-you, in the
// hauler's own voice, the next time your paths cross. No pay, no follow-up job.
export const HAULER_RESCUE_THANKS = Object.freeze([
  'Thank you. You killed those raiders. This hull remembers.',
  'Thank you. The lane is clear — we saw who ended that raid.',
  'Thank you. Those raiders are gone, and this hull will not forget it.',
]);

/** One deterministic thank-you. A safe hull name leads the line; a raw id never does. */
export function haulerRescueThanksText(rng, name) {
  const lines = HAULER_RESCUE_THANKS;
  let index = 0;
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    index = ((Math.floor(rng) % lines.length) + lines.length) % lines.length;
  }
  const line = lines[index] || lines[0];
  const who = typeof name === 'string' ? name.trim() : '';
  return who ? `${who}: ${line}` : line;
}

function isLaneHauler(entity) {
  if (!entity || entity.type !== 'ship' || entity.alive === false) return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  const role = String(data.trafficRole || data.role || ai.role || '').toLowerCase();
  return role === 'hauler';
}

/** Stable across the raid clear: the manifest stays, the predation stamps do not. */
function haulerRescueKey(entity) {
  if (!entity) return null;
  const data = entity.data || {};
  const manifest = data.cargoManifest;
  const manifestId = manifest && manifest.manifestId != null ? String(manifest.manifestId).trim() : '';
  if (manifestId) return `manifest:${manifestId}`;
  if (data.worldRecordId != null && String(data.worldRecordId).trim()) {
    return `record:${String(data.worldRecordId).trim()}`;
  }
  if (data.namedLaneContactId != null && String(data.namedLaneContactId).trim()) {
    return `contact:${String(data.namedLaneContactId).trim()}`;
  }
  if (entity.id == null) return null;
  return `hull:${entity.id}`;
}

/** A spoken name. Raw ids, snake_case, and digit runs stay off the radio. */
function haulerDisplayName(entity) {
  const data = entity && entity.data || {};
  const raw = typeof data.name === 'string' ? data.name.trim() : '';
  if (!raw || raw.length > 48) return null;
  if (/[_:]/.test(raw) || /\d{3,}/.test(raw)) return null;
  if (!/[A-Za-z]/.test(raw)) return null;
  return raw;
}

/**
 * The prey of a raid that is still bound to this raider. Null once the clear has
 * already stripped the stamps — the telegraph note covers that order.
 */
function liveLaneHauler(state, raiderId) {
  const raider = entityAt(state, raiderId);
  if (!raider || !raider.data) return null;
  const ai = raider.data.ai || {};
  const objective = ai.predationObjective;
  if (!objective || objective.targetId == null) return null;
  const status = ai.predationStatus;
  if (!status || status === 'cleared') return null;
  const raidId = objective.raidId || raider.data.predationEncounterId;
  const ambient = typeof raidId === 'string' && raidId.startsWith('ambient:raid:');
  if (!ambient && raider.data.predationRole !== 'raider') return null;
  const hauler = entityAt(state, objective.targetId);
  if (!isLaneHauler(hauler)) return null;
  if (hauler.data && hauler.data.predationEncounterId && raidId
    && hauler.data.predationEncounterId !== raidId) return null;
  return hauler;
}

/** Once per depletion: one relocating miner speaks once per field it worked out. */
export function minerSeamWorkedOutKey(payload) {
  if (!payload || payload.jobId == null || payload.fromFieldId == null) return null;
  const job = String(payload.jobId);
  const field = String(payload.fromFieldId);
  if (!job || !field) return null;
  return `${job}|${field}`;
}

/** The theft receipt's own words (words-receipt-counts): the band can count to one.
 * A whole singular or plural sentence, an honest generic noun when the caller's lookups
 * came back empty, and no bearing clause when nobody saw which way it went. Pure text —
 * exported so the focused test reads exactly what the band says. */
export function raiderTheftLine(who, qty, what, bearing = '') {
  const name = String(who || '').trim() || 'a raider';
  const good = String(what || '').trim() || 'cargo';
  const n = Math.max(0, Math.round(Number(qty) || 0));
  const units = n === 1 ? '1 unit' : `${n} units`;
  const seen = String(bearing || '').trim();
  return `${name} made off with ${units} of ${good}${seen ? ` — last seen headed ${seen}` : ''}.`;
}

export const AMBIENT_QUIET_STEP_S = 60.0;
export const AMBIENT_MAX_GAP_S = 60.0;
// The patrol lattice takes notice one hull at a time — sector scans serialize on this gap
// instead of every lawful hull keying the mic on the same first think tick.
export const SCAN_AMBIENT_GAP_S = 18.0;
// A scan hail only lands from a hull plausibly on scope — beyond this it scans silently.
export const SCAN_BARK_RANGE_WU = 900;
// A hull at or below this fraction calls for help instead of barking its flee.
export const DISTRESS_HULL_FRACTION = 0.35;
export const BODY_NEAR_MISS_RADIUS_WU = 70;
export const BODY_NEAR_MISS_EXIT_WU = 90;
export const BODY_NEAR_MISS_WINDOW_TICKS = 480;
export const BODY_NEAR_MISS_COOLDOWN_TICKS = 120;
// inf-lane-horn: crews the player buzzes speak at most one line per this gap across the sector;
// a station's dock control calls the third pass in its shell once per watch; a buzzed crew skips
// its friendly pass-by chirp for the grudge window.
export const LANE_HORN_BARK_GAP_S = 4;
export const LANE_HORN_DOCK_GAP_S = 90;
export const LANE_HORN_GRUDGE_S = 45;

/** Bench A/B: production default ON. Quiet latch skips barkDirector
 * ensureActivityClassified + living-actor bark/hail census when no eligible
 * speak/hail/near-miss/stunt work remains. Soft-GPU fps not claimed. Fresh
 * registry.step / HUD-adjacent radio residual after #152 flybyFocus (not
 * flyby / pirate-star / bounty / salvage / sanctuary / cones / catch-nets clusters). */
let BARK_DIRECTOR_QUIET_LATCH = true;
export function setBarkDirectorQuietLatchForBench(enabled) {
  BARK_DIRECTOR_QUIET_LATCH = enabled !== false;
}
export function getBarkDirectorQuietLatchForBench() {
  return BARK_DIRECTOR_QUIET_LATCH !== false;
}

/** Bench A/B for CX-061: production default ON. Off restores the pre-CX-061 radio (no mode,
 *  repeat, speaker or lull rules) so a bot run can measure what the rules changed. */
let BARK_RADIO_RULES = true;
export function setBarkRadioRulesForBench(enabled) {
  BARK_RADIO_RULES = enabled !== false;
}
export function getBarkRadioRulesForBench() {
  return BARK_RADIO_RULES !== false;
}

/** Membership rescan while latched (0.5 s @ 60 Hz). */
const BARK_DIRECTOR_QUIET_RESCAN_TICKS = 30;

/** Membership lanes for the quiet latch — the census walks living actors (shipLike,
 * stations, wrecks); projectile/pickup/asteroid churn no longer wakes it. */
const BARK_QUIET_LANES = ['shipLike', 'stations', 'wrecks'];

function publishBarkDirectorQuiet(state, latched) {
  if (!state) return;
  const rt = state.barkDirectorRuntime || (state.barkDirectorRuntime = {});
  rt.quietLatched = !!latched;
}

function isBarkQuietWakeCandidate(entity) {
  if (!entity || entity.alive === false) return false;
  return entity.type === 'ship' || entity.type === 'drone';
}

function barkPendingStuntBusy(state) {
  const own = state && state.barkDirector;
  const pending = own && own.stuntRecognition && own.stuntRecognition.pending;
  return Array.isArray(pending) && pending.length > 0;
}


/** What a near-miss bark calls the body. A thrown rock is a rock, a pod is a pod. */
export function nearMissBodyNoun(body) {
  const type = body && body.type;
  if (type === 'asteroid') return 'rock';
  if (type === 'payload') return 'pod';
  if (type === 'wreck') return 'wreck';
  return 'hull';
}

export function nearMissBarkText(source, body) {
  const motion = source === 'throw' ? 'thrown' : 'loose';
  return `That ${motion} ${nearMissBodyNoun(body)} nearly hit us. Clear the lane!`;
}

export const HAULER_REGROUP_LINES = Object.freeze({
  escorted: 'Something\'s pulling us off the lane \u2014 escorts close up!',
  alone: 'Something\'s pulling us off the lane \u2014 hold on!',
});

/** A crew inside this of a spill pod is the one that watched it. Farther hulls did not. */
export const SPILL_NOTICE_WATCH_WU = 280;

export const SPILL_NOTICE_LINES = Object.freeze([
  'Cargo in the lane. Somebody lost a hold.',
  'Spill on the glass. Watch the pods.',
  'That hold just opened itself. Keep clear.',
]);

export function spillNoticeKey(payload) {
  if (!payload) return null;
  const pods = Array.isArray(payload.podIds) ? payload.podIds.map((id) => String(id)).join(',') : '';
  if (payload.encounterId == null && payload.custodyId == null && !pods) return null;
  return `${payload.encounterId ?? ''}|${payload.custodyId ?? ''}|${pods}`;
}

export function spillNoticeBarkText(seed, hullId) {
  const index = hash32(seed == null ? 0 : seed, 'spillNotice', String(hullId ?? ''));
  return SPILL_NOTICE_LINES[index % SPILL_NOTICE_LINES.length];
}

/** Nearest living ship inside the watch, never the player and never a hull that missed the spill. */
export function noticingHullForSpill(state, payload, exclude = null) {
  if (!state || !payload) return null;
  const pods = [];
  const ids = Array.isArray(payload.podIds) ? payload.podIds : [];
  for (let i = 0; i < ids.length; i++) {
    const pod = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(ids[i])
      : null;
    if (pod && pod.alive !== false && pod.pos) pods.push(pod);
  }
  if (!pods.length) return null;
  const limit = SPILL_NOTICE_WATCH_WU * SPILL_NOTICE_WATCH_WU;
  let best = null;
  let bestD = limit;
  for (const entity of indexedShipLikeOrEntitiesScan(state)) {
    if (!entity || entity.alive === false || entity.type !== 'ship' || !entity.pos) continue;
    if (entity.id === state.playerId) continue;
    if (exclude && exclude(entity)) continue;
    let nearest = Infinity;
    for (let i = 0; i < pods.length; i++) {
      const dx = entity.pos.x - pods[i].pos.x;
      const dz = entity.pos.z - pods[i].pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < nearest) nearest = d2;
    }
    if (nearest > limit) continue;
    if (nearest < bestD || (nearest === bestD && best && entity.id < best.id)) {
      best = entity;
      bestD = nearest;
    }
  }
  return best;
}

/**
 * The live `traffic:richSeamHelpReserved` emit does not name a helper. It only fires
 * from the player's HELP answer (`source: 'contact_hail'`). An explicit helper id
 * must be the player; anyone else is not hailed.
 */
export function playerIsRichSeamHelp(state, payload) {
  if (!state || !payload) return false;
  const named = payload.helperId != null ? payload.helperId
    : payload.reservedHelperId != null ? payload.reservedHelperId
      : payload.helpId != null ? payload.helpId
        : null;
  if (named != null) return named === state.playerId;
  return payload.source === 'contact_hail' && payload.targetId != null;
}

export const RICH_SEAM_HELP_LINES = Object.freeze([
  'You are the help. I am taking the hot cut. Stay with the seam.',
]);

export function richSeamHelpHailText() {
  return RICH_SEAM_HELP_LINES[0];
}

export function emptyLoadKey(payload) {
  if (!payload || payload.haulerJobId == null) return null;
  return `${payload.haulerJobId}|${payload.simTime ?? ''}|${payload.sectorId ?? ''}`;
}

// PQ-142.01 hull recognition. `design/VISION.md` Part II: the ship earns "a reputation by hull —
// until it is my fucking ship." A witness who was in the room when the hull did something says the
// SHIP'S NAME, not "unidentified vessel".
//
// Deliberately exempt from the post-combat silence window: the silence exists so flavour chatter
// does not talk over a fight's tail, and this line IS the tail of the fight — the moment the act
// lands on the hull's name. It carries its own, much longer gap instead.
export const HULL_RECOGNITION_GAP_S = 24.0;
export const HULL_RECOGNITION_TTL_S = 3.0;
/** No witness, no recognition: a hull is only known by somebody who was close enough to see it. */
export const HULL_RECOGNITION_FALLBACK_RANGE_WU = 900;

// PQ-146.02 stunt recognition: an NPC witness speaks the title of a witnessed trick.
// Like hull recognition, exempt from post-combat silence.
export const STUNT_RECOGNITION_GAP_S = 8.0;
export const STUNT_RECOGNITION_TTL_S = 3.0;

export const STUNT_BARKS = Object.freeze({
  faction_scn: Object.freeze([
    'Concord advisory: telemetry confirms {title} maneuver. Incident logged. Ref 44-C.',
    'Maneuver classified as {title}. File the citation under non-standard kinetics.',
    'Visual confirmation: {title}. The incident log has been updated.',
    'That was a {title}. Ref 44-C citation pending review.',
  ]),
  faction_mts: Object.freeze([
    'Meridian floor: that {title} just moved the salvage spread.',
    'A clean {title}. That kind of flying carries a premium.',
    'Did you see that {title}? Put a price on that pilot.',
    'That {title} is going to cost somebody a fortune.',
  ]),
  faction_dmc: Object.freeze([
    'Looked like a {title} from here. Glad I am off-shift.',
    'A {title}... just what this shift needed.',
    'Saw that {title}. Somebody else can clean up the scrap.',
    'Drift channel: caught that {title}. Messy work, but it holds.',
  ]),
  faction_reach: Object.freeze([
    'Did you see that? A real {title} out in the black!',
    'Holy shit, that was a {title}! They actually pulled it off!',
    'That {title} was wicked! Watch your flank!',
    'Broke them with a {title}! That pilot does not play!',
  ]),
  faction_quiet: Object.freeze([
    '{title}. Clean.',
    'Witnessed: {title}.',
    '{title}. Done.',
    'Seen. {title}.',
  ]),
  faction_choir: Object.freeze([
    'The Pattern sings the {title}. A violent geometry.',
    'Witness the {title}: the arc completes itself.',
    'A {title} offered to the void. The chorus widens.',
    'Behold the {title}. The Pattern weaves the rupture.',
  ]),
  faction_free: Object.freeze([
    'Now that was a proper {title}! Hell of a throw!',
    'Never seen a {title} pulled off like that out here.',
    'Frontier net: somebody just landed a {title}. Good shooting.',
    'That was a {title} if I ever saw one. Clear the lane for them.',
  ]),
  faction_vael: Object.freeze([
    'Clause seven observed: the kinetics fulfill the definition of {title}.',
    'Maneuver registered as {title}. Accord terms acknowledged.',
    'The {title} is entered into the record without dispute.',
    'Kinetic clause satisfied: {title}. The terms stand amended.',
  ]),
  faction_archive: Object.freeze([
    'The index files that as a {title}. First of its kind in this shelf.',
    'A {title}. The stacks have read about it; seeing it is rarer.',
    'Filed under {title}. Your entry keeps outgrowing its margins.',
    'That {title} is now part of the record. So are you.',
  ]),
  faction_fulfillment: Object.freeze([
    'Maneuver logged as {title}. Outside standard transit parameters.',
    'A {title}. Route-variance flag applied to your file.',
    'Observed: {title}. The schedule does not cover that shape.',
    '{title} noted. Your efficiency rating has been recalculated.',
  ]),
  faction_pitborn: Object.freeze([
    'Look at that — a {title}! Kin, somebody\'s flying like the yard built them!',
    'A {title}! The fence didn\'t believe it either, but we all saw it!',
    'That {title} was ugly-beautiful, kin. Yard style.',
    'Heard the burn from here! That was a {title}, swear on the fence!',
  ]),
  faction_understory: Object.freeze([
    'The bloom watched a {title}. The garden grows stranger today.',
    'A {title}, flowering out of the dark. Rare and brief.',
    'The roots felt that {title}. Even the wreck-light stirred.',
    '{title}. The garden counts it among its weathers.',
  ]),
  faction_verge_layers: Object.freeze([
    'A {title}. The lattice did not predict that crossing.',
    'The prism records a {title}. Unusual transits are the memorable ones.',
    '{title}, inscribed. The audit adds your maneuver to the gates\' history.',
    'Observed: {title}. The lattice has seen many crossings; that one was new.',
  ]),
  faction_helix: Object.freeze([
    'Helix note: that {title} is outside the flight plan and on the invoice.',
    'A {title}, and Helix is under orders to log it before admiring it.',
    'Helix observed {title}. Read the invoice first, then the telemetry.',
    'Lawful interdiction paused for one {title}, and the Helix file did not pause.',
  ]),
});

export const CARGO_SPILL_BARKS = Object.freeze({
  restitution: '{owner} demands restitution for the spilled cargo.',
  bounty: '{owner} posted a bounty. That cargo had a name.',
  thanks: '{owner} sends thanks. The cargo is home.',
});

function killReceiptId(payload) {
  if (!payload) return null;
  const id = payload.id != null ? payload.id : payload.entityId;
  return id == null ? null : String(id);
}

/** Map a live spill/jettison/kill seam onto a reactionForSpill cause. */
export function cargoSpillCauseOf(eventName, payload = {}) {
  const raw = payload && (payload.cause || payload.reason || payload.kind) || '';
  const c = String(raw).toLowerCase();
  if (c.includes('return') || c.includes('help') || c.includes('thanks') || c.includes('assist')) {
    return 'return';
  }
  if (eventName === 'entity:killed'
    || c.includes('kill')
    || c.includes('destroy')
    || c.includes('death')
    || c === 'carrier_destroyed') {
    return 'killed';
  }
  if (eventName === 'cargo:jettisoned' || c.includes('jettison')) return 'jettison';
  return 'spill';
}

export function cargoSpillBarkText(ownerName, reaction) {
  const template = (Object.hasOwn(CARGO_SPILL_BARKS, reaction) && CARGO_SPILL_BARKS[reaction]) || '{owner} marked the spill.';
  return template.replace(/\{owner\}/g, String(ownerName || 'Unknown owner'));
}

export function cargoSpillLedgerText(ownerName, reaction) {
  const verb = (Object.hasOwn(CARGO_OWNER_REACTIONS, reaction) && CARGO_OWNER_REACTIONS[reaction].ledgerVerb)
    || reaction
    || 'spill';
  return `${ownerName || 'Unknown owner'} — ${verb} after the spill.`;
}

const CARGO_RECOVERY_NOTICE = Object.freeze({
  restitution: { text: 'Owner pays to get the spill back.' },
  bounty: { text: 'Cargo spilled out there — bounty for fetching it.' },
  thanks: { text: 'Cargo returned.' },
});
const CARGO_RECOVERY_SENDER = Object.freeze({ text: 'Cargo recovery notice' });

export function stuntRecognitionBarkFor(factionId, rng, tokens = {}) {
  const faction = (factionId && Object.hasOwn(STUNT_BARKS, factionId)) ? STUNT_BARKS[factionId] : STUNT_BARKS.faction_free;
  let idx = 0;
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    idx = ((Math.floor(rng) % faction.length) + faction.length) % faction.length;
  } else if (typeof rng === 'function') {
    const v = rng();
    const f = (typeof v === 'number' && Number.isFinite(v)) ? v : 0;
    idx = Math.floor(Math.max(0, Math.min(0.9999999, f)) * faction.length);
  }
  const line = faction[idx] || faction[0];
  return line.replace(/\{title\}/g, String(tokens.title || 'Stunt'));
}

// Feature 18: neutral haulers/mining barges hail the player on a close pass. The bark budget
// (once per entity per situation + ambient sector decay + post-combat silence) is the spam gate;
// the foghorn only sounds when the chirp actually lands on the comms ribbon.
// The seven working silhouettes hail in their own work registers, not freighter boilerplate.
const PASS_HAIL_ROLES = new Set(['heavy', 'miner', 'courier', 'customs', 'salvor', 'surveyor', 'tender', 'tug', 'rescue']);
const REGISTER_HAIL_ROLES = new Set(['courier', 'customs', 'salvor', 'surveyor', 'tender', 'tug', 'rescue']);
const PASS_HAIL_RANGE_WU = 300;
const PASS_HAIL_RANGE_SQ = PASS_HAIL_RANGE_WU * PASS_HAIL_RANGE_WU;

const FLEE_FSMS = new Set(['flee', 'retreat', 'withdraw']);
// WORLD-45. The memorial sightseer leaves in a tour voice. A Concord patrol
// disengage line would sound like the law, not the passengers.
export const MEMORIAL_TOURIST_SCATTER = Object.freeze([
  'Shots at the memorial. The tour is leaving.',
  'Gunfire on the array. Sightseers, we are pulling out.',
  'They are shooting. Passengers, hold on — we are gone.',
]);
const ATTACK_FSMS = new Set(['attack', 'strafe', 'engage', 'fight']);
const SCAN_FSMS = new Set(['scan', 'inspect', 'intercept', 'pursue', 'approach', 'patrol']);
const WARN_FSMS = new Set(['warn', 'challenge', 'blockade']);
const FLAVOR_SITUATIONS = new Set(['patrol-greeting', 'taunt']);

export const barkDirector = {
  name: 'barkDirector',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    const baseHelpers = ctx.helpers || {};
    this.helpers = Object.assign({}, baseHelpers);
    // CX-061 — every radio line passes one gate: the run's mode, the ten-minute line memory,
    // the twenty-second speaker memory, one speaker per event, and the telegraph lull.
    // Call sites keep calling voice.say exactly as before; the gate wraps the real voice so no
    // future emitter can bypass the rules by forgetting a check. The wrapper resolves the voice
    // lazily: systems init in order and the arbiter usually installs helpers.voice after this
    // observer's init.
    const director = this;
    let voiceSource = null;
    let gatedVoice = null;
    Object.defineProperty(this.helpers, 'voice', {
      configurable: true,
      enumerable: true,
      get() {
        const base = baseHelpers.voice;
        if (!base || typeof base.say !== 'function') return base;
        if (voiceSource !== base) {
          voiceSource = base;
          gatedVoice = Object.create(base);
          gatedVoice.say = (request) => director._admitBark(request, base);
        }
        return gatedVoice;
      },
    });
    this._orchardEncounter = createOrchardEncounter(ctx);
    this._bodyNearMisses = new Map();
    this._barkQuiet = null;
    this._barkWakeSeq = 0;
    this._npcCounterplayCensusTick = null;
    this._npcCounterplayPressing = false;
    this._onEntitySpawnedBark = (payload) => {
      const entity = payload && payload.entity;
      // core recycles entity ids; a new occupant must not inherit the previous actor's
      // said/lastSituation receipt cache or its first warnings go silently deduped.
      const id = entity && entity.id != null ? entity.id : payload && payload.id;
      const cache = id != null && this.state && this.state.barkDirector
        && this.state.barkDirector.entities;
      if (cache && cache[String(id)]) delete cache[String(id)];
      if (!isBarkQuietWakeCandidate(entity)) return;
      this.noteBarkWake();
    };
    this._onFlee = (payload) => {
      if (this._speakMemorialTouristScatter(payload)) return;
      this._speakFromEvent(payload, 'flee', 'ai:flee');
    };
    this._onReinforcement = (payload) => this._speakFromEvent(payload, 'reinforce', 'ai:reinforcementScheduled');
    this._onCombatOutcome = (payload) => {
      this.noteBarkWake();
      this._enterPostCombatSilence(payload);
    };
    // CX-061 — the tell owns the moment. A hostile attack telegraph stamps the radio's lull
    // clock; non-warning lines hold until two seconds after the last one.
    this._onAttackTelegraph = (payload) => this._noteAttackTelegraph(payload || {});
    // The ship-history owner (systems/ships.js) is the single writer of the living-hull record and
    // republishes it whenever a witnessed act attaches to the hull. Listening to that receipt keeps
    // this observer independent of system init order.
    this._onHullHistory = (payload) => this._speakHullRecognition(payload || {});
    this._onStuntTrick = payload => { this.noteBarkWake(); this._speakStunt(payload || {}); };
    this._onStuntSurface = payload => this._stuntSurface(payload || {});
    this._onStuntLoad = () => {
      const record=stuntRecognitionRecord(ensureState(this.state));
      for(const pending of record.pending)if(pending.status==='submitted')pending.status='queued';
      record.safeSince=null;this._voiceBusyUntil=0;this._stuntDangerUntil=0;
      if (this._bodyNearMisses) this._bodyNearMisses.clear();
      // A restored clock can rewind: the radio's ten-minute line memory is session memory, not
      // a save fact, so it starts clean rather than muting lines whose stamp is in the future.
      clearRadioMemory(this.state);
    };
    this._onStuntLoad();
    this._onStuntDamage = payload => { if ((payload.targetId ?? payload.victimId) === this.state?.playerId) this._stuntDangerUntil = (this.state.tick || 0) + 72; };
    this._onCargoSpilled = (payload) => this._speakCargoSpill(payload || {}, 'freight:cargoSpilled');
    this._onRaiderEscaped = (payload) => this._speakRaiderEscape(payload || {});
    this._onCargoJettisoned = (payload) => this._speakCargoSpill(payload || {}, 'cargo:jettisoned');
    // One death, two listeners. Both name the same event key, so the gate admits exactly one
    // speaker for the kill: the cargo citation when it fits, else the distress transmission.
    this._onCargoKilled = (payload) => {
      const key = killReceiptId(payload);
      this._speakCargoSpill(payload || {}, 'entity:killed', key != null ? `kill:${key}` : null);
    };
    this._onVictimKilled = (payload) => {
      const key = killReceiptId(payload);
      this._speakVictimDistress(payload || {}, key != null ? `kill:${key}` : null);
    };
    this._onBodyReleased = (payload) => { this.noteBarkWake(); this._trackBodyNearMiss(payload && payload.targetId, 'throw', this.state && this.state.playerId); };
    this._onBodyShoved = (payload) => {
      if (!payload || payload.attackerId !== (this.state && this.state.playerId) || !(Number(payload.deltaV) > 0)) return;
      this.noteBarkWake();
      this._trackBodyNearMiss(payload.victimId, 'shove', payload.attackerId);
    };
    this._onBodyImpact = (payload) => this._markBodyNearMissHit(payload || {});
    // Heat/pursuit/witness moments are the law layer's natural radio cadence: a dispatched
    // patrol hails, the warrant hunter taunts, and a witness to a validated crime says what
    // they saw — each from the live entity that owns the voice.
    this._onLawDispatchStarted = (payload) => this._speakLawDispatch(payload || {});
    this._onLawWarrantPosted = (payload) => this._speakLawPursuit(payload || {});
    this._onLawCheckpointPosted = (payload) => this._speakLawSurrender(payload || {});
    this._onLawReportReceipt = (payload) => this._speakLawWitness(payload || {});
    this._onPatrolIntervened = (payload) => this._speakLawIntervention(payload || {});
    // WORLD-24 — the mercy-disengaged harasser names its own exit in the flee register.
    this._onHarasserDisengaged = (payload) => this._speakFromEvent(payload, 'flee', 'harasser:disengaged');
    this._onHeatWantedCrossed = (payload) => this._speakWantedCrossing(payload || {});
    this._onBountyCooled = (payload) => this._speakBountyCooled(payload || {});
    this._onCustodyAcknowledged = (payload) => this._speakCustodyAcknowledged(payload || {});
    this._onLawFineAssessed = (payload) => this._speakLawStep('law:fineAssessed', payload || {});
    this._onLawSanctuaryWithdrawal = (payload) => this._speakLawStep('law:sanctuaryWithdrawal', payload || {});
    this._onLawResponseDeferred = (payload) => this._speakLawStep('law:responseDeferred', payload || {});
    // The canonical law:response row gets its designed bark leg: the weir gate's bolt filing
    // reads back in the lawful register, the same slot every other law voice spends.
    this._onLawResponse = (payload) => this._speakLawStep('law:response', payload || {});
    this._onLawIncidentResolved = (payload) => this._speakLawStep('law:incidentResolved', payload || {});
    this._onLawWarrantReleased = (payload) => this._speakLawStep('law:wantedWarrantReleased', payload || {});
    this._onLawDistressRaised = (payload) => this._speakLawStep('law:distressRaised', payload || {});
    this._onCounterHintSpawn = (payload) => this._teachCounterHint(payload && payload.entity);
    // The wreck-field rival cutter speaks its race (aftermathWrecks ecology): the claim when
    // its first cut lands, the yield when a pressed hull jettisons half its take, and the
    // departure that names what it got away with. One line each, per cutter.
    this._onRivalCut = (payload) => {
      const entity = this._rivalCutterFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'rival-claim', 'wreckEcology:scavenged',
        (_f, i) => rivalScavengerLineFor('claim', i));
    };
    this._onRivalPressured = (payload) => {
      const entity = this._rivalCutterFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'rival-pressured', 'wreckEcology:rivalPressured',
        (_f, i) => rivalScavengerLineFor('pressured', i));
    };
    this._onRivalDeparted = (payload) => {
      if (!payload || !(Number(payload.holdQty) > 0)) return;
      const entity = this._rivalCutterFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'rival-departed', 'wreckEcology:departed',
        (_f, i) => rivalScavengerLineFor('departed', i));
    };
    // The spill vulture (traffic spill convergence) speaks the same race as the
    // wreck-field cutter, one line each: the claim on arrival, the warning pass
    // when the player scoops first, and the getaway that names the take.
    this._onVultureArrived = (payload) => {
      const entity = this._spillVultureFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'vulture-claim', 'vultures:dispatch',
        (_f, i) => spillVultureBarkFor('dispatch', i));
    };
    this._onVultureRace = (payload) => {
      const entity = this._spillVultureFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'vulture-race', 'vultures:race',
        (_f, i) => spillVultureBarkFor('race', i));
    };
    this._onVultureDeparted = (payload) => {
      if (!payload || !(Number(payload.holdQty) > 0)) return;
      const entity = this._spillVultureFrom(payload);
      if (!entity) return;
      this._speakEventLine(entity, 'vulture-departed', 'vultures:departed',
        (_f, i) => spillVultureBarkFor('departed', i));
    };
    // The saved captain's own voice: the gift pod clearing the bay is the moment
    // the debt is paid, spoken from the hull that owed it — once per captain.
    this._onGratitudeParcel = (payload) => {
      const state = this.state;
      if (!state || !payload) return;
      const entity = state.entities && state.entities.get && state.entities.get(payload.entityId);
      if (!entity || !entity.data) return;
      this._speakEventLine(entity, 'gratitude-parcel', 'gratitude:parcel',
        (_f, i) => gratitudeParcelBarkFor(i));
    };
    this._onFulfillmentProvoked = (payload) => this._speakFulfillmentProvoked(payload || {});
    this._onAdministrativeRouting = (payload) => this._speakAdministrativeRouting(payload || {});
    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('entity:spawned', this._onEntitySpawnedBark, { presentation: true });
      this.bus.on('entity:spawned', this._onCounterHintSpawn, { presentation: true });
      this.bus.on('ai:flee', this._onFlee);
      this.bus.on('save:loaded', this._onStuntLoad);
      this.bus.on('ai:reinforcementScheduled', this._onReinforcement);
      this.bus.on('combat:outcome', this._onCombatOutcome);
      this.bus.on('ai:telegraph', this._onAttackTelegraph);
      this.bus.on('encounter:telegraph', this._onAttackTelegraph);
      this.bus.on('ship:livingHullChanged', this._onHullHistory);
      this.bus.on('voice:surface', this._onStuntSurface);
      this.bus.on('combat:damage', this._onStuntDamage, { presentation: true });
      this.bus.on('story:stuntIncidentUpdated', this._onStuntTrick);
      this.bus.on('story:stuntIncidentRecorded', this._onStuntTrick);
      this.bus.on('freight:cargoSpilled', this._onCargoSpilled);
      this.bus.on('freight:raiderEscaped', this._onRaiderEscaped);
      this.bus.on('cargo:jettisoned', this._onCargoJettisoned);
      this.bus.on('entity:killed', this._onCargoKilled, { presentation: true });
      this.bus.on('entity:killed', this._onVictimKilled, { presentation: true });
      this.bus.on('law:dispatchStarted', this._onLawDispatchStarted);
      this.bus.on('law:wantedWarrantPosted', this._onLawWarrantPosted);
      this.bus.on('law:wantedCheckpointPosted', this._onLawCheckpointPosted);
      this.bus.on('wreckEcology:scavenged', this._onRivalCut);
      this.bus.on('wreckEcology:rivalPressured', this._onRivalPressured);
      this.bus.on('wreckEcology:departed', this._onRivalDeparted);
      this.bus.on('vultures:dispatch', this._onVultureArrived);
      this.bus.on('vultures:race', this._onVultureRace);
      this.bus.on('vultures:departed', this._onVultureDeparted);
      // The saved captain's gift pod clearing the bay speaks from the hull that owed it.
      this.bus.on('gratitude:parcel', this._onGratitudeParcel);
      this.bus.on('law:reportIncidentReceipt', this._onLawReportReceipt);
      this.bus.on('encounter:patrolIntervened', this._onPatrolIntervened);
      this.bus.on('harasser:disengaged', this._onHarasserDisengaged);
      this.bus.on('bounty:cooled', this._onBountyCooled);
      this.bus.on('law:custodyAcknowledged', this._onCustodyAcknowledged);
      // FB-040 — the law step receipts read back in the lawful register, one line each,
      // through the same bark-channel arbiter slot every other law voice spends.
      this.bus.on('law:fineAssessed', this._onLawFineAssessed);
      this.bus.on('law:sanctuaryWithdrawal', this._onLawSanctuaryWithdrawal);
      this.bus.on('law:responseDeferred', this._onLawResponseDeferred);
      this.bus.on('law:response', this._onLawResponse);
      this.bus.on('law:incidentResolved', this._onLawIncidentResolved);
      this.bus.on('law:wantedWarrantReleased', this._onLawWarrantReleased);
      this.bus.on('law:distressRaised', this._onLawDistressRaised);
      this.bus.on('factionPresence:fulfillmentProvoked', this._onFulfillmentProvoked);
      this.bus.on('factionPresence:administrativeRouting', this._onAdministrativeRouting);
      this.bus.on('heat:changed', this._onHeatWantedCrossed);
      this.bus.on('tether:released', this._onBodyReleased);
      this._onSpillNoticed = (payload) => this._speakSpillNotice(payload || {});
      this._onLoadEmpty = (payload) => this._speakEmptyLoad(payload || {});
      this._onRichSeamHelp = (payload) => this._speakRichSeamHelp(payload || {});
      this.bus.on('traffic:spillNoticed', this._onSpillNoticed);
      this.bus.on('npcjobs:loadEmpty', this._onLoadEmpty);
      this.bus.on('traffic:richSeamHelpReserved', this._onRichSeamHelp);
      // WORLD-43 — the retargeting miner names the seam it worked out, in the miner register.
      this._onMinerRelocated = (payload) => this._speakMinerSeamWorkedOut(payload || {});
      this.bus.on('npcjobs:minerRelocated', this._onMinerRelocated);
      // WORLD-46 — remember a lane hauler while the raid is live, stamp one memory
      // when the player kills that raider, and thank them on the next crossing.
      this._liveHaulerRaids = new Map();
      this._onHaulerRaidTelegraph = (payload) => this._noteLiveHaulerRaid(payload || {});
      this._onHaulerRaidCleared = (payload) => this._forgetLiveHaulerRaid(payload || {});
      this._onHaulerRaidKill = (payload) => this._stampHaulerRescueFromKill(payload || {});
      this.bus.on('encounter:ambientPredationTelegraph', this._onHaulerRaidTelegraph);
      this.bus.on('encounter:ambientPredationCleared', this._onHaulerRaidCleared);
      this.bus.on('entity:killed', this._onHaulerRaidKill);
      this._onHaulerRegroup = (payload) => this._speakHaulerRegroup(payload || {});
      this.bus.on('traffic:haulerRegroup', this._onHaulerRegroup);
      // inf-lane-horn — a civilian the player buzzed answers: its class horn at the hull, the
      // crew's line on a scrape or a repeat, dock control on the third pass in its shell.
      this._onLaneHorn = (payload) => this._answerLaneHorn(payload || {});
      this.bus.on('traffic:nearMiss', this._onLaneHorn);
      this._onOreFlood = (payload) => this._speakOreFlood(payload || {});
      this.bus.on('economy:oreFlood', this._onOreFlood);
      // inf-station-pa — the station's desk calls its own routine when the pilot can see it.
      this._onStationSideEvent = (payload) => this._speakStationPa(payload || {});
      this.bus.on('station:sideEvent', this._onStationSideEvent);
      this._onTumbleRake = (payload) => this._speakTumbleRake(payload || {});
      this._onThrownWreck = (payload) => this._speakThrownWreck(payload || {});
      this.bus.on('combat:tumbleRake', this._onTumbleRake);
      this.bus.on('combat:thrownWreck', this._onThrownWreck);
      // A failing hull confesses on the band before anyone decides what it is (rescue, salvage,
      // prey): the same drive-down seam the yard dispatch and surrender recovery already read.
      this._onDriveDown = (payload) => this._speakAdriftConfession(payload || {});
      this.bus.on('combat:subsystemDisabled', this._onDriveDown);
      // THE WORLD REMEMBERS (U-E): dock control greets a pilot the Record has made known.
      this._onDockDeed = (payload) => this._speakDockDeed(payload || {});
      this.bus.on('dock:docked', this._onDockDeed);
      this._onNpcCounterplay = (payload) => {
        if (!payload || payload.actorId == null) return;
        const admitted = admitNpcCounterplayBark(this, payload, this.state && this.state.simTime);
        if (!admitted) return;
        const entity = this.state && this.state.entities
          && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(payload.actorId)
          : null;
        const voice = this.helpers && this.helpers.voice;
        if (!voice || typeof voice.say !== 'function') return;
        // In the specialist's register, through the bark channel: one voice at a time
        // (voiceArbiter priority queue, channel 'bark'). The arbiter replaces a live
        // entry with the same id, so the id carries the engagement: the next
        // engagement is a new line, never a silent replace of the old one. The
        // per-entity `npc-counterplay` receipt below is the second gate — if this
        // say is refused the engagement slot stays spent, same as every register
        // that spends its one line on the attempt.
        const engagement = this._npcCounterplayEngagement != null
          ? this._npcCounterplayEngagement
          : 0;
        const voiceId = `barkDirector:${admitted.actorId}:npc-counterplay:${engagement}`;
        const accepted = voice.say({
          channel: 'bark',
          text: admitted.text,
          kind: admitted.role,
          ttl: BARK_VOICE_TTL_S,
          id: voiceId,
          register: admitted.role,
          situation: 'npc-counterplay',
          speakerId: admitted.actorId,
          valid: () => speakerStillLive(this.state, admitted.actorId),
        });
        if (!accepted) return;
        if (!entity) return;
        const state = this.state;
        const own = ensureState(state);
        const entityId = String(entity.id);
        const rec = entityRecordFor(own, entityId, entity);
        rec.said['npc-counterplay'] = true;
        rec.lastSpokenAt = state.simTime || 0;
        rec.history.push({ situation: 'npc-counterplay', reason: 'massline:npcCounterplay', t: rec.lastSpokenAt, text: admitted.text });
        if (rec.history.length > 8) rec.history.shift();
        if (this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('barkDirector:voice', {
            entityId: entity.id,
            situation: 'npc-counterplay',
            reason: 'massline:npcCounterplay',
            text: admitted.text,
            factionId: factionFor(entity),
            voiceId,
            t: rec.lastSpokenAt,
          });
        }
      };
      this.bus.on('massline:npcCounterplay', this._onNpcCounterplay);
      // Record-only, under its own handle: the spoken line belongs to the 'flee'-register
      // subscriber above — voicing this flat line too double-barked every mercy-disengage
      // (world-24 contract) — and sharing one field name left the first subscription
      // impossible to off().
      this._onHarasserDepartureRecord = (payload) => {
        const bark = harasserDepartingBark(payload);
        if (!bark) return;
        if (!Array.isArray(this._harasserDepartures)) this._harasserDepartures = [];
        this._harasserDepartures.push(bark);
        while (this._harasserDepartures.length > 32) this._harasserDepartures.shift();
      };
      this.bus.on('harasser:disengaged', this._onHarasserDepartureRecord);
      this.bus.on(HITSTUN_IMPULSE_EVENT, this._onBodyShoved);
      this.bus.on('physics:impact', this._onBodyImpact, { presentation: true });
    }
  },

  newGame() {
    this._orchardEncounter?.reset();
    if (this.state) {
      this.state.barkDirector = freshState();
      // Ephemeral absolute-simTime deadlines must not carry into the fresh clock — the
      // save-load path already runs this same reset for near-miss bodies and voice/danger.
      this._onStuntLoad?.();
    }
    this._npcCounterplayAt = null;
    this._npcCounterplayEngagement = 0;
    this._npcCounterplaySpokenAt = -1;
    this._npcCounterplayCensusTick = null;
    this._npcCounterplayPressing = false;
    if (Array.isArray(this._npcCounterplayBarks)) this._npcCounterplayBarks.length = 0;
    if (Array.isArray(this._harasserDepartures)) this._harasserDepartures.length = 0;
    this._spillNoticeKeys = null;
    this._emptyLoadKeys = null;
    this._richSeamHelpKeys = null;
    this._minerSeamWorkedOutKeys = null;
    this._haulerRegroupKeys = null;
    if (this._liveHaulerRaids) this._liveHaulerRaids.clear();
    this._oreFloodKeys = null;
    this._tumbleRakeKeys = null;
    this._stationPaKeys = null;
    this._stationPaAt = null;
    this._laneHornBarkAt = null;
    this._laneHornDockAt = null;
    this._laneHornGrudges = null;
    this.noteBarkWake();
  },

  /** External wake when bark-relevant activity is stamped without a membership bump. */
  noteBarkWake() {
    this._barkWakeSeq = (this._barkWakeSeq | 0) + 1;
    this._barkQuiet = null;
  },

  update(_dt, state) {
    this._orchardEncounter?.update(state);
    if (state.mode && state.mode !== 'flight') return;
    this.state = state;
    // Outcomes are deduplicated per hull, so only the current fight can re-arm
    // counterplay. Sample before the quiet latch, at its existing rescan cadence.
    const tick = state.tick | 0;
    const censusTick = this._npcCounterplayCensusTick;
    if (censusTick == null || tick < censusTick
      || tick - censusTick >= BARK_DIRECTOR_QUIET_RESCAN_TICKS) {
      const pressing = this._hostilesStillPressing() > 0;
      if (this._npcCounterplayPressing && !pressing
        && this._npcCounterplaySpokenAt === (this._npcCounterplayEngagement | 0)) {
        this._npcCounterplayEngagement = (this._npcCounterplayEngagement | 0) + 1;
      }
      this._npcCounterplayPressing = pressing;
      this._npcCounterplayCensusTick = tick;
    }
    // Quiet open flight: no eligible bark/hail/near-miss/stunt work still paid
    // ensureActivityClassified + living-actor census every tick. Latch when the
    // census stays quiet; wake on membership, ship/drone spawn, combat/stunt/
    // body-near-miss cues, or 0.5 s rescan. Soft-GPU fps not claimed. Fresh
    // radio residual after #152 flybyFocus.
    if (BARK_DIRECTOR_QUIET_LATCH !== false) {
      const laneVersion = entityIndexLaneVersion(state, BARK_QUIET_LANES);
      const membership = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
      const tick = state.tick | 0;
      const wakeSeq = this._barkWakeSeq | 0;
      const quiet = this._barkQuiet;
      const nearMissBusy = !!(this._bodyNearMisses && this._bodyNearMisses.size);
      const stuntBusy = barkPendingStuntBusy(state);
      if (quiet
        && !nearMissBusy
        && !stuntBusy
        && membership != null
        && quiet.membership === membership
        && quiet.wakeSeq === wakeSeq
        && ((tick - (quiet.armedTick | 0)) < BARK_DIRECTOR_QUIET_RESCAN_TICKS)) {
        publishBarkDirectorQuiet(state, true);
        return;
      }
    } else if (this._barkQuiet) {
      this._barkQuiet = null;
    }

    ensureActivityClassified(state);
    ensureState(state);
    this._advanceStuntBarks();
    this._advanceBodyNearMisses(state);
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    const thinkOpts = {
      playerId: state.playerId,
      playerTeam: PLAYER_TEAM,
      origin: player && player.pos,
      authorityRadius: tableSimAuthorityWuFromState(state),
      sleepPeriodTicks: 8,
      activePeriodTicks: 1,
    };
    let spoke = false;
    forEachLivingWorldActor(state, (entity) => {
      if (!shouldOwnerThink(state.tick, entity, thinkOpts)) return;
      this._queueKnownStunt(entity);
      const situation = classifyBarkSituation(entity, state);
      if (situation) {
        if (this._speak(entity, situation, 'state')) spoke = true;
        return;
      }
      if (this._hailPassingTraffic(entity, state, player)) spoke = true;
    });

    if (BARK_DIRECTOR_QUIET_LATCH !== false) {
      const nearMissBusy = !!(this._bodyNearMisses && this._bodyNearMisses.size);
      const stuntBusy = barkPendingStuntBusy(state);
      if (!spoke && !nearMissBusy && !stuntBusy) {
        const laneVersion = entityIndexLaneVersion(state, BARK_QUIET_LANES);
        const membership = laneVersion === -1 ? entityIndexVersion(state) : laneVersion;
        if (membership != null) {
          this._barkQuiet = {
            membership,
            wakeSeq: this._barkWakeSeq | 0,
            armedTick: state.tick | 0,
          };
          publishBarkDirectorQuiet(state, true);
        }
      } else {
        this._barkQuiet = null;
        publishBarkDirectorQuiet(state, false);
      }
    }
  },

  /**
   * CX-061 — the one gate a radio line passes through.
   *
   * Refuses, in order: a line tagged for the other door; a line already spoken in the last ten
   * minutes; a speaker that held the radio in the last twenty seconds; a second speaker for an
   * event that already has one; and a non-warning line inside the two-second telegraph lull.
   * Only an accepted line spends the line/speaker/event slot — a refused say did not happen.
   */
  _admitBark(request, voice) {
    if (!request || !voice || typeof voice.say !== 'function') return false;
    // Only the radio carries the bark budget. Tutorials, alerts and story keep their channels.
    if (request.channel !== 'bark') return voice.say(request);
    // Bench A/B only — production runs with the rules on. The switch exists so a bot run can
    // measure the radio before and after the rules in one afternoon.
    if (BARK_RADIO_RULES === false) return voice.say(request);
    const state = this.state;
    if (!state) return voice.say(request);
    const rt = barkDirectorRuntime(state);
    const now = Number(state.simTime) || 0;
    const situation = request.situation || request.kind || null;
    const mode = barkModeForRequest(request);
    const runMode = runBarkMode(state);
    if (!barkModeAllows(mode, runMode)) {
      noteRadioRefusal(rt, request, now, mode == null ? 'untagged' : 'wrong-mode');
      return false;
    }
    if (lineSpokenWithin(rt, request.text, now)) {
      noteRadioRefusal(rt, request, now, 'repeat-line');
      return false;
    }
    const speaker = barkSpeakerFor({ factionId: request.factionId, register: request.register });
    const speakerKey = request.speakerId != null
      ? `entity:${request.speakerId}`
      : (request.speakerKey || (speaker ? `speaker:${speaker.id}` : null));
    if (speakerKey && speakerSpokeWithin(rt, speakerKey, now)) {
      noteRadioRefusal(rt, request, now, 'repeat-speaker');
      return false;
    }
    const eventKey = request.event != null ? String(request.event) : null;
    if (eventKey && eventSpokenWithin(rt, eventKey, now)) {
      noteRadioRefusal(rt, request, now, 'event-taken');
      return false;
    }
    const warning = isWarningSituation(situation);
    if (!warning && telegraphWithinLull(rt, now)) {
      noteRadioRefusal(rt, request, now, 'telegraph-lull');
      return false;
    }
    // A line queued during the lull can still reach the floor after a new telegraph: re-check at
    // surface time so radio never starts over an active tell. The speaker's own liveness check is
    // preserved; warnings are exempt.
    let outbound = request;
    if (!warning) {
      const priorValid = typeof request.valid === 'function' ? request.valid : null;
      outbound = {
        ...request,
        valid: () => telegraphWithinLull(barkDirectorRuntime(state), Number(state.simTime) || 0)
          ? false
          : (priorValid ? priorValid() : true),
      };
    }
    const accepted = voice.say(outbound);
    if (!accepted) return false;
    noteRadioLine(rt, {
      t: now,
      text: request.text,
      situation,
      mode,
      warning,
      kind: request.kind || null,
      voiceId: request.id != null ? String(request.id) : null,
      telegraphAt: Number.isFinite(Number(rt.lastAttackTelegraphAt)) ? Number(rt.lastAttackTelegraphAt) : null,
      speakerId: request.speakerId != null ? request.speakerId : null,
      speakerKey,
      speakerName: speaker ? speaker.name : null,
      factionId: request.factionId || null,
      register: request.register || (speaker && speaker.register) || null,
    });
    if (speakerKey) stampRadioTime(rt, 'speakerSpokeAt', speakerKey, now);
    if (eventKey) stampRadioTime(rt, 'eventSpokeAt', eventKey, now);
    return true;
  },

  /** Stamp the attack telegraph that quietens the radio for the next two seconds. */
  _noteAttackTelegraph(payload) {
    const state = this.state;
    if (!state) return;
    if (state.mode && state.mode !== 'flight') return;
    const id = payload.entityId ?? payload.attackerId ?? payload.id;
    if (id != null) {
      const entity = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(id)
        : null;
      if (entity) {
        // The player's own guns and wingmen are not the threat the radio yields to.
        if (entity.team === PLAYER_TEAM || isPlayerSideHull(state, entity)) return;
        const player = entityAt(state, state.playerId);
        const radius = tableSimAuthorityWuFromState(state);
        if (entity.pos && player && player.pos && radius > 0) {
          const dx = entity.pos.x - player.pos.x;
          const dz = entity.pos.z - player.pos.z;
          // A far-side skirmish the player cannot hear does not silence the channel.
          if (dx * dx + dz * dz > radius * radius) return;
        }
      }
    }
    const rt = barkDirectorRuntime(state);
    rt.lastAttackTelegraphAt = Number(state.simTime) || 0;
    rt.lastAttackTelegraphKind = payload.kind || payload.telegraphKind || payload.doctrineId || null;
  },

  _speakFromEvent(payload, situation, reason) {
    if (!payload || !this.state) return false;
    const entityId = payload.entityId ?? payload.ownerId ?? payload.shipId ?? payload.id ?? payload.attackerId;
    if (entityId == null) return false;
    const entity = this.state.entities && this.state.entities.get && this.state.entities.get(entityId);
    if (!entity) return false;
    return this._speak(entity, situation, reason, payload);
  },

  // The wreck-field cutter owns the rivalry voice: resolve the ecology scavenger from any of
  // its lifecycle events, or this observer has nothing to say.
  _rivalCutterFrom(payload) {
    if (!payload || !this.state) return null;
    const entity = this.state.entities && this.state.entities.get
      && this.state.entities.get(payload.entityId);
    if (!entity || !entity.data || entity.data.wreckEcologyRole !== 'scavenger') return null;
    return entity;
  },

  // The spill vulture speaks from its own lifecycle events (traffic spill
  // convergence); resolve the hull from any of them, or this observer is silent.
  _spillVultureFrom(payload) {
    if (!payload || !this.state) return null;
    const entity = this.state.entities && this.state.entities.get
      && this.state.entities.get(payload.entityId);
    if (!entity || !entity.data || !entity.data.spillVulture) return null;
    return entity;
  },

  _speak(entity, situation, reason, extra = null, opts = null) {
    if (!BARK_SET.has(situation) || !entity || !this.state) return false;
    // Dead hulls don't hail. 'distress' is the one intentional posthumous path — a reaped
    // victim's last transmission still lands.
    if (entity.alive === false && situation !== 'distress') return false;
    const state = this.state;
    const own = ensureState(state);
    const entityId = String(entity.id);
    const rec = entityRecordFor(own, entityId, entity);
    if (rec.lastSituation === situation || rec.said[situation]) return false;
    if (this._isSuppressed(entity, situation, rec)) return false;

    const factionId = factionFor(entity);
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'barkDirector', entityId, situation);
    // Recognition moments reference real history first: a faction whose hulls the player broke,
    // or whose named captains remember them, speaks the fact instead of a first-contact line.
    const identity = (situation === 'scan' || situation === 'warn' || situation === 'taunt')
      ? activeHullIdentity(state)
      : null;
    const history = identity
      ? factionHistoryFromMemory(state.aceMemory, factionId, identity.name)
      : { hasHistory: false };
    const trophy = situation === 'scan' && !history.hasHistory ? liveTrophyFromState(state) : null;
    const lineFor = (i) => history.hasHistory
      ? historyBarkFor(factionId, history, i)
      : trophy
        ? aceTrophyBarkFor(factionId, i, { ace: trophy.aceName, head: trophy.name })
        : (situation === 'patrol-greeting'
            ? sectorGreetingBarkFor(currentSectorId(state), i)
            : null)
          || barkFor(factionId, situation, i);
    const text = pickBarkText(own, factionId, situation, index, lineFor,
      (candidate) => lineSpokenWithin(barkDirectorRuntime(state), candidate, Number(state.simTime) || 0));
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;

    // A refused voice request must not consume the situation — mark the slot only
    // after acceptance, the same carve-out _speakEventLine already uses.
    const voiceId = `barkDirector:${entityId}:${situation}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'barkDirector',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation,
      speakerId: entity.id,
      ...(opts && opts.mode ? { mode: opts.mode } : {}),
      ...(opts && opts.event ? { event: opts.event } : {}),
      // A queued line whose speaker reaped before it surfaced must not posthumously pill —
      // 'distress' is the one intentionally posthumous situation.
      valid: () => {
        if (situation === 'distress') return true;
        // Raw entity.id — the entity map is keyed by the id itself, not the string form.
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(entity.id) : null;
        return !!e && e.alive !== false;
      },
    });
    if (!accepted) return false;
    this._commitAmbientSlot(entity, situation, rec);
    noteBarkText(own, factionId, situation, text);
    rec.lastSituation = situation;
    rec.said[situation] = true;
    rec.lastSpokenAt = state.simTime || 0;
    rec.history.push({ situation, reason, t: rec.lastSpokenAt, text });
    if (rec.history.length > 8) rec.history.shift();
    this._emit('barkDirector:voice', {
      entityId: entity.id,
      situation,
      reason,
      text,
      factionId,
      voiceId,
      t: rec.lastSpokenAt,
      ...(extra ? { source: extra.sourceEvent || null } : {}),
    });
    return true;
  },

  // ── Law radio cadence: heat, pursuit, and witnesses speak ────────────────────────────────
  //
  // The law layer emits receipts, not voices — these listeners give each law action leg an
  // audible line from the live entity that owns it. None of them move gameplay state; they
  // only spend the same per-entity-per-situation bark budget as ordinary contact chatter.

  _speakLawDispatch(payload) {
    const state = this.state;
    if (!state || !Array.isArray(payload.responderIds)) return false;
    // One speaker per event, chosen by priority: the responder nearest the player carries the
    // call, because that is the hull the player can actually hear and see.
    const player = entityAt(state, state.playerId);
    let speaker = null;
    let bestD = Infinity;
    for (const id of payload.responderIds) {
      const entity = state.entities && state.entities.get && state.entities.get(id);
      if (!entity || entity.alive === false) continue;
      if (!player || !player.pos || !entity.pos) { speaker = speaker || entity; continue; }
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) { bestD = d2; speaker = entity; }
    }
    if (!speaker) return false;
    const key = payload.dispatchId ?? payload.incidentId ?? payload.id ?? payload.t;
    const opts = { mode: 'adventure', event: key != null ? `law-dispatch:${key}` : null };
    return this._speak(speaker, 'warn', 'law:dispatchStarted', payload, opts)
      || this._speak(speaker, 'attack', 'law:dispatchStarted', payload, opts);
  },

  _speakLawPursuit(payload) {
    const state = this.state;
    const hunter = payload && payload.hunterId != null
      && state && state.entities && state.entities.get && state.entities.get(payload.hunterId);
    if (!hunter || hunter.alive === false) return false;
    // The authored pursuit corpus speaks first (the chasing faction prices the run); the generic
    // taunt/warn chain stays as the busy-channel fallback so the moment is never fully silent.
    const opts = { mode: 'adventure', event: `law-pursuit:${payload.warrantId ?? payload.id ?? payload.t}` };
    return this._speakEventLine(hunter, 'law-pursuit', 'law:wantedWarrantPosted', pursuitBarkFor, payload, opts)
      || this._speak(hunter, 'taunt', 'law:wantedWarrantPosted', payload, opts)
      || this._speak(hunter, 'warn', 'law:wantedWarrantPosted', payload, opts);
  },

  // A posted nets checkpoint IS the law's heave-to demand; the staffing cutter names the one term.
  _speakLawSurrender(payload) {
    const state = this.state;
    const cutter = payload && payload.cutterId != null
      && state && state.entities && state.entities.get && state.entities.get(payload.cutterId);
    if (!cutter || cutter.alive === false) return false;
    return this._speakEventLine(cutter, 'law-surrender', 'law:wantedCheckpointPosted', surrenderBarkFor, payload);
  },

  _speakLawWitness(payload) {
    const state = this.state;
    if (!state || !payload || payload.accepted !== true) return false;
    // No false witness: the line is spoken BY a person who saw the act. A discovered
    // receipt (the wreck's black box names the killer) carries zero living witnesses by
    // design — the record itself says nobody watched — so it gets no "I watched you" line.
    if (!(Number(payload.witnessCount) > 0)) return false;
    const witness = this._resolveReceiptWitness(payload);
    if (!witness) return false;
    // The first response names the crime. The receipt's single theft fact decides the
    // register, in positive form: validatedWitnessedTheft (the one fact the heat owner is
    // allowed to act on — every accepted theft receipt carries it, lawSecurity's kill and
    // discovered receipts carry false) voices the theft sibling corpus, so a scooped pod
    // near a patrol is not called a murder. Any other receipt — today the kill kinds,
    // tomorrow any kind not yet imagined — keeps the historical homicide register.
    const lineFor = payload.validatedWitnessedTheft === true
      ? witnessTheftBarkFor
      : witnessCrimeBarkFor;
    return this._speakEventLine(witness, 'witness-crime', 'law:reportIncidentReceipt', lineFor, payload);
  },

  // The encounter owner supplies the same truthful line to the log and the live voice.
  _speakLawIntervention(payload) {
    const state = this.state;
    const patrol = payload && payload.patrolId != null
      && state && state.entities && state.entities.get && state.entities.get(payload.patrolId);
    if (!patrol || patrol.alive === false) return false;
    const factionId = factionFor(patrol);
    const hail = patrolInterventionHailFor(factionId);
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'lawIntervention', String(patrol.id),
      String(payload.t ?? (state.tick | 0)));
    const lineFor = (i) => {
      const row = hail.lines[((i % hail.lines.length) + hail.lines.length) % hail.lines.length];
      return row && row.text;
    };
    const own = ensureState(state);
    const text = typeof payload.hailText === 'string' && payload.hailText
      ? payload.hailText
      : pickBarkText(own, factionId, 'law-intervention', index, lineFor,
        (candidate) => lineSpokenWithin(barkDirectorRuntime(state), candidate, Number(state.simTime) || 0));
    return this._speakEventLine(patrol, 'law-intervention', 'encounter:patrolIntervened',
      () => text, payload);
  },

  // FB-040 — the law's own receipts read back in the lawful register. Each event resolves a
  // locus and a one-shot dedupe key in `lawStepRead`; the line only voices when the player
  // could hear it — docked at the assessed berth, named by the warrant, or inside hail range
  // of the act. A lawful hull in earshot carries the line; the control desk says it when no
  // lawful hull is close enough to own the radio. Same bark channel, same arbiter gap — the
  // receipts spend the one voice slot like every other law bark.
  _speakLawStep(eventName, payload) {
    const state = this.state;
    if (!state || !payload) return false;
    const baseText = eventName === 'law:response'
      ? lawResponseBarkFor(payload)
      : lawStepBarkFor(eventName);
    if (!baseText) return false;
    const step = lawStepRead(state, eventName, payload);
    if (!step || !step.witnessed) return false;
    // A gate may name the outcome-specific receipt (fine paid / left / worked / short).
    const text = step.text || baseText;
    const own = ensureState(state);
    if (!own.lawStepSaid || typeof own.lawStepSaid !== 'object' || Array.isArray(own.lawStepSaid)) {
      own.lawStepSaid = {};
    }
    if (own.lawStepSaid[step.key]) return false;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    const speaker = step.anchor
      ? nearestEntityWhere(state, step.anchor, LAW_BARK_RADIUS_WU, isLawfulVoice)
      : null;
    const factionId = (speaker && factionFor(speaker)) || payload.factionId || 'faction_scn';
    // A refused say must not burn the receipt — mark the slot only after acceptance, the same
    // carve-out _speak and _speakEventLine already use.
    const voiceId = `lawStep:${step.key}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'barkDirector',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation: 'law-step',
      speakerId: speaker ? speaker.id : null,
      ...(speaker ? {} : { register: 'control' }),
      event: `law-step:${step.key}`,
      ...(speaker ? { valid: () => speakerStillLive(state, speaker.id) } : {}),
    });
    if (!accepted) return false;
    // Truthy record: simTime can legitimately be 0 at sim start, and a falsy value would let
    // the receipt restate itself on the next emission.
    own.lawStepSaid[step.key] = { t: Number(state.simTime) || 0 };
    // Bounded: evict the oldest readback — receipt keys never accumulate without bound.
    const saidKeys = Object.keys(own.lawStepSaid);
    if (saidKeys.length > 64) {
      let oldest = null;
      let oldestT = Infinity;
      for (const key of saidKeys) {
        const t = Number(own.lawStepSaid[key] && own.lawStepSaid[key].t);
        if (Number.isFinite(t) && t < oldestT) { oldestT = t; oldest = key; }
      }
      if (oldest != null) delete own.lawStepSaid[oldest];
    }
    this._emit('barkDirector:voice', {
      entityId: speaker ? speaker.id : null,
      situation: 'law-step',
      reason: eventName,
      text,
      factionId,
      voiceId,
      t: Number(state.simTime) || 0,
      source: payload.id || payload.incidentId || payload.contractId || payload.stationId || null,
    });
    return true;
  },

  _speakWantedCrossing(payload) {
    const state = this.state;
    if (!state || !payload || payload.wantedCrossed !== true || payload.wanted !== true) return false;
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    if (!player || !player.pos) return false;
    const voice = nearestEntityWhere(state, player.pos, LAW_BARK_RADIUS_WU,
      (entity) => isLawfulVoice(entity));
    if (!voice) return false;
    return this._speak(voice, 'warn', 'heat:changed', payload,
      { mode: 'adventure', event: `heat-wanted:${payload.t ?? payload.level ?? state.tick}` });
  },

  // LAW-07: the bounty desk answers a payoff with one comms line naming the heat it actually
  // bought off — the measured delta from heat.js, never the theoretical credit. Same-tick
  // repeats of the same receipt collapse to a single line.
  _speakBountyCooled(payload) {
    const state = this.state;
    if (!state || !payload) return false;
    const cooled = Number(payload.cooled) || 0;
    if (!(cooled > 0)) return false;
    const own = ensureState(state);
    const tick = state.tick | 0;
    if (own.lastBountyCooledTick === tick) return false;
    own.lastBountyCooledTick = tick;
    const pct = Math.round(cooled * 100);
    this._emit('comms:popup', {
      sender: 'BOUNTY DESK',
      text: `Payment posted — the hunt cools ${pct}%.`,
      category: 'law',
      mode: 'adventure',
      ttl: 6,
    });
    return true;
  },

  // LAW-05: the berth answers a custody transfer in the law register — the station's own line,
  // distinct from the CONTROL ledger voice custodyConsequences already speaks. The dedupe key
  // mirrors the upstream settlement key so a replayed or double-fired ack cannot bark twice
  // for one transfer.
  _speakCustodyAcknowledged(payload) {
    const state = this.state;
    if (!state || !payload || payload.entityId == null) return false;
    const own = ensureState(state);
    const key = `${payload.stationId || 'station'}:${payload.entityId}:${Number(payload.t) || 0}`;
    if (own.lastCustodyAckKey === key) return false;
    own.lastCustodyAckKey = key;
    const repeat = Number(payload.repeatIndex) > 1;
    const name = stationNameFor(payload.stationId);
    this._emit('comms:popup', {
      sender: 'BERTH CONTROL',
      text: repeat
        ? `Custody acknowledged${name ? ` at ${name}` : ''} — repeat profile on the pad; this crew is on file.`
        : `Custody acknowledged${name ? ` at ${name}` : ''} — transfer logged; yard crews take the hull from here.`,
      category: 'law',
      mode: 'adventure',
      ttl: 6,
    });
    return true;
  },

  // FIGHT-06: every hostile archetype carries an authored counterHint on its spawn data, but the
  // only speaker was the Crucible announcer — the open world never taught it. First sighting of
  // each type in adventure speaks one tutorial line, remembered on player.hints so it persists
  // across saves and never repeats. A second spawn of the same type says nothing.
  _teachCounterHint(entity) {
    const state = this.state;
    if (!state || !entity || entity.alive === false) return false;
    if (state.mode && state.mode !== 'flight') return false;
    if (!adventureStunts(state)) return false;
    if (entity.team !== 1) return false;
    const enemyId = entity.data && (entity.data.lootTableId || entity.data.enemyTypeId);
    if (typeof enemyId !== 'string' || !enemyId) return false;
    const text = hintTextFor(enemyId);
    if (!text) return false;
    const player = state.player;
    if (!player) return false;
    if (state.settings && state.settings.gameplay
      && state.settings.gameplay.tutorialHints === false) return false;
    if (counterHintMustStayQuiet(state, entity, enemyId)) return false;
    if (!player.hints) player.hints = {};
    const key = `counterHint_${enemyId}`;
    if (player.hints[key]) return false;
    player.hints[key] = true;
    this._emit('voice:say', {
      channel: 'tutorial',
      id: `barkDirector:counterHint:${enemyId}`,
      text,
      ttl: 7,
    });
    return true;
  },

  // WORLD-28: Fulfillment presence events were emitted into silence — a route's escorts
  // flipping hostile, and an administrative boarding completing its seizure, said nothing.
  // Both speak in the route's own register now: the provocation through a tagged hull's
  // warn line (attack register as backstop), the reroute through a demand-cargo line from a
  // tagged hull or, when no Fulfillment hull is on the field, the route desk's comms note.
  _speakFulfillmentProvoked(payload) {
    const state = this.state;
    if (!state || !payload) return false;
    if (state.mode && state.mode !== 'flight') return false;
    for (const entity of fulfillmentRouteHulls(state, payload.routeId)) {
      if (this._speak(entity, 'warn', 'factionPresence:fulfillmentProvoked', payload,
        { mode: 'adventure', event: `fulfillment-provoked:${payload.routeId ?? payload.id ?? state.tick}` })
        || this._speak(entity, 'attack', 'factionPresence:fulfillmentProvoked', payload,
          { mode: 'adventure', event: `fulfillment-provoked:${payload.routeId ?? payload.id ?? state.tick}` })) {
        return true;
      }
    }
    return false;
  },

  _speakAdministrativeRouting(payload) {
    const state = this.state;
    if (!state || !payload) return false;
    if (state.mode && state.mode !== 'flight') return false;
    const own = ensureState(state);
    const key = payload.boardingId != null
      ? `adminRouting:${payload.boardingId}`
      : `adminRouting:${payload.routeId}:${payload.t}`;
    if (own.lastAdminRoutingKey === key) return false;
    own.lastAdminRoutingKey = key;
    for (const entity of fulfillmentRouteHulls(state, payload.routeId)) {
      if (this._speak(entity, 'demand-cargo', 'factionPresence:administrativeRouting', payload,
        { mode: 'adventure', event: key })) {
        return true;
      }
    }
    this._emit('comms:popup', {
      sender: 'FULFILLMENT ROUTE DESK',
      text: `Manifest line reassigned under ${payload.routingCode || 'routing hold'} — proceed to the holding point.`,
      category: 'law',
      mode: 'adventure',
      ttl: 6,
    });
    return true;
  },

  // The receipt names witnesses by STABLE id; `entity:N` rows resolve directly, and authored
  // ids (world records, stations) fall back to the nearest lawful-or-civilian hull close enough
  // to the scene to have actually seen the act. Kill receipts anchor on the victim; theft
  // receipts (the only accepted receipts before the kill-intake lane) anchor on the offender.
  _resolveReceiptWitness(payload) {
    const state = this.state;
    const entities = state && state.entities;
    if (!entities || typeof entities.get !== 'function') return null;
    const ids = Array.isArray(payload.witnessStableIds) ? payload.witnessStableIds : [];
    for (const stableId of ids) {
      if (typeof stableId !== 'string' || !stableId.startsWith('entity:')) continue;
      const raw = stableId.slice(7);
      const entity = entities.get(raw) || entities.get(Number(raw));
      if (entity && entity.alive !== false) return entity;
    }
    const byId = (id) => (id != null ? (entities.get(id) || entities.get(Number(id))) : null);
    const victim = byId(payload.victimEntityId);
    const offender = byId(payload.offenderEntityId);
    const anchor = (victim && victim.pos && victim) || (offender && offender.pos && offender) || null;
    if (!anchor || !anchor.pos) return null;
    return nearestEntityWhere(state, anchor.pos, LAW_BARK_RADIUS_WU,
      (entity) => entity.id !== anchor.id
        && !(offender && entity.id === offender.id)
        && (isLawfulVoice(entity) || isCivilianVoice(entity)));
  },

  // Event corpus, not a BARK_SITUATION — same carve-out as hull/stunt recognition. Dedup is
  // per-entity per-situation so a voice delivers its line once, then goes back to its own chatter.
  _speakEventLine(entity, situation, reason, lineFor, extra = null, opts = null) {
    if (!entity || !this.state || typeof lineFor !== 'function') return false;
    if (entity.alive === false) return false;
    const state = this.state;
    const own = ensureState(state);
    const entityId = String(entity.id);
    const speakerGeneration = entity.occupantGeneration;
    const rec = entityRecordFor(own, entityId, entity);
    if (rec.said[situation]) return false;
    const factionId = factionFor(entity);
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'barkDirector', entityId, situation);
    const text = pickBarkText(own, factionId, situation, index, (i) => lineFor(factionId, i),
      (candidate) => lineSpokenWithin(barkDirectorRuntime(state), candidate, Number(state.simTime) || 0));
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    // A refused say must not burn the one line. Mark the slot only after acceptance.
    const voiceId = `barkDirector:${entityId}:${situation}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'barkDirector',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation,
      speakerId: entity.id,
      ...(opts && opts.mode ? { mode: opts.mode } : {}),
      ...(opts && opts.event ? { event: opts.event } : {}),
      valid: () => {
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(entity.id) : null;
        return e === entity && e.occupantGeneration === speakerGeneration && e.alive !== false;
      },
    });
    if (!accepted) return false;
    noteBarkText(own, factionId, situation, text);
    rec.said[situation] = true;
    rec.lastSpokenAt = state.simTime || 0;
    rec.history.push({ situation, reason, t: rec.lastSpokenAt, text });
    if (rec.history.length > 8) rec.history.shift();
    this._emit('barkDirector:voice', {
      entityId: entity.id,
      situation,
      reason,
      text,
      factionId,
      voiceId,
      t: rec.lastSpokenAt,
      ...(extra ? { source: extra.sourceEvent || extra.incidentReceiptId || null } : {}),
    });
    return true;
  },

  /**
   * One NPC who was close enough to watch says the hull's name. Returns the receipt it published,
   * or null with a reason recorded on the director's own state slice.
   */
  _speakHullRecognition(payload) {
    const state = this.state;
    if (!state || payload.source !== 'witnessed_kill') return null;
    if (state.mode && state.mode !== 'flight') return null;
    const notoriety = livingHullNotoriety(payload.livingHull);
    if (notoriety < 1) return null;
    const identity = activeHullIdentity(state);
    if (!identity) return null;

    const own = ensureState(state);
    const now = Number(state.simTime) || 0;
    const record = hullRecognitionRecord(own);
    if (Number(record.nextAt) > now) return null;

    const witness = this._nearestWitness();
    if (!witness) return null;

    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const factionId = factionFor(witness);
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'hullRecognition', String(witness.id), notoriety);
    const text = hullRecognitionBarkFor(factionId, index, {
      ship: identity.name,
      class: identity.className,
    });
    const voiceId = `hullRecognition:${witness.id}:${notoriety}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'hullRecognition',
      ttl: HULL_RECOGNITION_TTL_S,
      id: voiceId,
      factionId,
      situation: 'hull-recognition',
      speakerId: witness.id,
      valid: () => speakerStillLive(state, witness.id),
    });
    if (!accepted) return null;

    record.lastAt = now;
    record.nextAt = now + HULL_RECOGNITION_GAP_S;
    record.lastEntityId = witness.id;
    record.count = Math.min(Number.MAX_SAFE_INTEGER, (Number(record.count) || 0) + 1);
    const receipt = {
      entityId: witness.id,
      factionId,
      shipName: identity.name,
      shipClass: identity.className,
      shipIndex: identity.index,
      notoriety,
      text,
      t: now,
    };
    // The voice receipt is what schedules the radio click, speech and squelch (audioSystem
    // pairs it with the floor surface by voiceId) — without it the name line played mute.
    this._emit('barkDirector:voice', {
      entityId: witness.id, situation: 'hull-recognition', reason: 'hullRecognition',
      text, factionId, voiceId, t: now,
    });
    this._emit('barkDirector:hullRecognition', receipt);
    return receipt;
  },

  /**
   * One NPC witness reacts to a witnessed trick with a faction-specific line using the earned title.
   * Deliberately exempt from post-combat silence.
   */
  _speakStunt(payload) {
    const state = this.state;
    if (!state || !adventureStunts(state)) return null;
    const incident = payload.incident || findStuntIncident(state, payload.episodeId);
    if (!incident || !['witnessed', 'reported'].includes(incident.visibility)) return null;
    const record = stuntRecognitionRecord(ensureState(state));
    if (['delivered', 'suppressed'].includes(incident.barkStatus) || record.deliveredIds.includes(incident.id)) return null;
    if (record.pending.some(p => p.incidentId === incident.id)) return null;
    const witness = (Array.isArray(incident.witnesses) ? incident.witnesses : []).find(w => {
      if (!w || typeof w !== 'object') return false;
      const profile=observerProfile(state, state.entities?.get?.(w.id));
      return completeWitness(w) && profile?.canSpeak && profile.lifeId===w.lifeId;
    });
    if (!witness) return null;
    const title = (Array.isArray(incident.titleIds) ? incident.titleIds : []).map(id => state.story?.titles?.byId?.[id])
      .find(t => t && Array.isArray(t.knownWitnesses) && t.knownWitnesses.includes(witness.identity));
    const rule = title && STUNT_TITLE_RULES.find(r => r.id === title.titleId);
    const lines = (Object.hasOwn(STUNT_SITUATION_LINES, incident.trickId) && STUNT_SITUATION_LINES[incident.trickId])
      || ['That changed the fight.', 'I saw that impact.', 'Keep clear.'];
    // THE WORLD ANSWERS: a variant (own wingman, bolas pair) or the cargo of an Ore Shotgun speaks
    // ahead of the generic title bark.
    const text = stuntSpecificLine(incident) || rule?.bark || lines[witness.role === 'hostile' ? 2 : witness.role === 'patrol' ? 0 : 1];
    const first = !!title || !(Array.isArray(state.story?.titles?.stuntIncidents) ? state.story.titles.stuntIncidents : [])
      .some(i => i && i.id !== incident.id && i.trickId === incident.trickId && i.barkDelivered);
    const queued = { id: `stunt:${incident.id}:${witness.identity}`, incidentId: incident.id, speakerId: witness.id,
      speakerIdentity: witness.identity, speakerLife: witness.lifeId, speakerName: witness.name, factionId: witness.factionId, trickId: incident.trickId,
      title: title?.title || null, titleId: title?.titleId || null, text, first, tick: state.tick,
      eligibleTick: state.tick, expiresTick: state.tick + (first ? 3600 : 720), status: 'queued', encounterId: incident.encounterId };
    if(!record.pending.length)record.safeSince=null;
    record.pending.push(queued);
    record.pending.sort((a,b) => Number(b.first) - Number(a.first) || a.tick - b.tick);
    if (record.pending.length > 8) {
      const dropped = record.pending.pop();
      const old = findStuntIncident(state, dropped.incidentId); if (old) old.barkStatus = 'expired';
    }
    incident.barkStatus = 'queued';
    return queued;
  },

  _queueKnownStunt(entity) {
    const state = this.state;
    if (!adventureStunts(state) || !entity?.alive || entity.id === state.playerId) return;
    const profile = observerProfile(state, entity), player = state.entities?.get?.(state.playerId);
    if (!profile?.canSpeak || !player?.pos || Math.hypot(entity.pos.x-player.pos.x, entity.pos.z-player.pos.z) > profile.range
      || !witnessLineOfSight(state, entity, player.pos, [player.id])) return;
    const record = stuntRecognitionRecord(ensureState(state));
    const encounter = incidentIdentity(state,{}).encounterId ?? entity.data?.encounter?.id ?? entity.data?.encounterId ?? null;
    if (encounter == null) return;
    const speaker = speakerRow(record, profile.identity);
    if (speaker.titleEncounter === encounter || record.pending.some(p => p.speakerIdentity === profile.identity)) return;
    const known = knownStuntTitles(state, entity);
    const title = known.find(t => !speaker.lines.slice(-3).some(l => l && l.titleId === t.titleId));
    if (!title) return;
    const rule = STUNT_TITLE_RULES.find(r => r.id === title.titleId); if (!rule) return;
    if (record.pending.length >= 8) return;
    record.pending.push({ id: `stunt:recognition:${profile.identity}:${encounter}:${title.titleId}`,
      incidentId: title.citations?.[0]?.incidentId, recognition: true, speakerId: entity.id,
      speakerIdentity: profile.identity, speakerLife: profile.lifeId, speakerName: profile.name, factionId: profile.factionId,
      trickId: title.trickId, title: title.title, titleId: title.titleId, text: rule.bark,
      tick: state.tick, eligibleTick: state.tick, expiresTick: state.tick + 720, status: 'queued', encounterId: encounter });
    speaker.titleEncounter = encounter;
    const keys = Object.keys(record.speakers); if (keys.length > 32) delete record.speakers[keys[0]];
  },

  _advanceStuntBarks() {
    const state = this.state; if (!adventureStunts(state)) return;
    const record = stuntRecognitionRecord(ensureState(state)), tick = state.tick || 0;
    record.recentTicks = record.recentTicks.filter(t => tick-t < 3600);
    for (const queued of record.pending.slice()) if (tick > queued.expiresTick) {
      record.pending.splice(record.pending.indexOf(queued), 1);
      const incident = findStuntIncident(state, queued.incidentId); if (incident && !queued.recognition) incident.barkStatus = 'expired';
    }
    if (!record.pending.length || tick < (record.nextTick || 0) || record.recentTicks.length >= 3) return;
    const queued = record.pending[0];
    if (queued.status === 'submitted') {
      if(tick-(queued.submittedTick??tick)<=180)return;
      queued.status='queued';record.safeSince=null;
    }
    const speaker = state.entities?.get?.(queued.speakerId);
    const profile=observerProfile(state,speaker);
    if (!profile || profile.lifeId !== queued.speakerLife) {
      // The speaker reaped or rolled to a new life — this bark can never deliver. Dropping it
      // keeps a dead head from jamming the queue for the whole expiry window.
      record.pending.shift();
      const stale = findStuntIncident(state, queued.incidentId);
      if (stale && !queued.recognition) stale.barkStatus = 'expired';
      return;
    }
    if (!profile.canSpeak) {
      // Transient silence (jammed sensors, shot comms) — rotate to the tail so a live speaker
      // is never stuck behind a hull that may heal.
      if (record.pending.length > 1) { record.pending.shift(); record.pending.push(queued); }
      return;
    }
    const audio = state.settings?.audio || {}, accessibility = state.settings?.accessibility || {};
    const voiceOn = audio.muted !== true && audio.master !== 0 && audio.voice !== 0 && audio.comms !== 0;
    const transcriptOn = accessibility.captions !== false;
    const incident = findStuntIncident(state, queued.incidentId);
    if (!voiceOn && !transcriptOn) {
      queued.status = 'suppressed'; record.pending.shift();
      // A recognition entry's incidentId is the *cited* incident — marking it delivered would
      // suppress that incident's own bark forever. Same guard as the 'expired'/'delivered' paths.
      if (!queued.recognition) record.deliveredIds.push(queued.incidentId);
      if(record.deliveredIds.length>128)record.deliveredIds.shift();
      if (incident && !queued.recognition) { incident.barkStatus = 'suppressed'; incident.barkSuppression = 'suppressed by player setting'; }
      return;
    }
    const player = state.entities?.get?.(state.playerId);
    let danger = tick < (this._stuntDangerUntil || 0) || tick < (this._voiceBusyUntil || 0) || state.onboarding?.active && !state.onboarding?.finished;
    const index = state.entityIndex;
    const projectileScan = index && index.__spacefaceEntityIndexV1 && index.ready === true
      && Array.isArray(index.projectiles) ? index.projectiles : state.entities.values();
    if (player?.pos) for (const e of projectileScan) {
      if (!e.alive || !['bullet','projectile','missile'].includes(e.type) || (e.ownerId ?? e.data?.ownerId) === state.playerId || !e.pos) continue;
      const rx=e.pos.x-player.pos.x, rz=e.pos.z-player.pos.z, vx=(e.vel?.x||0)-(player.vel?.x||0), vz=(e.vel?.z||0)-(player.vel?.z||0);
      const square=vx*vx+vz*vz, t=square?-(rx*vx+rz*vz)/square:-1;
      if (t>=0&&t<=2&&Math.hypot(rx+vx*t,rz+vz*t)<(player.radius||12)+(e.radius||2)) { danger=true;break; }
    }
    if (danger) { record.safeSince = null; return; }
    if (record.safeSince == null) record.safeSince = tick;
    if (tick-record.safeSince < 72 || tick < queued.eligibleTick) return;
    if (!voiceOn && transcriptOn) {
      this._emit('comms:popup', { sender: queued.speakerName, text: queued.text, category: 'ambient', factionId: queued.factionId, mode: 'adventure' });
      this._completeStuntBark(queued, 'transcript');
      return;
    }
    const voice = this.helpers?.voice;
    if (!voice?.say) return;
    queued.status = 'submitted';
    queued.submittedTick=tick;
    if (incident && !queued.recognition) incident.barkStatus = 'submitted';
    if (!voice.say({ channel: 'bark', text: queued.text, kind: 'stuntRecognition', priority: 55, ttl: BARK_VOICE_TTL_S, id: queued.id, factionId: queued.factionId,
      situation: 'stunt-recognition', speakerId: queued.speakerId,
      valid: () => {
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(queued.speakerId) : null;
        if (!e || e.alive === false) return false;
        // speakerLife pins the witness's life: an id reused by a fresh spawn is not the witness.
        if (queued.speakerLife != null) {
          const p = observerProfile(state, e);
          if (!p || p.lifeId !== queued.speakerLife) return false;
        }
        return true;
      } })) {
      queued.status = 'queued'; if (incident && !queued.recognition) incident.barkStatus = 'queued';
    }
  },

  _stuntSurface(payload) {
    // Scan hails share this event. Only the recognition itself may hold the quiet
    // window; a flavor line was leaving safeSince null for the whole proof.
    if (payload?.kind !== 'stuntRecognition') return;
    this._voiceBusyUntil = (this.state?.tick || 0) + Math.ceil((payload.ttl || 1.2)*60);
    const record = stuntRecognitionRecord(ensureState(this.state));
    const queued = record.pending.find(p => p.id === payload.id && p.status === 'submitted');
    if (queued) this._completeStuntBark(queued, 'voice');
  },

  _completeStuntBark(queued, channel) {
    const state = this.state, record = stuntRecognitionRecord(ensureState(state)), tick = state.tick || 0;
    if (!record.pending.includes(queued)) return;
    queued.status = 'delivered'; queued.deliveryTick = tick;
    record.pending.splice(record.pending.indexOf(queued), 1);
    record.lastAt = tick/60; record.nextAt = tick/60+8; record.nextTick = tick+480;
    record.count = (record.count || 0)+1; record.recentTicks.push(tick);
    if (!queued.recognition) record.deliveredIds.push(queued.incidentId);
    if (record.deliveredIds.length > 128) record.deliveredIds.shift();
    const speaker = speakerRow(record, queued.speakerIdentity);
    speaker.titleEncounter = queued.encounterId; speaker.lines.push({ titleId: queued.titleId, text: queued.text, encounterId: queued.encounterId });
    if (speaker.lines.length>3) speaker.lines.shift();
    const incident = findStuntIncident(state, queued.incidentId);
    if (incident && !queued.recognition) { incident.barkDelivered = true; incident.barkStatus = 'delivered'; incident.barkDeliveryTick = tick; incident.barkChannel = channel; }
    const receipt = { entityId: queued.speakerId, factionId: queued.factionId, trickId: queued.trickId, title: queued.title,
      incidentId: queued.incidentId, text: queued.text, t: tick/60, channel };
    if (channel === 'voice') {
      this._emit('barkDirector:voice', { ...receipt, situation: 'stunt-recognition' });
      if (state.settings?.accessibility?.captions !== false) this._emit('comms:popup', { sender: queued.speakerName, text: queued.text, category: 'ambient', _viaVoice: true, mode: 'adventure' });
    }
    this._emit('barkDirector:stuntRecognition', receipt);
  },

  _trackBodyNearMiss(bodyId, source, actorId) {
    const state = this.state;
    if (!state || bodyId == null || actorId !== state.playerId) return false;
    const body = state.entities && state.entities.get && state.entities.get(bodyId);
    if (!body || body.alive === false || !body.pos) return false;
    if (body.type !== 'ship' && body.type !== 'drone' && body.type !== 'payload'
      && body.type !== 'wreck' && body.type !== 'asteroid') return false;
    const existing = this._bodyNearMisses && this._bodyNearMisses.get(bodyId);
    const witnesses = existing ? existing.witnesses : new Map();
    const hitWitnesses = existing ? existing.hitWitnesses : new Set();
    this._bodyNearMisses.set(bodyId, {
      bodyId,
      source,
      expiresTick: (state.tick | 0) + BODY_NEAR_MISS_WINDOW_TICKS,
      witnesses,
      hitWitnesses,
    });
    return true;
  },

  _markBodyNearMissHit(payload) {
    const tracks = this._bodyNearMisses;
    if (!payload || !tracks || !tracks.size) return;
    for (const track of tracks.values()) {
      if (payload.aId === track.bodyId && payload.bId != null) track.hitWitnesses.add(payload.bId);
      else if (payload.bId === track.bodyId && payload.aId != null) track.hitWitnesses.add(payload.aId);
    }
  },

  _advanceBodyNearMisses(state) {
    const tracks = this._bodyNearMisses;
    if (!state || !tracks || !tracks.size) return;
    const tick = state.tick | 0;
    for (const [bodyId, track] of tracks) {
      const body = state.entities && state.entities.get && state.entities.get(bodyId);
      if (!body || body.alive === false || !body.pos || tick >= track.expiresTick) {
        tracks.delete(bodyId);
        continue;
      }
      for (const witness of indexedTypeScan(state, 'shipLike')) {
        if (!isBodyNearMissWitness(witness, state, body.id) || !witness.pos) continue;
        const distance = Math.hypot(witness.pos.x - body.pos.x, witness.pos.z - body.pos.z);
        const contactRadius = (Number(body.radius) || 0) + (Number(witness.radius) || 0);
        let sample = track.witnesses.get(witness.id);
        if (!sample) {
          sample = { lastDistance: distance, minDistance: distance, barkedAt: -Infinity, armed: true };
          track.witnesses.set(witness.id, sample);
        }
        if (distance > BODY_NEAR_MISS_EXIT_WU) {
          if (tick - sample.barkedAt >= BODY_NEAR_MISS_COOLDOWN_TICKS) {
            sample.armed = true;
            sample.minDistance = Infinity;
            track.hitWitnesses.delete(witness.id);
          }
          sample.lastDistance = distance;
          continue;
        }
        if (distance < sample.minDistance) sample.minDistance = distance;
        if (sample.armed
          && distance > sample.lastDistance + 0.01
          && sample.minDistance <= BODY_NEAR_MISS_RADIUS_WU
          && sample.minDistance > contactRadius + 1
          && !track.hitWitnesses.has(witness.id)) {
          this._speakBodyNearMiss(witness, track, sample.minDistance);
          sample.armed = false;
          sample.barkedAt = tick;
        }
        sample.lastDistance = distance;
      }
    }
  },

  _speakBodyNearMiss(witness, track, closestWu) {
    const state = this.state;
    const voice = this.helpers && this.helpers.voice;
    if (!state || !voice || typeof voice.say !== 'function') return false;
    const factionId = factionFor(witness);
    const body = state.entities && state.entities.get && state.entities.get(track.bodyId);
    const text = nearMissBarkText(track.source, body);
    const t = Number(state.simTime) || 0;
    const voiceId = `bodyNearMiss:${track.bodyId}:${witness.id}:${state.tick | 0}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'bodyNearMiss',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation: 'body-near-miss',
      speakerId: witness.id,
      valid: () => speakerStillLive(state, witness.id),
    });
    if (!accepted) return false;
    const receipt = {
      entityId: witness.id,
      bodyId: track.bodyId,
      source: track.source,
      closestWu,
      text,
      factionId,
      voiceId,
      t,
    };
    this._emit('barkDirector:voice', receipt);
    this._emit('barkDirector:bodyNearMiss', receipt);
    return true;
  },

  /** Closest eligible NPC hull inside the live authority radius; ties break on the lower id. */
  _nearestWitness() {
    const state = this.state;
    if (!state) return null;
    const player = (state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null)
      || (state.entities && typeof state.entities === 'object' ? state.entities[state.playerId] : null);
    if (!player || !player.pos) return null;
    let radius = Number(tableSimAuthorityWuFromState(state));
    if (!Number.isFinite(radius) || radius <= 0) radius = HULL_RECOGNITION_FALLBACK_RANGE_WU;
    const limit = radius * radius;
    let best = null;
    let bestDistance = Infinity;
    forEachLivingWorldActor(state, (entity) => {
      if (!eligibleShip(entity, state) || !entity.pos) return;
      const dx = Number(entity.pos.x) - Number(player.pos.x);
      const dz = Number(entity.pos.z) - Number(player.pos.z);
      const distance = dx * dx + dz * dz;
      if (!Number.isFinite(distance) || distance > limit) return;
      if (distance < bestDistance || (distance === bestDistance && best && entity.id < best.id)) {
        best = entity;
        bestDistance = distance;
      }
    });
    return best;
  },

  _enterPostCombatSilence(outcome = null) {
    if (!this.state) return false;
    const own = ensureState(this.state);
    const now = this.state.simTime || 0;
    const until = now + POST_COMBAT_SILENCE_S;
    // A restored Infinity/'Infinity' is truthy — `|| 0` misses it and the silence would re-wedge
    // on every combat outcome instead of healing.
    const prevSilence = Number(own.postCombatSilenceUntil);
    own.postCombatSilenceUntil = Math.max(Number.isFinite(prevSilence) ? prevSilence : 0, until);
    const sectorId = currentSectorId(this.state);
    const ambient = ambientRecord(own, sectorId);
    ambient.quietSince = now;
    ambient.nextAt = Math.max(Number(ambient.nextAt) || -Infinity, until);
    if (this._hostilesStillPressing(outcome && outcome.entityId) > 0) return true;
    this._emit('barkDirector:silence', { sectorId, until, t: now, reason: 'combat:outcome' });
    return true;
  },

  _hostilesStillPressing(exceptId) {
    const state = this.state;
    const player = state && state.entities && state.entities.get(state.playerId);
    if (!player || !player.pos) return 0;
    const team = playerTeam(state);
    const limit = AFTERMATH_CONTACT_WU * AFTERMATH_CONTACT_WU;
    let pressing = 0;
    forEachLivingWorldActor(state, (entity) => {
      if (!entity || entity === player || entity.id === exceptId || entity.alive === false || !entity.pos) return;
      if (!isHostileToPlayer(entity, team, state)) return;
      const dx = Number(entity.pos.x) - Number(player.pos.x);
      const dz = Number(entity.pos.z) - Number(player.pos.z);
      if (!(dx * dx + dz * dz <= limit)) return;
      const ai = (entity.data && entity.data.ai) || {};
      if (isAttackingPlayer(entity, state, String(ai.fsm || ai.state || ai.mode || '').toLowerCase())) pressing++;
    });
    return pressing;
  },

  // A neutral hauler/mining barge drifting inside pass range earns one friendly transponder
  // chirp plus its deep foghorn. A tourist liner uses its own register, not that freighter hail.
  // The Grandee (363) gets her own voice too — a famous ship sounds famous. Once per contact.
  _hailPassingTraffic(entity, state, player) {
    if (!entity || !player || !player.pos || !entity.pos || entity === player) return false;
    if (!eligibleShip(entity, state)) return false;
    const trafficRole = String(entity.data && entity.data.trafficRole || '').toLowerCase();
    const tourist = trafficRole === 'tourist';
    const grandee = !!(entity.data && entity.data.laneGrandee === true);
    if (!tourist && !grandee && !PASS_HAIL_ROLES.has(occupationalRoleOf(entity))) return false;
    if (isHostileToPlayer(entity, PLAYER_TEAM, state)) return false;
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    if (dx * dx + dz * dz > PASS_HAIL_RANGE_SQ) return false;
    // inf-lane-horn: a crew the player just buzzed leaned on its horn; it does not chirp hello.
    const grudgeAt = this._laneHornGrudges instanceof Map ? this._laneHornGrudges.get(entity.id) : undefined;
    const hailNow = Number(state.simTime) || 0;
    if (Number.isFinite(grudgeAt) && hailNow >= grudgeAt && hailNow - grudgeAt < LANE_HORN_GRUDGE_S) return false;
    // The owed thank-you replaces the stock chirp for this one crossing.
    if (this._speakHaulerRescueThanks(entity)) return true;
    if (grandee) return this._speakGrandeeHail(entity);
    if (tourist) return this._speakTouristHail(entity);
    const workRole = occupationalRoleOf(entity);
    if (workRole && REGISTER_HAIL_ROLES.has(workRole)) {
      return this._speakWorkHail(entity, workRole);
    }
    const accepted = this._speak(entity, 'patrol-greeting', 'pass-by');
    if (accepted && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('audio:cue', {
        id: 'world.foghorn',
        position: { x: entity.pos.x, z: entity.pos.z },
        gain: 0.8,
      });
      // The hailing hull answers visibly: banked ships rock their wings.
      this.bus.emit('npc:hailed', { entityId: entity.id, simTime: state.simTime });
    }
    return !!accepted;
  },

  _speakTouristHail(entity) {
    return this._speakRegisterHail(entity, 'tourist', 'tourist-hail', 'touristHail');
  },

  // True when this flee belongs to the memorial sightseer, whether or not the
  // line was accepted. A second Concord flee line must not follow it.
  _speakMemorialTouristScatter(payload) {
    if (!payload || !this.state || !this.state.entities || typeof this.state.entities.get !== 'function') return false;
    const entityId = payload.entityId ?? payload.ownerId ?? payload.shipId ?? payload.id;
    if (entityId == null) return false;
    const entity = this.state.entities.get(entityId);
    if (!entity || !entity.data || entity.data.memorialScatter !== true) return false;
    const role = String(entity.data.trafficRole || entity.data.role || '').toLowerCase();
    if (role !== 'tourist') return false;
    const ai = entity.data.ai || {};
    if (String(ai.fsm || ai.state || '').toLowerCase() !== 'flee') return false;
    this._speakEventLine(
      entity,
      'memorial-scatter',
      'ai:flee',
      (_factionId, index) => MEMORIAL_TOURIST_SCATTER[(index >>> 0) % MEMORIAL_TOURIST_SCATTER.length],
      payload,
    );
    return true;
  },

  // 363 — the Grandee hails a passing pilot in her own register, once per contact.
  _speakGrandeeHail(entity) {
    return this._speakRegisterHail(entity, 'grandee', 'grandee-hail', 'grandeeHail');
  },

  // A working hull hails in its own work register, once per contact. Same foghorn
  // and wing-rock answer as the freighter chirp — the voice is the new part. A
  // hull with a pilot personality answers in the temperament's register instead:
  // the voice is the tell that this hull drives differently on purpose.
  _speakWorkHail(entity, role) {
    const kind = entity && entity.data && entity.data.pilotPersonality;
    if (kind) {
      const accepted = this._speakTemperamentHail(entity, kind);
      if (accepted) return true;
    }
    const accepted = this._speakRegisterHail(entity, role, `${role}-hail`, `${role}Hail`);
    if (accepted && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('audio:cue', {
        id: 'world.foghorn',
        position: { x: entity.pos.x, z: entity.pos.z },
        gain: 0.8,
      });
      // npc:hailed already went out from _speakRegisterHail — a second emit fired every
      // wing-rock and receipt trigger twice per pass.
    }
    return !!accepted;
  },

  // The temperament register itself: one hail line in the pilot personality's own
  // voice, same foghorn contract as the role hails (once per contact, TTL-bounded).
  _speakTemperamentHail(entity, kind) {
    const state = this.state;
    if (!state || !entity || entity.alive === false) return false;
    const own = ensureState(state);
    const entityId = String(entity.id);
    const rec = entityRecordFor(own, entityId, entity);
    const situation = `${kind}-hail`;
    if (rec.said[situation]) return false;
    if (this._isSuppressed(entity, 'patrol-greeting', rec)) return false;
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'pilot-personality-hail', entityId);
    const picked = pilotPersonalityHailFor(kind, index);
    if (!picked) return false;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    const voiceId = `barkDirector:${entityId}:${situation}`;
    const accepted = voice.say({
      channel: 'bark',
      text: picked.text,
      kind: 'barkDirector',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId: factionFor(entity),
      register: picked.register,
      situation,
      speakerId: entity.id,
      valid: () => {
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(entity.id) : null;
        return e === entity && e.occupantGeneration === entity.occupantGeneration && e.alive !== false;
      },
    });
    if (!accepted) return false;
    noteBarkText(own, factionFor(entity), situation, picked.text);
    rec.said[situation] = true;
    rec.lastSituation = situation;
    return true;
  },

  _speakRegisterHail(entity, register, situation, salt) {
    const state = this.state;
    if (!state || !entity) return false;
    if (entity.alive === false) return false;
    const own = ensureState(state);
    const entityId = String(entity.id);
    const rec = entityRecordFor(own, entityId, entity);
    if (rec.said[situation]) return false;
    if (this._isSuppressed(entity, 'patrol-greeting', rec)) return false;
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, salt, entityId);
    const factionId = factionFor(entity);
    let picked = trafficRoleHail(register, index);
    if (picked && picked.register === register && picked.text
      && barkRecentRing(own, `${factionId}|${situation}`).includes(picked.text)) {
      const retry = trafficRoleHail(register, index + 1);
      if (retry && retry.register === register && !barkRecentRing(own, `${factionId}|${situation}`).includes(retry.text)) picked = retry;
    }
    if (!picked || picked.register !== register) return false;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    const voiceId = `barkDirector:${entityId}:${situation}`;
    const accepted = voice.say({
      channel: 'bark',
      text: picked.text,
      kind: 'barkDirector',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: picked.register,
      situation,
      speakerId: entity.id,
      valid: () => {
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(entity.id) : null;
        return !!e && e.alive !== false;
      },
    });
    if (!accepted) return false;
    this._commitAmbientSlot(entity, 'patrol-greeting', rec);
    noteBarkText(own, factionId, situation, picked.text);
    const now = state.simTime || 0;
    rec.said[situation] = true;
    rec.lastSituation = situation;
    rec.lastSpokenAt = now;
    rec.history.push({ situation, reason: 'pass-by', t: now, text: picked.text, register });
    if (rec.history.length > 8) rec.history.shift();
    this._emit('barkDirector:voice', {
      entityId: entity.id, situation, reason: 'pass-by',
      text: picked.text, factionId, register, voiceId, t: now,
    });
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('npc:hailed', { entityId: entity.id, simTime: now, register });
    }
    return true;
  },

  _markNoticeKey(bagName, key) {
    if (!key) return false;
    if (!this[bagName]) this[bagName] = new Set();
    const bag = this[bagName];
    if (bag.has(key)) return false;
    bag.add(key);
    // Session-scoped dedupe follows the file's own bounded-ledger law (lawStepSaid → 64) —
    // keys only guard re-emission within the ambient window, so FIFO eviction is safe.
    while (bag.size > 64) bag.delete(bag.values().next().value);
    return true;
  },

  _speakSpillNotice(payload) {
    const state = this.state;
    if (!state || !payload) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const key = spillNoticeKey(payload);
    if (!key) return null;
    const now = Number(state.simTime) || 0;
    const own = ensureState(state);
    const ambient = ambientRecord(own, currentSectorId(state));
    const window = ambientWindow(ambient, now, payload.t);
    if (!window.ok) return null;
    if (this._spillNoticeKeys && this._spillNoticeKeys.has(key)) return null;
    const hull = noticingHullForSpill(state, payload, (e) => speakerRecentlySpoke(own, e, now));
    if (!hull) return null;
    const text = spillNoticeBarkText(state.meta && state.meta.seed, hull.id);
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const factionId = factionFor(hull);
    const voiceId = `barkDirector:${hull.id}:spill-notice`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'spillNotice',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation: 'spill-notice',
      speakerId: hull.id,
      valid: () => speakerStillLive(state, hull.id),
      register: 'spill-notice',
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_spillNoticeKeys', key)) return null;
    noteAmbientBark(ambient, now, window.gap, hull.id);
    const receipt = {
      entityId: hull.id, text, noticeKey: key, t: now, gap: window.gap, register: 'spill-notice', factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /** THE WORLD ANSWERS C5 — the dragged hauler's crew says what it feels, once per (well, hull). */
  _speakHaulerRegroup(payload) {
    const state = this.state;
    if (!state || !payload || payload.haulerId == null) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const hauler = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.haulerId)
      : null;
    if (!hauler || hauler.alive === false || hauler.id === state.playerId) return null;
    const key = `${payload.wellId ?? ''}|${payload.haulerId}`;
    if (this._haulerRegroupKeys && this._haulerRegroupKeys.has(key)) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const escorted = Array.isArray(payload.escortIds) && payload.escortIds.length > 0;
    const text = escorted ? HAULER_REGROUP_LINES.escorted : HAULER_REGROUP_LINES.alone;
    const factionId = factionFor(hauler);
    const voiceId = `barkDirector:${hauler.id}:well-drag`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'haulerRegroup',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: 'hauler',
      situation: 'hauler-regroup',
      speakerId: hauler.id,
      valid: () => speakerStillLive(state, hauler.id),
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_haulerRegroupKeys', key)) return null;
    const now = Number(state.simTime) || 0;
    const receipt = { entityId: hauler.id, text, dragKey: key, t: now, register: 'hauler', factionId, voiceId };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /**
   * inf-lane-horn — traffic saw the player buzz a civilian (`traffic:nearMiss`). The horn always
   * sounds at the hull, in its class and at its escalation step. A first pass that nearly scraped
   * paint, and every repeat, also gets the crew's line (one line per hull per step, a sector gap
   * between crews). A third pass inside a station's traffic shell brings dock control onto the
   * band, naming the player's hull, once per station per watch. Traffic already rate-limits the
   * pass itself; this only shapes the voice. Nothing here touches heat, standing or hostility.
   */
  _answerLaneHorn(payload) {
    const state = this.state;
    if (!state || !payload || payload.entityId == null) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const hull = entityAt(state, payload.entityId);
    if (!hull || hull.alive === false || hull.id === state.playerId || !finitePos(hull.pos)) return null;
    const now = Number(state.simTime) || 0;
    const step = clampLaneHornStep(payload.step);
    const receipt = { entityId: hull.id, step, horn: null, text: null, dockText: null, t: now };
    const horn = payload.horn && typeof payload.horn.id === 'string' ? payload.horn : null;
    if (horn && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('audio:cue', {
        id: horn.id,
        position: { x: hull.pos.x, z: hull.pos.z },
        gain: Number.isFinite(horn.gain) ? horn.gain : 0.8,
        rate: Number.isFinite(horn.rate) ? horn.rate : 1,
      });
      receipt.horn = horn.id;
    }
    // A buzzed crew does not follow its horn with the friendly pass-by chirp.
    if (!(this._laneHornGrudges instanceof Map)) this._laneHornGrudges = new Map();
    this._laneHornGrudges.set(hull.id, now);
    while (this._laneHornGrudges.size > 64) this._laneHornGrudges.delete(this._laneHornGrudges.keys().next().value);

    const voice = this.helpers && this.helpers.voice;
    const own = ensureState(state);
    const register = laneHornRegisterFor(payload.role);
    const crewMaySpeak = (step >= 2 || payload.scrape === true) && register
      && !(Number.isFinite(this._laneHornBarkAt) && now >= this._laneHornBarkAt
        && now - this._laneHornBarkAt < LANE_HORN_BARK_GAP_S);
    if (crewMaySpeak && voice && typeof voice.say === 'function') {
      const index = Number.isFinite(Number(payload.lineIndex)) ? Number(payload.lineIndex) : hull.id;
      const text = laneHornBarkFor(register, step, index);
      const factionId = factionFor(hull);
      const voiceId = `barkDirector:${hull.id}:lane-horn`;
      const accepted = text && voice.say({
        channel: 'bark',
        text,
        kind: 'laneHorn',
        ttl: VOICE_TTL_S,
        id: voiceId,
        factionId,
        register: 'lane-horn',
        situation: 'lane-horn',
        speakerId: hull.id,
        valid: () => speakerStillLive(state, hull.id),
      });
      if (accepted) {
        this._laneHornBarkAt = now;
        noteSpeakerSpoke(own, hull, 'lane-horn', now, text);
        receipt.text = text;
        this._emit('barkDirector:voice', {
          entityId: hull.id, situation: 'lane-horn', reason: 'traffic:nearMiss', text,
          factionId, voiceId, register: 'lane-horn', step, t: now,
        });
      }
    }

    // Repeated recklessness inside a station's shell becomes the station's business.
    const stationId = payload.stationEntityId;
    if (step >= LANE_HORN_MAX_STEP && stationId != null && voice && typeof voice.say === 'function') {
      if (!(this._laneHornDockAt instanceof Map)) this._laneHornDockAt = new Map();
      const last = this._laneHornDockAt.get(stationId);
      const cooled = !Number.isFinite(last) || now < last || now - last >= LANE_HORN_DOCK_GAP_S;
      const station = cooled ? entityAt(state, stationId) : null;
      if (station && station.alive !== false && station.type === 'station') {
        const identity = activeHullIdentity(state);
        const seed = state.meta && state.meta.seed;
        const pick = hash32(seed == null ? 0 : seed, 'laneHornDock', String(stationId), Math.floor(now));
        const dockText = laneHornDockControlLine(pick, identity && identity.name);
        const factionId = factionFor(station);
        const voiceId = `barkDirector:dock:${stationId}:lane-horn`;
        const accepted = voice.say({
          channel: 'bark',
          text: dockText,
          kind: 'laneHornDock',
          ttl: VOICE_TTL_S,
          id: voiceId,
          factionId,
          register: 'dock_control',
          situation: 'lane-horn-dock',
          speakerId: station.id,
        });
        if (accepted) {
          this._laneHornDockAt.set(stationId, now);
          receipt.dockText = dockText;
          this._emit('barkDirector:voice', {
            entityId: station.id, situation: 'lane-horn-dock', reason: 'traffic:nearMiss',
            text: dockText, factionId, voiceId, register: 'dock_control', t: now,
          });
        }
      }
    }
    return receipt;
  },

  /**
   * THE WORLD REMEMBERS (U-E) — on `dock:docked`, when the station's faction weighs the Record at
   * -4 or worse, dock control's greeting is a cold one naming the loudest untold grievance; at +4
   * or better, a warm one naming the loudest untold praise. Silent on a game with no Record, a
   * neutral standing, or nothing untold. The deed is marked told only once the line was accepted.
   */
  _speakDockDeed(payload) {
    const state = this.state;
    if (!state || !payload || !payload.stationId || !peekDeedRecord(state)) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    let station = null;
    let sectorId = null;
    for (const sector of SECTORS) {
      const found = (sector.stations || []).find((st) => st && st.id === payload.stationId);
      if (found) { station = found; sectorId = sector.id; break; }
    }
    const factionId = station && station.factionId;
    if (!factionId) return null;
    const standing = standingWith(state, factionId);
    const tone = standing <= -4 ? 'cold' : standing >= 4 ? 'warm' : null;
    if (!tone) return null;
    const axis = LAWFUL_STATION_FACTIONS.has(factionId) ? 'law' : 'street';
    const kinds = Object.keys(DEED_KINDS).filter((k) => (tone === 'cold' ? DEED_KINDS[k][axis] < 0 : DEED_KINDS[k][axis] > 0));
    const seed = state.meta && state.meta.seed;
    const deed = pickDeedToTell(state, { speakerFactionId: factionId, sectorId, seed, kinds });
    if (!deed || deed.told > 0) return null;
    const deedText = deedLine(deed, { voice: tone === 'cold' ? 'grievance' : 'praise' });
    const index = hash32(seed == null ? 0 : seed, 'dockDeed', payload.stationId, deed.id);
    const text = dockDeedBarkFor(tone, index, {
      deed: deedText,
      place: station.name,
      faction: FACTION_SHORT_BY_ID.get(factionId),
    });
    if (!text) return null;
    const voiceId = `barkDirector:dock:${payload.stationId}:deed`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'dockDeed',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: 'dock_control',
      situation: 'dock-deed',
      event: `dock-deed:${payload.stationId}:${deed.id}`,
    });
    if (!accepted) return null;
    markTold(state, deed.id, { by: `dock:${payload.stationId}` });
    const receipt = {
      situation: 'dock-deed', text, deedId: deed.id, tone, stationId: payload.stationId,
      t: Number(state.simTime) || 0, register: 'dock_control', factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /**
   * inf-station-pa (CH-63) — the station's desk calls its own routine. The side-event director
   * runs the berth's day (`station:sideEvent`: a hauler on final, a patrol out of the bay, a drone
   * on the plating...) and the renderer draws it; the station itself never spoke. One line per
   * side event the pilot is close enough to see, in the house desk register (Dock control for a
   * lawful house, Yardmaster otherwise — the ore-flood split), at most one per station per
   * STATION_PA_COOLDOWN_S so a working berth sounds busy, not chattering. Silent when docked, when
   * the station is gone or out of earshot, or when that desk has no line for the kind.
   */
  _speakStationPa(payload) {
    const state = this.state;
    if (!state || !payload || payload.stationId == null || !payload.kind) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const station = entityAt(state, payload.stationId);
    if (!station || station.alive === false || station.type !== 'station' || !finitePos(station.pos)) return null;
    const player = entityAt(state, state.playerId);
    if (!player || player.alive === false || !finitePos(player.pos)) return null;
    if (Math.hypot(station.pos.x - player.pos.x, station.pos.z - player.pos.z) > STATION_PA_EARSHOT_WU) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const now = Number(state.simTime) || 0;
    const stationKey = String(station.id);
    if (!this._stationPaAt) this._stationPaAt = new Map();
    const last = this._stationPaAt.get(stationKey);
    // A reload can rewind the sim clock: a stamp from the future is stale, never a gag.
    if (Number.isFinite(last) && now >= last && now - last < STATION_PA_COOLDOWN_S) return null;
    const factionId = factionFor(station);
    const meta = FACTION_META.find((f) => f && f.id === factionId) || null;
    const register = meta && meta.personality === 'lawful' ? 'dock_control' : 'yardmaster';
    const seed = state.meta && state.meta.seed;
    const eventKey = String(payload.eventId ?? `${stationKey}|${payload.kind}|${now}`);
    if (this._stationPaKeys && this._stationPaKeys.has(eventKey)) return null;
    const text = stationPaBarkFor(register, String(payload.kind),
      hash32(seed == null ? 0 : seed, 'stationPa', eventKey));
    if (!text) return null;
    const voiceId = `barkDirector:${station.id}:station-pa`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'stationPa',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation: 'station-pa',
      speakerId: station.id,
      register,
      valid: () => speakerStillLive(state, station.id),
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_stationPaKeys', eventKey)) return null;
    this._stationPaAt.set(stationKey, now);
    while (this._stationPaAt.size > 32) this._stationPaAt.delete(this._stationPaAt.keys().next().value);
    const receipt = {
      entityId: station.id, situation: 'station-pa', kind: String(payload.kind), text,
      eventId: payload.eventId ?? null, t: now, register, factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /**
   * THE WORLD ANSWERS C8 — a rock the player broke dumped real ore on the lane (`economy:oreFlood`).
   * ONE bark per body: the nearest working civilian hull that has not just spoken, else the local
   * station desk. The chart and the board already carry the rest, so there is no follow-up line.
   */
  _speakOreFlood(payload) {
    const state = this.state;
    if (!state || !payload) return null;
    if (state.mode && state.mode !== 'flight') return null;
    if (payload.byPlayer !== true || !(Number(payload.yieldU) >= ORE_FLOOD_BARK_MIN_U)) return null;
    if (payload.bodyId == null) return null;
    const sectorId = payload.sectorId || null;
    const here = currentSectorId(state);
    if (sectorId && here !== 'unknown' && sectorId !== here) return null;
    const key = `${sectorId ?? ''}|${payload.bodyId}`;
    if (this._oreFloodKeys && this._oreFloodKeys.has(key)) return null;
    const at = finitePos({ x: Number(payload.x), z: Number(payload.z) });
    if (!at) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;

    const own = ensureState(state);
    const now = Number(state.simTime) || 0;
    const hull = nearestEntityWhere(state, at, ORE_FLOOD_SPEAKER_RADIUS_WU,
      (entity) => isWorkingOreHull(entity) && !speakerRecentlySpoke(own, entity, now));
    let speaker = hull;
    let register = 'working';
    if (!speaker) {
      speaker = nearestEntityWhere(state, at, ORE_FLOOD_STATION_RADIUS_WU, (entity) => entity.type === 'station');
      if (!speaker) return null;
      const meta = FACTION_META.find((f) => f && f.id === factionFor(speaker)) || null;
      register = meta && meta.personality === 'lawful' ? 'dock_control' : 'yardmaster';
    }
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'oreFlood', String(payload.bodyId));
    const oreName = CARGO_NAME_BY_ID.get(payload.commodityId);
    const text = pickFreshLine(index, (i) => oreFloodBarkFor(register, i, oreName),
      (candidate) => lineSpokenWithin(barkDirectorRuntime(state), candidate, now));
    const factionId = factionFor(speaker);
    const voiceId = `barkDirector:${speaker.id}:ore-flood`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'oreFlood',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      situation: 'ore-flood',
      speakerId: speaker.id,
      valid: () => speakerStillLive(state, speaker.id),
      register,
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_oreFloodKeys', key)) return null;
    if (hull) noteSpeakerSpoke(own, hull, 'ore-flood', now, text);
    const receipt = {
      entityId: speaker.id, situation: 'ore-flood', text, floodKey: key, t: now, register, factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /**
   * THE WORLD ANSWERS C10 — a tumbling heavy's point defence is raking its own battle line
   * (`combat:tumbleRake`). One hull on the raked line says so, once per (raking hull, receipt tick)
   * — the receipt itself fires once per tumble. Silent when the raking hull is the player's or a
   * wingman's (the player's own guns need no radio call) or when the player is out of earshot.
   */
  _speakTumbleRake(payload) {
    const state = this.state;
    if (!state || !payload || payload.hullId == null) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const hull = entityAt(state, payload.hullId);
    if (!hull || !hull.pos || isPlayerSideHull(state, hull)) return null;
    const player = entityAt(state, state.playerId);
    if (!player || !finitePos(player.pos)) return null;
    if (Math.hypot(hull.pos.x - player.pos.x, hull.pos.z - player.pos.z) > TUMBLE_RAKE_BARK_RANGE) return null;
    const key = `${payload.hullId}|${Number(payload.tick) || 0}`;
    if (this._tumbleRakeKeys && this._tumbleRakeKeys.has(key)) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;

    const own = ensureState(state);
    const now = Number(state.simTime) || 0;
    const victims = Array.isArray(payload.victims) ? payload.victims : [];
    let speaker = null;
    for (const id of victims) {
      const victim = entityAt(state, id);
      if (!victim || victim.alive === false || victim.type !== 'ship' || victim.id === hull.id) continue;
      if (isPlayerSideHull(state, victim) || speakerRecentlySpoke(own, victim, now)) continue;
      speaker = victim;
      break;
    }
    if (!speaker) return null;
    const seed = state.meta && state.meta.seed;
    const text = pickFreshLine(hash32(seed == null ? 0 : seed, 'tumbleRake', key),
      (i) => tumbleRakeBarkFor(i),
      (candidate) => lineSpokenWithin(barkDirectorRuntime(state), candidate, now));
    if (!text) return null;
    const factionId = factionFor(speaker);
    const voiceId = `barkDirector:${speaker.id}:tumble-rake`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'tumbleRake',
      ttl: VOICE_TTL_S,
      id: voiceId,
      situation: 'tumble-rake',
      speakerId: speaker.id,
      valid: () => speakerStillLive(state, speaker.id),
      factionId,
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_tumbleRakeKeys', key)) return null;
    noteSpeakerSpoke(own, speaker, 'tumble-rake', now, text);
    const receipt = {
      entityId: speaker.id, situation: 'tumble-rake', text, rakeKey: key, rakerId: hull.id, t: now, factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  // ── A failing hull confesses before it is a distress mission ────────────────────────────────
  // The same drive-down seam the yard dispatch (npcJobsRuntime INF-WF01) and surrender recovery
  // already read. The hull itself tells the band what just happened — once per drive-down
  // episode, inside combat-radio reach, in its own faction register. Ephemeral: the throttle
  // lives in this owner's runtime, never on the hull, and a repaired-then-broken drive may
  // honestly confess again.
  ADRIFT_CONFESSION_MIN_GAP_S: 45,

  _adriftDriveStillDown(state, entityId) {
    const runtime = state && state.combat && state.combat.entities
      ? state.combat.entities[String(entityId)]
      : null;
    const drive = runtime && runtime.subsystems ? runtime.subsystems.subsystem_drive : null;
    return !!(drive && (drive.destroyed === true || drive.effectiveDisabled === true));
  },

  _adriftConfessionEligible(state, hull) {
    if (!hull || hull.alive === false || hull.type !== 'ship') return false;
    if (isPlayerSideHull(state, hull)) return false;
    const data = hull.data || {};
    const ai = data.ai || {};
    // Authored narrative combatants keep their authored contract (shovePanic's exemption shape).
    if (data.isBoss === true || data.encounterBoss === true || data.missionBoss === true
      || data.aceMemory || data.missionTag || data.missionId
      || ai.isBoss === true || ai.fanatic === true || ai.ace === true
      || ai.moraleImmune === true) return false;
    // Morale owns a crew already breaking off; law owns the patrol voice.
    if (ai.pirateDisengaged === true || ai.fsm === 'flee' || ai.fsm === 'surrender') return false;
    if (data.trafficRole === 'patrol') return false;
    return true;
  },

  _adriftSectorPlace(state) {
    const sectorId = state.world && state.world.currentSectorId;
    const sector = SECTORS.find((row) => row && row.id === sectorId);
    return (sector && sector.name) || 'the drift';
  },

  _speakAdriftConfession(payload) {
    const state = this.state;
    if (!state || !payload || payload.subsystemId !== 'subsystem_drive') return null;
    if (state.mode && state.mode !== 'flight') return null;
    if (payload.targetId == null || payload.targetId === state.playerId) return null;
    const hull = entityAt(state, payload.targetId);
    if (!this._adriftConfessionEligible(state, hull)) return null;
    const player = entityAt(state, state.playerId);
    if (!player || !player.pos || !hull.pos) return null;
    if (Math.hypot(hull.pos.x - player.pos.x, hull.pos.z - player.pos.z)
      > tableSimAuthorityWuFromState(state)) return null;
    const now = Number(state.simTime) || 0;
    // One voice per episode: the transition event fires once per flip, and the gap buckets
    // rapid repair-flip churn so the band never machine-guns the same mayday.
    const last = this._adriftConfessionAt && this._adriftConfessionAt.get(hull.id);
    if (Number.isFinite(last) && now - last < this.ADRIFT_CONFESSION_MIN_GAP_S) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const seed = state.meta && state.meta.seed;
    const text = adriftConfessionBarkFor(hash32(seed == null ? 0 : seed, hull.id, 'adrift-confession'),
      this._adriftSectorPlace(state));
    if (!text) return null;
    const factionId = factionFor(hull);
    const voiceId = `barkDirector:${hull.id}:adrift-confession`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'adriftConfession',
      ttl: VOICE_TTL_S,
      id: voiceId,
      // The floor may free seconds later: a dead hull or a re-welded drive owes nobody a stale
      // confession — the line drops unspoken instead of lying about the state it named.
      valid: () => speakerStillLive(state, hull.id) && this._adriftDriveStillDown(state, hull.id),
      factionId,
      situation: 'adrift-confession',
      speakerId: hull.id,
    });
    if (!accepted) return null;
    if (!this._adriftConfessionAt) this._adriftConfessionAt = new Map();
    this._adriftConfessionAt.set(hull.id, now);
    if (this._adriftConfessionAt.size > 48) {
      // Bounded residency: drop the oldest stamps, never grow with every hull ever hit.
      const oldest = this._adriftConfessionAt.keys().next().value;
      this._adriftConfessionAt.delete(oldest);
    }
    noteSpeakerSpoke(ensureState(state), hull, 'adrift-confession', now, text);
    const receipt = {
      entityId: hull.id, situation: 'adrift-confession', text,
      attackerId: payload.attackerId != null ? payload.attackerId : null,
      dependencyDisabled: payload.dependencyDisabled === true,
      t: now, factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  /**
   * THE RICOCHET GETS NOTICED — a hull died of momentum the player authored (`combat:thrownWreck`,
   * from deedRecord's impact-link verdict). One surviving wingmate of the dead hull says so, once
   * per victim: "it was still moving when it hit." Silent when nobody of the victim's side is
   * left in earshot — the rocks keep the secret.
   */
  _speakThrownWreck(payload) {
    const state = this.state;
    if (!state || !payload || payload.victimId == null) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const player = entityAt(state, state.playerId);
    if (!player || !finitePos(player.pos)) return null;
    const own = ensureState(state);
    const now = Number(state.simTime) || 0;
    const dead = entityAt(state, payload.victimId);
    const team = dead && dead.team != null ? dead.team : null;
    const faction = dead && dead.factionId ? dead.factionId : null;
    // A surviving wingmate speaks — same team or faction, on glass, in earshot.
    let speaker = null;
    for (const entity of state.entities.values()) {
      if (!entity || entity.alive === false || entity.type !== 'ship') continue;
      if (isPlayerSideHull(state, entity)) continue;
      if (team != null ? entity.team !== team : (!faction || entity.factionId !== faction)) continue;
      if (!entity.pos || !finitePos(entity.pos)) continue;
      if (Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z) > THROWN_WRECK_BARK_RANGE) continue;
      if (!hullOnGlass(state, entity) || speakerRecentlySpoke(own, entity, now)) continue;
      speaker = entity;
      break;
    }
    if (!speaker) return null;
    const key = `${payload.victimId}`;
    if (this._thrownWreckKeys && this._thrownWreckKeys.has(key)) return null;
    const seed = state.meta && state.meta.seed;
    const text = thrownWreckBarkFor(hash32(seed == null ? 0 : seed, 'thrownWreck', key));
    if (!text) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const factionId = factionFor(speaker);
    const voiceId = `barkDirector:${speaker.id}:thrown-wreck`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'thrownWreck',
      ttl: VOICE_TTL_S,
      id: voiceId,
      situation: 'thrown-wreck',
      speakerId: speaker.id,
      valid: () => speakerStillLive(state, speaker.id),
      factionId,
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_thrownWreckKeys', key)) return null;
    noteSpeakerSpoke(own, speaker, 'thrown-wreck', now, text);
    const receipt = {
      entityId: speaker.id, situation: 'thrown-wreck', text, victimId: payload.victimId,
      cause: payload.cause || null, t: now, factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  _speakEmptyLoad(payload) {
    const state = this.state;
    if (!state || !payload) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const key = emptyLoadKey(payload);
    if (!key) return null;
    const hauler = haulerForEmptyLoad(state, payload);
    if (!hauler || !hullOnGlass(state, hauler)) return null;
    const now = Number(state.simTime) || 0;
    const own = ensureState(state);
    const ambient = ambientRecord(own, payload.sectorId || currentSectorId(state));
    const window = ambientWindow(ambient, now, payload.simTime);
    if (!window.ok) return null;
    if (this._emptyLoadKeys && this._emptyLoadKeys.has(key)) return null;
    const seed = state.meta && state.meta.seed;
    const index = hash32(seed == null ? 0 : seed, 'emptyLoad', key);
    const picked = trafficRoleHail('hauler', index);
    if (!picked || picked.register !== 'hauler') return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const factionId = factionFor(hauler);
    const voiceId = `barkDirector:${hauler.id}:hauler-empty`;
    const accepted = voice.say({
      channel: 'bark',
      text: picked.text,
      kind: 'emptyLoad',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: picked.register,
      situation: 'empty-load',
      speakerId: hauler.id,
      valid: () => speakerStillLive(state, hauler.id),
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_emptyLoadKeys', key)) return null;
    noteAmbientBark(ambient, now, window.gap, hauler.id);
    const receipt = {
      entityId: hauler.id, text: picked.text, loadKey: key, t: now, gap: window.gap,
      register: 'hauler', factionId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  _speakRichSeamHelp(payload) {
    const state = this.state;
    if (!state || !payload) return null;
    if (state.mode && state.mode !== 'flight') return null;
    if (!playerIsRichSeamHelp(state, payload)) return null;
    const minerId = payload.targetId != null ? payload.targetId : payload.reservedById;
    const miner = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(minerId)
      : null;
    if (!miner || miner.alive === false || miner.id === state.playerId) return null;
    const key = String(payload.reservationId || payload.opportunityId || payload.requestId || minerId);
    if (this._richSeamHelpKeys && this._richSeamHelpKeys.has(key)) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const text = richSeamHelpHailText();
    const factionId = factionFor(miner);
    const voiceId = `barkDirector:${miner.id}:rich-seam-help`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'richSeamHelp',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: 'miner',
      to: state.playerId,
      situation: 'rich-seam-help',
      speakerId: miner.id,
      valid: () => speakerStillLive(state, miner.id),
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_richSeamHelpKeys', key)) return null;
    const now = Number(state.simTime) || 0;
    const receipt = {
      entityId: miner.id, text, t: now, factionId, register: 'miner', to: state.playerId, voiceId,
    };
    this._emit('barkDirector:voice', receipt);
    return receipt;
  },

  // WORLD-43 — a miner that works a seam out says so and moves to the next rock. The move is
  // npcJobsRuntime's `npcjobs:minerRelocated` receipt; this observer gives it the miner-register
  // line. Same ambient-gap contract as the empty-load and spill notices: the relocation must be
  // fresh inside the current gap, one line per miner per worked-out field, and the gap clock
  // advances so the next depletion speaks in turn instead of on top.
  _speakMinerSeamWorkedOut(payload) {
    const state = this.state;
    if (!state || !payload) return null;
    if (state.mode && state.mode !== 'flight') return null;
    const key = minerSeamWorkedOutKey(payload);
    if (!key) return null;
    if (this._minerSeamWorkedOutKeys && this._minerSeamWorkedOutKeys.has(key)) return null;
    const miner = minerForSeamWorkedOut(state, payload);
    if (!miner || miner.alive === false || miner.id === state.playerId) return null;
    const now = Number(state.simTime) || 0;
    const own = ensureState(state);
    const ambient = ambientRecord(own, payload.sectorId || currentSectorId(state));
    const window = ambientWindow(ambient, now, payload.simTime);
    if (!window.ok) return null;
    const seed = state.meta && state.meta.seed;
    const text = minerSeamWorkedOutBarkFor(hash32(seed == null ? 0 : seed, 'minerSeamWorkedOut', key));
    if (!text) return null;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return null;
    const factionId = factionFor(miner);
    const fromField = payload.fromFieldId != null ? String(payload.fromFieldId) : 'seam';
    const voiceId = `barkDirector:${miner.id}:seam-worked-out:${fromField}`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'minerSeamWorkedOut',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: 'miner',
      situation: 'miner-seam',
      speakerId: miner.id,
      valid: () => speakerStillLive(state, miner.id),
    });
    if (!accepted) return null;
    if (!this._markNoticeKey('_minerSeamWorkedOutKeys', key)) return null;
    noteAmbientBark(ambient, now, window.gap, miner.id);
    const spoken = {
      entityId: miner.id, text, relocationKey: key, t: now, gap: window.gap,
      register: 'miner', factionId, voiceId,
      fromFieldId: payload.fromFieldId != null ? String(payload.fromFieldId) : null,
      toFieldId: payload.toFieldId != null ? String(payload.toFieldId) : null,
    };
    this._emit('barkDirector:voice', spoken);
    return spoken;
  },

  // WORLD-46 — the telegraph is the only moment the prey is still a live raid target
  // we can name. A later clear strips the stamps before this observer may see the kill.
  _noteLiveHaulerRaid(payload) {
    if (!this.state || !payload || payload.raiderId == null || payload.targetId == null) return;
    const hauler = entityAt(this.state, payload.targetId);
    if (!isLaneHauler(hauler)) return;
    if (!this._liveHaulerRaids) this._liveHaulerRaids = new Map();
    this._liveHaulerRaids.set(String(payload.raiderId), {
      raidId: payload.raidId || null,
      haulerId: hauler.id,
    });
    if (this._liveHaulerRaids.size > 16) {
      const oldest = this._liveHaulerRaids.keys().next().value;
      this._liveHaulerRaids.delete(oldest);
    }
  },

  // Any ending other than the raiders dying drops the owed thanks. A destroyed
  // raider keeps the note until the kill receipt says whether the player did it.
  _forgetLiveHaulerRaid(payload) {
    if (!payload || payload.raiderId == null || !this._liveHaulerRaids) return;
    if (payload.reason === 'raider_destroyed') return;
    this._liveHaulerRaids.delete(String(payload.raiderId));
  },

  _stampHaulerRescueFromKill(payload) {
    const state = this.state;
    if (!state || !payload || payload.id == null) return null;
    const raiderId = String(payload.id);
    const byPlayer = payload.killerId != null && payload.killerId === state.playerId;
    const noted = this._liveHaulerRaids && this._liveHaulerRaids.get(raiderId);
    if (this._liveHaulerRaids) this._liveHaulerRaids.delete(raiderId);
    if (!byPlayer) return null;
    const hauler = liveLaneHauler(state, payload.id)
      || (noted ? entityAt(state, noted.haulerId) : null);
    if (!isLaneHauler(hauler)) return null;
    const key = haulerRescueKey(hauler);
    if (!key) return null;
    const debt = rememberHaulerRescue(state, {
      haulerKey: key,
      name: haulerDisplayName(hauler) || 'Hauler',
      factionId: factionFor(hauler),
      t: Number(state.simTime) || 0,
    });
    if (debt) this.noteBarkWake();
    return debt;
  },

  /** The next crossing, once. The stock pass-by chirp does not also fire. */
  _speakHaulerRescueThanks(entity) {
    const state = this.state;
    if (!state || !entity || entity.alive === false || entity.id === state.playerId) return false;
    if (!isLaneHauler(entity)) return false;
    const key = haulerRescueKey(entity);
    if (!key || !unreadHaulerRescue(state, key)) return false;
    const voice = this.helpers && this.helpers.voice;
    if (!voice || typeof voice.say !== 'function') return false;
    const seed = state.meta && state.meta.seed;
    const text = haulerRescueThanksText(
      hash32(seed == null ? 0 : seed, 'haulerRescue', key),
      haulerDisplayName(entity),
    );
    if (!text) return false;
    const factionId = factionFor(entity);
    const voiceId = `barkDirector:${entity.id}:hauler-rescue`;
    const accepted = voice.say({
      channel: 'bark',
      text,
      kind: 'haulerRescue',
      ttl: VOICE_TTL_S,
      id: voiceId,
      factionId,
      register: 'hauler',
      situation: 'hauler-rescue',
      speakerId: entity.id,
      valid: () => speakerStillLive(state, entity.id),
    });
    if (!accepted) return false;
    const now = Number(state.simTime) || 0;
    markHaulerRescueThanked(state, key, now);
    const own = ensureState(state);
    const entityId = String(entity.id);
    const rec = entityRecordFor(own, entityId, entity);
    rec.said['patrol-greeting'] = true;
    rec.lastSituation = 'hauler-rescue';
    rec.lastSpokenAt = now;
    rec.history.push({
      situation: 'hauler-rescue', reason: 'raid-cleared', t: now, text, register: 'hauler',
    });
    if (rec.history.length > 8) rec.history.shift();
    this._emit('barkDirector:voice', {
      entityId: entity.id,
      situation: 'hauler-rescue',
      reason: 'raid-cleared',
      text,
      factionId,
      register: 'hauler',
      voiceId,
      t: now,
    });
    return true;
  },

  _isSuppressed(entity, situation, rec) {
    const state = this.state;
    const own = ensureState(state);
    const now = state.simTime || 0;
    let until = 0;
    if (FLAVOR_SITUATIONS.has(situation)) {
      const silence = Number(own.postCombatSilenceUntil);
      until = Number.isFinite(silence) ? silence : 0;
    }
    if (until > now) {
      rememberSuppressed(own, entity, situation, now, until, 'post-combat-silence');
      return true;
    }
    if (situation !== 'patrol-greeting' && situation !== 'scan') return false;

    const sectorId = currentSectorId(state);
    const ambient = ambientRecord(own, sectorId);
    // Scans serialize per sector like hails — the lattice takes notice one hull at a time
    // instead of every lawful hull keying the mic on the same first think tick.
    const gate = situation === 'scan' ? ambient.scanNextAt : ambient.nextAt;
    if (Number(gate) > now) {
      rememberSuppressed(own, entity, situation, now, gate, 'ambient-decay');
      return true;
    }
    const gap = situation === 'scan' ? SCAN_AMBIENT_GAP_S : ambientGap(ambient, now);
    // The last speaker waits out a double gap before answering again — an open channel rotates
    // to a different hull instead of one ship greeting every lull.
    if (situation === 'patrol-greeting' && ambient.lastEntityId === (entity && entity.id)
      && now - (Number(ambient.lastAt) || 0) < gap * 2) {
      rememberSuppressed(own, entity, situation, now, (Number(ambient.lastAt) || 0) + gap * 2, 'speaker-rotation');
      return true;
    }
    // The gate stamps on acceptance, not on the attempt — a refused say did not take the
    // channel, so it must not close it either (the same contract said[] keeps).
    return false;
  },

  // Runs only after the arbiter accepted the line: the sector slot is spent by a delivered
  // bark, never by a suppressed or refused one.
  _commitAmbientSlot(entity, situation, rec) {
    if (situation !== 'patrol-greeting' && situation !== 'scan') return;
    const state = this.state;
    const own = ensureState(state);
    const now = state.simTime || 0;
    const ambient = ambientRecord(own, currentSectorId(state));
    const gap = situation === 'scan' ? SCAN_AMBIENT_GAP_S : ambientGap(ambient, now);
    ambient.lastAt = now;
    ambient.lastEntityId = entity && entity.id;
    ambient.lastGap = gap;
    if (situation === 'scan') ambient.scanNextAt = now + gap;
    else ambient.nextAt = now + gap;
    rec.ambientGap = gap;
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  // A dying hull keys open once: the victim's faction register delivers one authored last
  // transmission — then the channel dies with it. The dead can't pass eligibleShip (alive gate),
  // so the same checks are re-run minus it: ship/drone type, not the player, not player-team,
  // and no authored mute. Relevance mirrors the think loop: speak when the kill was a player
  // threat, was authored by the player, or happened inside the authority radius the player can
  // hear — far-side NPC attrition stays silent instead of queueing unheard radio spam.
  _speakVictimDistress(payload, eventKey = null) {
    const state = this.state;
    if (!state || !payload || payload.id == null && payload.entityId == null) return false;
    if (state.mode && state.mode !== 'flight') return false;
    if (payload.type !== 'ship' && payload.type !== 'drone') return false;
    const id = payload.id != null ? payload.id : payload.entityId;
    if (id === state.playerId) return false;
    let entity = entityFromState(state, id);
    if (entity) {
      if (entity.team === PLAYER_TEAM) return false;
      const data = entity.data || {};
      if (data.barkDirectorSuppressed || (data.ai && data.ai.barkDirectorSuppressed)) return false;
    }
    const player = state.entities && state.entities.get && state.entities.get(state.playerId);
    const pos = payload.pos || (entity && entity.pos);
    const near = !!(player && player.pos && pos
      && ((pos.x - player.pos.x) ** 2 + (pos.z - player.pos.z) ** 2)
        <= tableSimAuthorityWuFromState(state) ** 2);
    if (payload.targetHostileToPlayer !== true && payload.killerId !== state.playerId
      && !(entity && isHostileToPlayer(entity, playerTeam(state), state)) && !near) {
      return false;
    }
    if (!entity) {
      // Victim already reaped — speak anyway when the payload still names a faction.
      if (typeof payload.factionId !== 'string' || !payload.factionId) return false;
      entity = { id, factionId: payload.factionId };
    }
    return this._speak(entity, 'distress', 'entity:killed', payload,
      eventKey ? { event: eventKey } : null);
  },

  /**
   * PQ-148.03 — one bark + ledger citation when a named pod spills, is jettisoned, or drops on kill.
   * Player jettison of their own hold is a null reaction (no self-bounty).
   */
  _speakCargoSpill(payload, eventName, eventKey = null) {
    const state = this.state;
    if (!state || !payload) return null;

    const resolved = resolveNamedCargoIncident(state, payload, eventName);
    if (!resolved || !resolved.ownerName) return null;

    const reaction = resolved.reaction;
    if (!reaction || !Object.hasOwn(CARGO_OWNER_REACTIONS, reaction)) return null;

    const own = ensureState(state);
    const now = Number(state.simTime) || 0;
    const record = cargoSpillRecord(own);
    const key = `${resolved.ownerId}|${reaction}|${state.tick || 0}`;
    if (record.lastKey === key) return null;
    // NOTICE-01: once per event. One custody incident can re-announce — a respill on the same
    // custodyId, a per-line dump on one manifest, the kill that spilled the cargo — so the owner
    // + reaction + incident speaks a single time; later repeats fold into the toast card's count
    // at the lane instead of opening new lines here. The tick fallback preserves the old
    // same-tick dedupe for events that carry no incident identity (a raw player jettison).
    const carrierTag = payload.carrierId ?? payload.id ?? payload.entityId ?? null;
    const incident = payload.custodyId != null
      ? `custody:${payload.custodyId}`
      : carrierTag != null
        ? `carrier:${carrierTag}|${payload.manifestId || ''}`
        : `tick:${state.tick || 0}`;
    const incidentKey = `${resolved.ownerId}|${reaction}|${incident}`;
    if (!Array.isArray(record.seen)) record.seen = [];
    if (record.seen.includes(incidentKey)) return null;

    const barkText = resolved.claimantName
      ? cargoSpillBarkText(resolved.claimantName, reaction) : CARGO_RECOVERY_NOTICE[reaction].text;
    const ledgerText = resolved.claimantName
      ? cargoSpillLedgerText(resolved.claimantName, reaction) : CARGO_RECOVERY_NOTICE[reaction].text;
    const barkKey = CARGO_OWNER_REACTIONS[reaction].barkKey;
    const voice = this.helpers && this.helpers.voice;
    let accepted = true;
    let voiceId = null;
    if (voice && typeof voice.say === 'function') {
      voiceId = `cargoSpill:${resolved.ownerId}:${reaction}:${now}`;
      accepted = voice.say({
        channel: 'bark',
        text: barkText,
        kind: 'cargoSpill',
        ttl: VOICE_TTL_S,
        id: voiceId,
        factionId: resolved.factionId,
        situation: barkKey,
        register: 'cargo_recovery',
        ...(eventKey ? { event: eventKey } : {}),
      });
    }
    if (!accepted) return null;

    record.lastKey = key;
    record.lastAt = now;
    record.lastOwnerId = resolved.ownerId;
    record.seen.push(incidentKey);
    // Bounded: the receipt cache only needs the recent window of incidents — one raid's pods
    // plus their re-announcements never approach the cap before newer events evict them.
    while (record.seen.length > 32) record.seen.shift();
    record.count = Math.min(Number.MAX_SAFE_INTEGER, (Number(record.count) || 0) + 1);

    const receipt = {
      entityId: resolved.ownerId,
      situation: barkKey,
      reason: eventName,
      text: barkText,
      ledgerText,
      factionId: resolved.factionId,
      t: now,
      ownerId: resolved.ownerId,
      ownerName: resolved.ownerName,
      reaction,
      ...(voiceId ? { voiceId } : {}),
      originId: resolved.originId,
      destinationId: resolved.destinationId,
    };
    this._emit('barkDirector:voice', receipt);
    this._emit('comms:log', {
      from: resolved.claimantName || CARGO_RECOVERY_SENDER.text,
      text: ledgerText,
      kind: 'cargo',
      reaction,
      ownerId: resolved.ownerId,
      ownerName: resolved.ownerName,
    });
    return receipt;
  },

  // SF-157 — the listener freight:raiderEscaped was authored for. The moment a raider clears
  // its escape leash the theft is named on the comms ribbon: what was taken, who took it, and
  // the last bearing the thief was seen on. Bounded by design — the payload hands over no live
  // position and this line publishes none; the raider's own hull is the only trail. A live
  // raider also names its own take in the getaway register first.
  _speakRaiderEscape(payload) {
    const state = this.state;
    if (!state || !payload) return false;
    const custodyId = payload.custodyId != null ? String(payload.custodyId) : '';
    const qty = Math.max(0, Math.round(Number(payload.qty) || 0));
    if (!custodyId || qty <= 0) return false;
    const own = ensureState(state);
    if (!own.raiderEscapesSaid || typeof own.raiderEscapesSaid !== 'object' || Array.isArray(own.raiderEscapesSaid)) {
      own.raiderEscapesSaid = Object.create(null);
    } else if (Object.getPrototypeOf(own.raiderEscapesSaid) !== null) {
      own.raiderEscapesSaid = Object.assign(Object.create(null), own.raiderEscapesSaid);
    }
    // A corrupt truthy-primitive or array row would mute this custody id forever — only a real
    // record dedupes; a dead value is overwritten below.
    const saidRow = own.raiderEscapesSaid[custodyId];
    if (saidRow && typeof saidRow === 'object' && !Array.isArray(saidRow)) return false;

    const raider = entityFromState(state, payload.raiderId);
    if (raider && raider.alive !== false) {
      this._speakEventLine(raider, 'freight-escape', 'freight:raiderEscaped',
        (_f, i) => freightRaiderEscapeBarkFor(i), payload);
    }

    const factionId = payload.raiderFactionId || (raider && factionFor(raider)) || null;
    const factionShort = factionId && FACTION_SHORT_BY_ID.get(factionId);
    // Same spoken-name law as haulerDisplayName: raw ids, snake_case and digit runs stay off.
    const raiderName = raider && raider.data
      && (speakableNameOrNull(raider.data.displayName, raider.id)
        || speakableNameOrNull(raider.data.name, raider.id)) || null;
    const who = raiderName || (factionShort ? `a ${factionShort} raider` : 'a raider');
    // An unknown commodity is "cargo", never its raw id.
    const what = CARGO_NAME_BY_ID.get(payload.commodityId) || 'cargo';
    // "Last seen headed" names the last observed velocity; when the velocity receipt is
    // missing, the bearing to its authored escape point is the same bounded clue.
    const vel = payload.lastObservedVel;
    let bearing = vel ? playerBearingName(vel.x, vel.z) : '';
    if (!bearing && payload.escapeTarget && payload.lastObservedPos) {
      bearing = playerBearingName(
        payload.escapeTarget.x - payload.lastObservedPos.x,
        payload.escapeTarget.z - payload.lastObservedPos.z,
      );
    }

    own.raiderEscapesSaid[custodyId] = { t: Number(state.simTime) || 0 };
    const saidKeys = Object.keys(own.raiderEscapesSaid);
    if (saidKeys.length > 64) {
      let oldest = null;
      let oldestT = Infinity;
      for (const key of saidKeys) {
        const t = Number(own.raiderEscapesSaid[key] && own.raiderEscapesSaid[key].t);
        if (Number.isFinite(t) && t < oldestT) { oldestT = t; oldest = key; }
      }
      if (oldest == null) oldest = saidKeys[0]; // every row's .t corrupt → still evict one
      delete own.raiderEscapesSaid[oldest];
    }

    this._emit('comms:log', {
      from: 'Local traffic',
      text: raiderTheftLine(who, qty, what, bearing),
      kind: 'cargo',
      custodyId,
      raiderId: payload.raiderId != null ? payload.raiderId : null,
    });
    return true;
  },

  destroy() {
    this._orchardEncounter?.destroy();
    this._orchardEncounter = null;
    if (this.bus && typeof this.bus.off === 'function') {
      if (this._onEntitySpawnedBark) this.bus.off('entity:spawned', this._onEntitySpawnedBark);
      if (this._onFlee) this.bus.off('ai:flee', this._onFlee);
      if (this._onReinforcement) this.bus.off('ai:reinforcementScheduled', this._onReinforcement);
      if (this._onCombatOutcome) this.bus.off('combat:outcome', this._onCombatOutcome);
      if (this._onAttackTelegraph) {
        this.bus.off('ai:telegraph', this._onAttackTelegraph);
        this.bus.off('encounter:telegraph', this._onAttackTelegraph);
      }
      if (this._onHullHistory) this.bus.off('ship:livingHullChanged', this._onHullHistory);
      if (this._onStuntSurface) this.bus.off('voice:surface', this._onStuntSurface);
      if (this._onStuntLoad) this.bus.off('save:loaded', this._onStuntLoad);
      if (this._onStuntDamage) this.bus.off('combat:damage', this._onStuntDamage);
      if (this._onStuntTrick) this.bus.off('story:stuntIncidentUpdated', this._onStuntTrick);
      if (this._onStuntTrick) this.bus.off('story:stuntIncidentRecorded', this._onStuntTrick);
      if (this._onCargoSpilled) this.bus.off('freight:cargoSpilled', this._onCargoSpilled);
      if (this._onRaiderEscaped) this.bus.off('freight:raiderEscaped', this._onRaiderEscaped);
      if (this._onCargoJettisoned) this.bus.off('cargo:jettisoned', this._onCargoJettisoned);
      if (this._onCargoKilled) this.bus.off('entity:killed', this._onCargoKilled);
      if (this._onVictimKilled) this.bus.off('entity:killed', this._onVictimKilled);
      if (this._onLawDispatchStarted) this.bus.off('law:dispatchStarted', this._onLawDispatchStarted);
      if (this._onLawWarrantPosted) this.bus.off('law:wantedWarrantPosted', this._onLawWarrantPosted);
      if (this._onLawCheckpointPosted) this.bus.off('law:wantedCheckpointPosted', this._onLawCheckpointPosted);
      if (this._onRivalCut) this.bus.off('wreckEcology:scavenged', this._onRivalCut);
      if (this._onRivalPressured) this.bus.off('wreckEcology:rivalPressured', this._onRivalPressured);
      if (this._onRivalDeparted) this.bus.off('wreckEcology:departed', this._onRivalDeparted);
      if (this._onVultureArrived) this.bus.off('vultures:dispatch', this._onVultureArrived);
      if (this._onVultureRace) this.bus.off('vultures:race', this._onVultureRace);
      if (this._onVultureDeparted) this.bus.off('vultures:departed', this._onVultureDeparted);
      if (this._onGratitudeParcel) this.bus.off('gratitude:parcel', this._onGratitudeParcel);
      if (this._onLawReportReceipt) this.bus.off('law:reportIncidentReceipt', this._onLawReportReceipt);
      if (this._onPatrolIntervened) this.bus.off('encounter:patrolIntervened', this._onPatrolIntervened);
      if (this._onHarasserDisengaged) this.bus.off('harasser:disengaged', this._onHarasserDisengaged);
      if (this._onBountyCooled) this.bus.off('bounty:cooled', this._onBountyCooled);
      if (this._onCustodyAcknowledged) this.bus.off('law:custodyAcknowledged', this._onCustodyAcknowledged);
      if (this._onLawFineAssessed) this.bus.off('law:fineAssessed', this._onLawFineAssessed);
      if (this._onLawSanctuaryWithdrawal) this.bus.off('law:sanctuaryWithdrawal', this._onLawSanctuaryWithdrawal);
      if (this._onLawResponseDeferred) this.bus.off('law:responseDeferred', this._onLawResponseDeferred);
      if (this._onLawResponse) this.bus.off('law:response', this._onLawResponse);
      if (this._onLawIncidentResolved) this.bus.off('law:incidentResolved', this._onLawIncidentResolved);
      if (this._onLawWarrantReleased) this.bus.off('law:wantedWarrantReleased', this._onLawWarrantReleased);
      if (this._onLawDistressRaised) this.bus.off('law:distressRaised', this._onLawDistressRaised);
      if (this._onCounterHintSpawn) this.bus.off('entity:spawned', this._onCounterHintSpawn);
      if (this._onFulfillmentProvoked) this.bus.off('factionPresence:fulfillmentProvoked', this._onFulfillmentProvoked);
      if (this._onAdministrativeRouting) this.bus.off('factionPresence:administrativeRouting', this._onAdministrativeRouting);
      if (this._onHeatWantedCrossed) this.bus.off('heat:changed', this._onHeatWantedCrossed);
      if (this._onBodyReleased) this.bus.off('tether:released', this._onBodyReleased);
      if (this._onNpcCounterplay) this.bus.off('massline:npcCounterplay', this._onNpcCounterplay);
      if (this._onHarasserDepartureRecord) this.bus.off('harasser:disengaged', this._onHarasserDepartureRecord);
      if (this._onBodyShoved) this.bus.off(HITSTUN_IMPULSE_EVENT, this._onBodyShoved);
      if (this._onBodyImpact) this.bus.off('physics:impact', this._onBodyImpact);
      if (this._onSpillNoticed) this.bus.off('traffic:spillNoticed', this._onSpillNoticed);
      if (this._onLoadEmpty) this.bus.off('npcjobs:loadEmpty', this._onLoadEmpty);
      if (this._onRichSeamHelp) this.bus.off('traffic:richSeamHelpReserved', this._onRichSeamHelp);
      if (this._onMinerRelocated) this.bus.off('npcjobs:minerRelocated', this._onMinerRelocated);
      if (this._onHaulerRaidTelegraph) this.bus.off('encounter:ambientPredationTelegraph', this._onHaulerRaidTelegraph);
      if (this._onHaulerRaidCleared) this.bus.off('encounter:ambientPredationCleared', this._onHaulerRaidCleared);
      if (this._onHaulerRaidKill) this.bus.off('entity:killed', this._onHaulerRaidKill);
      if (this._onHaulerRegroup) this.bus.off('traffic:haulerRegroup', this._onHaulerRegroup);
      if (this._onLaneHorn) this.bus.off('traffic:nearMiss', this._onLaneHorn);
      if (this._onOreFlood) this.bus.off('economy:oreFlood', this._onOreFlood);
      if (this._onStationSideEvent) this.bus.off('station:sideEvent', this._onStationSideEvent);
      if (this._onTumbleRake) this.bus.off('combat:tumbleRake', this._onTumbleRake);
      if (this._onDriveDown) this.bus.off('combat:subsystemDisabled', this._onDriveDown);
      if (this._onDockDeed) this.bus.off('dock:docked', this._onDockDeed);
    }
    this._onEntitySpawnedBark = null;
    this._onFlee = null;
    this._onReinforcement = null;
    this._onCombatOutcome = null;
    this._onAttackTelegraph = null;
    this._onHullHistory = null;
    this._onStuntTrick = null;
    this._onStuntSurface = null;
    this._onStuntLoad = null;
    this._onStuntDamage = null;
    this._onRaiderEscaped = null;
    this._onNpcCounterplay = null;
    this._onHarasserDepartureRecord = null;
    this._onCargoSpilled = null;
    this._onCargoJettisoned = null;
    this._onCargoKilled = null;
    this._onVictimKilled = null;
    this._onLawDispatchStarted = null;
    this._onLawWarrantPosted = null;
    this._onLawCheckpointPosted = null;
    this._onLawReportReceipt = null;
    this._onPatrolIntervened = null;
    this._onHarasserDisengaged = null;
    this._onHeatWantedCrossed = null;
    this._onBountyCooled = null;
    this._onCustodyAcknowledged = null;
    this._onLawFineAssessed = null;
    this._onLawSanctuaryWithdrawal = null;
    this._onLawResponseDeferred = null;
    this._onLawResponse = null;
    this._onLawIncidentResolved = null;
    this._onRivalCut = null;
    this._onRivalPressured = null;
    this._onRivalDeparted = null;
    this._onVultureArrived = null;
    this._onVultureRace = null;
    this._onVultureDeparted = null;
    this._onGratitudeParcel = null;
    this._onLawWarrantReleased = null;
    this._onLawDistressRaised = null;
    this._onCounterHintSpawn = null;
    this._onFulfillmentProvoked = null;
    this._onAdministrativeRouting = null;
    this._onBodyReleased = null;
    this._onBodyShoved = null;
    this._onBodyImpact = null;
    this._onSpillNoticed = null;
    this._onLoadEmpty = null;
    this._onRichSeamHelp = null;
    this._onMinerRelocated = null;
    this._onHaulerRaidTelegraph = null;
    this._onHaulerRaidCleared = null;
    this._onHaulerRaidKill = null;
    this._onHaulerRegroup = null;
    this._onLaneHorn = null;
    this._laneHornBarkAt = null;
    this._laneHornDockAt = null;
    this._laneHornGrudges = null;
    this._onOreFlood = null;
    this._onTumbleRake = null;
    this._onThrownWreck = null;
    this._onDockDeed = null;
    this._onDriveDown = null;
    this._onStationSideEvent = null;
    this._stationPaKeys = null;
    this._stationPaAt = null;
    this._oreFloodKeys = null;
    this._tumbleRakeKeys = null;
    this._thrownWreckKeys = null;
    this._adriftConfessionAt = null;
    this._haulerRegroupKeys = null;
    this._spillNoticeKeys = null;
    this._emptyLoadKeys = null;
    this._richSeamHelpKeys = null;
    this._minerSeamWorkedOutKeys = null;
    if (this._liveHaulerRaids) this._liveHaulerRaids.clear();
    this._liveHaulerRaids = null;
    if (this._bodyNearMisses) this._bodyNearMisses.clear();
    this._bodyNearMisses = null;
    this._barkQuiet = null;
    this._barkWakeSeq = 0;
    if (this.state) publishBarkDirectorQuiet(this.state, false);
  },
};

function liveTrophyFromState(state) {
  if (!state) return null;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const trophy = trophyFromFittings(
    player && player.data && player.data.fittings,
    state.claims && state.claims.legendaryHeads,
  );
  if (!trophy) return null;
  if (!trophy.aceName) {
    const ace = aceById(trophy.aceId);
    trophy.aceName = ace && ace.name || trophy.aceId || 'an ace';
  }
  return trophy;
}

export function classifyBarkSituation(entity, state) {
  if (!eligibleShip(entity, state)) return null;
  const data = entity.data || {};
  const ai = data.ai || {};
  // A stamped situation (combat.js stamps the faction grammar's primaryBark at spawn; doctrines
  // and scripts stamp theirs) is the hull's voice for its quiet moments. It must LOSE to what
  // is live — distress, flee, reinforcement, demand, warn, attack — or a faction hull is locked
  // to one line for life and its mayday never plays. It is resolved below, after those.
  const explicit = normalizeSituation(ai.barkSituation || data.barkSituation || data.radioSituation);

  const fsm = String(ai.fsm || ai.state || ai.mode || '').toLowerCase();
  // A crippled hull calls for help instead of barking its flee — the distress corpus is written
  // as live maydays, and the death-only emit left that fiction on the floor. `said` dedupes:
  // a hull that pleaded and then dies does not transmit twice.
  if (hullCrippled(entity)
    && (FLEE_FSMS.has(fsm) || ai.forceFlee === true || entity.flags?.disabled === true || data.disabled === true)) {
    return 'distress';
  }
  if (FLEE_FSMS.has(fsm) || ai.forceFlee === true) return 'flee';
  if (ai.requestingReinforcement || ai.reinforcing || data.reinforcements) return 'reinforce';
  // Demand: explicit AI flags OR faction contact grammar demand types that open with a tithe/cargo ask.
  if (ai.demandCargo || data.demandCargo || data.pirateDemand) return 'demand-cargo';
  const grammar = contactGrammarFor(factionFor(entity));
  if (grammar && grammar.demandType === 'tithe'
    && (WARN_FSMS.has(fsm) || SCAN_FSMS.has(fsm) || ai.openingContact || data.openingContact)) {
    return 'demand-cargo';
  }
  if (WARN_FSMS.has(fsm) || ai.warning || data.zoneWarning || data.customsWarning) return 'warn';
  if (isAttackingPlayer(entity, state, fsm)) return 'attack';
  // The stamp speaks once nothing live outranks it — but only from a hull on scope: a stamped
  // 'scan' 5,000 WU off must not reopen the hail gate isScanningPlayer closes.
  if (explicit && barkHailRange(entity, state) !== 'out') return explicit;
  if (explicit) return undefined;
  // Concord grammar: first contact is paperwork (scan), not a taunt.
  if (isScanningPlayer(entity, state, fsm)) return 'scan';
  if (ai.taunting || data.taunt) return 'taunt';
  // First passive contact: faction primary bark situation (Quiet terse scan, Reach demand, etc.).
  if (grammar && (ai.openingContact || data.openingContact || ai.firstContact)) {
    return normalizeSituation(grammar.primaryBark) || grammar.primaryBark;
  }
  return null;
}

function freshState() {
  return {
    entities: Object.create(null),
    postCombatSilenceUntil: 0,
    ambientBySector: Object.create(null),
    suppressed: [],
    recentLines: Object.create(null),
    hullRecognition: freshHullRecognition(),
    stuntRecognition: freshStuntRecognition(),
    cargoSpill: freshCargoSpill(),
  };
}

function freshCargoSpill() {
  return { lastKey: null, lastAt: 0, lastOwnerId: null, count: 0, seen: [] };
}

function cargoSpillRecord(own) {
  if (!own.cargoSpill || typeof own.cargoSpill !== 'object') {
    own.cargoSpill = freshCargoSpill();
  }
  return own.cargoSpill;
}

function entityFromState(state, id) {
  if (id == null || !state) return null;
  if (state.entities && typeof state.entities.get === 'function') {
    return state.entities.get(id) || null;
  }
  return null;
}

/** A name the radio may say: never the owner's raw id, a snake_case key or a digit run. */
function speakableNameOrNull(raw, ownerId) {
  const s = typeof raw === 'string' ? raw.trim() : (typeof raw === 'number' ? String(raw) : '');
  if (!s || s.length > 48) return null;
  if (ownerId != null && s === String(ownerId)) return null;
  if (/[_:]/.test(s) || /\d{3,}/.test(s) || !/[A-Za-z]/.test(s)) return null;
  return s;
}

/** A wreck's own label describes the object, not the person or organization making a claim. */
function speakableClaimantName(name, ownerId, ownerEntity) {
  const d = ownerEntity && ownerEntity.data || {};
  const stamped = speakableNameOrNull(name, ownerId);
  if (ownerEntity && ownerEntity.type === 'wreck') {
    const labels = [d.displayName, d.name, d.label, d.scanLabel, ownerEntity.name];
    if (stamped && !labels.some((label) => typeof label === 'string'
      && label.trim().toLowerCase() === stamped.toLowerCase())) return stamped;
    return null;
  }
  return stamped
    || speakableNameOrNull(d.displayName, ownerId)
    || speakableNameOrNull(d.trafficLabel, ownerId)
    || speakableNameOrNull(d.callsign, ownerId)
    || null;
}

function namedPodIdentity(entity) {
  if (!entity) return null;
  const identity = cargoIdentityOf(entity) || cargoIdentityOf(entity.data);
  if (!identity || !identity.ownerName) return null;
  return identity;
}

function resolveNamedCargoIncident(state, payload, eventName) {
  const playerId = state.playerId;
  if (eventName === 'entity:killed'
    && (playerId == null || payload.killerId == null || String(payload.killerId) !== String(playerId))) return null;
  const cause = cargoSpillCauseOf(eventName, payload);
  let identity = cargoIdentityOf(payload)
    || identityFromManifest(payload.manifest || payload, {
      ownerId: payload.ownerId,
      ownerName: payload.ownerName,
      originId: payload.originId,
      destinationId: payload.destinationId,
      playerId,
      cause,
      role: payload.role,
      isCivilian: payload.isCivilian,
    });

  if (eventName === 'cargo:jettisoned' && (!identity || identity.ownerId == null)) {
    identity = identityFromManifest({
      ownerId: payload.ownerId != null ? payload.ownerId : playerId,
      ownerName: payload.ownerName || null,
      originId: payload.originId,
      destinationId: payload.destinationId,
    }, { playerId, cause });
  }

  if ((!identity || !identity.ownerName) && eventName === 'entity:killed') {
    const victim = entityFromState(state, payload.id != null ? payload.id : payload.entityId);
    const manifest = victim && victim.data && victim.data.cargoManifest;
    identity = namedPodIdentity(victim)
      || identityFromManifest(manifest || {}, {
        ownerId: (manifest && manifest.ownerId) || (victim && victim.id),
        ownerName: (manifest && manifest.ownerName)
          || (victim && victim.data && (victim.data.displayName || victim.data.name)),
        playerId,
        cause,
        role: (manifest && manifest.role) || 'civilian',
        isCivilian: true,
      });
    if (!identity || !identity.ownerName) {
      const list = indexedTypeScan(state, 'payloads');
      for (let i = 0; i < list.length; i++) {
        const pod = namedPodIdentity(list[i]);
        if (pod && (list[i].data && list[i].data.sourceVictimId === (victim && victim.id))) {
          identity = pod;
          break;
        }
      }
    }
  }

  if ((!identity || !identity.ownerName) && eventName === 'freight:cargoSpilled') {
    const carrier = entityFromState(state, payload.carrierId);
    const manifest = (carrier && carrier.data && carrier.data.cargoManifest) || payload.manifest;
    identity = identityFromManifest(manifest || {}, {
      ownerId: payload.ownerId || (manifest && manifest.ownerId) || (carrier && carrier.id),
      ownerName: payload.ownerName
        || (manifest && manifest.ownerName)
        || (carrier && carrier.data && (carrier.data.displayName || carrier.data.name)),
      originId: payload.originId,
      destinationId: payload.destinationId,
      playerId,
      cause,
      role: (manifest && manifest.role) || payload.role || 'civilian',
      isCivilian: true,
    });
    if (!identity || !identity.ownerName) {
      const list = indexedTypeScan(state, 'payloads');
      for (let i = 0; i < list.length; i++) {
        const pod = namedPodIdentity(list[i]);
        if (!pod) continue;
        const data = list[i].data || {};
        const freight = data.freightCustodyPod;
        if ((freight && freight.custodyId === payload.custodyId)
          || data.sourceVictimId === payload.carrierId
          || String(pod.ownerId) === String(payload.ownerId || (carrier && carrier.id))) {
          identity = pod;
          break;
        }
      }
    }
  }

  if (!identity || !identity.ownerName) return null;

  const ownerId = identity.ownerId;
  const reaction = identity.reaction || reactionForSpill({
    ownerId,
    playerId,
    legality: payload.legality || identity.legality,
    cause,
    role: payload.role || identity.role,
    isCivilian: payload.isCivilian,
  });
  // A spill seam that names its attacker bills the player only when the player was the
  // attacker: an NPC hit or a panic dump (attackerId null) is not the player's restitution.
  if ((reaction === 'restitution' || reaction === 'bounty')
    && eventName === 'freight:cargoSpilled' && Object.hasOwn(payload, 'attackerId')
    && (payload.attackerId == null || String(payload.attackerId) !== String(playerId))) {
    return null;
  }
  // Cargo identities stringify entity ids; live entity maps commonly use numeric keys.
  const numericOwnerId = typeof ownerId === 'string' && /^(0|[1-9]\d*)$/.test(ownerId)
    ? Number(ownerId) : null;
  const ownerEntity = entityFromState(state, ownerId)
    || (Number.isSafeInteger(numericOwnerId) ? entityFromState(state, numericOwnerId) : null);
  const ownerName = identity.ownerName;
  const claimantName = speakableClaimantName(ownerName, ownerId, ownerEntity);
  return {
    ownerId,
    ownerName,
    claimantName,
    originId: identity.originId || null,
    destinationId: identity.destinationId || null,
    reaction,
    factionId: (ownerEntity && (ownerEntity.factionId || (ownerEntity.data && ownerEntity.data.factionId)))
      || 'faction_free',
  };
}

// Law barks hail on an open channel — responders and warrant hunters speak regardless of how
// far their hull is from the player's. Only the wanted-crossing scan picks a nearby voice,
// and even that is generous: the law announcing itself is not a whisper.
const LAW_BARK_RADIUS_WU = 2400;

function nearestEntityWhere(state, pos, radiusWu, predicate) {
  const anchor = pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
  if (!state || !anchor || typeof predicate !== 'function') return null;
  const limitSq = Math.max(0, Number(radiusWu) || 0) ** 2;
  let best = null;
  let bestD2 = limitSq;
  forEachLivingWorldActor(state, (entity) => {
    if (!entity || entity.alive === false || !entity.pos) return;
    if (entity.id === state.playerId) return;
    const dx = entity.pos.x - anchor.x;
    const dz = entity.pos.z - anchor.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > bestD2 || (d2 === bestD2 && best && String(entity.id) >= String(best.id))) return;
    if (!predicate(entity)) return;
    bestD2 = d2;
    best = entity;
  });
  return best;
}

// Light local predicates — barkDirector observes law state; it does not import the law owner.
// CIVILIAN_VOICE_ROLES mirrors the proven civilian-role list in combat/stuntContracts.js.
const CIVILIAN_VOICE_ROLES = Object.freeze(['hauler', 'courier', 'miner', 'trader', 'civilian', 'fleeing_trader']);

function isLawfulVoice(entity) {
  const data = entity && entity.data || {};
  const ai = data.ai || {};
  return ai.lawful === true || ai.motive === 'wanted_warrant' || ai.securityTargetId != null;
}

function isCivilianVoice(entity) {
  if (!entity || entity.type !== 'ship') return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  const role = String(data.trafficRole || data.role || ai.role || ai.archetype || '').toLowerCase();
  return entity.team === 2 || ai.spawnContext === 'convoy_civilian'
    || CIVILIAN_VOICE_ROLES.some((word) => role.includes(word));
}

function isBodyNearMissWitness(entity, state, bodyId) {
  if (!entity || entity.alive === false || entity.id === bodyId || entity.id === state.playerId) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  return entity.team === 2 || ai.lawful === true || data.trafficRole === 'patrol' || data.role === 'patrol';
}

// Finite by construction. `postCombatSilenceUntil: 0` is the sibling convention in this same
// slice, and -Infinity does not survive JSON (it reads back as null), so the gate would silently
// change meaning the moment anything serialized this record. `nextAt: 0` reads as "never spoken":
// the gate is `nextAt > now` and sim time is never negative.
function freshHullRecognition() {
  return { lastAt: 0, nextAt: 0, lastEntityId: null, count: 0 };
}

function hullRecognitionRecord(own) {
  if (!own.hullRecognition || typeof own.hullRecognition !== 'object' || Array.isArray(own.hullRecognition)) {
    own.hullRecognition = freshHullRecognition();
  }
  const record = own.hullRecognition;
  // Same normalization idiom as the stunt record: a corrupt nextAt wedges the suppression
  // gate forever (nextAt > now never false for Infinity), non-finite lastAt/count mint NaN.
  if (!Number.isFinite(record.lastAt)) record.lastAt = 0;
  if (!Number.isFinite(record.nextAt)) record.nextAt = 0;
  if (!Number.isFinite(record.count)) record.count = 0;
  return record;
}

function freshStuntRecognition() {
  return { lastAt: 0, nextAt: 0, lastEntityId: null, count: 0, pending: [], recentTicks: [], deliveredIds: [], speakers: Object.create(null), safeSince: null };
}

function findStuntIncident(state, episodeId) {
  const list = state && state.story && state.story.titles && state.story.titles.stuntIncidents;
  if (!Array.isArray(list) || typeof episodeId !== 'string') return null;
  return list.find((record) => record && record.id === episodeId) || null;
}

function stuntRecognitionRecord(own) {
  if (!own.stuntRecognition || typeof own.stuntRecognition !== 'object') {
    own.stuntRecognition = freshStuntRecognition();
  }
  const record = own.stuntRecognition;
  if (!Array.isArray(record.pending)) record.pending = [];
  // Entries always carry a finite expiresTick by construction — a foreign queue can hold
  // null/primitive/shapeless entries that crash the expiry sweep or wedge the head of the
  // queue forever (no expiresTick means they can never expire and never speak).
  if (record.pending.length) record.pending = record.pending.filter((q) => q && typeof q === 'object' && !Array.isArray(q) && Number.isFinite(q.expiresTick));
  if (!Array.isArray(record.recentTicks)) record.recentTicks = [];
  if (record.recentTicks.length) record.recentTicks = record.recentTicks.filter(Number.isFinite);
  if (!Array.isArray(record.deliveredIds)) record.deliveredIds = [];
  // A restored non-finite nextTick wedges the queue permanently (tick < NaN/Infinity gates the
  // advance forever); normalize to 0 — a finite-but-far value is shape-valid corruption.
  if (!Number.isFinite(record.nextTick)) record.nextTick = 0;
  // A restored non-finite safeSince never satisfies the 72-tick settle gate — the queue drains
  // by expiry without ever speaking. null means "not settled" and re-arms on the next tick.
  if (record.safeSince != null && !Number.isFinite(record.safeSince)) record.safeSince = null;
  // speakers keys on record-derived observer identities — a restored plain-proto bag re-opens
  // the '__proto__'/'toString' read seam, so re-home it as null-prototype.
  if (!record.speakers || typeof record.speakers !== 'object' || Object.getPrototypeOf(record.speakers) !== null) {
    record.speakers = Object.assign(Object.create(null), record.speakers);
  }
  return record;
}

// A foreign/null row inside the speakers bag is dead data of the same class as a corrupt
// entity record — a fresh row replaces it; a non-array `lines` resets so writers can push.
function speakerRow(record, identity) {
  let row = Object.hasOwn(record.speakers, identity) ? record.speakers[identity] : null;
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    row = { titleEncounter: null, lines: [] };
    record.speakers[identity] = row;
    return row;
  }
  if (!Array.isArray(row.lines)) row.lines = [];
  return row;
}

function ensureState(state) {
  if (!state.barkDirector || typeof state.barkDirector !== 'object') state.barkDirector = freshState();
  // entities/ambientBySector key on record-derived ids (entity.id, sectorId) — re-home restored
  // plain-prototype bags so a '__proto__'-class id reads/writes an own key, not the prototype.
  if (!state.barkDirector.entities || typeof state.barkDirector.entities !== 'object') {
    state.barkDirector.entities = Object.create(null);
  } else if (Object.getPrototypeOf(state.barkDirector.entities) !== null) {
    state.barkDirector.entities = Object.assign(Object.create(null), state.barkDirector.entities);
  }
  if (!state.barkDirector.ambientBySector || typeof state.barkDirector.ambientBySector !== 'object') {
    state.barkDirector.ambientBySector = Object.create(null);
  } else if (Object.getPrototypeOf(state.barkDirector.ambientBySector) !== null) {
    state.barkDirector.ambientBySector = Object.assign(Object.create(null), state.barkDirector.ambientBySector);
  }
  if (!Array.isArray(state.barkDirector.suppressed)) state.barkDirector.suppressed = [];
  hullRecognitionRecord(state.barkDirector);
  stuntRecognitionRecord(state.barkDirector);
  cargoSpillRecord(state.barkDirector);
  return state.barkDirector;
}

function freshEntityRecord(entity) {
  return {
    entityId: entity && entity.id,
    factionId: factionFor(entity),
    lastSituation: null,
    lastSpokenAt: -Infinity,
    said: {},
    history: [],
  };
}

// The entities bag adopts foreign rows the same way ambientBySector does — a restored or
// hand-built primitive/shapeless row is dead data, not a speaker history. Rebuild it, and
// normalize said/history so every writer below can deref without a TypeError.
function entityRecordFor(own, entityId, entity) {
  let rec = Object.hasOwn(own.entities, entityId) ? own.entities[entityId] : null;
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
    rec = freshEntityRecord(entity);
    own.entities[entityId] = rec;
    return rec;
  }
  if (!rec.said || typeof rec.said !== 'object' || Array.isArray(rec.said)) rec.said = {};
  if (!Array.isArray(rec.history)) rec.history = [];
  return rec;
}

function occupationalRoleOf(entity) {
  if (!entity) return null;
  const data = entity.data || {};
  const candidates = [
    entity.occupationalRole, data.occupationalRole, entity.role, data.role,
    data.trafficRole, data.jobRole, data.craftId, entity.ship, data.ship,
  ];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c && typeof c === 'string') {
      const rule = getOccupationalSilhouetteRule(c);
      if (rule) return rule.role;
    }
  }
  return null;
}

function eligibleShip(entity, state) {
  if (!entity || entity.alive === false) return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (state && entity.id === state.playerId) return false;
  if (entity.team === PLAYER_TEAM) return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  if (data.barkDirectorSuppressed || ai.barkDirectorSuppressed) return false;
  return !!(data.ai || data.combat || data.intent || data.barkSituation || data.radioSituation);
}

function humanizeId(value, fallback = 'Stunt') {
  const s = String(value || fallback).replace(/^(?:trick_|title_)/, '').replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : fallback;
}

// Custody acks name their berth when the authored geography knows the station id; unlisted or
// dynamic stations fall back to the bare BERTH CONTROL sender.
function stationNameFor(stationId) {
  if (!stationId) return null;
  for (const sector of SECTORS) {
    const station = (sector.stations || []).find((row) => row.id === stationId);
    if (station && station.name) return station.name;
  }
  return null;
}

// ── FB-040 law-step witness resolution ───────────────────────────────────────────────────────
// The readback rule the packet pins: a receipt only voices when the player could plausibly have
// heard it — docked at the assessed berth, named by the warrant or the incident, or inside the
// same hail radius the other law barks use. Each event also resolves a one-shot dedupe key so a
// re-emitted receipt cannot restate itself.

function entityAt(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || state.entities.get(Number(id)) || null;
}

function finitePos(pos) {
  return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
}

// Stations resolve by public id through the entity index first, then a living-actor scan —
// same lookup precedent as lawSecurity's stationByPublicId, read-only here.
function stationPosFor(state, stationId) {
  if (stationId == null || !state) return null;
  const indexed = state.entityIndex && state.entityIndex.byStationId;
  if (indexed && typeof indexed.get === 'function') {
    const hit = indexed.get(stationId);
    if (hit && finitePos(hit.pos)) return hit.pos;
  }
  let found = null;
  const scan = (entity) => {
    if (found || !entity || entity.type !== 'station') return;
    const id = (entity.data && entity.data.stationId) || entity.stationId || entity.id;
    if (String(id) === String(stationId) && finitePos(entity.pos)) found = entity.pos;
  };
  const entities = state.entities;
  if (entities && typeof entities.values === 'function') {
    for (const entity of entities.values()) scan(entity);
  }
  if (!found && Array.isArray(state.entityList)) {
    for (const entity of state.entityList) scan(entity);
  }
  return found;
}

function lawStepAnchorPos(state, payload) {
  if (!payload) return null;
  const direct = finitePos(payload.victimAnchor)
    || finitePos(payload.pos)
    || finitePos(payload.anchor);
  if (direct) return direct;
  const victim = entityAt(state, payload.victimId);
  if (victim && finitePos(victim.pos)) return victim.pos;
  const attacker = entityAt(state, payload.attackerId);
  if (attacker && finitePos(attacker.pos)) return attacker.pos;
  const station = stationPosFor(state, payload.stationId);
  if (station) return station;
  const target = entityAt(state, payload.targetId);
  if (target && finitePos(target.pos)) return target.pos;
  const hunter = entityAt(state, payload.hunterId);
  if (hunter && finitePos(hunter.pos)) return hunter.pos;
  return null;
}

// Fine-counter receipts in the lawful register, one per answer the law desk emits. 'offer' is
// the corpus line in data/barks.js (LAW_STEP_BARKS['law:fineAssessed']).
const LAW_FINE_OUTCOME_LINES = Object.freeze({
  offer: null,
  paid: 'Assessment settled at the desk. The warrant is cleared on the ledger — resume transit.',
  worked: 'Shift logged in full against the assessment. The warrant is cleared on the ledger.',
  left: 'Assessment left unanswered. The warrant stands, and the lane keeps the record.',
  work: 'Work-off logged against the assessment. The warrant holds until the shift is done.',
  short: 'Payment short of the assessment. The warrant stands until the balance clears.',
});

/** Which answer a law:fineAssessed payload records; null when it is not a receipt to voice. */
function fineOutcomeOf(payload) {
  if (!payload) return null;
  if (payload.paid === true) return payload.choice === 'work' ? 'worked' : 'paid';
  if (payload.offer === true) return 'offer';
  if (payload.choice === 'leave') return 'left';
  if (payload.choice === 'work') return 'work';
  if (payload.choice === 'pay') return 'short';
  return null;
}

function lawStepRead(state, eventName, payload) {
  const player = entityAt(state, state && state.playerId);
  const playerPos = player && finitePos(player.pos);
  const inRange = (pos) => {
    if (!playerPos || !pos) return false;
    const dx = pos.x - playerPos.x;
    const dz = pos.z - playerPos.z;
    return dx * dx + dz * dz <= LAW_BARK_RADIUS_WU * LAW_BARK_RADIUS_WU;
  };
  switch (eventName) {
    // The canonical law-response loop finally speaks: the weir gate's bolt filing, in the
    // booth's customs register. The row is the gate's own record of the player's crossing —
    // only the player's hull crosses this weir — so it is always the runner's deed. A
    // 10-minute bucket per gate per kind keeps repeat runs at one filing each.
    case 'law:response': {
      if (payload.action !== 'weir_bolt') return null;
      const bucket = Math.floor((Number(payload.t) || 0) / 600);
      return {
        witnessed: true,
        anchor: stationPosFor(state, payload.stationId) || playerPos,
        key: `weirBolt:${payload.weirId}:${payload.kind}:${bucket}`,
      };
    }
    // The assessment lands on the player's own dock receipt — docked at the berth is always
    // witnessed. The settled echo on a later re-dock is not new information.
    // Each answer at the fine counter gets its own receipt line: a paid fine is never voiced
    // with the "answer the warrant" sentence, and leave / work-off / shortfall reach the radio.
    // The key carries outcome, amount and a 10-minute bucket so a NEW assessment at the same
    // dock speaks again instead of staying silent for the session.
    case 'law:fineAssessed': {
      if (payload.alreadySettled === true) return null;
      const outcome = fineOutcomeOf(payload);
      if (!outcome) return null;
      const amount = Math.max(0, Math.round(Number(payload.amount) || 0));
      const bucket = Math.floor((Number(state.simTime) || 0) / 600);
      return {
        witnessed: true,
        anchor: stationPosFor(state, payload.stationId) || playerPos,
        key: `fine:${payload.stationId}:${outcome}:${amount}:${bucket}`,
        text: LAW_FINE_OUTCOME_LINES[outcome],
      };
    }
    case 'law:distressRaised':
    case 'law:incidentResolved': {
      const anchor = lawStepAnchorPos(state, payload);
      const named = payload.attackerId === state.playerId
        || payload.victimId === state.playerId;
      if (!named && !inRange(anchor)) return null;
      return { witnessed: true, anchor, key: `${eventName}:${payload.id}` };
    }
    case 'law:sanctuaryWithdrawal': {
      const anchor = lawStepAnchorPos(state, payload);
      const named = payload.targetId === state.playerId;
      if (!named && !inRange(anchor)) return null;
      return {
        witnessed: true,
        anchor,
        key: `sanctuary:${payload.attackerId}:${payload.targetId != null ? payload.targetId : ''}`,
      };
    }
    case 'law:responseDeferred': {
      const anchor = stationPosFor(state, payload.stationId) || lawStepAnchorPos(state, payload);
      if (!inRange(anchor)) return null;
      return { witnessed: true, anchor, key: `deferred:${payload.incidentId}` };
    }
    case 'law:wantedWarrantReleased': {
      const anchor = lawStepAnchorPos(state, payload);
      // The released warrant was posted on the player — its release is their receipt — or the
      // hunter standing down is close enough to watch.
      const named = payload.targetId === state.playerId;
      if (!named && !inRange(anchor)) return null;
      return {
        witnessed: true,
        anchor: anchor || playerPos,
        key: `warrantReleased:${payload.contractId || payload.hunterId || 'warrant'}`,
      };
    }
    default:
      return null;
  }
}

// WORLD-28: Fulfillment register lines come from hulls still carrying the route tag. A
// provoked route may hold several — iterate so the first hull with an unspent slot speaks.
function fulfillmentRouteHulls(state, routeId) {
  const out = [];
  for (const entity of indexedShipLikeOrEntitiesScan(state)) {
    if (!entity || entity.alive === false) continue;
    const marker = entity.data && entity.data.factionPresence;
    if (!marker || marker.factionId !== 'faction_fulfillment') continue;
    if (routeId != null && marker.routeId !== routeId) continue;
    out.push(entity);
  }
  return out;
}

function normalizeSituation(value) {
  const situation = String(value || '').trim();
  return BARK_SET.has(situation) ? situation : null;
}

function factionFor(entity) {
  return entity && (entity.factionId || entity.data && entity.data.factionId) || 'faction_free';
}

function playerTeam(state) {
  const player = state && state.entities && state.entities.get && state.entities.get(state.playerId);
  return player && Number.isFinite(player.team) ? player.team : PLAYER_TEAM;
}

function targetsPlayer(entity, state) {
  const data = entity.data || {};
  const ai = data.ai || {};
  const combat = data.combat || {};
  const playerId = state && state.playerId;
  return playerId != null && (
    combat.targetId === playerId ||
    combat.lockTarget === playerId ||
    ai.forcePlayerTarget === true ||
    ai.huntPlayer === true
  );
}

function isAttackingPlayer(entity, state, fsm) {
  const data = entity.data || {};
  const intent = data.intent || {};
  const targeting = targetsPlayer(entity, state);
  if (targeting && ATTACK_FSMS.has(fsm)) return true;
  if (intent.fire === true && (targeting || isHostileToPlayer(entity, playerTeam(state), state))) return true;
  return false;
}

function hullCrippled(entity) {
  const hull = Number(entity && entity.hull), max = Number(entity && entity.hullMax);
  return Number.isFinite(hull) && Number.isFinite(max) && max > 0 && hull / max <= DISTRESS_HULL_FRACTION;
}

/** 'in' | 'out' | 'unknown' — is this hull inside the scan-hail radius of the player? */
function barkHailRange(entity, state) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  const ep = entity && entity.pos, pp = player && player.pos;
  if (!ep || !pp || ![ep.x, ep.z, pp.x, pp.z].every(Number.isFinite)) return 'unknown';
  return (ep.x - pp.x) ** 2 + (ep.z - pp.z) ** 2 <= SCAN_BARK_RANGE_WU ** 2 ? 'in' : 'out';
}

/** A scan hail needs a hull PROVABLY on scope: missing or non-finite coordinates are not in range. */
function withinBarkHailRange(entity, state) {
  return barkHailRange(entity, state) === 'in';
}

function isScanningPlayer(entity, state, fsm) {
  const data = entity.data || {};
  const ai = data.ai || {};
  const targeting = targetsPlayer(entity, state);
  const hostile = isHostileToPlayer(entity, playerTeam(state), state);
  const scanning = (SCAN_FSMS.has(fsm) && (targeting || ai.lawful || hostile))
    || ((targeting || hostile) && !isAttackingPlayer(entity, state, fsm));
  // Every scan branch holds the same gate: a hull beyond the watch radius (lawful, hostile or
  // targeting) scans the sector silently instead of hailing the player across the map.
  return scanning && withinBarkHailRange(entity, state);
}

function currentSectorId(state) {
  return state && state.world && state.world.currentSectorId || 'unknown';
}

// A verbatim repeat reads as a broken radio: each faction|situation keeps the last few spoken
// texts, and an accepted pick that collides re-picks index+1 once. The ring is a pure function
// of accepted-bark order, so replays stay deterministic; suppressed/refused lines never spend
// a slot.
const BARK_RECENT_LINES = 4;

// ── CX-061 radio memory ─────────────────────────────────────────────────────────────────────
// Ephemeral by design: the ten-minute line memory and the speaker/event clocks live in
// state.barkDirectorRuntime, which the save system does not write. A restore starts with an
// empty radio; a stale stamp from the future can never mute a line.
const BARK_VOICE_LEDGER_MAX = 512;
const BARK_RADIO_REFUSALS_MAX = 24;
const BARK_RADIO_STAMPS_MAX = 128;

function barkDirectorRuntime(state) {
  if (!state) return {};
  return state.barkDirectorRuntime || (state.barkDirectorRuntime = {});
}

function clearRadioMemory(state) {
  const rt = state && state.barkDirectorRuntime;
  if (!rt) return;
  rt.voiceLedger = [];
  rt.speakerSpokeAt = Object.create(null);
  rt.eventSpokeAt = Object.create(null);
  rt.lastAttackTelegraphAt = null;
  rt.radioRefusals = [];
}

function radioLedger(rt) {
  if (!Array.isArray(rt.voiceLedger)) rt.voiceLedger = [];
  return rt.voiceLedger;
}

/** True when the same text was accepted inside the ten-minute window. */
function lineSpokenWithin(rt, text, now) {
  if (typeof text !== 'string' || !text) return false;
  const lines = radioLedger(rt);
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = lines[i];
    const t = Number(row && row.t);
    // A rewound clock leaves rows in the future; those are stale, not repeats. Scan all rows
    // rather than breaking, because a rewind can leave the ledger unordered.
    if (!Number.isFinite(t) || now < t || now - t >= BARK_LINE_REPEAT_S) continue;
    if (row.text === text) return true;
  }
  return false;
}

function speakerSpokeWithin(rt, key, now) {
  const at = rt.speakerSpokeAt && rt.speakerSpokeAt[key];
  return Number.isFinite(at) && now >= at && now - at < BARK_SPEAKER_GAP_S;
}

function eventSpokenWithin(rt, key, now) {
  const at = rt.eventSpokeAt && rt.eventSpokeAt[key];
  return Number.isFinite(at) && now >= at && now - at < BARK_EVENT_WINDOW_S;
}

function telegraphWithinLull(rt, now) {
  const at = Number(rt.lastAttackTelegraphAt);
  return Number.isFinite(at) && now >= at && now - at < BARK_TELEGRAPH_LULL_S;
}

function stampRadioTime(rt, bagName, key, now) {
  let bag = rt[bagName];
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) bag = rt[bagName] = Object.create(null);
  bag[key] = now;
  const keys = Object.keys(bag);
  if (keys.length > BARK_RADIO_STAMPS_MAX) {
    let oldestKey = null;
    let oldestAt = Infinity;
    for (const k of keys) {
      const at = Number(bag[k]);
      if (!Number.isFinite(at) || at < oldestAt) { oldestAt = Number.isFinite(at) ? at : -Infinity; oldestKey = k; }
    }
    if (oldestKey != null) delete bag[oldestKey];
  }
}

function noteRadioLine(rt, row) {
  const lines = radioLedger(rt);
  lines.push(row);
  while (lines.length > BARK_VOICE_LEDGER_MAX) lines.shift();
  rt.lastRadioLine = row;
}

/** Why a line was refused, bounded — a probe reads this instead of guessing at silence. */
function noteRadioRefusal(rt, request, now, reason) {
  if (!Array.isArray(rt.radioRefusals)) rt.radioRefusals = [];
  rt.radioRefusals.push({
    t: now,
    reason,
    kind: request && request.kind || null,
    situation: request && request.situation || null,
    text: request && request.text || '',
  });
  while (rt.radioRefusals.length > BARK_RADIO_REFUSALS_MAX) rt.radioRefusals.shift();
}


function barkRecentRing(own, key) {
  if (!own.recentLines || typeof own.recentLines !== 'object' || Object.getPrototypeOf(own.recentLines) !== null) {
    own.recentLines = Object.assign(Object.create(null), own.recentLines);
  }
  let ring = own.recentLines[key];
  if (!Array.isArray(ring)) ring = own.recentLines[key] = [];
  return ring;
}

function noteBarkText(own, factionId, situation, text) {
  if (typeof text !== 'string' || !text) return;
  const ring = barkRecentRing(own, `${factionId}|${situation}`);
  ring.push(text);
  while (ring.length > BARK_RECENT_LINES) ring.shift();
}

function pickBarkText(own, factionId, situation, index, lineFor, isRecent = null) {
  const ring = barkRecentRing(own, `${factionId}|${situation}`);
  // A line that already played in the ten-minute window is not a repeat candidate. Walk the
  // cell until a fresh line surfaces (the recycled-id case lands here: a new occupant on an old
  // id must still get its one line, but not the dead occupant's exact words).
  const fresh = pickFreshLine(index, lineFor, (candidate) => ring.includes(candidate) || (isRecent && isRecent(candidate)));
  return fresh;
}

/** Walk a corpus from `index` until a line the radio has not just said, or the indexed line. */
function pickFreshLine(index, lineFor, isStale = null, tries = 12) {
  for (let step = 0; step < tries; step++) {
    const candidate = lineFor(index + step);
    if (typeof candidate !== 'string' || !candidate) return candidate;
    if (isStale && isStale(candidate)) continue;
    return candidate;
  }
  return lineFor(index);
}

function ambientRecord(own, sectorId) {
  const key = sectorId || 'unknown';
  let rec = own.ambientBySector[key];
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) {
    rec = {
      quietSince: 0,
      lastAt: 0,
      nextAt: 0,
      lastGap: AMBIENT_BASE_GAP_S,
      scanNextAt: 0,
    };
    own.ambientBySector[key] = rec;
  }
  // A restored row's fields can carry JSON-corrupt values — a non-finite nextAt suppresses the
  // sector's ambient barks forever (both the suppression gate and the `> next` write-back wedge).
  if (!Number.isFinite(rec.quietSince)) rec.quietSince = 0;
  if (!Number.isFinite(rec.lastAt)) rec.lastAt = 0;
  if (!Number.isFinite(rec.nextAt)) rec.nextAt = 0;
  if (!Number.isFinite(rec.lastGap)) rec.lastGap = AMBIENT_BASE_GAP_S;
  if (!Number.isFinite(rec.scanNextAt)) rec.scanNextAt = 0;
  return rec;
}

function ambientGap(rec, now) {
  const quietAge = Math.max(0, now - (Number(rec.quietSince) || 0));
  const steps = Math.floor(quietAge / AMBIENT_QUIET_STEP_S);
  return Math.min(AMBIENT_MAX_GAP_S, AMBIENT_BASE_GAP_S + steps * AMBIENT_GAP_STEP_S);
}

/** The bark is inside the ambient gap when the notice is not older than that gap. */
function ambientWindow(ambient, now, eventT) {
  const gap = ambientGap(ambient, now);
  const t = Number.isFinite(Number(eventT)) ? Number(eventT) : now;
  return { gap, ok: now - t <= gap && t - now <= gap };
}

function noteAmbientBark(ambient, now, gap, entityId) {
  ambient.lastAt = now;
  ambient.lastGap = gap;
  ambient.lastEntityId = entityId;
  const next = now + gap;
  if (!(Number(ambient.nextAt) > next)) ambient.nextAt = next;
}

const _barkGlassScratch = { x: 0, z: 0 };

function hullOnGlass(state, entity) {
  if (!state || !entity || entity.alive === false || !entity.pos) return false;
  const player = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const drawWu = tableVfxDrawWuFromState(state);
  const delta = tableLookAtDelta(state, player && player.pos, entity.pos, _barkGlassScratch);
  return shouldDrawTableVfx(delta.x, delta.z, drawWu);
}

// WORLD-43 — the hull that owns a miner-relocation voice: the relocated miner itself when it is
// still a live ship, else the live hull behind the relocated job id. Anything else (a virtual
// job with no body, the player) has no miner voice to spend.
function minerForSeamWorkedOut(state, payload) {
  if (!state || !payload) return null;
  const get = state.entities && typeof state.entities.get === 'function'
    ? (id) => state.entities.get(id)
    : () => null;
  let miner = payload.minerId != null ? get(payload.minerId) : null;
  if ((!miner || miner.alive === false) && payload.jobId != null
    && state.npcJobs && state.npcJobs.byId) {
    const entry = state.npcJobs.byId[payload.jobId];
    if (entry && entry.entityId != null) miner = get(entry.entityId);
  }
  if (!miner || miner.alive === false || miner.type !== 'ship') return null;
  return miner;
}

function haulerForEmptyLoad(state, payload) {
  const jobId = payload && payload.haulerJobId;
  if (jobId == null || !state) return null;
  const byId = state.npcJobs && state.npcJobs.byId;
  const entry = byId && byId[jobId];
  if (!entry) return null;
  const kind = entry.kind || (entry.job && entry.job.kind);
  if (kind !== 'hauler') return null;
  const entity = entry.entityId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(entry.entityId)
    : null;
  if (!entity || entity.alive === false || entity.type !== 'ship') return null;
  const role = String(entity.data && (entity.data.trafficRole || entity.data.role) || '').toLowerCase();
  if (role && role !== 'hauler' && role !== 'heavy') return null;
  return entity;
}

// THE WORLD ANSWERS — ore flood / tumble rake speakers. A flood under this much ore is a dusting,
// not an event; the speaking hull is a working civilian within the radius, else the station desk.
export const ORE_FLOOD_BARK_MIN_U = 8;
export const ORE_FLOOD_SPEAKER_RADIUS_WU = 900;
export const ORE_FLOOD_STATION_RADIUS_WU = 7000;
/** inf-station-pa: the desk calls its routine only to a pilot inside the station's working shell. */
export const STATION_PA_EARSHOT_WU = 3000;
/** One routine call per station per this many sim seconds (side events fire every >= 25 s). */
export const STATION_PA_COOLDOWN_S = 70;
/** A hull that spoke inside this window is not asked to speak again for a world-answer receipt. */
export const WORLD_ANSWER_SPEAKER_GAP_S = 6;
const ORE_FLOOD_SPEAKER_ROLES = new Set(['miner', 'prospector', 'hauler', 'ore_carrier']);

function isWorkingOreHull(entity) {
  if (!entity || entity.type !== 'ship' || entity.alive === false) return false;
  const role = String(entity.data && entity.data.trafficRole || '').toLowerCase();
  return ORE_FLOOD_SPEAKER_ROLES.has(role) && entity.team !== PLAYER_TEAM;
}

/** The player's hull or anything flying on the player's side (wingmen). */
function isPlayerSideHull(state, entity) {
  if (!entity) return false;
  if (entity.id === state.playerId || entity.isPlayer === true) return true;
  if (entity.team === playerTeam(state)) return true;
  const data = entity.data || {};
  return data.wingman === true || data.isWingman === true || data.role === 'wingman';
}

function speakerRecentlySpoke(own, entity, now) {
  const rec = own.entities && own.entities[String(entity.id)];
  return !!rec && Number.isFinite(rec.lastSpokenAt) && now - rec.lastSpokenAt < WORLD_ANSWER_SPEAKER_GAP_S;
}

// The arbiter re-checks `valid` when a queued line surfaces — a speaker that died or was reaped
// while waiting must not pill posthumously. The id goes in raw: the entity map keys by it.
function speakerStillLive(state, id) {
  const e = state && state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
  return !!e && e.alive !== false;
}

function noteSpeakerSpoke(own, entity, situation, now, text) {
  const id = String(entity.id);
  const rec = entityRecordFor(own, id, entity);
  rec.lastSituation = situation;
  rec.lastSpokenAt = now;
  rec.history.push({ situation, reason: 'world-answer', t: now, text });
  if (rec.history.length > 8) rec.history.shift();
}

function rememberSuppressed(own, entity, situation, now, until, reason) {
  own.suppressed.push({
    entityId: entity && entity.id,
    situation,
    reason,
    t: now,
    until,
  });
  if (own.suppressed.length > 16) own.suppressed.shift();
}

export default barkDirector;
