// CX-080 — the bot half of the scoreboard: run CX-007's sessions and turn their documented
// metrics into the scoreboard's numbers.
//
// Every session runs in its own child process (scripts/converge/bot-session.mjs) through the
// documented `runBotSession` interface. A session that faults costs one row; it never takes the
// scoreboard down, and the missing rows are themselves a scored metric (`sessionsCompleted`).
//
// Pure aggregation lives in `aggregateSessions` so tests can feed it fixtures without booting.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, median, round, runChild, slug } from '../util.mjs';

const BOT_CHILD = join(ROOT, 'scripts', 'converge', 'bot-session.mjs');

// The five powers' names as the pilot logs them. The plan's names are Pull, Shove, Pin, Bomb,
// Plow; CX-007's log still says RIG for the plough, so both spellings land in the same slot.
const POWER_MATCHERS = Object.freeze([
  ['pull', /\bcasting PULL\b/i],
  ['shove', /\bcasting SHOVE\b/i],
  ['pin', /\bcasting PIN\b/i],
  ['bomb', /\bthrowing BOMB\b/i],
  ['plow', /\b(?:raising|casting) (?:RIG|PLOW)\b/i],
]);

export function powerKindsFromLog(intentLog = []) {
  const counts = { pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 };
  for (const row of intentLog) {
    const text = typeof row === 'string' ? row : (row && row.text) || '';
    for (const [kind, re] of POWER_MATCHERS) if (re.test(text)) counts[kind] += 1;
  }
  return counts;
}

export function outcomeOf(result) {
  const ten = result.tenSecondTest || {};
  const kills = result.kills || {};
  const verbs = result.verbUse || {};
  const powers = powerKindsFromLog(result.intentLog || []);
  const readings = (result.dangerReads && result.dangerReads.readings) || [];
  const throwHit = result.throwHitWithin2s || {};
  const releaseMix = result.releaseGradeMix || {};
  const humming = result.hummingbird || {};
  const grades = (block) => ({
    razor: Number(block?.counts?.razor) || 0,
    clean: Number(block?.counts?.clean) || 0,
    good: Number(block?.counts?.good) || 0,
    messy: Number(block?.counts?.messy) || 0,
    total: Number(block?.counts?.total) || 0,
  });
  return {
    ok: result.ok !== false,
    mode: result.mode,
    persona: result.persona,
    seed: result.seed,
    difficulty: result.difficulty || null,
    endReason: result.endReason || null,
    simSeconds: result.simSeconds ?? null,
    wallMs: result.wallMs ?? result.wallMsTotal ?? null,
    ten: {
      windows: Number(ten.windows) || 0,
      passing: Number(ten.passing) || 0,
      percent: Number.isFinite(ten.percent) ? ten.percent : null,
    },
    kills: {
      total: Number(kills.total) || 0,
      room: Number(kills.room) || 0,
      bullets: Number(kills.bullets) || 0,
      other: Number(kills.other) || 0,
    },
    verbs: {
      lineLatches: Number(verbs.lineLatches) || 0,
      throws: Number(verbs.throws) || 0,
      swings: Number(verbs.swings) || 0,
      powerCasts: Number(verbs.powerCasts) || 0,
      gunShots: Number(verbs.gunShots) || 0,
      evasiveInputs: Number(verbs.evasiveInputs) || 0,
      powers,
    },
    dangerReads: {
      telegraphs: Number(result.dangerReads && result.dangerReads.telegraphs) || 0,
      answered: Number(result.dangerReads && result.dangerReads.answered) || 0,
      ms: readings.map((r) => Number(r.ms)).filter(Number.isFinite),
    },
    deadEnds: Array.isArray(result.stuckAndDeadEnds) ? result.stuckAndDeadEnds.length : 0,
    throwHit: {
      releases: Number(throwHit.releases) || 0,
      qualified: Number(throwHit.qualifiedReleases) || 0,
      hits: Number(throwHit.hits) || 0,
      percent: Number.isFinite(throwHit.percent) ? throwHit.percent : null,
      unresolved: Number(throwHit.unresolved) || 0,
      causes: {
        blocked: Number(throwHit.causes?.blocked) || 0,
        noTarget: Number(throwHit.causes?.noTarget) || 0,
        outsideWindow: Number(throwHit.causes?.outsideWindow) || 0,
        targetMoved: Number(throwHit.causes?.targetMoved) || 0,
      },
      misses: Array.isArray(throwHit.misses) ? throwHit.misses : [],
    },
    firstThrowS: Number.isFinite(result.firstThrowS) ? result.firstThrowS : null,
    releaseGradeMix: { deliberate: grades(releaseMix.deliberate), all: grades(releaseMix.all) },
    hummingbird: {
      latchedSeconds: Number(humming.latchedSeconds) || 0,
      orbitSeconds: Number(humming.orbitSeconds) || 0,
      share: Number.isFinite(humming.share) ? humming.share : null,
    },
    roundsCleared: Array.isArray(result.roundsCleared) ? result.roundsCleared : [],
    final: result.final || null,
    error: result.error || null,
  };
}

