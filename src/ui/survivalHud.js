// Survival run readout (PQ-133 / CRU-018 follow-up).
//
// Until this existed, a player flying a scored ten-wave run could see NOTHING about the run:
// not which wave they were on, not how many were left, not their score, not what they had earned.
// Every figure was already in state.run and nothing put it on the glass.
//
// Ownership: read-only. It never writes state.run, never emits a gameplay intent, and owns only
// its own DOM subtree under the bottom-left contextual stack (.sf-leftcontext, uiRoot.js:1388,
// which collapses to nothing when empty). It never touches src/ui/hud.js or styles/.
//
// Grammar (design/frontend/INSTRUMENT_GRAMMAR.md): 12px floor; numerals in the data face with
// tabular-nums; labels in the subhead face; colour by ROLE token only (--sf-you gain, --sf-foe
// threat, --sf-goal objective, --sf-calm chrome, --sf-paper copy) and never as the only channel —
// every figure carries its own word. No animation at all, so reduced-motion needs no variant.

import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_CLEANUP_TICKS,
  SURVIVAL_RUN_WAVE_COUNT,
  SURVIVAL_WAVE_INTRO_TICKS,
} from '../systems/survivalRun.js';
import { waveOpeningLine } from '../systems/survivalAnnounce.js';
import { buildCapitalBossRecord, capitalBossMeterFraction } from '../systems/capitalBossRecord.js';
import { isSwarmDeepRun, isSwarmRuleset } from '../systems/survivalSwarm.js';
import { swarmCourseFor } from '../data/swarmCourse.js';
import { arcadeEffectsLevel, kilnHostsArena } from '../data/swarmJuice.js';
import { circuitFor, circuitRoundFor, CIRCUIT_STAGE_COUNT, CIRCUIT_ROUNDS_PER_STAGE } from '../systems/survivalCircuit.js';
import {
  deathCauseText,
  telegraphWord,
} from '../systems/survivalResults.js';
import { runXpForLevel } from '../core/runState.js';
import { styleMultiplier } from '../systems/stuntCombo.js';
import { SWARM_CHAIN_VARIED_STEP, SWARM_CHAIN_WARN_S, SWARM_CHAIN_WINDOW_S } from '../systems/swarmChain.js';
import { resolveActionLabel } from '../data/inputBindingLabels.js';
import { swarmOwnedTapMods } from '../systems/playerModifiers.js';
import { indexedShipLikeOrEntitiesScan } from '../world/livingWorldViews.js';
import { FOUNDRY_APPROACH_ALERT, FOUNDRY_RETURN_ALERT } from './alerts.js';
import { runRulesetLabel } from './windowTitle.js';
import { createPilotBreathController } from './pilotCards.js';
import { loadCrucibleMeta } from '../systems/survivalRecords.js';
import { ENEMY_JOB_WORDS, castJobs } from '../data/enemyJobs.js';
import { CONTACT_JOB_PALETTE, CONTACT_ROLE_GLYPHS } from './map/tacticalMapGrammar.js';
import { isSwarmGlass, isSwarmHudActive } from './swarmGlass.js';
import {
  SWARM_HUD_BODY_CLASS,
  SWARM_PICK_PULSE_S,
  SWARM_ROOM_KILL_FLASH_S,
  SWARM_ROOM_KILL_MULTIPLIER,
  createSwarmHudLayer,
  formatRoomMultiplier,
  formatSwarmPickLabel,
  formatSwarmRoundKicker,
  formatSwarmRoundName,
  isRoomKillCausePhrase,
} from './swarmHudLayer.js';
import { getSwarmTeaching, SWARM_TEACH_MECHANIC } from './swarmTeaching.js';

const STYLE_ID = 'sf-crun-css';
/** How long an earn receipt stays on screen, in sim seconds. */
export const EARN_RECEIPT_S = 2.6;
/** OVH-01b: "LEVEL n" rides the bar this long; the bar's one flash is shorter. Sim seconds. */
export const LEVEL_RIDE_S = 1.2;
export const XP_FLASH_S = 0.6;
/** HUD-2 Item 11: how long the composed cast banner sits on the round card, in sim seconds. */
export const CAST_ANNOUNCE_S = 3.2;
/** Show the tactical counter hint only on a player's first few Swarm runs. */
export const CAST_ANSWER_RUN_LIMIT = 3;

export function shouldShowCastAnswer(profile = null) {
  if (!profile || !Array.isArray(profile.history)) return true;
  return profile.history.length < CAST_ANSWER_RUN_LIMIT;
}

/** Miniature inline SVG matching the exact contact-job silhouettes in tacticalMapGrammar.js. */
export function castJobGlyphSvg(jobId) {
  const color = CONTACT_JOB_PALETTE[jobId] || '#ff6fae';
  const label = CONTACT_ROLE_GLYPHS[jobId]?.word || jobId;
  let inner = '';
  if (jobId === 'rush') {
    inner = `<path d="M0-5.8L4 4.4 0 1.6-4 4.4Z" fill="${color}" stroke="#040b12" stroke-width="1"/>`;
  } else if (jobId === 'burst') {
    inner = `<path d="M0-7L1.7-1.7 5.6 0 1.7 1.7 0 5.6-1.7 1.7-5.6 0-1.7-1.7Z" fill="${color}" stroke="#040b12" stroke-width=".9"/><circle r="1.4" fill="#fff1cf"/>`;
  } else if (jobId === 'reach') {
    inner = `<path d="M0-6.2L1.9 1.2 4.4 4.6 0 3.2-4.4 4.6-1.9 1.2Z" fill="${color}" stroke="#040b12" stroke-width=".9"/><path d="M0-7.6V-9.8" stroke="${color}" stroke-width="1.4" stroke-linecap="round"/>`;
  } else if (jobId === 'wall') {
    inner = `<path d="M-5.4-3.4L-3.2-5.4H3.2L5.4-3.4V4.6H-5.4Z" fill="${color}" stroke="#040b12" stroke-width="1"/><path d="M-3.2-1.8H3.2M-3.2 1.4H3.2" stroke="#040b12" stroke-width="1.2"/>`;
  } else if (jobId === 'skirmish') {
    inner = `<path d="M0-5.4Q4.6-3.6 6.2 4.2Q3.2.6 0 .4Q-3.2.6-6.2 4.2Q-4.6-3.6 0-5.4Z" fill="${color}" stroke="#040b12" stroke-width=".9"/>`;
  } else if (jobId === 'deny') {
    inner = `<circle r="3.2" fill="${color}" stroke="#040b12" stroke-width=".9"/><circle r="6" fill="none" stroke="${color}" stroke-width="1.3" stroke-dasharray="4.5 3"/>`;
  } else if (jobId === 'seize') {
    inner = `<path d="M-4.6 4.6L-4.8-1.6-2.4-6-1.6-1.8 0-.6 1.6-1.8 2.4-6 4.8-1.6 4.6 4.6Z" fill="${color}" stroke="#040b12" stroke-width=".9"/>`;
  } else if (jobId === 'source') {
    inner = `<polygon points="5.2,0 2.6,4.5 -2.6,4.5 -5.2,0 -2.6,-4.5 2.6,-4.5" fill="${color}" stroke="#040b12" stroke-width=".9"/><circle r="1.5" fill="#fff1cf"/><circle cx="0" cy="-7.6" r="1.2" fill="${color}"/><circle cx="6.6" cy="3.8" r="1.2" fill="${color}"/><circle cx="-6.6" cy="3.8" r="1.2" fill="${color}"/>`;
  } else {
    inner = `<circle r="4.2" fill="${color}" stroke="#040b12" stroke-width="1"/>`;
  }
  return `<svg class="sf-crun__castglyph" viewBox="-10 -10 20 20" width="14" height="14" aria-label="${label}" role="img">${inner}</svg>`;
}

/** Build the cast readout model from an `encounter:castAnnounced` payload. */
export function buildCastAnnouncementModel(payload, { showAnswer = true } = {}) {
  if (!payload || typeof payload !== 'object') return null;
  const jobs = [];
  if (Array.isArray(payload.jobs)) {
    for (const j of payload.jobs) {
      if (typeof j === 'string' && CONTACT_JOB_PALETTE[j] && !jobs.includes(j)) jobs.push(j);
    }
  }
  if (!jobs.length && Array.isArray(payload.groups)) {
    const flatCast = [];
    for (const g of payload.groups) {
      if (Array.isArray(g?.cast)) flatCast.push(...g.cast);
    }
    for (const j of castJobs(flatCast)) {
      if (CONTACT_JOB_PALETTE[j] && !jobs.includes(j)) jobs.push(j);
    }
  }
  let line = typeof payload.line === 'string' ? payload.line.trim() : '';
  if (!line && jobs.length) {
    const phrases = jobs.slice(0, 2).map((j) => ENEMY_JOB_WORDS[j]?.one).filter(Boolean);
    if (phrases.length) {
      const joined = phrases.join(' with ');
      line = joined.charAt(0).toUpperCase() + joined.slice(1);
    }
  }
  if (!line && !jobs.length) return null;
  let answer = '';
  if (showAnswer) {
    answer = typeof payload.answer === 'string' ? payload.answer.trim() : '';
    if (!answer && jobs.length) answer = ENEMY_JOB_WORDS[jobs[0]]?.answer || '';
  }
  return {
    wave: Number.isInteger(payload.wave) ? payload.wave : null,
    jobs: jobs.slice(0, 4),
    line,
    answer,
  };
}

/** Phase word the player reads. Never a phase id — 'wave_intro' is not a thing anyone says. */
export const PHASE_WORDS = Object.freeze({
  loadout: 'STANDBY',
  arena_intro: 'ARENA',
  wave_intro: 'INBOUND',
  active: 'FIGHT',
  cleanup: 'CLEAR',
  draft: 'REARM',
  refit: 'REFIT',
  victory: 'CLEARED',
  ended: 'LOST',
});

/**
 * The word for a phase. 'inactive' is deliberately absent: the readout is hidden entirely then,
 * so a word for it would be a label nobody can ever see. An unknown phase still renders as words,
 * never as a raw snake_case id.
 */
export function phaseWord(phase) {
  const word = PHASE_WORDS[phase];
  if (word) return word;
  return String(phase || '').replace(/_/g, ' ').toUpperCase() || 'RUN';
}

/**
 * What KIND of wave this is, in a word. A boss wave and a chaff wave both read as "FIGHT"
 * otherwise, which is exactly the moment a player most wants to be told which one they are in.
 * Unknown objectives fall back to the phase word rather than inventing a label.
 */
export const OBJECTIVE_WORDS = Object.freeze({
  resolve_hostiles: null,   // the ordinary case — the phase word already says FIGHT
  elite_hunt: 'ELITE',
  boss: 'BOSS',
  // SWARM-08 B5 — a Circuit survive round is a timed hold, and the word is the whole rule.
  survive: 'SURVIVE',
  defend: 'BEACON',
  escort: 'ESCORT',
  nodes: 'NODES',
  hold: 'HOLD',
  collect: 'CORES',
  commander: 'COMMANDER',
  reach: 'GATE',
});

export function objectiveWord(objectiveKind) {
  const word = OBJECTIVE_WORDS[objectiveKind];
  return typeof word === 'string' ? word : null;
}

/**
 * The swarm round counter's own word: `ROUND 31` before the win's continue, `ROUND 31 · DEEP`
 * past it. Same figure, one suffix — the deep water is announced, not renumbered.
 */
export function swarmRoundWord(run) {
  const wave = Math.max(1, (run && run.wave) || 1);
  const word = `ROUND ${String(wave).padStart(2, '0')}`;
  return isSwarmDeepRun(run) ? `${word} · DEEP` : word;
}

/**
 * The Swarm round's display heading: the round number plus its authored course name
 * (e.g. "Round 4 · Mind the Gap") so the player always knows which room rule they are in.
 */
export function swarmRoundTitle(run) {
  const wave = Math.max(1, (run && run.wave) || 1);
  if (isSwarmDeepRun(run)) return `Round ${wave} · Deep`;
  const course = swarmCourseFor(wave, run?.arenaId);
  if (course && typeof course.name === 'string' && course.name) {
    return `Round ${wave} · ${course.name}`;
  }
  return `Round ${wave}`;
}

const MARK_GLYPHS = Object.freeze(['↑', '↗', '→', '↘', '↓', '↙', '←', '↖']);

/** Overhead bearing toward a circuit ring. Empty once the ship is inside it. */
export function circuitMarkGlyph(player, mark) {
  if (!player || !player.pos || !mark) return '';
  const dx = Number(mark.x) - Number(player.pos.x);
  const dz = Number(mark.z) - Number(player.pos.z);
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) return '';
  if (Math.hypot(dx, dz) <= (Number(mark.radius) || 0)) return '';
  const octant = Math.round((Math.atan2(-dx, dz) / (Math.PI * 2)) * 8);
  return MARK_GLYPHS[(octant + 8) % 8];
}

/** FIRST-PICTURE-1: one room name everywhere — the default room is
 *  "Madame Kiln's Foundry" (title + loading + catalog). */
