#!/usr/bin/env node
// Show-route gate: one ordered verdict for the first hour a player is meant to have.
//
// The steps stop at the first red result. Browser/game children run inside the fleet lock when
// this process does not already inherit it. Bot control is fixed-step simulation input only;
// sim time, never wall-clock sleeps, drives their decisions.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inheritedOwnerHoldsLock } from './lib/gameLockOwnership.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_SIM_PATH = 'test/47a.telemetry.save-v27.expected.json';
const SHOTS_PATH = 'design/program/codex/gate-shots.txt';
const GATE_SCHEMA = 'spaceface.showRouteGate.v1';
const SWARM_SEED = 73311;
const SWARM_PERSONA = 'gunner:ordinary';
const ROUND_LIMIT_S = 180;
const BOSS_ENGAGE_LIMIT_S = 15;
const OBJECTIVE_LIMIT_S = 180;
const SWARM_SIM_LIMIT_S = 990;
const ADVENTURE_SIM_LIMIT_S = 600;

const ERRORISH = /\bFAIL\b|\berror\b|exception|assert|ENVIRONMENT|could not run|timed out|not ok|✗|✘/i;

export function parseGateArgs(argv = []) {
  const out = {
    noBoot: false,
    webRoot: null,
    out: null,
    budgetScale: Math.max(1, Number(process.env.SF_CHECK_BUDGET_SCALE) || 1),
    swarmMaxTicks: 45_000,
    adventureMaxTicks: 72_000,
    silent: false,
  };
  for (const arg of argv) {
    if (arg === '--no-boot') out.noBoot = true;
    else if (arg === '--silent') out.silent = true;
    else if (arg.startsWith('--web-root=')) out.webRoot = arg.slice('--web-root='.length) || null;
    else if (arg.startsWith('--out=')) out.out = arg.slice('--out='.length) || null;
    else if (arg.startsWith('--budget-scale=')) out.budgetScale = Math.max(1, Number(arg.slice('--budget-scale='.length)) || 1);
    else if (arg.startsWith('--swarm-max-ticks=')) out.swarmMaxTicks = Math.max(1, Number.parseInt(arg.slice('--swarm-max-ticks='.length), 10) || out.swarmMaxTicks);
    else if (arg.startsWith('--adventure-max-ticks=')) out.adventureMaxTicks = Math.max(1, Number.parseInt(arg.slice('--adventure-max-ticks='.length), 10) || out.adventureMaxTicks);
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`unknown gate option: ${arg}`);
  }
  return out;
}

export function usage() {
  return [
    'npm run gate:show -- [--no-boot] [--web-root=<dir>] [--budget-scale=N]',
    '  ordered proof: 47-A sim, source checks, Swarm rounds 1-5, Adventure first hour, one real boot, UI bench sweep',
    '  --no-boot measures steps 1-4 and 6 only',
  ].join('\n');
}

function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

function compactLine(value, max = 420) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function firstErrorLine(out) {
  const lines = String(out || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const hit = lines.find((line) => ERRORISH.test(line));
  return compactLine(hit || lines[lines.length - 1] || 'no output', 240);
}

function npmCommand() {
  const inheritedCli = process.env.npm_execpath;
  if (inheritedCli) return { file: process.execPath, base: [inheritedCli] };
  if (process.platform !== 'win32') return { file: 'npm', base: [] };
  const directories = [dirname(process.execPath), ...(process.env.PATH || '').split(delimiter)];
  for (const directory of directories) {
    const root = directory.trim().replace(/^"(.*)"$/, '$1');
    if (!root) continue;
    const cli = resolve(root, 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (existsSync(cli)) return { file: process.execPath, base: [cli] };
  }
  throw new Error('npm-cli.js was not found beside Node or in an npm installation on PATH');
}

function killTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

export function runProcess(file, args, {
  cwd = REPO,
  timeoutMs = 60_000,
  env = process.env,
} = {}) {
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env: { ...env, SF_CHECK_BUDGET_SCALE: String(env.SF_CHECK_BUDGET_SCALE || 1) },
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
    } catch (error) {
      resolvePromise({ code: -1, out: `spawn error: ${error.message}`, timedOut: false });
      return;
    }
    let out = '';
    const onData = (data) => {
      out += data.toString();
      if (out.length > 8_000_000) out = `${out.slice(0, 4_000_000)}\n...[gate: middle of log truncated]...\n${out.slice(-2_000_000)}`;
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, Math.max(1000, timeoutMs));
    let settled = false;
    const done = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code, out, timedOut });
    };
    child.on('error', (error) => { out += `\nspawn error: ${error.message}`; done(-1); });
    child.on('close', (code) => done(code ?? -1));
  });
}

