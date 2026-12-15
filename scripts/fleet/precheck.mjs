#!/usr/bin/env node
// GATE-3F precheck: builders catch what the landing gate refuses, before they report done.
//
//   node scripts/fleet/precheck.mjs [--commit=<sha>] [--wait-min=N]
//
// A thin wrapper over the landing gate's own first stages: it runs
// `gate.mjs --until=products` on the committed HEAD — the gate exports that commit to a
// clean tree (never the shared working tree) and runs Generated products, Architecture
// and Source reachability there, so every generated product is checked and none is
// skipped. Output stays short: PASS/FAIL per check, one line per product from the
// gate's products log, and the fix line. Exit code is non-zero on any failure.
//
// Concurrent prechecks wait their turn on the release build lock (default up to 20
// minutes, --wait-min=N). If the run we waited for was for the same commit and passed
// its products stage, its verdict is reused instead of exporting again. Each gate run
// keeps its logs in its own .devshots/fleet/gate-runs/<short-sha>-<pid>/ directory and
// precheck reads only that directory for its own run.
//
// --commit is still accepted for the fleet prompt that GATE-3D added, but the gate only
// ever checks HEAD, so a --commit naming any other commit fails here instead of silently
// checking the wrong tree.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GATE_TIMEOUT_MS = 600_000;
const DEFAULT_WAIT_MIN = 20;
const POLL_MS = 5_000;
const MINUTE_MS = 60_000;

function git(root, ...args) {
  const result = spawnSync('git', args, { cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20 });
  if (result.error) throw result.error;
  return result.status === 0 ? result.stdout : null;
}