export function aggregateSessions(rows = []) {
  const completed = rows.filter((r) => r.ok);
  const windows = completed.reduce((n, r) => n + r.ten.windows, 0);
  const passing = completed.reduce((n, r) => n + r.ten.passing, 0);
  const room = completed.reduce((n, r) => n + r.kills.room, 0);
  const bullets = completed.reduce((n, r) => n + r.kills.bullets, 0);
  const powers = { pull: 0, shove: 0, pin: 0, bomb: 0, plow: 0 };
  const verbs = { lineLatches: 0, throws: 0, swings: 0, powerCasts: 0, gunShots: 0, evasiveInputs: 0 };
  for (const r of completed) {
    for (const k of Object.keys(powers)) powers[k] += r.verbs.powers?.[k] || 0;
    for (const k of Object.keys(verbs)) verbs[k] += r.verbs[k] || 0;
  }
  const coverage = {
    ...powers,
    line: verbs.lineLatches > 0 ? 1 : 0,
    guns: verbs.gunShots > 0 ? 1 : 0,
  };
  const covered = ['pull', 'shove', 'pin', 'bomb', 'plow', 'line', 'guns'].filter((k) => coverage[k] > 0);
  const dangerMs = completed.flatMap((r) => r.dangerReads.ms);
  const throwReleases = completed.reduce((n, r) => n + (r.throwHit?.qualified || 0), 0);
  const throwHits = completed.reduce((n, r) => n + (r.throwHit?.hits || 0), 0);
  const throwCauses = { blocked: 0, noTarget: 0, outsideWindow: 0, targetMoved: 0 };
  for (const r of completed) {
    for (const k of Object.keys(throwCauses)) throwCauses[k] += r.throwHit?.causes?.[k] || 0;
  }
  const grades = { deliberate: emptyGradeCounts(), all: emptyGradeCounts() };
  let latchedS = 0;
  let orbitS = 0;
  for (const r of completed) {
    for (const kind of ['deliberate', 'all']) {
      for (const grade of ['razor', 'clean', 'good', 'messy', 'total']) {
        grades[kind][grade] += r.releaseGradeMix?.[kind]?.[grade] || 0;
      }
    }
    latchedS += r.hummingbird?.latchedSeconds || 0;
    orbitS += r.hummingbird?.orbitSeconds || 0;
  }
  const firstThrowSamples = completed.map((r) => r.firstThrowS).filter(Number.isFinite);
  const deliberate = grades.deliberate;
  const cleanOrBetter = deliberate.total > 0
    ? round((deliberate.razor + deliberate.clean) / deliberate.total, 3) : null;
  return {
    sessions: rows.length,
    completed: completed.length,
    tenSecondTestPercent: windows ? round((passing / windows) * 100, 1) : null,
    tenSecondWindows: windows,
    roomKillShare: room + bullets > 0 ? round(room / (room + bullets), 3) : null,
    roomKills: room,
    bulletKills: bullets,
    verbCoverage: covered.length,
    verbKinds: covered,
    powers,
    verbs,
    dangerReadMedianMs: dangerMs.length ? Math.round(median(dangerMs)) : null,
    dangerSamples: dangerMs.length,
    deadEnds: completed.reduce((n, r) => n + r.deadEnds, 0),
    throwHitWithin2s: throwReleases > 0 ? round((throwHits / throwReleases) * 100, 1) : null,
    throwHits,
    throwReleases,
    throwMissCauses: throwCauses,
    throwUnresolved: completed.reduce((n, r) => n + (r.throwHit?.unresolved || 0), 0),
    throwMisses: completed.flatMap((r) => r.throwHit?.misses || []).slice(0, 200),
    firstThrowMedianS: firstThrowSamples.length ? round(median(firstThrowSamples), 3) : null,
    firstThrowSamples,
    releaseGradeMix: {
      deliberate,
      all: grades.all,
      shares: {
        razor: deliberate.total > 0 ? round(deliberate.razor / deliberate.total, 3) : null,
        clean: deliberate.total > 0 ? round(deliberate.clean / deliberate.total, 3) : null,
        good: deliberate.total > 0 ? round(deliberate.good / deliberate.total, 3) : null,
        messy: deliberate.total > 0 ? round(deliberate.messy / deliberate.total, 3) : null,
      },
      cleanOrBetterShare: cleanOrBetter,
    },
    hummingbirdLatchedSeconds: round(latchedS, 3),
    hummingbirdOrbitSeconds: round(orbitS, 3),
    hummingbirdShare: latchedS > 0 ? round(orbitS / latchedS, 3) : null,
    roundsCleared: [...new Set(completed.flatMap((r) => r.roundsCleared))].sort((a, b) => a - b),
  };
}

