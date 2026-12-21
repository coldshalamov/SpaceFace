#!/usr/bin/env node
// Fleet runner: hand one packet to one outside agent, headless, and keep its log.
//
//   node scripts/fleet/run.mjs <PACKET-ID> <backend> [--timeout-min=90]
//   node scripts/fleet/run.mjs --list            (packets and their queue status)
//
// Backends:
//   devin1 | devin2 | devin3   Devin CLI, SWE-2.1 Max (owner 2026-11-28), one Windows profile each (acct1..acct3)
//   sonnet1 | sonnet2          Devin CLI on acct1/acct2 with Claude Sonnet 5.5 High — frontend packets ([FE]).
//   fusion1..fusion6           Devin CLI LOCAL on acct3, Fusion: Gemini 4 Neon XHigh + SWE-2.1 sidekick (owner 12-07:
//                              acct3 has full usage until it ends 12-08; spend it). Never Devin cloud.
//   deepseek | deepseek2       OpenCode 2.x, opencode-go/deepseek-v4.1-flash#max (the coder/reviewer; vision); deepseek2 = go2 account
//   hungerg | hungerg2         OpenCode 2.x, opencode-go/hungerg-free (free; strongest of the OpenCode seats at 3D
//                              work; no reasoning variants). hungerg = the shared background service (account 1),
//                              hungerg2 = the go2 profile below (account 2) — alternate them to spread rate limits.
//                              deepseek and savant run on the shared background service = the OWNER'S OWN OpenCode Go account
//                              (much higher tokens/s and concurrency). Only hungerg2 uses the private --standalone go2 profile
//                              (~/opencode-profiles/go2/go.key, a second account, kept outside the repo).
//                              Every OpenCode run gets its own session id (ses_…), so a resume never picks up another
//                              lane's session.
//   savant                     OpenCode 2.x, opencode-go/subq-savant-1.4-free on the owner's own account: 4M-token context,
//                              ~2K tokens/s. The whole-area reader: structural surveys, cross-file reviews, large refactors.
//   flash                      Antigravity (agy), gemini-4-carbon-high (Gemini 3.8 Flash retired 2026-12-06)
//   codex                      Codex 0.167, gpt-6.2-sol high — the senior agent (reviews, architecture, 3D, images)
//   codexro                    the same model for adversarial review/investigation; source edits are rejected
//   terra                      Codex 0.167, gpt-6.1-terra high (owner, 12-10): the faster, cheaper Codex for tier 1-2 builds
//   astra                      Codex, the newest Astra the catalog lists (model slug read from .devshots/fleet/astra-model.txt, written by orchestrator/astra-watch.sh; owner 12-11: the design director)
//   hydrogen                   agy, gemini-4-hydrogen-xhigh — critic/investigator; reads frames (verify its claims)
//   grok | grok46 | dsx        cursor-agent, grok-4.7-high | cursor-grok-4.6-high | deepseek-v41-flash-1017-max
//
// Investigation packets (READ-ONLY, the usual use of hydrogen/grok/dsx): the packet says so; the worker
// writes findings with file:line evidence to its RECEIPT.md and changes no tracked file.
//
// Each run writes .devshots/fleet/runs/<PACKET-ID>.<backend>.<stamp>/ (git-ignored):
//   PROMPT.txt  run.log  RECEIPT.md (written by the worker)  EXIT.json  CHANGED.txt
// Launch it in the background; it exits when the worker exits.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, createWriteStream, readdirSync, unlinkSync } from 'node:fs';
import { join, resolve, dirname, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readClaim, stale } from '../lib/gameLockOwnership.mjs';
import { cardApplied, classifyAgyExit, classifyQuotaOut, nextWaitSliceMs, decideAfterExit, receiptIsDone, isZcodeBackend, zcodeConfigFor, isQuotaExhaustedText, zcodeTimeoutSec, ZCODE_RESUME_PROMPT } from './zcode-policy.mjs';
import { fleetMemoryPressure, withFleetHostAdmission } from './host-admission.mjs';
import { receiptBlocksFailover, writeFallbackReceipt } from './fallback-receipt.mjs';
import { jobForPacket, landingChecker, packetTextForJob } from '../../plans/first-hour/fh2-status.mjs';
import { clearFailoverForLandedReceipt, createEmberRateLimitScanner, decideEmberFailover, EMBER_END_FAILOVER_HITS, EMBER_FAILOVER_HITS, shouldResumeOnLimit } from './run-policy.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PACKETS = join(REPO, 'design', 'program', 'fleet', 'packets');
const FLEET = join(REPO, '.devshots', 'fleet');
const RUNS = join(FLEET, 'runs');
const REAL_HOME = existsSync('C:\\Users\\93rob\\.config\\opencode') ? 'C:\\Users\\93rob' : (process.env.USERPROFILE || 'C:\\Users\\93rob');
const HOME = REAL_HOME;
const BASH = 'C:\\Program Files\\Git\\bin\\bash.exe';
const OPENCODE = existsSync(join(REAL_HOME, 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'))
  ? join(REAL_HOME, 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe')
  : join(REAL_HOME, '.opencode', 'bin', 'opencode.exe');
const AGY = join(HOME, 'AppData', 'Local', 'agy', 'bin', 'agy.exe');
const CURSOR = join(HOME, 'AppData', 'Local', 'cursor-agent', 'cursor-agent.cmd');
const MUSE = join(HOME, 'AppData', 'Local', 'Programs', 'muse', 'muse.cmd');
const CODEX_JS = join(HOME, 'AppData', 'Roaming', 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
// Director 12-13: every fleet run makes sure the memory watchdog is up. host-guard.ps1 holds a
// machine-wide mutex, so a second start exits at once; this costs one hidden process start per run.
function ensureHostGuard() {
  if (process.platform !== 'win32' || process.env.SPACEFACE_NO_HOST_GUARD) return;
  try {
    const guard = join(REPO, 'scripts', 'fleet', 'host-guard.ps1');
    if (!existsSync(guard)) return;
    spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', guard],
      { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch { /* the guard is a safety net; a failed start never blocks a run */ }
}
ensureHostGuard();

// Owner 12-13: GPT-6.3 Astra needs the newer Codex the desktop app ships (0.177+); the npm shim (0.167) rejects it.
// Use the newest installed desktop codex.exe for every Codex backend, falling back to the npm shim.
// WindowsApps cannot be listed by a normal user, but a known path inside it opens; ask the app package for it.
function desktopCodexExe() {
  if (process.env.SPACEFACE_CODEX_EXE && existsSync(process.env.SPACEFACE_CODEX_EXE)) return process.env.SPACEFACE_CODEX_EXE;
  const cache = join(REPO, '.devshots', 'fleet', 'codex-exe.txt');
  try { const p = readFileSync(cache, 'utf8').trim(); if (p && existsSync(p)) return p; } catch { /* no cache yet */ }
  try {
    const loc = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      '(Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1).InstallLocation'],
    { encoding: 'utf8', timeout: 20000, windowsHide: true }).trim();
    const exe = loc ? join(loc, 'app', 'resources', 'codex.exe') : '';
    if (exe && existsSync(exe)) { try { writeFileSync(cache, exe); } catch { /* cache is optional */ } return exe; }
  } catch { /* no desktop app: use the npm shim */ }
  return null;
}
function astraModel() { try { const m = readFileSync(join(REPO, '.devshots', 'fleet', 'astra-model.txt'), 'utf8').trim(); if (m) return m; } catch { /* not found yet */ } return 'gpt-6.3-astra'; }

const args = process.argv.slice(2);
if (args[0] === '--list') {
  for (const f of readdirSync(PACKETS).filter((n) => n.endsWith('.md')).sort()) console.log(f.replace(/\.md$/, ''));
  process.exit(0);
}
const [packetId, backend] = args;
// zcode lines get hours: a 5-hour usage window must not eat the packet's budget (owner 2026-12-08).
// Ember failover (12-10): the free Ember 1.1 routes each carry their own rate limit. When one throttles, the run hands
// the packet to the next untried route (fresh start that keeps the working-tree diff) instead of retrying in place.
// The two OpenCode Go routes answer "Model unavailable" since 12-17, so the working routes (muse CLI, cursor-agent) come first.
const EMBER_ROUTES = ['muse11', 'ember11c', 'ember11', 'ember11b'];
const failoverFrom = (args.find((a) => a.startsWith('--failover-from=')) || '').split('=')[1] || '';
const triedRoutes = new Set([...((args.find((a) => a.startsWith('--tried=')) || '').split('=')[1] || '').split(',').filter(Boolean), backend]);
const nextEmberRoute = () => (EMBER_ROUTES.includes(backend) ? EMBER_ROUTES.find((r) => !triedRoutes.has(r)) : undefined);
const timeoutMin = Math.max(Number((args.find((a) => a.startsWith('--timeout-min=')) || '=90').split('=')[1]), isZcodeBackend(backend) ? 600 : 0);
if (!packetId || !backend) {
  console.error('usage: node scripts/fleet/run.mjs <PACKET-ID> <opus55|ember11c|devin1|devin2|devin3|sonnet1|sonnet2|fusion1..fusion6|deepseek|deepseek2|savant|hungerg|hungerg2|ember|wonder|glm|zcode|zcode54|neon1|neon2|flash|codex|codexro|hydrogen|grok|grok46|dsx> [--timeout-min=90]');
  process.exit(2);
}
const packetPath = join(PACKETS, `${packetId}.md`);
let generatedHere = false;
let generatedText = null;
if (!existsSync(packetPath)) {
  // STRUCT-7: no packet file on disk — generate it from the job row, then fall through to
  // the same header validation below as a hand-written packet. The file is written because
  // the worker prompt tells the agent to read it. An existing packet is read exactly as
  // before and never regenerated, so active packets, fallback receipts and budgets hold.
  let generated = null;
  if (/^[\w.\-]+$/.test(packetId) && packetId !== '.' && packetId !== '..') {
    try {
      const plan = JSON.parse(readFileSync(join(REPO, 'plans', 'first-hour', 'fh2-jobs.json'), 'utf8'));
      const jobs = Array.isArray(plan) ? plan : plan.briefs;
      const job = jobForPacket(jobs, packetId);
      // Mirror the fh2-status --packet guard: a landed, absorbed or superseded row is terminal, so a
      // retired packet file must never regenerate here and launch a worker on landed work.
      // Claimed-not-landed rows still generate (isLanded stays false until deletes/ratchets hold).
      if (job && !job.absorbedInto && !job.supersededBy && !landingChecker(jobs).isLanded(job)) generated = packetTextForJob(job, {
        packetId,
        readBrief: (brief) => { try { return readFileSync(join(REPO, brief), 'utf8'); } catch { return null; } },
      });
    } catch { generated = null; }
  }
  if (!generated) { console.error(`no packet ${packetPath}`); process.exit(2); }
  mkdirSync(PACKETS, { recursive: true });
  try {
    writeFileSync(packetPath, generated, { flag: 'wx' });
    generatedHere = true;
    generatedText = generated;
    console.error(`[fleet] generated packet ${packetId}.md from its job row`);
  } catch (error) {
    if (!error || error.code !== 'EEXIST') throw error;
    // Lost the generation race: another launch (or a hand-written packet) created the
    // file while this one was generating. generatedHere stays false, so the file below
    // is read as hand-written and a deferred loser never unlinks what it did not create.
  }
}
// Owner 2026-12-04: no measure-only jobs. A packet must say what it changes, the number it moves and its budget,
// so a worker can never spend days capturing without changing the game. READ-ONLY investigation packets for the
// lead's design work state `Read-only` and still need a Budget line.
let packetBudgetMin = null;
{
  const text = readFileSync(packetPath, 'utf8');
  packetBudgetMin = (() => {
    const m = /Budget:\**\s*([0-9]+(?:\.[0-9]+)?)\s*(hours?|hrs?|minutes?|mins?|h|m)?\b/i.exec(text);
    if (!m) return null;
    const n = Number(m[1]);
    return m[2] && /^h/i.test(m[2]) ? n * 60 : n;
  })();
  const has = (label) => new RegExp(`^\\s*(?:[-*]\\s*)?\\**${label}\\**\\s*:`, 'im').test(text);
  const readOnly = /read-only/i.test(text);
  const missing = ['Budget', ...(readOnly ? [] : ['Changes', 'Number'])].filter((l) => !has(l));
  if (missing.length) {
    console.error(`packet ${packetId} refused: missing ${missing.map((l) => `"${l}:"`).join(', ')} line(s). ` +
      'Every job states what it Changes, the Number it must move, and its Budget (time or runs). See AGENTS.md "Spend effort on changes, not proof".');
    process.exit(2);
  }
}

// Machine safety (owner, 2026-11-11: two crashes under load): at most MAX_ACTIVE workers at once.
let MAX_ACTIVE = Number(process.env.FLEET_MAX_ACTIVE || 4);
// The director can raise the cap for queued chains at runtime: .devshots/fleet/max-active.txt holds a
// number; the larger of it and the env value wins (owner 2026-11-23: keep every seat busy).
try {
  const fileCap = Number(readFileSync(join(FLEET, 'max-active.txt'), 'utf8').trim());
  if (fileCap > MAX_ACTIVE) MAX_ACTIVE = fileCap;
} catch { /* no override */ }
const ACTIVE = join(FLEET, 'active');
mkdirSync(ACTIVE, { recursive: true });
const activeName = `${packetId}.${backend}.json`;
const activeFile = join(ACTIVE, activeName);
function reserveWorker({ resume = false, timeoutMs } = {}) {
  return withFleetHostAdmission(FLEET, memory => {
    const live = [];
    for (const name of readdirSync(ACTIVE)) {
      if (!name.endsWith('.json')) continue;
      const path = join(ACTIVE, name);
      const owner = readClaim(path)?.owner;
      if (stale(owner)) {
        try { unlinkSync(path); } catch { /* already gone */ }
      } else {
        live.push({ ...owner, name });
      }
    }
    const current = live.find(worker => worker.name === activeName);
    if (resume) {
      if (current?.pid !== process.pid) throw new Error('lost this worker’s active marker during provider backoff');
    } else {
      if (current) return `${packetId} is already running on ${backend}.`;
      if (live.length >= MAX_ACTIVE) return `${live.length} workers already running; the cap is ${MAX_ACTIVE}.`;
    }
    const pressure = memory && fleetMemoryPressure(memory, live.filter(worker => worker !== current));
    if (pressure) return pressure;
    const now = Date.now();
    try {
      writeFileSync(activeFile, JSON.stringify({ pid: process.pid, at: current?.at ?? now, startingAt: now }), {
        flag: resume ? 'w' : 'wx',
      });
    } catch (error) {
      if (error.code === 'EEXIST') return `${packetId} is already being reserved on ${backend}.`;
      throw error;
    }
    return null;
  }, timeoutMs);
}
const deferred = await reserveWorker();
if (deferred) {
  // A deferred first launch leaves no generated packet behind: the relaunch must
  // regenerate from the (possibly amended) row, not read this stale file as hand-written.
  // Only bytes this launch still owns may go: a hand edit made while admission waited
  // owns the file now, and a live marker for this packet means a duplicate launch on
  // another backend reserved successfully and its worker may still read the packet.
  if (generatedHere) {
    let untouched = false;
    try { untouched = generatedText !== null && readFileSync(packetPath, 'utf8') === generatedText; } catch { /* already gone */ }
    let liveMarker = false;
    if (untouched) {
      try {
        for (const name of readdirSync(ACTIVE)) {
          if (!name.startsWith(`${packetId}.`) || !name.endsWith('.json')) continue;
          if (!stale(readClaim(join(ACTIVE, name))?.owner)) { liveMarker = true; break; }
        }
      } catch { /* no readable active dir: no live marker */ }
    }
    if (untouched && !liveMarker) { try { unlinkSync(packetPath); } catch { /* already gone */ } }
  }
  console.error(`[fleet] launch deferred · ${deferred} Try again after headroom or a slot frees up.`);
  process.exit(4);
}
process.on('exit', () => {
  try { if (readClaim(activeFile)?.owner?.pid === process.pid) unlinkSync(activeFile); } catch { /* gone */ }
});

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = join(RUNS, `${packetId}.${backend}.${stamp}`);
mkdirSync(runDir, { recursive: true });
const receiptRel = `.devshots/fleet/runs/${packetId}.${backend}.${stamp}/RECEIPT.md`;
// OpenCode seats: max reasoning where the model offers variants (owner 2026-11-30: always the maximum).
const OPENCODE_MODELS = {
  deepseek: 'opencode-go/deepseek-v4.1-flash#max',
  // The same DeepSeek on the second OpenCode Go account (go2 profile; owner 12-14: round-robin the two free accounts).
  deepseek2: 'opencode-go/deepseek-v4.1-flash#max',
  hungerg: 'opencode-go/hungerg-free',
  hungerg2: 'opencode-go/hungerg-free',
  // Claude Opus 5.5 through OpenCode's Anthropic provider (owner 12-17), run at medium effort for review and hard jobs.
  opus55: 'anthropic/claude-opus-5-5#medium', // the 2.x CLI takes effort as a #suffix on the model, like the #max DeepSeek routes
  savant: 'opencode-go/subq-savant-1.4-free',
  // Muse Ember 1.1 on the owner's OpenCode Go account (owner 2026-12-09; probe answered 08:30). Fast and free; good for
  // tier 1-2 jobs with exact files, reviews and sweeps. Not for 3D look work (Sonnet only).
  ember11: 'opencode-go/muse-ember-1.1-free',
  // The same model on the second OpenCode Go account (go2 profile), so Ember work spreads across two rate limits (12-10).
  ember11b: 'opencode-go/muse-ember-1.1-free',
  // The same model through the owner's own Muse API key (provider "muse" in the global OpenCode config; key file outside
  // the repo). Works once the Muse team billing is set up (12-10: billing_not_configured).
  ember11m: 'muse/muse-ember-1.1',
};
// Seats that run on a private profile (own data + config dirs, own Go key) instead of the shared service.
// deepseek and savant are NOT here: they use the shared background service, which holds the owner's own OpenCode Go
// account (verified 2026-12-07 with the 2.x CLI: `opencode run -m opencode-go/<model>` with no --standalone).
const OPENCODE_PROFILE = { hungerg2: 'go2', ember11b: 'go2', deepseek2: 'go2' };
// Ember runs always get their own private server (12-10): on the shared desktop service a killed or failed-over run
// left its session retrying server-side, burning the rate limit and showing as stalled in the OpenCode app.
function opencodeProfileArgs() { return (OPENCODE_PROFILE[backend] || EMBER_ROUTES.includes(backend)) ? ['--standalone'] : []; }
// OpenCode requires session ids that start with "ses".
const OPENCODE_SESSION = `ses_fleet_${packetId}_${stamp}`.replace(/[^A-Za-z0-9_]/g, '_');

const budgetMinForPrompt = packetBudgetMin || timeoutMin;
const receiptSkeletonMin = Math.max(1, Math.round(budgetMinForPrompt * 0.25));
const receiptStopMin = Math.max(receiptSkeletonMin, Math.round(budgetMinForPrompt * 0.8));
const HELPER = `DEEPSEEK HELPERS (owner 2026-12-15): for grunt sub-work (mechanical migrations, sweeps, fixtures) or an adversarial review of your own diff, run \`node scripts/fleet/oc.mjs "<exact task and files>"\` or \`node scripts/fleet/oc.mjs --review "<what to check>"\`. It runs DeepSeek V4.1 Flash on the owner's two Go accounts in turn. The smallest narrow jobs (an exact rename, a grep sweep, a mechanical edit in named files) go to Muse Ember 1.1 with \`--ember\`. You own its result: read its diff before you keep it. Reviews often take 10-15 minutes, so run one in the background and keep the default time limit. No frontend, visual or art judgement to DeepSeek; never two writers on one file.`;
// Foundation packets (fnd-next briefs): BUILD-RULES owns them. Workers never commit; the director reviews and integrates.
const foundationPrompt = () => [
  `You are a worker on the SpaceFace game repository (current folder). Other agents are editing it right now.`,
  `Step 1: read AGENTS.md, then plans/first-hour/foundation/BUILD-RULES.md (you are a "Worker"; those rules beat any older protocol).`,
  `Step 2: read design/program/fleet/packets/${packetId}.md in full. It is your whole job: finish all of it, wired into the ordinary player route, with the replaced code deleted.`,
  `Step 3: write your receipt to ${receiptRel} with a first line "Result: DONE | PARTIAL | FAILED", then: what the player now gets, exact files changed, code deleted, checks run with their output, decisions you made, what you could not verify, what is left, and anything wrong you noticed outside your files (heading "Wonky").`,
  `Do NOT git commit, push, or run scripts/fleet/precheck.mjs: the director reviews your diff and integrates it. Never git reset/restore/checkout/stash/clean/merge/rebase. Edit only the files the packet lists under Changes; if you truly need another, check \`git diff -- <it>\` first, make the smallest edit, and say so at the top of the receipt. Keep each file's line endings.`,
  `MACHINE SAFETY: every test or sim check runs through \`node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>\`, one at a time. Never boot the game, Electron or a browser, never build a release, never run the whole suite, never kill a process you did not start.`,
  HELPER,
  `RECEIPT DISCIPLINE: your budget is ${budgetMinForPrompt} minutes. Write RECEIPT.md as a skeleton at minute ${receiptSkeletonMin} and keep it current; at minute ${receiptStopMin} stop starting new work, make what you have coherent and passing, and finish the receipt.`,
  `Work until the packet is finished or genuinely blocked. Do not ask questions; nobody will answer.`,
].join('\n');
const prompt = packetId.startsWith('FND-') ? foundationPrompt() : [
  `You are a worker on the SpaceFace game repository (current folder).`,
  `Step 1: read AGENTS.md, then design/program/fleet/PROTOCOL.md in full.`,
  `Step 2: read design/program/fleet/packets/${packetId}.md in full. It is your whole job: do all of it.`,
  `Step 3: write your receipt to ${receiptRel} using the protocol's headings.`,
  `RECEIPT DISCIPLINE: your budget for this packet is ${budgetMinForPrompt} minutes. Write RECEIPT.md as a skeleton at the 25% mark (minute ${receiptSkeletonMin}: Result: PARTIAL, what you have found or changed so far) and update it as you go; at the 80% mark (minute ${receiptStopMin}) stop starting new work, commit what is green, and finish the receipt. A run with no receipt counts as lost.`,
  `MACHINE SAFETY: only a FULL game boot (check:play-route, gate:show, check:playable, player-truth, Electron) goes through node scripts/fleet/game-lock.mjs run -- <command>. Tests, check:sim:quick, replays and ui-bench stills run directly, never through the lock and never waiting on anyone (owner 12-10: agents must not queue). Seats run npm run -s check:sim:quick, not the full check:sim.`,
  `WONKINESS CHECKLIST (owner 12-07): while you work, note anything in the game that looks, reads, feels or behaves weird OUTSIDE your packet (a wrong word, a mark in the wrong place, a dead control, a stutter, two systems doing one job, a leftover from a deleted feature). Do not fix it (another agent may own that file). Append one JSON line per item to .devshots/codex/deep-review/sweep-0107/rows/wonky.jsonl: {"by":"${packetId}","where":"<file:line, screen or frame path>","playerSees":"<what a player meets>","why":"<why it is wrong>","severity":"A|B|C"}. Also list them under a "Wonky" heading in your receipt. The lead and the advisor turn that list into one plan.`,
  `PRECHECK (GATE-3D): after your last commit run \`node scripts/fleet/precheck.mjs --commit=$(git rev-parse HEAD)\`; if it fails on your files, fix and commit again; paste its output in the receipt.`,
  HELPER,
  `Work until the packet is finished or genuinely blocked. Do not ask questions; nobody will answer.`,
  ...(failoverFrom ?[`TAKEOVER: a previous builder on seat ${failoverFrom} started this packet and was stopped by a rate limit. Before anything else run \`git status --short\` and \`git diff\` on the files this packet names, keep what is right, and finish the packet.`] : []),
  ...(backend === 'deepseek' || backend === 'deepseek2' ? [`PARALLEL SUBAGENTS: you have a \`subagent\` tool and the account handles heavy concurrency. After reading the packet, split it into independent pieces and run them as parallel subagents in one step. Give each subagent its exact files and exact instructions, and never let two touch the same file. Do not spawn more than 6 at once, and do not run game boots in subagents. Then integrate their work yourself, run the packet's checks, commit by exact path if the packet says to, and write the receipt. Tiny packets need no split.`] : []),
].join('\n');
writeFileSync(join(runDir, 'PROMPT.txt'), prompt);

function gitStatus() {
  try { return execFileSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }); } catch { return ''; }
}
function gitHead() {
  try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim(); } catch { return ''; }
}
const before = gitStatus();
const headBefore = gitHead();

let cmd; let cmdArgs;
const env = {
  ...process.env,
  FLEET_PROMPT: prompt,
  USERPROFILE: REAL_HOME,
  HOME: REAL_HOME,
  APPDATA: join(REAL_HOME, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(REAL_HOME, 'AppData', 'Local'),
};
// Owner 12-17: agents get the git guard first on PATH. It refuses `git log --all` and unbounded `-S`/`-G` pickaxe
// searches (they swapped this laptop) and hands every other git call straight to the real git.
{
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  env[key] = `${join(REPO, 'scripts', 'fleet', 'shims')}${delimiter}${env[key] || ''}`;
}
if (OPENCODE_PROFILE[backend]) {
  const prof = join(REAL_HOME, 'opencode-profiles', OPENCODE_PROFILE[backend]);
  env.XDG_DATA_HOME = join(prof, 'data');
  env.XDG_CONFIG_HOME = join(prof, 'config');
  try { env.OCGO_KEY = readFileSync(join(prof, 'go.key'), 'utf8').trim(); }
  catch { console.error(`[fleet] ${backend}: missing ${join(prof, 'go.key')}`); process.exit(2); }
}
// fusion1..fusion6 (owner 12-07): Devin LOCAL "Fusion" — Gemini 4 Neon XHigh leads, SWE-2.1 is its sidekick
// (the highest sidekick tier Devin offers). Only acct3 (robingattis93, the Pro plan) may run Fusion; acct1/acct2
// answer "Upgrade to Pro". Never --cloud. Several seats share acct3, so a resume cannot use -c (it would pick up
// whichever seat's session was last in this folder): a fusion retry starts fresh and is told to read its own
// partial edits first. Fusion runs in-process (no shared daemon), so killing one run's tree never touches a sibling
// seat and leaves no session working inside a daemon after its client is gone.
const fusion = /^fusion([1-6])$/.exec(backend);
const devin = /^(?:devin([1-4])|sonnet([12]))$/.exec(backend) || (fusion ? [backend, '3', undefined] : null);
const devinAcct = devin ? (devin[1] || devin[2]) : null;
const devinModel = fusion ? 'fusion-gemini-4-neon-xhigh-sidekick-swe-2-1-medium'
  : devin && devin[2] ? 'claude-sonnet-5-5-high' : 'swe-2-1-max';
if (devin) {
  cmd = BASH;
  cmdArgs = ['-lc', `devin-acct acct${devinAcct} -p "$FLEET_PROMPT" --model ${devinModel}${fusion ? ' --process-model in-process' : ''} --permission-mode dangerous --respect-workspace-trust false --export "$FLEET_EXPORT"`];
  env.FLEET_EXPORT = join(runDir, 'transcript.md');
} else if (backend in OPENCODE_MODELS) {
  cmd = OPENCODE;
  cmdArgs = ['run', ...opencodeProfileArgs(), '-m', OPENCODE_MODELS[backend], '--auto', '-s', OPENCODE_SESSION, prompt];
} else if (backend === 'glm') {
  // OpenCode Go, GLM 5.3 at max reasoning (owner 2026-11-20): the default outside coder. No vision.
  cmd = OPENCODE;
  cmdArgs = ['run', '-m', 'opencode-go/glm-5.3#max', '--auto', prompt];
} else if (backend === 'neon1' || backend === 'neon2') {
  // Gemini Neon XHigh via agy under an isolated account profile (owner 2026-11-20): a different mind for
  // second opinions, frontend and frames. neon1 = devteamrob account, neon2 = the owner's account.
  cmd = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
  const acct = backend === 'neon1' ? ['agy1', 'devteamrob.helix@gmail.com'] : ['agy2', '93robingattis@gmail.com'];
  cmdArgs = ['/d', '/s', '/c', join(HOME, 'bin', 'agy-acct.cmd'), acct[0], '--acct', acct[1], '--print',
    // Windows command lines mangle a long quoted prompt: hand agy one line that points at the prompt file.
    `Read the file ${join(runDir, 'PROMPT.txt')} and follow it exactly. Work in ${REPO}.`, '--model', 'gemini-4-neon-xhigh', '--dangerously-skip-permissions', '--output-format', 'text'];
} else if (isZcodeBackend(backend)) {
  // ZCode harness seats (zcode-policy.mjs owns model/provider): `zcode` = GLM 5.3 Flash on
  // the Z.ai individual coding plan; `zcode54` = GLM-5.4 on the Start Plan pool — a separate
  // allowance with its own daily refill, so it can run beside the coding-plan seat.
  // It rewrites CRLF files as LF: check `git diff --stat` on its commits and restore endings if needed.
  // stream-json so the wrapper captures this run's own sessionId from the event stream
  // (parallel zcode seats must never resume each other's sessions by newest-match).
  const zcfg0 = zcodeConfigFor(backend);
  cmd = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
  cmdArgs = ['/d', '/s', '/c', join(HOME, 'bin', 'zcode.cmd'), '-p',
    `Read the file ${join(runDir, 'PROMPT.txt')} and follow it exactly. Work in ${REPO}.`,
    '-m', zcfg0.model, '--provider', zcfg0.provider, '--mode', 'build', '--effort', 'max', '--output-format', 'stream-json', '-C', REPO];
  // Owner 2026-12-08: the CLI's own --keep-going resumed into a still-running turn ("A prompt is already running")
  // and killed runs. The wrapper owns continuation instead (zcode-policy.mjs): only after the process exits, on a
  // limit apply a banked reset card if one exists, else wait for the stated reset +1 min, then `-r <session>`.
} else if (backend === 'codex' || backend === 'codexro' || backend === 'terra' || backend === 'astra') {
  // The senior agent (owner, 2026-11-24): GPT 6.2 Sol, high effort, via the npm codex 0.167 shim
  // (the codex.exe on PATH is an old desktop bundle). Prompt on stdin. Use for hard backend /
  // architecture reviews, batched reviews, 3D/Blender work and image/texture/mockup generation.
  // Review packets are source-read-only by instruction and diff audit, but the Windows shell needs
  // the full-access sandbox to read the local checkout. Implementation packets still stay inside
  // the shared checkout rather than creating worktrees, with exact file ownership doing collision control.
  cmd = process.execPath;
  const sandbox = 'danger-full-access'; // 12-10: Windows workspace-write falls back to read-only and the worker cannot read or write the checkout
  // Owner 12-13: Astra runs at xhigh (the highest real tier). `--effort=<level>` overrides for any Codex backend.
  const effortArg = (args.find((a) => a.startsWith('--effort=')) || '').split('=')[1];
  const effort = effortArg || (backend === 'astra' ? 'xhigh' : 'high');
  const codexExe = desktopCodexExe();
  const codexArgs = ['exec', '--ignore-user-config', '-m', backend === 'astra' ? astraModel() : backend === 'terra' ? 'gpt-6.1-terra' : 'gpt-6.2-sol', '-c', `model_reasoning_effort="${effort}"`, '-s', sandbox, '-C', REPO, '-'];
  if (codexExe) { cmd = codexExe; cmdArgs = codexArgs; } else { cmdArgs = [CODEX_JS, ...codexArgs]; }
} else if (backend === 'flash') {
  cmd = AGY;
  // 2026-12-06: agy retired Gemini 3.8 Flash; Gemini 4 Carbon High is its fast tier now.
  cmdArgs = ['--print', prompt, '--model', 'gemini-4-carbon-high', '--dangerously-skip-permissions', '--output-format', 'text'];
} else if (backend === 'ember' || backend === 'wonder' || backend === 'muse11') {
  // muse CLI (owner 2026-11-30): Ember = fast, heavily RL'd coder, large allowance — grunt work, exploration,
  // reviews; Wonder = the stronger muse model. Not for 3D look work. Max reasoning (owner rule).
  // muse11 (12-10): Ember 1.1 through the muse CLI subscription, a third Ember route beside ember11/ember11b.
  const model = backend === 'muse11' ? 'muse-ember-1.1' : backend === 'ember' ? 'muse-ember-1.0' : 'muse-wonder-1.0-contributor';
  cmd = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
  const promptFile = join(runDir, 'PROMPT.txt');
  const contributor = backend === 'wonder' ? ' --contributor-mode on' : '';
  cmdArgs = ['/d', '/s', '/c', `""${MUSE}" exec --model ${model}${contributor} --reasoning-effort max --workspace "${REPO}" --disable-approval --disable-sandbox --no-session-log --prompt-file "${promptFile}""`];
} else if (backend === 'hydrogen') {
  // Gemini 4 Hydrogen XHigh via agy (owner 2026-11-15: large separate budget). Reads images; good critic and investigator.
  cmd = AGY;
  cmdArgs = ['--print', prompt, '--model', 'gemini-4-hydrogen-xhigh', '--dangerously-skip-permissions', '--output-format', 'text'];
} else if (backend === 'grok' || backend === 'grok46' || backend === 'dsx' || backend === 'ember11c') {
  // cursor-agent (owner 2026-11-15: two large separate buckets). grok = Grok 4.7 High; dsx = DeepSeek V4.1 Flash Max.
  // Launched through cmd.exe with the prompt in an env var: a quoted prompt as an argv word gets split on Windows.
  cmd = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
  // grok46 = Grok 4.6 High (owner 2026-11-23: same bucket as 4.7; 4.7 is bigger, 4.6 may be more coherent).
  const model = backend === 'grok' ? 'grok-4.7-high' : backend === 'grok46' ? 'cursor-grok-4.6-high' : backend === 'ember11c' ? 'muse-ember-1.1' : 'deepseek-v41-flash-1017-max';
  // ember11c (owner 12-17): Muse Ember 1.1 through cursor-agent, a third Ember route beside the muse CLI (muse11).
  cmdArgs = ['/d', '/s', '/c', `""${CURSOR}" -p --force --trust --output-format text --model ${model} --workspace "${REPO}" "%FLEET_PROMPT_LINE%""`];
  env.FLEET_PROMPT_LINE = prompt.replace(/\r?\n/g, ' ').replace(/"/g, "'");
} else {
  console.error(`unknown backend ${backend}`); process.exit(2);
}

const log = createWriteStream(join(runDir, 'run.log'));
const t0 = Date.now();
const deadline = t0 + timeoutMin * 60_000;
const MAX_ATTEMPTS = 12;
let attempt = 0;
let runEnded = false;
let tail = '';

// Devin (and the others) hit short provider rate limits. On a retryable failure, wait and resume
// the same conversation (devin --continue) instead of losing the worker's progress.
// devin-acct starts devin.exe through env.exe, which detaches it from the bash tree, so `taskkill /T` on the
// wrapper misses it (a PERF-04 worker kept editing for 2 h after its timeout). Also kill every process whose
// command line carries this run's stamp — the prompt names the run's receipt path.
function killWorkerTree(child) {
  try { execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { try { child.kill(); } catch { /* gone */ } }
  // An OpenCode run lives in the shared background service: killing the client leaves the session (and its
  // subagents) working. Interrupt it there too.
  if (backend in OPENCODE_MODELS && !OPENCODE_PROFILE[backend]) {
    try { execFileSync(process.execPath, [join(REPO, 'scripts', 'fleet', 'oc-reap.mjs'), `--session=${OPENCODE_SESSION}`], { stdio: 'ignore', timeout: 120_000 }); } catch { /* best effort */ }
  }
  if (process.platform !== 'win32') return;
  try {
    const ps = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${stamp}') -and $_.ProcessId -ne ${process.pid} } | ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }`;
    execFileSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore', timeout: 30_000 });
  } catch { /* best effort */ }
}

async function resumeWorker() {
  const remaining = deadline - Date.now();
  if (remaining <= 0) { finish(124); return; }
  let deferred;
  try {
    deferred = await reserveWorker({ resume: true, timeoutMs: remaining });
  } catch (error) {
    log.write(`\n[fleet] could not reserve the worker for provider retry: ${error.message}\n`);
    finish(1);
    return;
  }
  const left = deadline - Date.now();
  if (left <= 0) { finish(124); return; }
  if (!deferred) { launch(true); return; }
  log.write(`\n[fleet] provider retry deferred · ${deferred}\n`);
  setTimeout(resumeWorker, Math.min(45_000, left));
}

const ZCMD = join(HOME, 'bin', 'zcode.cmd');
const zcfg = () => zcodeConfigFor(backend);
const zcodeJson = (...a) => { try { return JSON.parse(execFileSync(process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', ZCMD, ...a], { encoding: 'utf8', timeout: 60_000, windowsHide: true })); } catch { return null; } };
let zSession = null; let zStart = 0; let zTransient = 0; let zScan = '';
function zcodeFindSession() {
  const list = zcodeJson('sessions', '--json');
  const mine = (Array.isArray(list) ? list : []).filter((x) => x.createdAt >= zStart - 5000 && /PROMPT\.txt|Read the file/.test(x.title || '') && String(x.workspace?.workspacePath || '').toLowerCase() === REPO.toLowerCase().replace(/\//g, '\\'));
  mine.sort((x, y) => y.createdAt - x.createdAt);
  return mine[0]?.sessionId || null;
}
function zcodeBankedCards() { const r = zcodeJson('resets', '--json'); return (r?.fiveHour || []).filter((t) => t > Date.now()).length; }
function zcodeUseCard() { return !!zcodeJson('resets', '--use', 'FIVE_HOUR'); }
// Spend a banked five-hour card and confirm the banked count dropped; a card that did not take is not a reset.
function zcodeApplyCard() {
  const before = zcodeBankedCards();
  if (before < 1) return false;
  zcodeUseCard();
  return cardApplied(before, zcodeBankedCards());
}
// Wait out a usage limit, polling for reset cards every 30 min (they appear at random and expire in ~2 h).
// The wait only ever starts at the limit, so using a card here never wastes one.
async function zcodeWaitForReset(waitMs, useNow, pollCards = true) {
  const until = Date.now() + waitMs;
  if (useNow) {
    const ok = zcodeApplyCard();
    log.write(`[fleet] banked reset applied: ${ok}\n`);
    if (ok) return;
  }
  for (;;) {
    const slice = nextWaitSliceMs(until - Date.now());
    if (slice <= 0) return;
    await new Promise((r) => setTimeout(r, slice));
    if (Date.now() >= until) return;
    if (pollCards && zcodeApplyCard()) { log.write('[fleet] a reset card appeared and was applied\n'); return; }
  }
}

// RECEIPT.md ends a run when its Result line says the job is done; an early PARTIAL receipt with
// no Commit hash keeps the retries going. A receipt with ANY protocol Result plus a landed commit
// hash (even PARTIAL) ends the job: failover and retry/resume must not start another attempt.
function receiptTextNow() {
  try { return readFileSync(join(runDir, 'RECEIPT.md'), 'utf8'); } catch { return ''; }
}
function receiptFinished() {
  return receiptIsDone(receiptTextNow());
}
function receiptHasLandedCommit() {
  return receiptBlocksFailover(receiptTextNow());
}

function launch(resume) {
  attempt += 1;
  let a = cmdArgs;
  if (isZcodeBackend(backend)) {
    if (!zStart) zStart = Date.now();
    if (resume && zSession) a = ['/d', '/s', '/c', ZCMD, '-r', zSession, '-p', ZCODE_RESUME_PROMPT, '-m', zcfg().model, '--provider', zcfg().provider, '--mode', 'build', '--effort', 'max', '--output-format', 'stream-json', '-C', REPO];
    // The CLI's default 1800 s turn cap ended every long run: hand it the run's remaining budget.
    a = [...a, '--timeout', String(zcodeTimeoutSec(deadline - Date.now()))];
  }
  if (resume && fusion) {
    env.FLEET_PROMPT = `${prompt}\n\nA previous attempt at this packet was interrupted. Before anything else, run \`git status --short\` and \`git diff\` on the files this packet names to see what it already changed, keep what is right, and finish the packet. Then write the receipt.`;
  } else if (resume && devin) {
    a = ['-lc', `devin-acct acct${devinAcct} -c -p "Continue the packet exactly where you left off. Finish it, then write the receipt." --model ${devinModel} --permission-mode dangerous --respect-workspace-trust false --export "$FLEET_EXPORT"`];
  } else if (resume && backend in OPENCODE_MODELS) {
    a = ['run', ...opencodeProfileArgs(), '-m', OPENCODE_MODELS[backend], '--auto', '-s', OPENCODE_SESSION, 'Continue the packet exactly where you left off. Finish it, then write the receipt.'];
  }
  log.write(`
[fleet] attempt ${attempt}${resume ? ' (resume)' : ''} at ${new Date().toISOString()}
`);
  const child = spawn(cmd, a, { cwd: REPO, env, windowsHide: true, windowsVerbatimArguments: backend === 'ember11c' || backend === 'grok' || backend === 'grok46' || backend === 'dsx' || backend === 'ember' || backend === 'wonder' || backend === 'muse11' });
  if (backend === 'codex' || backend === 'codexro' || backend === 'terra' || backend === 'astra') child.stdin.end(prompt); else child.stdin.end();
  const limitScanner = createEmberRateLimitScanner();
  const onData = (d, stderr = false) => {
    log.write(d); const t = d.toString(); tail = (tail + t).slice(-4000);
    if (isZcodeBackend(backend)) {
      // This run's own session id, straight from its event stream (the sessions-list
      // newest-match fallback below only fires if the stream never carried one).
      zScan = (zScan + t).slice(-4096);
      for (const m of zScan.matchAll(/"sessionId"\s*:\s*"(sess_[^"]+)"/g)) zSession = m[1];
    }
    if (nextEmberRoute()) {
      limitScanner.push(t, { stderr });
      if (!closed) {
        const decision = decideEmberFailover({
          hits: limitScanner.hits,
          threshold: EMBER_FAILOVER_HITS,
          nextRoute: nextEmberRoute(),
          receiptText: receiptTextNow(),
          receiptDone: receiptFinished(),
        });
        if (decision.action === 'failover') {
          closed = true; clearTimeout(timer); clearInterval(idleWatch);
          log.write(`\n[fleet] ${backend} is rate limited (${limitScanner.hits} hits); handing the packet to ${decision.route}\n`);
          killWorkerTree(child);
          finish(75, { failover: decision.route });
        }
      }
    }
  };
  child.stdout.on('data', (d) => onData(d, false));
  child.stderr.on('data', (d) => onData(d, true));
  // Flash and Devin sometimes sit "waiting" forever after writing their receipt. Once the receipt
  // exists and the log has been silent for 3 minutes, end the worker so its slot frees up.
  let lastOutputAt = Date.now();
  child.stdout.on('data', () => { lastOutputAt = Date.now(); });
  child.stderr.on('data', () => { lastOutputAt = Date.now(); });
  const idleWatch = setInterval(() => {
    // Only a receipt that says the work is finished ends an idle worker: packets ask for an early,
    // incremental receipt (Result: PARTIAL / in progress), and cursor-agent prints nothing until it
    // ends, so 'receipt exists + quiet' alone cut live workers off mid-task (2026-11-24).
    let receiptDone = false;
    try {
      const head = readFileSync(join(runDir, 'RECEIPT.md'), 'utf8').slice(0, 400);
      receiptDone = /Result:\s*(DONE|BLOCKED|FAILED)/i.test(head) && !/in progress|PARTIAL/i.test(head);
    } catch { /* no receipt yet */ }
    if (receiptDone && Date.now() - lastOutputAt > 180_000) {
      log.write('\n[fleet] receipt written and worker idle 3 min; ending it\n');
      clearInterval(idleWatch);
      killWorkerTree(child);
      setTimeout(() => { if (!closed) { closed = true; clearTimeout(timer); finish(0); } }, 30_000);
    }
  }, 30_000);
  child.on('close', () => clearInterval(idleWatch));
  // On Windows child.kill() ends only the shell wrapper; the worker (devin.exe, …) is orphaned, keeps the
  // pipes open, and 'close' never fires — the slot stays taken for hours. Kill the whole tree, and if
  // 'close' still has not come 30 s later, finish anyway.
  let closed = false;
  const timer = setTimeout(() => {
    log.write(`
[fleet] timeout after ${timeoutMin} min
`);
    killWorkerTree(child);
    setTimeout(() => { if (!closed) { closed = true; clearInterval(idleWatch); finish(124); } }, 30_000);
  }, Math.max(1000, deadline - Date.now()));
  child.on('close', (code) => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    limitScanner.end();
    if (isZcodeBackend(backend)) {
      // The process has exited, so no turn is running: now (and only now) decide whether to continue.
      if (!zSession) zSession = zcodeFindSession();
      // A landed commit (even on a PARTIAL receipt) finishes the job when the next attempt would
      // start from a fresh prompt (no session to resume); with a session, resume it with -r.
      const receiptDone = receiptFinished() || (!zSession && receiptHasLandedCommit());
      // Reset cards restore coding-plan allowances only; a Start Plan seat (zcode54)
      // waits for its own refill instead of burning a card that cannot help it.
      const cards = backend === 'zcode' && isQuotaExhaustedText(tail) ? zcodeBankedCards() : 0;
      const d = decideAfterExit({ running: false, exitCode: code, tail, now: Date.now(), receiptDone, cardsAvailable: cards, transientCount: zTransient });
      if (d.action === 'finish' || attempt >= 200 || Date.now() + d.waitMs + 60_000 >= deadline) { finish(code); return; }
      zTransient = d.action === 'retry-later' ? zTransient + 1 : 0;
      log.write(`
[fleet] zcode ${d.action}: ${d.why}; waiting ${Math.round(d.waitMs / 1000)}s
`);
      tail = '';
      // Wait (polling for cards), then resume through the same host-admission gate as every other retry.
      const useNow = d.action === 'use-card-then-resume';
      const waitMs = d.waitMs > 0 ? d.waitMs : (useNow ? 15 * 60_000 : 0);
      zcodeWaitForReset(waitMs, useNow, d.action !== 'retry-later').then(resumeWorker, resumeWorker);
      return;
    }
    if (backend === 'neon1' || backend === 'neon2' || backend === 'hydrogen' || backend === 'flash') {
      const c = classifyAgyExit({ code, tail });
      if (c.outOfCredits) { log.write(`
[fleet] agy seat is out of credits; not resuming
`); finish(c.code, { outOfCredits: true }); return; }
      if (c.code !== code) { finish(c.code); return; }
    }
    {
      const decision = decideEmberFailover({
        hits: limitScanner.trailingHits,
        threshold: EMBER_END_FAILOVER_HITS,
        nextRoute: nextEmberRoute(),
        receiptText: receiptTextNow(),
        receiptDone: receiptFinished(),
      });
      if (decision.action === 'failover') {
        log.write(`\n[fleet] ${backend} ended rate limited; handing the packet to ${decision.route}\n`);
        finish(75, { failover: decision.route });
        return;
      }
    }
    const q = classifyQuotaOut({ tail, now: Date.now() });
    if (q.quotaOut) {
      log.write(`\n[fleet] seat quota exhausted until ${q.until}; ending the run, not retrying\n`);
      finish(q.code, { quotaOut: true, until: q.until });
      return;
    }
    // ECONNRESET / "socket connection was closed": the shared OpenCode service restarted under load (12-08 12:35 and
    // 13:06 cut off nine deepseek runs at once). The session is on disk; resume it instead of ending the run.
    const limited = /rate limit|retryable"?\s*:\s*true|429|overloaded|try again|ECONNRESET|socket connection was closed|ECONNREFUSED/i.test(tail);
    const receiptDone = receiptFinished();
    // Same-session backends resume in place (devin/sonnet -c, OpenCode-model seats -s). Fusion
    // starts a fresh prompt, so a landed PARTIAL commit still ends it.
    const sameSession = (devin && !fusion) || backend in OPENCODE_MODELS;
    if (shouldResumeOnLimit({ exitCode: code, limited, receiptText: receiptTextNow(), receiptDone, sameSession }) && attempt < MAX_ATTEMPTS && Date.now() + 120_000 < deadline) {
      const waitS = Math.min(300, 45 * attempt);
      log.write(`
[fleet] rate limited; resuming in ${waitS}s
`);
      setTimeout(resumeWorker, Math.min(waitS * 1000, deadline - Date.now()));
      return;
    }
    finish(code);
  });
}
console.log(`[fleet] ${packetId} on ${backend} -> ${runDir}`);
launch(false);

// 80%-of-budget warning (CX-fleet-runner-never-lose-a-run): only OpenCode-model seats have a proven
// mid-run steer channel — their resume path re-enters the same session (`opencode run -s <session>`),
// and the server behind it accepts a `session.prompt` for that session id. Every other backend's
// prompt is consumed at launch (stdin/file/print), or, for zcode, must never be sent into a running
// turn (zcode-policy.mjs) — those seats are skipped silently. Best effort: a failed steer changes nothing.
function steerAt80Percent() {
  if (runEnded || !(backend in OPENCODE_MODELS)) return;
  try {
    const steerText = 'You are at 80% of your time budget: stop new work, commit what is green, write the receipt.';
    const steerArgs = ['api', ...opencodeProfileArgs(), 'session.prompt', '--param', `sessionID=${OPENCODE_SESSION}`, '--data', JSON.stringify({ parts: [{ type: 'text', text: steerText }] })];
    const c = spawn(OPENCODE, steerArgs, { cwd: REPO, env, windowsHide: true, stdio: 'ignore' });
    c.on('error', () => { /* silent skip */ });
    c.unref();
    log.write('\n[fleet] 80% of the time budget reached; budget warning sent to the session\n');
  } catch { /* silent skip */ }
}
{
  const warnDelay = Math.round(timeoutMin * 60_000 * 0.8) - (Date.now() - t0);
  if (backend in OPENCODE_MODELS && warnDelay > 0) setTimeout(steerAt80Percent, warnDelay);
}
// User kill (when the runner gets a catchable signal): leave a runner-written receipt before exiting.
function userKill(sig) {
  if (runEnded) return;
  runEnded = true;
  let written = false;
  try { written = !!writeFallbackReceipt({ runDir, packetId, reason: { label: 'FAILED', note: `The runner received ${sig} before the worker finished.` }, startedAt: new Date(t0), headBefore, beforeStatus: before, repo: REPO, logText: tail })?.written; } catch { /* ignore */ }
  try { writeFileSync(join(runDir, 'EXIT.json'), JSON.stringify({ packetId, backend, signal: sig, code: sig === 'SIGINT' ? 130 : 143, receipt: written ? 'runner-written' : existsSync(join(runDir, 'RECEIPT.md')), minutes: +((Date.now() - t0) / 60000).toFixed(1) }, null, 2)); } catch { /* ignore */ }
  try { log.end(); } catch { /* ignore */ }
  process.exit(sig === 'SIGINT' ? 130 : 143);
}
process.on('SIGINT', () => userKill('SIGINT'));
process.on('SIGTERM', () => userKill('SIGTERM'));

function finish(code, extra = {}) {
  runEnded = true;
  // Central guard: a receipt recording a landed commit (even PARTIAL) ends the job. Drop any
  // requested failover so no second backend is spawned and EXIT.json does not claim one.
  const droppedFailover = clearFailoverForLandedReceipt(extra, receiptTextNow());
  if (droppedFailover) log.write(`\n[fleet] receipt records a landed commit; not handing the packet to ${droppedFailover}\n`);
  const after = gitStatus();
  const headAfter = gitHead();
  let commits = '';
  try {
    commits = headBefore && headAfter !== headBefore
      ? execFileSync('git', ['log', '--format=%h %s', `${headBefore}..${headAfter}`], { cwd: REPO, encoding: 'utf8' })
      : '';
  } catch { /* ignore */ }
  const beforeSet = new Set(before.split('\n'));
  const newDirt = after.split('\n').filter((l) => l && !beforeSet.has(l)).join('\n');
  writeFileSync(join(runDir, 'CHANGED.txt'),
    `commits since start (anyone's):\n${commits}\nnew working-tree changes (anyone's):\n${newDirt}\n`);
  const receipt = join(runDir, 'RECEIPT.md');
  let receiptField = existsSync(receipt);
  try {
    const fb = writeFallbackReceipt({ runDir, packetId, reason: { code, note: extra.failover ? `Rate-limited on ${backend}; the packet was handed to ${extra.failover}.` : extra.quotaOut ? `Seat quota exhausted until ${extra.until}.` : '' }, startedAt: new Date(t0), headBefore, beforeStatus: before, repo: REPO, logText: tail });
    if (fb?.written) receiptField = 'runner-written';
  } catch { /* never lose the exit record to a fallback failure */ }
  const exit = { packetId, backend, code, attempts: attempt, minutes: +((Date.now() - t0) / 60000).toFixed(1), receipt: receiptField, ...extra };
  writeFileSync(join(runDir, 'EXIT.json'), JSON.stringify(exit, null, 2));
  log.end();
  console.log(`[fleet] done ${JSON.stringify(exit)}`);
  if (existsSync(receipt)) console.log(readFileSync(receipt, 'utf8').split('\n').slice(0, 6).join('\n'));
  if (extra.failover) {
    try { if (readClaim(activeFile)?.owner?.pid === process.pid) unlinkSync(activeFile); } catch { /* gone */ }
    const left = Math.max(5, Math.floor((deadline - Date.now()) / 60000));
    const nextArgs = [fileURLToPath(import.meta.url), packetId, extra.failover, `--timeout-min=${left}`, `--failover-from=${backend}`, `--tried=${[...triedRoutes].join(',')}`];
    let tries = 0;
    const go = () => {
      tries += 1;
      const c = spawn(process.execPath, nextArgs, { cwd: REPO, stdio: 'inherit', windowsHide: true });
      c.on('close', (code2) => { if (code2 === 4 && tries < 10) setTimeout(go, 60_000); else process.exit(code2 ?? 1); });
    };
    setTimeout(go, 3000);
    return;
  }
  // An orphaned grandchild can hold stdout/stderr open forever; the run is over, so exit (frees the slot).
  setTimeout(() => process.exit(code === 0 ? 0 : (code === 3 || code === 5) ? code : 1), 2000);
}