async function runNpmScript(script, args, options) {
  const command = npmCommand();
  return runProcess(command.file, [...command.base, 'run', script, ...(args.length ? ['--', ...args] : [])], options);
}

async function runLockedNodeScript(script, args, options) {
  const scriptPath = join(REPO, script);
  if (inheritedOwnerHoldsLock()) {
    return runProcess(process.execPath, [scriptPath, ...args], options);
  }
  const lockPath = join(REPO, 'scripts', 'fleet', 'game-lock.mjs');
  return runProcess(process.execPath, [lockPath, 'run', '--', process.execPath, scriptPath, ...args], options);
}

function extractLastJsonObject(output) {
  const text = String(output || '');
  const jsonEnd = (start) => {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
    }
    return -1;
  };
  for (const match of text.matchAll(/^\{/gm)) {
    const end = jsonEnd(match.index);
    if (end < 0) continue;
    try { return JSON.parse(text.slice(match.index, end)); } catch { /* keep looking */ }
  }
  return null;
}

function expectedSimHash(root = REPO) {
  const expected = JSON.parse(readFileSync(join(root, EXPECTED_SIM_PATH), 'utf8'));
  return expected?.acceptanceCriteria?.authoritativeHashByReloadAt?.['600']
    || expected?.acceptanceCriteria?.authoritativeHash
    || null;
}

export function evaluateSimReplayOutput(output, expectedHash) {
  if (!expectedHash) return { ok: false, failure: `no expected hash could be read from ${EXPECTED_SIM_PATH}` };
  const result = extractLastJsonObject(output);
  if (!result) return { ok: false, failure: 'check:sim produced no parseable JSON result' };
  if (result.ok === false) return { ok: false, failure: `check:sim result reports failure: ${compactLine(result.error || result.message || firstErrorLine(output))}` };
  if (result.sha256 !== expectedHash) {
    return { ok: false, failure: `sha256 ${result.sha256 || '(missing)'} does not match ${EXPECTED_SIM_PATH} hash ${expectedHash}` };
  }
  return { ok: true, detail: `sha256 ${result.sha256}` };
}

export function evaluateRealBootOutput(output) {
  const match = /Game is playable\D+(\d+)\/(\d+) checks passed/.exec(String(output || ''));
  if (!match) return { ok: false, failure: 'real boot did not report a complete playable result' };
  const passed = Number(match[1]);
  const total = Number(match[2]);
  if (passed !== total) return { ok: false, failure: `real boot passed ${passed}/${total} cells` };
  if (total !== 23) return { ok: false, failure: `real boot reported ${total} cells; expected 23` };
  return { ok: true, detail: '23 playable-route cells pass' };
}

function hostileShip(entity) {
  if (!entity || entity.alive === false) return false;
  if (!['ship', 'drone'].includes(entity.type)) return false;
  return entity.team !== 0 && entity.isPlayer !== true;
}

function entityIdentityText(entity) {
  const parts = [entity?.type, entity?.name, entity?.data?.name, entity?.data?.label, entity?.data?.typeId,
    entity?.data?.defId, entity?.data?.id, entity?.data?.archetype, entity?.data?.doctrine, entity?.data?.shipId,
    entity?.data?.ai?.archetype, entity?.data?.ai?.doctrine, entity?.data?.ai?.name];
  try { parts.push(JSON.stringify(entity?.data || {})); } catch { /* circular data is not identity evidence */ }
  return parts.filter(Boolean).join(' ').toLowerCase();
}

function isIronMaw(entity) {
  const text = entityIdentityText(entity);
  return text.includes('dreadnought_boss') || text.includes('iron maw');
}

export function createSwarmObservation() {
  return {
    waveStarts: {},
    waveClears: {},
    hostileSpawnsByWave: {},
    spawnSamples: [],
    boss: null,
    firstFailureEvent: null,
  };
}

function noteWaveStart(obs, state, wave) {
  if (!Number.isInteger(wave) || obs.waveStarts[wave] != null) return;
  obs.waveStarts[wave] = round3(state.simTime);
}

function noteWaveClear(obs, state, wave, payload = {}) {
  if (!Number.isInteger(wave) || obs.waveClears[wave] != null) return;
  obs.waveClears[wave] = {
    at: round3(state.simTime),
    admitted: payload.admitted ?? null,
    requested: payload.requested ?? null,
    starved: payload.starved === true,
    completionKind: payload.completionKind || null,
  };
}

