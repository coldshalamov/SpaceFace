// Share-code glue (PQ-160.02): the door and the results sheet speak in codes and ghost blocks,
// never a service.
//
// `src/core/runShareCode.js` owns the envelope codec. This module owns the game-domain mapping:
// which fields a launched run carries, how a ghost tape becomes an `SFG1-` block, and how an
// imported block lands in the local crucible profile so the existing Ghost race offer — and the
// translucent hull presentation — pick it up unchanged.

import {
  GHOST_SHARE_PREFIX,
  decodeRunShareCode,
  decodeShareBlock,
  encodeRunShareCode,
  encodeShareBlock,
  runShareSpecFields,
  normalizeRunShareWreck,
} from '../../core/runShareCode.js';
import {
  canonicalGhostTape,
  ghostHash,
  lastGhostForSeed,
  lastGhostRowByHash,
  loadCrucibleMeta,
  saveCrucibleMeta,
  roundProgress,
} from '../../systems/survivalRecords.js';
import { SWARM_BUILD_NAMES, isSwarmRankCardId, pickBuildName } from '../../data/swarmRanks.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../../data/combatLabSetups.js';
import { survivalArenaById } from '../../data/survivalArenas.js';
import { SHIPS } from '../../data/ships.js';
import {
  CRUCIBLE_ARENA_ID,
  CRUCIBLE_RULESETS,
  crucibleHullSetupFor,
  crucibleSetupFor,
  crucibleStarterIdForSetup,
  normalizeCrucibleRuleset,
  normalizeSeed,
  requestCrucibleRun,
} from '../crucibleLaunch.js';

function starterKnown(starterId) {
  if (COMBAT_LAB_STARTER_PACKAGES.some((entry) => entry.id === starterId)) return true;
  // The door's bare-hull starters are legal share targets too — the code then names the hull.
  if (typeof starterId === 'string' && starterId.startsWith('hull:')) {
    return SHIPS.some((ship) => ship.id === starterId.slice(5));
  }
  return false;
}

/**
 * The build's sayable name for a share code, from a run or pilot rank record when the caller
 * has one. A record counts only when it actually carries a nodes list — a missing or shapeless
 * record yields no name, never a stamped 'Bare Hull' for ranks nobody handed over.
 */
function buildNameForShareRecord({ run = null, pilot = null } = {}) {
  const runNodes = run && typeof run === 'object'
    ? (Array.isArray(run.pilot?.nodes) ? run.pilot.nodes : (Array.isArray(run.nodes) ? run.nodes : null))
    : null;
  if (runNodes) return pickBuildName(run);
  if (pilot && typeof pilot === 'object' && Array.isArray(pilot.nodes)) return pickBuildName({ pilot });
  return null;
}

/**
 * The same name read from a finished run's recorded picks, when those picks actually carry
 * ranked card ids. Picks without ranked ids say nothing about the ranked commitment, so
 * they yield no name rather than a bare one.
 */
function buildNameFromPicks(result) {
  const picks = result && Array.isArray(result.picks) ? result.picks : [];
  const nodes = picks
    .map((pick) => (pick && typeof pick.defId === 'string' ? pick.defId : null))
    .filter((defId) => defId && isSwarmRankCardId(defId));
  return nodes.length ? pickBuildName({ pilot: { nodes } }) : null;
}

/**
 * The code for a finished (or remembered) run. `setup` is a lastCrucibleSetup()-shaped launch
 * record; `result` is a survivalResults summary. Either may be missing — the code keeps whatever
 * is real. Returns null without a remembered launch — a seed-only code cannot promise the build.
 * The build's sayable name rides along from an explicit `run`/`pilot` rank record or from
 * ranked picks on the result, into the v1 finished-run payload and v2 codes alike. The opening
 * rules the launch remembered (zero-Scrap opening, one-enemy lesson, Threat wager) ride along
 * too, so a pasted settled code reopens the same Round 1 the run flew under.
 */
