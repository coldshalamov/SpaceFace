// Survival run voice (PQ-133 / CRU-019).
//
// A ten-wave Survival run used to happen in total silence: waves opened with no word, the wave-10
// boss arrived unremarked, and a pile of authored warning copy never reached anybody. This system
// is the run's combat net. It says what is coming and from where, gives the boss a real arrival,
// teaches an archetype's counter the first time the player meets it, names an elite's affix trick
// the first time a marked hull carries it, and marks a wave cleared —
// or says plainly when the spawn cap starved a wave so the player never mistakes it for a clear.
// It also names the watchdog's stall release, so a room that resumes spawning after a starved
// hold never reads as the sim quietly glitching back to life.
//
// It is READ-ONLY over the run. It never writes state.run (runSession owns that), never spawns,
// and uses no RNG at all — every line is a pure function of the plan and the receipts. FB-025
// added the one tick it keeps: update() counts the intro windows down and emits
// run:arenaIntroComplete / run:waveIntroComplete when the beat it spoke has played.
//
// Seams used, all pre-existing and public:
//   voice:say    src/ui/voiceArbiter.js:316 — the one-voice authority. Channels/priorities at :38.
//   alert        src/ui/alerts.js:251       — finite ttl routes to announce() → voice:say at
//                                             priority 110 (danger). Infinity would be a status
//                                             pill, and there is NO bus seam to clear a pill by
//                                             key (clear() is internal, reached only by
//                                             dock:docked / gate:range), so a persistent pill here
//                                             would stick forever. Finite ttl only.
//
// Budget: CUE_LANE_BUDGETS (src/presentation/cueArbitration.js:34) exists for a reason. Every line
// this system can produce is counted against MAX_LINES_PER_WAVE, including the boss `alert` —
// because a finite-ttl alert BECOMES a voice line downstream. The bound is hard, not advisory.

import { ENEMY_BY_ID } from '../data/enemies.js';
import { SURVIVAL_TEMPLATE_BLOCK } from '../data/survivalActs.js';
import { physicalProblemFromPackages, shippedQuestionFor } from '../data/survivalWaves.js';
import { SWARM_CHAMPION_LEAD_WAVES, swarmNextBossFor } from '../data/swarmMode.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { SWARM_AFFIX_BY_ID } from '../data/swarmThreats.js';
import { liveSurvivalRun, liveSwarmRun, swarmLuckSeed } from '../core/runState.js';
import { hash32 } from '../core/rng.js';
import { KILN_LINES, kilnRowMatches } from '../data/kilnLines.js';
import { pitPaLineAt } from '../data/pitLoudspeaker.js';
import { kilnSilentFor } from '../data/swarmJuice.js';
import { playerThrowKind } from '../combat/killCausality.js';
import { KILN_DARE_LINES } from '../data/swarmDares.js';
import { createDareWatch } from './swarmDares.js';
import { occupantGenerationOf } from '../core/entity.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
} from './survivalRun.js';
import { playerBearingName } from '../core/playerCompass.js';
import { CRYO_ARENA_ID } from './cryoDriftArena.js';
import { GATE_BEARINGS } from './waveMaterialization.js';
import { FOUNDRY_ARENA_ID } from '../data/swarmArenaLayout.js';
import { rankFoundryDoors } from '../data/foundryHall.js';
import { ensureFoundryHall } from './foundryHallRuntime.js';
import { isSwarmSpecialistRun, swarmSpecialistBriefForEnemy } from '../data/swarmSpecialists.js';
import { SWARM_TEACH_MECHANIC_BY_ENEMY, isPlayerThrowTag } from '../data/swarmTeaching.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { selectionMadeByPlayerEdge } from '../combat/targetSelect.js';
import { pluralWord } from '../core/numberFormat.js';


/**
 * Hard ceiling on player-facing lines per wave. Counts voice:say AND alert, because alerts.js
 * turns a finite-ttl alert into a voice:say. Worst authored case is the arc boss wave:
 * opener + question (PQ-140) + arrival + cleared + levelUp = 5. Nothing can exceed it.
 */
export const MAX_LINES_PER_WAVE = 5;
// Above story, below a life-critical danger line, so the named kill speaks over whatever is up.
export const NAMED_KILL_PRIORITY = 105;

/** At most one counter-hint per wave. Teaching two archetypes at once teaches neither. */
export const MAX_HINTS_PER_WAVE = 1;

/**
 * A brood family tell is a beat, not a sermon. Many cells commit in the same breath, so the
 * voice keeps at most this many telegraph lines a wave — each still counted against
 * MAX_LINES_PER_WAVE through _alert, because the bound is hard.
 */
export const MAX_BROOD_TELEGRAPH_LINES_PER_WAVE = 2;
/** Sim seconds before the same family may speak its tell again inside one wave. */
export const BROOD_TELEGRAPH_GAP_S = 8;
/** Madame Kiln keeps quiet this long at the start of a run, so a new pilot's first minute is theirs. */
export const KILN_QUIET_S = 60;
/** What she says once a throw of eight ships or more has burst: eight up, twelve up, or nobody hit. */
const KILN_HAUL_LINES = Object.freeze({
  8: 'Hand luggage only, darling.',
  12: 'Put that back where you found it.',
  miss: 'All that, and you missed.',
});
const KILN_ON = Object.freeze([...new Set(Object.values(KILN_LINES).map((row) => row.on))]);

/** Reading time for a tell — short, since the attack lands a breath behind it. */
const BROOD_TELEGRAPH_TTL_S = 3;

/**
 * An affix first-sight tell is a vocabulary lesson, not a chorus: a whole wave stamping the same
 * trick is one spoken line, and a wave that debuts several tricks still paces them — at most
 * this many affix tells a wave, each counted against MAX_LINES_PER_WAVE through _alert, because
 * the bound is hard. A type crowded out of one wave stays unmarked and speaks on a later stamp.
 */
export const MAX_AFFIX_LINES_PER_WAVE = 2;
/** Reading time for an affix tell — it teaches a trick, not an imminent attack. */
const AFFIX_TELL_TTL_S = 5;

/**
 * A mid-wave reinforcement tell is the arrival beat the pressure hold cannot give: the hold
 * telegraphs a breath before the spend, but the GATE is only drawn when the batch materializes,
 * so the bearing exists only on the materialization receipt. The batch lands as one clump at
 * the gate — seconds of approach before contact — so a line spoken there is a true pre-contact
 * tell: the count and the world bearing, one per gap, a small count per wave. Each still counts
 * against MAX_LINES_PER_WAVE through _alert, because the bound is hard.
 */
export const MAX_REINFORCE_LINES_PER_WAVE = 2;
/** Sim seconds between reinforcement tells inside one wave. */
export const REINFORCE_TELL_GAP_S = 8;
/** Reading time for an arrival tell — the hulls are already on the approach. */
const REINFORCE_TELL_TTL_S = 4;

/** inf-mine-field-voice: one line per thinning/release episode, however many mines shared it. */
export const MINE_FIELD_VOICE_GAP_S = 25;

/**
 * Gate id → world bearing, in words.
 *
 * These are WORLD directions, not player-relative ones: waveMaterialization.js:117-118 takes the
 * gate's unit vector straight to `atan2(bearing.z, bearing.x)` and never rotates it by the player's
 * heading, so "ahead" would be a lie. Compass words are permanently true here because camera.js:1
 * is explicit that the chase camera "follows player POSITION only (never yaw)" — north is always
 * the same direction on screen.
 *
 * The words are derived from GATE_BEARINGS through playerCompass (+z is north, screen up).
 * A hand-written table here is how a second north gets back in. The old −z-is-north
 * reading pointed every callout at the bottom of the flight view.
 */
const BEARING_WORD = Object.freeze(Object.fromEntries(
  Object.keys(GATE_BEARINGS).map((gateGroup) => {
    const bearing = GATE_BEARINGS[gateGroup];
    return [gateGroup, `the ${playerBearingName(bearing.x, bearing.z)}`];
  }),
));

/**
 * The compass word for a world point as the pilot reads it right now, or null when either the
 * pilot or the point is unknown. This is the only honest source in the Foundry, where arrivals
 * are seated at the hall's blast doors rather than along the abstract gate vector.
 */
function bearingWordTo(state, point) {
  const player = state?.entities?.get?.(state.playerId);
  if (!player || player.alive === false || !player.pos || !point) return null;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return null;
  const word = playerBearingName(point.x - player.pos.x, point.z - player.pos.z);
  return word ? `the ${word}` : null;
}

/**
 * Where a planned package actually enters, in the pilot's compass. Outside the Foundry that is
 * the gate's own bearing: materializeWaveBatch anchors each batch on the CURRENT pilot and walks
 * the gate vector from there, so the static gate word is already pilot-relative. In the closed
 * hall arrivals are seated at blast doors; round one pours out of the gatehouse beside the start
 * pocket (east on screen), while the gate id it was planned under can name the opposite corner.
 * Null means "no better answer — use the gate table".
 */
