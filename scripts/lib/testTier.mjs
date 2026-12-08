// Shared implementation for scripts/test-tier.mjs.
//
// A tier file is a plain line list: `#` comments, blank lines, test paths, npm commands and
// node commands. The runner validates every entry before running anything so a moved test or
// a renamed npm script fails as drift instead of silently shrinking coverage.

import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const TIER_NAMES = Object.freeze(['fast', 'route', 'reference']);
export const DEFAULT_TIMEOUT_MS = 120_000;
const OUTPUT_TAIL_BYTES = 16 * 1024;
const FAILURE_TAIL_LINES = 40;
const WINDOWS_CLEANUP_TIMEOUT_MS = 15_000;
const windows = process.platform === 'win32';
// Every tier child loads the same vendored patched three the game ships (INVARIANTS I15):
// scripts/test-kit registers the bare-`three` resolve hook. NODE_OPTIONS carries it so tests
// that spawn their own node get the hook too, not just the direct child.
const THREE_RESOLVE_REGISTER_URL = new URL('../test-kit/register.mjs', import.meta.url).href;
// Detached cmd.exe loses its pipe handles when it starts an external command. Keep
// the detached process-group root in Node and let its hidden shell inherit the pipes.
const WINDOWS_SHELL_RELAY = `
  const { spawn } = require('node:child_process');
  const shell = spawn(process.argv[1], { shell: true, windowsHide: true, stdio: 'inherit' });
  shell.once('error', error => { console.error(error); process.exitCode = 1; });
  shell.once('close', code => { process.exitCode ??= code ?? 1; });
`;

