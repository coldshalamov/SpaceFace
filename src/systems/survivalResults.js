// Survival results owner (PQ-133 / CRU-018).
//
// Watches a run so the end of it can be EXPLAINED: how far it got, what it earned, and — when the
// player dies — what killed them, from the receipts combat already builds. It ends the run on the
// player's death, and assembles the summary the results surface reads.
//
// It never writes state.run (runSession owns that), never spawns, and never ticks.

import { COLLISION_CONSEQUENCE_LIMITS } from '../combat/impulseKernel.js';
import { runOwnsReward } from '../combat/rewardEligibility.js';
import { attackerLabel, physicalWeaponLabelFromDamage, weaponLabel } from '../combat/playerDefeat.js';
import { HAUL_BALL_TAG, HAUL_THROW_TAG, haulKillTag } from '../combat/killCausality.js';
import { liveSurvivalRun } from '../core/runState.js';
import { SWARM_RULESET, isSwarmBossWave } from '../data/swarmMode.js';
import { isSwarmRankCardId, swarmRunRank, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID,
  SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_TRAITS } from '../data/swarmRanks.js';
import { survivalEndlessTwistsFor, survivalEndlessTwistOffsetForSeed } from '../data/survivalWaves.js';
import { swarmZoneIndexFor } from '../data/swarmLadder.js';
import { SURVIVAL_ARC_LENGTH } from '../data/survivalActs.js';
import { swarmRigLedger } from '../data/swarmCrossover.js';
import { attackModifiersFromFit } from '../combat/adventureAttackReaders.js';
import { pinSwarmRank, noteAdventureDeath, noteCrucibleSettlementOwed, recordRulesFor, settleCrucibleRun,
  beginCrucibleSettlementRun, clearPendingCrucibleSettlement, clearSwarmResume, pendingCrucibleSettlement } from './survivalRecords.js';
import { circuitSummaryFor } from './survivalCircuit.js';
import { challengeFromRun } from './survivalMutators.js';
import { currentStuntRunRules, recordSimulationAssistProfile } from '../combat/stuntRunRules.js';
import { normalizeGameSpeed } from '../core/timeEffects.js';
import { enemyTellJobFor, ENEMY_JOB_WORDS } from '../data/enemyJobs.js';
import { SWARM_AFFIX_BY_ID } from '../data/swarmThreats.js';
import { haulWordFor } from '../data/haul.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { TRICK_DEFINITIONS, stuntRelay } from '../combat/stuntRecognition.js';
import { captureKillReplay } from './killReplay.js';
import { KILLCAM_RELAY_AFTERMATH_SAMPLES, KILLCAM_SAMPLE_STRIDE, killcamSampleSeq, retainedRelayTape } from '../sim/killcamTape.js';
import { thinBlackBoxTape } from '../sim/blackBoxTape.js';
import { normalizeRunShareWreck } from '../core/runShareCode.js';
import { counted } from '../core/numberFormat.js';


/** How many recent hits on the player the summary keeps. Bounded: this is a ring, not a log. */
export const DAMAGE_TRAIL_LENGTH = 8;
// Dead contacts keep their names this long on the run — covers the longest realistic
// post-mortem ordnance flight, not an identity archive.
const RECENT_KILLER_LABEL_MAX = 96;

function killerAnswer(data) {
  const affix = SWARM_AFFIX_BY_ID[data?.swarmAffix];
  if (affix) return affix.answer || affix.name + ' · ' + affix.blurb;
  return ENEMY_JOB_WORDS[enemyTellJobFor(data)]?.answer || null;
}

function relayLabel(state, id, fallback) {
  const label = attackerLabel(state, id);
  if (label !== 'Unknown contact' && label !== 'Ship' && label !== 'Projectile') return label;
  return fallback && fallback !== String(id) ? fallback : label === 'Unknown contact' ? null : label;
}

/** How many telegraphed tells before a death the summary keeps. Bounded ring, same as damage. */
export const TELEGRAPH_TRAIL_LENGTH = 16;

/** How many story moments a result carries. Bounded: a column of sentences, not a log. */
export const DEATH_MOMENT_LIMIT = 5;

// playerDefeat.impactDirection() speaks in enum words (FRONT, AFT, PORT, STARBOARD, CONTACT,
// UNKNOWN). The headline is the first line of the results screen, so it speaks the way a pilot
// does: "from astern", never "from AFT", and an unknown bearing is simply not mentioned.
const BEARING_WORDS = Object.freeze({
  FRONT: ' head-on', AFT: ' from astern', PORT: ' from port', STARBOARD: ' from starboard',
  CONTACT: ' at point-blank range', UNKNOWN: '',
});

function bearingPhrase(direction) {
  if (!direction) return '';
  const key = String(direction).toUpperCase();
  if (Object.prototype.hasOwnProperty.call(BEARING_WORDS, key)) return BEARING_WORDS[key];
  return ` from ${String(direction).toLowerCase()}`;
}

/**
 * Turn the defeat receipt combat already builds into one plain sentence a player can act on.
 * Exported so a check can assert the wording without a DOM or a live run.
 */
export function deathSentence(receipt, context = {}) {
  if (!receipt) return 'The run ended.';
  const stage = Number.isInteger(context.wave) && context.wave > 0
    ? ` on ${context.rounds ? 'round' : 'wave'} ${context.wave}` : '';
  if (receipt.physicalLabel === 'arena impact') {
    const surface = receipt.context === 'arena_slam' && receipt.source?.kind === 'environment'
      ? receipt.source.label : null;
    const impact = surface ? `A collision with the ${surface}` : 'An arena collision';
    return `${impact} destroyed your ship${stage}.`;
  }
  const attacker = receipt.attacker || (receipt.source && receipt.source.label) || 'Something';
  const environmental = receipt.source && receipt.source.kind === 'environment';
  const weapon = !environmental && receipt.weapon ? ` with its ${receipt.weapon}` : '';
  const direction = bearingPhrase(receipt.direction);
  const layer = receipt.dominantLayer === 'hull'
    ? 'through the hull'
    : `through your ${receipt.dominantLayer || 'hull'}`;
  return `${attacker} killed you${stage}${direction}${weapon}, ${layer}.`;
}

/** Structured stop reason (PQ-133.02 shared-change #6): `aborted` alone cannot tell a
 * player quitting from the arena failing to build a wave. Resolved in two places: from
 * the `run:ended` payload in `_onRunEnded`, then again from `run.result.reason` in
 * `_publish` with the owner's latch as fallback — the publish-time resolution is what
 * survives a stale latch, and its tests pin the precedence.
 *
 * Returns null only when nothing recorded any cause (an ended run with no reason and no
 * prior latch). Null is legal: consumers must treat it as "ended, cause unrecorded",
 * never as a specific exit. A known specific cause (`wave_plan_failed`, `player_death`)
 * always wins over the generic 'player_exit' default, whether it arrives as `reason` or
 * as `fallback` — but a stale terminal latch (`victory`, `extracted`) never overrides a
 * contradictory outcome, and an unknown fallback string degrades to 'player_exit' rather
 * than leaking into the closed union. */
export function stopReasonFor(outcome, reason, fallback = null) {
  if (reason === 'player_retired' && outcome === 'aborted') return 'player_retired';
  if (outcome === 'victory') return 'victory';
  if (outcome === 'extracted') return 'extracted';
  const specific = reason === 'wave_plan_failed' || reason === 'player_death' ? reason
    : (fallback === 'wave_plan_failed' || fallback === 'player_death' ? fallback : null);
  if (specific) return specific;
  // An 'extracted' reason on a defeat is a contradictory payload, not an extraction —
  // the outcome wins and the reason degrades to a generic exit.
  if (reason === 'extracted' && outcome !== 'defeat') return 'extracted';
  if (typeof reason === 'string' && reason.length > 0) return 'player_exit';
  if (typeof fallback === 'string' && fallback.length > 0) return 'player_exit';
  return null;
}

/** The one-line reason a run ended when nothing killed the player. */
export function outcomeSentence(outcome, context = {}) {
  const unit = context.rounds ? 'round' : 'wave';
  const wave = Number.isInteger(context.wave) && context.wave > 0 ? context.wave : 0;
  if (outcome === 'victory') return `All ${wave || SURVIVAL_ARC_LENGTH} ${unit}s cleared. The arena is empty.`;
  if (outcome === 'extracted') {
    return wave
      ? `You extracted at ${unit} ${wave} with the haul you had.`
      : 'You extracted with the haul you had.';
  }
  if (outcome === 'aborted' && context.retired) return wave ? `You retired at ${unit} ${wave}.` : 'You retired before the run finished.';
  if (outcome === 'aborted') return 'You left the arena before the run finished.';
  return wave ? `The run ended on ${unit} ${wave}.` : 'The run ended.';
}

/* --- PQ-174.06: death names its cause and the telegraph the player missed. ------------------
 *
 * A cause is a physical fact — WHAT hit the player, with WHAT, from WHERE, through WHICH
 * layer — never "you were killed by an Elite". A telegraph is the tell that preceded it
 * with its lead time in milliseconds. Both are pure builders over data the run already
 * recorded, so a check can assert them without a DOM or a live run.
 * ----------------------------------------------------------------------------------------- */

/** Player words for the telegraph kinds the sim actually emits. An unknown kind is humanised
 * from its id — never dropped to a generic fallback. */
export const TELEGRAPH_WORDS = Object.freeze({
  weapon_charge: 'Weapon charge',
  broadside_charge: 'Broadside charge',
  swarmer_vent: 'Swarmer vent',
  broadside_desperation: 'Desperation battery',
  attach_spool: 'Attack spool-up',
  field_spool: 'Drag-field spool',
  wake_mines: 'Mine wake',
});

export function telegraphWord(kind) {
  if (typeof kind === 'string' && kind.length > 0) {
    const known = TELEGRAPH_WORDS[kind];
    if (known) return known;
    const words = String(kind).replace(/^(ai|doctrine)_/, '').split('_').filter(Boolean)
      .map((word) => (word.length === 1 ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)))
      .join(' ');
    if (words) return words;
  }
  return 'Incoming fire';
}

/** A generic "you died" — the one phrase a death story is forbidden to fall back to. */
export function isGenericYouDied(text) {
  const line = String(text || '').trim();
  if (!line) return true;
  return /\byou died\b/i.test(line);
}

/**
 * Closing speed of the killer toward the player, in hull lengths per second.
 * Positive is approaching. Null when either hull is missing a position.
 */
export function hullClosingSpeed(player, killer) {
  if (!player || !killer || !player.pos || !killer.pos) return null;
  const dx = Number(killer.pos.x) - Number(player.pos.x);
  const dz = Number(killer.pos.z) - Number(player.pos.z);
  const dist = Math.hypot(dx, dz);
  const pvx = Number(player.vel && player.vel.x) || 0;
  const pvz = Number(player.vel && player.vel.z) || 0;
  const kvx = Number(killer.vel && killer.vel.x) || 0;
  const kvz = Number(killer.vel && killer.vel.z) || 0;
  const closingWu = dist > 1e-6 ? -((kvx - pvx) * dx + (kvz - pvz) * dz) / dist : 0;
  const hull = Math.max(1, (Number.isFinite(Number(player.radius)) ? Number(player.radius) : 2) * 2);
  return { wuPerS: closingWu, hullsPerS: closingWu / hull };
}

export function closingSpeedPhrase(receipt) {
  const recorded = receipt?.closingHullsPerS;
  if (recorded == null) return '';
  const hulls = Number(recorded);
  if (!Number.isFinite(hulls)) return '';
  if (hulls <= 0.05) return ' · not closing';
  return ` · closing ${hulls.toFixed(1)} hulls/s`;
}

/**
 * The physical fact of a death, as one line. Never the generic "you died": with a receipt it
 * names attacker, weapon, bearing and layer; with only a damage trail it names the weapon fire
 * that took the ship apart; with nothing at all it says the fire was unidentified rather than
 * pretending a cause exists.
 */