export function runShareCodeForRun(setup, result, { ghostHash = null, run = null, pilot = null } = {}) {
  const hasSetup = setup && typeof setup === 'object' && Number.isInteger(setup.seed);
  if (!hasSetup) return null;
  const src = setup;
  const res = result && typeof result === 'object' ? result : {};
  const rawSeed = Number.isInteger(res.seed) ? res.seed : src.seed;
  if (!Number.isInteger(rawSeed)) return null;
  const buildName = buildNameForShareRecord({ run, pilot }) ?? buildNameFromPicks(res);
  return encodeRunShareCode({
    seed: normalizeSeed(rawSeed),
    ruleset: normalizeCrucibleRuleset(res.ruleset || src.ruleset),
    arenaId: (typeof res.arenaId === 'string' && res.arenaId)
      || (typeof src.arenaId === 'string' && src.arenaId)
      || CRUCIBLE_ARENA_ID,
    // No remembered launch means no known build — never fabricate the default starter into a code.
    starterId: hasSetup ? crucibleStarterIdForSetup(src) : null,
    hullId: typeof src.hullId === 'string' ? src.hullId : null,
    loadout: Array.isArray(src.loadout) ? src.loadout : [],
    mutators: Array.isArray(res.mutators) ? res.mutators : [],
    dailyDateKey: typeof src.dailyDateKey === 'string' ? src.dailyDateKey : null,
    weeklyMutatorId: typeof src.weeklyMutatorId === 'string' ? src.weeklyMutatorId : null,
    ghostHash: Number.isInteger(ghostHash) ? ghostHash : null,
    stake: typeof src.swarmStake === 'string' && src.swarmStake ? src.swarmStake : null,
    // The launch remembered these on the setup (crucibleLaunch); without them a pasted code
    // silently reopened a funded, threat-less Round 1. Explicit v:1 keeps this finished-run
    // envelope (wreck and ghost included) instead of routing to the bare-launch v2 form.
    ...(src.zeroScrapOpening === true ? { v: 1, zeroScrapOpening: true } : {}),
    ...(Array.isArray(src.swarmThreats) && src.swarmThreats.length ? { swarmThreats: src.swarmThreats.slice() } : {}),
    ...(src.openingLesson === true ? { openingLesson: true } : {}),
    ...(buildName ? { buildName } : {}),
    ...(res.wreck ? { wreck: res.wreck } : {}),
  });
}

/**
 * The door's Copy-code action as a pure step (INF-038): the pending door configuration —
 * starter, seed, arena, ruleset, mutators, challenge keys — encoded with the same envelope
 * the paste path decodes, so a copied code reproduces the intended configuration. Fails
 * closed with a reason; never a half code.
 */
export function doorRunShareCode({
  starterId, seed, arenaId, ruleset, mutators = [], dailyDateKey = null, weeklyMutatorId = null,
  stake = null, zeroScrapOpening = false, swarmThreats = [], openingLesson = false,
  run = null, pilot = null,
} = {}) {
  const setup = typeof starterId === 'string' && starterId.startsWith('hull:')
    ? crucibleHullSetupFor({ hullId: starterId.slice(5), seed, arenaId, ruleset, swarmStake: stake })
    : crucibleSetupFor({ starterId, seed, arenaId, ruleset, swarmStake: stake });
  if (!setup.ok || !setup.value) {
    const reason = setup && Array.isArray(setup.issues) && setup.issues[0]
      ? setup.issues[0].message
      : 'Swarm setup invalid';
    return { ok: false, error: reason };
  }
  // The door is pre-run: no ranked commitment exists yet, so an empty record
  // there stamps nothing. 'Bare Hull' comes only from a real empty ranked
  // record on a finished run, through the picker.
  const pickedName = buildNameForShareRecord({ run, pilot });
  const buildName = pickedName && pickedName !== SWARM_BUILD_NAMES.bare ? pickedName : null;
  const code = zeroScrapOpening ? encodeRunShareCode({
    zeroScrapOpening: true, seed: setup.value.seed, ruleset, arenaId, starterId, hullId: setup.value.hullId,
    loadout: setup.value.loadout, stake, mutators, dailyDateKey, weeklyMutatorId, swarmThreats, openingLesson,
    ...(buildName ? { buildName } : {}),
  }) : runShareCodeForRun(
    {
      ...setup.value,
      dailyDateKey: typeof dailyDateKey === 'string' && dailyDateKey ? dailyDateKey : null,
      weeklyMutatorId: typeof weeklyMutatorId === 'string' && weeklyMutatorId ? weeklyMutatorId : null,
    },
    {
      seed: normalizeSeed(seed),
      ruleset,
      mutators: Array.isArray(mutators) ? mutators : [],
    },
    { run, pilot },
  );
  if (typeof code !== 'string' || !code) return { ok: false, error: 'Code could not be written for this setup' };
  return { ok: true, code };
}

/**
 * Decode a pasted run code into the door's vocabulary. Fails closed: a code that names a starter
 * this build does not ship is unusable rather than silently different.
 */
