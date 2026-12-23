#!/usr/bin/env node
// oc: one DeepSeek V4.1 Flash (max reasoning) helper on OpenCode Go, for grunt work and adversarial review.
// Owner 2026-12-15: any agent (director, Codex workers, Claude subagents) may call it; runs alternate
// between the owner's two Go accounts.
//
//   node scripts/fleet/oc.mjs "<task>"                  do a bounded task (may edit the files the task names)
//   node scripts/fleet/oc.mjs --review "<what to check>"  adversarial read-only review
//   node scripts/fleet/oc.mjs --file=<prompt.md> [...]    long prompt from a file
//   node scripts/fleet/oc.mjs --ember "<exact edit or sweep>"  Muse Ember 1.1 (the `muse` command): the
//                                                     smallest model, for narrow mechanical work only
// Options: --account=1|2 (default: take turns)  --timeout-min=30 (a max-reasoning review often takes 10-15 min)  --title=<slug>  --raw (no preamble)
//
// Prints the helper's final answer on stdout; a one-line summary on stderr; full event log under
// .devshots/fleet/oc/runs/. Exit 0 answered, 1 failed, 124 timed out.
// At most SPACEFACE_OC_SLOTS (default 4) helpers run at once machine-wide; extra calls wait their turn.
import { spawn, execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync, writeSync, existsSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(REPO, '.devshots', 'fleet', 'oc');
const HOME = process.env.SPACEFACE_REAL_HOME || (existsSync('C:\\Users\\93rob\\.config\\opencode') ? 'C:\\Users\\93rob' : homedir());
const EXE = join(HOME, 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
export const MODEL = 'opencode-go/deepseek-v4.1-flash#max';
const MUSE = join(HOME, 'AppData', 'Local', 'Programs', 'muse', 'muse.cmd');
export const EMBER_MODEL = 'muse-ember-1.1';
const RATE_LIMIT = /rate.?limit|API error 429|quota exhausted|usage limit|insufficient.{0,20}(balance|credit)|overloaded/i;

const RULES = [
  'You are a helper for the SpaceFace game repository (current folder). Other agents are editing this folder right now.',
  'The files the task names say where the work is; edit another if finishing needs it. Never run git reset, restore, checkout, switch, stash, clean, merge, rebase, pull or push. When your tests pass, commit only your own files by path (git commit -m "<what the player gets>" -- <paths>), never git add -A or commit -a, unless the task says the caller commits.',
  'Run tests only one file group at a time through: node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=1 <test files>.',
  'Never boot the game, Electron or a browser. Never run the whole suite. No visual, UI-design or art judgement.',
  'Finish with a short plain report: what you changed or found, with exact paths and line numbers.',
];
const REVIEW_RULES = [
  'You are an adversarial code reviewer for the SpaceFace game repository (current folder). Do NOT edit, create, delete or commit anything.',
  'Try to prove the change is wrong or incomplete on the route a player actually takes: a caller left unmigrated, a consumer that reads a different instant or owner, a lost input, a crash, a corrupt save, added frame cost.',
  'Report only findings with a player-visible consequence, each with file:line evidence and the concrete failing case. If there is none, answer exactly: No blocking findings.',
];

export function parseArgs(argv) {
  const o = { review: false, ember: false, raw: false, account: 0, timeoutMin: 30, title: '', file: '', task: [] };
  for (const a of argv) {
    const [k, v = ''] = a.startsWith('--') ? a.split(/=(.*)/s) : [null];
    if (k === '--review') o.review = true;
    else if (k === '--raw') o.raw = true;
    else if (k === '--ember') o.ember = true;
    else if (k === '--account') o.account = Number(v);
    else if (k === '--timeout-min') o.timeoutMin = Number(v);
    else if (k === '--title') o.title = v;
    else if (k === '--file') o.file = v;
    else if (k) throw new Error(`unknown option ${k}`);
    else o.task.push(a);
  }
  if (o.account && o.account !== 1 && o.account !== 2) throw new Error('--account is 1 or 2');
  if (!(o.timeoutMin > 0)) throw new Error('--timeout-min must be a positive number');
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

// Take turns between the two accounts. The counter is only read or written while holding next.lock.
export async function nextAccount(dir = DIR) {
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, 'next.lock');
  const counter = join(dir, 'next');
  for (;;) {
    let fd;
    try { fd = openSync(lock, 'wx'); } catch {
      try { if (Date.now() - statSync(lock).mtimeMs > 15_000) unlinkSync(lock); } catch { /* raced */ }
      await sleep(50 + (process.pid % 50));
      continue;
    }
    try {
      let n = 0;
      try { n = Number(readFileSync(counter, 'utf8')) || 0; } catch { /* first run */ }
      writeFileSync(counter, String(n + 1));
      return (n % 2) + 1;
    } finally {
      closeSync(fd);
      unlinkSync(lock);
    }
  }
}

async function takeSlot(label) {
  const max = Math.max(1, Number(process.env.SPACEFACE_OC_SLOTS || 4));
  const slots = join(DIR, 'slots');
  mkdirSync(slots, { recursive: true });
  const started = Date.now();
  for (;;) {
    if (freemem() >= 3 * 1024 ** 3) {
      for (let i = 0; i < max; i++) {
        const f = join(slots, `slot-${i}.json`);
        try { if (!alive(JSON.parse(readFileSync(f, 'utf8')).pid)) unlinkSync(f); } catch { /* empty or half written */ }
        let fd;
        try { fd = openSync(f, 'wx'); } catch { continue; }
        writeSync(fd, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }));
        closeSync(fd);
        const release = () => { try { unlinkSync(f); } catch { /* gone */ } };
        process.once('exit', release);
        return release;
      }
    }
    if (Date.now() - started > 45 * 60_000) throw new Error('waited 45 minutes for a helper slot');
    await sleep(5000);
  }
}