function noteBossCandidate(obs, state, entity) {
  if (obs.boss || !entity || !isIronMaw(entity)) return;
  obs.boss = {
    id: entity.id ?? null,
    name: entity.data?.name || entity.data?.label || entity.name || 'Iron Maw',
    spawnedAt: round3(state.simTime),
    engagedAt: null,
    engageKind: null,
    killedAt: null,
  };
}

export function instrumentSwarmObservation(obs) {
  return ({ state, bus }) => {
    const offs = [];
    const on = (event, fn) => offs.push(bus.on(event, fn));
    for (const entity of state.entityList || []) {
      if (state.run?.wave === 5) noteBossCandidate(obs, state, entity);
    }
    on('run:waveStarted', (p = {}) => noteWaveStart(obs, state, p.wave));
    on('run:waveCleared', (p = {}) => noteWaveClear(obs, state, p.wave, p));
    on('entity:spawned', (p = {}) => {
      const entity = p.entity || state.entities?.get?.(p.id);
      const wave = state.run?.wave;
      if (hostileShip(entity) && Number.isInteger(wave)) {
        obs.hostileSpawnsByWave[wave] = (obs.hostileSpawnsByWave[wave] || 0) + 1;
        if (obs.spawnSamples.length < 80) {
          obs.spawnSamples.push({ t: round3(state.simTime), wave, id: entity.id, type: entity.type,
            label: entity.data?.name || entity.data?.typeId || entity.data?.defId || null });
        }
      }
      if (wave === 5) noteBossCandidate(obs, state, entity);
    });
    const engage = (kind) => {
      if (!obs.boss || obs.boss.engagedAt != null) return;
      obs.boss.engagedAt = round3(state.simTime);
      obs.boss.engageKind = kind;
    };
    on('combat:fire', (p = {}) => { if (obs.boss && p.ownerId === obs.boss.id) engage('combat:fire'); });
    on('ai:telegraph', (p = {}) => { if (obs.boss && (p.entityId === obs.boss.id || p.id === obs.boss.id)) engage(`ai:telegraph:${p.kind || p.doctrineId || 'attack'}`); });
    on('ai:doctrinePhase', (p = {}) => { if (obs.boss && (p.entityId === obs.boss.id || p.id === obs.boss.id)) engage(`ai:doctrinePhase:${p.phase || p.kind || 'phase'}`); });
    const capitalBosses = new Map();
    on('capitalBoss:started', (p = {}) => {
      if (p.fightId && p.bossId != null) capitalBosses.set(p.fightId, p.bossId);
    });
    const capitalEngage = (kind) => (p = {}) => {
      const bossId = p.bossId ?? capitalBosses.get(p.fightId);
      if (obs.boss && bossId === obs.boss.id) engage(kind);
    };
    on('capitalBoss:telegraph', capitalEngage('capitalBoss:telegraph'));
    on('capitalBoss:attack', capitalEngage('capitalBoss:attack'));
    on('entity:killed', (p = {}) => {
      if (obs.boss && p.id === obs.boss.id && obs.boss.killedAt == null) obs.boss.killedAt = round3(state.simTime);
    });
    return () => {
      for (const off of offs) if (typeof off === 'function') off();
    };
  };
}