export function gateBearingWordFor(state, wave, pkg) {
  if (!pkg || typeof pkg.gateGroup !== 'string') return null;
  const player = state?.entities?.get?.(state.playerId);
  if (!player || !player.pos) return null;
  const hall = ensureFoundryHall(state);
  if (!hall) return null;
  // Round one's pack is lifted into the gatehouse bay and poured out through its one door, no
  // matter which gate the plan named.
  if (wave === 1 && hall.gateDoor) return bearingWordTo(state, hall.gateDoor.pos);
  const bearing = GATE_BEARINGS[pkg.gateGroup];
  if (!bearing) return null;
  // The materializer proposes the gate vector from the pilot and seats the batch at the door
  // whose bearing best matches it. Ranking is the same pure ordering the seat search uses.
  const proposed = { x: player.pos.x + bearing.x * 1000, z: player.pos.z + bearing.z * 1000 };
  const door = rankFoundryDoors(hall, player.pos, proposed)[0];
  return door ? bearingWordTo(state, door.pos) : null;
}

/**
 * Player-facing prose for the authored counterHint tokens in src/data/enemies.js.
 *
 * Twelve authored hints are snake_case tokens ('cut_tether_or_clear_wake'), not sentences — they
 * were written for a consumer that never got built. This is that consumer, so the tokens get
 * their words here. dreadnought_boss authored real prose and is used verbatim (see hintTextFor).
 * An unknown token prints NOTHING rather than leaking a raw identifier at the player.
 */
const HINT_PROSE = Object.freeze({
  cut_tether_or_clear_wake: 'Its wake is mined. Shoot the mines, or sling an armed mine back into the pack.',
  hold_missiles_use_kinetics_peel_escort: 'Eats missiles. Guns only, and peel it off the pack first.',
  break_lock_close_under_cover: 'Shoots from long range. Break its lock and close under cover.',
  displace_break_anchor_or_outmass: 'Contests your Line. Displace, break the anchor, or outmass it.',
  kill_or_massline_displace_anchor_leave_radius: 'Stay outside its field, displace the hull, or attack while its field is down.',
  low_mass_shove_tether_or_kill_at_range_blast_hits_everyone: 'Light hull. Shove it with the line or stay outside the blast — it hits everyone.',
  cross_the_pass_shoot_the_stern_while_it_turns_back: 'Cross its pass and shoot the stern while it swings back.',
  bank_shots_off_room_plate_or_attack_the_flanks: 'Its face sheds shots. Bank one off the plate or take the flanks.',
  outrange_or_ignore_until_pack_commits: 'Guards a packmate from direct fire. Flank the escort, pull the pair apart, or use explosions.',
  move_line_or_throw_cutter: 'Opens a fixed crossing. Move off the line, or throw the cutter off it.',
  finite_coolant_directional_heat: 'Charges a narrow heat lane. Cross its nose, break a cask, or tow it into its own heat.',
  physical_decoys_true_iris: 'Its lamps are decoys. Watch the six-petal iris — that is the real gun.',
  break_flank_banks_cross_locked_spine_use_cover: 'Break the flank battery banks, cross the locked spine cannon, and use cover between sweeps.',
});

const NUMBER_WORD = Object.freeze([
  'no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
  'nineteen', 'twenty',
]);

/**
 * Which non-mass package earns the name-check in a wave opener. One only — a manifest is not a
 * combat net. Highest priority wins; 'mass' is deliberately absent (it is the default body).
 */
const SPECIALIST_RANK = Object.freeze(['elite', 'control', 'anchor', 'disruptor', 'support', 'reach', 'pressure']);

// The exact massline receipt may survive in a restored read model. It is never re-read or replayed
// on load, and this weak set also rejects duplicate delivery while the module stays alive.
const FIRST_COURT_IMPACT_RECEIPTS = new WeakSet();

/**
 * What the pilot threw in the first court: a Swarm arena debris rock, or a hostile hull of the
 * same wave (round one's own answer is Wasps thrown into Wasps). Null for anything else.
 */
function firstCourtMassKind(state, body, playerTeam) {
  if (!body || occupantGenerationOf(body) == null) return null;
  if (body.type === 'asteroid' || body.type === 'wreck') {
    return body.data?.swarmArenaDebris === true ? 'rock' : null;
  }
  if ((body.type === 'ship' || body.type === 'drone') && body.id !== state.playerId
    && body.data?.runCohort === 'survival' && body.data?.runWave === 1
    && isHostileToPlayer(body, playerTeam, state)) return 'hull';
  return null;
}

function firstCourtStrikeLine(kind, enemy) {
  const name = enemy.name || 'hostile';
  return kind === 'hull' ? `Hull strike on the ${name}. Keep moving.` : `Rock strike: ${name}. Keep moving.`;
}

/** Spell small counts; fall back to digits past twenty so a flood wave never reads as a paragraph. */
export function countWord(n) {
  const i = Number.isInteger(n) && n >= 0 ? n : 0;
  return i < NUMBER_WORD.length ? NUMBER_WORD[i] : String(i);
}

function capitalize(text) {
  return text.length ? text[0].toUpperCase() + text.slice(1) : text;
}

/** Join up to three bearing phrases. Beyond three, say how many rather than listing. */
function joinBearings(words) {
  if (words.length === 0) return '';
  if (words.length === 1) return `from ${words[0]}`;
  if (words.length === 2) return `from ${words[0]} and ${words[1]}`;
  if (words.length === 3) return `from ${words[0]}, ${words[1]} and ${words[2]}`;
  return `from ${countWord(words.length)} bearings`;
}

function packagesOf(plan) {
  return plan && Array.isArray(plan.packages) ? plan.packages : [];
}

/**
 * PQ-140 — the wave's physical question, as one player-facing sentence, or null.
 *
 * Act I arc waves read the question the shipped recipe carries (shippedQuestionFor — the one
 * authority for the PQ-133.04 Foundry boss override). Everywhere the arc composer or a mutator
 * swaps bodies in — act II/III, endless overlays, heavies_only, and every generated swarm wave —
 * the row is read from the packages the plan ACTUALLY fields instead
 * (physicalProblemFromPackages). A combat net that names a hull that is not coming teaches the
 * player to ignore the net.
 */
function questionClauseFor(wave, plan, arenaId) {
  if (!plan) return null;
  // Authored act rounds already speak their own question — the derived package line can
  // misname the mechanic on the field (a bruiser's roster role reads as 'anchor' with no
  // snare well on wave 33). One question per wave: the act's.
  if (plan.swarm && plan.swarm.act) return null;
  // EC-Z01 — an authored course round asks its own question; the derived line is the fallback
  // for rounds without one and for the open ladder past the course, which has no row.
  // SWARM-FIRST-RUN-1 — the question is read in the room the player is in: an arena without
  // the thing the round names must not hear the authored line.
  if (plan.swarm && !plan.swarm.circuit) {
    const course = swarmCourseFor(wave, arenaId);
    if (course) {
      return typeof course.question === 'string' && course.question.length > 0 ? course.question : null;
    }
  }
  const derived = Boolean(plan.swarm) || plan.heaviesOnly === true || plan.mode === 'endless'
    || !Number.isInteger(wave) || wave < 1 || wave > SURVIVAL_TEMPLATE_BLOCK;
  const row = derived
    ? physicalProblemFromPackages(packagesOf(plan))
    : shippedQuestionFor(arenaId, wave);
  return row && typeof row.question === 'string' && row.question.length > 0 ? row.question : null;
}

/**
 * The one specialist worth naming in the opener, or null when the wave is undifferentiated mass.
 * Ties break on package order so the same plan always names the same body — no RNG, no Set order.
 */
function leadPackage(packages) {
  let best = null;
  let bestRank = Infinity;
  for (const pkg of packages) {
    if (!pkg || typeof pkg.role !== 'string') continue;
    const rank = SPECIALIST_RANK.indexOf(pkg.role);
    if (rank < 0 || rank >= bestRank) continue;
    bestRank = rank;
    best = pkg;
  }
  return best;
}

function displayName(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  return def && def.name ? def.name : null;
}

/**
 * The opening line for a wave. Pure: same plan → same string, forever.
 *
 * Shape: what is coming, from where, and what closes the wave. Every clause is checked against the
 * plan, so it can never promise a body the plan does not contain.
 *
 *   "Wave 1. Six hostiles from the south. Clear the arena."
 *   "Wave 5. Seven hostiles from the north and the south. Corsair Raider leads. Kill the elite and
 *    clear the rest."
 *   "Wave 10. Seven hostiles from the northeast and the west. Dreadnought 'Iron Maw' leads. Kill it
 *    and clear the rest."
 */
/**
 * The rule that closes a Circuit round — survive, defend, escort and the rest. Null circuit
 * (an ordinary round) closes with the pack. Shared with the pause brief so a paused Circuit
 * names the same goal the announcer does (REVIEW-FIX05-BATCH finding 3, grok).
 */
export function swarmCircuitClosingLine(circuit) {
  if (!circuit || typeof circuit !== 'object') return 'Break the pack.';
  return circuit.kind === 'survive' ? 'Survive sixty seconds.'
    : circuit.kind === 'defend' ? 'Defend the beacon.'
      : circuit.kind === 'escort' ? 'Escort the freighter.'
        : circuit.kind === 'nodes' ? 'Destroy the hive nodes.'
          : circuit.kind === 'hold' ? 'Hold the zone.'
            : circuit.kind === 'collect' ? 'Collect the cores.'
              : circuit.kind === 'commander' ? `Assassinate ${circuit.commanderName || 'the commander'}.`
                : circuit.kind === 'reach' ? 'Reach the gate.'
                  : 'Break the pack.';
}