export function applyRunShareCode(code) {
  const decoded = decodeRunShareCode(code);
  if (!decoded.ok) return { ok: false, error: decoded.error?.includes('not comparable') ? decoded.error
    : 'This run code could not be read. Use a complete code from this version of the game.' };
  const fields = runShareSpecFields(decoded.spec);
  // NXB-020: a ruleset this build does not ship is a different game — the attempt is
  // not comparable. Normalizing it to the default ruleset would silently replay the
  // challenge under new rules, which is exactly what the envelope must not do.
  if (fields.ruleset && !CRUCIBLE_RULESETS.includes(fields.ruleset)) {
    return { ok: false, error: 'This run uses rules not in this version — the attempt is not comparable.' };
  }
  let starterId = fields.starterId && starterKnown(fields.starterId)
    ? fields.starterId
    : null;
  // A code written before starter ids learned 'hull:' still carries the hull it launched: the
  // bare-hull starter is re-derivable from `h` + an empty `l`.
  if (!starterId && fields.hullId && fields.loadout.length === 0
    && SHIPS.some((ship) => ship.id === fields.hullId)) {
    starterId = `hull:${fields.hullId}`;
  }
  if (!starterId) {
    return {
      ok: false,
      error: 'This starter build is not in this version.',
    };
  }
  return {
    ok: true,
    seed: normalizeSeed(fields.seed),
    ruleset: normalizeCrucibleRuleset(fields.ruleset),
    arenaId: fields.arenaId || CRUCIBLE_ARENA_ID,
    starterId,
    hullId: fields.hullId,
    loadout: fields.loadout,
    mutators: fields.mutators,
    dailyDateKey: fields.dailyDateKey,
    weeklyMutatorId: fields.weeklyMutatorId,
    ghostHash: fields.ghostHash,
    stake: fields.stake,
    ...(fields.zeroScrapOpening ? { zeroScrapOpening: true } : {}),
    ...(fields.swarmThreats ? { swarmThreats: fields.swarmThreats } : {}),
    ...(fields.openingLesson !== undefined ? { openingLesson: fields.openingLesson } : {}),
    ...(fields.buildName ? { buildName: fields.buildName } : {}),
    ...(fields.wreck ? { wreck: fields.wreck } : {}),
  };
}

/** The wreck rides the native New Game command beside the closed combat-lab setup schema. */
export function requestSharedCrucibleRun(bus, setup, ruleset) {
  if (setup?.wreck == null) return requestCrucibleRun(bus, setup, ruleset);
  const wreck = normalizeRunShareWreck(setup.wreck);
  if (!wreck) return false;
  return requestCrucibleRun({
    emit(event, payload) {
      return bus.emit(event, event === 'game:new' ? { ...payload, wreck } : payload);
    },
  }, setup, ruleset);
}

/* ------------------------------------------------------------------------- *
 * Ghost share blocks — the pose tape as a paste-able/file-able text block.
 * Canonicalization and the content hash stay owned by survivalRecords; this is the envelope.
 * ------------------------------------------------------------------------- */

export function ghostShareTextForTape(tape) {
  const canonical = canonicalGhostTape(tape);
  if (!canonical.frames.length) return null;
  return encodeShareBlock(GHOST_SHARE_PREFIX, {
    v: 1,
    hash: ghostHash(canonical).toString(16).padStart(8, '0'),
    tape: canonical,
  });
}

/** Decode a ghost block and verify the embedded content hash. */
export function decodeGhostShareText(text) {
  const res = decodeShareBlock(text, GHOST_SHARE_PREFIX);
  if (!res.ok) return { ok: false, error: res.error || 'invalid ghost code' };
  const payload = res.payload;
  const tape = canonicalGhostTape(payload && payload.tape);
  if (!tape.frames.length) return { ok: false, error: 'ghost code carries no frames' };
  const hash = ghostHash(tape);
  const claimed = typeof payload.hash === 'string' ? parseInt(payload.hash, 16) >>> 0 : null;
  if (claimed == null || claimed !== hash) {
    return { ok: false, error: 'ghost hash mismatch — the tape is corrupted or truncated' };
  }
  return { ok: true, tape, hash };
}

/**
 * Import a ghost block into the local crucible profile. Same row shape `migrateGhostRow`
 * produces, so the Ghost race offer and pose playback see it unchanged.
 */
