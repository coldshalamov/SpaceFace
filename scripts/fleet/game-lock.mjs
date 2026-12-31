#!/usr/bin/env node
// One game at a time on this machine (owner, 2026-11-11: the laptop crashed twice under several
// simultaneous game/browser boots). Anything that starts the game, a browser or Electron —
// check:playable, player-truth, probes, ui-bench, the gate — runs under this lock:
//
//   node scripts/fleet/game-lock.mjs run -- <command> [args...]   (waits for the lock, runs, releases)
//   node scripts/fleet/game-lock.mjs status
//
// The lock records the holder's pid and start time. A live holder keeps ownership for the
// full command, including long capture batches. Windows jobs also protect a dead holder's
// descendants until their termination completes.
//
// Waiters are served first come, first served (lead 2026-11-13: with a dozen agents queued the old
// free-for-all left one run waiting 50+ minutes and timed others out). Each waiter drops a ticket
// in .devshots/fleet/game-queue/; only the oldest live ticket may take a free lock. Tickets of dead
// processes are ignored and swept.

import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { basename, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { GAME_LOCK_DIR as DIR, GAME_LOCK_PATH as LOCK, GAME_LOCK_OWNER_ENV as OWNER_ENV,
  inheritedOwnerHoldsLock, readClaim, readLock, samePath, stale } from '../lib/gameLockOwnership.mjs';
import {
  catalogueCommitLimitMiB, isHeadlessCommand, isPlainNodeSource, isQuickSimPackage, isSimulationCommand, isSourceCheck,
  sourceProbeLimitMiB, takeHeadlessSlot,
} from '../lib/headlessSlots.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const QUEUE = join(DIR, 'game-queue');
const SCRATCH_ENV = 'SPACEFACE_GAME_LOCK_SCRATCH';
const SCRATCH_RETRY_PREFIX = 'game-scratch-retry-';
const windows = process.platform === 'win32';
const SYSTEM32 = join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const WINDOWS_HOST = join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const WINDOWS_ARGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
  '-File', fileURLToPath(new URL('./game-lock-win.ps1', import.meta.url))];
const WINDOWS_ENV = 'SPACEFACE_GAME_LOCK_WINDOWS';
const WAIT_MAX_MIN = 240;
// A builder that sits in the game queue builds nothing: on 23 Dec four lanes spent the night there. After
// this long a run gives up and its lane finishes without the picture; the batch verifier looks instead.
// The verifier's own runs and the two measuring lanes set SF_GAME_WAIT_MIN (or carry their folder's name).
const GAME_WAIT_MIN = Number(process.env.SF_GAME_WAIT_MIN) || 30;
// The owner playing the game outranks any test: a launch waits while his window is focused
// (scripts/lib/playerPresence.cjs), up to this many minutes, then goes ahead.
const OWNER_PLAY_WAIT_MAX_MIN = Number.isFinite(Number(process.env.SPACEFACE_OWNER_PLAY_WAIT_MAX_MIN))
  ? Math.max(0, Number(process.env.SPACEFACE_OWNER_PLAY_WAIT_MAX_MIN)) : 30;
const { isPlayerPlaying, readPresence } = createRequire(import.meta.url)('../lib/playerPresence.cjs');
async function yieldToPlayer() {
  const started = Date.now();
  let noted = 0;
  while (OWNER_PLAY_WAIT_MAX_MIN > 0 && isPlayerPlaying(readPresence())) {
    if (Date.now() - started > OWNER_PLAY_WAIT_MAX_MIN * 60_000) {
      console.error(`[game-lock] the owner has been playing for ${OWNER_PLAY_WAIT_MAX_MIN} min; starting anyway.`);
      return;
    }
    if (Date.now() - noted > 60_000) {
      noted = Date.now();
      console.error('[game-lock] the owner is playing the game; holding this launch so it does not slow his game down...');
    }
    await new Promise((r) => setTimeout(r, 5_000));
  }
}