function emptyGradeCounts() {
  return { razor: 0, clean: 0, good: 0, messy: 0, total: 0 };
}

function sessionTimeoutMs(session) {
  if (session.mode === 'adventure') return 20 * 60 * 1000;
  const [first, last] = session.rounds;
  const simSeconds = (last - first + 1) * 95;
  return Math.max(5 * 60 * 1000, simSeconds * 1000 * 3);
}

async function runOne(session, { outDir, index, total, log }) {
  const id = `${String(index + 1).padStart(2, '0')}-${session.mode}-${slug(session.persona)}-seed${session.seed}`;
  const dir = join(outDir, 'bots', id);
  mkdirSync(dir, { recursive: true });
  const args = [
    BOT_CHILD,
    `--mode=${session.mode}`,
    `--persona=${session.persona}`,
    `--seed=${session.seed}`,
    `--out=${join(dir, 'session')}`,
  ];
  if (session.mode === 'adventure') args.push(`--route=${session.route || 'first-hour'}`);
  else args.push(`--rounds=${session.rounds[0]}-${session.rounds[1]}`);
  const timeoutMs = sessionTimeoutMs(session);
  log(`[bots] ${index + 1}/${total} ${session.mode} ${session.persona} seed ${session.seed} ...`);
  const child = await runChild({
    command: process.execPath,
    args,
    timeoutMs,
    logPath: join(dir, 'child.log'),
  });
  const line = (child.out || '').split(/\r?\n/).reverse().find((l) => l.startsWith('CONVERGE_SESSION '));
  let payload = null;
  if (line) {
    try { payload = JSON.parse(line.slice('CONVERGE_SESSION '.length)); } catch { payload = null; }
  }
  if (!payload) {
    payload = {
      ok: false,
      mode: session.mode,
      persona: session.persona,
      seed: session.seed,
      error: child.timedOut ? `timed out after ${Math.round(timeoutMs / 1000)} s`
        : `session printed no result (exit ${child.code})`,
    };
  }
  const row = outcomeOf(payload);
  row.id = id;
  row.sessionDir = `bots/${id}`;
  row.leakedStderrTail = child.timedOut ? (child.err || '').split(/\r?\n/).slice(-6).join('\n') : null;
  log(`[bots] ${id}: ${row.ok ? `ok, ${row.simSeconds}s sim, ${row.ten.percent}% ten-second` : `FAILED: ${row.error}`}`);
  return row;
}

export async function collectBots({ sessions, outDir, jobs = 4, log = console.log }) {
  const list = [...sessions];
  const limit = Math.max(1, Math.min(jobs, list.length || 1));
  const rows = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const index = cursor++;
      rows[index] = await runOne(list[index], { outDir, index, total: list.length, log });
    }
  }
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return { rows, aggregate: aggregateSessions(rows) };
}