export function evaluateSwarmBotResult(metrics, obs) {
  const failures = [];
  const cleared = new Set(metrics?.roundsCleared || []);
  const missing = [1, 2, 3, 4, 5].filter((wave) => !cleared.has(wave));
  if (missing.length) failures.push(`rounds not cleared: ${missing.join(', ')} (bot ended ${metrics?.endReason || 'unknown'})`);

  for (let wave = 1; wave <= 5; wave += 1) {
    const start = obs?.waveStarts?.[wave];
    const clear = obs?.waveClears?.[wave];
    if (!cleared.has(wave)) continue;
    if (!Number.isFinite(start) || !clear || !Number.isFinite(clear.at)) {
      failures.push(`round ${wave} timing evidence is missing`);
      continue;
    }
    const duration = round3(clear.at - start);
    if (duration > ROUND_LIMIT_S) failures.push(`round ${wave} lasted ${duration}s; limit ${ROUND_LIMIT_S}s`);
    const spawns = obs?.hostileSpawnsByWave?.[wave] || 0;
    if (spawns === 0) failures.push(`round ${wave} cleared with zero hostile hull spawns; the spawn table is empty or starved`);
    if (clear.starved === true) failures.push(`round ${wave} reports starved=true (${clear.admitted ?? 0}/${clear.requested ?? '?'} admitted)`);
  }

  const stuck = (metrics?.stuckAndDeadEnds || [])[0];
  if (stuck) {
    failures.push(stuck.kind === 'enemy-unreachable'
      ? `stuck state: enemy ${stuck.id} unreachable for ${stuck.seconds}s`
      : `stuck state: ${stuck.kind} for ${stuck.seconds}s`);
  }

  const boss = obs?.boss;
  if (!boss) {
    failures.push('round-5 boss Iron Maw never spawned');
  } else {
    if (boss.engagedAt == null) {
      failures.push(`round-5 boss ${boss.name} never engaged after spawning`);
    } else {
      const engagement = round3(boss.engagedAt - boss.spawnedAt);
      if (engagement > BOSS_ENGAGE_LIMIT_S) {
        failures.push(`round-5 boss ${boss.name} engaged after ${engagement}s; limit ${BOSS_ENGAGE_LIMIT_S}s`);
      }
    }
    if (boss.killedAt == null) failures.push(`round-5 boss ${boss.name} did not die`);
  }

  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures[0]
      : `rounds 1-5 cleared; Iron Maw engaged in ${round3(obs.boss.engagedAt - obs.boss.spawnedAt)}s and died`,
  };
}

export const FIRST_HOUR_MILESTONES = Object.freeze([
  ['initialUndock', 'initial undock'],
  ['beacon', 'beacon'],
  ['heliosDock', 'Helios dock'],
  ['jobAccepted', 'first job accepted'],
  ['jobUndock', 'undock with first job'],
  ['ambushCleared', 'first-haul ambush cleared'],
  ['payout', 'payout'],
]);

export function createAdventureObservation() {
  return {
    milestones: {
      initialUndock: null,
      beacon: null,
      heliosDock: null,
      jobAccepted: null,
      jobUndock: null,
      ambushCleared: null,
      payout: null,
    },
    details: {},
    ambushEncounterIds: [],
    dockEvents: [],
    missionEvents: [],
    creditEvents: [],
  };
}

function markMilestone(obs, key, state, detail = null) {
  if (obs.milestones[key] != null) return;
  const at = round3(state.simTime);
  obs.milestones[key] = at;
  if (detail) obs.details[key] = detail;
}

function findVisibleBeacon(state) {
  const player = state.entities?.get?.(state.playerId);
  if (!player?.pos) return null;
  let best = null;
  for (const entity of state.entityList || []) {
    if (!entity || entity.alive === false || entity.type !== 'beacon' || !entity.pos) continue;
    const distance = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
    if (!best || distance < best.distance) best = { entity, distance };
  }
  return best;
}

export function updateAdventureProximity(obs, state) {
  if (obs.milestones.initialUndock == null && state.ui?.docked !== true) {
    markMilestone(obs, 'initialUndock', state, 'the new game opens in flight');
  }
  if (obs.milestones.beacon == null) {
    const beacon = findVisibleBeacon(state);
    if (beacon && beacon.distance <= 140) {
      markMilestone(obs, 'beacon', state, `within ${round3(beacon.distance)} WU of ${beacon.entity.data?.stationId || beacon.entity.data?.name || beacon.entity.data?.actorId || 'the beacon'}`);
    }
  }
}