export function deathCauseText(receipt, trail = []) {
  if (receipt && typeof receipt === 'object') {
    const rawAttacker = receipt.attacker || (receipt.source && receipt.source.label) || '';
    const attackerNamed = rawAttacker && rawAttacker !== 'Unidentified attacker' && rawAttacker !== 'Unknown contact';
    const attacker = attackerNamed ? rawAttacker
      : (receipt.physicalLabel ? receipt.physicalLabel[0].toUpperCase() + receipt.physicalLabel.slice(1) : 'Enemy fire');
    // SFQ-B058 — a known gun reads as its name; a physical kill (whip, thrown
    // mass, collision slam) reads as the plain-word impact label the defeat
    // receipt resolved, never 'unidentified weapon'.
    const physicalFallback = physicalWeaponLabelFromDamage(receipt)
      || (typeof receipt.weapon === 'string' && receipt.weapon && !receipt.weapon.includes('_')
        ? receipt.weapon : null);
    // 04_SWARM.md §8 — the killer is never unnamed: with no weapon the line falls
    // back to the attacking hull's own display name, and the last resort stays plain
    // words rather than "unidentified weapon" or "Unidentified attacker".
    const hullName = attackerNamed ? attacker : null;
    const weapon = receipt.source?.kind === 'environment'
      ? receipt.physicalLabel || 'Environmental impact'
      : receipt.weapon || physicalFallback || hullName || 'direct fire';
    const direction = receipt.direction || 'bearing unknown';
    const layer = receipt.dominantLayer || 'hull';
    return `${attacker} · ${weapon} · ${direction}${closingSpeedPhrase(receipt)} · ${layer} breach`;
  }
  const entries = Array.isArray(trail) ? trail.filter((e) => e && typeof e === 'object') : [];
  if (entries.length) {
    const byWeapon = new Map();
    for (const entry of entries) {
      const id = typeof entry.weaponId === 'string' && entry.weaponId ? entry.weaponId : null;
      byWeapon.set(id, (byWeapon.get(id) || 0) + 1);
    }
    const top = [...byWeapon.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return `${top ? weaponLabel(top) : 'Crossfire'} took you apart — no single hull to name.`;
  }
  return 'Enemy fire took you apart — no single hull to name.';
}

/**
 * What the player could have done about it. Enumerated from the receipt's own fields — the
 * bearing decides the advice, and a death with no bearing falls back to the one true general
 * rule: the warning is the weapon, so move when a tell opens.
 */
export function counterplayFor(receipt) {
  if (receipt?.source?.kind === 'environment' || receipt?.physicalLabel === 'arena impact') {
    return 'Leave room to brake and turn clear of solid bodies and environmental hazards.';
  }
  const dir = String((receipt && receipt.direction) || '').toUpperCase();
  if (dir === 'AFT') return 'It killed from astern — clear your six before the next pass.';
  if (dir === 'PORT' || dir === 'STARBOARD') return 'It killed from the flank — keep turning so no lane sits still.';
  if (dir === 'FRONT') return 'It came off the bow — meet it head-on or break sideways early.';
  if (dir === 'CONTACT') return 'Point-blank kill — keep separation while the tell is open.';
  return 'Break line of sight the moment a tell opens — the warning is the weapon.';
}

/**
 * Resolve the telegraph a death names, with its lead time in milliseconds.
 *
 * Three sources, in order: (1) a witnessed tell from the killer — an `ai:telegraph` the run
 * recorded before the death; (2) the incoming fire itself — earlier hits in the damage trail
 * are the warning the player was already taking; (3) the wave inbound — the run's own start
 * of the current wave. One of the three always resolves, so no death ever falls back to a
 * generic "you died".
 */
export function resolveDeathTelegraph({
  receipt = null,
  damageTrail = [],
  telegraphTrail = [],
  wave = 0,
  waveStartSimTime = null,
  deathSimTime = 0,
} = {}) {
  const death = Number.isFinite(deathSimTime) ? deathSimTime : 0;
  const killerId = receipt && (receipt.killerId ?? receipt.attackerId
    ?? (receipt.source && receipt.source.entityId));
  const tells = Array.isArray(telegraphTrail) ? telegraphTrail : [];
  const matchTell = (onlyKiller) => {
    for (let i = tells.length - 1; i >= 0; i -= 1) {
      const tell = tells[i];
      if (!tell || typeof tell !== 'object') continue;
      if (!Number.isFinite(tell.simTime) || tell.simTime > death || death - tell.simTime > 6) continue;
      if (onlyKiller) {
        if (killerId == null) continue;
        if (tell.attackerId !== killerId) continue;
      }
      return tell;
    }
    return null;
  };
  // Known killer: their tell only. Any other ship's tell is not the miss that killed you.
  // Unknown killer: the most recent tell still names a warning rather than "you died".
  // An environmental death (a rock, a collision, a hazard) has no ship behind it: borrowing the
  // latest ship's engine flare would print "Environmental hazard's tell was engine flare".
  const environmental = receipt?.source?.kind === 'environment' || receipt?.physicalLabel === 'arena impact';
  const witnessed = environmental ? null : matchTell(true) || (killerId == null ? matchTell(false) : null);
  if (witnessed && Number.isFinite(witnessed.simTime)) {
    return {
      name: telegraphWord(witnessed.kind),
      leadTimeMs: Math.max(0, Math.round((death - witnessed.simTime) * 1000)),
      source: 'witnessed',
    };
  }
  const hits = Array.isArray(damageTrail) ? damageTrail.filter((e) => e && typeof e === 'object') : [];
  const timed = hits.filter((e) => Number.isFinite(e.simTime) && e.simTime < death
    && death - e.simTime <= 4 && !environmental && !e.causeLabel
    && (killerId == null || e.attackerId === killerId));
  const first = timed.length ? timed.reduce((a, b) => (a.simTime <= b.simTime ? a : b)) : null;
  if (first) {
    const counts = new Map();
    for (const hit of timed) {
      const id = typeof hit.weaponId === 'string' && hit.weaponId ? hit.weaponId : null;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    // 04_SWARM.md §8 — the warning still names what fired when the trail carries no
    // weapon id: the attacking hull's own display name, else plain fire.
    const firing = top ? weaponLabel(top)
      : (receipt && typeof receipt.attacker === 'string' && receipt.attacker
        && receipt.attacker !== 'Unknown contact' ? receipt.attacker : null);
    return {
      name: `Taking ${firing ? `${firing} ` : ''}fire`,
      leadTimeMs: Math.max(0, Math.round((death - first.simTime) * 1000)),
      source: 'incoming-fire',
    };
  }
  // A round announcement is not a warning for a particular attack. Absence of a matched
  // tell is useful information; do not invent thirty seconds of reaction time.
  return { name: null, leadTimeMs: null, source: 'unrecorded' };
}

/**
 * The run told as a story: sentences with numbers, each from tracked telemetry. Fixed priority
 * order, bounded length. A run with nothing tracked tells nothing — null-safe throughout.
 */
/**
 * Every hit names its source (04_SWARM.md §8: "the damage owner must always know its source").
 * A hit with no weapon and no recognised physical tag is named from what the packet does carry:
 * its origin kind (a hazard, a brood, a blast), else the attacker's body (a ram), else its
 * damage channel. Never null, so the plate can never print "?" or "Unknown weapon".
 */
const HIT_ORIGIN_WORDS = Object.freeze({
  hazard_radiation: 'radiation', hazard_debris: 'flying debris', swarm_brood: 'brood swarm',
  hull_burst: 'hull burst', deep_core_gas: 'core gas', collision: 'collision', bomb: 'blast',
  mine: 'mine', storm_discharge: 'lightning', swarm_tap_hot_core: 'hot core', material_blast: 'blast',
  light_cookoff: 'cook-off blast', fuel_cell_cook: 'fuel cell blast', volatile_exposure_rupture: 'rupture',
  tumble_rake: 'tumbling wreck', thrown_mass: 'thrown mass', impulse_charge: 'blast', status: 'burn',
  salvage_reactor: 'reactor blast', salvage_core: 'core blast', freight: 'freight', crusher: 'crusher',
  furnace: 'furnace', traffic_service: 'traffic', planet_reentry: 'reentry heat',
});
/** A kill by the pilot's own ball is named by it on Run Over, whatever body the ball was. */
const BALL_KILL_ROW = Object.freeze({
  [HAUL_BALL_TAG]: Object.freeze({ name: 'Wrecking Ball', trickId: 'wrecking_ball', family: 'tether' }),
  [HAUL_THROW_TAG]: Object.freeze({ name: 'Thrown Ball', trickId: null, family: 'tether' }),
});
const HIT_CHANNEL_WORDS = Object.freeze({
  kinetic: 'impact', thermal: 'heat', ion: 'ion fire', plasma: 'plasma', phase: 'phase fire',
});
export function hitSourceFallback(packet = {}, attackerName = null) {
  const record = packet && typeof packet === 'object' ? packet : {};
  const origin = record.origin && typeof record.origin === 'object' ? record.origin : null;
  const kind = origin && (origin.kind || origin.tag);
  if (typeof kind === 'string' && HIT_ORIGIN_WORDS[kind]) return HIT_ORIGIN_WORDS[kind];
  if (typeof kind === 'string' && /hazard|machin|furnace|crush|press/.test(kind)) return 'the room';
  const named = typeof attackerName === 'string' && attackerName
    && attackerName !== 'Unknown contact' && attackerName !== 'Environmental hazard' && attackerName !== 'Own ship';
  if (named && (record.type === 'kinetic' || !record.type)) return 'ram';
  return HIT_CHANNEL_WORDS[record.type] || 'impact';
}

/** The run's one best moment, structured: a room kill, else a chain, else a busy round. */
export function bestMomentFor({ stuntKills = [], bestChain = 0, chainWave = null, waveStats = [], bestHaul = null } = {}) {
  const haulCount = bestHaul && Number.isFinite(bestHaul.count) ? bestHaul.count : 0;
  if (haulCount >= 3) {
    return {
      kind: 'haul', count: haulCount, word: haulWordFor(haulCount),
      wave: Number.isInteger(bestHaul.wave) && bestHaul.wave > 0 ? bestHaul.wave : null,
    };
  }
  let best = null;
  for (const row of Array.isArray(stuntKills) ? stuntKills : []) {
    if (!row || typeof row !== 'object') continue;
    if (!best || (Number(row.points) || 0) > (Number(best.points) || 0)) best = row;
  }
  if (best) {
    return { kind: 'stunt', trickId: best.trickId || null, name: best.name || null,
      victim: typeof best.victim === 'string' && best.victim ? best.victim : null,
      wave: Number.isInteger(best.wave) && best.wave > 0 ? best.wave : null };
  }
  const chain = Number(bestChain) || 0;
  if (chain >= 5) return { kind: 'chain', count: chain, wave: Number.isInteger(chainWave) && chainWave > 0 ? chainWave : null };
  let top = null;
  for (const entry of Array.isArray(waveStats) ? waveStats : []) {
    if (entry && (Number(entry.kills) || 0) > (Number(top && top.kills) || 0)) top = entry;
  }
  if (top) return { kind: 'round', kills: Number(top.kills) || 0, wave: Number(top.wave) || null };
  return null;
}

export function storyMomentsFor(summary = {}) {
  const input = summary && typeof summary === 'object' ? summary : {};
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const moments = [];
  // The swarm chain counts kills, not the combo meter's chained tricks — it is named for what
  // it counts, so the results plate's two "chain" figures never read as one number.
  const best = num(input.bestChain);
  if (best > 0) {
    const wave = Number.isInteger(input.chainWave) && input.chainWave > 0
      ? ` on ${input.rounds ? 'round' : 'wave'} ${input.chainWave}` : '';
    moments.push(`Best kill chain ${best}${wave}`);
  }
  const waves = Array.isArray(input.waveStats) ? input.waveStats : [];
  let top = null;
  for (const entry of waves) {
    if (!entry || typeof entry !== 'object') continue;
    if (num(entry.kills) > num(top && top.kills)) top = entry;
  }
  if (top && num(top.kills) > 0) {
    moments.push(`${input.rounds ? 'Round' : 'Wave'} ${num(top.wave)} did the heavy lifting — ${num(top.kills)} kills`);
  }
  const hit = input.heaviestHit;
  if (hit && typeof hit === 'object' && num(hit.amount) > 0) {
    const source = hit.causeLabel || hit.weapon;
    const damage = Math.round(num(hit.amount));
    moments.push(`The hardest hit you took was ${damage} damage${source ? ` from ${source}` : ''}`);
  }
  const stunts = Array.isArray(input.stuntKills) ? input.stuntKills : [];
  if (stunts.length > 0) {
    const names = [];
    for (const stunt of stunts) {
      const stuntName = stunt && (stunt.name || stunt.trickId);
      if (stuntName && !names.includes(stuntName)) names.push(stuntName);
    }
    if (names.length) moments.push(`Stunt kills: ${names.join(', ')}`);
  }
  if (Number.isFinite(input.firstKillInS) && input.firstKillInS >= 0) {
    const seconds = Math.round(input.firstKillInS * 10) / 10;
    moments.push(`First kill ${seconds}s in`);
  }
  if (num(input.stylePeak) > 1) {
    moments.push(`Style peaked at ${num(input.stylePeak).toFixed(1)}x`);
  }
  return moments.slice(0, DEATH_MOMENT_LIMIT).map((text) => ({ text }));
}

/**
 * SF-075 — the rematch line. A return to the same sea (same ruleset, arena, seed) earns one
 * honest sentence about the run's PHYSICAL difference — hull collisions taken, kills the room
 * did for the rope, breaths bought — never a bigger score and never a motivational message when
 * nothing moved. Returns null when there is no real difference to name.
 */
export function rematchLineFor(prior, now, attempt) {
  if (!prior || !now || typeof prior !== 'object' || typeof now !== 'object') return null;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const clauses = [];
  const collDelta = num(prior.collisions) - num(now.collisions);
  if (collDelta >= 1) {
    clauses.push(`the room hit your hull ${num(prior.collisions)} times last run — ${num(now.collisions)} this time`);
  } else if (collDelta <= -1) {
    clauses.push(`the room hit your hull ${num(now.collisions)} times — ${num(prior.collisions)} last run`);
  }
  const improvDelta = num(now.improvised) - num(prior.improvised);
  if (improvDelta >= 1) {
    clauses.push(`it killed ${num(now.improvised)} for you — ${num(prior.improvised)} before`);
  }
  // Breaths are only named when the hull count did NOT improve: buying silence is usually what
  // produces the cleaner run, so naming both would double-report one improvement.
  if (collDelta < 1) {
    const breathDelta = num(now.breaths) - num(prior.breaths);
    if (breathDelta >= 1) {
      clauses.push(`you bought its silence ${num(now.breaths)} times — ${num(prior.breaths)} before`);
    }
  }
  if (clauses.length === 0) return null;
  return `Same sea, attempt ${attempt}: ${clauses.slice(0, 2).join('; ')}.`;
}

/**
 * The build the player converged on: the last verb over the last armed weapon. From the picks
 * the run actually recorded — never a constant.
 */
export function buildNameFor(picks) {
  const entries = Array.isArray(picks) ? picks.filter((p) => p && typeof p === 'object') : [];
  if (!entries.length) return 'Starter loadout';
  let verb = null;
  let armed = null;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (!verb && typeof entries[i].verb === 'string' && entries[i].verb) verb = entries[i].verb;
    if (!armed && typeof entries[i].defId === 'string' && entries[i].defId) armed = entries[i].defId;
    if (verb && armed) break;
  }
  const weapon = armed ? weaponLabel(armed) : 'mixed guns';
  return verb ? `${verb} ${weapon}` : weapon;
}

/**
 * The shareable build code: the draft sequence wave-stamped, in the order taken. Two different
 * runs produce two different codes; a run with no draft is stock.
 */
export function buildCodeFor(picks) {
  const entries = Array.isArray(picks) ? picks.filter((p) => p && typeof p === 'object') : [];
  const steps = [];
  for (const pick of entries) {
    const verb = typeof pick.verb === 'string' && pick.verb
      ? pick.verb
      : (typeof pick.defId === 'string' && pick.defId ? weaponLabel(pick.defId) : '');
    if (!verb) continue;
    steps.push(Number.isInteger(pick.wave) && pick.wave > 0 ? `W${pick.wave}:${verb}` : verb);
  }
  return steps.length ? steps.join(' / ') : 'stock';
}

/* --- PQ-146 Phase 3: the finished round's named tricks, as rows. ------------------------------
 *
 * The stunt module (stuntGrammar, the single writer) already keeps the round's combo ledger:
 * settled banks (combo.banks[].acts[]), the still-open acts (combo.acts[]) and the last chain's
 * mirror (combo.lastTricks). These builders turn that snapshot into [label, value] rows the
 * results plate can print: the top named tricks with counts, the best chain, the banked total.
 * Pure and deterministic — same snapshot in, same rows out, ties settled by name. An act is
 * counted once per episodeId no matter which source it is met in, and an amendment rewrites its
 * episode rather than adding a row.
 * ------------------------------------------------------------------------------------------- */

/** How many named tricks a plate lists. Bounded: a column, not a log. */
export const STUNT_TRICK_ROW_LIMIT = 5;

function comboActSources(combo) {
  const c = combo && typeof combo === 'object' ? combo : {};
  return [
    ...((Array.isArray(c.banks) ? c.banks : []).flatMap((bank) => (bank && Array.isArray(bank.acts) ? bank.acts : []))),
    ...(Array.isArray(c.acts) ? c.acts : []),
    ...(Array.isArray(c.lastTricks) ? c.lastTricks : []),
  ];
}

/**
 * The round's top named tricks with counts, as [label, value] rows — e.g.
 * ['Wrecking Ball', '×2 · 180 style']. Sorted by count, then style, then name; capped at
 * `limit`. A combo with no named acts yields no rows (an honest empty, never a filler).
 */
export function trickCountRows(combo, { limit = STUNT_TRICK_ROW_LIMIT } = {}) {
  const byName = new Map();
  const seenEpisodes = new Set();
  for (const act of comboActSources(combo)) {
    if (!act || typeof act !== 'object') continue;
    const name = typeof act.name === 'string' && act.name ? act.name : null;
    if (!name) continue;
    const episode = act.episodeId != null ? String(act.episodeId) : null;
    if (episode != null) {
      if (seenEpisodes.has(episode)) continue;
      seenEpisodes.add(episode);
    }
    const points = Math.max(0, Number(act.points) || 0);
    const row = byName.get(name) || { name, count: 0, points: 0 };
    row.count += 1;
    row.points += points;
    byName.set(name, row);
  }
  return [...byName.values()]
    .sort((a, b) => (b.count - a.count) || (b.points - a.points)
      || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, Math.max(1, limit))
    .map((row) => [row.name, `×${row.count} · ${Math.floor(row.points)} style`]);
}

/**
 * The full named-trick/combo rows for the finished round: the top named tricks with counts, the
 * best chain (the combo's own chained-trick figure — the swarm kill chain is a different number
 * and keeps its own row), and the banked style total. Empty when the round scored nothing.
 */
export function stuntRoundRows(combo, options = {}) {
  const rows = trickCountRows(combo, options);
  const c = combo && typeof combo === 'object' ? combo : {};
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const bestChain = n(c.bestChain);
  if (bestChain > 0) {
    rows.push(['Best chain', `${counted(bestChain, 'trick', 'tricks')} · ${n(c.bestChainPoints)} banked`]);
  }
  const banked = n(c.banked);
  if (banked > 0) rows.push(['Banked style', String(banked)]);
  return rows;
}

/** How long after a Swarm death the Run Over plate opens, on the world clock (the explosion plays first). */
export const RESULTS_DEATH_DELAY_S = 0.6;
const RESULTS_DEATH_DELAY_TICKS = 240; // 4 s of ticks: the plate can never be held by a stalled clock
// T12: tick-retry backoff for a failed results save, counted in update() calls (deterministic).
const SETTLE_RETRY_BASE_TICKS = 60;
const SETTLE_RETRY_MAX_TICKS = 3600;

export const survivalResults = {
  name: 'survivalResults',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this._unsubs = [];
    this._reset();
    // SF-075: rematch memory is SESSION memory — it survives run:started's reset on purpose,
    // because the comparison it exists to make is between two runs of the same sea.
    if (!this._rematchByKey) this._rematchByKey = new Map();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:started', p => {
      this._reset();
      // A resumed run already cleared the rounds behind it; it may walk out before flying another.
      if (p?.swarmResumed) this._deepestWave = this.state.run?.wave || 0;
    }));
    // A card in a deal (even one picked) is not a demonstration. Listen to landed effects.
    const witness = (id, owner) => {
      const run = this.state.run;
      if (owner !== this.state.playerId || run?.ruleset !== SWARM_RULESET || this._resultEnded
        || this._witnessedRank === id || !swarmRunRank(run, id)) return;
      // Prefer an actual hit to a split muzzle on a shot that may still be in flight.
      if (id !== SWARM_RANK_SHOT_ID || !this._witnessedRank) this._witnessedRank = id;
    };
    this._unsubs.push(this.bus.on('combat:fire', p => {
      if (p?.volleyLayers > 0) witness(SWARM_RANK_SHOT_ID, p.ownerId);
    }));
    this._unsubs.push(this.bus.on('projectile:bounced', p => witness(SWARM_RANK_BOUNCE_ID, p?.ownerId)));
    this._unsubs.push(this.bus.on('projectile:pierced', p => witness(SWARM_RANK_PIERCE_ID, p?.ownerId)));
    this._unsubs.push(this.bus.on('combat:statusApplied', p => {
      if (p?.statusId === 'status_burning' && p.targetId != null && p.targetId !== this.state.playerId) {
        witness(SWARM_RANK_FLAME_ID, p.attackerId);
      }
    }));
    this._unsubs.push(this.bus.on('module:purchased', p => {
      if (!p?.defId || liveSurvivalRun(this.state)) return;
      const wanted = swarmRigLedger().wantedRank;
      if (wanted && attackModifiersFromFit({ fittings: [p.defId] }).some(([id]) => id === SWARM_RANK_TRAITS[wanted])) {
        pinSwarmRank(null);
      }
    }));
    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onEntityKilled(p)));
    // Brood deaths are not entities — they arrive only as these batched receipts, so without
    // this count the results plate's KILLS reads zero beside a hundred-body chain.
    this._unsubs.push(this.bus.on('swarm:broodKills', (p) => this._onBroodKills(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', (p) => this._onWaveStarted(p)));
    // O42: game speed is also sampled the moment it changes, not only at the next wave start.
    this._unsubs.push(this.bus.on('settings:changed', (p) => this._onSettingsChanged(p)));
    this._unsubs.push(this.bus.on('run:awarded', p => {
      if (p?.reason === 'swarm:flourish' && p.causePhrase) this._clean.push(p.causePhrase);
    }));
    this._unsubs.push(this.bus.on('run:waveCleared', (p) => this._onWaveCleared(p)));
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._onDamage(p)));
    this._unsubs.push(this.bus.on('physics:impact', (p) => this._onCollisionTaken(p)));
    this._unsubs.push(this.bus.on('swarm:pressureSpend', () => this._onBreathBought()));
    this._unsubs.push(this.bus.on('cargo:fragileLost', p => {
      if (liveSurvivalRun(this.state) && Number.isInteger(p?.totalShatteredQty) && p.totalShatteredQty > 0)
        this._shattered += p.totalShatteredQty;
    }));
    this._unsubs.push(this.bus.on('stunt:trickDetected', (p) => this._onTrick(p)));
    this._unsubs.push(this.bus.on('stunt:trickAmended', (p) => this._onTrick(p)));
    // The run's biggest haul, kept with its round: Run Over's best moment may answer with it.
    this._unsubs.push(this.bus.on('haul:grew', (p) => {
      const count = p && Number.isFinite(p.count) ? p.count : 0;
      if (count > (this._bestHaul?.count || 0)) {
        this._bestHaul = { count, wave: this._deepestWave || this.state?.run?.wave || 0 };
      }
    }));
    // PQ-174.06: the tells before a death. A death the player could not have read is a bug
    // report, not a story beat — so every telegraph aimed at the player is kept with its time.
    this._unsubs.push(this.bus.on('ai:telegraph', (p) => this._onTelegraph(p)));
    this._unsubs.push(this.bus.on('encounter:telegraph', (p) => this._onEncounterTelegraph(p)));
    this._unsubs.push(this.bus.on('player:death', (p) => this._onPlayerDeath(p)));
    this._unsubs.push(this.bus.on('run:wavePlanFailed', (p) => this._onPlanFailed(p)));
    // The chain publishes its peak as it goes. Tracked live rather than read at the end, because
    // swarmChain drops its own state on run:ended and the two receipts race.
    this._unsubs.push(this.bus.on('swarm:chain', (p) => {
      const best = p && Number.isFinite(p.best) ? p.best : 0;
      if (best > this._bestChain) {
        this._bestChain = best;
        this._chainPeak = {
          best,
          wave: p && Number.isInteger(p.wave) && p.wave > 0 ? p.wave : this._deepestWave,
          simTime: this._simNow(),
        };
      }
      // SWARM-04: the ladder's third star asks for the chain INSIDE the zone, not the run's
      // peak — a chain that carried across the boundary peaks wherever it stood highest.
      const wave = p && Number.isInteger(p.wave) && p.wave > 0 ? p.wave : null;
      const chain = p && Number.isFinite(p.chain) ? p.chain : 0;
      if (wave && chain > 0) {
        const key = String(swarmZoneIndexFor(wave));
        if (chain > (this._zoneChains[key] || 0)) this._zoneChains[key] = chain;
      }
    }));
    // swarmChain also publishes the peak as it drops state on run:ended. Latch it so a
    // race against that reset cannot zero the chain the results screen is about to name.
    this._unsubs.push(this.bus.on('swarm:chainBest', (p) => {
      const best = p && Number.isFinite(p.best) ? p.best : 0;
      if (best > this._bestChain) {
        this._bestChain = best;
        this._chainPeak = {
          best,
          wave: this._deepestWave,
          simTime: this._simNow(),
        };
      }
    }));
    this._unsubs.push(this.bus.on('run:transitioned', (p) => this._onTransitioned(p)));
    this._unsubs.push(this.bus.on('run:ended', (p) => this._onRunEnded(p)));
    this._unsubs.push(this.bus.on('run:swarmDeepContinued', () => this._onSwarmDeepContinued()));
    // R45-RUNOVER-BOSS: the champion's last hull read, so a death to it can say how close it was.
    // A champion that went down is not alive to be close to; run:started clears it via _reset.
    this._unsubs.push(this.bus.on('swarm:bossHp', (p) => this._onBossHp(p)));
    this._unsubs.push(this.bus.on('swarm:bossDown', () => { this._bossLast = null; }));
  },

  destroy() {
    this._pendingResults = null;
    this._pendingSettlements = [];
    this._hero = null;
    this._heroClip = null;
    this._heroClipTriedHero = null;
    clearPendingCrucibleSettlement();
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._reset();
    this._result = null;
    this._resultEnded = false;
  },

  /** The finished run's summary, or null before one has ended. Read by the results surface. */
  lastResult() {
    return this._result ? structuredClone(this._result) : null;
  },

  /**
   * Monotonic revision of the result slot — bumps on every write, so a consumer can tell a
   * fresh run's result from a same-signature retry. lastResult deep-clones, so object identity
   * can never serve as the change signal.
   */
  resultRevision() {
    return this._resultSeq || 0;
  },

  _reset() {
    // run:started already owns the new slot. Pay earlier runs when storage
    // returns, without releasing this run's checkpoint or changing its plate.
    this._runEpoch = beginCrucibleSettlementRun();
    this._resultIdentity = null;
    this._settledRows = new Map();
    this._settleRetryWait = 0;
    this._settleRetryFailures = 0;
    if (this._pendingSettlements?.length) this._retryPendingSettlement();
    this._highestEntered=0;this._stuntRules=null;
    this._planFailure = null;
    this._stopReason = null;
    this._result = null;
    this._resultEnded = false;
    this._resultSeq = (this._resultSeq || 0) + 1;
    this._kills = 0;
    this._bestChain = 0;
    this._chainPeak = null;
    this._zoneChains = {};
    this._zoneDeaths = {};
    this._wavesCleared = 0;
    this._deepestWave = 0;
    this._endlessTwistsBeaten = [];
    this._damageTrail = [];
    this._telegraphTrail = [];
    this._waveStartSimTime = null;
    this._waveStartWave = 0;
    this._killsByWave = new Map();
    this._waveStats = [];
    this._clean = [];
    this._firstKillSimTime = null;
    this._runStartSimTime = null;
    this._witnessedRank = null;
    this._heaviestHit = null;
    this._stylePeak = 1;
    this._deathMark = null;
    this._pendingResults = null;
    this._defeatReceipt = null;
    this._stuntKills = [];
    this._bestHaul = null;
    this._hero = null;
    // The hero's detached clip lives and dies with the run slot: run:started
    // (Again) frees it here, and a stronger incident's clip replaces it whole.
    this._heroClip = null;
    this._heroClipTriedHero = null;
    this._shattered = 0;
    this._lastVictim = null;
    this._deadHull = null;
    this._collisionsTaken = 0;
    this._improvisedKills = 0;
    this._breathsBought = 0;
    this._lastCollisionTick = -1;
    this._lastCollisionOther = null;
    this._bossLast = null;
    // fh2-u-endless-twists-F — a resumed deep run adopts the checkpoint's
    // beaten-twist ledger (mirrored onto telemetry by _onWaveCleared and
    // carried by the resume slot) instead of restarting it empty, and stamps
    // the run's per-seed twist offset into the same bag the slot persists.
    // A fresh run's telemetry carries neither: empty ledger, seed-derived offset.
    this._endlessTwistOffset = null;
    try {
      const run = liveSurvivalRun(this.state);
      const telemetry = run && run.telemetry && typeof run.telemetry === 'object' ? run.telemetry : null;
      if (telemetry && Array.isArray(telemetry.endlessTwistsBeaten)) {
        const adopted = [];
        for (const row of telemetry.endlessTwistsBeaten) {
          if (row && Number.isInteger(row.wave) && row.wave > 30
            && typeof row.id === 'string' && row.id && typeof row.name === 'string' && row.name
            && !adopted.some((seen) => seen.wave === row.wave && seen.id === row.id)) {
            adopted.push({ wave: row.wave, id: row.id, name: row.name });
          }
        }
        this._endlessTwistsBeaten = adopted;
      }
      if (telemetry) {
        const saved = Number.isInteger(telemetry.endlessTwistOffset) && telemetry.endlessTwistOffset >= 0
          ? telemetry.endlessTwistOffset : null;
        this._endlessTwistOffset = saved != null ? saved : survivalEndlessTwistOffsetForSeed(run && run.seed);
        telemetry.endlessTwistOffset = this._endlessTwistOffset;
      }
    } catch { /* adoption is best-effort — a malformed bag never stalls a start */ }
  },

  _onBossHp(payload) {
    const frac = payload ? Number(payload.frac) : NaN;
    if (!Number.isFinite(frac)) return;
    const name = payload && typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim() : 'CHAMPION';
    this._bossLast = { name, frac: Math.max(0, Math.min(1, frac)) };
  },

  _simNow() {
    return this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
  },

  _tickNow() {
    return this.state && Number.isFinite(this.state.tick) ? this.state.tick | 0 : 0;
  },

  _onWaveStarted(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    this._highestEntered=Math.max(this._highestEntered,wave);
    if(!this._stuntRules)this._stuntRules=currentStuntRunRules(this.state,run.ruleset===SWARM_RULESET?'swarm':run.ruleset??'arc');
    else if (this._stuntRules.simulationAssistProfile !== recordSimulationAssistProfile(this.state, run.ruleset)) {
      this._stuntRules.simulationAssistProfile = 'mixed';
    }
    this._latchSpeedAssist(normalizeGameSpeed(this.state.settings?.gameplay?.gameSpeed));
    this._waveStartSimTime = this._simNow();
    this._waveStartWave = Number.isInteger(wave) ? wave : 0;
    if (this._runStartSimTime == null) this._runStartSimTime = this._simNow();
  },

  // The record stamp for game-speed assistance. Any speed that differs from the one the run was
  // stamped with turns it 'mixed', and 'mixed' never turns back: a run that was ever below 100%
  // must not file as comparable to a full-speed run, even if the setting went back to 100%.
  _latchSpeedAssist(speed) {
    const rules = this._stuntRules;
    if (rules && (rules.simulationSpeedAssist ?? 1) !== speed) rules.simulationSpeedAssist = 'mixed';
  },

  // O42: the speed setting changing mid-round. Before the first wave starts the stamp does not
  // exist yet and the first wave's own sample covers it; after that every change is latched.
  _onSettingsChanged(payload) {
    if (!payload || !this._stuntRules) return;
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (payload.key === 'gameSpeed') this._latchSpeedAssist(normalizeGameSpeed(payload.value));
  },

  _onTelegraph(payload) {
    if (!liveSurvivalRun(this.state)) return;
    if (!payload || typeof payload !== 'object') return;
    // NPC-on-NPC tells are not the miss the player is owed. A missing target still records —
    // mines and encounter wakes do not name a targetId.
    if (payload.targetId != null && this.state.playerId != null
      && payload.targetId !== this.state.playerId) return;
    const attackerId = payload.entityId == null ? null : payload.entityId;
    const closing = this._closingOf(attackerId);
    this._telegraphTrail.push({
      attackerId,
      kind: typeof payload.kind === 'string' ? payload.kind : null,
      simTime: this._simNow(),
      tick: this._tickNow(),
      closingHullsPerS: closing ? closing.hullsPerS : null,
    });
    if (this._telegraphTrail.length > TELEGRAPH_TRAIL_LENGTH) this._telegraphTrail.shift();
  },

  _onEncounterTelegraph(payload) {
    if (!liveSurvivalRun(this.state)) return;
    if (!payload || typeof payload !== 'object') return;
    this._telegraphTrail.push({
      attackerId: null,
      kind: typeof payload.kind === 'string' ? payload.kind : null,
      simTime: this._simNow(),
      tick: this._tickNow(),
    });
    if (this._telegraphTrail.length > TELEGRAPH_TRAIL_LENGTH) this._telegraphTrail.shift();
  },

  _onTrick(trick) {
    if (!liveSurvivalRun(this.state)) return;
    if (!trick || typeof trick !== 'object') return;
    if (this.state && this.state.playerId != null && trick.actorId != null && trick.actorId !== this.state.playerId) return;
    const isKill = !!(
      trick.consequence?.killed
      || (Array.isArray(trick.victimLives) && trick.victimLives.some((v) => v && v.dead))
    );
    if (!isKill) return;
    const relay = this.state.run.ruleset === SWARM_RULESET && trick.actorId === this.state.playerId && stuntRelay(trick);
    const best = this._hero;
    if (relay && (!best || relay.depth > best.depth || (relay.depth === best.depth &&
        (relay.bodies > best.bodies || (relay.bodies === best.bodies && trick.tick < best.tick))))) {
      const source = relayLabel(this.state, relay.sourceId, trick.sourceName);
      const victim = relayLabel(this.state, trick.targetId, trick.targetName);
      if (source && victim) {
        this._hero = {
          ...relay, kind: 'relay', actorId: trick.actorId, targetId: trick.targetId, source, victim,
          rootTick: trick.rootTick, tick: trick.tick, wave: this.state.run.wave,
        };
      }
    }
    let provisional = null;
    if (trick.targetId != null) {
      provisional = this._stuntKills.find((row) => row && row.provisional === true && row.victimId === trick.targetId) || null;
      this._stuntKills = this._stuntKills.filter((row) => !(row && row.provisional === true && row.victimId === trick.targetId));
    }
    const name = trick.name || (trick.trickId && TRICK_DEFINITIONS[trick.trickId]?.name) || trick.trickId || 'Stunt';
    const existingIndex = trick.episodeId != null
      ? this._stuntKills.findIndex((s) => s.episodeId === trick.episodeId)
      : -1;
    const record = {
      name,
      trickId: trick.trickId || null,
      family: trick.family || (trick.trickId && TRICK_DEFINITIONS[trick.trickId]?.family) || null,
      points: Number.isFinite(Number(trick.baseScore || trick.points)) ? Number(trick.baseScore || trick.points) : 0,
      tick: this._tickNow(),
      simTime: this._simNow(),
      episodeId: trick.episodeId || null,
      victim: provisional ? provisional.victim : null,
      wave: provisional ? provisional.wave : (Number.isInteger(this.state.run?.wave) ? this.state.run.wave : null),
    };
    if (existingIndex >= 0) {
      this._stuntKills[existingIndex] = record;
    } else {
      this._stuntKills.push(record);
      if (this._stuntKills.length > 32) this._stuntKills.shift();
    }
  },

  /** The detached clip for the CURRENT hero, or null — a clip cut for any other
   * incident (or in any other run generation) is never published under this
   * hero's label. Ownership is the hero object itself plus the run epoch. */
  _heroTape() {
    const clip = this._heroClip;
    return clip && clip.hero === this._hero && clip.epoch === this._runEpoch ? clip.tape : null;
  },

  /**
   * Retain the winning incident's clip once its aftermath is on the ring: one
   * detached copy, cut for exactly the hero the comparator currently holds.
   * A stronger pending incident replaces the retained clip only when its own
   * complete clip cuts — until then the old clip stays retained but unpublished
   * (the ownership guard above). One mature attempt settles it, success or
   * failure, whether or not a truncated fallback is held: ring footage only
   * leaves, never comes back, so a refused or throwing cut can never succeed
   * on a later tick. A held fallback is preserved exactly as-is on refusal.
   * A truncated end-of-run fallback (`complete: false`, sealed by a publish
   * inside the aftermath window) is only a placeholder: a successful mature
   * re-cut replaces it whole, and a defeat plate held for this hero takes
   * the completed clip.
   */
  _tryRetainHeroClip() {
    const hero = this._hero;
    if (!hero || !Number.isInteger(hero.tick)) return;
    const held = this._heroClip && this._heroClip.hero === hero && this._heroClip.epoch === this._runEpoch
      ? this._heroClip : null;
    if (held?.complete) return;
    if (this._heroClipTriedHero === hero) return;
    const hit = Math.floor(hero.tick / KILLCAM_SAMPLE_STRIDE);
    if (killcamSampleSeq() < hit + KILLCAM_RELAY_AFTERMATH_SAMPLES) return;
    // Retention must never throw out of update() — the cut dereferences run
    // state a teardown could have swapped. A throw latches like any refusal:
    // _reset (which follows a swapped run) clears the latch for the next run.
    this._heroClipTriedHero = hero;
    let tape;
    try {
      tape = retainedRelayTape(this.state, hero, { requireAftermath: true });
    } catch {
      return;
    }
    if (tape) {
      this._heroClip = { hero, epoch: this._runEpoch, tape, complete: true };
      // A held defeat plate naming this hero was fixed at publish, possibly
      // on the truncated fallback: hand it the completed clip.
      const pending = this._pendingResults;
      if (pending?.result?.bestMoment === hero) pending.result.highlight = tape;
    }
  },

  _onEntityKilled(payload) {
    if (!liveSurvivalRun(this.state)) return;
    this._recordRecentKiller(payload);
    if (!payload || payload.killerId !== this.state.playerId) return;
    const victim = this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(payload.id)
      : null;
    if (!runOwnsReward(victim)) return;
    this._kills += 1;
    if (this._runStartSimTime == null) this._runStartSimTime = this._simNow();
    if (this._firstKillSimTime == null) this._firstKillSimTime = this._simNow();
    const run = this.state.run;
    const wave = run && Number.isInteger(run.wave) ? run.wave : 0;
    this._killsByWave.set(wave, (this._killsByWave.get(wave) || 0) + 1);

    const stunt = payload.stunt || (payload.presentation && payload.presentation.stunt);
    const stuntName = payload.stuntName || (stunt && stunt.name);
    const said = payload.cause || (payload.presentation && payload.presentation.cause);
    const ball = BALL_KILL_ROW[haulKillTag(payload)];
    // Only a rock or a hull says it was a collision. A wreck, a crate and the Rope's own whip do not.
    const cause = ball && said !== 'terrain_collision' ? 'ship_collision' : said;
    // Run Over's best moment names the body and the round ("You put a Wasp into a rock in
    // round 4"), so a room kill keeps what it killed and when.
    let victimName = null;
    try { victimName = attackerLabel(this.state, payload.id); } catch { victimName = null; }
    if (victimName === 'Unknown contact' || victimName === 'Environmental hazard') victimName = null;
    this._lastVictim = { id: payload.id, victim: victimName, wave };
    // SF-075: the room did the killing — a thrown hull, a slam, a rock, a well. Counted for the
    // rematch comparison so "cleaner throws" is a number, not a vibe. In production only the two
    // collision causes are reachable (KillCause clamps to generic/kinetic/explosive/terrain_/
    // ship_collision); the rest are kept for forward-compat with richer kill receipts.
    if (cause === 'throw' || cause === 'ship_collision' || cause === 'slam'
      || cause === 'terrain_collision' || cause === 'shove' || cause === 'field') {
      this._improvisedKills += 1;
    }
    if (stuntName || stunt) {
      const name = stuntName || stunt.name || (stunt.trickId && TRICK_DEFINITIONS[stunt.trickId]?.name) || 'Stunt';
      this._stuntKills.push({
        name,
        trickId: (stunt && stunt.trickId) || null,
        family: (stunt && stunt.family) || (stunt?.trickId && TRICK_DEFINITIONS[stunt.trickId]?.family) || null,
        points: Number(stunt && (stunt.points || stunt.baseScore)) || 0,
        tick: this._tickNow(),
        simTime: this._simNow(),
        victim: victimName,
        wave,
      });
    } else if (cause === 'terrain_collision' || cause === 'shove') {
      this._pushProvisionalStunt(payload.id, {
        name: 'Rock Discovery',
        trickId: 'rock_discovery',
        family: 'impact',
        points: 50,
        ...ball,
      });
    } else if (cause === 'ship_collision' || cause === 'slam') {
      this._pushProvisionalStunt(payload.id, {
        name: 'Wrecking Ball',
        trickId: 'wrecking_ball',
        family: 'tether',
        points: 90,
        ...ball,
      });
    } else if (cause === 'throw') {
      this._pushProvisionalStunt(payload.id, {
        name: 'Bolas',
        trickId: 'bolas',
        family: 'tether',
        points: 90,
      });
    } else if (cause === 'field') {
      this._pushProvisionalStunt(payload.id, {
        name: 'Well Golf',
        trickId: 'well_golf',
        family: 'field',
        points: 140,
      });
    }
  },

  /**
   * A dead contact keeps its name on the run: post-mortem ordnance (a champion's last volley,
   * an escort's torpedo) can still kill the pilot after the shooter's body is reaped, and the
   * defeat receipt's 'Unknown contact' rule only applies to contacts nobody banked. Stamped at
   * kill time while the victim is still addressable; the receipt owner reads it with a TTL.
   */
  _recordRecentKiller(payload) {
    if (!payload || payload.id == null || payload.id === this.state.playerId) return;
    let label = null;
    try { label = attackerLabel(this.state, payload.id); } catch { label = null; }
    if (typeof label !== 'string' || !label || label === 'Unknown contact' || label === 'Environmental hazard') return;
    const run = this.state && this.state.run;
    if (!run || typeof run !== 'object' || Array.isArray(run)) return;
    // FIX-05: the ledger rides the schema-free telemetry channel — an unknown top-level
    // `run.*` key fails validateRunState and mutes the whole run (commits refuse,
    // swarmJuice goes deaf, the boss bar freezes mid-fight).
    if (!run.telemetry || typeof run.telemetry !== 'object' || Array.isArray(run.telemetry)) run.telemetry = {};
    const ledger = run.telemetry.recentKillerLabels || (run.telemetry.recentKillerLabels = Object.create(null));
    const victim = this.state.entities && typeof this.state.entities.get === 'function'
      ? (this.state.entities.get(payload.id) || this.state.entities.get(Number(payload.id)) || null)
      : null;
    ledger[String(payload.id)] = {
      label,
      ...(run.ruleset === SWARM_RULESET ? { answer: killerAnswer(victim?.data) } : {}),
      factionId: (victim && (victim.factionId || (victim.data && victim.data.factionId))) || null,
      tick: this._tickNow(),
    };
    const keys = Object.keys(ledger);
    for (let i = 0; i <= keys.length - RECENT_KILLER_LABEL_MAX; i++) delete ledger[keys[i]];
  },

  _onBroodKills(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run || !payload) return;
    const count = Math.max(0, Math.trunc(Number(payload.count) || 0));
    if (count <= 0) return;
    this._kills += count;
    if (this._runStartSimTime == null) this._runStartSimTime = this._simNow();
    if (this._firstKillSimTime == null) this._firstKillSimTime = this._simNow();
    const wave = Number.isInteger(payload.wave) && payload.wave > 0
      ? payload.wave
      : (Number.isInteger(run.wave) ? run.wave : 0);
    this._killsByWave.set(wave, (this._killsByWave.get(wave) || 0) + count);
    // SF-075: terrain and collision brood deaths are the room doing the killing — the same
    // improvised-kill ledger the entity path keeps for thrown hulls and slams.
    if (payload.cause === 'terrain' || payload.cause === 'collision') {
      this._improvisedKills += count;
    }
  },

  _pushProvisionalStunt(victimId, fields) {
    if (victimId != null && this._stuntKills.some((row) => row && row.victimId === victimId && row.provisional !== true)) return;
    const last = this._lastVictim && this._lastVictim.id === victimId ? this._lastVictim : null;
    this._stuntKills.push({
      ...fields,
      tick: this._tickNow(),
      simTime: this._simNow(),
      provisional: true,
      victimId: victimId ?? null,
      victim: last ? last.victim : null,
      wave: last ? last.wave : null,
    });
  },

  _onWaveCleared(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    this._wavesCleared += 1;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    if (wave > this._deepestWave) this._deepestWave = wave;
    const kills = this._killsByWave.get(wave) || 0;
    this._waveStats.push({ wave, kills, simTime: this._simNow() });
    // fh2-u-endless-twists — the beaten-twist ledger Run Over reads back. The
    // twists are the generator's own table for this cleared wave (the same
    // pure consult swarmPlanBlock deals from), banked once per wave+twist so
    // a duplicate clear receipt cannot double-count. `_onSwarmDeepContinued`
    // never clears counters, so the ledger survives Keep going like the rest.
    if (Number.isInteger(wave) && wave > 30) {
      // The run's own twist offset (adopted/stamped at run start, seed-derived
      // when no checkpoint carried one) — the ledger banks the exact twists
      // the seeded planner dealt, and the mirror below persists both.
      const telemetry = run.telemetry && typeof run.telemetry === 'object' ? run.telemetry : null;
      const offset = Number.isInteger(this._endlessTwistOffset) && this._endlessTwistOffset >= 0
        ? this._endlessTwistOffset
        : telemetry && Number.isInteger(telemetry.endlessTwistOffset) && telemetry.endlessTwistOffset >= 0
          ? telemetry.endlessTwistOffset
          : survivalEndlessTwistOffsetForSeed(run.seed);
      this._endlessTwistOffset = offset;
      if (telemetry) telemetry.endlessTwistOffset = offset;
      for (const twist of survivalEndlessTwistsFor(wave, { boss: isSwarmBossWave(wave), offset })) {
        if (!this._endlessTwistsBeaten.some((row) => row.wave === wave && row.id === twist.id)) {
          this._endlessTwistsBeaten.push({ wave, id: twist.id, name: twist.name });
        }
      }
      if (telemetry) {
        telemetry.endlessTwistsBeaten = this._endlessTwistsBeaten.map((row) => ({ ...row }));
      }
    }
    const mult = run.style && Number.isFinite(run.style.multiplier) ? run.style.multiplier : 1;
    if (mult > this._stylePeak) this._stylePeak = mult;
  },

  _onDamage(payload) {
    if (!payload || payload.targetId !== this.state.playerId) return;
    if (!liveSurvivalRun(this.state)) return;
    // Best-effort annotation: attackerLabel is a pure function of the inputs it is
    // handed, but this is a bus handler and must never throw mid-dispatch — a label
    // failure must not cost the damage entry it annotates.
    let label = null;
    try {
      label = attackerLabel(this.state, payload.attackerId);
    } catch {
      label = null;
    }
    const weaponId = payload.weaponId || null;
    const causeLabel = weaponId ? null : (physicalWeaponLabelFromDamage(payload) || hitSourceFallback(payload, label));
    const applied = Number.isFinite(payload.applied) ? payload.applied : Number(payload.amount);
    const simTime = this._simNow();
    this._damageTrail.push({
      attackerId: payload.attackerId == null ? null : payload.attackerId,
      attackerLabel: typeof label === 'string' && label.length > 0 ? label : null,
      weaponId,
      causeLabel,
      amount: applied || 0,
      type: payload.type || null,
      simTime,
      tick: this._tickNow(),
    });
    if (this._damageTrail.length > DAMAGE_TRAIL_LENGTH) this._damageTrail.shift();
    if (Number.isFinite(applied) && applied > 0
      && (!this._heaviestHit || applied > this._heaviestHit.amount)) {
      this._heaviestHit = {
        amount: applied,
        weaponId,
        weapon: weaponId ? weaponLabel(weaponId) : null,
        causeLabel,
        simTime,
      };
    }
  },

  /**
   * SF-075 rematch input: a hull collision the player took. The combat consequence channel
   * never routes the player as target — the receipt that actually carries player contact is
   * physics:impact with playerInvolved, terrain included. The damageDeltaV floor is the same
   * one hullScars uses to decide a contact cost something; below it a graze is not a hit.
   * The dedup is (tick, other body), not tick alone — two hulls landing in one tick are two hits.
   */
  _onCollisionTaken(payload) {
    if (!payload || payload.playerInvolved !== true) return;
    if (!liveSurvivalRun(this.state)) return;
    const closing = Number.isFinite(payload.preSolveClosingSpeed) ? payload.preSolveClosingSpeed : 0;
    if (closing < COLLISION_CONSEQUENCE_LIMITS.damageDeltaV) return;
    const tick = Number.isFinite(payload.tick) ? payload.tick : this._tickNow();
    const other = payload.aId === this.state.playerId ? payload.bId : payload.aId;
    if (tick === this._lastCollisionTick && other === this._lastCollisionOther) return;
    this._lastCollisionTick = tick;
    this._lastCollisionOther = other;
    this._collisionsTaken += 1;
  },

  /** SF-075 rematch input: a clear-burst that bought the room's silence. */
  _onBreathBought() {
    if (!liveSurvivalRun(this.state)) return;
    this._breathsBought += 1;
  },

  /**
   * SF-075 — the rematch record. Same sea means same ruleset + arena + seed: the envelope is the
   * comparability statement. Stores this run's snapshot for the next attempt and returns the
   * block the result carries; the line names a real physical difference or stays silent.
   */
  _rematchFor(run, wave) {
    const seed = run && Number.isInteger(run.seed) ? run.seed : null;
    if (seed == null) return null;
    // A run that never entered a wave was an abort, not an attempt — publishing no rematch
    // block keeps its all-zero metrics from overwriting the sea's real baseline.
    if (!(this._highestEntered > 0)) return null;
    const key = `${run.ruleset || 'arc'}|${run.arenaId || ''}|${seed}`;
    const now = {
      collisions: this._collisionsTaken,
      improvised: this._improvisedKills,
      breaths: this._breathsBought,
      wave,
      kills: this._kills,
    };
    const prior = this._rematchByKey.get(key) || null;
    const attempt = (prior && Number.isInteger(prior.attempt) ? prior.attempt : 0) + 1;
    this._rematchByKey.set(key, { ...now, attempt });
    if (!prior) return { attempt, prior: null, line: null };
    return { attempt, prior, line: rematchLineFor(prior, now, attempt) };
  },

  _onPlayerDeath(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run) {
      // RC-CRUCIBLE-DOOR (row 481): no survival run owns this death — it happened out in the
      // Adventure. File the receipt so the Crucible door can offer a seeded drill of it.
      try {
        noteAdventureDeath(payload, { sectorId: this.state && this.state.world && this.state.world.currentSectorId });
      } catch { /* the drill offer is a nicety; a meta write failure never interrupts a death */ }
      return;
    }
    this._defeatReceipt = payload || null;
    const player = this.state.entities?.get(this.state.playerId);
    const owned = this.state.player?.ownedShips?.[this.state.player.activeShipIndex || 0];
    const fittings = owned?.fittings || player?.data?.fittings || [];
    this._deadHull = normalizeRunShareWreck({
      v: 1,
      seed: run.seed,
      sectorId: this.state.world?.currentSectorId,
      pos: player?.pos,
      hullId: owned?.defId || player?.data?.defId,
      livingHull: owned?.livingHull || player?.data?.livingHull,
      loadout: fittings.flatMap((defId, slotIndex) => defId ? [{ slotIndex, defId }] : []),
      // The black box: the last seconds of this death ride the wreck record so the ghost
      // it becomes can replay them. 30 Hz keeps the pasted code pasteable.
      killReplay: thinBlackBoxTape(captureKillReplay(this.state, player), 2) || undefined,
    });
    this._deathMark = { tick: this._tickNow(), simTime: this._simNow() };
    this._stopReason = 'player_death';
    // SWARM-04: where the defeat landed, in zone terms — the ladder's second star asks
    // whether the hull ever went down INSIDE the zone it cleared. Today one death ends the
    // run, so this records the attempted zone; the day a revive lets a run continue, the
    // spent Second Wind already files against the right zone.
    const deathWave = Number.isInteger(run.wave) && run.wave > 0 ? run.wave : 1;
    const deathZone = String(swarmZoneIndexFor(deathWave));
    this._zoneDeaths[deathZone] = (this._zoneDeaths[deathZone] || 0) + 1;
    // A Crucible death is the end of the run — there is no recovery berth in an arena.
    this._emit('run:endRequested', {
      outcome: 'defeat',
      reason: 'player_death',
      tick: Number.isFinite(this.state.tick) ? this.state.tick : 0,
    });
  },

  /**
   * The phase machine emits run:wavePlanFailed and then STOPS: it will not retry the plan and
   * nothing else was listening, so the player sat in an empty arena in phase `wave_intro` forever
   * — sim running, no enemies, no draft, no results, no message, exit-to-menu the only way out.
   *
   * The normal launch path cannot trip this today (the seed is normalised and every authored wave
   * validates), which is exactly why it needed an owner: it is a softlock armed by the next data
   * regression, and a regression that ends the run loudly is one somebody will notice and fix.
   */
  _onPlanFailed(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    this._planFailure = {
      wave: payload && Number.isInteger(payload.wave) ? payload.wave : run.wave,
      error: (payload && payload.error) || 'invalid_input',
    };
    this._stopReason = 'wave_plan_failed';
    this._emit('run:endRequested', {
      outcome: 'aborted',
      reason: 'wave_plan_failed',
      tick: Number.isFinite(this.state.tick) ? this.state.tick : 0,
    });
  },

  /**
   * T12: runSession stamps its retire token on run:ended/run:transitioned. A
   * notification carrying a token that is not the live run's belongs to a run
   * that already ended (a stale duplicate landing after Again) — publishing it
   * would settle the NEW run under the old ending. Tokenless receipts (manual
   * emits, older producers) keep the legacy trust-the-live-run path.
   */
  _notificationForLiveRun(payload) {
    const token = payload && payload.runToken;
    const run = this.state && this.state.run;
    return !(Number.isSafeInteger(token) && run && Number.isSafeInteger(run.retireToken)
      && token !== run.retireToken);
  },

  _onTransitioned(payload) {
    // `victory` is a terminal phase reached by transition, so no run:ended follows it.
    if (payload && payload.phase === 'victory') {
      if (!this._notificationForLiveRun(payload)) return;
      this._stopReason = 'victory';
      this._publish('victory');
    }
  },

  _onRunEnded(payload) {
    if (!this._notificationForLiveRun(payload)) return;
    const reason = payload && payload.reason;
    const outcome = reason === 'extracted'
      ? 'extracted'
      : ((payload && payload.outcome) || 'defeat');
    this._stopReason = stopReasonFor(outcome, reason, this._stopReason);
    this._publish(outcome);
  },

  /**
   * C01-03 — `Keep going` banked the win and kept flying. The terminal publish lock and the
   * stop latch spent themselves on that plate; clear exactly those, never the counters —
   * the deep run's ledger (waves cleared, deepest round, kills, chains) is one honest run.
   */
  _onSwarmDeepContinued() {
    this._result = null;
    this._resultEnded = false;
    this._resultIdentity = null;
    this._stopReason = null;
    this._resultSeq = (this._resultSeq || 0) + 1;
    // T12: a win settlement still pending its write survives Keep Going — its
    // snapshot carries deepContinued=false, so the retry spends the :0 purse
    // key exactly once while the deep run settles later under :1.
  },

  /**
   * T12 — exact identity of one ending: the run's retire token (minted fresh per
   * run by runSession, so a same-seed Again differs), the outcome, the end stamp
   * the result itself carries (the death mark for a defeat — stable across
   * duplicate receipts), and the deep-continue flag (a Keep-Going win and the
   * deep run's own end are two settlements of one token). Runs without a token
   * fall back to the _reset epoch, which bumps on every run:started.
   */
  _settleIdentityFor(run, outcome, result) {
    const token = run && Number.isSafeInteger(run.retireToken)
      ? `r${run.retireToken}` : `e${this._runEpoch || 0}`;
    const ended = result && result.endedAt && typeof result.endedAt === 'object'
      ? `${result.endedAt.tick}:${result.endedAt.simTime}` : String((result && result.endedAt) ?? '');
    const deep = run && run.telemetry && run.telemetry.deepContinued === true ? 1 : 0;
    return `${token}|${outcome}|${ended}|${deep}`;
  },

  _recordSettledIdentity(identity, settled) {
    // Only the figures on this run's results plate can be needed again.
    this._settledRows.set(identity, { result: settled?.result, unlocksEarned: settled?.unlocksEarned });
  },

  _snapshotRun(run) {
    try { return JSON.parse(JSON.stringify(run)); } catch { /* fall through */ }
    try { return structuredClone(run); } catch { return run; }
  },

  /** Copy a durable settlement's rows onto a result — the one place the plate's figures are written. */
  _applySettlement(result, settled, retired) {
    if (!settled) return;
    result.unlocksEarned = (settled.unlocksEarned || []).slice();
    const row = settled.result;
    if (!row) return;
    if (row.cabinetEntryId) result.cabinetEntryId = row.cabinetEntryId;
    result.bankedBounty = row.bankedBounty;
    result.hangarBounty = row.hangarBounty;
    result.cashOut = row.cashOut;
    if (row.ladderDelta) result.ladderDelta = row.ladderDelta;
    if (row.bestLineId) result.bestLineId = row.bestLineId;
    if (Array.isArray(row.crossoverEarned) && row.crossoverEarned.length) {
      result.crossoverEarned = row.crossoverEarned.slice();
    }
    if (Array.isArray(row.challengeRewards) && row.challengeRewards.length) {
      result.challengeRewards = row.challengeRewards.map((entry) => ({ ...entry }));
    }
    if (Number.isFinite(row.threatBountyBonus) && row.threatBountyBonus > 0) {
      result.threatBountyBonus = row.threatBountyBonus;
    }
    const banked = Number.isFinite(row.bankedBounty) ? row.bankedBounty : 0;
    const chest = Number.isFinite(row.hangarBounty) ? row.hangarBounty : 0;
    if (retired) {
      result.bankLine = `Retired run — unranked. The hangar kept ${banked} secured Scrap.`;
    } else {
      result.bankLine = row.recordRules && row.recordRules.mode === 'practice'
        ? 'A drill — nothing carries back to the hangar.'
        : `The hangar banked ${banked} from this run and the chest now holds ${chest}.`;
    }
  },

  /**
   * T12 round 2: retained settlements form an identity-keyed queue, oldest first.
   * A round-30 win whose write failed queues ahead of the deep run's own ending
   * (Keep Going clears `_result` but never this queue), so the deep death's failed
   * write queues behind it instead of overwriting the win snapshot. Enqueue is
   * idempotent per identity: a duplicate publish of a queued ending re-notes the
   * same entry, never a second one.
   */
  _enqueuePendingSettlement(entry) {
    if (!Array.isArray(this._pendingSettlements)) this._pendingSettlements = [];
    if (this._pendingSettlements.some((queued) => queued && queued.identity === entry.identity)) return false;
    this._pendingSettlements.push({ ...entry, epoch: this._runEpoch });
    // A fresh ending gets its first tick retry at once; the backoff is per outage.
    this._settleRetryWait = 0;
    this._settleRetryFailures = 0;
    return true;
  },

  _removePendingSettlement(identity) {
    if (!Array.isArray(this._pendingSettlements)) return;
    const index = this._pendingSettlements.findIndex((queued) => queued && queued.identity === identity);
    if (index >= 0) this._pendingSettlements.splice(index, 1);
  },

  /**
   * T12 round 3: is this queued entry the victory a still-live deep run
   * continued from? Keep Going mints no new run — runSession stamps
   * retireToken once per begin and survivalRun stamps telemetry.deepContinued
   * on the same run object — so the queued win snapshot and the live run share
   * that token while the live phase is not terminal. A drain landing in this
   * state must not release the checkpoint: the slot now belongs to the deep
   * run's own draft, and the deep ending's own settle releases it.
   */
  _pendingIsLiveDeepPredecessor(pending) {
    if (!pending || !pending.result || pending.result.outcome !== 'victory') return false;
    const live = this.state && this.state.run;
    if (!live || !live.telemetry || live.telemetry.deepContinued !== true) return false;
    if (live.phase === 'ended' || live.phase === 'victory' || live.phase === 'inactive') return false;
    const token = pending.run && Number.isSafeInteger(pending.run.retireToken)
      ? pending.run.retireToken : null;
    return token != null && Number.isSafeInteger(live.retireToken) && live.retireToken === token;
  },

  /**
   * T12: settle retained snapshots after their first writes failed, oldest first.
   * Exactly-once is the records layer's settle key; this only replays the same
   * result+run inputs until that key lands, then stamps the figures onto the
   * published result and releases the checkpoint (seed-guarded, in case a newer
   * run owns the slot). Stops at the first failure with the rest of the queue
   * retained in order; spent entries (landed or declined) leave the queue.
   * Returns true when nothing is owed any more.
   */
  _retryPendingSettlement() {
    if (!Array.isArray(this._pendingSettlements)) this._pendingSettlements = [];
    while (this._pendingSettlements.length) {
      const pending = this._pendingSettlements[0];
      let settled = null;
      try {
        settled = settleCrucibleRun({ result: pending.result, run: pending.run });
      } catch {
        return false;
      }
      if (!settled) {
        if (pendingCrucibleSettlement(pending)) return false;
        // The records layer declined without a failed write (nothing-to-pay shape):
        // nothing is owed — drop the snapshot rather than retry forever.
        if (pending.epoch === this._runEpoch) this._recordSettledIdentity(pending.identity, null);
        this._removePendingSettlement(pending.identity);
        continue;
      }
      this._removePendingSettlement(pending.identity);
      if (pending.epoch !== this._runEpoch) continue;
      this._recordSettledIdentity(pending.identity, settled);
      const retired = pending.result.stopReason === 'player_retired';
      this._applySettlement(pending.result, settled, retired);
      if (this._result && this._result !== pending.result && this._resultIdentity === pending.identity) {
        this._applySettlement(this._result, settled, retired);
      }
      if (this._result && (this._result === pending.result || this._resultIdentity === pending.identity)) {
        this._resultSeq = (this._resultSeq || 0) + 1;
      }
      // The records gate stays up while later entries are still owed, so this
      // per-entry release only lands once the queue's last entry has settled —
      // unless that entry is the win a live deep run continued from: the slot
      // is the deep run's draft checkpoint now, and its own ending releases it.
      if (!this._pendingIsLiveDeepPredecessor(pending)) {
        clearSwarmResume(undefined, { onlySeed: pending.result.seed });
      }
    }
    return true;
  },

  _publish(outcome) {
    const run = this.state && this.state.run;
    if (!run || run.kind !== 'survival') return;
    if (run.telemetry?.saucerFlight) {
      if (this._resultEnded) return;
      this._result = { saucerFlight: true, ruleset: SWARM_RULESET, seed: run.seed };
      this._resultEnded = true;
      this._resultSeq = (this._resultSeq || 0) + 1;
      this._announceResults(this._result);
      return;
    }
    // A terminal record is locked: redundant run:ended/transition receipts while the run sits
    // ended cannot rewrite it. A publish that ran while the run was still live — a raw abort
    // receipt landing in loadout — is not a terminal record: the same run may still reach a
    // real end, and that end must publish.
    if (this._result && this._resultEnded === true
      && (run.phase === 'ended' || run.phase === 'victory')) {
      // T12: the terminal lock used to swallow the retry too — a duplicate receipt
      // after a failed profile write returned here and the settlement was lost.
      // Retained pending settlements retry against their snapshots instead.
      if (this._pendingSettlements && this._pendingSettlements.length) this._retryPendingSettlement();
      return;
    }
    const wave = Number.isInteger(run.wave) ? run.wave : 0;
    const liveMult = run.style && Number.isFinite(run.style.multiplier) ? run.style.multiplier : 1;
    if (liveMult > this._stylePeak) this._stylePeak = liveMult;
    const receipt = this._defeatReceipt;
    if (this._stuntKills.length === 0 && this.state && this.state.stunts?.combo) {
      const combo = this.state.stunts.combo;
      const acts = Array.isArray(combo.acts) ? combo.acts : [];
      const lastTricks = Array.isArray(combo.lastTricks) ? combo.lastTricks : [];
      for (const act of [...acts, ...lastTricks]) {
        if (act && act.name) {
          this._stuntKills.push({
            name: act.name,
            trickId: act.trickId || null,
            family: act.family || null,
            points: Number(act.points) || 0,
            tick: this._tickNow(),
            simTime: this._simNow(),
          });
        }
      }
    }
    const pickEntries = Array.isArray(run.modifiers)
      ? run.modifiers.map((entry) => ({
        verb: (entry && entry.verb) || null,
        defId: (entry && entry.defId) || null,
        wave: Number.isInteger(entry && entry.wave) ? entry.wave : null,
        ...(entry?.startingEquipment === true ? { startingEquipment: true } : {}),
      }))
      : [];
    const rematch = this._rematchFor(run, wave);
    const result = {
      outcome,
      seed: Number.isInteger(run.seed) ? run.seed : 0,
      arenaId: run.arenaId || null,
      wave,
      deepestWave: Math.max(this._deepestWave, wave),
      wavesCleared: this._wavesCleared,
      kills: this._kills,
      // The longest kill chain the run held. In a swarm run this is the figure the player was
      // actually playing for, so the plate has to carry it out.
      bestChain: this._bestChain,
      score: Number.isInteger(run.score) ? run.score : 0,
      credits: Number.isInteger(run.credits) ? run.credits : 0,
      xp: Number.isInteger(run.xp) ? run.xp : 0,
      level: Number.isInteger(run.level) ? run.level : 1,
      picks: pickEntries,
      // SF-075: same-sea rematch record — attempt count, the prior run's physical metrics, and
      // one honest difference sentence (or null when nothing real moved).
      rematch,
      headline: this._planFailure
        ? `The arena could not build wave ${this._planFailure.wave}. The run was stopped.`
        : (outcome === 'defeat' && receipt
          ? deathSentence(receipt, { wave, rounds: run.ruleset === SWARM_RULESET })
          : outcomeSentence(outcome, { wave, rounds: run.ruleset === SWARM_RULESET, retired: run.result?.reason === 'player_retired' })),
      defeat: outcome === 'defeat' && receipt
        ? {
          attacker: receipt.attacker || null,
          source: receipt.source ? { kind: receipt.source.kind, label: receipt.source.label } : null,
          faction: receipt.faction || null,
          weapon: receipt.weapon || null,
          physicalLabel: receipt.physicalLabel || physicalWeaponLabelFromDamage({ tag: receipt.context }),
          direction: receipt.direction || null,
          dominantLayer: receipt.dominantLayer || null,
          cause: receipt.cause || null,
          fatalSummary: receipt.fatalSummary || null,
          vitalsPct: receipt.vitalsPct || null,
        }
        : null,
      // PQ-174.06: the death as a story beat — its physical cause, the telegraph the player
      // missed with its lead time, and what could have been done. Resolved from the tells and
      // hits the run recorded, so it is never a generic "you died".
      death: outcome === 'defeat'
        ? this._deathStory(receipt, wave)
        : null,
      // PQ-174.06: the run told back — best chain, the waves that did the work, the heaviest
      // hit ridden out, the first kill, the style peak — every line carrying its number.
      ...(this._clean.length ? { clean: this._clean.slice() } : {}),
      moments: storyMomentsFor({
        rounds: run.ruleset === SWARM_RULESET,
        bestChain: this._bestChain,
        chainWave: this._chainPeak && this._chainPeak.wave,
        waveStats: this._waveStats,
        heaviestHit: this._heaviestHit,
        firstKillInS: this._firstKillSimTime != null && this._runStartSimTime != null
          ? Math.max(0, this._firstKillSimTime - this._runStartSimTime)
          : null,
        stylePeak: this._stylePeak,
        stuntKills: this._stuntKills,
      }),
      // PQ-174.06: the build the player converged on, and its shareable code — both read from
      // the draft the run recorded, never a constant.
      // Run Over's best moment (04_SWARM.md §8): the run's best room kill, else its best chain,
      // else its busiest round — structured, so the plate words it.
      bestMoment: this._hero || bestMomentFor({
        bestHaul: this._bestHaul,
        stuntKills: this._stuntKills,
        bestChain: this._bestChain,
        chainWave: this._chainPeak && this._chainPeak.wave,
        waveStats: this._waveStats,
      }),
      buildName: buildNameFor(pickEntries),
      buildCode: buildCodeFor(pickEntries),
      // PQ-174.06: when the run ended, so a retry can be measured from the death moment.
      endedAt: this._deathMark
        ? { tick: this._deathMark.tick, simTime: this._deathMark.simTime }
        : { tick: this._tickNow(), simTime: this._simNow() },
      // The last hits before the end, so "what actually took me apart" is answerable even when the
      // killing blow was not the interesting one.
      damageTrail: this._damageTrail.slice(),
      style: {
        multiplier: run.style && Number.isFinite(run.style.multiplier) ? run.style.multiplier : 1,
        recentCauses: run.style && Array.isArray(run.style.recentCauses) ? run.style.recentCauses.slice() : [],
      },
    };
    // C01-01 — the whole line's sim duration, so a win's record time is measured on the
    // same clock the fight ran on (never wall time).
    result.durationS = this._runStartSimTime != null
      ? Math.max(0, result.endedAt.simTime - this._runStartSimTime)
      : null;
    const challenge = challengeFromRun(run);
    if (run.telemetry?.dailyDateKey) result.dailyDateKey = run.telemetry.dailyDateKey;
    result.ruleset = challenge.ruleset;
    // Freeze the last hand with the worker's result. A delayed plate can outlive the
    // pilot record. Only known rank ids travel, never the player's profile or save.
    if (challenge.ruleset === SWARM_RULESET) {
      const player = this.state.player;
      const hullId = player?.ownedShips?.[player.activeShipIndex || 0]?.defId
        || this.state.entities?.get(this.state.playerId)?.data?.defId;
      if (hullId) result.swarmBuild = {
        hullId,
        nodes: Array.isArray(run.pilot?.nodes) ? run.pilot.nodes.filter(isSwarmRankCardId) : [],
      };
    }
    result.trialId = challenge.trialId;
    result.mutators = challenge.mutators.slice();
    result.stopReason = stopReasonFor(
      outcome,
      run.result && run.result.reason,
      this._stopReason,
    );
    result.extracted = outcome === 'extracted';
    result.mode = challenge.ruleset === 'endless'
      || challenge.ruleset === SWARM_RULESET
      ? challenge.ruleset
      : 'arc';
    result.unlocksEarned = [];
    result.highestRoundEntered=Math.max(this._highestEntered,this._deepestWave);
    result.lastRoundCleared=this._deepestWave;
    if (this._endlessTwistsBeaten && this._endlessTwistsBeaten.length > 0) {
      result.endlessTwistsBeaten = this._endlessTwistsBeaten.map((row) => ({ ...row }));
    }
    // SWARM-04: the facts the ladder settles from — where the run began (a checkpoint start
    // begins mid-ladder), each zone's peak chain, and each zone's defeat count.
    result.startWave = run.telemetry && Number.isInteger(run.telemetry.startWave)
      ? run.telemetry.startWave : 1;
    result.zoneChains = { ...this._zoneChains };
    result.zoneDeaths = { ...this._zoneDeaths };
    result.roundThreatBudget=run.threatBudget;
    result.roundThreatResolved=run.resolvedThreat;
    result.remainingEnemies=Math.max(0,(run.threatBudget??0)-(run.resolvedThreat??0));
    result.recordRules=this._stuntRules;
    // SWARM-08 B5 — the journey the run actually flew, snapshotted onto the result so the
    // results plate, the record row and the hangar all read one stamp.
    result.circuit = circuitSummaryFor(run);
    // RC-CRUCIBLE-DOOR (row 481): the Grudge Ledger's cause — the defeat receipt's named
    // attacker and weapon ride the result so the filed row never re-derives them.
    if (outcome === 'defeat' && this._defeatReceipt) {
      const receipt = this._defeatReceipt;
      result.deathBy = {
        attacker: receipt.attacker || (receipt.source && receipt.source.label) || null,
        weapon: receipt.weapon || null,
      };
    }
    // R45-RUNOVER-BOSS: a Swarm death with the champion still standing carries its name and the
    // hull it had left, so Run Over can say how close the pilot came.
    if (outcome === 'defeat' && challenge.ruleset === SWARM_RULESET
      && this._bossLast && this._bossLast.frac > 0) {
      result.boss = { name: this._bossLast.name, frac: this._bossLast.frac };
    }
    // Keep invalid Circuit identity visible even when there is no valid summary to publish.
    result.recordRules = recordRulesFor(result, run);
    if (challenge.ruleset === SWARM_RULESET && this._witnessedRank && result.recordRules.mode !== 'practice'
      && !result.recordRules.circuit && !result.circuit && result.stopReason !== 'player_retired'
      && (run.phase === 'ended' || run.phase === 'victory')) result.witnessedRank = this._witnessedRank;
    // The stake also rides the record rules' loadoutRules JSON; surface it flat for the rows.
    result.swarmStake = run.telemetry && typeof run.telemetry.swarmStake === 'string'
      ? run.telemetry.swarmStake
      : null;
    if (challenge.ruleset === SWARM_RULESET) {
      if (this._shattered) result.cargoShattered = this._shattered;
      if (run.telemetry?.kilnWager) result.kilnWager = { ...run.telemetry.kilnWager };
      const round = Math.max(this._highestEntered, run.wave || 0);
      if (outcome === 'defeat' || (outcome === 'victory' && isSwarmBossWave(round))) {
        const next = swarmCourseFor(round + 1, run.arenaId);
        const id = receipt?.killerId ?? receipt?.attackerId ?? receipt?.source?.entityId;
        const contact = id != null && (!receipt?.source?.kind || receipt.source.kind === 'contact');
        result.teach = {
          killerAnswer: contact ? killerAnswer(this._entityById(id)?.data) || run.telemetry?.recentKillerLabels?.[id]?.answer || null : null,
          nextRound: next ? 'Round ' + next.round + ', ' + next.name + ' · ' + (next.question || next.twist) : null,
        };
      }
      const threats = run.telemetry && Array.isArray(run.telemetry.threats) ? run.telemetry.threats : [];
      if (threats.length) result.threats = threats.slice();
      const pacts = run.telemetry && Array.isArray(run.telemetry.pacts) ? run.telemetry.pacts : [];
      if (pacts.length) result.pacts = pacts.slice();
    }
    if (this._deadHull) result.wreck = structuredClone(this._deadHull);
    result.bestLine=this.state.stunts?.combo?.bestLine?structuredClone(this.state.stunts.combo.bestLine):null;
    result.stuntKills = this._stuntKills.map((s) => ({ ...s }));
    result.combo = this.state && this.state.stunts?.combo ? structuredClone(this.state.stunts.combo) : null;
    // PQ-146 Phase 3: the round's named tricks with counts, best chain and banked total, read
    // from the same combo snapshot — the results plate prints them beside the combo figures.
    result.stuntRoundRows = stuntRoundRows(result.combo);
    // T12: settle exactly once per result identity. A durable identity replays its
    // settled rows (a non-terminal re-publish still rebuilds its result above, but
    // never re-spends the purse or re-files the record); a failed profile write
    // retains this exact result+run snapshot for _retryPendingSettlement instead
    // of being swallowed by the catch below.
    this._resultIdentity = this._settleIdentityFor(run, outcome, result);
    try {
      const retired = result.stopReason === 'player_retired';
      if (retired) {
        result.unranked = true;
        result.bankLine = 'Retired run — unranked. Unbanked salvage does not carry back to the hangar.';
      }
      const prior = this._settledRows ? this._settledRows.get(this._resultIdentity) : null;
      if (prior) {
        this._applySettlement(result, prior, retired);
      } else {
        const settled = settleCrucibleRun({ result, run });
        if (settled) {
          this._recordSettledIdentity(this._resultIdentity, settled);
          this._applySettlement(result, settled, retired);
          this._removePendingSettlement(this._resultIdentity);
          // Durable now: the checkpoint may go (survivalRun also clears it on this
          // fan-out; the seed guard keeps a newer run's slot safe on retries).
          clearSwarmResume(undefined, { onlySeed: result.seed });
        } else if (pendingCrucibleSettlement({ result, run })) {
          this._enqueuePendingSettlement({
            identity: this._resultIdentity,
            result,
            run: this._snapshotRun(run),
          });
        } else {
          // Declined without a failed write (nothing-to-pay retire shape): durable
          // by definition — remember it so duplicates never re-enter the settle.
          this._recordSettledIdentity(this._resultIdentity, null);
        }
      }
    } catch {
      // A local-record failure must not swallow the results the player is owed:
      // retain the snapshot so the write retries instead of vanishing here. A
      // throw AFTER the identity was recorded durable (e.g. in the checkpoint
      // release) must not retain — the retry would replay the duplicate shape.
      if (!this._settledRows || !this._settledRows.has(this._resultIdentity)) {
        const snapshot = this._snapshotRun(run);
        this._enqueuePendingSettlement({
          identity: this._resultIdentity,
          result,
          run: snapshot,
        });
        // T12 round 3: settle threw before it could note the owed key itself
        // (the ordinary storage-down return notes it and lands here never), so
        // the gate would stand open during this same fan-out's checkpoint
        // clear. Note it from the same snapshot with the records layer's own
        // settle-key derivation, restoring queue==flag on the throw path.
        try { noteCrucibleSettlementOwed({ result, run: snapshot }); } catch { /* the queued snapshot still retries on the tick */ }
      }
    }
    // SF-075: the rematch sentence leads the story moments — it is the run's headline on a
    // rematched sea. One extra row over the usual cap is the whole point of the feature.
    if (rematch && rematch.line) {
      result.moments = [{ text: rematch.line }, ...result.moments].slice(0, DEATH_MOMENT_LIMIT + 1);
    }
    // The hero's clip, win or lose: the detached retention when it matured,
    // else one last cut from whatever ring is left at the end. Either way the
    // clip must be FOR this hero — an unrelated death never replays under a
    // new label, and with no complete clip the moment stands on words alone.
    let heroTape = this._heroTape();
    if (!heroTape && this._hero && this._heroClipTriedHero !== this._hero) {
      try { heroTape = retainedRelayTape(this.state, this._hero); }
      catch { /* Optional footage must never prevent the results from opening. */ }
      if (heroTape) {
        // A fallback cut sealed inside the aftermath window is truncated,
        // not final: flag it incomplete so retention re-cuts it whole at
        // maturity — the run may yet continue (Keep Going), or the defeat
        // plate may still be held while the aftermath records.
        const hit = Math.floor(this._hero.tick / KILLCAM_SAMPLE_STRIDE);
        this._heroClip = {
          hero: this._hero, epoch: this._runEpoch, tape: heroTape,
          complete: killcamSampleSeq() >= hit + KILLCAM_RELAY_AFTERMATH_SAMPLES,
        };
      }
    }
    if (heroTape) result.highlight = heroTape;
    this._result = result;
    this._resultEnded = run.phase === 'ended' || run.phase === 'victory';
    this._resultSeq = (this._resultSeq || 0) + 1;
    // A Swarm death lets the explosion play first: the record is settled and readable now, but
    // the plate (run:resultsReady) opens RESULTS_DEATH_DELAY_S of world time after the death,
    // from update(), never inside the death's own fan-out.
    if (outcome === 'defeat' && this._stopReason === 'player_death' && challenge.ruleset === SWARM_RULESET
      && this._deathMark) {
      this._pendingResults = {
        result,
        seed: run.seed,
        dueSimTime: this._deathMark.simTime + RESULTS_DEATH_DELAY_S,
        dueTick: this._deathMark.tick + RESULTS_DEATH_DELAY_TICKS,
      };
      return;
    }
    this._announceResults(result);
  },

  _announceResults(result) {
    this._emit('run:resultsReady', result);
  },

  /** Opens a held Run Over plate once the world clock reaches its due time. */
  update() {
    // A hero incident's clip detaches the moment its aftermath is recorded —
    // ticks, not rounds, after the blow — because the ring rolls on without it.
    this._tryRetainHeroClip();
    // T12: settlements whose first writes failed retry on the tick, oldest first —
    // the records land exactly once whenever storage recovers, not only if a
    // duplicate end notification happens to arrive. A failed tick retry backs off
    // (1 s, 2 s, 4 s … capped at 60 s of ticks): a full disk never recovers by
    // itself, and re-serialising the whole profile every tick stutters the sim.
    if (this._pendingSettlements && this._pendingSettlements.length) {
      if ((this._settleRetryWait || 0) > 0) {
        this._settleRetryWait -= 1;
      } else if (this._retryPendingSettlement()) {
        this._settleRetryFailures = 0;
      } else {
        const failures = this._settleRetryFailures || 0;
        this._settleRetryWait = Math.min(SETTLE_RETRY_BASE_TICKS * 2 ** Math.min(failures, 6), SETTLE_RETRY_MAX_TICKS);
        this._settleRetryFailures = failures + 1;
      }
    }
    const pending = this._pendingResults;
    if (!pending) return;
    const run = this.state && this.state.run;
    // The run was left (menu, a new run) before the plate was due: there is nothing to open.
    if (!run || run.kind !== 'survival' || run.seed !== pending.seed || (run.phase !== 'ended' && run.phase !== 'victory')) {
      // Listeners (achievements, ghost, teaching cleanups) still need the result; only the plate is skipped.
      this._pendingResults = null;
      this._emit('run:resultsReady', pending.result);
      return;
    }
    if (this._simNow() < pending.dueSimTime && this._tickNow() < pending.dueTick) return;
    this._pendingResults = null;
    this._announceResults(pending.result);
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  _entityById(id) {
    if (id == null || !this.state || !this.state.entities || typeof this.state.entities.get !== 'function') {
      return null;
    }
    return this.state.entities.get(id) || null;
  },

  _closingOf(killerId) {
    const player = this._entityById(this.state && this.state.playerId);
    const killer = this._entityById(killerId);
    return hullClosingSpeed(player, killer);
  },

  /** The death story for a finished run: cause, missed telegraph with lead time, counterplay. */
  _deathStory(receipt, wave) {
    const deathSimTime = this._deathMark ? this._deathMark.simTime : this._simNow();
    const killerId = receipt && (receipt.killerId ?? receipt.attackerId
      ?? (receipt.source && receipt.source.entityId));
    const environmental = receipt?.source?.kind === 'environment' || receipt?.physicalLabel === 'arena impact';
    const closing = environmental ? null : this._closingOf(killerId);
    const enriched = receipt && typeof receipt === 'object'
      ? {
        ...receipt,
        closingHullsPerS: Number.isFinite(receipt.closingHullsPerS)
          ? receipt.closingHullsPerS
          : (closing ? closing.hullsPerS : null),
      }
      : receipt;
    const telegraph = resolveDeathTelegraph({
      receipt: enriched,
      damageTrail: this._damageTrail,
      telegraphTrail: this._telegraphTrail,
      wave,
      waveStartSimTime: this._waveStartWave === wave ? this._waveStartSimTime : null,
      deathSimTime,
    });
    return {
      causeText: deathCauseText(enriched, this._damageTrail),
      telegraphName: telegraph.name,
      telegraphLeadMs: telegraph.leadTimeMs,
      telegraphSource: telegraph.source,
      counterplay: counterplayFor(receipt),
      closingHullsPerS: enriched && Number.isFinite(enriched.closingHullsPerS)
        ? enriched.closingHullsPerS
        : null,
    };
  },
};
