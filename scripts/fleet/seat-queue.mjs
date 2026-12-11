#!/usr/bin/env node
// Seat queue: keep one outside seat busy across its usage windows.
//
//   node scripts/fleet/seat-queue.mjs <backend> [--start-at=10:00]   (background; one per seat)
//
// Queue file: .devshots/fleet/queues/<backend>.txt — one packet per line: `<PACKET-ID> [timeout-min]`.
// Lines starting with `#` are ignored; finished lines are rewritten as `done: ...` or `failed: ...`.
// The director appends lines at any time. Create `.devshots/fleet/queues/<backend>.stop` to stop.
//
// Behaviour:
// - Waits while the seat already has an active run (another launcher owns it), then takes the first
//   pending line and runs it through scripts/fleet/run.mjs.
// - If the run ends WITHOUT a receipt and its log looks like a usage/quota limit (agy 5-hour window,
//   Devin concurrency, cursor quota, ZCode 5-hour window), it appends a continuation note to the packet
//   and retries the same packet once the seat is back: ZCode states its reset time (slept to exactly);
//   other seats are probed with a one-line request every 15 min (max 6 h). Up to 8 limit retries. Packets tell workers to
//   commit each step, so a fresh attempt continues from git log and the tree.
// - Any other ending marks the line done (receipt written) or failed (no receipt, not a limit).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUOTA_OUT_EXIT, receiptIsDone, statedResetMs, isZcodeBackend, zcodeConfigFor, isQuotaExhaustedText, nextClockMs } from './zcode-policy.mjs';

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
const OUT = join(QDIR, `${backend}.out-until`);
const LIMIT_RE = /usage limit|quota|RESOURCE_EXHAUSTED|exhausted|rate.?limit|too many (concurrent|requests|sessions)|concurren|429|upgrade to pro|limit (reached|exceeded)|try again (later|in)/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => { const line = `[${new Date().toISOString()}] ${m}\n`; appendFileSync(LOG, line); process.stdout.write(line); };

const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// A run killed by force leaves its active file behind: only a live pid counts as busy.
function seatBusy() {
  try {
    return readdirSync(ACTIVE).filter((f) => f.endsWith(`.${backend}.json`)).some((f) => {
      try { return isAlive(JSON.parse(readFileSync(join(ACTIVE, f), 'utf8')).pid); } catch { return false; }
    });
  } catch { return false; }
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
function setLine(index, fn) {
  const lines = readQueue();
  if (lines[index] !== undefined) { lines[index] = fn(lines[index]); writeFileSync(QFILE, lines.join('\n')); }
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
    // detached: restarting or stopping this queue runner must never kill the packet it launched.
    const child = spawn(process.execPath, [join(REPO, 'scripts', 'fleet', 'run.mjs'), id, backend, `--timeout-min=${timeout}`], { cwd: REPO, stdio: 'ignore', windowsHide: true, detached: true });
    child.on('exit', (code) => res(code));
    child.on('error', () => res(-1));
  });
}


// statedResetMs (ZCode's China-time reset stamp) lives in zcode-policy.mjs.
// A one-line request on the seat: exit 0 and no limit text means the window has reset.
function probeSeat() {
  const HOME = 'C:\\Users\\93rob';
  const cmdExe = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
  const ask = 'Reply with the single word OK.';
  let cmd; let args;
  if (backend === 'neon1' || backend === 'neon2') {
    const acct = backend === 'neon1' ? ['agy1', 'devteamrob.helix@gmail.com'] : ['agy2', '93robingattis@gmail.com'];
    cmd = cmdExe; args = ['/d', '/s', '/c', join(HOME, 'bin', 'agy-acct.cmd'), acct[0], '--acct', acct[1], '--print', ask, '--model', 'gemini-4-neon-xhigh', '--output-format', 'text'];
  } else if (backend === 'dsx') {
    cmd = cmdExe; args = ['/d', '/s', '/c', join(HOME, 'AppData', 'Local', 'cursor-agent', 'cursor-agent.cmd'), '-p', '--model', 'deepseek-v41-flash-1017-max', ask];
  } else if (/^devin\d$/.test(backend)) {
    cmd = 'C:\\Program Files\\Git\\bin\\bash.exe'; args = ['-lc', `devin-acct acct${backend.slice(-1)} -p "${ask}" --model swe-2-1-max --permission-mode auto`];
  } else if (isZcodeBackend(backend)) {
    const zcfg = zcodeConfigFor(backend);
    cmd = cmdExe; args = ['/d', '/s', '/c', join(HOME, 'bin', 'zcode.cmd'), '-p', ask, '-m', zcfg.model, '--provider', zcfg.provider];
  } else return Promise.resolve(true);
  return new Promise((res) => {
    let out = '';
    const child = spawn(cmd, args, { cwd: REPO, windowsHide: true });
    const kill = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 180_000);
    child.stdout?.on('data', (d) => { out += d; });
    child.stderr?.on('data', (d) => { out += d; });
    child.on('exit', (c) => { clearTimeout(kill); res(c === 0 && !LIMIT_RE.test(out)); });
    child.on('error', () => { clearTimeout(kill); res(false); });
  });
}
async function waitForReset(tail, id, code) {
  const stated = statedResetMs(tail);
  if (stated && stated > Date.now()) {
    const ms = stated - Date.now() + 3 * 60_000;
    log(`${id}: usage limit (exit ${code}); seat resets at ${new Date(stated).toISOString()}, sleeping ${Math.round(ms / 60000)} min`);
    await sleep(ms);
    return;
  }
  if (/start[- ]plan|balance|daily/i.test(tail)) {
    // Start Plan buckets refill on the daily 10:00 local grant; probing a dead
    // balance every 15 min for 6 h only burns attempts and can miss the refill.
    const until = nextClockMs(Date.now(), 10, 0) + 60_000;
    log(`${id}: Start Plan allowance out (exit ${code}); waiting for the 10:00 refill at ${new Date(until).toISOString()}`);
    while (Date.now() < until && !existsSync(STOP)) await sleep(Math.min(60_000, until - Date.now()));
    return;
  }
  log(`${id}: usage limit (exit ${code}); probing the seat every 15 min until it answers (max 6 h)`);
  const until = Date.now() + 6 * 3600_000;
  while (Date.now() < until) {
    await sleep(15 * 60_000);
    if (existsSync(STOP)) return;
    if (await probeSeat()) { log(`${id}: seat answers again; resuming`); return; }
    log(`${id}: still limited`);
  }
}

