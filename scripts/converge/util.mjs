// CX-080 — small shared helpers: child processes with bounded output, numeric rounding, ids.
// No new dependencies.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONVERGE_DIR = join(ROOT, '.devshots', 'converge');

export function readJson(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; }
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function readText(path, fallback = '') {
  try { return readFileSync(path, 'utf8'); } catch { return fallback; }
}

export function round(value, places = 3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
}

export function median(values) {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid] : (xs[mid - 1] + xs[mid]) / 2;
}

export function percentile(values, p) {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return null;
  const i = Math.min(xs.length - 1, Math.max(0, Math.ceil(p * xs.length) - 1));
  return xs[i];
}

export function slug(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function stamp(now = new Date()) {
  return now.toISOString().replace(/[:.]/g, '-');
}

// The argv of a package.json script that starts with `node`, so the scoreboard runs exactly the
// command the gate runs without paying npm's process overhead on every step.
export function nodeScriptArgv(scriptName) {
  const pkg = readJson(join(ROOT, 'package.json'), {});
  const command = pkg.scripts && pkg.scripts[scriptName];
  if (!command) throw new Error(`package.json has no script "${scriptName}"`);
  const tokens = command.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  if (tokens[0] !== 'node') return null;
  return tokens.slice(1).map((t) => t.replace(/^["']|["']$/g, ''));
}

const OUTPUT_CAP = 400_000;

export function runChild({ command, args = [], cwd = ROOT, timeoutMs = 600_000, env = {}, logPath = null }) {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let out = '';
    let err = '';
    let timedOut = false;
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let forceTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* already gone */ }
      // A child that ignores the polite signal must not hold the scoreboard open. On Windows,
      // kill the whole tree; elsewhere SIGKILL the child itself (the same process, no tree).
      forceTimer = setTimeout(() => {
        try {
          if (process.platform === 'win32' && child.pid) {
            spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
          } else {
            child.kill('SIGKILL');
          }
        } catch { /* already gone */ }
      }, 5_000);
    }, Math.max(1_000, timeoutMs));
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
      if (out.length > OUTPUT_CAP) out = out.slice(-OUTPUT_CAP);
    });
    child.stderr.on('data', (chunk) => {
      err += chunk.toString();
      if (err.length > OUTPUT_CAP) err = err.slice(-OUTPUT_CAP);
    });
    child.on('error', (error) => {
      err += `\n[converge] spawn failed: ${error.message}`;
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (forceTimer) clearTimeout(forceTimer);
      const row = { ok: code === 0 && !timedOut, code, signal, timedOut, wallMs: Date.now() - started, out, err, logPath };
      if (logPath) {
        try {
          mkdirSync(dirname(logPath), { recursive: true });
          writeFileSync(logPath, `$ ${command} ${args.join(' ')}\n\n[stdout]\n${out}\n\n[stderr]\n${err}\n`);
        } catch { /* evidence only */ }
      }
      resolvePromise(row);
    });
  });
}

export function lastMeaningfulLine(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
}

export function exists(path) {
  return existsSync(path);
}

function gitText(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true }).trim();
  } catch {
    return '';
  }
}

export function gitCommit() {
  return gitText(['rev-parse', '--short=10', 'HEAD']) || 'unknown';
}

export function gitDirtyCount() {
  try {
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
    return String(status).split(/\r?\n/).filter(Boolean).length;
  } catch {
    return null;
  }
}

export function gitCommitsSince(commit) {
  if (!/^[0-9a-f]{7,40}$/.test(String(commit || ''))) return null;
  const n = Number.parseInt(gitText(['rev-list', '--count', `${commit}..HEAD`]), 10);
  return Number.isFinite(n) ? n : null;
}