export function waveOpeningLine(wave, plan, bearingWordFor = null, arenaId = null) {
  const packages = packagesOf(plan);
  if (!Number.isInteger(wave) || wave < 1 || packages.length === 0) return null;
  const bearingWord = (pkg) => {
    if (typeof bearingWordFor === 'function') {
      const word = bearingWordFor(pkg);
      if (typeof word === 'string' && word) return word;
    }
    return BEARING_WORD[pkg && pkg.gateGroup] || null;
  };

  // A SWARM WAVE IS NOT A BODY COUNT.
  //
  // The arc's line names how many hostiles arrive, because on the arc that number is the whole
  // wave. In a swarm wave the arrivals are only the opening burst — the room keeps refilling — so
  // announcing "nine hostiles" would be a promise the wave immediately breaks. The wave ends on a
  // sixty-second clock. Kills buy score; they do not close the wave.
  const swarm = plan && plan.swarm;
  if (swarm) {
    const bearings = [];
    for (const pkg of packages) {
      const word = bearingWord(pkg);
      if (word && !bearings.includes(word)) bearings.push(word);
    }
    const where = joinBearings(bearings);
    const arrival = where ? `Contact ${where}.` : 'Contact on every bearing.';
    const newcomer = swarm.newcomer && swarm.newcomer.name ? swarm.newcomer.name : null;
    // SF-072: when the plan bent its roster toward the run's dominant build family, the banner
    // says what the room brought — the player should SEE the room answering their habit.
    const pressure = typeof swarm.pressureLine === 'string' && swarm.pressureLine
      ? ` ${swarm.pressureLine}`
      : '';
    // SF-062: a mass-gap wave names its lesson — the wall is the room, the gaps are the route.
    const wall = typeof swarm.wallLine === 'string' && swarm.wallLine
      ? ` ${swarm.wallLine}`
      : '';
    // NXB-017: an act round names its question — the physical decision, not the answer.
    const actLine = swarm.act && typeof swarm.act.question === 'string'
      ? ` ${swarm.act.question}`
      : '';
    // SWARM-08 B5 — the finite Circuit names its place in the journey and the rule that closes
    // the round. A survive round must never promise cohort elimination: its clock is the door.
    const circuit = swarm.circuit && typeof swarm.circuit === 'object' ? swarm.circuit : null;
    const stageLine = circuit
      ? `Stage ${circuit.stage}, round ${circuit.localRound}. `
      : '';
    // G08-02 — the Pit's course names every round inside the thirty: the opener leads with
    // the authored name ("ROUND 7 — Long Shots.") instead of the faceless "Wave 7." A
    // Circuit round keeps the old heading — its own stage line names the journey — and the
    // open ladder past the win has no authored names to wear.
    const course = circuit ? null : swarmCourseFor(wave, arenaId);
    const heading = course ? `ROUND ${wave} — ${course.name}.` : `Wave ${wave}.`;
    const closing = swarmCircuitClosingLine(circuit);
    // The first-run lesson names what is on the field, not the held pack: one hull, the first thing
    // to rope, and the pack still on its way. The control is the round's own line beside that body: it
    // names the live key for the pilot's device (owner rulings 12-07 and 12-13). Only the Foundry
    // spills a crate; in the other rooms the first load is any rock on the floor.
    if (plan.openingLesson) {
      const load = arenaId == null || arenaId === FOUNDRY_ARENA_ID ? 'the crate' : 'a rock';
      return `${heading} One hostile. Swing ${load} into it before the pack arrives.`;
    }
    const namecheck = newcomer ? ` ${newcomer} is new.` : '';
    if (swarm.boss) {
      // The champion NAMES ITSELF. A boss wave can be one Dreadnought or a wing of five raiders,
      // and "Corsair Raider leads" would describe the second one as if it were the first.
      const label = swarm.bossLabel || 'A capital signature';
      const line = swarm.bossLine ? ` ${swarm.bossLine}` : '';
      // G08-02 — when the round's own name IS the champion's (ROUND 15 — Mirrorjaw Foreman),
      // the arrival label would only repeat it, so it drops and the authored bossLine carries
      // the tell on its own. "Dreadnought 'Iron Maw'" is a hull name, not the round's — it stays.
      const namedBoss = course
        && label.toLowerCase().replace(/^the\s+/, '') === course.name.toLowerCase().replace(/^the\s+/, '');
      // S14 puts champions on odd waves, so a boss round can also be a debut round. Wave 5's
      // Iron Maw arrives with the Detonator Dart's staged first body, and wave 15's Foreman with
      // the Patrol Lawman's. The champion speaks first. The debut keeps its one namecheck, so it
      // does not arrive unannounced on the busiest round so far.
      return `${heading} ${stageLine}${arrival}${namedBoss ? '' : ` ${label}.`}${line}${namecheck}${pressure}${wall}${actLine} ${closing}`;
    }
    // LW-05: a scheduled recurring character is named before contact, same as the debut it
    // replaced — its staged seat lands seconds into the wave, so it is inbound, not arrived.
    const character = swarm.character && typeof swarm.character.name === 'string' && swarm.character.name
      ? ` ${swarm.character.name} is inbound.` : '';
    return `${heading} ${stageLine}${arrival}${namecheck}${character}${pressure}${wall}${actLine} ${closing}`;
  }

  let bodies = 0;
  const bearings = [];
  for (const pkg of packages) {
    const count = Number.isInteger(pkg && pkg.count) && pkg.count > 0 ? pkg.count : 0;
    bodies += count;
    const word = bearingWord(pkg);
    if (word && !bearings.includes(word)) bearings.push(word);
  }
  if (bodies <= 0) return null;

  const noun = pluralWord(bodies, 'hostile', 'hostiles');
  const where = joinBearings(bearings);
  const arrival = where ? `${capitalize(countWord(bodies))} ${noun} ${where}.` : `${capitalize(countWord(bodies))} ${noun} inbound.`;

  const kind = plan && plan.objective && plan.objective.kind;
  const lead = leadPackage(packages);
  const leadName = lead ? displayName(lead.enemyId) : null;

  let namecheck = '';
  let objective = 'Clear the arena.';
  if (kind === 'boss') {
    objective = 'Kill it and clear the rest.';
    namecheck = leadName ? ` ${leadName} leads.` : ' Capital signature leading.';
  } else if (kind === 'elite_hunt') {
    objective = 'Kill the elite and clear the rest.';
    namecheck = leadName ? ` ${leadName} leads.` : '';
  } else if (kind === 'system_event') {
    objective = 'They want the bank plate. Stop the tow.';
    namecheck = leadName ? ` ${leadName} covers them.` : '';
  } else if (leadName) {
    namecheck = ` ${leadName} on the board.`;
  }

  return `Wave ${wave}. ${arrival}${namecheck} ${objective}`;
}

/**
 * The authored counter-hint for an archetype, as a player-facing sentence — or null when there is
 * none and nothing should be said.
 *
 * dreadnought_boss authored real prose; the other five authored snake_case tokens. Prose is
 * detected structurally (it contains a space) and used VERBATIM — authored copy is not paraphrased.
 */
export function hintTextFor(enemyId, state = null) {
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def || typeof def.counterHint !== 'string' || def.counterHint.length === 0) return null;
  const name = def.name || 'Contact';
  if (isSwarmSpecialistRun(state)) {
    const brief = swarmSpecialistBriefForEnemy(enemyId);
    if (brief) return `${name}: ${brief.counter}`;
  }
  const authored = def.counterHint;
  if (authored.includes(' ')) return `${name}: ${authored}`;
  const prose = HINT_PROSE[authored];
  // An unrecognised token is silence, never a raw identifier on the player's screen.
  return prose ? `${name}: ${prose}` : null;
}

/** The boss's authored arrival copy — the telegraph line combat.js:195 has always written and nobody read. */
export function bossArrivalLine(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  const line = def && def.telegraph && typeof def.telegraph.line === 'string' ? def.telegraph.line : null;
  if (line) return line;
  const name = def && def.name ? def.name : 'A capital hull';
  return `${name} is on the field.`;
}