export function arenaLabel(arenaId) {
  if (!arenaId) return 'ARENA';
  if (arenaId === 'helios_core') return 'MADAME KILN’S FOUNDRY';
  if (arenaId === 'tethys_hub') return 'TETHYS EXCHANGE';
  return String(arenaId).replace(/_/g, ' ').toUpperCase();
}

/**
 * What the last kill was, said once in Madame Kiln's voice (04_SWARM.md §4) — never a code word
 * and a bonus count ("TERRAIN +2"). A kill of a new kind, the one that grows the chain by two,
 * gets her exclamation.
 */
const CHAIN_CAUSE_WORDS = Object.freeze({
  direct: 'Clean shot', kinetic: 'Clean shot', explosive: 'Boom', terrain: 'Off the wall',
  collision: 'That was his friend', thrown: 'Thrown', field: 'Into the well', hazard: 'The room did that',
});
export function chainCauseBadge(cause, step) {
  if (typeof cause !== 'string' || cause.length === 0) return null;
  const word = CHAIN_CAUSE_WORDS[cause] || cause.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  return step === SWARM_CHAIN_VARIED_STEP ? `${word}!` : word;
}

/**
 * Shared single-owner coordination bridge between the Swarm HUD layer (`swarmHudLayer.js`,
 * driven by `survivalHud`) and `swarmJuiceHud.js`. Ensures ONE Boss Machine-Plate, ONE Chain
 * readout, and ONE thing at a time in the top-centre lane.
 * Purely UI-side presentation state — never persisted, never writes state.run.
 */
export const swarmChainBridge = {
  owner: null,
  chain: 0,
  best: 0,
  cause: null,
  step: 0,
  at: null,
  overdriveRate: 0,
  wave: 0,
  bannerActive: false,
  subCallActive: false,
  clearActive: false,
  bossHp: null,
  bossMove: '',
  bossInstruction: '',
  bossMoveUntil: 0,
  bossDownUntil: 0,
};

/**
 * Plain-language style / chain readout model (design/overhaul/04_SWARM.md §4):
 * speaks as a multiplier (×1.5, ×2, ×3, ×4, ×5, ×6) and at most one short line in Madame Kiln's
 * voice — never IGNITION / FLARE / NOVA or MIXED +2. Returns null when no chain is active.
 */
export function swarmStyleReadout(chain, { cause = null, step = 0, overdriveRate = 0, arenaId = null } = {}) {
  const n = Number.isFinite(chain) ? Math.max(0, Math.trunc(chain)) : 0;
  if (n <= 0) return null;
  let mult = '×1';
  let tier = 1;
  let pips = 1;
  let kilnTop = null;
  if (n >= 200) { mult = '×6'; tier = 5; pips = 4; kilnTop = 'Burn it down.'; }
  // SWARM-FIRST-RUN-1 — "The room's yours" is a host's handover: Kiln hosts the Foundry alone,
  // so elsewhere the same tier reads without claiming the room.
  else if (n >= 100) { mult = '×5'; tier = 5; pips = 4; kilnTop = kilnHostsArena(arenaId) ? "The room's yours." : 'Yours. All of it.'; }
  else if (n >= 50) { mult = '×4'; tier = 4; pips = 4; kilnTop = 'Keep it moving.'; }
  else if (n >= 25) { mult = '×3'; tier = 3; pips = 3; }
  else if (n >= 10) { mult = '×2'; tier = 2; pips = 2; }
  else if (n >= 5) { mult = '×1.5'; tier = 1; pips = 1; }
  const overdrive = Number.isFinite(overdriveRate) && overdriveRate > 0;
  const causeLine = chainCauseBadge(cause, step);
  const line = overdrive
    ? `Overdrive · guns ×${overdriveRate}`
    : (causeLine ? (/[.!]$/.test(causeLine) ? causeLine : `${causeLine}.`) : (kilnTop || ''));
  return { chain: n, mult, tier, pips, overdrive, line, kilnTop };
}

/**
 * The chain readout only exists once there is a multiplier to read. A one- to four-kill chain is
 * still ×1: flashing a bold red/amber ×1 above the plate taught the player that the chain had
 * already paid when it had not. The first real step (×1.5 at five kills) still shows, so the
 * instrument climbs from a number that means something.
 */
export function swarmChainReadout(chain, opts = null) {
  const style = Number.isFinite(chain) && chain > 0
    ? swarmStyleReadout(chain, opts || {})
    : null;
  return style && style.mult !== '×1' ? style : null;
}

/**
 * Seconds left in the chain window from the kill's sim-time anchor (INF-032). Pure: the same
 * subtraction swarmChain's lapse check runs — `expiresIn` restated from the event's `at` — so
 * the mark agrees with the four-second window by construction. Slow time advances simTime
 * slowly and pause freezes it, so the mark slows and freezes with the window itself. A
 * missing anchor reads as a full window: a chain that just started owes no depletion.
 */
export function chainWindowRemaining(chainAt, simNow) {
  if (!Number.isFinite(chainAt) || !Number.isFinite(simNow)) return SWARM_CHAIN_WINDOW_S;
  return Math.max(0, chainAt + SWARM_CHAIN_WINDOW_S - simNow);
}

/** Attached / total of a boss record's plate pips. */
function plateTally(plates) {
  let attached = 0;
  for (const plate of plates || []) if (plate && plate.attached) attached += 1;
  return { attached, total: plates ? plates.length : 0 };
}

/**
 * The boss row's figure is a percent of its own meter — hull fraction, or the
 * attached-plate fraction for a boss whose score ends the fight on parts. Never a bare N/M: "2/2"
 * read as a second boss census beside the announcer's alive/total (FIX-04).
 */
export function survivalBossFigureText(vitals) {
  const pct = vitals && Number.isFinite(vitals.pct) ? Math.max(0, Math.min(1, vitals.pct)) : null;
  return pct == null ? '—' : `${Math.round(pct * 100)}%`;
}

/** Live census for the wave: how many bodies are still out there, and how many are owed. */
export function threatCensus(run) {
  const planned = Number.isInteger(run && run.threatBudget) ? run.threatBudget : 0;
  const spawned = Number.isInteger(run && run.spawnedThreat) ? run.spawnedThreat : 0;
  const resolved = Number.isInteger(run && run.resolvedThreat) ? run.resolvedThreat : 0;
  const alive = Math.max(0, spawned - resolved);
  const total = Math.max(planned, spawned);
  const remaining = Math.max(alive, total - resolved);
  return { alive, total, remaining, resolved };
}

/** The Swarm quota tracks the full-ship cohort; plain words, no ALL-CAPS soup. */
export function threatPopulationLabel(ruleset, objective) {
  if (!isSwarmRuleset(ruleset)) return 'Threat';
  return !objective || objective.population === 'ships' ? 'Hostiles left' : 'Hostiles left';
}

/** The fitted Hero ability's live cue, using only the worker-owned HUD projection. */
export function heroManeuverHudCue(state) {
  if (state?.run?.kind !== 'survival' || state.mode !== 'flight') return null;
  const player = state.player;
  const index = Number(player?.activeShipIndex) || 0;
  const fitted = player?.ownedShips?.[index]?.fittings
    || state.entities?.get?.(state.playerId)?.data?.fittings || [];
  const pinball = fitted.includes('mod_pinball_rush');
  const boomerang = fitted.includes('mod_boomerang_run');
  const veil = fitted.includes('mod_veil_step');
  if (!pinball && !boomerang && !veil) return null;

  const model = state.heroManeuverReadModel;
  const mode = pinball ? 'pinball' : boomerang ? 'boomerang' : 'veil_step';
  if (!model || model.mode !== mode) {
    const label = pinball ? 'PINBALL RUSH' : boomerang ? 'BOOMERANG RUN' : 'VEIL STEP';
    return { mode, status: 'blocked', text: `${label} · getting ready` };
  }
  const name = model.targetName || 'hostile lock';
  const boost = resolveActionLabel(state, 'boost', { arrows: 'word', empty: 'set a key' });
  const veilModel = veil ? model.veil : null;
  const veilCue = veilModel
    ? veilModel.phase === 'aiming'
      ? `VEIL STEP · ${veilModel.text}`
      : `VEIL STEP · ${boost} hold / release · ${veilModel.text}`
    : null;
  if (mode === 'pinball') {
    const readiness = model.text || (model.reason
      ? String(model.reason).replaceAll('_', ' ') : 'status unavailable');
    const stage = model.phase === 'pinball_charge' ? `charging ${Math.round((model.charge || 0) * 1000)} ms`
      : model.phase === 'pinball_pending' ? 'dash committing'
        : model.phase === 'pinball_dash' ? `${model.contactCount || 0}/5 physical contacts` : null;
    return { mode, status: model.status,
      text: [stage ? `PINBALL RUSH · ${name} · ${stage}`
        : `PINBALL RUSH · ${boost} hold / release · ${readiness}`, veilCue]
        .filter(Boolean).join(' · ') };
  }
  if (mode === 'boomerang') {
    const action = resolveActionLabel(state, 'bomb', { arrows: 'word', empty: 'set a key' });
    const budget = Number.isFinite(model.energyRequired) ? ` · ${Math.ceil(model.energyRequired)} energy` : '';
    const stage = model.phase === 'bank' ? `physical bank · ${model.attackCommitted ? 'bomb away' : 'bomb reserved'}`
      : model.phase === 'return' ? `phase return · ${model.attackCommitted ? 'bomb away' : 'no bomb released'}` : null;
    const terminal = ['complete', 'attack_region_missed', 'target_lost', 'interrupted',
      'return_blocked', 'ordnance_refused'].includes(model.phase) ? model.text : null;
    return { mode, status: model.status,
      text: [stage ? `BOOMERANG RUN · ${name} · ${stage}${budget}`
        : terminal ? `BOOMERANG RUN · ${name} · ${terminal}${budget}`
          : `BOOMERANG RUN · ${action} start · ${model.text || model.reason || 'status unavailable'}`, veilCue]
        .filter(Boolean).join(' · ') };
  }
  return { mode, status: model.status, text: veilCue || `VEIL STEP · ${boost} hold / release · ${model.text || model.reason || 'status unavailable'}` };
}

/**
 * Player-facing clock from `run:waveProgress.remainingTicks`. The HUD never ticks this itself.
 * Format is `0:SS` so a sixty-second wave reads 0:60 … 0:00.
 */
export function waveCountdownClock(remainingTicks) {
  const ticks = Number.isInteger(remainingTicks) ? Math.max(0, remainingTicks) : 0;
  const seconds = Math.max(0, Math.ceil(ticks / 60));
  return `0:${String(seconds).padStart(2, '0')}`;
}

/**
 * C01-05 — a room twist's countdown chip. The owning module writes
 * `state.render.swarmTwistChip` ({ label, endsAtSimTime }); the HUD words the
 * remainder from the same simTime the owner runs on and never counts for it.
 * Returns null once the chip's own deadline passes so a stale flag hides itself.
 */
export function twistChipText(chip, simNow) {
  if (!chip || typeof chip.label !== 'string' || !chip.label) return null;
  const ends = Number.isFinite(chip.endsAtSimTime) ? chip.endsAtSimTime : null;
  if (ends == null || !Number.isFinite(simNow)) return chip.label;
  const remaining = Math.max(0, ends - simNow);
  if (remaining <= 0) return null;
  return `${chip.label} · ${waveCountdownClock(remaining * 60)}`;
}

/** Elapsed fraction 0..1 from the same payload. The fill is time, never kill count. */
export function waveElapsedFill(remainingTicks, durationTicks) {
  const duration = Number.isInteger(durationTicks) && durationTicks > 0 ? durationTicks : 0;
  if (duration <= 0) return 0;
  const remaining = Number.isInteger(remainingTicks) ? Math.max(0, remainingTicks) : 0;
  return Math.max(0, Math.min(1, (duration - remaining) / duration));
}

/**
 * The one level both readouts print. `run:levelUp` can cross the worker boundary a presented
 * frame before the state snapshot carries the new `run.level`; while the ride is live the event's
 * level is the earliest truth, so the corner `LV` and the centre `LEVEL` never disagree. After
 * the ride the snapshot owns it again.
 */
export function readoutLevel(runLevel, rideLevel = 0, rideUntil = -1, simTime = 0) {
  const base = Number.isInteger(runLevel) && runLevel > 0 ? runLevel : 1;
  const ride = Number.isInteger(rideLevel) && rideLevel > 0
    && Number.isFinite(rideUntil) && Number.isFinite(simTime) && simTime <= rideUntil
    ? rideLevel : 0;
  return Math.max(base, ride);
}

/** Fraction of this level's XP the player has earned, 0..1. */
export function levelProgress(run) {
  const xp = Number.isInteger(run && run.xp) ? run.xp : 0;
  const level = Number.isInteger(run && run.level) && run.level >= 1 ? run.level : 1;
  const floor = runXpForLevel(level);
  const ceiling = runXpForLevel(level + 1);
  if (!(ceiling > floor)) return 0;
  const t = (xp - floor) / (ceiling - floor);
  return t < 0 ? 0 : (t > 1 ? 1 : t);
}