function accountEnv(account) {
  const env = { ...process.env, USERPROFILE: HOME, HOME, APPDATA: join(HOME, 'AppData', 'Roaming'), LOCALAPPDATA: join(HOME, 'AppData', 'Local') };
  if (account === 1) return { env, extra: [] };
  const prof = join(HOME, 'opencode-profiles', 'go2');
  env.XDG_DATA_HOME = join(prof, 'data');
  env.XDG_CONFIG_HOME = join(prof, 'config');
  env.OCGO_KEY = readFileSync(join(prof, 'go.key'), 'utf8').trim();
  return { env, extra: ['--standalone'] };
}

// The answer is the text of the last message that said anything; earlier text is narration between tools.
export function readEvents(lines) {
  let lastMessage = null;
  let text = [];
  const errors = [];
  let tokensIn = 0, tokensOut = 0, tools = 0;
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'text' && e.part?.text) {
      if (e.part.messageID !== lastMessage) { lastMessage = e.part.messageID; text = []; }
      text.push(e.part.text);
    } else if (e.type === 'tool_use') tools++;
    else if (e.type === 'step_finish') {
      tokensIn += (e.part?.tokens?.input || 0) + (e.part?.tokens?.cache?.read || 0);
      tokensOut += (e.part?.tokens?.output || 0) + (e.part?.tokens?.reasoning || 0);
    } else if (e.type === 'error') errors.push(JSON.stringify(e.error ?? e).slice(0, 600));
  }
  return { answer: text.join('\n').trim(), errors, tokensIn, tokensOut, tools };
}

