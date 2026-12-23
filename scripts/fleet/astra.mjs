#!/usr/bin/env node
// astra: GPT-6.3 Astra through Codex, on the owner's Codex subscription (owner, 22 Dec). Astra writes the
// player-facing words, does frontend and 3D, and is the second opinion on plans.
//
//   node scripts/fleet/astra.mjs --effort=high --review "<what to check>"
//   node scripts/fleet/astra.mjs --effort=medium --file=<prompt.md> [--timeout-min=60]
//   node scripts/fleet/astra.mjs --effort=high --plan --file=<question.md>     thinks and answers, edits nothing
//
// Prints the final answer on stdout; the event log goes under .devshots/fleet/astra/runs/.
// At most 3 Astra runs at once and only with >=3 GiB free RAM (machine safety).
import { spawn, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { freemem, homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIR = join(REPO, '.devshots', 'fleet', 'astra');
const HOME = process.env.SPACEFACE_REAL_HOME || (existsSync('C:\\Users\\93rob\\.config\\opencode') ? 'C:\\Users\\93rob' : homedir());
// The desktop app ships the only Codex new enough for Astra. WindowsApps cannot be listed, so ask the package.
function codexExe() {
  if (process.env.SPACEFACE_CODEX_EXE) return process.env.SPACEFACE_CODEX_EXE;
  const cache = join(REPO, '.devshots', 'fleet', 'codex-exe.txt');
  try { const p = readFileSync(cache, 'utf8').trim(); if (p && existsSync(p)) return p; } catch { /* no cache yet */ }
  const loc = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation'],
  { encoding: 'utf8', timeout: 30_000, windowsHide: true }).trim();
  const exe = join(loc, 'app', 'resources', 'codex.exe');
  if (!loc || !existsSync(exe)) throw new Error('No desktop Codex found; Astra needs it.');
  try { mkdirSync(dirname(cache), { recursive: true }); writeFileSync(cache, exe); } catch { /* cache is optional */ }
  return exe;
}
export const BASE_MODEL = 'gpt-6.3-astra';

const BUILD_RULES = [
  'You are an Astra builder lane for the SpaceFace game repository (current folder). Other agents are editing this folder right now.',
  'The files the task names say where the work is; edit another when a player would not meet the change without it. Never run git reset, restore, checkout, switch, stash, clean, merge, rebase, pull or push. When your checks pass, commit only your own files by path (git commit -m "<what the player gets>" -- <paths>).',
  'A thing that is made but not reachable in the ordinary game is not done. Wire it in, and delete what it replaces.',
  'Run tests only one small group at a time through: node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=1 <test files>. If the host reports memory pressure, stop testing and say so in the receipt.',
  'Look at your work: node scripts/ui-bench.mjs --shot=<id> for screens, scripts/engine/world-stills.mjs or the forge renders for models. ui-bench stills run directly with node; do not wrap them in game-lock. Never boot the whole game and never run the whole suite. Write no report files.',
  'Player text is short and dry. No helper lines, no captions that explain the obvious.',
  'Finish with a short plain report: what a player now gets, exact paths, and anything you noticed that would make the game better.',
];
const PLAN_RULES = [
  'You are the second director of SpaceFace (current folder). Read whatever you need. Do NOT edit, create, delete or commit anything.',
  'Judge by what a player sees, does and feels. Disagree when you disagree. Decide; do not survey.',
];
const REVIEW_RULES = [
  'You are an adversarial Astra reviewer for the SpaceFace game repository (current folder). Do NOT edit, create, delete or commit anything except the review file the task names.',
  'Try to prove the change is wrong or incomplete on the route a player actually takes: a caller left unmigrated, a consumer that reads a different instant or owner, a lost input, a crash, a corrupt save, added frame cost.',
  'Report only findings with a player-visible consequence, each with file:line evidence and the concrete failing case. If there is none, answer exactly: No blocking findings.',
];

export function parseArgs(argv) {
  const o = { review: false, plan: false, effort: 'high', timeoutMin: 45, title: '', file: '', task: [] };
  for (const a of argv) {
    const [k, v = ''] = a.startsWith('--') ? a.split(/=(.*)/s) : [null];
    if (k === '--review') o.review = true;
    else if (k === '--plan') o.plan = true;
    else if (k === '--effort') o.effort = v;
    else if (k === '--timeout-min') o.timeoutMin = Number(v);
    else if (k === '--title') o.title = v;
    else if (k === '--file') o.file = v;
    else if (k) throw new Error(`unknown option ${k}`);
    else o.task.push(a);
  }
  if (!['xhigh', 'high', 'medium'].includes(o.effort)) throw new Error('--effort must be xhigh, high or medium');
  if (!(o.timeoutMin > 0)) throw new Error('--timeout-min must be positive');
  return o;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

async function takeSlot(label) {
  const slots = join(DIR, 'slots');
  mkdirSync(slots, { recursive: true });
  const started = Date.now();
  for (;;) {
    if (freemem() >= 3 * 1024 ** 3) {
      for (let i = 0; i < 3; i++) {
        const f = join(slots, `slot-${i}.json`);
        try { if (!alive(JSON.parse(readFileSync(f, 'utf8')).pid)) unlinkSync(f); } catch { /* empty */ }
        let fd;
        try { fd = openSync(f, 'wx'); } catch { continue; }
        writeSync(fd, JSON.stringify({ pid: process.pid, label, at: new Date().toISOString() }));
        closeSync(fd);
        const release = () => { try { unlinkSync(f); } catch { /* gone */ } };
        process.once('exit', release);
        return release;
      }
    }
    if (Date.now() - started > 45 * 60_000) throw new Error('waited 45 minutes for an Astra slot');
    await sleep(5000);
  }
}

// One JSON event per line; the answer is the last agent message.
export function readEvents(lines) {
  let answer = '', tools = 0, tokensIn = 0, tokensOut = 0, session = '';
  const errors = [];
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'thread.started') session = e.thread_id || '';
    else if (e.type === 'item.completed' && e.item?.type === 'agent_message') answer = String(e.item.text || '').trim();
    else if (e.type === 'item.completed') tools++;
    else if (e.type === 'turn.completed') { tokensIn += e.usage?.input_tokens || 0; tokensOut += e.usage?.output_tokens || 0; }
    else if (e.type === 'error' || e.type === 'turn.failed') errors.push(JSON.stringify(e.error ?? e).slice(0, 600));
  }
  return { answer, errors, tokensIn, tokensOut, tools, session };
}