export function instrumentAdventureObservation(obs) {
  return ({ state, bus }) => {
    const offs = [];
    const on = (event, fn) => offs.push(bus.on(event, fn));
    updateAdventureProximity(obs, state);
    on('dock:docked', (p = {}) => {
      obs.dockEvents.push({ t: round3(state.simTime), type: 'docked', stationId: p.stationId || null });
      if (p.stationId === 'station_helios') markMilestone(obs, 'heliosDock', state, p.stationId);
    });
    on('dock:undocked', (p = {}) => {
      obs.dockEvents.push({ t: round3(state.simTime), type: 'undocked', stationId: p.stationId || null });
      if (obs.milestones.initialUndock == null) markMilestone(obs, 'initialUndock', state, p.stationId || 'undock event');
      if (obs.milestones.jobAccepted != null) markMilestone(obs, 'jobUndock', state, p.stationId || 'undock event');
    });
    on('mission:accepted', (p = {}) => {
      obs.missionEvents.push({ t: round3(state.simTime), type: 'accepted', missionId: p.missionId || null, missionType: p.type || null });
      if (obs.milestones.heliosDock != null) markMilestone(obs, 'jobAccepted', state, p.missionId || p.type || 'mission accepted');
    });
    on('encounter:telegraph', (p = {}) => {
      if (p.kind !== 'first_haul_ambush') return;
      if (p.encounterId && !obs.ambushEncounterIds.includes(p.encounterId)) obs.ambushEncounterIds.push(p.encounterId);
    });
    on('encounter:resolved', (p = {}) => {
      const firstHaul = p.shape === 'first_haul_ambush' || p.kind === 'first_haul_ambush'
        || (p.encounterId && obs.ambushEncounterIds.includes(p.encounterId));
      if (!firstHaul) return;
      if (['cleared', 'blown_clear', 'defended', 'fought_through'].includes(p.outcome)) {
        markMilestone(obs, 'ambushCleared', state, `encounter ${p.encounterId || 'unknown'} outcome ${p.outcome}`);
      }
    });
    const payout = (source, amount = null) => {
      if (obs.milestones.ambushCleared == null) return;
      markMilestone(obs, 'payout', state, amount != null ? `${source} ${amount}cr` : source);
    };
    on('mission:completed', (p = {}) => {
      obs.missionEvents.push({ t: round3(state.simTime), type: 'completed', missionId: p.missionId || null, rewardCr: p.rewardCr ?? null });
      if (Number(p.rewardCr) > 0) payout(`mission completed ${p.missionId || ''}`.trim(), p.rewardCr);
    });
    on('economy:grantCredits', (p = {}) => {
      const reason = String(p.reason || '');
      if (Number(p.amount) > 0 && reason.startsWith('mission:')) {
        obs.creditEvents.push({ t: round3(state.simTime), amount: p.amount, reason });
        payout(reason, p.amount);
      }
    });
    return () => {
      for (const off of offs) if (typeof off === 'function') off();
    };
  };
}

function nextAdventureMilestone(obs) {
  for (const [key, label] of FIRST_HOUR_MILESTONES) {
    if (obs.milestones[key] == null) return { key, label };
  }
  return null;
}

function milestoneBefore(obs, key) {
  const index = FIRST_HOUR_MILESTONES.findIndex(([candidate]) => candidate === key);
  for (let i = index - 1; i >= 0; i -= 1) {
    const [candidate, label] = FIRST_HOUR_MILESTONES[i];
    if (obs.milestones[candidate] != null) return { key: candidate, label, at: obs.milestones[candidate] };
  }
  return { key: 'start', label: 'route start', at: 0 };
}

export function adventureCompletion(obs) {
  return ({ state }) => {
    updateAdventureProximity(obs, state);
    if (obs.milestones.payout != null) return 'first-hour-payout';
    if ((state.simTime || 0) >= ADVENTURE_SIM_LIMIT_S) return 'adventure-sim-time-budget';
    const next = nextAdventureMilestone(obs);
    if (!next) return 'first-hour-payout';
    const before = milestoneBefore(obs, next.key);
    if ((state.simTime || 0) - before.at > OBJECTIVE_LIMIT_S) return `objective-timeout-${next.key}`;
    return null;
  };
}

export function evaluateAdventureBotResult(metrics, obs) {
  const failures = [];
  let previous = { key: 'start', label: 'route start', at: 0 };
  for (const [key, label] of FIRST_HOUR_MILESTONES) {
    const at = obs?.milestones?.[key];
    if (!Number.isFinite(at)) {
      failures.push(`${label} did not occur (bot ended ${metrics?.endReason || 'unknown'})`);
      continue;
    }
    const delta = round3(at - previous.at);
    if (delta < 0) failures.push(`${label} happened before ${previous.label}`);
    if (delta > OBJECTIVE_LIMIT_S) failures.push(`${label} advanced ${delta}s after ${previous.label}; limit ${OBJECTIVE_LIMIT_S}s`);
    previous = { key, label, at };
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures[0] : `first-hour route reached payout in ${round3(obs.milestones.payout)}s`,
  };
}

const UI_FINDING_KEYS = Object.freeze([
  ['tangled', 'tangled type'],
  ['buried', 'buried type'],
  ['severed', 'cut-off type'],
  ['overlaps', 'overlap'],
  ['clipped', 'clipped type'],
  ['offscreen', 'offscreen type'],
  ['dead', 'empty box'],
  ['controlReachability', 'unreachable control'],
  ['bannedWords', 'banned player word'],
]);