function runOnce({ account, prompt, review, title, timeoutMs, stamp, runFile }) {
  const { env, extra } = accountEnv(account);
  const session = `ses_fleet_oc${process.pid}a${account}_${stamp}`.replace(/[^A-Za-z0-9_]/g, '_');
  const args = ['run', ...extra, '--format', 'json', '-m', MODEL, '--auto', '--archived', '--title', title, '-s', session,
    ...(review ? ['--agent', 'plan'] : []), prompt];
  return new Promise((done) => {
    // stdin must be closed: `opencode run` appends piped input and waits for it forever.
    const child = spawn(EXE, args, { cwd: REPO, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false;
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const stop = () => {
      try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill(); }
      // Account 1 runs inside the shared background service: killing the client leaves the session working.
      if (account === 1) {
        try { execFileSync(process.execPath, [join(REPO, 'scripts', 'fleet', 'oc-reap.mjs'), `--session=${session}`], { stdio: 'ignore', timeout: 90_000 }); } catch { /* best effort */ }
      }
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { stop(); process.exit(130); });
    const finish = (code) => {
      clearTimeout(timer);
      writeFileSync(runFile, out);
      if (err) writeFileSync(runFile + '.err', err);
      done({ code, timedOut, session, stderr: err, ...readEvents(out.split(/\r?\n/)) });
    };
    child.on('error', (e) => { err += String(e); finish(1); });
    child.on('close', finish);
  });
}

// Muse Ember through the owner's `muse` command. Text mode prints only the final answer.
function runEmber({ prompt, timeoutMs, runFile }) {
  const promptFile = runFile + '.prompt.md';
  writeFileSync(promptFile, prompt);
  const line = `""${MUSE}" exec --model ${EMBER_MODEL} --reasoning-effort max --workspace "${REPO}" --disable-approval --disable-sandbox --no-session-log --prompt-file "${promptFile}""`;
  return new Promise((done) => {
    const child = spawn(process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', line],
      { cwd: REPO, windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, USERPROFILE: HOME, HOME, APPDATA: join(HOME, 'AppData', 'Roaming'), LOCALAPPDATA: join(HOME, 'AppData', 'Local') } });
    let out = '', err = '', timedOut = false;
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const stop = () => { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill(); } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { stop(); process.exit(130); });
    const finish = (code) => {
      clearTimeout(timer);
      writeFileSync(runFile, out);
      if (err) writeFileSync(runFile + '.err', err);
      done({ code, timedOut, stderr: err, answer: out.trim() });
    };
    child.on('error', (e) => { err += String(e); finish(1); });
    child.on('close', finish);
  });
}

async function main(argv) {
  const o = parseArgs(argv);
  const task = [o.file ? readFileSync(resolve(o.file), 'utf8') : '', ...o.task].filter(Boolean).join('\n\n').trim();
  if (!task) throw new Error('usage: node scripts/fleet/oc.mjs [--review] [--file=prompt.md] "<task>"');
  if (!existsSync(EXE)) throw new Error('OpenCode 2 CLI not found at ' + EXE);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const title = (o.title || (o.review ? 'review ' : 'task ') + task.split('\n')[0]).slice(0, 60);
  const runs = join(DIR, 'runs');
  mkdirSync(runs, { recursive: true });
  let prompt = o.raw ? task : [...(o.review ? REVIEW_RULES : RULES), '', task].join('\n');
  // Windows caps a command line near 32k characters; hand long prompts over as a file.
  if (prompt.length > 16_000) {
    const file = join(runs, `${stamp}-${process.pid}.prompt.md`);
    writeFileSync(file, prompt);
    prompt = `Read the file ${file} in full and follow it exactly.`;
  }
  const release = await takeSlot(title);
  const t0 = Date.now();
  try {
    if (o.ember) {
      const r = await runEmber({ prompt, timeoutMs: o.timeoutMin * 60_000, runFile: join(runs, `${stamp}-${process.pid}-ember.txt`) });
      const ok = r.code === 0 && !!r.answer;
      if (r.answer) console.log(r.answer);
      else console.error(r.stderr.slice(-1500));
      console.error(`[oc] muse ember · ${r.timedOut ? 'TIMED OUT' : ok ? 'answered' : 'FAILED'} in ${Math.round((Date.now() - t0) / 1000)} s`);
      process.exitCode = r.timedOut ? 124 : ok ? 0 : 1;
      return;
    }
    let account = o.account || await nextAccount();
    let result;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const runFile = join(runs, `${stamp}-${process.pid}-a${account}.jsonl`);
      result = await runOnce({ account, prompt, review: o.review, title, timeoutMs: o.timeoutMin * 60_000, stamp, runFile });
      const limited = result.code !== 0 && RATE_LIMIT.test(result.stderr + result.errors.join(' '));
      if (!limited || o.account || attempt === 2) break;
      process.stderr.write(`[oc] account ${account} is rate limited; using the other account\n`);
      account = account === 1 ? 2 : 1;
    }
    if (result.answer) console.log(result.answer);
    if (result.errors.length) console.error(result.errors.join('\n'));
    const ok = result.code === 0 && !!result.answer;
    if (!ok && !result.answer) console.error(result.stderr.slice(-1500));
    console.error(`[oc] account ${account} · ${result.timedOut ? 'TIMED OUT' : ok ? 'answered' : 'FAILED'} in ${Math.round((Date.now() - t0) / 1000)} s · ${result.tools} tool calls · ${result.tokensIn} in / ${result.tokensOut} out · ${result.session}`);
    process.exitCode = result.timedOut ? 124 : ok ? 0 : 1;
  } finally {
    release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