function resolveCommit(root, ref) {
  const sha = git(root, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`)?.trim();
  if (!sha) throw new Error(`cannot resolve commit ${ref}`);
  return sha;
}

function sleepSync(ms) {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function readLockOwner(ownerPath) {
  try {
    const owner = JSON.parse(readFileSync(ownerPath, 'utf8'));
    return Number.isSafeInteger(owner?.pid) && owner.pid > 0 && typeof owner?.token === 'string' ? owner : null;
  } catch {
    return null;
  }
}

export function fixFor(failLine, productsLog = '') {
  const detail = failLine?.[2] || '';
  if (/exceeded (?:the available|its) time limit/.test(detail)) {
    return 'the machine was busy: rerun precheck';
  }
  if (/already active|still active|still initializing|waiting for gate/.test(detail)) {
    return 'wait for the running gate to finish, or retry with: node scripts/fleet/precheck.mjs --wait-min=N';
  }
  if (/Architecture:/.test(detail)) {
    if (/check-arch FAIL/.test(productsLog)) {
      return 'fix the ratchet growth, then lower baselines with: node scripts/engine/check-arch.mjs --tighten';
    }
    return 'fix the Architecture failure in the products log, then rerun precheck';
  }
  if (/Source reachability:/.test(detail)) {
    return 'remove the unreachable module or restore its importer, then commit again';
  }
  return 'regenerate the stale products in a clean tree (npm run generate), then commit the regenerated products';
}

// Wait while another live gate/precheck holds the release build lock. A dead owner or an
// aged lock with no readable owner is left for the gate's own stale-lock takeover rule.
function waitForGateLock(root, { waitMin, say }) {
  const lockDir = join(root, 'build', 'web.__build.lock');
  const ownerPath = join(lockDir, 'owner.json');
  const waitMs = Math.max(0, waitMin * MINUTE_MS);
  const deadline = Date.now() + waitMs;
  const waited = [];
  let currentPid = null;
  let waitStartedAt = 0;
  let nextLineAt = 0;
  for (;;) {
    let lockInfo;
    try {
      lockInfo = statSync(lockDir);
    } catch (error) {
      if (error?.code === 'ENOENT') return { waited, timedOut: null };
      throw error;
    }
    const owner = readLockOwner(ownerPath);
    if (!owner) {
      const age = Date.now() - lockInfo.mtimeMs;
      if (age >= 30_000) return { waited, timedOut: null };
      if (waitMs <= 0 || Date.now() >= deadline) return { waited, timedOut: null };
      sleepSync(Math.max(1, Math.min(POLL_MS, deadline - Date.now(), 30_000 - age)));
      continue;
    }
    if (!processIsAlive(owner.pid)) return { waited, timedOut: null };
    const now = Date.now();
    if (now >= deadline) return { waited, timedOut: { pid: owner.pid } };
    if (owner.pid !== currentPid) {
      currentPid = owner.pid;
      waitStartedAt = now;
      nextLineAt = waitStartedAt + MINUTE_MS;
      waited.push(owner.pid);
      say(`waiting for gate run pid ${owner.pid}`);
    } else if (now >= nextLineAt) {
      const minutes = Math.max(1, Math.round((now - waitStartedAt) / MINUTE_MS));
      say(`still waiting for gate run pid ${owner.pid} (${minutes}m)`);
      nextLineAt = waitStartedAt + (minutes + 1) * MINUTE_MS;
    }
    const sleepUntil = Math.min(now + POLL_MS, nextLineAt, deadline);
    sleepSync(Math.max(1, Math.min(deadline - now, sleepUntil - now)));
  }
}

function reuseFromWaitedRun({ root, commit, waited }) {
  const short = commit.slice(0, 12);
  for (let index = waited.length - 1; index >= 0; index--) {
    const pid = waited[index];
    const runId = `${short}-${pid}`;
    const runDir = join(root, '.devshots', 'fleet', 'gate-runs', runId);
    const recordPath = join(runDir, 'run.json');
    // The gate releases the build lock just before it writes its final run record.
    let run = null;
    const recordDeadline = Date.now() + 5_000;
    while (run === null) {
      if (existsSync(recordPath)) {
        try {
          run = JSON.parse(readFileSync(recordPath, 'utf8'));
          break;
        } catch {
          // still being written; retry
        }
      }
      if (!existsSync(runDir) || !processIsAlive(pid) || Date.now() >= recordDeadline) break;
      sleepSync(50);
    }
    if (!run) continue;
    if (run?.schema !== 'spaceface.gateRun.v1' || run.commit !== commit || run.pid !== pid) continue;
    if (run.productsPassed !== true || run.stages?.products !== 'passed') continue;
    const productLines = [];
    const logPath = join(runDir, 'products.log');
    if (existsSync(logPath)) {
      for (const line of readFileSync(logPath, 'utf8').split(/\r?\n/)) {
        if (line.startsWith('[generated]')) productLines.push(line);
      }
    }
    return { pid, runId, productLines };
  }
  return null;
}

export function runPrecheck({ root = ROOT, commit: ref, waitMin = DEFAULT_WAIT_MIN, stream = false } = {}) {
  const lines = [];
  const say = (line) => {
    lines.push(line);
    if (stream) console.log(line);
  };
  if (!Number.isFinite(waitMin) || waitMin < 0) throw new Error('--wait-min must be a non-negative number');
  const head = resolveCommit(root, 'HEAD');
  const wanted = ref ? resolveCommit(root, ref) : head;
  if (wanted !== head) {
    say(`[precheck] commit ${head}`);
    say(`[precheck] FAIL requested ${wanted} is not HEAD ${head}; the gate checks HEAD only`);
    say('  Fix: commit your work first, then run: node scripts/fleet/precheck.mjs --commit=$(git rev-parse HEAD)');
    say(`[precheck] FAIL ${head}`);
    return {
      ok: false, commit: head, requested: wanted,
      steps: [{ label: 'resolve', ok: false }, { label: 'products', ok: false }],
      failures: 2,
      lines,
    };
  }
  const commit = head;
  say(`[precheck] commit ${commit}`);
  const { waited, timedOut } = waitForGateLock(root, { waitMin, say });
  if (timedOut) {
    say(`FAIL export: release build still active in pid ${timedOut.pid} after waiting ${waitMin} min`);
    say(`  Fix: ${fixFor({ 2: `still active in pid ${timedOut.pid}` })}`);
    say(`[precheck] FAIL ${commit}`);
    return {
      ok: false, commit, requested: wanted,
      steps: [{ label: 'resolve', ok: false }, { label: 'products', ok: false }],
      failures: 2,
      lines,
    };
  }
  if (waited.length) {
    const reused = reuseFromWaitedRun({ root, commit, waited });
    if (reused) {
      say(`[precheck] reusing passing products verdict from gate run ${reused.runId} (same commit)`);
      const steps = [{ label: 'resolve', ok: true }, { label: 'products', ok: true }];
      say('PASS resolve');
      say('PASS products');
      for (const line of reused.productLines) say(line);
      say(`[precheck] PASS ${commit}`);
      return { ok: true, commit, requested: wanted, steps, failures: 0, lines, reused: true };
    }
  }
  const gateTimeoutMs = GATE_TIMEOUT_MS + Math.max(0, waitMin) * MINUTE_MS;
  const result = spawnSync(process.execPath,
    [join(root, 'scripts/fleet/gate.mjs'), '--until=products', `--wait-min=${waitMin}`], {
      cwd: root, windowsHide: true, encoding: 'utf8', maxBuffer: 32 << 20, timeout: gateTimeoutMs,
    });
  const gateOutput = `${result.stdout || ''}${result.stderr || ''}`;
  if (result.error) say(`[precheck] gate could not run: ${result.error.message}`);
  for (const line of gateOutput.split(/\r?\n/)) {
    if (/^(?:still )?waiting for gate run pid \d+/.test(line) && !lines.includes(line)) say(line);
  }
  const failLine = gateOutput.match(/^FAIL ([^:\s]+): (.*)$/m);
  if (failLine && failLine[1] !== 'resolve' && failLine[1] !== 'products') {
    say(`FAIL ${failLine[1]}: ${failLine[2]}`);
  }
  const steps = [];
  for (const stage of ['resolve', 'products']) {
    const passed = new RegExp(`^PASS ${stage} `, 'm').test(gateOutput);
    const failed = failLine?.[1] === stage;
    const ok = passed && !failed;
    steps.push({ label: stage, ok });
    say(ok ? `PASS ${stage}` : `FAIL ${stage}${failed ? '' : ' (not reached)'}`);
  }
  // Every gate run keeps its logs in its own run directory; read only the directory of
  // the gate process this precheck spawned, never another run's log.
  const runMatch = /^GATE RUN ([a-f0-9]{7,64}-\d+)\r?$/m.exec(gateOutput);
  // The gate resolves HEAD after the lock wait, so report what it actually checked: the
  // full sha from its export line, or the 12-character prefix in its run id.
  const exportMatch = /^PASS export [\d.]+s ([a-f0-9]{7,64})\r?$/m.exec(gateOutput);
  const checked = exportMatch?.[1] || (runMatch ? runMatch[1].replace(/-\d+$/, '') : commit);
  const runId = runMatch?.[1] || (Number.isSafeInteger(result.pid) ? `${commit.slice(0, 12)}-${result.pid}` : null);
  const logPath = runId ? join(root, '.devshots', 'fleet', 'gate-runs', runId, 'products.log') : null;
  let productsLog = '';
  if (logPath && existsSync(logPath)) {
    productsLog = readFileSync(logPath, 'utf8');
    for (const line of productsLog.split(/\r?\n/)) {
      if (line.startsWith('[generated]')) say(line);
    }
  }
  const failures = steps.filter(step => !step.ok).length;
  const ok = result.status === 0 && !result.error && failures === 0;
  if (!ok) say(`  Fix: ${fixFor(failLine, productsLog)}`);
  const sameCommit = checked === commit
    || (checked.length < commit.length && commit.startsWith(checked))
    || (commit.length < checked.length && checked.startsWith(commit));
  if (!sameCommit) {
    const ancestor = git(root, 'merge-base', '--is-ancestor', commit, checked) !== null;
    say(ancestor
      ? `checked HEAD ${checked}, which is newer than the requested ${commit}`
      : `checked HEAD ${checked}, which differs from the requested ${commit}`);
  }
  say(ok ? `[precheck] PASS ${checked}` : `[precheck] FAIL ${checked}`);
  return { ok, commit: checked, requested: wanted, checked, steps, failures, lines, gateOutput };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const commitArgs = args.filter(arg => arg.startsWith('--commit='));
  const waitArgs = args.filter(arg => arg.startsWith('--wait-min='));
  const rest = args.filter(arg => !arg.startsWith('--commit=') && !arg.startsWith('--wait-min='));
  const waitValue = waitArgs.length === 1 ? waitArgs[0].slice('--wait-min='.length) : '';
  const waitMin = waitArgs.length === 1 && /^\d+(?:\.\d+)?$/.test(waitValue) ? Number(waitValue) : null;
  if (commitArgs.length > 1 || (commitArgs.length && !commitArgs[0].slice('--commit='.length))
      || waitArgs.length > 1 || (waitArgs.length && waitMin === null) || rest.length) {
    console.error('Usage: node scripts/fleet/precheck.mjs [--commit=<sha>] [--wait-min=N]');
    process.exitCode = 2;
  } else {
    try {
      const result = runPrecheck({
        ...(commitArgs.length ? { commit: commitArgs[0].slice('--commit='.length) } : {}),
        ...(waitArgs.length ? { waitMin } : {}),
        stream: true,
      });
      process.exitCode = result.ok ? 0 : 1;
    } catch (error) {
      console.error(`[precheck] FAIL ${error.message}`);
      process.exitCode = 1;
    }
  }
}