function runOnce({ prompt, timeoutMs, runFile, effort }) {
  const args = ['exec', '--ignore-user-config', '--enable', 'image_generation', '--json', '-m', BASE_MODEL, '-c', `model_reasoning_effort="${effort}"`,
    '-s', 'danger-full-access', '-C', REPO, '-'];   // Windows workspace-write falls back to read-only
  return new Promise((done) => {
    const child = spawn(codexExe(), args, { cwd: REPO, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false;
    child.stdin.end(prompt);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const stop = () => { try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { child.kill(); } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { stop(); process.exit(130); });
    const finish = (code) => {
      clearTimeout(timer);
      writeFileSync(runFile, out);
      if (err) writeFileSync(runFile + '.err', err);
      done({ code, timedOut, stderr: err, ...readEvents(out.split(/\r?\n/)) });
    };
    child.on('error', (e) => { err += String(e); finish(1); });
    child.on('close', finish);
  });
}

async function main(argv) {
  const o = parseArgs(argv);
  const task = [o.file ? readFileSync(resolve(o.file), 'utf8') : '', ...o.task].filter(Boolean).join('\n\n').trim();
  if (!task) throw new Error('usage: node scripts/fleet/astra.mjs --effort=high|medium [--review] [--file=prompt.md] [--timeout-min=45] "<task>"');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const title = (o.title || (o.review ? 'astra review ' : 'astra ') + task.split('\n')[0]).slice(0, 60);
  const runs = join(DIR, 'runs');
  mkdirSync(runs, { recursive: true });
  const prompt = [...(o.plan ? PLAN_RULES : o.review ? REVIEW_RULES : BUILD_RULES), '', task].join('\n');
  const release = await takeSlot(title);
  const t0 = Date.now();
  try {
    const runFile = join(runs, `${stamp}-${process.pid}.jsonl`);
    const result = await runOnce({ prompt, timeoutMs: o.timeoutMin * 60_000, runFile, effort: o.effort });
    if (result.answer) console.log(result.answer);
    if (result.errors.length) console.error(result.errors.join('\n'));
    const ok = result.code === 0 && !!result.answer;
    if (!ok && !result.answer) console.error(result.stderr.slice(-1500));
    console.error(`[astra] gpt-6.3-astra ${o.effort} · ${result.timedOut ? 'TIMED OUT' : ok ? 'answered' : 'FAILED'} in ${Math.round((Date.now() - t0) / 1000)} s · ${result.tools} tool calls · ${result.tokensIn} in / ${result.tokensOut} out · ${result.session}`);
    process.exitCode = result.timedOut ? 124 : ok ? 0 : 1;
  } finally {
    release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