export const survivalAnnounce = {
  name: 'survivalAnnounce',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this._unsubs = [];
    // Per-session defeat keys — a durable boss record may re-emit on demote/reload replays and
    // each defeat deserves exactly one announcement, so this set survives _reset.
    this._bossDefeatedKeys = new Set();
    this._reset();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:started', () => this._reset()));
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', (p) => this._onWaveStarted(p)));
    this._unsubs.push(this.bus.on('run:waveMaterialized', (p) => this._onWaveMaterialized(p)));
    this._unsubs.push(this.bus.on('tether:latched', (p) => this._onFirstCourtRockLatched(p)));
    this._unsubs.push(this.bus.on('tether:whipImpact', (p) => this._onFirstCourtRockImpact(p)));
    this._unsubs.push(this.bus.on('combat:collisionConsequence', (p) => this._onFirstCourtRockCollision(p)));
    this._unsubs.push(this.bus.on('swarm:pressureTelegraph', (p) => this._onPressureTelegraph(p)));
    this._unsubs.push(this.bus.on('swarm:broodTelegraph', (p) => this._onBroodTelegraph(p)));
    this._unsubs.push(this.bus.on('swarm:affix', (p) => this._onAffix(p)));
    this._unsubs.push(this.bus.on('swarm:stallReleased', (p) => this._onStallReleased(p)));
    this._unsubs.push(this.bus.on('swarm:hiveSacKilled', (p) => this._onHiveSacKilled(p)));
    this._unsubs.push(this.bus.on('swarm:broodReserve', (p) => this._onBroodReserve(p)));
    // inf-mine-field-voice: the specialist mine layer thins and is released through mines' own
    // receipts; until now nothing on the band said so.
    this._unsubs.push(this.bus.on('mines:expired', () => this._onMineFieldThinning()));
    this._unsubs.push(this.bus.on('mines:released', (p) => this._onMineFieldReleased(p || {})));
    this._unsubs.push(this.bus.on('run:openingLessonReleased', (p) => this._onOpeningLessonReleased(p)));
    this._unsubs.push(this.bus.on('run:waveCleared', (p) => this._onWaveCleared(p)));
    this._unsubs.push(this.bus.on('run:levelUp', (p) => this._onLevelUp(p)));
    this._unsubs.push(this.bus.on('run:transitioned', (p) => this._onTransitioned(p)));
    this._unsubs.push(this.bus.on('run:ended', () => { this._muted = true; }));
    this._unsubs.push(this.bus.on('boss:defeated', (p) => this._onBossDefeated(p || {})));
    this._unsubs.push(this.bus.on('survivalArena:installed', (p) => this._onArenaInstalled(p)));
    this._unsubs.push(this.bus.on('survivalArena:plateTheft', (p) => this._onPlateTheft(p)));
    this._unsubs.push(this.bus.on('run:draftResolved', (p) => this._onBreath(p)));
    // The run's dare: watched by its own small owner, its verdict said by Kiln at the next breath.
    this._dareWatch = createDareWatch({ bus: this.bus, state: this.state });
    this._unsubs.push(this.bus.on('swarm:dareBroken', (p) => {
      const lines = KILN_DARE_LINES.broke;
      this._dareLine = lines[hash32('kiln', 'dare', Number(swarmLuckSeed(this.state.run)) >>> 0, p.dareId) % lines.length];
    }));
    this._unsubs.push(this.bus.on('swarm:dareKept', () => { this._dareLine = KILN_DARE_LINES.kept; }));
    for (const event of KILN_ON) {
      this._unsubs.push(this.bus.on(event, (p) => this._kilnReacts(event, p || {})));
    }
    this._unsubs.push(this.bus.on('haul:burst', (p) => this._onHaulBurst(p)));
    this._unsubs.push(this.bus.on('swarm:bossHp', (p) => {
      const frac = Number(p?.hp) / Number(p?.maxHp);
      this._kilnBossLow = frac > 0 && frac < 0.25;
    }));
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    this._dareWatch?.destroy();
    this._dareWatch = null;
    this._firstCourtRock = null;
    this._plateTheftStatus = null;
    this._plateTheftWarned = false;
    this._lastClearLine = null;
    this._lastLockedHostileId = null;
  },

  newGame() {
    this._reset();
  },

  _reset() {
    // Archetypes already taught this run. Marked on ANNOUNCE, not on sight, so a hint crowded out
    // by this wave's budget still gets its turn next wave instead of being lost forever.
    this._hintedEnemyIds = new Set();
    // Affix types already taught this run — the same announce-not-sight law as the hints.
    this._seenAffixIds = new Set();
    this._plan = null;
    this._planWave = 0;
    this._muted = false;
    this._arenaIntroArmed = false;
    this._arenaIntroTicks = 0;
    this._mineThinAt = null;
    this._mineGoneAt = null;
    this._lastLockedHostileId = null;
    this._paWave = null;
    this._dareLine = null;
    this._kilnSaid = new Set();
    this._deedWave = null;
    this._runStartedAt = Number(this.state?.simTime) || 0;
    this._roundStartedAt = this._runStartedAt;
    this._resetWave(0);
  },

  _resetWave(wave) {
    this._wave = Number.isInteger(wave) ? wave : 0;
    this._linesThisWave = 0;
    this._hintsThisWave = 0;
    this._openedWave = 0;
    this._bossAnnouncedWave = 0;
    this._closedWave = 0;
    this._waveIntroArmed = 0;
    this._waveIntroTicks = 0;
    this._compassWave = 0;
    this._broodTeleAt = new Map(); // family id -> simTime it last spoke a tell
    this._broodTeleLines = 0;      // telegraph lines spent this wave
    this._affixLines = 0;          // affix first-sight lines spent this wave
    this._reinforceAt = 0;         // simTime the last reinforcement tell spoke
    this._reinforceLines = 0;      // reinforcement arrival lines spent this wave
    this._stallSpokeWave = 0;      // the wave the stall release last spoke on
    this._sacSpoke = false;        // the Hive sac lesson, once per run
    this._firstCourtRock = null;
    this._plateTheftStatus = null;
    this._plateTheftWarned = false;
    this._lastClearLine = null;
    this._lastLockedHostileId = null;
    this._kilnBossLow = false;
    this._haulLineSaid = false;    // Kiln has spoken for a throw that landed this wave
  },

  // ── Madame Kiln and the loudspeaker ──────────────────────────────────────────────────────────

  /**
   * One deed, one written line (src/data/kilnLines.js): at most one a round and one a row a run.
   * A line that may not be said now is gone; she never queues and never catches up.
   */
  _kilnReacts(event, payload) {
    if (this._muted || !liveSwarmRun(this.state)) return;
    let thrown = null;
    if (event === 'entity:killed') {
      const by = playerThrowKind(payload, this.state.playerId);
      if (by !== 'rope' && by !== 'telekinesis') return;
      const body = this.state.entities?.get?.(payload.impactorId);
      if (!body) return;
      thrown = body.type === 'asteroid' ? 'rock'
        : body.data?.propRole === 'spill_crate' ? 'crate' : body.data?.lootTableId;
    }
    const found = Object.entries(KILN_LINES).find(([, row]) => row.on === event
      && kilnRowMatches(row, payload) && (!row.thrown || row.thrown === thrown));
    if (!found) return;
    const [key, row] = found;
    const now = Number(this.state.simTime) || 0;
    if (kilnSilentFor(this.state, this._wave) || this._deedWave === this._wave
      || this._kilnSaid.has(key) || this.state.haul?.coreId != null || this._kilnBossLow
      || now - this._roundStartedAt < row.afterS || now - this._runStartedAt < KILN_QUIET_S) return;
    const seed = Number(swarmLuckSeed(this.state.run)) >>> 0;
    const line = row.lines[hash32('kiln', key, seed) % row.lines.length];
    if (!this._say('bark', `kiln:${key}`, line, 4)) return;
    this._deedWave = this._wave;
    this._kilnSaid.add(key);
  },

  /**
   * Kiln on a big throw, and only when it has burst: each line once a run, and one landed throw a round.
   * It is the round's deed line too, so she does not go on about something else after it.
   */
  _onHaulBurst({ count, struck }) {
    if (!(count >= 8) || !liveSwarmRun(this.state) || kilnSilentFor(this.state, this._wave)) return;
    const landed = struck >= 1;
    const key = !landed ? 'miss' : count >= 12 ? 12 : 8;
    const id = `kiln.haul.${key}`;
    if (this._kilnSaid.has(id) || (landed && this._haulLineSaid)) return;
    if (!this._say('bark', id, KILN_HAUL_LINES[key], 4, { free: true })) return;
    this._kilnSaid.add(id);
    this._deedWave = this._wave;
    if (!landed) return;
    this._haulLineSaid = true;
    // The page stamps the haul's word now and claims the centre for it (swarmJuiceHud). That claim is a few
    // ticks away; without this one her line flashes up, goes, and comes back cut short.
    this.bus.emit('voice:centre', { key: 'sj:haul', priority: 53, ttlS: 1.2 });
  },

  /**
   * The break between rounds. A Swarm break deals no shelf, so `run:draftResolved` is its one event.
   * The dare's verdict first, since nothing about it is said over the fight; else, after every fourth
   * round, the Pit's loudspeaker. Neither goes through _say: they spend none of a round's line budget.
   */
  _onBreath(p) {
    if (this._muted || !this.bus) return;
    const run = liveSwarmRun(this.state);
    if (!run) return;
    if (this._dareLine) {
      this.bus.emit('voice:say', { channel: 'comms', id: 'kiln:dare', text: this._dareLine, ttl: 4 });
      this._dareLine = null;
      return;
    }
    const wave = Number(p?.wave);
    if (!(wave > 0 && wave % 4 === 0) || wave === this._paWave) return;
    this._paWave = wave;
    const said = pitPaLineAt(run.arenaId, (Number(run.seed) >>> 0) + wave);
    if (!said) return;
    if (said.cue) this.bus.emit('audio:cue', { id: said.cue.id, gain: said.cue.gain });
    this.bus.emit('voice:say', { channel: 'news', id: `pit-pa:${run.arenaId}:${wave}`, text: said.text, ttl: 4 });
  },

  // ── emit helpers ──────────────────────────────────────────────────────────────────────────────
  // Every player-facing line goes through _say or _alert so the per-wave bound cannot be dodged.

  /** True when a line may be spoken at all: live run, not muted, budget left. */
  _canSpeak() {
    if (this._muted) return false;
    if (!liveSurvivalRun(this.state)) return false;
    if (!this.bus || typeof this.bus.emit !== 'function') return false;
    return this._linesThisWave < MAX_LINES_PER_WAVE;
  },

  /**
   * One voice line. `id` is DISTINCT per line on purpose: voiceArbiter treats a repeated id on the
   * live floor as a REPLACEMENT (voiceArbiter.js:296-300), so a single stable id would silently
   * collapse a wave's whole announcement into one.
   */
  _say(channel, id, text, ttl, opts = null) {
    if (this.state.run?.telemetry?.saucerFlight) return false;
    const forced = !!(opts && opts.force);
    // A forced line is the round's result, and Kiln's on a haul comes once a run. Neither spends the
    // warning budget, and a spent warning budget cannot swallow it.
    const free = forced || !!(opts && opts.free);
    if (!text) return false;
    if (free) {
      if (this._muted || !liveSurvivalRun(this.state)) return false;
      if (!this.bus || typeof this.bus.emit !== 'function') return false;
    } else if (!this._canSpeak()) return false;
    if (!free) this._linesThisWave += 1;
    this.bus.emit('voice:say', forced
      ? { channel, id, text, ttl, priority: NAMED_KILL_PRIORITY }
      : { channel, id, text, ttl });
    return true;
  },

  /**
   * One danger alert. Finite ttl only — alerts.js:251-256 sends anything with ttl Infinity or null
   * to the persistent pill path, and there is no bus seam to clear that pill by key.
   */
  _alert(key, sev, text, ttl) {
    if (!text || !this._canSpeak()) return false;
    this._linesThisWave += 1;
    this.bus.emit('alert', { key, sev, text, ttl });
    return true;
  },

  // ── run events ────────────────────────────────────────────────────────────────────────────────

  /**
   * FB-025 — the intro window's one timed job: count the beat the machine authored and emit the
   * completion when it has played. Everything else in this voice stays event-driven. The phase
   * machine's own tick floor is the same constant, so a muted or absent announce can never stall
   * a wave; the emit is the announce's receipt that the line went out inside the window.
   */
  update() {
    if (this._muted) return;
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (run.phase === 'arena_intro') {
      if (this._arenaIntroArmed) {
        this._arenaIntroTicks += 1;
        if (this._arenaIntroTicks >= SURVIVAL_ARENA_INTRO_TICKS) {
          this._arenaIntroArmed = false;
          this._emitComplete('run:arenaIntroComplete', {});
        }
      }
    } else {
      this._arenaIntroArmed = false;
    }
    if (run.phase === 'wave_intro') {
      if (this._waveIntroArmed > 0) {
        this._waveIntroTicks += 1;
        if (this._waveIntroTicks >= SURVIVAL_WAVE_INTRO_TICKS) {
          const wave = this._waveIntroArmed;
          this._waveIntroArmed = 0;
          this._emitComplete('run:waveIntroComplete', { wave });
        }
      }
    } else {
      this._waveIntroArmed = 0;
    }
    if (run.ruleset === 'swarm' && run.phase === 'active') this._pollSwarmTargetLock(run);
  },

  _pollSwarmTargetLock(run) {
    const state = this.state;
    const tid = state?.player?.targetId;
    if (tid == null || state.player.targetKind !== 'hostile') {
      this._lastLockedHostileId = null;
      return;
    }
    if (tid === this._lastLockedHostileId) return;
    // The lock card retires on a lock the pilot made (Tab, pad lock, touch lock). A kill handoff,
    // auto-fire or idle-stick aim writes the same field and must not count as pressing lock.
    if (!selectionMadeByPlayerEdge(state)) return;
    const player = state?.entities?.get?.(state.playerId);
    const target = state?.entities?.get?.(tid);
    if (!player || player.alive === false || !target || target.alive === false
      || (target.type !== 'ship' && target.type !== 'drone')
      || !isHostileToPlayer(target, player.team, state)) return;
    this._lastLockedHostileId = tid;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('swarm:targetLocked', { targetId: target.id, wave: run.wave });
    }
  },

  _emitComplete(event, payload) {
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    this.bus.emit(event, payload);
  },

  _onWavePlanned(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave < 1) return;
    // Keyed by wave: run:waveStarted carries only {wave, tick}, so a stale plan must never be
    // allowed to describe the wrong wave.
    this._plan = payload.plan || null;
    this._planWave = wave;
    // FB-025 — the opening line IS the intro window's content: it is spoken when the plan lands
    // (window start), so it has already been read by the time the first body spawns. The window's
    // completion emit is armed at the same moment.
    if (this._openedWave !== wave) {
      this._resetWave(wave);
      this._openedWave = wave;
      this._armFirstCourtRock(wave, this._plan);
      this._speakOpening(wave);
    }
    this._waveIntroTicks = 0;
    this._waveIntroArmed = wave;
  },

  _speakOpening(wave) {
    // Read the room the player is in: in the Foundry the door the pack actually pours out of is
    // a blast door (round one: the gatehouse east of the start pocket), not the gate id's vector.
    const arenaId = this.state.run?.arenaId;
    const line = waveOpeningLine(wave, this._plan,
      (pkg) => gateBearingWordFor(this.state, wave, pkg), arenaId);
    // 'objective' (60) — this IS the objective nudge: it yields to danger and story, and outranks
    // enemy chatter. voiceArbiter.js:41.
    const spoke = this._say('objective', `survival:w${wave}:open`, line, 6);
    // PQ-140 — then the wave names the PHYSICAL problem it poses, as its own one-sentence beat
    // on the same channel. One line, inside the per-wave budget (the arc boss wave is the worst
    // authored case at five). A wave that cannot open cannot spend a second line.
    if (spoke) {
      // G08-02 — the course round's twist is the second line of the round's announcement:
      // the name promised, the twist says what the round is. Authored verbatim, always on a
      // course round, and counted in the same hard per-wave budget as every other beat.
      // SWARM-FIRST-RUN-1 — read in the room the player is in (an arena with no lane never
      // hears the lane line).
      const swarm = this._plan && this._plan.swarm;
      const course = swarm && !swarm.circuit ? swarmCourseFor(wave, arenaId) : null;
      if (course && typeof course.twist === 'string' && course.twist.length > 0) {
        this._say('objective', `survival:w${wave}:twist`, course.twist, 6);
      }
      // The first round's banner already reads this question (swarmSlamSub, same course row)
      // and the round card names the live control, so a third copy on the floor is only words
      // between a new pilot and the fight.
      const question = wave === 1 && course && course.answerVerb
        ? null
        : questionClauseFor(wave, this._plan, arenaId);
      if (question) this._say('objective', `survival:w${wave}:why`, question, 6);
      this._speakChampionApproach(wave);
    }
  },

  /**
   * The next champion is a named goal, not a rumor. At exactly the authored lead the net
   * speaks the rotation row the ladder will field — its label, the wave it waits on, and
   * its authored line — once, then stays quiet: no countdown, and nothing on the boss wave
   * itself, which names itself on arrival. A Circuit round carries its own boss contract,
   * so the cadence preview would lie there; mutator runs keep it because the cadence
   * champion still lands.
   */
  _speakChampionApproach(wave) {
    const swarm = this._plan && this._plan.swarm;
    if (!swarm || swarm.circuit) return;
    const next = swarmNextBossFor(wave, this.state.run?.arenaId);
    if (!next || next.distance !== SWARM_CHAMPION_LEAD_WAVES) return;
    const line = typeof next.line === 'string' && next.line ? ` ${next.line}` : '';
    this._say('objective', `survival:w${wave}:champion`, `${next.label} waits at wave ${next.wave}.${line}`, 6);
  },

  /**
   * Cryo halves that name north or south. The install note is already in the player compass;
   * this is the line the combat net speaks so the pilot hears the same north as the wave callout.
   * East/west halves already matched and stay on the install payload alone.
   */
  _onArenaInstalled(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    if (!payload || payload.arenaId !== CRYO_ARENA_ID) return;
    const note = typeof payload.note === 'string' ? payload.note : '';
    if (!/\b(north|south)\b/.test(note)) return;
    const wave = payload.wave;
    if (!Number.isInteger(wave) || wave < 1 || this._compassWave === wave) return;
    this._compassWave = wave;
    this._say('objective', `survival:w${wave}:compass`, note, 6);
  },

  _onWaveStarted(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave < 1) return;
    this._roundStartedAt = Number(this.state.simTime) || 0;
    if (this._openedWave === wave) return;

    // Fallback for a wave whose plan this voice never saw (e.g. a direct waveStarted): it still
    // opens on time, and only a plan for THIS wave may name it.
    this._resetWave(wave);
    this._openedWave = wave;
    if (this._planWave !== wave) return;
    this._speakOpening(wave);
  },

  _onWaveMaterialized(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const rec = payload || {};
    const wave = rec.wave;
    if (!Number.isInteger(wave) || wave !== this._wave) return;
    // Nothing was admitted, so nothing arrived. Do not announce a body that does not exist.
    if (!Number.isInteger(rec.admitted) || rec.admitted <= 0) return;
    const enemyId = rec.enemyId;
    if (typeof enemyId !== 'string' || !ENEMY_BY_ID.has(enemyId)) return;

    if (this._tryBossArrival(wave, enemyId, rec)) return;
    if (this._tryReinforcementTell(wave, rec)) return;
    this._tryCounterHint(enemyId);
  },

  /**
   * The reinforcement batch exists now, at its gate, still seconds from contact. Say how many
   * and from where — the count and the world bearing off the same receipt the spawner keeps.
   * Returns true only when a line actually spoke, so a rate-limited or budget-starved tell
   * falls through to the counter hint instead of swallowing it.
   */
  _tryReinforcementTell(wave, rec) {
    if (rec.reinforcement !== true) return false;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    if (now - this._reinforceAt < REINFORCE_TELL_GAP_S) return false;
    if (this._reinforceLines >= MAX_REINFORCE_LINES_PER_WAVE) return false;
    // The receipt carries the batch's true entry point. In the open arena that is the gate
    // vector walked from the pilot; in the closed hall it is the blast-door seat. Reading the
    // point instead of the gate id keeps the word true in both rooms.
    const where = bearingWordTo(this.state, rec.arrival)
      || gateBearingWordFor(this.state, wave, { gateGroup: rec.gateGroup })
      || BEARING_WORD[rec.gateGroup] || null;
    const text = where
      ? `${capitalize(countWord(rec.admitted))} more inbound — out of ${where}.`
      : `${capitalize(countWord(rec.admitted))} more inbound, on approach.`;
    const spoke = this._alert(
      `reinforce:${wave}:${rec.tick != null ? rec.tick : 0}`, 'warn', text, REINFORCE_TELL_TTL_S);
    if (!spoke) return false;
    this._reinforceAt = now;
    this._reinforceLines += 1;
    return true;
  },

  _onPressureTelegraph(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave < 1) return;
    const stored = payload && Number.isInteger(payload.stored) ? payload.stored : 0;
    const countText = stored > 0
      ? `${capitalize(countWord(stored))} ${pluralWord(stored, 'hostile', 'hostiles')}`
      : 'Hostile reinforcement';
    this._say('objective', `survival:w${wave}:surge:${payload && payload.tick != null ? payload.tick : 0}`, `Inbound surge. ${countText} on approach.`, 4);
  },

  /**
   * D195 — the stall watchdog's release, heard. A pressure hold that froze an owed quota is
   * lifted after nine suppressed seconds and the stream's own law resumes the round — the room
   * visibly refills after a dead lull with no other word for it, so the net says why, once per
   * wave and counted in the same budget. 'objective' like the surge telegraph: a state of the
   * round, not a danger beat. Marked on a successful speak, so a line crowded out of this wave's
   * budget can still be said by a later release instead of being lost silently.
   */
  _onStallReleased(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave < 1) return;
    if (this._stallSpokeWave === wave) return;
    const spoke = this._say('objective', `survival:w${wave}:stall`,
      'The room breathes again — the pack is inbound.', 5);
    if (spoke) this._stallSpokeWave = wave;
  },

  // ── inf-mine-field-voice ─────────────────────────────────────────────────────────────────────
  // The specialist mine layer answers the same law as every other arena system: the player should
  // be able to point at the state of the field. mines.js emits one receipt per mine as its
  // lifetime lapses (mines:expired) and one receipt when the layer is released
  // (mines:released, swarmSpecialist) — until now both vanished into silence. Each episode speaks
  // at most once per cooldown so a twelve-mine field expiring over a minute is one line, not
  // twelve; a fixed dedupe id keeps the comms layer honest; the sector-exit releaseAll (no
  // swarmSpecialist mark) stays silent, because leaving is not news.
  _mineFieldCooled(atKey, gapS, now) {
    const at = this[atKey];
    return !(Number.isFinite(at) && now >= at && now - at < gapS);
  },

  _onMineFieldThinning() {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const now = Number(this.state && this.state.simTime) || 0;
    if (!this._mineFieldCooled('_mineThinAt', MINE_FIELD_VOICE_GAP_S, now)) return;
    const spoke = this._say('objective', 'survival:mines:thin',
      'A specialist mine field is thinning.', 4);
    if (spoke) this._mineThinAt = now;
  },

  _onMineFieldReleased(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    if (payload.swarmSpecialist !== true) return;
    const now = Number(this.state && this.state.simTime) || 0;
    if (!this._mineFieldCooled('_mineGoneAt', MINE_FIELD_VOICE_GAP_S, now)) return;
    const spoke = this._say('objective', 'survival:mines:gone',
      'The specialist mines are gone from the room.', 4);
    if (spoke) this._mineGoneAt = now;
  },

  /**
   * The Hive's own counter, named the first time it works. A burst sac receipts on the bus
   * (`swarm:hiveSacKilled`) and the brood it was feeding answer through the grief cascade —
   * but nothing TOLD the player what the burst took: the tide that sac was feeding dies with
   * it, and the sacs are the room's win lever (burst them all and the wave runs dry). Once
   * per run, marked on announce (the affix law) so a wave whose budget is spent defers the
   * lesson to the next burst instead of losing it. 'objective' like the stall release — a
   * state of the room, not a danger beat. Later sacs stay silent: the lesson belonged to the
   * first burst, not a per-sac chorus.
   */
  _onHiveSacKilled(payload) {
    if (this._muted || this._sacSpoke) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave < 1) return;
    const spoke = this._say('objective', `hive-sac:w${wave}`,
      'The sac bursts — the tide it was feeding dies with it.', 4);
    if (spoke) this._sacSpoke = true;
  },

  /**
   * B5 — the wave's held-back second breath, heard. The brood reserve lands mid-wave as one
   * gate clump at the 165 wu arrival ring — the same arrival shape the pressure hold's
   * reinforcement names — and its only voice was the family telegraph, which speaks a
   * family's behavior line for ANY commitment (a mother's birth, a splitter's break) and
   * carries no count and no bearing. This is the reinforce tell's own sentence for the
   * reserve's receipt (`swarm:broodReserve`): the count and the compass word where the clump
   * landed, one per gap, sharing the reinforcement tell's small per-wave budget — they are
   * the same kind of sentence about the same kind of arrival, and the room should not spend
   * two budgets saying it. The bearing reads the landing point against the player POSITION
   * (the camera follows position only, so the compass word stays true on screen); a receipt
   * without a readable landing point still says the count. The drop may finish its budget
   * over several ticks — the gap timer coalesces that burst into one line per 8 s, exactly
   * like a reinforcement stream. Warn-sev, finite ttl, counted in the hard per-wave bound.
   */
  _onBroodReserve(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const rec = payload || {};
    const wave = rec.wave;
    if (!Number.isInteger(wave) || wave !== this._wave) return;
    const count = Number.isInteger(rec.count) && rec.count > 0 ? rec.count : 0;
    if (count <= 0) return;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    if (now - this._reinforceAt < REINFORCE_TELL_GAP_S) return;
    if (this._reinforceLines >= MAX_REINFORCE_LINES_PER_WAVE) return;
    const where = this._reserveBearingWord(rec.pos);
    const text = where
      ? `${capitalize(countWord(count))} more inbound — out of ${where}.`
      : `${capitalize(countWord(count))} more inbound, on approach.`;
    const spoke = this._alert(`reserve:${wave}`, 'warn', text, REINFORCE_TELL_TTL_S);
    if (!spoke) return;
    this._reinforceAt = now;
    this._reinforceLines += 1;
  },

  /**
   * The reserve landing's compass word against the player's position, in the gate table's
   * own shape ("the north"). Null when nothing readable stands — no player, no point, or a
   * landing under one wu from the pilot, where a compass word would be a guess.
   */
  _reserveBearingWord(pos) {
    const player = this.state && this.state.entities
      && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(this.state.playerId) : null;
    if (!player || !player.pos || !pos
      || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
    const dx = pos.x - player.pos.x;
    const dz = pos.z - player.pos.z;
    if (!Number.isFinite(dx) || !Number.isFinite(dz) || dx * dx + dz * dz < 1) return null;
    const name = playerBearingName(dx, dz);
    return name ? `the ${name}` : null;
  },

  /**
   * SWARM-07 B2 — a brood family's tell, heard. The engine emits once per cell that commits
   * to the attack language (a buried family cracking out of the rock, the mother's first
   * birth, a splitter's break), each carrying the family's authored {bark,line}. A burst of
   * cells is one warning, never a chorus: one line per family per gap, a small count per
   * wave, and the shared per-wave bound through _alert. Warn-sev on the alert lane — above
   * the chatter it must beat to be useful, below a danger line.
   */
  _onBroodTelegraph(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const familyId = payload && payload.familyId;
    const line = payload && payload.line;
    if (typeof familyId !== 'string' || !familyId) return;
    if (typeof line !== 'string' || !line) return;
    if (this._broodTeleLines >= MAX_BROOD_TELEGRAPH_LINES_PER_WAVE) return;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    const last = this._broodTeleAt.get(familyId);
    if (last != null && now - last < BROOD_TELEGRAPH_GAP_S) return;
    // Finite ttl is the alerts.js law — a persistent pill has no bus seam to clear it. The
    // stable key also coalesces a repeated tell in the arbiter instead of stacking it.
    const sev = payload.bark === 'danger' ? 'danger' : 'warn';
    if (!this._alert(`brood-telegraph:${familyId}`, sev, line, BROOD_TELEGRAPH_TTL_S)) return;
    this._broodTeleAt.set(familyId, now);
    this._broodTeleLines += 1;
  },

  /**
   * SWARM-06 §6.4 — an elite trick's first sight, named. swarmElites stamps a marked hull and
   * emits the receipt (affixes[] carries the primary plus a veteran's second), and nobody
   * listened: a shielded or volatile hostile arrived with no vocabulary for what made it
   * different. The combat net speaks the affix's own authored blurb once per run per type —
   * marked on ANNOUNCE, the same law as the counter-hints, so a wave whose budget is spent
   * defers the lesson to a later stamp instead of losing it. A veteran's two tricks are two
   * lessons: one line per affix type, never per body. Warn-sev on the alert lane, and the
   * stable key coalesces a repeated tell in the arbiter instead of stacking it.
   */
  _onAffix(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const list = payload && Array.isArray(payload.affixes) && payload.affixes.length > 0
      ? payload.affixes
      : [payload && payload.affix, payload && payload.affix2].filter((a) => typeof a === 'string');
    for (const id of list.slice(0, 4)) {
      if (this._seenAffixIds.has(id)) continue;
      if (this._affixLines >= MAX_AFFIX_LINES_PER_WAVE) return;
      const row = SWARM_AFFIX_BY_ID[id];
      // An unrecognised id is silence, never a raw identifier on the player's screen.
      if (!row) continue;
      const text = typeof row.blurb === 'string' && row.blurb
        ? `${row.name}: ${row.blurb}`
        : `${row.name} is on the field.`;
      if (!this._alert(`swarm-affix:${id}`, 'warn', text, AFFIX_TELL_TTL_S)) return;
      this._seenAffixIds.add(id);
      this._affixLines += 1;
    }
  },

  /** The lesson's held pack arriving early is still an arrival — name it, or the room fills silently. */
  _onOpeningLessonReleased(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const wave = payload && payload.wave;
    if (!Number.isInteger(wave) || wave !== this._wave) return;
    // It names no control and nothing to rope: the Rope's own line may be on the glass, and the page
    // takes back a floor line that repeats it. This one must be heard.
    this._say('objective', `survival:w${wave}:pack`, 'The pack is inbound. Anything loose is ammunition.', 4);
  },

  /**
   * Arm a single optional first-round reaction only for the ordinary T0 Foundry court.
   * Training has its own explicit openingLesson copy, Circuits have their own round contract,
   * and every other arena/variant keeps its existing introduction.
   */
  _armFirstCourtRock(wave, plan) {
    const state = this.state;
    const run = liveSurvivalRun(state);
    if (!run || wave !== 1 || run.wave !== 1 || run.ruleset !== 'swarm'
      || run.arenaId !== 'helios_core' || plan?.openingLesson || !plan?.swarm
      || plan.swarm.circuit || (Array.isArray(run.arenaMutators) && run.arenaMutators.length > 0)
      || Number(state.rockCore?.ratingT || 0) !== 0) return;
    const player = state.entities?.get?.(state.playerId);
    const generation = occupantGenerationOf(player);
    if (!player || player.alive === false || generation == null) return;
    this._firstCourtRock = {
      seed: run.seed,
      playerId: player.id,
      player,
      generation,
      targetId: null,
      target: null,
      targetGeneration: null,
      targetKind: null,
      consumed: false,
    };
  },

  /**
   * Arm only from the player's real latch to a generation-stamped Swarm arena debris rock (the gate
   * court's stockpile rocks included) or a hostile wave-one hull.
   */
  _onFirstCourtRockLatched(payload) {
    const track = this._firstCourtRock;
    const state = this.state;
    const run = liveSurvivalRun(state);
    if (!track || !payload || payload.sourceId !== track.playerId) return;
    const player = state.entities?.get?.(state.playerId);
    if (!run || run.seed !== track.seed || run.ruleset !== 'swarm' || run.wave !== 1
      || !['wave_intro', 'active'].includes(run.phase) || state.mode !== 'flight'
      || !player || player !== track.player || player.alive === false
      || occupantGenerationOf(player) !== track.generation) {
      this._firstCourtRock = null;
      return;
    }

    // A newer player latch supersedes an earlier sling. Never attribute a later, unrelated mass
    // to the court rock that happened to be on the line first.
    track.targetId = null;
    track.target = null;
    track.targetGeneration = null;
    track.targetKind = null;
    const mass = state.entities?.get?.(payload.targetId);
    if (!mass || mass.alive === false) return;
    const kind = firstCourtMassKind(state, mass, player.team);
    if (!kind) return;
    track.targetId = mass.id;
    track.target = mass;
    track.targetGeneration = occupantGenerationOf(mass);
    track.targetKind = kind;
  },

  /**
   * A low-priority, one-shot acknowledgement of the real contact—not a damage claim or a prompt.
   * The observer's emitted object must be the exact current read-model receipt in this tick. The
   * player/rock generations bind it to the latch, and live hostile identity rejects nearby scenery,
   * recycled ids and stale/posthumous deliveries. No update-loop scan is added.
   */
  _onFirstCourtRockImpact(payload) {
    const track = this._firstCourtRock;
    const state = this.state;
    if (!track || track.consumed || !payload || typeof payload !== 'object'
      || FIRST_COURT_IMPACT_RECEIPTS.has(payload)) return;
    const record = state.player?.masslineImpacts;
    if (record?.latest !== payload || !Array.isArray(record.impacts) || !record.impacts.includes(payload)
      || !Number.isFinite(state.simTime) || payload.time !== state.simTime
      || !Number.isFinite(state.tick) || payload.tick !== state.tick) return;
    // A real receipt is consumed once even when it proves unrelated or no voice slot remains.
    FIRST_COURT_IMPACT_RECEIPTS.add(payload);

    const run = liveSurvivalRun(state);
    if (!run || run.seed !== track.seed || run.ruleset !== 'swarm' || run.wave !== 1
      || run.arenaId !== 'helios_core' || run.phase !== 'active' || state.mode !== 'flight'
      || (Array.isArray(state.ui?.screenStack) && state.ui.screenStack.length > 0)) return;
    const player = state.entities?.get?.(state.playerId);
    if (!player || player !== track.player || player.alive === false
      || occupantGenerationOf(player) !== track.generation) return;
    if (payload.targetId !== track.targetId || payload.victimId === payload.targetId
      || (payload.slung !== true && payload.slung !== false)) return;
    const mass = state.entities?.get?.(payload.targetId);
    if (!mass || mass !== track.target || mass.alive === false
      || occupantGenerationOf(mass) !== track.targetGeneration
      || firstCourtMassKind(state, mass, player.team) !== track.targetKind) return;
    const victim = state.entities?.get?.(payload.victimId);
    if (!victim || victim.alive === false || (victim.type !== 'ship' && victim.type !== 'drone')
      || occupantGenerationOf(victim) == null
      || !isHostileToPlayer(victim, player.team, state)
      || victim.data?.runCohort !== 'survival' || victim.data?.runWave !== 1) return;
    const enemyId = victim.data?.lootTableId;
    const enemy = typeof enemyId === 'string' ? ENEMY_BY_ID.get(enemyId) : null;
    if (!enemy) return;

    track.consumed = true;
    // Keep one slot for the result line. Bark (50) yields to objective/clear (60), tutorial (70),
    // and danger (80/110); a busy or nearly-full wave simply stays quiet.
    if (this._linesThisWave >= MAX_LINES_PER_WAVE - 1) return;
    this._say('bark', 'survival:w1:court-impact', firstCourtStrikeLine(track.targetKind, enemy), 3);
  },

  /**
   * A debris rock or wave-one hostile the pilot threw (Telekinesis, or let go from a Rope swing)
   * striking a wave-one hostile counts the same as a Rope whip impact.
   */
  _onFirstCourtRockCollision(payload) {
    const track = this._firstCourtRock;
    const state = this.state;
    if (!track || track.consumed || !payload || typeof payload !== 'object'
      || FIRST_COURT_IMPACT_RECEIPTS.has(payload)) return;
    if (!Number.isFinite(state.tick) || payload.tick !== state.tick) return;
    const prov = payload.provenance;
    if (!prov || prov.actorId !== track.playerId || !isPlayerThrowTag(prov.tag)) return;
    FIRST_COURT_IMPACT_RECEIPTS.add(payload);

    const run = liveSurvivalRun(state);
    if (!run || run.seed !== track.seed || run.ruleset !== 'swarm' || run.wave !== 1
      || run.arenaId !== 'helios_core' || run.phase !== 'active' || state.mode !== 'flight'
      || (Array.isArray(state.ui?.screenStack) && state.ui.screenStack.length > 0)) return;
    const player = state.entities?.get?.(state.playerId);
    if (!player || player !== track.player || player.alive === false
      || occupantGenerationOf(player) !== track.generation) return;

    if (payload.otherId === payload.targetId) return;
    const mass = state.entities?.get?.(payload.otherId);
    if (!mass || mass.alive === false) return;
    const kind = firstCourtMassKind(state, mass, player.team);
    if (!kind) return;
    if (payload.otherGeneration != null && payload.otherGeneration !== occupantGenerationOf(mass)) return;
    const victim = state.entities?.get?.(payload.targetId);
    if (!victim || (victim.alive === false && payload.targetKilled !== true)
      || (victim.type !== 'ship' && victim.type !== 'drone')
      || occupantGenerationOf(victim) == null) return;
    if (payload.targetGeneration != null && payload.targetGeneration !== occupantGenerationOf(victim)) return;
    if (!isHostileToPlayer(victim, player.team, state)
      || victim.data?.runCohort !== 'survival' || victim.data?.runWave !== 1) return;
    const enemy = ENEMY_BY_ID.get(victim.data?.lootTableId);
    if (!enemy) return;

    track.consumed = true;
    if (this._linesThisWave < MAX_LINES_PER_WAVE - 1) {
      this._say('bark', 'survival:w1:court-impact', firstCourtStrikeLine(kind, enemy), 3);
    }
  },

  /**
   * The wave-10 boss gets a real arrival: its own authored telegraph, a camera beat, and a danger
   * alert — fired when the hull actually exists, not when the wave nominally opens.
   *
   * Gated on the PLAN objective being 'boss' as well as the hull carrying the boss record, so an ordinary
   * wave that happens to field something heavy never borrows the boss beat.
   */
  _tryBossArrival(wave, enemyId, rec) {
    if (this._bossAnnouncedWave === wave) return false;
    if (this._planWave !== wave) return false;
    const plan = this._plan;
    if (!plan || !plan.objective || plan.objective.kind !== 'boss') return false;
    if (!rec || !rec.boss) return false;

    this._bossAnnouncedWave = wave;
    // The boss's counterHint is a near-restatement of its telegraph ("cross the bow"), so the
    // arrival CONSUMES the hint. Two lines saying one thing is the wall of text this system exists
    // to avoid.
    this._hintedEnemyIds.add(enemyId);

    // sev 'danger' → alerts.js announce() at priority 110, above every other channel. One line.
    this._alert('survival_boss', 'danger', bossArrivalLine(enemyId), 5);
    return true;
  },

  /** Teach an archetype's counter the first time it is really on the field, once per run. */
  _tryCounterHint(enemyId) {
    const run = liveSurvivalRun(this.state);
    if (run && run.ruleset === 'swarm' && this._wave === 1) {
      this._hintedEnemyIds.add(enemyId);
      return;
    }
    if (this._hintedEnemyIds.has(enemyId)) return;
    if (this._hintsThisWave >= MAX_HINTS_PER_WAVE) return;
    // The boss is on the field: its card and bar are the one callout. A tip about a lesser hull
    // waits for a calmer wave (not marked as told) instead of talking over the boss.
    if (this._bossAnnouncedWave === this._wave) return;
    const text = hintTextFor(enemyId, this.state);
    if (!text) return;
    // DEMO-SWARM-TUTOR-1 (owner demo 2026-11-23): inside a Swarm run this lesson is a teaching
    // CARD, not a voice line. It used to speak on the tutorial channel, which the one-voice floor
    // draws top-right — so it landed beside the round brief and the power caption on the first
    // frame of control. It now hands the card to the Swarm teaching lane (src/ui/swarmTeaching.js),
    // which shows one at a time in the margin and retires it when the mechanic is used. The card is
    // still one line inside this wave's budget, and still once per archetype per run.
    if (this._swarmTeach(enemyId, text)) {
      this._hintedEnemyIds.add(enemyId);
      this._hintsThisWave += 1;
      return;
    }
    // 'tutorial' (70) — voiceArbiter.js:40 calls this channel "first-hour teaching", which is
    // exactly what a counter-hint is. It preempts objective and chatter, yields to danger.
    if (!this._say('tutorial', `survival:hint:${enemyId}`, text, 7)) return;
    this._hintedEnemyIds.add(enemyId);
    this._hintsThisWave += 1;
  },

  /**
   * Hand a first-sighting lesson to the Swarm teaching lane as a card. True when the run is Swarm
   * and the card was offered; false in the Gauntlet or in an endless non-Swarm run, which keep the
   * voice line. The line is split at the hull name's own colon (hintTextFor authors "Name: lesson")
   * so the card carries a name and a sentence ("Wasp Swarmer" / "Light enough to throw — …")
   * instead of one long run-on.
   */
  _swarmTeach(enemyId, text) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.ruleset !== 'swarm') return false;
    if (!this.bus || typeof this.bus.emit !== 'function') return false;
    const at = text.indexOf(': ');
    const title = at > 0 ? text.slice(0, at) : '';
    const line = at > 0 ? text.slice(at + 2) : text;
    const mechanic = SWARM_TEACH_MECHANIC_BY_ENEMY[enemyId] || '';
    this.bus.emit('swarm:teach', {
      id: `swarm:teach:${enemyId}`,
      mechanic,
      kicker: 'New contact',
      title,
      line,
    });
    return true;
  },

  _plateSuffix() {
    return this._plateTheftStatus === 'secured' ? ' Plate kept.'
      : this._plateTheftStatus === 'stolen' || this._plateTheftStatus === 'lost'
        ? " Plate's gone." : '';
  },

  _onPlateTheft(payload) {
    if (payload?.wave !== this._wave || this._muted) return;
    if (payload.runToken !== this.state?.run?.retireToken) return;
    this._plateTheftStatus = payload.status;
    if (payload.status === 'targeted') {
      if (this._plateTheftWarned) return;
      this._plateTheftWarned = this._say('objective', `survival:w${this._wave}:plate`,
        "They're on the plate.", 5);
      return;
    }
    // 'secured' arrives during the arena's wave-clear teardown — after this system's own
    // clear line was already composed. Re-saying the same line id lets the voice arbiter
    // replace the queued verdict in place, so the resolved bank rides the same line.
    const suffix = this._plateSuffix();
    const clear = this._lastClearLine;
    if (suffix && clear && clear.wave === this._wave && !clear.suffixed) {
      clear.suffixed = true;
      this._say('objective', clear.id, clear.text + suffix, 4);
    }
  },

  _onWaveCleared(payload) {
    if (this._muted) return;
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    const rec = payload || {};
    const wave = rec.wave;
    if (!Number.isInteger(wave) || wave !== this._wave) return;
    if (this._closedWave === wave) return;
    this._closedWave = wave;
    if (wave === 1) this._firstCourtRock = null;

    if (rec.starved === true) {
      // The cap admitted nothing, so the wave resolved without a fight. Saying "clear" here would
      // be a lie the player has no way to catch.
      this._say('alert', `survival:w${wave}:starved`, `${run.ruleset === 'swarm' ? 'Round' : 'Wave'} ${wave} closed empty. Nothing came in.`, 6);
      return;
    }
    // The commander round already wrote the named kill line. Say that, not a generic clear.
    const namedDown = typeof rec.killWord === 'string' ? rec.killWord.trim() : '';
    if (namedDown) {
      this._say('objective', `survival:w${wave}:down`, namedDown, 12, { force: true });
      return;
    }
    // The stencilled tally owns every Swarm round-clear announcement.
    if (run.ruleset === 'swarm') return;
    // Prefer actual kills when the receipt names them. Admissions count bodies fielded.
    const killed = Number.isInteger(rec.killed) && rec.killed >= 0 ? rec.killed : null;
    const admitted = Number.isInteger(rec.admitted) && rec.admitted > 0 ? rec.admitted : 0;
    const tallyCount = killed != null ? killed : admitted;
    const survived = rec.completionKind === 'duration';
    const verb = survived ? 'survived' : 'clear';
    const tally = tallyCount > 0 ? ` ${capitalize(countWord(tallyCount))} down.` : '';
    const text = `Wave ${wave} ${verb}.${tally}`;
    const plate = this._plateSuffix();
    this._lastClearLine = { wave, id: `survival:w${wave}:clear`, text, suffixed: !!plate };
    this._say('objective', `survival:w${wave}:clear`, `${text}${plate}`, 4);
  },

  _onLevelUp(payload) {
    if (this._muted) return;
    if (!liveSurvivalRun(this.state)) return;
    const level = payload && payload.level;
    if (!Number.isInteger(level) || level < 1) return;
    // 'info' (10) — good news that must never out-shout a threat. It surfaces when the net is quiet.
    this._say('info', `survival:level:${level}`, `Level ${level}.`, 3);
  },

  _onTransitioned(payload) {
    const phase = payload && payload.phase;
    if (phase && !['arena_intro', 'wave_intro', 'active'].includes(phase)) this._firstCourtRock = null;
    // 'victory' is a TERMINAL phase that emits no run:ended (uiRoot.js:1003), so run:ended alone
    // would leave a won run's announcer live. Both terminal phases mute.
    if (phase === 'victory' || phase === 'ended') {
      this._muted = true;
      return;
    }
    // A fresh wave_intro means the previous wave's line budget is spent and gone.
    if (phase === 'wave_intro') this._hintsThisWave = 0;
    // FB-025 — the arena intro beat is armed on entry and its completion emitted from update()
    // at the authored window end. The machine's floor covers a muted or absent announce.
    if (phase === 'arena_intro') {
      this._arenaIntroArmed = true;
      this._arenaIntroTicks = 0;
    }
  },

  /**
   * FIGHT-02 — the world's capital-boss defeat is announced by this same voice. The dreadnought
   * POI fight happens outside a survival run, so this path bypasses the run gate and the
   * per-wave budget on purpose; it is still one line, deduped per defeat record, and only when
   * the player's own kill produced it.
   */
  _onBossDefeated(payload) {
    if (this._muted || !payload) return;
    if (payload.killerId !== (this.state && this.state.playerId)) return;
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const key = `${payload.sectorId || '?'}:${payload.poiId || '?'}`;
    if (this._bossDefeatedKeys.has(key)) return;
    this._bossDefeatedKeys.add(key);
    const name = typeof payload.poiName === 'string' && payload.poiName ? payload.poiName : 'The capital signature';
    this.bus.emit('voice:say', {
      channel: 'objective',
      id: `boss:defeated:${key}`,
      text: `${name} is down.`,
      ttl: 6,
    });
  },
};

export default survivalAnnounce;