function findingText(row) {
  if (typeof row === 'string') return row;
  if (row?.message) return row.message;
  try { return compactLine(JSON.stringify(row), 300); } catch { return String(row); }
}

export function evaluateUiBenchReport(report, requiredIds) {
  const failures = [];
  if (!report || report.schema !== 'spaceface.uiBenchBatch.v1') return { ok: false, failures: ['ui bench report is missing or has the wrong schema'], detail: 'ui bench report is missing or has the wrong schema' };
  for (const error of report.errors || []) failures.push(`ui bench harness: ${compactLine(error)}`);
  const cells = Array.isArray(report.cells) ? report.cells : [];
  for (const id of requiredIds) {
    const matching = cells.filter((cell) => cell.id === id);
    if (!matching.length) {
      failures.push(`ui bench id ${id} has no cell`);
      continue;
    }
    const cell = matching[0];
    const cellErrors = (cell.errors || []).map((error) => `${error.kind || 'error'}: ${error.message || error.url || compactLine(error)}`);
    if (cellErrors.length) failures.push(`${id}: ${cellErrors[0]}`);
    const bench = cell.report || {};
    if (bench.broken) failures.push(`${id}: NOT MOUNTABLE ${bench.broken}`);
    for (const [key] of UI_FINDING_KEYS) {
      if (!Array.isArray(bench[key])) failures.push(`${id}: ui bench did not measure ${key}`);
    }
    for (const [key, label] of UI_FINDING_KEYS) {
      const rows = bench[key] || [];
      if (rows.length) failures.push(`${id}: ${label}: ${findingText(rows[0])}`);
    }
    const walkErrors = (cell.walk?.actions || []).flatMap((row) => row.controlReachability || []);
    if (walkErrors.length) failures.push(`${id}: unreachable control: ${findingText(walkErrors[0])}`);
    if (!cell.ok && !cellErrors.length && !bench.broken) failures.push(`${id}: ui bench cell did not report ok`);
  }
  return {
    ok: failures.length === 0,
    failures,
    detail: failures.length ? failures[0] : 'no tangled, buried, cut-off or offscreen type, no empty boxes, controls reachable',
  };
}