function publishClaim(path, source) {
  // A hard link publishes a complete immutable record and fails if the name already exists.
  try { linkSync(source, path); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}
function removeClaim(path) {
  try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
function tryClaim(path, source) {
  if (publishClaim(path, source)) return true;
  const observed = readClaim(path);
  if (!observed || !stale(observed.owner)) return false;
  // Only one live process may reap this exact record. A guard left by a dead reaper
  // follows the same rule, using its own generation-specific guard.
  const key = createHash('sha256').update(basename(path)).update('\0').update(observed.text).digest('hex');
  const guard = join(DIR, `game-reap-${key}`);
  if (!tryClaim(guard, source)) return false;
  try {
    const current = readClaim(path);
    if (current?.text !== observed.text || !stale(current.owner)) return false;
    const abandonedJob = path === LOCK ? jobPathFor(current.owner) : null;
    if (abandonedJob && existsSync(abandonedJob) && !nativeJobIsIdle(current.owner.nonce)) return false;
    try {
      if (path === LOCK) retainScratchClaim(current.owner);
      removeClaim(path);
    } catch (error) {
      // The Windows job has the lock file open while it drains a dead owner's processes.
      if (windows && path === LOCK && ['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) return false;
      throw error;
    }
    if (path === LOCK) {
      const abandonedStop = stopPathFor(current.owner);
      if (abandonedStop) removeClaim(abandonedStop);
      if (abandonedJob) removeClaim(abandonedJob);
    }
    return publishClaim(path, source);
  } finally {
    removeClaim(guard);
  }
}
function stopPathFor(owner) {
  if (!/^[\da-f-]{36}$/i.test(owner?.nonce ?? '')) return null;
  return join(DIR, 'game-stop-' + owner.nonce);
}
function jobPathFor(owner) {
  if (!windows || !/^[\da-f-]{36}$/i.test(owner?.nonce ?? '')) return null;
  return join(DIR, 'game-job-' + owner.nonce);
}
function scratchPathFor(owner) {
  if (!windows || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(owner?.nonce ?? '')) return null;
  return join(DIR, 'game-scratch-' + owner.nonce);
}

function scratchRetryPathFor(owner) {
  return scratchPathFor(owner) && join(DIR, SCRATCH_RETRY_PREFIX + owner.nonce);
}

function retainScratchClaim(owner) {
  const scratch = scratchPathFor(owner);
  if (scratch && lstatSync(scratch, { throwIfNoEntry: false })) {
    // Keep the exact immutable owner's record before releasing its lock.
    publishClaim(scratchRetryPathFor(owner), LOCK);
  }
}

async function cleanupScratch(owner) {
  const path = scratchPathFor(owner);
  if (!path) return true;
  for (let attempt = 0; ; attempt++) {
    let empty = false;
    try {
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) break;
      if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(realpathSync.native(path), path)) {
        throw new Error('scratch directory redirects outside its run path');
      }
      empty = readdirSync(path).length === 0;
      if (empty) rmdirSync(path);
      else rmSync(path, { recursive: true, force: true });
      break;
    } catch (error) {
      if (error.code === 'ENOENT') break;
      const retryable = ['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code);
      if (retryable && attempt < 2) {
        await new Promise((done) => setTimeout(done, 100 * (attempt + 1)));
        continue;
      }
      console.error(`[game-lock] could not remove test scratch ${path}: ${error.message}; will retry on the next launch`);
      // An ordinary empty directory with a lingering OS handle need not fail the command.
      return empty && retryable && error.code !== 'ENOTEMPTY';
    }
  }
  try {
    removeClaim(scratchRetryPathFor(owner));
  } catch (error) {
    console.error(`[game-lock] could not remove the retry claim for ${path}: ${error.message}`);
  }
  return true;
}

async function retryRetiredScratch() {
  for (const name of readdirSync(DIR)) {
    if (!name.startsWith(SCRATCH_RETRY_PREFIX)) continue;
    const path = join(DIR, name);
    try {
      const marker = lstatSync(path, { throwIfNoEntry: false });
      if (!marker?.isFile() || marker.isSymbolicLink()) continue;
      const claim = readClaim(path);
      if (scratchRetryPathFor(claim?.owner) !== path) continue;
      await cleanupScratch(claim.owner);
    } catch (error) {
      console.error(`[game-lock] could not read the scratch retry claim ${path}: ${error.message}`);
    }
  }
}
function nativeJobIsIdle(nonce) {
  // Consult the kernel only when a dead owner left a marker for a possibly live job.
  const probe = spawnSync(WINDOWS_HOST, WINDOWS_ARGS, {
    windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', timeout: 15_000, maxBuffer: 16_384,
    env: { ...process.env, [WINDOWS_ENV]: JSON.stringify({ probe: nonce }) },
  });
  if (probe.status === 0) return true;
  if (probe.status === 2) return false;
  // A loaded laptop can take seconds to start PowerShell. Unknown means still busy: keep the place in line and ask again.
  if (probe.error?.code === 'ETIMEDOUT') return false;
  const reason = probe.error?.message || probe.stderr?.trim() || 'exit ' + probe.status;
  throw new Error('Could not check the previous Windows job: ' + reason);
}
function tryTake(label) {
  const l = readLock();
  if (l && !stale(l)) return false;
  const source = `${ticketPath()}.claim`;
  writeFileSync(source, JSON.stringify({ pid: process.pid, at: Date.now(), label, nonce: randomUUID() }), { flag: 'wx' });
  try {
    return tryClaim(LOCK, source);
  } finally {
    removeClaim(source);
  }
}
// SF_LOCK_URGENT=1 (lead-granted, for a blocking demo defect) queues ahead of ordinary tickets; urgent
// tickets still serve each other first come, first served. It never interrupts a running holder.
const URGENT = process.env.SF_LOCK_URGENT === '1';
function ticketPath() {
  const order = URGENT ? `000${String(t0).padStart(14, '0')}` : `1${String(t0).padStart(14, '0')}`;
  return join(QUEUE, `${order}-${process.pid}.json`);
}
// A waiter rewrites its ticket with a heartbeat every poll. Windows reuses pids quickly: on 2026-12-01 a dead
// waiter's pid was taken by an unrelated node process, so its ticket looked alive and the whole queue stalled
// 29 min behind it with the lock free. A ticket whose heartbeat is older than TICKET_BEAT_STALE_MS is dead.
const TICKET_BEAT_STALE_MS = 180_000;
let ticketLabel = '';
function beatTicket() {
  try { writeFileSync(ticketPath(), JSON.stringify({ pid: process.pid, at: t0, label: ticketLabel, beat: Date.now() })); } catch { /* next poll */ }
}
function enqueue(label) {
  mkdirSync(QUEUE, { recursive: true });
  ticketLabel = label;
  beatTicket();
}
function dequeue() {
  try { unlinkSync(ticketPath()); } catch { /* gone */ }
}
// The oldest ticket whose process is still alive; dead tickets are swept on the way.
function headOfQueue() {
  let names = [];
  try { names = readdirSync(QUEUE).filter((n) => n.endsWith('.json')).sort(); } catch { return null; }
  for (const name of names) {
    const ticketName = /^(?:000|1)(\d{14})-(\d+)\.json$/.exec(name);
    const pid = Number(ticketName?.[2]);
    let beatDead = false;
    try { const beat = JSON.parse(readFileSync(join(QUEUE, name), 'utf8')).beat; beatDead = Number.isFinite(beat) && Date.now() - beat > TICKET_BEAT_STALE_MS; } catch { /* torn read or legacy ticket: judge by pid */ }
    if (ticketName && !beatDead && !stale({ pid, at: Number(ticketName[1]) })) return pid;
    const ticket = join(QUEUE, name);
    try { removeClaim(`${ticket}.claim`); removeClaim(ticket); } catch { /* raced */ }
  }
  return null;
}
function release() {
  const l = readLock();
  if (l && l.pid === process.pid) { try { unlinkSync(LOCK); } catch { /* gone */ } }
}
// `npm run gate` already invokes this lock. If an outer lock was explicitly requested for
// that exact checked-in script, run its gate body directly under the outer owner instead.
// Check the package script and lifecycle hooks so other npm scripts keep npm's normal behavior.
function commandForHeldLock(command) {
  if (!/^npm(?:\.cmd)?$/i.test(command[0]) || command[1] !== 'run' || command[2] !== 'gate'
      || (command.length > 3 && command[3] !== '--')) return command;
  if (!samePath(process.cwd(), REPO)) return command;
  let scripts;
  try { scripts = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts; } catch { return command; }
  if (scripts?.gate !== 'node scripts/fleet/game-lock.mjs run -- node scripts/fleet/gate.mjs'
      || scripts.pregate || scripts.postgate) return command;
  return ['node', join(REPO, 'scripts', 'fleet', 'gate.mjs'), ...command.slice(4)];
}

const args = process.argv.slice(2);
if (args[0] === 'status') {
  const l = readLock();
  console.log(!l ? 'free' : stale(l) ? `stale (${l.label})` : `held by pid ${l.pid}: ${l.label} for ${Math.round((Date.now() - l.at) / 1000)} s`);
  process.exit(0);
}
if (args[0] !== 'run' || args[1] !== '--' || !args[2]) {
  console.error('usage: node scripts/fleet/game-lock.mjs run -- <command> [args...] | status');
  process.exit(2);
}
const cmd = args.slice(2);
// An outer lock around "npm test -- test/name.test.mjs" used to reserve a
// whole game's memory before own-tree could select the single-test job.
// Keep npm's lifecycle and the same bounded job as a direct focused run.
function namedPackageTests() {
  if (!/^npm(?:\.cmd)?$/i.test(cmd[0]) || cmd[1] !== 'test' || cmd[2] !== '--'
      || cmd.length < 4 || !samePath(process.cwd(), REPO)
      || !cmd.slice(3).every(file => /^test[\\/][\w./\\-]+\.(?:test|spec)\.mjs$/.test(file))) return false;
  try {
    const { scripts } = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
    return scripts.test === 'node scripts/test-kit/own-tree.mjs --focused' && !scripts.pretest && !scripts.posttest;
  } catch { return false; }
}
// Unix keeps the separate lightweight routes. On Windows every command
// needs kernel accounting, including bench captures and headless tests.
const serverOnlyBench = !windows && cmd[0] === 'node' && cmd[1] === 'scripts/ui-bench.mjs';
// The overlay itself is a Node entry point. Classify the command inside it,
// keeping replays, cooks, browsers and arbitrary scripts in the heavy lane.
const overlay = /(?:^|[\\/])own-tree\.mjs$/.test(cmd[1] || '') && cmd.includes('--');
const inner = overlay ? cmd.slice(cmd.indexOf('--') + 1) : cmd;
const label = (overlay ? 'own-tree: ' + inner.join(' ') : cmd.join(' ')).slice(0, 120);
const packageTests = windows && namedPackageTests();
const testCommand = packageTests || isHeadlessCommand(inner);
const focusedTests = testCommand && inner.includes('--test')
  && inner.some(a => /\.(?:test|spec)\.[cm]?js$/.test(a));
// Simulation benches and replays are plain Node: no window, no browser, no GPU. They held the one
// game slot for eight minutes at a time with a dozen real games behind them (23 Dec). They run in the
// same memory-capped job as named tests.
// A reviewer's own driver (own-tree -- node probe.mjs) is the same kind of run. One held the game slot for three
// minutes with real games waiting (23 Dec). It counts as plain when its text names no browser and starts no process.
function plainScript() {
  if (!overlay || !/^(?:.*[\\/])?node(?:\.exe)?$/i.test(inner[0])) return false;
  const file = inner.slice(1).find((a) => !a.startsWith('-'));
  if (!file || !/\.[cm]?js$/.test(file)) return false;
  try { return isPlainNodeSource(readFileSync(file, 'utf8')); } catch { return false; }
}
function quickSimPackage() {
  if (!windows || inner.at(-1) !== 'check:sim:quick' || !samePath(process.cwd(), REPO)) return false;
  try {
    return isQuickSimPackage(inner, JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts);
  } catch { return false; }
}
const pureSim = plainScript() || isSimulationCommand(inner) || quickSimPackage();
// One replay at a time peaks under 1 GB (27 recorded 23 Dec, 580 to 927 MiB); it need not hold three.
const oneReplay = pureSim && /behaviour-lock\.mjs$/.test(inner[1]) && inner.includes('--jobs=1');
// A bench still or a sound render is one headless page: no game boot. Two at a time, capped, beside the game.
const still = /^(?:.*[\\/])?node(?:\.exe)?$/i.test(inner[0]) && /(?:^|[\\/])scripts[\\/](?:ui-bench|sound-bench)\.mjs$/.test(inner[1] || '');
const focused = windows && (packageTests || focusedTests || pureSim || still || isSourceCheck(inner))
  && !cmd.includes('--snapshot-src');
const headless = windows ? focused : !serverOnlyBench && testCommand;
// Node otherwise starts one process per CPU *per agent*. A single gameplay
// fixture can commit over 1 GiB. Leave room for the runner and overlay.
if (focused && focusedTests && !inner.some(a => a.startsWith('--test-concurrency') || a.startsWith('--test-isolation'))) {
  cmd.splice(cmd.indexOf('--test') + 1, 0, '--test-concurrency=2');
}
// Windows always bounds the command tree. A caller can request a tighter limit.
const requestedCommitLimit = process.env.SF_LOCK_MAX_COMMIT_MIB;
const commitLimitMiB = requestedCommitLimit === undefined ? 0 : Number(requestedCommitLimit);
if (requestedCommitLimit !== undefined &&
    (!/^[1-9]\d*$/.test(requestedCommitLimit) || !Number.isSafeInteger(commitLimitMiB * 1024 * 1024))) {
  console.error('[game-lock] SF_LOCK_MAX_COMMIT_MIB must be a positive integer in MiB.');
  process.exit(2);
}
if (commitLimitMiB > 0 && !windows) {
  console.error('[game-lock] SF_LOCK_MAX_COMMIT_MIB requires a Windows job.');
  process.exit(2);
}
const t0 = Date.now();
let headlessSlot = null;
if (headless) {
  headlessSlot = await takeHeadlessSlot(join(DIR, still ? 'still-slots' : 'headless-slots'), label, {
    ...(still ? { slots: 2 } : {}), waitMaxMs: WAIT_MAX_MIN * 60_000 });
  if (!headlessSlot) {
    console.error(`[game-lock] waited ${WAIT_MAX_MIN} min for a headless slot. Giving up.`);
    process.exit(3);
  }
  process.on('exit', () => headlessSlot.release());
  await yieldToPlayer();
} else if (!serverOnlyBench) {
  if (inheritedOwnerHoldsLock()) {
    console.error('[game-lock] nested game-lock request would wait for its own parent; run the inner command directly under the existing lock.');
    process.exit(4);
  }
  enqueue(label);
  process.on('exit', dequeue);
  let lastNote = 0;
  const patience = /verify-|launch-1222|memory-census/.test(label) ? WAIT_MAX_MIN : GAME_WAIT_MIN;
  while (!(headOfQueue() === process.pid && tryTake(label))) {
    if (Date.now() - t0 > patience * 60_000) {
      console.error(`[game-lock] waited ${patience} min behind other games. Do not queue again: commit, say what nobody has seen yet, and finish. The batch verifier plays the real game and looks.`);
      dequeue();
      process.exit(3);
    }
    if (Date.now() - lastNote > 60_000) {
      lastNote = Date.now();
      console.error(`[game-lock] another game is running (${readLock()?.label}); waiting...`);
    }
    beatTicket();
    // The head polls fast so a released lock is not left idle; the rest of the queue polls slowly.
    await new Promise((r) => setTimeout(r, headOfQueue() === process.pid ? 2_000 : 10_000));
  }
  dequeue();
  if (windows) await retryRetiredScratch();
  await yieldToPlayer();
}
// The game mutex prevents two boots. Share the memory slot with tests as
// well so a browser, shader cook or bench cannot overlap a heavy replay.
try {
  const { acquireHeavySlot } = await import('./host-slots.mjs');
  if (!focused) await acquireHeavySlot('game-lock:' + label, {
    roomWaitMs: Math.max(0, Number(process.env.SF_LOCK_ROOM_WAIT_S ?? 30) || 0) * 1000,
  });
} catch (error) {
  if (!headless && !serverOnlyBench) release();
  if (error.code === 'HOST_PRESSURE') {
    console.error(error.message);
    process.exit(75);
  }
  throw error;
}
const childEnv = { ...process.env, SPACEFACE_HEAVY_SLOT: '1' };
if (testCommand) {
  const { withHeapCap } = await import(new URL('./host-slots.mjs', import.meta.url).href);
  childEnv.NODE_OPTIONS = withHeapCap(childEnv.NODE_OPTIONS);
}
delete childEnv[SCRATCH_ENV];
let executionCmd = cmd;
let stopPath;
let jobPath;
let held;
if (focused) {
  held = { pid: process.pid, at: Date.now(), nonce: randomUUID() };
  childEnv.SPACEFACE_TEST_JOB = held.nonce;
} else if (!serverOnlyBench && !headless) {
  held = readLock();
  if (!held || held.pid !== process.pid) {
    console.error('[game-lock] ownership changed before the command could start.');
    process.exit(5);
  }
  childEnv[OWNER_ENV] = JSON.stringify({ path: LOCK, pid: held.pid, at: held.at });
  const scratchPath = scratchPathFor(held);
  if (scratchPath) childEnv[SCRATCH_ENV] = scratchPath;
  executionCmd = commandForHeldLock(cmd);
}
// npm/npx are .cmd shims on Windows and need a shell. Keep ordinary argv intact on the native path.
const needsShell = windows && /^(npm|npx|pnpm|yarn)(\.cmd)?$/i.test(executionCmd[0]);
const q = (a) => (/^[\w.\/:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
const childOptions = { cwd: process.cwd(), env: childEnv, stdio: 'inherit' };
if (windows) childOptions.windowsHide = true;

function quoteWindowsArg(value) {
  if (value && !/[\s"]/.test(value)) return value;
  const escaped = value.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&');
  return '"' + escaped + '"';
}
const commandIsNode = executionCmd[0] === 'node' || executionCmd[0] === process.execPath;
const executable = commandIsNode ? process.execPath : executionCmd[0];let child;
if (windows && held) {
  stopPath = stopPathFor(held);
  jobPath = jobPathFor(held);
  const shell = process.env.ComSpec || join(SYSTEM32, 'cmd.exe');
  const commandLine = needsShell
    ? [quoteWindowsArg(shell), '/d /s /c', '"' + executionCmd.map(q).join(' ') + '"'].join(' ')
    : [executable, ...executionCmd.slice(1)].map(quoteWindowsArg).join(' ');
  childEnv[WINDOWS_ENV] = JSON.stringify({ path: focused ? null : LOCK, owner: held, stopPath, jobPath, commandLine,
    commitLimitMiB: focused ? Math.min(4096, commitLimitMiB || (oneReplay ? 1536 : pureSim ? 3072 : 2048))
      : commitLimitMiB || catalogueCommitLimitMiB(inner) || (overlay ? sourceProbeLimitMiB(inner) : 0),
    // Wait for the minimum working set or decline the launch.
    roomWaitMs: Math.max(0, Number(process.env.SF_LOCK_ROOM_WAIT_S ?? 600) || 0) * 1000 });
  child = spawn(WINDOWS_HOST, WINDOWS_ARGS, childOptions);
} else {
  if (windows) childOptions.detached = true;
  if (needsShell) {
    // npm/npx are .cmd shims on Windows: run them through cmd.exe with the job path's quoting.
    const shell = process.env.ComSpec || join(SYSTEM32, 'cmd.exe');
    child = spawn(shell, ['/d', '/s', '/c', '"' + executionCmd.map(q).join(' ') + '"'],
      // Not detached: a detached cmd.exe loses the npm child's inherited output; taskkill /T still reaches it.
      { ...childOptions, detached: false, windowsVerbatimArguments: true });
  } else {
    // executable is the resolved node path or the command itself; either way argv starts at index 1.
    child = spawn(executable, executionCmd.slice(1), childOptions);
  }
}

let stopCode = null;
let childClosed = false;
let spawnFailed = false;
let forceTimer;
child.once('close', async (code) => {
  childClosed = true;
  clearTimeout(holdTimer);
  clearTimeout(forceTimer);
  if (stopPath) removeClaim(stopPath);
  const jobNeedsRecovery = jobPath && existsSync(jobPath);
  let scratchCleaned = true;
  if (jobNeedsRecovery) {
    console.error('[game-lock] the Windows job ended without confirming cleanup; checking the job before another launch');
  } else if (headlessSlot) {
    headlessSlot.release();
  } else if (!serverOnlyBench) {
    try {
      retainScratchClaim(held);
      scratchCleaned = await cleanupScratch(held);
      release();
    } catch (error) {
      console.error(`[game-lock] could not retire test scratch ownership: ${error.message}`);
      scratchCleaned = false;
    }
  }
  process.exitCode = stopCode ?? (spawnFailed || jobNeedsRecovery || !scratchCleaned ? 1 : code ?? 1);
  // A run the host guard stopped never deletes its own temporary folders; each finished run clears a few.
  await import('./temp-sweep.mjs').then(m => m.sweepTemp({ max: 6 })).catch(() => {});
});
child.on('error', (error) => {
  spawnFailed = true;
  console.error(`[game-lock] ${error.message}`);
});

function stop(code, reason) {
  if (stopCode !== null || childClosed || child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  clearTimeout(holdTimer);
  console.error(`[game-lock] ${reason}; ending the command`);
  try {
    if (stopPath) {
      // The job owner waits for all descendants before closing the lease.
      writeFileSync(stopPath, '');
    } else if (windows) {
      // Outside the Windows job (bench, headless slots) only a tree kill reaches the command's workers.
      spawnSync(join(SYSTEM32, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore', timeout: 10_000 });
    } else {
      child.kill(code === 124 ? 'SIGKILL' : 'SIGTERM');
      if (!windows && code !== 124) forceTimer = setTimeout(() => child.kill('SIGKILL'), 3_000);
    }
    stopCode = code;
  } catch (error) {
    console.error(`[game-lock] could not signal cancellation: ${error.message}`);
    // The Windows job owner watches us directly and keeps the lock file open until cleanup.
    if (stopPath) process.exit(code);
  }
}

// A hung holder starves every queued job (lead, 2026-11-17: an edge probe held the lock 54 min with 10 jobs behind it).
// Hard cap on one hold. SF_LOCK_MAX_HOLD_MIN overrides (0 = off),
// e.g. for a long gate or a multi-run measurement that legitimately needs more.
// A run of named test files that is still going after 20 min is hung, and its share of the job
// budget blocks every other agent's tests (21 Dec: one stuck file, held for half an hour).
const MAX_HOLD_MIN = Number(process.env.SF_LOCK_MAX_HOLD_MIN ?? (focused ? 20 : 45));
const holdTimer = MAX_HOLD_MIN > 0
  ? setTimeout(() => { void stop(124, `holder exceeded ${MAX_HOLD_MIN} min`); }, MAX_HOLD_MIN * 60_000)
  : null;
for (const signal of windows ? ['SIGINT', 'SIGTERM', 'SIGBREAK'] : ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { void stop(1, `received ${signal}`); });
}