export function importGhostShareText(text, storage) {
  const decoded = decodeGhostShareText(text);
  if (!decoded.ok) return decoded;
  const profile = loadCrucibleMeta(storage);
  const ghosts = profile.ghosts && typeof profile.ghosts === 'object' ? profile.ghosts : { byHash: {} };
  const byHash = ghosts.byHash && typeof ghosts.byHash === 'object' ? ghosts.byHash : {};
  const already = !!byHash[String(decoded.hash)];
  if (!already) {
    let recordedAt = null;
    try { recordedAt = new Date().toISOString(); } catch { recordedAt = null; }
    byHash[String(decoded.hash)] = {
      hash: decoded.hash,
      seed: decoded.tape.seed,
      hullId: decoded.tape.hullId,
      frameCount: decoded.tape.frames.length,
      frames: decoded.tape.frames,
      recordedAt,
    };
    profile.ghosts = { ...ghosts, byHash };
    saveCrucibleMeta(profile, storage);
  }
  return {
    ok: true,
    hash: decoded.hash,
    seed: decoded.tape.seed,
    frameCount: decoded.tape.frames.length,
    alreadyPresent: already,
  };
}

/** The share block for the machine's recorded ghost of a run — by hash, else newest for the seed. */
export function ghostShareForRun(profile, { seed = null, hash = null } = {}) {
  const src = profile && typeof profile === 'object' ? profile : null;
  if (!src) return null;
  let row = null;
  if (Number.isInteger(hash)) row = lastGhostRowByHash(src, hash);
  if (!row && Number.isInteger(seed)) row = lastGhostForSeed(src, seed);
  if (!row) {
    const ghosts = src.ghosts && src.ghosts.byHash;
    const last = ghosts && Number.isInteger(src.ghosts.lastHash)
      ? ghosts[String(src.ghosts.lastHash)]
      : null;
    row = last || null;
  }
  if (!row) return null;
  return {
    hash: Number.isInteger(row.hash) ? row.hash >>> 0 : ghostHash(row),
    seed: row.seed,
    text: ghostShareTextForTape(row),
  };
}

/* ---- the finished run as one pasteable line (INF: results Copy result) ---- */

const RAW_ID_WORD = /^[a-z0-9]+(?:[_-][a-z0-9]+)+$|[a-z][A-Z]/;
const SUMMARY_VERB_LIMIT = 4;

/** 1234 -> "1.2K", 1_200_000 -> "1.2M": a score read out loud, not a column of digits. */
function compactCount(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n < 1000) return String(n);
  const units = [[1e3, 'K'], [1e6, 'M'], [1e9, 'B']];
  let i = n >= 1e9 ? 2 : n >= 1e6 ? 1 : 0;
  let scaled = Math.round((n / units[i][0]) * 10) / 10;
  // 999_950 rounds to 1000K: that is 1M, not a four-digit K.
  if (scaled >= 1000 && i < units.length - 1) { i += 1; scaled = Math.round((n / units[i][0]) * 10) / 10; }
  return `${scaled >= 100 ? Math.round(scaled) : scaled}${units[i][1]}`;
}

/** The arena's authored name, or '' - an id never reaches a pasted line. */
function arenaWordFor(arenaId) {
  const arena = survivalArenaById(arenaId);
  const label = arena && typeof arena.label === 'string' ? arena.label.trim() : '';
  return label && label !== arenaId && !RAW_ID_WORD.test(label) ? label : '';
}

/** The draft verbs the run took, in order, each once - authored words only. */
function pickVerbsFor(picks) {
  const seen = new Set();
  const out = [];
  for (const pick of Array.isArray(picks) ? picks : []) {
    const verb = pick && typeof pick.verb === 'string' ? pick.verb.trim() : '';
    if (!verb || RAW_ID_WORD.test(verb) || seen.has(verb.toLowerCase())) continue;
    seen.add(verb.toLowerCase());
    out.push(verb);
    if (out.length >= SUMMARY_VERB_LIMIT) break;
  }
  return out;
}

/**
 * The settled result as ONE line a player can post: where, how far, the seed, the build, and the
 * run code that reproduces it. Pure - reads only the summary survivalResults already published.
 * With no round to report the line has nothing to say beyond the code, so it IS the code (null
 * when there is neither). Never wraps: no newline, no raw ids.
 */
export function runShareSummary(result, { code = null } = {}) {
  const runCode = typeof code === 'string' && code.trim() ? code.trim() : null;
  const res = result && typeof result === 'object' ? result : null;
  const reached = res ? Math.max(Number(res.deepestWave) || 0, Number(res.wave) || 0) : 0;
  if (!res || reached < 1) return runCode;
  const swarm = res.ruleset === 'swarm';
  const parts = ['SpaceFace Swarm'];
  const arena = arenaWordFor(res.arenaId);
  if (arena) parts.push(arena);
  const score = Math.max(0, Math.floor(Number(res.score) || 0));
  const chain = Math.max(0, Math.floor(Number(res.bestChain) || 0));
  const figures = [`${swarm ? 'Round' : 'Wave'} ${reached}`];
  if (swarm && chain > 0) figures.push(`chain x${chain}`);
  if (score > 0) figures.push(`score ${compactCount(score)}`);
  parts.push(figures.join(', '));
  if (Number.isInteger(res.seed)) parts.push(`seed ${res.seed}`);
  const verbs = pickVerbsFor(res.picks);
  if (verbs.length) parts.push(`build: ${verbs.join(', ')}`);
  if (runCode) parts.push(`code ${runCode}`);
  return parts.join(' - ').replace(/\s*[\r\n]+\s*/g, ' ');
}