function readGateShots(root = REPO) {
  return readFileSync(join(root, SHOTS_PATH), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function commandFailure(result, prefix) {
  if (result.timedOut) return `${prefix} timed out`;
  if (result.code !== 0) return `${prefix} exited ${result.code}: ${firstErrorLine(result.out)}`;
  return null;
}

export function createDefaultAdapters() {
  return {
    async sim(ctx) {
      const result = await runNpmScript('check:sim', [], { timeoutMs: ctx.remainingMs(), env: { ...process.env, SF_CHECK_BUDGET_SCALE: String(ctx.args.budgetScale) } });
      const failure = commandFailure(result, 'check:sim');
      if (failure) return { ok: false, detail: failure, log: result.out };
      const judged = evaluateSimReplayOutput(result.out, expectedSimHash(ctx.repoRoot));
      return { ok: judged.ok, detail: judged.ok ? judged.detail : judged.failure, log: result.out };
    },

    async srcChecks(ctx) {
      const env = { ...process.env, SF_CHECK_BUDGET_SCALE: String(ctx.args.budgetScale) };
      const syntax = await runNpmScript('check:src-syntax', [], { timeoutMs: ctx.remainingMs(), env });
      const syntaxFailure = commandFailure(syntax, 'check:src-syntax');
      if (syntaxFailure) return { ok: false, detail: syntaxFailure, log: syntax.out };
      const imports = await runNpmScript('check:src-imports', [], { timeoutMs: ctx.remainingMs(), env });
      const importFailure = commandFailure(imports, 'check:src-imports');
      const log = `${syntax.out}

--- check:src-imports ---
${imports.out}`;
      if (importFailure) return { ok: false, detail: importFailure, log };
      return { ok: true, detail: 'every src module parses and relative src imports resolve', log };
    },

    async swarm(ctx) {
      const { runBotSession } = await import('../src/testing/bots/runner.js');
      const obs = createSwarmObservation();
      const completion = ({ state, metrics }) => {
        if ((metrics.roundsCleared || []).includes(5)) return 'swarm-round-5-clear';
        if ((state.simTime || 0) >= SWARM_SIM_LIMIT_S) return 'swarm-sim-time-budget';
        const wave = state.run?.wave;
        const start = Number.isInteger(wave) ? obs.waveStarts[wave] : null;
        if (state.run?.phase === 'active' && Number.isFinite(start) && state.simTime - start > ROUND_LIMIT_S) return `round-${wave}-over-${ROUND_LIMIT_S}s`;
        if (obs.boss && obs.boss.engagedAt == null && state.simTime - obs.boss.spawnedAt > BOSS_ENGAGE_LIMIT_S) return 'boss-engagement-timeout';
        if ((metrics.stuckAndDeadEnds || []).length) return 'stuck-state';
        return null;
      };
      const metrics = await runBotSession({
        mode: 'swarm',
        persona: SWARM_PERSONA,
        seed: SWARM_SEED,
        rounds: [1, 5],
        maxTicks: ctx.args.swarmMaxTicks,
        instrumentation: instrumentSwarmObservation(obs),
        completion,
      });
      const judged = evaluateSwarmBotResult(metrics, obs);
      const artifact = { metrics, observation: obs };
      writeFileSync(join(ctx.outDir, 'swarm-bot.json'), `${JSON.stringify(artifact, null, 2)}\n`);
      return {
        ok: judged.ok,
        detail: judged.detail,
        log: `${JSON.stringify(artifact, null, 2)}\n`,
        evidence: { simSeconds: metrics.simSeconds, wallMs: metrics.wallMs, speedup: metrics.speedup, endReason: metrics.endReason },
      };
    },

    async adventure(ctx) {
      const { runBotSession } = await import('../src/testing/bots/runner.js');
      const obs = createAdventureObservation();
      const metrics = await runBotSession({
        mode: 'adventure',
        route: 'first-hour',
        persona: 'rigger:ordinary',
        seed: SWARM_SEED,
        maxTicks: ctx.args.adventureMaxTicks,
        instrumentation: instrumentAdventureObservation(obs),
        completion: adventureCompletion(obs),
      });
      const judged = evaluateAdventureBotResult(metrics, obs);
      const artifact = { metrics, observation: obs };
      writeFileSync(join(ctx.outDir, 'adventure-bot.json'), `${JSON.stringify(artifact, null, 2)}\n`);
      return {
        ok: judged.ok,
        detail: judged.detail,
        log: `${JSON.stringify(artifact, null, 2)}\n`,
        evidence: { simSeconds: metrics.simSeconds, wallMs: metrics.wallMs, speedup: metrics.speedup, endReason: metrics.endReason },
      };
    },

    async realBoot(ctx) {
      const args = [];
      if (ctx.args.webRoot) args.push(`--web-root=${ctx.args.webRoot}`);
      const result = await runLockedNodeScript('scripts/check-game-playable.mjs', args, {
        timeoutMs: ctx.remainingMs(),
        env: { ...process.env, SF_CHECK_BUDGET_SCALE: String(ctx.args.budgetScale) },
      });
      const failure = commandFailure(result, 'real boot check');
      if (failure) return { ok: false, detail: failure, log: result.out };
      const judged = evaluateRealBootOutput(result.out);
      return { ok: judged.ok, detail: judged.ok ? judged.detail : judged.failure, log: result.out };
    },

    async uiBench(ctx) {
      const ids = readGateShots(ctx.repoRoot);
      const benchOut = join(ctx.outDir, 'ui-bench');
      mkdirSync(benchOut, { recursive: true });
      const result = await runLockedNodeScript('scripts/ui-bench.mjs', [`--shot=${ids.join(',')}`, `--out=${benchOut}`], {
        timeoutMs: ctx.remainingMs(),
        env: { ...process.env, SF_CHECK_BUDGET_SCALE: String(ctx.args.budgetScale) },
      });
      let report = null;
      let reportError = null;
      try { report = JSON.parse(readFileSync(join(benchOut, 'report.json'), 'utf8')); }
      catch (error) { reportError = error.message; }
      const judged = report
        ? evaluateUiBenchReport(report, ids)
        : { ok: false, detail: `ui bench report unreadable: ${reportError}`, failures: [`ui bench report unreadable: ${reportError}`] };
      const failure = commandFailure(result, 'ui bench');
      if (failure && !judged.ok) return { ok: false, detail: `${failure}; ${judged.detail}`, log: result.out };
      if (failure) return { ok: false, detail: failure, log: result.out };
      return { ok: judged.ok, detail: judged.detail, log: result.out, evidence: { ids, reportPath: join(benchOut, 'report.json') } };
    },
  };
}

function stepDefinitions(noBoot) {
  const steps = [
    { number: '1', id: 'sim-47a', title: '47-A deterministic sim replay', adapter: 'sim' },
    { number: '2', id: 'src-checks', title: 'source syntax and imports', adapter: 'srcChecks' },
    { number: '3', id: 'swarm-bot', title: 'headless Swarm rounds 1-5', adapter: 'swarm' },
    { number: '4', id: 'adventure-bot', title: 'headless Adventure first hour', adapter: 'adventure' },
  ];
  if (!noBoot) steps.push({ number: '5', id: 'real-boot', title: 'one real game boot', adapter: 'realBoot' });
  steps.push({ number: '6', id: 'ui-bench', title: 'UI bench sweep', adapter: 'uiBench' });
  return steps;
}

function safeFilePart(value) {
  return String(value).replace(/[^a-z0-9_.-]+/gi, '-');
}

function defaultOutDir(args) {
  if (args.out) return isAbsolute(args.out) ? args.out : resolve(REPO, args.out);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return join(REPO, '.devshots', 'gate', stamp);
}

export async function runShowRouteGate(rawArgs = {}, adapters = createDefaultAdapters()) {
  const args = { ...parseGateArgs([]), ...rawArgs };
  const outDir = defaultOutDir(args);
  mkdirSync(outDir, { recursive: true });
  const budgetMs = (args.noBoot ? 6 : 15) * 60_000 * args.budgetScale;
  const startedAt = Date.now();
  const deadline = startedAt + budgetMs;
  const ctx = {
    args,
    repoRoot: REPO,
    outDir,
    deadline,
    remainingMs: () => Math.max(0, deadline - Date.now()),
  };
  const rows = [];
  const lines = [];
  const emit = (line) => {
    lines.push(line);
    if (!args.silent) console.log(line);
  };
  emit(`# show-route gate`);
  emit(`mode: ${args.noBoot ? 'no-boot' : 'full'}; budget ${Math.round(budgetMs / 60000)}m x${args.budgetScale}; output ${outDir}`);

  let stopped = false;
  for (const step of stepDefinitions(args.noBoot)) {
    if (stopped) break;
    if (ctx.remainingMs() <= 0) {
      const detail = `gate time budget (${Math.round(budgetMs / 60000)}m) already spent`;
      rows.push({ ...step, ok: false, detail, durationMs: 0 });
      emit(`FAIL ${step.number} ${step.id} 0.0s — ${detail}`);
      break;
    }
    const t0 = Date.now();
    let result;
    try {
      result = await adapters[step.adapter](ctx);
    } catch (error) {
      result = { ok: false, detail: error?.stack || error?.message || String(error), log: error?.stack || '' };
    }
    const durationMs = Date.now() - t0;
    const seconds = (durationMs / 1000).toFixed(1);
    const detail = compactLine(result.detail || (result.ok ? 'pass' : 'failed'), 500);
    const row = { ...step, ok: result.ok === true, detail, durationMs, evidence: result.evidence || null };
    rows.push(row);
    if (typeof result.log === 'string' && result.log) {
      const logName = `${step.number}-${safeFilePart(step.id)}.log`;
      writeFileSync(join(outDir, logName), result.log);
      row.log = logName;
    }
    emit(`${row.ok ? 'PASS' : 'FAIL'} ${step.number} ${step.id} ${seconds}s — ${detail}`);
    if (!row.ok) stopped = true;
  }

  const ok = rows.length > 0 && rows.every((row) => row.ok) && !stopped;
  const finalLine = ok ? 'GATE PASS' : 'GATE FAIL — stopped at first red step';
  emit(finalLine);
  const summary = {
    schema: GATE_SCHEMA,
    ok,
    mode: args.noBoot ? 'no-boot' : 'full',
    startedAt: new Date(startedAt).toISOString(),
    durationMs: Date.now() - startedAt,
    budgetMs,
    steps: rows,
    finalLine,
  };
  writeFileSync(join(outDir, 'result.json'), `${JSON.stringify(summary, null, 2)}\n`);
  const summaryPath = join(outDir, 'summary.md');
  writeFileSync(summaryPath, `${lines.join('\n')}\n`);
  return { ok, exitCode: ok ? 0 : 1, outDir, summaryPath, steps: rows, finalLine, durationMs: summary.durationMs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseGateArgs(process.argv.slice(2));
    if (args.help) {
      console.log(usage());
    } else {
      const result = await runShowRouteGate(args);
      process.exitCode = result.exitCode;
    }
  } catch (error) {
    console.error(`gate:show: ${error.message}`);
    process.exitCode = 2;
  }
}
