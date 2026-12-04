#!/usr/bin/env node
/*
 * zcode-loop.mjs - resilient headless runner for the zcode CLI (GLM 5.4, max effort, Start plan).
 *
 * USAGE
 *   node scripts/fleet/zcode-loop.mjs --job asset-pass --prompt .devshots/fleet/zcode-runs/asset-pass/PROMPT.md \
 *        --done .devshots/fleet/zcode-runs/asset-pass/DONE
 *   Options: --provider account:bigmodel-start-plan  --model GLM-5.4  --effort max  --mode build
 *            --stall-min 20 (kill child after N minutes with no output)  --max-attempts N (default: unlimited)
 *            --quota-wait-min 30
 *
 * LAUNCH HIDDEN (PowerShell; no window, no focus steal):
 *   Start-Process node -WindowStyle Hidden -WorkingDirectory C:\Users\93rob\Documents\GitHub\SpaceFace `
 *     -ArgumentList 'scripts/fleet/zcode-loop.mjs','--job','asset-pass','--prompt','.devshots/fleet/zcode-runs/asset-pass/PROMPT.md','--done','.devshots/fleet/zcode-runs/asset-pass/DONE'
 *
 * State and logs: .devshots/fleet/zcode-runs/<job>/{state.json,run.log,agent.log}
 * Restarting the runner resumes the session recorded in state.json. To stop: create a STOP file in the
 * job folder (the runner kills its child and exits), or taskkill /PID <runnerPid from state.json> /T /F.
 *
 * HOW IT WORKS
 *   Runs `zcode -p ... --output-format stream-json` (engine events, each carrying sessionId).
 *   A "turn.completed" event + exit 0 = the agent finished a turn. If the DONE file exists, we stop;
 *   otherwise the agent quit early and is nudged to continue.
 *   No turn.completed / exit != 0 / stall (no output for --stall-min) = interrupted stream: back off
 *   5s..2min with jitter and resume the SAME session (-r <id>) with the continue prompt.
 *   Quota/token exhaustion text = wait 30 min, retry once, then stop. Fatal (auth/entitlement/bad args)
 *   x10 consecutive = stop.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const job = opt('job');
const promptFile = opt('prompt');
if (!job || !promptFile) { console.error('need --job and --prompt'); process.exit(64); }
const repo = path.resolve(opt('cwd', process.cwd()));
const doneFile = path.resolve(repo, opt('done', `.devshots/fleet/zcode-runs/${job}/DONE`));
const provider = opt('provider', 'account:bigmodel-start-plan');
const model = opt('model', 'GLM-5.4');
const effort = opt('effort', 'max');
const mode = opt('mode', 'build');
const stallMs = Number(opt('stall-min', '20')) * 60000;
const quotaWaitMs = Number(opt('quota-wait-min', '30')) * 60000;
const maxAttempts = Number(opt('max-attempts', '0'));
const CONTINUE = 'Your stream was interrupted. Continue the task from where you were; re-read your last steps if needed.';
const NUDGE = 'You stopped before the job was finished. The done marker file does not exist yet. Re-read PROGRESS.md, then continue the task until every item is resolved and the done marker is written.';

const dir = path.resolve(repo, '.devshots/fleet/zcode-runs', job);
fs.mkdirSync(dir, { recursive: true });
const statePath = path.join(dir, 'state.json');
const logPath = path.join(dir, 'run.log');
const agentLog = path.join(dir, 'agent.log');
const stopFile = path.join(dir, 'STOP');
const zcodeMjs = path.join(os.homedir(), '.zcode', 'bin', 'zcode.mjs');

let state = { job, sessionId: null, attempts: 0, lastReason: null, runnerPid: process.pid, startedAt: new Date().toISOString() };
try { state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) }; } catch {}
state.runnerPid = process.pid;
const save = () => fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
const log = (m) => fs.appendFileSync(logPath, `${new Date().toISOString()} ${m}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = () => fs.existsSync(doneFile);
const stopped = () => fs.existsSync(stopFile);

const QUOTA_RE = /quota|usage limit|out of usage|insufficient (balance|quota|token)|token.{0,20}(exhaust|used up|run out)|balance_(3|1)\d+|exhausted|1113|1308|1310/i;
const FATAL_RE = /not entitled|unauthori[sz]ed|not logged|login required|sign.?in|invalid (api )?key|credential|forbidden|unknown (provider|model)|no such session|session not found|invalid request parameters|unrecognized/i;

function killTree(pid) { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); }

function runOnce(promptText, resumeId) {
  return new Promise((resolve) => {
    const a = [zcodeMjs, '-p', promptText, '-m', model, '--provider', provider, '--effort', effort,
      '--mode', mode, '--output-format', 'stream-json', '-C', repo];
    if (resumeId) a.push('-r', resumeId);
    const child = spawn(process.execPath, a, { cwd: repo, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    state.childPid = child.pid; save();
    const r = { completed: false, errorText: '', events: 0, sessionId: null, exit: null, stalled: false, lastType: null };
    let buf = '';
    let last = Date.now();
    const out = fs.createWriteStream(agentLog, { flags: 'a' });
    out.write(`\n===== ${new Date().toISOString()} attempt ${state.attempts} session ${resumeId || 'new'} child ${child.pid} =====\n`);
    const onLine = (line) => {
      if (!line.trim()) return;
      let j; try { j = JSON.parse(line); } catch { r.errorText += line.slice(0, 500) + '\n'; return; }
      if (j.ok === false) { r.errorText += String(j.error || j.message || line).slice(0, 500) + '\n'; return; }
      r.events++;
      if (j.sessionId && !r.sessionId) {
        r.sessionId = j.sessionId;
        if (state.sessionId !== j.sessionId) { state.sessionId = j.sessionId; save(); log(`session id ${j.sessionId}`); }
      }
      r.lastType = j.type;
      if (j.type === 'turn.completed') r.completed = true;
      if (/error|failed/i.test(j.type || '')) {
        const p = j.payload || {};
        const m = p.message || p.error?.message || p.error || '';
        if (m) r.errorText += (typeof m === 'string' ? m : JSON.stringify(m)).slice(0, 500) + '\n';
      }
      if (j.type === 'model.streaming') return; // drop deltas, keep the log readable
      out.write(JSON.stringify({ t: j.type, turn: j.turnId, p: JSON.stringify(j.payload || {}).slice(0, 400) }) + '\n');
    };
    const feed = (d) => { last = Date.now(); buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } };
    child.stdout.on('data', feed);
    child.stderr.on('data', (d) => { last = Date.now(); const s = d.toString('utf8'); r.errorText += s.slice(0, 500); out.write('[stderr] ' + s); });
    const watchdog = setInterval(() => {
      if (Date.now() - last > stallMs) { r.stalled = true; log(`stall: no output for ${stallMs / 60000} min, killing child pid ${child.pid}`); killTree(child.pid); }
      else if (stopped()) { log('STOP file seen, killing child'); killTree(child.pid); }
    }, 15000);
    child.on('close', (code) => { clearInterval(watchdog); if (buf.trim()) onLine(buf); r.exit = code; out.end(); state.childPid = null; save(); resolve(r); });
    child.on('error', (e) => { clearInterval(watchdog); r.errorText += String(e); r.exit = -1; resolve(r); });
  });
}

(async () => {
  log(`runner start pid ${process.pid} provider=${provider} model=${model} effort=${effort} mode=${mode} resume=${state.sessionId || 'none'}`);
  const firstPrompt = fs.readFileSync(path.resolve(repo, promptFile), 'utf8');
  let backoff = 5000, fatalStreak = 0, quotaRetried = false, noProgress = 0;
  for (;;) {
    if (done()) { state.lastReason = 'done marker present'; save(); log('DONE marker present, finished'); break; }
    if (stopped()) { state.lastReason = 'stop file'; save(); log('STOP file present, exiting'); break; }
    if (maxAttempts && state.attempts >= maxAttempts) { state.lastReason = 'max attempts'; save(); log('max attempts reached'); break; }
    state.attempts++;
    const resuming = !!state.sessionId;
    const text = !resuming ? firstPrompt : (state.lastReason === 'finished-turn-no-done' ? NUDGE : CONTINUE);
    log(`attempt ${state.attempts} start (${resuming ? 'resume ' + state.sessionId : 'new session'})`);
    const r = await runOnce(text, state.sessionId);
    const err = r.errorText.trim();
    let reason;
    if (r.completed && r.exit === 0) reason = done() ? 'done' : 'finished-turn-no-done';
    else if (r.stalled) reason = 'stall';
    else if (QUOTA_RE.test(err)) reason = 'quota';
    else if (FATAL_RE.test(err) && r.events === 0) reason = 'fatal';
    else reason = r.events > 0 ? 'interrupted' : 'setup-error';
    state.lastReason = reason; save();
    log(`attempt ${state.attempts} end reason=${reason} exit=${r.exit} events=${r.events} lastEvent=${r.lastType} session=${state.sessionId} err=${JSON.stringify(err.slice(0, 200))}`);
    if (reason === 'done') continue;
    if (reason === 'finished-turn-no-done') { backoff = 5000; fatalStreak = 0; noProgress = 0; await sleep(3000); continue; }
    if (reason === 'quota') {
      if (quotaRetried) { log('quota still exhausted after retry, stopping'); state.lastReason = 'quota-exhausted'; save(); break; }
      quotaRetried = true; log(`quota/tokens exhausted, waiting ${quotaWaitMs / 60000} min then retrying once`); await sleep(quotaWaitMs); continue;
    }
    quotaRetried = false;
    if (reason === 'fatal') { if (++fatalStreak >= 10) { log('fatal error x10, stopping'); state.lastReason = 'fatal-x10'; save(); break; } }
    else fatalStreak = 0;
    // overloaded-service setup timeouts are transient but must not spin forever with zero progress
    if (r.events === 0) { if (++noProgress >= 200) { log('200 consecutive attempts with no events, stopping'); state.lastReason = 'no-progress'; save(); break; } } else noProgress = 0;
    if (r.events > 3) backoff = 5000;
    const wait = Math.min(backoff, 120000) * (0.75 + Math.random() * 0.5);
    log(`backing off ${Math.round(wait / 1000)}s before resuming same session`);
    await sleep(wait);
    backoff = Math.min(backoff * 2, 120000);
  }
  process.exit(0);
})();