log(`seat-queue up for ${backend}`);
// --start-at=HH:MM (local): idle until the clock time — arm the queue before a
// grant lands (e.g. the 10:00 Start Plan refill) and it starts itself.
const startAtArg = (process.argv.find((a) => a.startsWith('--start-at=')) || '').split('=')[1] || '';
let startAtMs = null;
if (startAtArg) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(startAtArg.trim());
  if (!m) { console.error(`--start-at needs HH:MM (local), got "${startAtArg}"`); process.exit(2); }
  startAtMs = nextClockMs(Date.now(), Number(m[1]), Number(m[2]));
  log(`armed for ${new Date(startAtMs).toISOString()} local start`);
}
const retries = new Map();
for (;;) {
  if (existsSync(STOP)) { log('stop file found; exiting'); break; }
  if (startAtMs && Date.now() < startAtMs) { await sleep(Math.min(30_000, startAtMs - Date.now())); continue; }
  // A seat whose quota is out until T (run.mjs exit 5) takes nothing new before T.
  try {
    const until = Date.parse(readFileSync(OUT, 'utf8').trim());
    if (Number.isFinite(until) && until > Date.now()) { await sleep(Math.min(until - Date.now(), 10 * 60_000)); continue; }
  } catch { /* not marked out */ }
  if (seatBusy()) { await sleep(30_000); continue; }
  const item = nextPending(readQueue());
  if (!item) { await sleep(60_000); continue; }
  log(`start ${item.id} (timeout ${item.timeout} min)`);
  setLine(item.index, (l) => `running: ${l}`);
  const code = await runPacket(item.id, item.timeout);
  if (code === 4) {
    // run.mjs exit 4: the fleet's worker cap is full, so nothing ran (and an older run's receipt must not mark it done).
    log(`${item.id}: fleet at its worker cap; retrying in 2 min`);
    setLine(item.index, (l) => l.replace(/^running:\s*/, ''));
    await sleep(120_000);
    continue;
  }
  const dir = latestRun(item.id);
  if (code === QUOTA_OUT_EXIT) {
    let until = '';
    try { until = JSON.parse(readFileSync(join(dir, 'EXIT.json'), 'utf8')).until || ''; } catch { /* no exit file */ }
    if (until && Number.isFinite(Date.parse(until))) {
      writeFileSync(OUT, until);
      log(`${item.id}: seat quota out until ${until}; leaving the packet queued and idling the seat until then`);
      setLine(item.index, (l) => l.replace(/^running:\s*/, ''));
      continue;
    }
  }
  const receipt = dir && existsSync(join(dir, 'RECEIPT.md'));
  let tail = '';
  try { const t = readFileSync(join(dir, 'run.log'), 'utf8'); tail = t.slice(-6000); } catch { /* none */ }
  let receiptText = '';
  try { receiptText = readFileSync(join(dir, 'RECEIPT.md'), 'utf8'); } catch { /* none */ }
  if (!receiptIsDone(receiptText) && (LIMIT_RE.test(tail) || isQuotaExhaustedText(tail))) {
    const n = (retries.get(item.id) || 0) + 1;
    retries.set(item.id, n);
    if (n > 8) { log(`${item.id}: limit retries exhausted`); markLine(item.index, 'failed'); continue; }
    try {
      appendFileSync(join(PACKETS, `${item.id}.md`), `

## Continuation (${new Date().toISOString()})
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read \`git log --oneline -15\` and \`git diff\` for its committed and uncommitted work, keep what is correct, and finish the packet.
`);
    } catch { /* packet missing */ }
    await waitForReset(tail, item.id, code);
    setLine(item.index, (l) => l.replace(/^running:\s*/, ''));
    continue;
  }
  log(`${item.id}: ended exit ${code}, receipt ${receipt ? 'yes' : 'no'}`);
  markLine(item.index, receipt ? 'done' : 'failed');
}
