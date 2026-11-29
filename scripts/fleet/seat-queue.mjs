#!/usr/bin/env node
// Seat queue: keep one outside seat busy across its usage windows.
//
//   node scripts/fleet/seat-queue.mjs <backend>        (run in the background; one per seat)
//
// Queue file: .devshots/fleet/queues/<backend>.txt — one packet per line: `<PACKET-ID> [timeout-min]`.
// Lines starting with `#` are ignored; finished lines are rewritten as `done: ...` or `failed: ...`.
// The director appends lines at any time. Create `.devshots/fleet/queues/<backend>.stop` to stop.
//
// Behaviour:
// - Waits while the seat already has an active run (another launcher owns it), then takes the first
//   pending line and runs it through scripts/fleet/run.mjs.
// - If the run ends WITHOUT a receipt and its log looks like a usage/quota limit (agy 5-hour window,
//   Devin concurrency, cursor quota), it appends a continuation note to the packet and retries the
//   same packet after a wait (30 min, then 60, capped at 90), up to 8 times. Packets tell workers to
//   commit each step, so a fresh attempt continues from git log and the tree.
// - Any other ending marks the line done (receipt written) or failed (no receipt, not a limit).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const backend = process.argv[2];
if (!backend) { console.error('usage: node scripts/fleet/seat-queue.mjs <backend>'); process.exit(2); }
const QDIR = join(REPO, '.devshots', 'fleet', 'queues');
mkdirSync(QDIR, { recursive: true });
const QFILE = join(QDIR, `${backend}.txt`);
const STOP = join(QDIR, `${backend}.stop`);
const LOG = join(QDIR, `${backend}.log`);
const ACTIVE = join(REPO, '.devshots', 'fleet', 'active');
const RUNS = join(REPO, '.devshots', 'fleet', 'runs');
const PACKETS = join(REPO, 'design', 'program', 'fleet', 'packets');
const LIMIT_RE = /usage limit|quota|RESOURCE_EXHAUSTED|exhausted|rate.?limit|too many (concurrent|requests|sessions)|concurren|429|upgrade to pro|limit (reached|exceeded)|try again (later|in)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => { const line = `[${new Date().toISOString()}] ${m}\n`; appendFileSync(LOG, line); process.stdout.write(line); };

function seatBusy() {
  try { return readdirSync(ACTIVE).some((f) => f.endsWith(`.${backend}.json`)); } catch { return false; }
}
function readQueue() {
  if (!existsSync(QFILE)) return [];
  return readFileSync(QFILE, 'utf8').split(/\r?\n/);
}
function nextPending(lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (!t || t.startsWith('#') || /^(done|failed|running):/.test(t)) continue;
    const [id, tmo] = t.split(/\s+/);
    return { index: i, id, timeout: Number(tmo) || 120 };
  }
  return null;
}
function markLine(index, prefix) {
  const lines = readQueue();
  if (lines[index] !== undefined) {
    lines[index] = `${prefix}: ${lines[index].replace(/^(running):\s*/, '')}`;
    writeFileSync(QFILE, lines.join('\n'));
  }
}
function latestRun(id) {
  try {
    const dirs = readdirSync(RUNS).filter((d) => d.startsWith(`${id}.${backend}.`)).sort();
    return dirs.length ? join(RUNS, dirs[dirs.length - 1]) : null;
  } catch { return null; }
}
function runPacket(id, timeout) {
  return new Promise((res) => {
    const child = spawn(process.execPath, [join(REPO, 'scripts', 'fleet', 'run.mjs'), id, backend, `--timeout-min=${timeout}`], { cwd: REPO, stdio: 'ignore', windowsHide: true });
    child.on('exit', (code) => res(code));
    child.on('error', () => res(-1));
  });
}

log(`seat-queue up for ${backend}`);
const retries = new Map();
for (;;) {
  if (existsSync(STOP)) { log('stop file found; exiting'); break; }
  if (seatBusy()) { await sleep(30_000); continue; }
  const item = nextPending(readQueue());
  if (!item) { await sleep(60_000); continue; }
  log(`start ${item.id} (timeout ${item.timeout} min)`);
  const code = await runPacket(item.id, item.timeout);
  const dir = latestRun(item.id);
  const receipt = dir && existsSync(join(dir, 'RECEIPT.md'));
  let tail = '';
  try { const t = readFileSync(join(dir, 'run.log'), 'utf8'); tail = t.slice(-6000); } catch { /* none */ }
  if (!receipt && LIMIT_RE.test(tail)) {
    const n = (retries.get(item.id) || 0) + 1;
    retries.set(item.id, n);
    if (n > 8) { log(`${item.id}: limit retries exhausted`); markLine(item.index, 'failed'); continue; }
    const waitMin = Math.min(90, 30 * n);
    try {
      appendFileSync(join(PACKETS, `${item.id}.md`), `\n\n## Continuation (${new Date().toISOString()})\nA previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read \`git log --oneline -15\` and \`git diff\` for its committed and uncommitted work, keep what is correct, and finish the packet.\n`);
    } catch { /* packet missing */ }
    log(`${item.id}: usage limit (exit ${code}); retry ${n} in ${waitMin} min`);
    await sleep(waitMin * 60_000);
    continue;
  }
  log(`${item.id}: ended exit ${code}, receipt ${receipt ? 'yes' : 'no'}`);
  markLine(item.index, receipt ? 'done' : 'failed');
}