export function parseTierText(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((raw) => raw.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const quoted = /^(['"])(.*)\1$/.exec(line);
      return quoted ? quoted[2] : line;
    });
}

export function readTierFile(root, tier) {
  const file = resolve(root, 'test/tiers', `${tier}.txt`);
  if (!existsSync(file)) throw new Error(`missing tier file: ${file}`);
  return { file, entries: parseTierText(readFileSync(file, 'utf8')) };
}

export function packageScripts(root) {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  return pkg.scripts || {};
}

function splitCommand(line) {
  return line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
}

function isTestPath(value) {
  return /\.(?:test|spec)\.[cm]?js$/i.test(value) && !/\s/.test(value);
}

function isBarePath(value) {
  return !/^[a-z]+:\/\//i.test(value) && !/\s/.test(value) && /[/\\.]/.test(value);
}

/**
 * Turn one manifest line into an executable entry. Throws when the line has no valid shape;
 * callers collect the error as tier drift.
 */
export function classifyEntry(line, { root = process.cwd(), scripts = packageScripts(root) } = {}) {
  if (line.startsWith('npm run ')) {
    const name = line.slice('npm run '.length).trim().split(/\s+/).find((w) => !w.startsWith('-'));
    if (!name || !scripts[name]) throw new Error(`unknown npm script in tier: ${name}`);
    return { line, kind: 'npm', command: line, script: name };
  }
  if (line.startsWith('npm ')) {
    return { line, kind: 'npm', command: line, script: null };
  }
  if (line.startsWith('node ')) {
    const tokens = splitCommand(line);
    if (tokens[1] === '--test' || tokens[1].startsWith('--test')) {
      const testPaths = tokens.slice(2).filter((token) => !token.startsWith('--') && !token.includes('='));
      if (!testPaths.length) throw new Error(`node --test entry names no test file: ${line}`);
      for (const testPath of testPaths) {
        if (!existsSync(resolve(root, testPath))) throw new Error(`missing test file in tier: ${testPath}`);
      }
      return { line, kind: 'node-test', command: line };
    }
    const script = tokens[1];
    if (script && !script.startsWith('-') && !existsSync(resolve(root, script))) {
      throw new Error(`missing node script in tier: ${script}`);
    }
    return { line, kind: 'node', command: line };
  }
  if (isTestPath(line)) {
    if (!existsSync(resolve(root, line))) throw new Error(`missing test file in tier: ${line}`);
    return { line, kind: 'test', command: `node --test ${line}`, path: line };
  }
  if (isBarePath(line)) {
    if (!existsSync(resolve(root, line))) throw new Error(`missing file in tier: ${line}`);
    return { line, kind: 'node', command: `node ${line}`, path: line };
  }
  throw new Error(`unrecognised tier entry: ${line}`);
}

export function shardEntries(entries, index, count) {
  const n = Number(count);
  const i = Number(index);
  if (!Number.isInteger(n) || n < 1) throw new Error('--shard count must be a positive integer');
  if (!Number.isInteger(i) || i < 1 || i > n) throw new Error('--shard index must be 1..N');
  if (n === 1) return entries.slice();
  return entries.filter((_, position) => position % n === i - 1);
}

function parseShard(value) {
  if (value == null) return null;
  const match = /^(\d+)\/(\d+)$/.exec(String(value));
  if (!match) throw new Error('--shard must look like i/N (1-based)');
  return { index: Number(match[1]), count: Number(match[2]) };
}

export function parseRunnerArgs(argv) {
  const options = { tier: null, shard: null, json: false, timeoutMs: DEFAULT_TIMEOUT_MS, list: false, failFast: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--list') options.list = true;
    else if (arg === '--fail-fast') options.failFast = true;
    else if (arg === '--shard') options.shard = parseShard(argv[++i]);
    else if (arg.startsWith('--shard=')) options.shard = parseShard(arg.slice('--shard='.length));
    else if (arg === '--timeout') options.timeoutMs = readTimeout(argv[++i]);
    else if (arg.startsWith('--timeout=')) options.timeoutMs = readTimeout(arg.slice('--timeout='.length));
    else if (arg.startsWith('-')) throw new Error(`unknown option: ${arg}`);
    else if (!options.tier) options.tier = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (!options.tier) throw new Error('usage: node scripts/test-tier.mjs <fast|route|reference|all> [--shard=i/N] [--json] [--timeout=seconds]');
  if (options.tier !== 'all' && !TIER_NAMES.includes(options.tier)) {
    throw new Error(`unknown tier: ${options.tier} (expected fast, route, reference or all)`);
  }
  return options;
}

function readTimeout(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('--timeout must be a positive number of seconds');
  return Math.round(seconds * 1000);
}

async function stopWindowsChild(child, closed) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    throw new Error('the entry exited before tree termination could be confirmed');
  }
  const taskkill = resolve(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  await new Promise((resolveKill, reject) => {
    execFile(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true, timeout: WINDOWS_CLEANUP_TIMEOUT_MS,
    }, (error) => {
      if (error) reject(error);
      else resolveKill();
    });
  });
  let timer;
  try {
    return await Promise.race([
      closed,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('the entry did not close after taskkill')), WINDOWS_CLEANUP_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function createOutputTail() {
  const buffer = Buffer.allocUnsafe(OUTPUT_TAIL_BYTES);
  let size = 0;
  let cursor = 0;

  return {
    append(chunk) {
      if (chunk.length >= buffer.length) {
        chunk.copy(buffer, 0, chunk.length - buffer.length);
        size = buffer.length;
        cursor = 0;
        return;
      }
      const first = Math.min(chunk.length, buffer.length - cursor);
      chunk.copy(buffer, cursor, 0, first);
      if (first < chunk.length) chunk.copy(buffer, 0, first);
      cursor = (cursor + chunk.length) % buffer.length;
      size = Math.min(size + chunk.length, buffer.length);
    },
    read() {
      // Decode once so pipe boundaries cannot split UTF-8 characters in the retained tail.
      if (size < buffer.length || cursor === 0) return buffer.toString('utf8', 0, size);
      return Buffer.concat([buffer.subarray(cursor), buffer.subarray(0, cursor)], size).toString('utf8');
    },
  };
}

async function runChild(command, { cwd, timeoutMs, cancellation }) {
  const started = Date.now();
  // Extend, never overwrite, an inherited NODE_OPTIONS (hooks chain).
  const env = {
    ...process.env,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${THREE_RESOLVE_REGISTER_URL}`.trim(),
  };
  const options = { cwd, windowsHide: true, env };
  // Keep Windows console signals on the runner so its detached entry can be terminated as a tree.
  const child = windows
    ? spawn(process.execPath, ['--input-type=commonjs', '-e', WINDOWS_SHELL_RELAY, '--', command], { ...options, detached: true })
    : spawn(command, { ...options, shell: true });
  const stdout = createOutputTail();
  const stderr = createOutputTail();
  child.stdout?.on('data', (chunk) => stdout.append(chunk));
  child.stderr?.on('data', (chunk) => stderr.append(chunk));
  child.on('error', (error) => stderr.append(Buffer.from(String(error.stack || error))));
  const closed = new Promise((resolveClose) => {
    child.once('close', (code, signal) => resolveClose({ code, signal }));
  });
  let timer;
  let cancel;
  const stopRequested = new Promise((resolveStop) => {
    timer = setTimeout(() => resolveStop({ timedOut: true }), timeoutMs);
    cancel = () => resolveStop({ interruptedBy: cancellation.reason });
    cancellation.addEventListener('abort', cancel, { once: true });
    if (cancellation.aborted) cancel();
  });
  const outcome = await Promise.race([closed, stopRequested]);
  clearTimeout(timer);
  cancellation.removeEventListener('abort', cancel);

  let exit = outcome;
  let cleanupError;
  if (outcome.timedOut || outcome.interruptedBy) {
    try {
      if (windows) {
        exit = await stopWindowsChild(child, closed);
      } else {
        child.kill('SIGKILL');
        exit = await closed;
      }
    } catch (error) {
      exit = { code: child.exitCode, signal: child.signalCode };
      cleanupError = `could not confirm cleanup for entry PID ${child.pid}: ${error.message.trim()}`;
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
    }
  }
  return {
    ...exit, timedOut: Boolean(outcome.timedOut), durationMs: Date.now() - started,
    stdout: stdout.read(), stderr: stderr.read(),
    ...(cancellation.aborted ? { interruptedBy: cancellation.reason } : {}),
    ...(cleanupError ? { cleanupError } : {}),
  };
}

export async function runEntries(entries, {
  root = process.cwd(), timeoutMs = DEFAULT_TIMEOUT_MS, json = false, failFast = false,
  log = (line) => process.stderr.write(`${line}\n`),
} = {}) {
  const results = [];
  const cancellation = new AbortController();
  const signals = windows ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : [];
  const interrupt = (signal) => cancellation.abort(signal);
  for (const signal of signals) process.on(signal, interrupt);
  try {
    for (const entry of entries) {
      const command = entry.command;
      if (!json) log(`\n$ ${command}`);
      else log(`run ${command}`);
      const run = await runChild(command, { cwd: root, timeoutMs, cancellation: cancellation.signal });
      const ok = !run.timedOut && !run.interruptedBy && !run.cleanupError && run.code === 0;
      results.push({ ...entry, ...run, ok });
      if (!json) {
        log(`${ok ? 'PASS' : 'FAIL'}  ${(run.durationMs / 1000).toFixed(1)}s  ${command}`);
        if (!ok) printFailureTail(log, run);
      }
      if (run.interruptedBy || run.cleanupError || (!ok && failFast)) break;
    }
    return results;
  } finally {
    for (const signal of signals) process.off(signal, interrupt);
  }
}

function printFailureTail(log, run) {
  const stdout = run.stdout?.trim();
  const stderr = run.stderr?.trim();
  if (!stdout && !stderr) return;
  const outLines = stdout ? stdout.split(/\r?\n/) : [];
  const errLines = stderr ? stderr.split(/\r?\n/) : [];
  const streamShare = FAILURE_TAIL_LINES / 2;
  const outBudget = FAILURE_TAIL_LINES - Math.min(streamShare, errLines.length);
  const errBudget = FAILURE_TAIL_LINES - Math.min(streamShare, outLines.length);
  log('  --- failure tail ---');
  for (const line of outLines.slice(-outBudget)) log(`  ${line}`);
  for (const line of errLines.slice(-errBudget)) log(`  ${line}`);
  log('  --- end failure tail ---');
}

export function summarize(results) {
  const failures = results.filter((result) => !result.ok);
  return {
    schema: 'spaceface.testTierResult.v1',
    ok: failures.length === 0,
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    durationMs: results.reduce((sum, result) => sum + result.durationMs, 0),
    failures: failures.map((result) => ({
      line: result.line, command: result.command, timedOut: result.timedOut,
      code: result.code, signal: result.signal, durationMs: result.durationMs,
      ...(result.interruptedBy ? { interruptedBy: result.interruptedBy } : {}),
      ...(result.cleanupError ? { cleanupError: result.cleanupError } : {}),
    })),
  };
}

export function formatSummary(summary, { tier = null, shard = null } = {}) {
  const scope = [tier, shard ? `shard ${shard.index}/${shard.count}` : null].filter(Boolean).join(' ');
  const lines = [
    '',
    `test tier${scope ? ` (${scope})` : ''}`,
    `  ${summary.passed}/${summary.total} passed in ${(summary.durationMs / 1000).toFixed(1)}s`,
  ];
  if (summary.failed) {
    lines.push(`  ${summary.failed} failed:`);
    for (const failure of summary.failures) {
      const status = failure.timedOut ? 'timeout' : failure.interruptedBy || `exit ${failure.code}`;
      lines.push(`    - ${failure.command} (${status})`);
      if (failure.cleanupError) lines.push(`      ${failure.cleanupError}`);
    }
  }
  return lines.join('\n');
}