/** One short line for an award. Returns null for an award with nothing worth announcing. */
export function earnLine(award) {
  if (!award) return null;
  const parts = [];
  // Swarm says one money word: Scrap (678f1a9ded), never CR.
  if (award.credits > 0) parts.push(`+${award.credits.toLocaleString('en-US')} SCRAP`);
  if (award.score > 0) {
    let line = `+${award.score} SCORE`;
    // A style settlement names its acts so the player learns what paid.
    if (award.reason === 'stunt_bank' && Array.isArray(award.bankActs)) {
      const names = award.bankActs.filter((n) => typeof n === 'string' && n.length > 0);
      if (names.length > 0) {
        const shown = names.slice(0, 3).join(', ');
        line += names.length > 3 ? ` · ${shown} +${names.length - 3}` : ` · ${shown}`;
      }
    } else if (award.reason === 'kill' && typeof award.causePhrase === 'string' && award.causePhrase) {
      line += ` · ${award.causePhrase}`;
    }
    parts.push(line);
  }
  if (award.xp > 0) parts.push(`+${award.xp} XP`);
  if (parts.length === 0) return null;
  return parts.join('   ');
}

/**
 * PQ-174.06: the death line on the glass — the physical cause and, when a tell was seen, the
 * telegraph missed with its warning time. DOM-free so a check can assert it headlessly.
 */
export function deathLineFor(receipt, tell = null, deathSimTime = 0) {
  const cause = deathCauseText(receipt);
  if (receipt?.source?.kind === 'environment' || receipt?.physicalLabel === 'arena impact') return cause;
  if (tell && typeof tell === 'object' && typeof tell.kind === 'string' && tell.kind
    && tell.attackerId != null && tell.attackerId === (receipt?.killerId ?? receipt?.attackerId)
    && Number.isFinite(tell.simTime) && Number.isFinite(deathSimTime)
    && deathSimTime >= tell.simTime && deathSimTime - tell.simTime <= 6) {
    const lead = Math.max(0, Math.round((deathSimTime - tell.simTime) * 1000));
    return `${cause} — missed ${telegraphWord(tell.kind)}, ${lead}ms warning.`;
  }
  return cause;
}

// toLocaleString pays the Intl machinery on every call; score/credits/kills move
// on kill events, not ticks, and the callsites alternate — so a small bounded map,
// not a single slot, covers ~every call.
const _numCache = new Map();
function num(value) {
  const n = Number.isFinite(value) ? Math.trunc(value) : 0;
  const hit = _numCache.get(n);
  if (hit !== undefined) return hit;
  const str = n.toLocaleString('en-US');
  if (_numCache.size >= 64) _numCache.clear();
  _numCache.set(n, str);
  return str;
}