/**
 * Best-effort clipboard write. Resolves true only when the host accepted the text; false for no
 * clipboard, empty text, or a refusal (permissions, focus) - the caller then falls back to a
 * field the player can select. Never throws, never a service.
 */
export function copyShareText(text, clipboard = (typeof navigator !== 'undefined' ? navigator.clipboard : null)) {
  return new Promise((resolve) => {
    try {
      if (typeof text !== 'string' || !text || !clipboard || typeof clipboard.writeText !== 'function') {
        resolve(false);
        return;
      }
      Promise.resolve(clipboard.writeText(text)).then(() => resolve(true), () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

/* ---- file export helper: a data-URI href any Chromium host can download ---- */

/** `data:` URI for a plain-text share artifact. Null when the text cannot encode. */
export function shareTextHref(text) {
  try {
    return 'data:text/plain;charset=utf-8,' + encodeURIComponent(String(text));
  } catch {
    return null;
  }
}

/** A read-only card of published facts; absent progress is never treated as zero. */
export function runCardModel(result, { initials = null, code = null } = {}) {
  const res = result || {};
  const progress = roundProgress(res);
  return {
    identity: 'SpaceFace / Swarm', initials: initials || '—',
    arena: arenaWordFor(res.arenaId) || 'Arena unknown', outcome: res.outcome || 'Unknown',
    seed: Number.isInteger(res.seed) ? res.seed : null, date: res.dailyDateKey || null,
    ...progress, score: res.score ?? 0, bestChain: res.bestChain ?? 0,
    code: typeof code === 'string' && code ? code : null,
  };
}

const cardEscape = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[c]);

export function runCardSvg(model) {
  const m = model || {};
  const text = (x, y, size, value, extra = '') =>
    `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${cardEscape(value)}</text>`;
  const known = m.roundThreatBudget != null && m.roundThreatResolved != null;
  const facts = [
    `Highest round entered: ${m.highestRoundEntered ?? 'Unknown'}`,
    `Last round cleared: ${m.lastRoundCleared ?? 'Unknown'}`,
    known ? `Round progress: ${m.roundThreatResolved}/${m.roundThreatBudget}` : 'Progress unknown',
    `Points: ${m.score ?? 0}     Best chain: ${m.bestChain ?? 0}`,
  ];
  const chunks = m.code ? String(m.code).match(/.{1,128}/gs) || [] : [];
  // Normal run codes fit one column. Extra columns preserve every character of longer codes.
  const columns = Math.max(1, Math.ceil(chunks.length / 12));
  const columnWidth = 1080 / columns;
  const code = chunks.map((chunk, i) => text(60 + Math.floor(i / 12) * columnWidth,
    440 + (i % 12) * 17, 12, chunk,
    `font-family="monospace"${columns > 1 ? ` textLength="${columnWidth - 12}" lengthAdjust="spacingAndGlyphs"` : ''}`)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675" role="img" aria-label="SpaceFace Swarm run card">
<rect width="1200" height="675" fill="#05070A"/>
<g fill="none" stroke="#B7B4A6" opacity=".3"><circle cx="1020" cy="170" r="110"/><circle cx="1020" cy="170" r="82"/><path d="M60 100H850 M60 395H1140 M1020 40V80 M1020 260V300 M890 170H930 M1110 170H1150"/></g>
<g fill="#E8E2D4" font-family="Arial, Helvetica, sans-serif">
${text(60, 70, 28, m.identity || 'SpaceFace / Swarm')}
${text(60, 160, 64, m.initials || '—')}${text(270, 145, 32, m.arena || 'Arena unknown')}
${text(270, 183, 22, `${m.outcome || 'Unknown'} · seed ${m.seed ?? 'Unknown'}${m.date ? ` · ${m.date} UTC` : ''}`)}
${facts.map((fact, i) => text(60, 240 + i * 40, 24, fact)).join('')}
${chunks.length ? text(60, 418, 14, 'Challenge code') + code : ''}
</g></svg>`;
}

export function runCardHref(svg) {
  try { return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }
  catch { return null; }
}