export const survivalHud = {
  id: 'survivalHud',
  name: 'survivalHud',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this._dom = null;
    this._last = Object.create(null);
    this._earn = null;
    this._earnUntil = -1;
    this._objective = null;
    this._objectiveKind = null;
    this._plan = null;
    this._planWave = null;
    this._chain = 0;
    this._chainBest = 0;
    this._chainCause = null;
    this._chainStep = 0;
    this._chainAt = null;
    this._overdriveRate = 0;
    this._cast = null;
    this._castUntil = -1;
    this._castSig = '';
    this._profileCache = null;
    this._profileRunKey = '';
    this._waveProgress = null;
    this._foundryGuidance = new Map();
    this._death = null;
    this._lastTells = [];
    // The top-centre lane bridge is a singleton; a fresh HUD must not inherit the last run's
    // banner/clear state (the chain would hide behind a beat nobody is playing).
    swarmChainBridge.bannerActive = false;
    swarmChainBridge.subCallActive = false;
    swarmChainBridge.clearActive = false;
    // The style figure's memo (see update): the three printed numbers it was built from, and the
    // composed line. NaN forces one rebuild on the first frame a combo is live.
    this._stylePts = NaN;
    this._styleLinks = -1;
    this._styleCarry = NaN;
    this._styleActIds = [];
    this._styleActFams = [];
    this._styleFigText = '';
    // The till row's memo (see update): which ledger it was built from, and the composed line.
    this._modsRun = null;
    this._modsArr = null;
    this._modsLen = -1;
    this._modsTail = null;
    this._tapMods = [];
    this._modsText = '';
    this._unsubs = [];
    this._xpFlashUntil = -1;
    this._xpFlashAt = -1;
    this._levelRideLevel = 0;
    this._levelRideUntil = -1;
    this._levelRidePending = 0;
    this._pickPulseUntil = -1;
    this._pickPulseAt = -1;
    this._pickDelta = 1;
    this._roomMultValue = 0;
    this._roomMultUntil = -1;
    this._roomMultAt = -1;
    this._phaseTracked = null;
    this._phaseEnteredAt = 0;
    this._swarmLayer = null;
    this._swarmView = Object.create(null);
    this._swarmHudClass = null;
    this._pilot = null;
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:awarded', (p) => this._onAwarded(p)));
    this._unsubs.push(this.bus.on('run:levelUp', (p) => this._onLevelUp(p)));
    this._unsubs.push(this.bus.on('run:started', () => {
      this._clearEarn();
      this._plan = null;
      this._planWave = null;
      this._objective = null;
      this._objectiveKind = null;
      this._waveProgress = null;
      this._foundryGuidance.clear();
      this._death = null;
      this._lastTells = [];
      this._chain = 0;
      this._chainBest = 0;
      this._chainCause = null;
      this._chainStep = 0;
      this._chainAt = null;
      this._overdriveRate = 0;
      this._cast = null;
      this._castUntil = -1;
      this._castSig = '';
      this._xpFlashUntil = -1;
      this._xpFlashAt = -1;
      this._levelRideLevel = 0;
      this._levelRideUntil = -1;
      this._levelRidePending = 0;
      this._pickPulseUntil = -1;
      this._pickPulseAt = -1;
      this._pickDelta = 1;
      this._roomMultValue = 0;
      this._roomMultUntil = -1;
      this._roomMultAt = -1;
      this._phaseTracked = null;
      this._phaseEnteredAt = 0;
    }));
    const clearRunChrome = () => {
      this._clearSwarmBodyClasses();
      if (this._swarmLayer) this._swarmLayer.hide();
      if (swarmChainBridge.owner === 'layer') swarmChainBridge.owner = null;
    };
    this._unsubs.push(this.bus.on('run:ended', clearRunChrome));
    this._unsubs.push(this.bus.on('game:exitToMenu', clearRunChrome));
    this._unsubs.push(this.bus.on('save:restoring', clearRunChrome));
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveProgress', (p) => this._onWaveProgress(p)));
    this._unsubs.push(this.bus.on('encounter:castAnnounced', (p) => this._onCastAnnounced(p)));
    this._unsubs.push(this.bus.on('alert', (p) => {
      const key = p?.key;
      if (key !== FOUNDRY_APPROACH_ALERT && key !== FOUNDRY_RETURN_ALERT) return;
      if (p.action === 'clear') this._foundryGuidance.delete(key);
      else if (typeof p.text === 'string' && p.text) this._foundryGuidance.set(key, p.text);
    }));
    this._unsubs.push(this.bus.on('swarm:chain', (p) => this._onChain(p)));
    this._unsubs.push(this.bus.on('swarm:chainBroken', () => this._onChainBroken()));
    this._unsubs.push(this.bus.on('swarm:overdrive', (p) => this._onOverdrive(p)));
    // PQ-174.06: the death line on the glass. Read-only like everything else here — it names
    // the cause and the missed telegraph, and never emits.
    this._unsubs.push(this.bus.on('ai:telegraph', (p) => this._onTell(p)));
    this._unsubs.push(this.bus.on('player:death', (p) => this._onDeath(p)));
  },

  _clearSwarmBodyClasses() {
    if (typeof document !== 'undefined') {
      document.body?.classList?.remove(SWARM_HUD_BODY_CLASS, 'sf-swarm-flight', 'sf-run-flight');
    }
    this._swarmHudClass = false;
    this._swarmFlightClass = false;
    this._runFlightClass = false;
  },

  destroy() {
    if (this._pilot) { this._pilot.destroy(); this._pilot = null; }
    if (this._swarmLayer) { this._swarmLayer.destroy(); this._swarmLayer = null; }
    if (swarmChainBridge.owner === 'layer') swarmChainBridge.owner = null;
    this._clearSwarmBodyClasses();
    this._swarmHudClass = null;
    this._swarmFlightClass = null;
    this._runFlightClass = null;
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
    if (this._dom && this._dom.root && this._dom.root.parentNode) {
      this._dom.root.parentNode.removeChild(this._dom.root);
    }
    this._dom = null;
  },

  newGame() {
    this._clearEarn();
    this._clearSwarmBodyClasses();
    if (this._swarmLayer) this._swarmLayer.hide();
    this._waveProgress = null;
    this._foundryGuidance?.clear();
    this._death = null;
    this._lastTells = [];
    this._overdriveRate = 0;
    this._cast = null;
    this._castUntil = -1;
    this._castSig = '';
    this._xpFlashUntil = -1;
    this._xpFlashAt = -1;
    this._levelRideLevel = 0;
    this._levelRideUntil = -1;
    this._levelRidePending = 0;
    this._pickPulseUntil = -1;
    this._pickPulseAt = -1;
    this._roomMultValue = 0;
    this._roomMultUntil = -1;
    this._roomMultAt = -1;
    this._phaseTracked = null;
    this._phaseEnteredAt = 0;
  },

  update(dt, state) {
    // Headless contract: this is the whole of it. Node runs the sim with no document.
    if (typeof document === 'undefined') return;
    const st = state || this.state;
    if (!st) return;
    // OVH-01b: the Pilot Tree breath / "Pick at once" cards. No HUD DOM; reads state, acts on edges.
    if (!this._pilot && this.bus) this._pilot = createPilotBreathController({ state: st, bus: this.bus });
    if (this._pilot) this._pilot.tick(st);
    const run = st.run;
    const live = !!(run && run.kind === 'survival' && run.phase !== 'inactive');
    const swarmHud = isSwarmHudActive(st);
    if (this._swarmHudClass !== swarmHud) {
      this._swarmHudClass = swarmHud;
      document.body?.classList?.toggle(SWARM_HUD_BODY_CLASS, swarmHud);
    }
    const swarmFlight = swarmHud;
    if (this._swarmFlightClass !== swarmFlight) {
      this._swarmFlightClass = swarmFlight;
      document.body?.classList?.toggle('sf-swarm-flight', swarmFlight);
    }
    // Any live survival run in flight (Swarm, the Gauntlet): the voice line gets the measured lane
    // and the glass plate, so a long boss line never crosses the round panel.
    const runFlight = live && run.phase !== 'ended' && run.phase !== 'victory' && st.mode === 'flight';
    if (this._runFlightClass !== runFlight) {
      this._runFlightClass = runFlight;
      document.body?.classList?.toggle('sf-run-flight', runFlight);
    }
    if (!live || st.mode !== 'flight' || (st.ui && st.ui.docked)) {
      this._hide();
      if (this._swarmLayer) this._swarmLayer.hide();
      if (swarmChainBridge.owner === 'layer') swarmChainBridge.owner = null;
      return;
    }

    const swarm = isSwarmRuleset(run.ruleset);
    if (swarm) {
      // DEMO-SWARM-HUD-2: Swarm uses its own perimeter arcade layer (.sf-swhud), never the old
      // top-left .sf-crun card. Keep .sf-crun hidden and pay zero writes to it in Swarm mode.
      this._hide();
      if (!swarmHud) {
        if (this._swarmLayer) this._swarmLayer.hide();
        if (swarmChainBridge.owner === 'layer') swarmChainBridge.owner = null;
        return;
      }
      this._updateSwarmLayer(st, run);
      return;
    }

    if (this._swarmLayer) this._swarmLayer.hide();
    if (swarmChainBridge.owner === 'layer') swarmChainBridge.owner = null;

    const dom = this._ensureDom();
    if (!dom) return;
    this._show(dom);

    const census = threatCensus(run);
    const planForWave = this._planWave === run.wave ? this._plan : null;
    const objectiveKind = planForWave ? this._objectiveKind : null;
    const objective = objectiveWord(objectiveKind);
    // A boss or elite wave says so; everything else reads as the phase, which already says FIGHT.
    const fighting = run.phase === 'active' || run.phase === 'wave_intro';
    const phase = (fighting && objective) ? objective : phaseWord(run.phase);
    const mode = run.practice ? 'Practice' : (runRulesetLabel(run.ruleset) || 'Combat');
    this._setText(dom.label, `${mode.toUpperCase()} · ${arenaLabel(run.arenaId)}`);
    // A swarm run has no denominator: there is no last wave to count toward, and printing one
    // would be a lie about when it ends. SWARM-08 B5 — a Circuit run DOES have a finite shape,
    // so it prints the stage and the round inside it, then OVERTIME once the journey is done.
    const circuit = swarm ? circuitFor(run) : null;
    const circuitRound = circuit ? circuitRoundFor(run, run.wave) : null;
    const overtime = !!(circuit && circuit.status === 'overtime');
    // C01-03 — a banked win's continue is DEEP water, and the counter says so: same ROUND
    // figure, one suffix, the Circuit branches untouched.
    this._setText(dom.waveN, swarm
      ? circuitRound
        ? `STAGE ${circuitRound.stage}/${CIRCUIT_STAGE_COUNT} · ROUND ${circuitRound.localRound}/${CIRCUIT_ROUNDS_PER_STAGE}`
        : overtime
          ? `OVERTIME · ROUND ${String(Math.max(1, run.wave || 1)).padStart(2, '0')}`
          : swarmRoundWord(run)
      : `WAVE ${Math.max(1, run.wave || 1)} / ${SURVIVAL_RUN_WAVE_COUNT}`);
    this._setText(dom.phase, phase);
    // Second channel for the boss/elite call — the WORD changes, the colour only reinforces it.
    this._setClass(dom.phase, 'sf-crun__phase' + (fighting && objective ? ' sf-crun__phase--hot' : ''));

    const heroCue = heroManeuverHudCue(st);
    this._setHidden(dom.hero, !heroCue);
    if (heroCue) {
      this._setText(dom.hero, heroCue.text);
      this._setAttr(dom.hero, 'data-state', heroCue.status || 'blocked');
      this._setAttr(dom.hero, 'aria-label', `Hero maneuver, ${heroCue.text}`);
    }

    // During the opening, the instruction follows the announced wave. During active Foundry
    // flight, an imminent plate takes the same seat and yields back to the return bearing.
    const foundryFight = swarmFlight && run.phase === 'active' && run.arenaId === 'helios_core';
    const approach = foundryFight && this._foundryGuidance.get(FOUNDRY_APPROACH_ALERT);
    const guidance = approach || (foundryFight && run.wave === 1 && this._foundryGuidance.get(FOUNDRY_RETURN_ALERT));
    const instruction = guidance || (run.phase === 'wave_intro' && planForWave
      ? waveOpeningLine(run.wave, planForWave) : null);
    this._setClass(dom.intro, approach ? 'sf-crun__guidance sf-crun__guidance--warn'
      : guidance ? 'sf-crun__guidance' : 'sf-crun__intro');
    this._setHidden(dom.intro, !instruction);
    if (instruction) this._setText(dom.intro, instruction);

    // C01-05 — the room twist's own countdown: the owning module posts a deadline on
    // state.render, the chip words the remaining seconds and hides itself when it ends.
    const twistText = twistChipText(st.render && st.render.swarmTwistChip, st.simTime);
    this._setHidden(dom.twist, !twistText);
    if (twistText) this._setText(dom.twist, twistText);

    // Threat reads as a word, a bar and a figure — three channels, so forced-colors and a
    // colour-blind reader lose nothing.
    const showThreat = run.phase === 'active' || run.phase === 'cleanup';
    const waveProgress = this._waveProgress?.wave === run.wave ? this._waveProgress : null;
    const cohortRemaining = waveProgress?.completionKind === 'cohort' ? waveProgress.remaining : census.remaining;
    const cohortBased = !!planForWave?.swarm?.killTarget || waveProgress?.completionKind === 'cohort'
      || (!planForWave && !waveProgress && Number.isFinite(run.threatBudget) && run.threatBudget > 0);
    if (showThreat && swarm && !cohortBased) {
      // A swarm wave ends on the sixty-second clock published by survivalWave. The HUD renders
      // that payload and never counts down on its own. Kills are the score, not the finish line,
      // so they sit as a figure with no slash and no fill.
      const progress = waveProgress;
      const cores = progress && progress.completionKind === 'collect' && Number.isInteger(progress.total);
      const ready = !!(progress && Number.isInteger(progress.durationTicks) && progress.durationTicks > 0);
      this._setHidden(dom.threat, !(ready || cores));
      if (cores) {
        this._setText(dom.threatWord, 'CORES');
        this._setText(dom.threatFig, `${progress.found || 0}/${progress.total}`);
        this._setAttr(dom.threat, 'aria-label', `Cores ${progress.found || 0} of ${progress.total}`);
      } else if (ready) {
        const remainingTicks = Number.isInteger(progress.remainingTicks) ? Math.max(0, progress.remainingTicks) : 0;
        const durationTicks = progress.durationTicks;
        const clock = waveCountdownClock(remainingTicks);
        const remainingSeconds = Math.max(0, Math.ceil(remainingTicks / 60));
        const durationSeconds = Math.max(1, Math.ceil(durationTicks / 60));
        // A survive round's clock is the objective itself: the wait IS the win.
        const surviving = objectiveKind === 'survive';
        const zoned = objectiveKind === 'hold' || objectiveKind === 'reach';
        const planned = planForWave && planForWave.swarm && planForWave.swarm.circuit;
        const mark = zoned
          ? (objectiveKind === 'hold'
            ? (planned && planned.zone) || (circuitRound && circuitRound.zone)
            : (planned && planned.gate) || (circuitRound && circuitRound.gate))
          : null;
        const player = st.entities && st.entities.get && st.entities.get(st.playerId);
        const glyph = circuitMarkGlyph(player, mark);
        // Swarm counts rounds everywhere a player reads (the door, the Bench, Run Over).
        const word = zoned ? objectiveWord(objectiveKind) : (surviving ? 'SURVIVE' : 'NEXT ROUND');
        this._setText(dom.threatWord, glyph ? `${word} ${glyph}` : word);
        this._setText(dom.threatFig, clock);
        this._setStyle(dom.threatFill, 'width', `${Math.round(waveElapsedFill(remainingTicks, durationTicks) * 100)}%`);
        this._setAttr(dom.threat, 'aria-label', surviving ? `Survive ${clock}` : zoned ? `${word} ${clock}` : `Next round in ${clock}`);
        this._setAttr(dom.threat, 'aria-valuemin', '0');
        this._setAttr(dom.threat, 'aria-valuenow', String(remainingSeconds));
        this._setAttr(dom.threat, 'aria-valuemax', String(durationSeconds));
      }
      if (dom.killWord && dom.killFig) {
        this._setHidden(dom.killWord, false);
        this._setHidden(dom.killFig, false);
        this._setText(dom.killWord, progress && progress.killWord ? progress.killWord : 'KILLS');
        this._setText(dom.killFig, num(census.resolved));
      }
    } else if (showThreat) {
      this._setHidden(dom.threat, false);
      if (dom.killWord) this._setHidden(dom.killWord, true);
      if (dom.killFig) this._setHidden(dom.killFig, true);
      const populationLabel = threatPopulationLabel(run.ruleset, planForWave?.objective);
      this._setText(dom.threatWord, populationLabel);
      this._setText(dom.threatFig, `${cohortRemaining} / ${Math.max(census.total, cohortRemaining)}`);
      const fill = census.total > 0 ? (census.total - cohortRemaining) / census.total : 1;
      this._setStyle(dom.threatFill, 'width', `${Math.round(Math.max(0, Math.min(1, fill)) * 100)}%`);
      this._setAttr(dom.threat, 'aria-label', `${populationLabel.toLowerCase()} remaining`);
      this._setAttr(dom.threat, 'aria-valuenow', String(cohortRemaining));
      this._setAttr(dom.threat, 'aria-valuemax', String(Math.max(census.total, cohortRemaining)));
    } else {
      this._setHidden(dom.threat, true);
      if (dom.killWord) this._setHidden(dom.killWord, true);
      if (dom.killFig) this._setHidden(dom.killFig, true);
    }

    // SWARM-05 §7.5 — the boss bar, beside the hostiles census. The champion's own hull
    // fraction: a boss that took the whole room's opening still reads as a boss, and the
    // bar empties as it dies. No champion on the field, no row — an ordinary wave never
    // carries it.
    const bossVitals = swarm && run.phase === 'active' && dom.boss ? this._bossVitals(st) : null;
    if (dom.boss) {
      this._setHidden(dom.boss, !bossVitals);
      if (bossVitals) {
        const pct = bossVitals.pct == null ? null : Math.max(0, Math.min(1, bossVitals.pct));
        const bossLabel = bossVitals.name
          ? bossVitals.name
          : (bossVitals.count > 1 ? `BOSS ×${bossVitals.count}` : 'BOSS');
        this._setText(dom.bossWord, bossLabel);
        // The bar is the boss's own meter (hull unless its score ends the fight on parts);
        // plates are pips. The figure is a percent of that same fraction: a bare "2/2" read
        // as a second boss census beside the announcer's alive/total (FIX-04).
        const parts = bossVitals.winMeter === 'parts' ? plateTally(bossVitals.plates) : null;
        this._setText(dom.bossFig, survivalBossFigureText(bossVitals));
        this._setStyle(dom.bossFill, 'width', `${pct == null ? 0 : Math.round(pct * 100)}%`);
        const hullWord = bossVitals.name || 'Boss';
        this._setAttr(dom.boss, 'aria-label', parts
          ? `${hullWord} parts remaining ${parts.attached} of ${parts.total}`
          : (pct == null
            ? `${hullWord} hull`
            : `${hullWord} hull ${Math.round(pct * 100)} percent`));
        this._setAttr(dom.boss, 'aria-valuenow', String(pct == null ? 0 : Math.round(pct * 100)));
      }
    }

    // The chain, if the ruleset has one. Lives as the second hero figure beside the wave clock /
    // count in the round card, carrying Overdrive as well now that the top-centre hero is retired.
    const chain = swarm ? this._chain : 0;
    const showChain = swarm && chain > 0;
    this._setHidden(dom.chainRow, !showChain);
    if (showChain) {
      this._setText(dom.chainFig, `${chain}`);
      this._setText(dom.chainBest, this._chainBest > chain ? `best ${this._chainBest}` : '');
      const overdrive = this._overdriveRate > 0;
      const badge = overdrive
        ? `OVERDRIVE ×${this._overdriveRate}`
        : chainCauseBadge(this._chainCause, this._chainStep);
      this._setText(dom.chainCause, badge || '');
      if (dom.chainCause) {
        dom.chainCause.hidden = !badge;
        dom.chainCause.dataset.overdrive = overdrive ? '1' : '0';
      }
      const tier = chain >= 50 ? 'peak' : (chain >= 15 ? 'hot' : 'warm');
      if (dom.chainRow.dataset.tier !== tier) dom.chainRow.dataset.tier = tier;
      const simNow = Number.isFinite(st.simTime) ? st.simTime : 0;
      const remaining = chainWindowRemaining(this._chainAt, simNow);
      const deplete = Math.max(0, Math.min(1, remaining / SWARM_CHAIN_WINDOW_S));
      this._setStyle(dom.chainDeplete, 'width', `${Math.round(deplete * 100)}%`);
      const final = remaining <= SWARM_CHAIN_WARN_S;
      if (final) {
        if (dom.chainRow.dataset.urgency !== 'final') dom.chainRow.dataset.urgency = 'final';
      } else if (dom.chainRow.dataset.urgency) {
        delete dom.chainRow.dataset.urgency;
      }
      this._setAttr(dom.chainRow, 'aria-label', badge
        ? `Kill chain ${chain}, ${overdrive ? badge : `last kill ${badge}`}${final ? ', ending' : ''}`
        : `Kill chain ${chain}${final ? ', ending' : ''}`);
    }

    // HUD-2 Item 11: composed cast announcement on the round card (~3s hold).
    const simNowCast = Number.isFinite(st.simTime) ? st.simTime : 0;
    const castLive = !!(swarm && this._cast && simNowCast <= this._castUntil
      && (this._cast.wave == null || this._cast.wave === run.wave));
    if (dom.cast) {
      this._setHidden(dom.cast, !castLive);
      if (castLive) {
        const sig = `${this._cast.jobs.join(',')}|${this._cast.line}|${this._cast.answer}`;
        if (this._castSig !== sig) {
          this._castSig = sig;
          if (dom.castGlyphs) {
            dom.castGlyphs.innerHTML = this._cast.jobs.map((j) => castJobGlyphSvg(j)).join('');
            dom.castGlyphs.hidden = !this._cast.jobs.length;
          }
          this._setText(dom.castLine, this._cast.line);
          this._setHidden(dom.castAnswer, !this._cast.answer);
          if (this._cast.answer) this._setText(dom.castAnswer, this._cast.answer);
        }
      } else if (this._cast && simNowCast > this._castUntil) {
        this._cast = null;
        this._castUntil = -1;
        this._castSig = '';
      }
    }

    // Style is a live figure, not a phase readout: it decays as you repeat yourself and climbs as
    // you vary the cause, so it belongs beside the score it is multiplying.
    const combo=st.stunts?.combo;
    const showStyle=!!combo?.activeCount;
    this._setHidden(dom.styleWord, !showStyle);
    this._setHidden(dom.styleFig, !showStyle);
    if (showStyle) {
      // This runs every presented frame. `styleMultiplier` builds two filtered arrays and two Sets
      // per call, and the line is a template per frame, yet the figure only moves when one of the
      // three numbers it prints moves. Key it on those, plus the act identities: the multiplier
      // also reads each act's trickId/family, and a re-recognition re-classifies an open act IN
      // PLACE (stuntCombo.recordTrick) without changing the count or the points. The comparison is
      // two string reads per act against retained arrays — still zero allocation per frame.
      const acts = combo.acts;
      const links = combo.bridges.length;
      let changed = this._stylePts !== combo.activePoints || this._styleLinks !== links
        || this._styleCarry !== (combo.activeCarry || 0)
        || this._styleActIds.length !== acts.length;
      if (!changed) {
        for (let i = 0; i < acts.length; i++) {
          if (this._styleActIds[i] !== acts[i].trickId || this._styleActFams[i] !== acts[i].family) {
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        this._stylePts = combo.activePoints;
        this._styleLinks = links;
        this._styleCarry = combo.activeCarry || 0;
        this._styleActIds.length = acts.length;
        this._styleActFams.length = acts.length;
        for (let i = 0; i < acts.length; i++) {
          this._styleActIds[i] = acts[i].trickId;
          this._styleActFams[i] = acts[i].family;
        }
        const styleMult = styleMultiplier(combo);
        // Plain words (04_SWARM.md §4): the multiplier alone, never "pending" or "links".
        this._styleFigText = `×${styleMult.toFixed(1)}`;
      }
      this._setText(dom.styleFig, this._styleFigText);
    } else {
      // Nothing on the glass: forget the memo so the next live combo rebuilds even if it happens
      // to open on the same points and the same act ids this one closed on.
      this._stylePts = NaN;
      this._styleActIds.length = 0;
      this._styleActFams.length = 0;
    }
    this._setHidden(dom.line, !showStyle);
    if(showStyle)this._setText(dom.line,combo.acts.map(a=>a.name).join(' → '));

    this._setText(dom.score, num(run.score));
    this._setText(dom.credits, num(run.credits));
    this._setText(dom.level, `LV ${readoutLevel(run.level, this._levelRideLevel, this._levelRideUntil, simNowCast)}`);
    // MOB-07: the phone's one-line round readout. Same figures the full panel prints.
    const roundWord = circuitRound
      ? `S${circuitRound.stage}·R${circuitRound.localRound}`
      : `R${String(Math.max(1, run.wave || 1)).padStart(2, '0')}`;
    const threatShown = showThreat && dom.threat && !dom.threat.hidden;
    const briefParts = [overtime ? `OT ${roundWord}` : roundWord];
    if (threatShown) briefParts.push(String(dom.threatFig.textContent || '').replace(/\s*\/\s*/g, '/'));
    // Phone: the chain is just its number, beside the round counter (the hero panel is hidden).
    if (this._chain > 1) briefParts.splice(1, 0, `CHAIN ${this._chain}`);
    briefParts.push(num(run.score));
    this._setText(dom.brief, briefParts.join(' · '));
    this._setStyle(dom.xpFill, 'width', `${Math.round(levelProgress(run) * 100)}%`);

    const simTime = Number.isFinite(st.simTime) ? st.simTime : 0;
    // OVH-01b: one flash on the bar at a level-up, and a "+1 pick" chip while picks are banked.
    this._setClass(dom.xpTrack, 'sf-crun__track sf-crun__track--xp' + (simTime <= this._xpFlashUntil ? ' sf-crun__track--flash' : ''));
    const banked = run.pilot && Number.isInteger(run.pilot.banked) ? run.pilot.banked : 0;
    this._setHidden(dom.pick, banked <= 0);
    if (banked > 0) this._setText(dom.pick, banked === 1 ? '+1 pick' : `+${banked} picks`);
    if (this._earn && simTime <= this._earnUntil) {
      this._setHidden(dom.earn, false);
      this._setText(dom.earn, this._earn);
    } else {
      // The toast is the only thing that expires. The round's HOLD or GATE word, and the
      // arrow aimed at the ring, stay for the whole round.
      this._earn = null;
      this._earnUntil = -1;
      this._setHidden(dom.earn, true);
    }

    // A01-05: the till's receipts, in the order the run bought them. Text only — no
    // colour cue is the only channel. This is the per-frame HUD tick and the list only moves
    // when the till sells (one record appended) or a callin spends its last charge (one record
    // spliced), so the owned-defs scan and the composed line are keyed on the ledger itself
    // rather than rebuilt every frame. Length alone is not enough — a splice plus an append in
    // one frame leaves the same length — so the last record's identity rides along.
    const modsArr = Array.isArray(run.modifiers) ? run.modifiers : null;
    const modsLen = modsArr ? modsArr.length : 0;
    const modsTail = modsLen > 0 ? modsArr[modsLen - 1] : null;
    if (this._modsRun !== run || this._modsArr !== modsArr || this._modsLen !== modsLen
      || this._modsTail !== modsTail) {
      this._modsRun = run;
      this._modsArr = modsArr;
      this._modsLen = modsLen;
      this._modsTail = modsTail;
      this._tapMods = swarmOwnedTapMods(st);
      this._modsText = this._tapMods.map((mod) => `${mod.icon} ${mod.name}`).join('  ');
    }
    const tapMods = this._tapMods;
    this._setHidden(dom.mods, !tapMods.length);
    if (tapMods.length) this._setText(dom.modsList, this._modsText);

    // PQ-174.06: after a death the readout keeps the cause and the missed telegraph on the
    // glass, beside the LOST word — a death the player cannot read is a bug report.
    if (this._death && dom.death) {
      this._setHidden(dom.death, false);
      this._setText(dom.death, deathLineFor(this._death.receipt, this._killerTell(), this._death.simTime));
      this._setAttr(dom.death, 'aria-label', 'Cause of death');
    } else if (dom.death) {
      this._setHidden(dom.death, true);
    }
  },

  // ---- Swarm arcade HUD layer (DEMO-SWARM-HUD-2) ----------------------------

  _updateSwarmLayer(st, run) {
    if (!this._swarmLayer) this._swarmLayer = createSwarmHudLayer();
    swarmChainBridge.owner = 'layer';

    const simTime = Number.isFinite(st.simTime) ? st.simTime : 0;
    if (this._phaseTracked !== run.phase) {
      this._phaseTracked = run.phase;
      this._phaseEnteredAt = simTime;
    }

    const v = this._swarmView;
    v.visible = true;
    const eff = arcadeEffectsLevel(st.settings);
    const htmlReduced = !!(typeof document !== 'undefined' && document.documentElement?.classList
      && (document.documentElement.classList.contains('sf-reduce-motion')
        || document.documentElement.classList.contains('sf-reduce-flash')));
    v.reduced = eff === 'reduced' || htmlReduced;

    // 1. Top edge XP bar + flanks — the same level the corner reads (one source of truth).
    const level = readoutLevel(run.level, this._levelRideLevel, this._levelRideUntil, simTime);
    const xpFrac = levelProgress(run);
    v.level = level;
    v.xpFracQ = Math.round(xpFrac * 1000) / 1000;
    v.xpFlashing = simTime <= this._xpFlashUntil;
    v.xpFlashAt = this._xpFlashAt;
    // DEMO-SWARM-UX-2: the round-clear summary shows alone first; a level-up card that lands in
    // the same beat waits for the summary to clear, then takes its own 1.2 s. The level number
    // and gear are never read through the summary.
    const clearUp = !!swarmChainBridge.clearActive;
    if (clearUp && this._levelRideLevel > 0 && simTime <= this._levelRideUntil) {
      this._levelRidePending = this._levelRideLevel;
    } else if (!clearUp && this._levelRidePending > 0) {
      this._levelRideLevel = this._levelRidePending;
      this._levelRidePending = 0;
      this._levelRideUntil = simTime + LEVEL_RIDE_S;
    }
    v.levelRideText = !clearUp && simTime <= this._levelRideUntil && this._levelRideLevel > 0
      ? `LEVEL ${this._levelRideLevel}` : '';
    const banked = run.pilot && Number.isInteger(run.pilot.banked) ? Math.max(0, run.pilot.banked) : 0;
    const pickPulsing = banked > 0 && simTime <= this._pickPulseUntil;
    v.banked = banked;
    v.pickPulsing = pickPulsing;
    v.pickPulseAt = this._pickPulseAt;
    v.pickText = formatSwarmPickLabel(banked, pickPulsing, this._pickDelta);

    // 2. Top-centre Round Plate OR Boss Machine-Plate
    const census = threatCensus(run);
    const planForWave = this._planWave === run.wave ? this._plan : null;
    const objectiveKind = planForWave ? this._objectiveKind : null;
    const circuit = circuitFor(run);
    const circuitRound = circuit ? circuitRoundFor(run, run.wave) : null;
    const overtime = !!(circuit && circuit.status === 'overtime');
    const waveProgress = this._waveProgress?.wave === run.wave ? this._waveProgress : null;
    const cohortRemaining = waveProgress?.completionKind === 'cohort' ? waveProgress.remaining : census.remaining;
    const kicker = formatSwarmRoundKicker(run, circuitRound, overtime);
    const fallbackArena = run.arenaId === 'helios_core' ? 'Madame Kiln’s Foundry'
      : run.arenaId === 'tethys_hub' ? 'Tethys Exchange' : 'Arena';

    v.bannerOwnsTop = !!swarmChainBridge.bannerActive;
    v.subCallActive = !!swarmChainBridge.subCallActive;

    const bridgeBoss = swarmChainBridge.bossHp && simTime >= (swarmChainBridge.bossDownUntil || 0)
      ? swarmChainBridge.bossHp : null;
    const entityBoss = run.phase === 'active' ? this._bossVitals(st) : null;
    const liveBoss = run.phase === 'active' && (bridgeBoss || entityBoss);
    if (liveBoss) {
      v.bossVisible = true;
      const liveName = entityBoss && (entityBoss.name || planForWave?.swarm?.bossLabel);
      // The event bridge can lag the live hull or still describe the prior boss.
      // Once bodies are available, reuse its wing total only for a matching census.
      const bridgeMatches = !entityBoss
        || (liveName && bridgeBoss?.name === liveName && bridgeBoss.alive === entityBoss.count);
      const matchingBridge = bridgeMatches ? bridgeBoss : null;
      const fracRaw = Number.isFinite(entityBoss?.pct) ? entityBoss.pct : matchingBridge?.frac;
      const frac = Number.isFinite(fracRaw) ? Math.max(0, Math.min(1, fracRaw)) : 1;
      const move = swarmChainBridge.bossMove
        && (!swarmChainBridge.bossMoveUntil || simTime < swarmChainBridge.bossMoveUntil)
        ? swarmChainBridge.bossMove : '';
      const baseName = liveName || matchingBridge?.name
        || formatSwarmRoundName(run, fallbackArena);
      v.bossKicker = `${kicker} · BOSS`;
      v.bossName = baseName;
      v.bossFracQ = Math.round(frac * 1000) / 1000;
      const pctStr = `${Math.round(frac * 100)}%`;
      v.bossPctText = matchingBridge && matchingBridge.total > 1
        ? `${matchingBridge.alive}/${matchingBridge.total} · ${pctStr}`
        : (entityBoss && entityBoss.count > 1 ? `×${entityBoss.count} · ${pctStr}` : pctStr);
      const tally = entityBoss && entityBoss.plates && entityBoss.plates.length ? plateTally(entityBoss.plates) : null;
      v.bossAria = entityBoss?.winMeter === 'parts' && tally
        ? `${baseName} parts remaining ${tally.attached} of ${tally.total}`
        : `${baseName} hull ${Math.round(frac * 100)} percent${tally ? `, ${tally.attached} of ${tally.total} plates attached` : ''}`;
      v.bossPips = entityBoss && entityBoss.plates ? entityBoss.plates.map((plate) => (plate.attached ? '1' : '0')).join('') : '';
      const instruction = swarmChainBridge.bossInstruction;
      v.bossInst = move && instruction ? `${move} · ${instruction}` : move;
      v.roundKicker = kicker;
      v.roundName = baseName;
      v.roundNum = '';
      v.roundUnit = '';
      v.roundMode = 'boss';
    } else {
      v.bossVisible = false;
      v.bossKicker = '';
      v.bossName = '';
      v.bossPctText = '';
      v.bossFracQ = 0;
      v.bossAria = '';
      v.bossPips = '';
      v.bossInst = '';

      // DEMO-SWARM-UX-2: `wave_intro` is the round already starting — the header keeps the
      // round's own number, name and hostiles-left count while the FIGHT word runs below it.
      const betweenRounds = run.phase === 'cleanup' || run.phase === 'draft'
        || run.phase === 'arena_intro' || run.phase === 'refit';
      if (betweenRounds) {
        const upcomingWave = (run.phase === 'cleanup' || run.phase === 'draft' || run.phase === 'refit')
          ? Math.max(1, (run.wave || 0) + 1)
          : Math.max(1, run.wave || 1);
        v.roundMode = 'between';
        v.roundKicker = 'NEXT ROUND';
        v.roundName = formatSwarmRoundName(run, fallbackArena, upcomingWave);
        // Cleanup lasts as long as this wave's own plan says (a Swarm round's is 45 ticks, not the
        // generic 180), so the countdown reaches zero when the next screen actually opens.
        const planCleanupTicks = planForWave && planForWave.completionRules
          && Number.isInteger(planForWave.completionRules.cleanupTicks)
          ? Math.max(0, planForWave.completionRules.cleanupTicks) : SURVIVAL_CLEANUP_TICKS;
        const totalS = run.phase === 'cleanup' ? planCleanupTicks / 60
          : run.phase === 'wave_intro' ? SURVIVAL_WAVE_INTRO_TICKS / 60
          : run.phase === 'arena_intro' ? SURVIVAL_ARENA_INTRO_TICKS / 60
          : 0;
        if (totalS > 0) {
          const leftTicks = Math.max(0, Math.round((totalS - Math.max(0, simTime - this._phaseEnteredAt)) * 60));
          v.roundNum = waveCountdownClock(leftTicks);
          v.roundUnit = '';
        } else if (waveProgress && Number.isInteger(waveProgress.durationTicks) && waveProgress.durationTicks > 0) {
          v.roundNum = waveCountdownClock(waveProgress.remainingTicks);
          v.roundUnit = '';
        } else {
          v.roundNum = '';
          v.roundUnit = run.phase === 'refit' ? 'Bench' : (banked > 0 ? 'Pick a card' : '');
        }
      } else {
        v.roundMode = 'fight';
        v.roundKicker = kicker;
        v.roundName = formatSwarmRoundName(run, fallbackArena);
        const timedObjective = objectiveKind === 'survive' || objectiveKind === 'hold'
          || objectiveKind === 'reach' || waveProgress?.completionKind === 'duration';
        const cores = waveProgress && waveProgress.completionKind === 'collect'
          && Number.isInteger(waveProgress.total);
        const cohortBased = !timedObjective && !cores && (
          !!planForWave?.swarm?.killTarget
          || waveProgress?.completionKind === 'cohort'
          || (Number.isFinite(run.threatBudget) && run.threatBudget > 0)
        );
        if (cores) {
          v.roundNum = `${waveProgress.found || 0}/${waveProgress.total}`;
          v.roundUnit = 'cores';
        } else if (cohortBased) {
          v.roundNum = String(cohortRemaining);
          v.roundUnit = 'left';
        } else if (waveProgress && Number.isInteger(waveProgress.durationTicks) && waveProgress.durationTicks > 0) {
          const surviving = objectiveKind === 'survive';
          const zoned = objectiveKind === 'hold' || objectiveKind === 'reach';
          const planned = planForWave && planForWave.swarm && planForWave.swarm.circuit;
          const mark = zoned
            ? (objectiveKind === 'hold'
              ? (planned && planned.zone) || (circuitRound && circuitRound.zone)
              : (planned && planned.gate) || (circuitRound && circuitRound.gate))
            : null;
          const player = st.entities && st.entities.get && st.entities.get(st.playerId);
          const glyph = circuitMarkGlyph(player, mark);
          const baseUnit = zoned ? (objectiveKind === 'hold' ? 'Hold' : 'Gate')
            : (surviving ? 'Survive' : 'Next round');
          v.roundNum = waveCountdownClock(waveProgress.remainingTicks);
          v.roundUnit = glyph ? `${baseUnit} ${glyph}` : baseUnit;
        } else {
          v.roundNum = num(census.resolved);
          v.roundUnit = 'kills';
        }
      }
    }

    // 3. Under the Round/Boss plate — Chain (only while live)
    const chain = this._chain > 0 ? this._chain : (swarmChainBridge.chain || 0);
    const chainCause = this._chain > 0 ? this._chainCause : swarmChainBridge.cause;
    const chainStep = this._chain > 0 ? this._chainStep : swarmChainBridge.step;
    const chainAt = this._chain > 0 ? this._chainAt : swarmChainBridge.at;
    const overdriveRate = this._overdriveRate > 0 ? this._overdriveRate : (swarmChainBridge.overdriveRate || 0);
    const style = swarmChainReadout(chain, {
      cause: chainCause, step: chainStep, overdriveRate, arenaId: run.arenaId,
    });
    if (style) {
      const remaining = chainWindowRemaining(chainAt, simTime);
      const deplete = Math.max(0, Math.min(1, remaining / SWARM_CHAIN_WINDOW_S));
      const finalSec = remaining <= SWARM_CHAIN_WARN_S;
      v.chainVisible = true;
      v.chainMult = style.mult;
      v.chainCount = style.chain;
      v.chainLine = style.line;
      v.chainTier = style.tier;
      v.chainOverdrive = style.overdrive;
      v.chainUrgency = finalSec ? 'final' : '';
      v.chainDepleteQ = Math.round(deplete * 1000) / 1000;
      v.chainAria = style.line
        ? `Chain ${style.mult}, ${style.chain}, ${style.line}${finalSec ? ', ending' : ''}`
        : `Chain ${style.mult}, ${style.chain}${finalSec ? ', ending' : ''}`;
    } else {
      v.chainVisible = false;
      v.chainMult = '';
      v.chainCount = 0;
      v.chainLine = '';
      v.chainTier = 0;
      v.chainOverdrive = false;
      v.chainUrgency = '';
      v.chainDepleteQ = 0;
      v.chainAria = '';
    }

    // 4. Top-right Scrap + Score + room-kill multiplier flash
    v.scrapVal = Math.max(0, Math.round(Number(run.credits) || 0));
    v.scoreVal = Math.max(0, Math.round(Number(run.score) || 0));
    v.scrapText = num(run.credits);
    v.scoreText = num(run.score);
    const roomFlashLive = simTime <= this._roomMultUntil && this._roomMultValue > 1;
    v.roomMultText = roomFlashLive ? formatRoomMultiplier(this._roomMultValue) : '';
    v.roomFlashAt = this._roomMultAt;

    // Quiet top-left contextual notes (cast announcement, Foundry guidance, twist, hero cue, bought mods, death)
    const castLive = !!(this._cast && simTime <= this._castUntil
      && (this._cast.wave == null || this._cast.wave === run.wave));
    if (castLive) {
      const sig = `${this._cast.jobs.join(',')}|${this._cast.line}|${this._cast.answer}`;
      v.castSig = sig;
      if (this._castSig !== sig) {
        this._castSig = sig;
        this._castGlyphsHtml = this._cast.jobs.map((j) => castJobGlyphSvg(j)).join('');
      }
      v.castGlyphsHtml = this._castGlyphsHtml || '';
      v.castLine = this._cast.line;
      v.castAnswer = this._cast.answer || '';
    } else {
      v.castSig = '';
      v.castGlyphsHtml = '';
      v.castLine = '';
      v.castAnswer = '';
      if (this._cast && simTime > this._castUntil) {
        this._cast = null;
        this._castUntil = -1;
        this._castSig = '';
      }
    }

    const foundryFight = run.phase === 'active' && run.arenaId === 'helios_core';
    const approach = foundryFight && this._foundryGuidance.get(FOUNDRY_APPROACH_ALERT);
    const guidance = approach || (foundryFight && run.wave === 1 && this._foundryGuidance.get(FOUNDRY_RETURN_ALERT));
    v.guidanceText = guidance || '';
    v.guidanceWarn = !!approach;

    v.twistText = twistChipText(st.render && st.render.swarmTwistChip, simTime) || '';
    const heroCue = heroManeuverHudCue(st);
    v.heroCueText = heroCue ? heroCue.text : '';
    v.heroCueState = heroCue ? (heroCue.status || 'blocked') : '';

    const modsArr = Array.isArray(run.modifiers) ? run.modifiers : null;
    const modsLen = modsArr ? modsArr.length : 0;
    const modsTail = modsLen > 0 ? modsArr[modsLen - 1] : null;
    if (this._modsRun !== run || this._modsArr !== modsArr || this._modsLen !== modsLen
      || this._modsTail !== modsTail) {
      this._modsRun = run;
      this._modsArr = modsArr;
      this._modsLen = modsLen;
      this._modsTail = modsTail;
      this._tapMods = swarmOwnedTapMods(st);
      this._modsText = this._tapMods.map((mod) => `${mod.icon} ${mod.name}`).join('  ');
    }
    v.modsText = this._tapMods.length ? this._modsText : '';
    v.deathText = this._death
      ? deathLineFor(this._death.receipt, this._killerTell(), this._death.simTime)
      : '';

    this._swarmLayer.update(st, v);
  },

  // ---- receipts -------------------------------------------------------------

  // The killer's tell, not just the latest tell: a wave of attackers each open telegraphs, and
  // the most recent one is rarely the one that killed you. Bounded ring mirrors
  // resolveDeathTelegraph's backwards scan in survivalResults.js.
  _killerTell() {
    const receipt = this._death && this._death.receipt;
    const killerId = receipt && (receipt.killerId ?? receipt.attackerId);
    const tells = this._lastTells;
    for (let i = tells.length - 1; i >= 0; i--) {
      if (tells[i].attackerId === killerId) return tells[i];
    }
    return null;
  },

  _onTell(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (typeof payload.kind !== 'string' || !payload.kind) return;
    const st = this.state;
    this._lastTells.push({
      kind: payload.kind,
      attackerId: payload.entityId ?? payload.attackerId ?? payload.actorId
        ?? payload.sourceId ?? payload.mineId ?? payload.ownerId ?? null,
      simTime: st && Number.isFinite(st.simTime) ? st.simTime : 0,
    });
    if (this._lastTells.length > 16) this._lastTells.shift();
  },

  _onDeath(payload) {
    const st = this.state;
    const run = st && st.run;
    if (!run || run.kind !== 'survival') return;
    this._death = {
      receipt: payload && typeof payload === 'object' ? payload : null,
      simTime: st && Number.isFinite(st.simTime) ? st.simTime : 0,
    };
  },

  _onChain(payload) {
    this._chain = payload && Number.isFinite(payload.chain) ? payload.chain : 0;
    if (payload && Number.isFinite(payload.best) && payload.best > this._chainBest) {
      this._chainBest = payload.best;
    }
    // The variety result, exactly as swarmChain scored it — never re-derived here. INF-031.
    this._chainCause = payload && typeof payload.cause === 'string' ? payload.cause : null;
    this._chainStep = payload && Number.isFinite(payload.step) ? payload.step : 0;
    // The window anchor for the depletion mark — the same sim clock the lapse runs on. INF-032.
    this._chainAt = payload && Number.isFinite(payload.at) ? payload.at : null;
  },

  _onChainBroken() {
    this._chain = 0;
    this._chainCause = null;
    this._chainStep = 0;
    this._chainAt = null;
    this._overdriveRate = 0;
  },

  _onOverdrive(payload) {
    this._overdriveRate = payload && payload.active ? Math.max(0, Number(payload.rate) || 0) : 0;
  },

  _readProfile() {
    const run = this.state?.run;
    const key = run ? `${run.kind || ''}:${run.seed || ''}:${run.phase || ''}` : 'none';
    if (key !== this._profileRunKey) {
      this._profileRunKey = key;
      try { this._profileCache = loadCrucibleMeta(); } catch { this._profileCache = null; }
    }
    return this._profileCache;
  },

  _onCastAnnounced(payload) {
    if (!payload || typeof payload !== 'object') return;
    const explicitAnswer = typeof payload.showAnswer === 'boolean' ? payload.showAnswer : null;
    const showAnswer = explicitAnswer != null ? explicitAnswer : shouldShowCastAnswer(this._readProfile());
    const model = buildCastAnnouncementModel(payload, { showAnswer });
    if (!model) return;
    // DEMO-SWARM-TUTOR-1 (owner demo 2026-11-23): inside a Swarm run the round brief is a TEACHING
    // CARD, and it goes through the one Swarm teaching lane so it can never land beside the
    // first-sighting card and the first-use power caption on the same frame. It is the one card
    // allowed to repeat on Again (`repeat`), because the round is new; the codex and power cards
    // are not. The lane owns the seat and the read clock, so the HUD's own top-left cast strip
    // stays empty. The gate mirrors the power caption's: SWARM GLASS ONLY — a Gauntlet or open
    // ladder cast keeps the strip below, it never takes the lane (XR-DEMO-SWARM-TUTOR-1).
    const teaching = isSwarmGlass(this.state) ? getSwarmTeaching() : null;
    if (teaching) {
      const run = this.state && this.state.run;
      const wave = model.wave != null ? model.wave : (run && Number.isInteger(run.wave) ? run.wave : 1);
      this._cast = null;
      this._castUntil = -1;
      this._castSig = '';
      // A veteran profile omits the tactical answer (`shouldShowCastAnswer`), so the card falls back
      // to the plain-words line alone rather than offering an empty card.
      const answer = model.answer || '';
      // Round one's order is a player's order: shoot first; once the gun has spoken, teach the
      // Line on a rock or canister before asking them to catch a moving hull.
      const shootFirst = wave === 1 && /^shoot/i.test(String(answer || ''));
      teaching.offer({
        id: `swarm:brief:${wave}`,
        mechanic: shootFirst ? SWARM_TEACH_MECHANIC.shoot : SWARM_TEACH_MECHANIC.line,
        kicker: formatSwarmRoundKicker(run || { wave }),
        title: answer ? model.line : '',
        line: answer || model.line,
        repeat: true,
        ...(shootFirst ? {
          followUp: {
            id: 'swarm:brief:1:line-object',
            mechanic: SWARM_TEACH_MECHANIC.lineObject,
            kicker: 'Line',
            title: 'Use the Line',
            line: 'Aim at a rock or canister, then use the Line',
          },
        } : {}),
      });
      return;
    }
    const simNow = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    this._cast = model;
    this._castUntil = simNow + CAST_ANNOUNCE_S;
    this._castSig = '';
  },

  _onWavePlanned(payload) {
    const plan = payload && payload.plan;
    // The plan is cached so the intro window can render its own opening line — the same pure
    // function the voice speaks — for exactly as long as wave_intro lasts.
    this._plan = plan || null;
    this._planWave = Number.isInteger(payload?.wave) ? payload.wave
      : (Number.isInteger(plan?.swarm?.wave) ? plan.swarm.wave : null);
    const kind = plan && plan.objective && plan.objective.kind;
    this._objectiveKind = kind || null;
    this._objective = objectiveWord(kind);
  },

  _onWaveProgress(payload) {
    // Last event wins. Missing duration is ignored so a partial payload cannot invent a clock.
    if (!payload || typeof payload !== 'object') return;
    const durationTicks = Number.isInteger(payload.durationTicks) && payload.durationTicks > 0
      ? payload.durationTicks
      : 0;
    const cohort = payload.completionKind === 'cohort';
    const counted = cohort || payload.completionKind === 'collect' || payload.completionKind === 'nodes'
      || payload.completionKind === 'commander';
    if (durationTicks <= 0 && !counted) return;
    const remainingTicks = Number.isInteger(payload.remainingTicks) ? Math.max(0, payload.remainingTicks) : 0;
    this._waveProgress = {
      wave: Number.isInteger(payload.wave) ? payload.wave : 0,
      remainingTicks,
      durationTicks,
      completionKind: payload.completionKind || null,
      remaining: Number.isInteger(payload.remaining) ? Math.max(0, payload.remaining) : 0,
      found: Number.isInteger(payload.found) ? payload.found : 0,
      total: Number.isInteger(payload.total) ? payload.total : 0,
      killWord: typeof payload.killWord === 'string' ? payload.killWord : null,
    };
  },

  _onAwarded(payload) {
    // A kill paid by the room flashes its ×2.5 multiplier beside Scrap for a beat.
    if (payload && payload.reason === 'kill' && isRoomKillCausePhrase(payload.causePhrase)) {
      const simTime = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
      this._roomMultValue = SWARM_ROOM_KILL_MULTIPLIER;
      this._roomMultAt = simTime;
      this._roomMultUntil = simTime + SWARM_ROOM_KILL_FLASH_S;
    }
    // The chain pays on every kill and has its own large readout two lines up. Letting it also
    // drive the earn receipt would mean the receipt said "+14 SCORE" continuously and never got a
    // chance to say the thing it exists for — that something NEW was earned.
    if (payload && payload.reason === 'chain') return;
    const line = earnLine(payload);
    if (!line) return;
    this._pushEarn(line);
  },

  _onLevelUp(payload) {
    const level = payload && payload.level;
    if (!Number.isInteger(level)) return;
    this._pushEarn(`LEVEL ${level}`, LEVEL_RIDE_S);
    const simTime = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    this._xpFlashAt = simTime;
    this._xpFlashUntil = simTime + XP_FLASH_S;
    this._levelRideLevel = level;
    this._levelRideUntil = simTime + LEVEL_RIDE_S;
    const prev = Number.isInteger(payload.previousLevel) ? payload.previousLevel : level - 1;
    this._pickDelta = Math.max(1, level - prev);
    this._pickPulseAt = simTime;
    this._pickPulseUntil = simTime + SWARM_PICK_PULSE_S;
    // The chime: the promotion chord (the voice a chain tier and a cleared round already use),
    // not the menu's confirm click, so a level-up is heard as a reward. Nothing pauses the fight.
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('audio:cue', { id: 'sfx_promotion_chord', gain: 0.55 });
  },

  _pushEarn(text, seconds = EARN_RECEIPT_S) {
    this._earn = text;
    const simTime = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    this._earnUntil = simTime + seconds;
  },

  _clearEarn() {
    this._earn = null;
    this._earnUntil = -1;
    this._objective = null;
    this._objectiveKind = null;
    this._plan = null;
    this._chain = 0;
    this._chainBest = 0;
    this._chainCause = null;
    this._chainStep = 0;
    this._chainAt = null;
  },

  /**
   * SWARM-05 §7.5 — the live boss census. Every champion materialized this wave wears
   * data.swarmChampion (the mark SWARM-02 stamped for this surface), so the bar is a pure
   * read of the entity bag: no owner publish, no run write. Pooled hull fraction across the
   * marked bodies still standing; null when none are — the row then leaves the glass.
   */
  _bossVitals(state) {
    const entities = state && state.entities;
    if (!entities) return null;
    let count = 0;
    let hull = 0;
    let max = 0;
    let name = null;
    // The champion bodies are `type: 'ship'` (waveMaterialization stamps the mark on the enemy
    // spec), so the ship lane is the whole domain. Walking `entities.values()` here paid for
    // every rock, projectile and dressing in the largest bag the game ever holds; the index
    // answers the same question from ships+drones. The Map iterator is the fallback for the
    // minimal states that only populate `entities` (as it is for hud.js's own scans).
    for (const entity of indexedShipLikeOrEntitiesScan(state)) {
      if (!entity || entity.alive === false) continue;
      const data = entity.data;
      const commander = data && data.circuitCommander === true;
      if (!data || (data.swarmChampion !== true && !commander)) continue;
      count += 1;
      if (commander && !name) {
        const label = data.scanLabel || data.callsign;
        if (typeof label === 'string' && label) name = label;
      }
      const hullMax = Number.isFinite(entity.hullMax) ? entity.hullMax
        : Number.isFinite(entity.data.hullMax) ? entity.data.hullMax : 0;
      const hullNow = Number.isFinite(entity.hull) ? Math.max(0, entity.hull)
        : Number.isFinite(entity.data.hull) ? Math.max(0, entity.data.hull) : 0;
      if (hullMax > 0) {
        hull += hullNow;
        max += hullMax;
      }
    }
    if (count === 0) return null;
    // A living champion never rounds its meter to zero: an empty bar is the death read, and the
    // Iron Maw keeps fighting after its last plate tears. Keep a half-percent ember so the
    // player can see the fight is not over; one percent is also what the figure rounds to.
    const livePct = (pct) => (pct == null ? null : Math.max(0.005, pct));
    // One boss record (capitalBossRecord): the meter is whatever ends THIS fight — hull for a hull
    // boss, so a gun hit, a ram and a jaw bite all move the bar; attached plates only for a boss
    // whose score says the fight ends on parts. Plates ride along as pips, never as the fill.
    const fights = state.capitalBossEncounters && state.capitalBossEncounters.fights;
    if (fights && typeof fights === 'object') {
      for (const key in fights) {
        const r = fights[key];
        if (!r || r.terminal != null) continue;
        const bossEntity = entities.get && entities.get(r.bossId);
        const bossData = bossEntity && bossEntity.data;
        if (!bossData || (bossData.swarmChampion !== true && bossData.circuitCommander !== true)) continue;
        const record = buildCapitalBossRecord(state, r);
        if (!record) continue;
        const hullPct = max > 0 ? hull / max : null;
        const parts = record.winMeter === 'parts' ? capitalBossMeterFraction(record) : null;
        return { count, pct: livePct(parts != null ? parts : hullPct), name: name || null,
          winMeter: record.winMeter, plates: record.plates };
      }
    }
    return { count, pct: max > 0 ? livePct(hull / max) : null, name, winMeter: 'hull', plates: [] };
  },

  // ---- DOM ------------------------------------------------------------------

  _hide() {
    if (this._dom && this._dom.root) this._setHidden(this._dom.root, true);
  },

  _show(dom) {
    this._setHidden(dom.root, false);
  },

  _setText(node, text) {
    if (!node) return;
    if (this._last[node.__crunKey] === text) return;
    this._last[node.__crunKey] = text;
    node.textContent = text;
  },

  _setClass(node, value) {
    if (!node) return;
    const key = `${node.__crunKey}:class`;
    if (this._last[key] === value) return;
    this._last[key] = value;
    node.className = value;
  },

  _setStyle(node, prop, value) {
    if (!node) return;
    const key = `${node.__crunKey}:${prop}`;
    if (this._last[key] === value) return;
    this._last[key] = value;
    node.style[prop] = value;
  },

  // INF-003: the same last-written discipline for attributes and visibility. Raw
  // setAttribute/hidden writes every frame are the readout's largest remaining repeated DOM
  // mutation on a steady tick — the aria strings change at most once a second while the update
  // runs at frame rate. Values are string/boolean-coerced so 0 and '0' share one slot.
  _setAttr(node, name, value) {
    if (!node) return;
    const text = String(value);
    const key = `${node.__crunKey}:attr:${name}`;
    if (this._last[key] === text) return;
    this._last[key] = text;
    node.setAttribute(name, text);
  },

  _setHidden(node, value) {
    if (!node) return;
    const next = !!value;
    const key = `${node.__crunKey}:hidden`;
    if (this._last[key] === next) return;
    this._last[key] = next;
    node.hidden = next;
  },

  _ensureDom() {
    if (this._dom && this._dom.root && this._dom.root.isConnected !== false) return this._dom;
    const host = document.querySelector('.sf-leftcontext')
      || document.getElementById('hud')
      || document.body;
    if (!host) return null;
    this._injectCss();

    let key = 0;
    const make = (tag, cls, parent) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      node.__crunKey = `k${key++}`;
      if (parent) parent.appendChild(node);
      return node;
    };

    const root = make('div', 'sf-crun');
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');
    root.setAttribute('aria-atomic', 'true');
    root.setAttribute('aria-label', 'Swarm run status');

    // MOB-07: on a phone the round panel is this one line (round · hostiles left · score); tapping it
    // opens the full panel. Desktop never shows it (display:none in the base sheet).
    const brief = make('button', 'sf-crun__brief', root);
    brief.type = 'button';
    brief.setAttribute('aria-expanded', 'false');
    brief.setAttribute('aria-label', 'Round status. Tap for details');
    if (typeof brief.addEventListener === 'function') brief.addEventListener('click', () => {
      const open = root.classList.toggle('is-open');
      brief.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    const head = make('div', 'sf-crun__head', root);
    const label = make('div', 'sf-crun__label', head);
    const waveRow = make('div', 'sf-crun__row sf-crun__waverow', head);
    const waveN = make('span', 'sf-crun__wave', waveRow);
    const phase = make('span', 'sf-crun__phase', waveRow);

    // HUD-2 Item 6: TWO large hero figures (wave remaining/clock + chain) on one clear row,
    // so the player reads the fight at a glance instead of parsing seven equal-weight numbers.
    const heroes = make('div', 'sf-crun__heroes', root);

    const threat = make('div', 'sf-crun__threat', heroes);
    threat.setAttribute('role', 'meter');
    threat.setAttribute('aria-valuemin', '0');
    threat.setAttribute('aria-label', 'Hostiles remaining');
    const threatWord = make('span', 'sf-crun__word', threat);
    threatWord.textContent = 'THREAT';
    const threatFig = make('span', 'sf-crun__fig sf-crun__hero-num', threat);
    const threatTrack = make('span', 'sf-crun__track', threat);
    const threatFill = make('span', 'sf-crun__fill sf-crun__fill--foe', threatTrack);

    const chainRow = make('div', 'sf-crun__chain', heroes);
    const chainTop = make('div', 'sf-crun__chaintop', chainRow);
    const chainWord = make('span', 'sf-crun__word', chainTop);
    chainWord.textContent = 'CHAIN';
    const chainBest = make('span', 'sf-crun__chainbest', chainTop);
    const chainMid = make('div', 'sf-crun__chainmid', chainRow);
    const chainFig = make('span', 'sf-crun__chainfig', chainMid);
    const chainCause = make('span', 'sf-crun__chaincause', chainMid);
    const chainDepleteTrack = make('span', 'sf-crun__track sf-crun__track--chain', chainRow);
    const chainDeplete = make('span', 'sf-crun__fill sf-crun__fill--you', chainDepleteTrack);
    chainRow.hidden = true;

    // HUD-2 Item 11: ~3-second cast announcement on the round card (job glyphs + plain line +
    // tactical answer on the player's first few runs).
    const cast = make('div', 'sf-crun__cast', root);
    cast.hidden = true;
    const castRow = make('div', 'sf-crun__castrow', cast);
    const castGlyphs = make('span', 'sf-crun__castglyphs', castRow);
    const castLine = make('span', 'sf-crun__castline', castRow);
    const castAnswer = make('div', 'sf-crun__castanswer', cast);
    castAnswer.hidden = true;

    const hero = make('div', 'sf-crun__hero', root);
    hero.hidden = true;
    hero.setAttribute('aria-live', 'off');
    hero.setAttribute('role', 'group');

    // One instruction row: the wave intro, then live Foundry navigation when needed.
    const intro = make('div', 'sf-crun__intro', root);
    intro.hidden = true;

    // C01-05: a room twist's timed chip — sale countdown, Quiet hold — same sentence
    // grammar as the intro line; the owner writes the deadline, the HUD words it.
    const twist = make('div', 'sf-crun__intro sf-crun__twist', root);
    twist.hidden = true;
    twist.setAttribute('aria-live', 'off');

    // SWARM-05 §7.5 — the boss bar.
    const boss = make('div', 'sf-crun__boss', root);
    boss.setAttribute('role', 'meter');
    boss.setAttribute('aria-valuemin', '0');
    boss.setAttribute('aria-valuemax', '100');
    boss.hidden = true;
    const bossWord = make('span', 'sf-crun__word', boss);
    bossWord.textContent = 'BOSS';
    const bossTrack = make('span', 'sf-crun__track', boss);
    const bossFill = make('span', 'sf-crun__fill sf-crun__fill--foe sf-crun__fill--boss', bossTrack);
    const bossFig = make('span', 'sf-crun__fig', boss);

    // Quiet single-line muted footer for secondary totals (score, kills, credits, level).
    const figures = make('div', 'sf-crun__row sf-crun__row--figs', root);
    const scoreWord = make('span', 'sf-crun__word sf-crun__footword sf-crun__scorepair', figures);
    scoreWord.textContent = 'SCORE';
    const score = make('span', 'sf-crun__fig sf-crun__footfig sf-crun__scorepair', figures);
    const killWord = make('span', 'sf-crun__word sf-crun__footword', figures);
    killWord.textContent = 'KILLS';
    const killFig = make('span', 'sf-crun__fig sf-crun__footfig', figures);
    killWord.hidden = true;
    killFig.hidden = true;
    const crWord = make('span', 'sf-crun__word sf-crun__footword', figures);
    crWord.textContent = 'SCRAP';
    const credits = make('span', 'sf-crun__fig sf-crun__footfig', figures);
    const level = make('span', 'sf-crun__fig sf-crun__footfig sf-crun__footlv', figures);

    const styleWord = make('span', 'sf-crun__word sf-crun__footword', figures);
    styleWord.textContent = 'STYLE';
    const styleFig = make('span', 'sf-crun__fig sf-crun__fig--goal', figures);
    styleWord.hidden = true;
    styleFig.hidden = true;

    const xpTrack = make('div', 'sf-crun__track sf-crun__track--xp', root);
    const xpFill = make('span', 'sf-crun__fill sf-crun__fill--you', xpTrack);
    // OVH-01b: picks banked by levelling, beside the bar — words, never colour alone.
    const pick = make('span', 'sf-crun__pick', root);
    pick.hidden = true;

    const earn = make('div', 'sf-crun__earn', root);
    earn.hidden = true;
    const line=make('div','sf-crun__earn',root);line.hidden=true;

    // PQ-174.06: the death line. Hidden until a death; the word beside the figure again.
    const death = make('div', 'sf-crun__death', root);
    death.hidden = true;
    death.setAttribute('role', 'status');

    // A01-05: the run's bought Tap bottles — icon + name, never colour alone.
    const mods = make('div', 'sf-crun__mods', root);
    mods.hidden = true;
    mods.setAttribute('aria-label', 'Bought modifiers');
    const modsWord = make('span', 'sf-crun__word', mods);
    modsWord.textContent = 'MODS';
    const modsList = make('span', 'sf-crun__modslist', mods);

    host.appendChild(root);
    this._dom = {
      root, brief, label, waveN, phase, hero, intro, twist, threat, threatWord, threatFill, threatFig,
      boss, bossWord, bossFill, bossFig,
      chainRow, chainFig, chainCause, chainBest, chainDeplete,
      cast, castGlyphs, castLine, castAnswer,
      score, killWord, killFig, credits, level, styleWord, styleFig, xpTrack, xpFill, pick, earn, death, line,
      mods, modsList,
    };
    // Rebuilt nodes reuse the same __crunKey values: drop the last-written cache so the first
    // update repaints fresh nodes instead of trusting slots another mount wrote.
    this._last = Object.create(null);
    return this._dom;
  },

  _injectCss() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    // Own lease: this block styles only .sf-crun*. It never redefines a shared selector.
    style.textContent = `
  .sf-crun { display:flex; flex-direction:column; gap:7px; min-width:0;
    padding:0; border:0; background:none; color:var(--dp-ink, var(--sf-paper)); }
  .sf-crun__head { display:flex; flex-direction:column; gap:2px; }
  .sf-crun__label { font-family:var(--dp-face-read, var(--sf-subhead-face));
    font-weight:600; font-size:12px; letter-spacing:.08em; text-transform:uppercase;
    color:rgb(184 208 218 / .72); }
  .sf-crun__row { display:flex; align-items:baseline; gap:8px; }
  .sf-crun__waverow { justify-content:space-between; align-items:center; }
  .sf-crun__brief { display:none; }
  .sf-crun__wave { font-family:var(--dp-face-read, var(--sf-data-face));
    font-weight:650; font-size:13px; font-variant-numeric:tabular-nums; letter-spacing:.06em;
    color:#a9edf4; }
  .sf-crun__phase { font-family:var(--dp-face-read, var(--sf-subhead-face));
    font-weight:650; font-size:12px; letter-spacing:.09em; text-transform:uppercase;
    color:rgb(184 208 218 / .76); }
  .sf-crun__phase--hot { color:var(--dp-danger-hot, #ff806b); }
  /* Two-hero row: Wave clock/remaining on the left, Chain + Overdrive on the right. */
  .sf-crun__heroes { display:grid; grid-template-columns:minmax(0, 1fr) auto; gap:14px; align-items:end;
    padding-top:2px; }
  .sf-crun__threat { display:flex; flex-direction:column; gap:3px; min-width:0; }
  .sf-crun__threat[hidden] { display:none; }
  .sf-crun__hero-num { font-family:var(--dp-face-numeral, var(--dp-face-read, sans-serif));
    font-weight:750; font-size:28px; line-height:1; font-variant-numeric:tabular-nums;
    letter-spacing:-.01em; color:#f4f8fa; text-shadow:0 1px 4px rgb(3 8 12 / .82); }
  .sf-crun__chain { display:flex; flex-direction:column; gap:3px; min-width:94px;
    padding-left:12px; border-left:1px solid rgb(166 210 224 / .28); }
  .sf-crun__chain[hidden] { display:none; }
  .sf-crun__chaintop { display:flex; align-items:baseline; justify-content:space-between; gap:6px; }
  .sf-crun__chainmid { display:flex; align-items:baseline; gap:6px; flex-wrap:wrap; }
  .sf-crun__chainfig { font-family:var(--dp-face-numeral, var(--dp-face-read, sans-serif));
    font-weight:780; font-size:28px; line-height:1; font-variant-numeric:tabular-nums;
    color:var(--dp-lamp-hot, #ffd98c); text-shadow:0 1px 4px rgb(3 8 12 / .82); }
  .sf-crun__chain[data-tier="hot"] .sf-crun__chainfig { color:#ffbe55; }
  .sf-crun__chain[data-tier="peak"] .sf-crun__chainfig,
  .sf-crun__chain[data-urgency="final"] .sf-crun__chainfig { color:var(--dp-danger-hot, #ff7159); }
  .sf-crun__chainbest { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:500; font-size:12px;
    font-variant-numeric:tabular-nums; color:rgb(184 208 218 / .68); }
  .sf-crun__chaincause { font-family:var(--dp-face-read, var(--sf-subhead-face)); font-weight:700; font-size:12px;
    letter-spacing:.06em; text-transform:uppercase; font-variant-numeric:tabular-nums;
    color:#d8ecf2; }
  .sf-crun__chaincause[data-overdrive="1"] { padding:1px 5px; border-radius:2px;
    background:rgb(255 110 74 / .22); border:1px solid rgb(255 138 112 / .7);
    color:#ffd3c7; }
  .sf-crun__track--chain { width:100%; min-width:0; height:3px; flex:none; }
  /* Cast announcement strip (Item 11): miniature job glyphs + plain line + early-run counter hint. */
  .sf-crun__cast { display:flex; flex-direction:column; gap:3px; padding:6px 0 4px;
    border-top:1px solid rgb(166 210 224 / .24); }
  .sf-crun__cast[hidden] { display:none; }
  .sf-crun__castrow { display:flex; align-items:flex-start; gap:7px; }
  .sf-crun__castglyphs { display:inline-flex; align-items:center; gap:3px; flex:none; padding-top:2px; }
  .sf-crun__castglyph { display:block; width:14px; height:14px; flex:none; }
  .sf-crun__castline { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:600; font-size:13px;
    line-height:1.28; color:#eef5f7; text-wrap:balance; }
  .sf-crun__castanswer { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:500; font-size:12px;
    line-height:1.25; color:#a9edf4; }
  .sf-crun__hero { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:600; font-size:12px;
    color:var(--dp-phos, var(--sf-paper)); line-height:1.35; }
  .sf-crun__hero[data-state="blocked"], .sf-crun__hero[data-state="hidden"] { color:var(--dp-ink-mute, var(--sf-calm)); }
  .sf-crun__intro, .sf-crun__guidance { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:600; font-size:12px;
    letter-spacing:.02em; color:var(--dp-ink, var(--sf-paper)); }
  .sf-crun__guidance--warn { color:var(--dp-lamp-hot, var(--sf-goal)); }
  .sf-crun__boss { display:flex; align-items:center; gap:7px; }
  .sf-crun__boss[hidden] { display:none; }
  .sf-crun__word { font-family:var(--dp-face-read, var(--sf-subhead-face));
    font-weight:650; font-size:12px; letter-spacing:.08em; text-transform:uppercase;
    color:rgb(184 208 218 / .72); }
  .sf-crun__track { position:relative; flex:1 1 auto; min-width:44px; height:5px; overflow:hidden;
    border-radius:1px; background:rgb(176 210 224 / .20); box-shadow:none; }
  .sf-crun__threat .sf-crun__track { width:100%; flex:none; }
  .sf-crun__track--xp { height:4px; }
  .sf-crun__track--flash { animation:sf-crun-xp-flash .6s ease-out 1; background:var(--dp-lamp, #f2b950); }
  @keyframes sf-crun-xp-flash { 0% { background:var(--dp-lamp-hot, #ffd98a); } 100% { background:rgb(176 210 224 / .20); } }
  html.sf-reduce-motion .sf-crun__track--flash { animation:none; }
  .sf-crun__pick { align-self:flex-start; font-family:var(--dp-face-read, var(--sf-subhead-face));
    font-weight:700; font-size:12px; letter-spacing:.08em; text-transform:uppercase; color:var(--dp-lamp-hot, var(--sf-goal)); }
  .sf-crun__fill { position:absolute; inset:0 auto 0 0; width:0; }
  .sf-crun__fill--foe { background:var(--dp-danger, #ff644c); }
  .sf-crun__fill--you { background:var(--dp-lamp, #f2b950); }
  .sf-crun__fig { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:600; font-size:12px;
    font-variant-numeric:tabular-nums; color:var(--dp-ink, var(--sf-paper)); }
  .sf-crun__fig--goal { color:var(--dp-phos, var(--sf-paper)); }
  /* Quiet single-line muted footer: Score, Kills, CR, Level stay subordinate to the two hero numbers. */
  .sf-crun__row--figs { flex-wrap:nowrap; align-items:baseline; gap:4px 6px; padding-top:4px;
    border-top:1px solid rgb(166 210 224 / .20); white-space:nowrap; overflow:hidden; }
  .sf-crun__footword { font-size:12px; font-weight:550; letter-spacing:.04em; color:rgb(176 202 214 / .62); }
  .sf-crun__footfig { font-size:12px; font-weight:600; color:rgb(214 230 236 / .82); margin-right:5px; }
  .sf-crun__footlv { margin-left:auto; margin-right:0; color:rgb(184 212 222 / .78); }
  .sf-crun__earn { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:650; font-size:12px;
    font-variant-numeric:tabular-nums; color:var(--dp-phos, var(--sf-paper)); }
  .sf-crun__death { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:500; font-size:12px;
    font-variant-numeric:tabular-nums; color:var(--dp-danger-hot, var(--sf-foe)); }
  .sf-crun__mods { display:flex; gap:8px; align-items:baseline; }
  .sf-crun__modslist { font-family:var(--dp-face-read, var(--sf-data-face)); font-weight:600; font-size:12px;
    font-variant-numeric:tabular-nums; color:var(--dp-ink-dim, var(--sf-calm)); }
  @media (forced-colors: active) {
    .sf-crun { border:0; background:Canvas; color:CanvasText; }
    .sf-crun__fill { background:Highlight; forced-color-adjust:none; }
    .sf-crun__wave, .sf-crun__hero-num, .sf-crun__chainfig, .sf-crun__chaincause, .sf-crun__fig--goal, .sf-crun__earn { color:CanvasText; text-shadow:none; }
    .sf-crun__phase--hot, .sf-crun__guidance--warn, .sf-crun__death, .sf-crun__chain[data-tier="peak"] .sf-crun__chainfig,
    .sf-crun__chain[data-urgency="final"] .sf-crun__chainfig { color:Highlight; text-shadow:none; }
  }
  @media (max-width: 900px) {
    .sf-crun { min-width:0; }
    .sf-crun__hero-num, .sf-crun__chainfig { font-size:22px; }
    /* A narrow card keeps kills, Scrap and the level on one line by dropping the score total
       instead of clipping them — the Run Over plate's figures are Round, Kills, Best chain
       and Time, so the total only lives on the wide card. */
    .sf-crun__scorepair { display:none; }
  }
`;
    document.head.appendChild(style);
  },
};
