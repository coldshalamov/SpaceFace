// Watches the fleet so a stall never sits unnoticed. Start it through scripts/fleet/resume.sh; stop it with
// .devshots/fleet/land-loop.stop. It fixes routine faults itself and writes only what needs judgment to watch.log
// (scripts/fleet/watch-wait.sh turns those lines into a notification). Everything else goes to watch.info.
import fs from 'node:fs';
import { reviewBackend } from './opus.mjs';
import { execFileSync, spawn } from 'node:child_process';

const FLEET = '.devshots/fleet', RUNS = `${FLEET}/runs`;
const WAKE = `${FLEET}/watch.log`, INFO = `${FLEET}/watch.info`, STOP = `${FLEET}/land-loop.stop`, MAXF = `${FLEET}/director-max.txt`;
// Owner 12-17: keep 4-6 workers live. Five builders plus the reviewer. Only a severe drive burst pauses new starts.
const NORMAL_MAX = 5, CYCLE_MS = 120000, BURST = 100, CALM = 10;
const stamp = () => new Date().toTimeString().slice(0, 8);
const wake = (tag, text) => fs.appendFileSync(WAKE, `${stamp()} ${tag} ${text}\n`);
const info = (text) => fs.appendFileSync(INFO, `${stamp()} ${text}\n`);
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const lastLine = (f) => read(f).trim().split('\n').pop().slice(0, 220);
const BASH = fs.existsSync('C:/Program Files/Git/bin/bash.exe') ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const detached = (cmd, args, out) => spawn(cmd, args, {
  detached: true, stdio: ['ignore', out ? fs.openSync(out, 'a') : 'ignore', out ? fs.openSync(out, 'a') : 'ignore'],
  env: { ...process.env, SPACEFACE_HEAVY_SLOTS: '1' },
}).unref();

const PS = `
$p = @(Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'fleet.(run|perf-feed)\\.mjs') -or ($_.Name -match 'bash' -and $_.CommandLine -match 'director-queue\\.sh') } | ForEach-Object { $_.CommandLine });
$w = (Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-WHEA-Logger';StartTime=(Get-Date).AddMinutes(-10)} -ErrorAction SilentlyContinue | Measure-Object).Count;
@{ procs = $p; whea = $w } | ConvertTo-Json -Compress`;
function machine() {
  try {
    const j = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command', PS], { encoding: 'utf8', timeout: 60000 }));
    const procs = [].concat(j.procs || []);
    return {
      running: procs.map((l) => (/run\.mjs"?\s+(\S+)/.exec(l) || [])[1]).filter(Boolean),
      feeder: procs.some((l) => /perf-feed\.mjs/.test(l)), queue: procs.some((l) => /director-queue\.sh/.test(l)), whea: Number(j.whea) || 0,
    };
  } catch { return null; }
}
function runs() {
  return fs.readdirSync(RUNS).filter((d) => !d.includes('-sub-')).map((d) => {
    const m = /^(.+?)\.(\w+)\.(\d{4}-\d\d-\d\dT[\d-]+)/.exec(d);
    if (!m) return null;
    const dir = `${RUNS}/${d}`;
    let start = 0, end = 0, code = null;
    try { start = fs.statSync(dir).birthtimeMs; } catch { /* gone */ }
    try { end = fs.statSync(`${dir}/EXIT.json`).mtimeMs; code = Number((/"code":\s*(-?\d+)/.exec(read(`${dir}/EXIT.json`)) || [])[1]); } catch { /* still running */ }
    return { d, packet: m[1], backend: m[2], dir, start, end, code };
  }).filter(Boolean);
}
const landedSince = (ms) => {
  try {
    const subj = execFileSync('git', ['log', `--since=${new Date(ms).toISOString()}`, '--pretty=%s'], { encoding: 'utf8' }).split('\n');
    const ids = subj.map((s) => (/\[FND:([^\]]+)\]/.exec(s) || [])[1]).filter(Boolean);
    return ids.length ? `${ids.length} (${[...new Set(ids)].join(' ')})` : 'nothing';
  } catch { return 'unknown'; }
};
const waitingJobs = () => [`${FLEET}/director-queue.txt`, `${FLEET}/director-queue.add`].flatMap((f) => read(f).split('\n')).filter((l) => l.startsWith('FND-')).length;

const seen = new Set(runs().filter((r) => r.end).map((r) => r.d));
let throttled = false, idle = 0, stalled = 0, lastStarved = 0, lastStalled = 0, lastLaunch = 0, lastBeat = Date.now();
info('watcher started');
while (!fs.existsSync(STOP)) {
  const m = machine();
  if (m) {
    const all = runs();
    if (m.whea >= BURST && !throttled) { fs.writeFileSync(MAXF, '0'); throttled = true; info(`drive warnings ${m.whea} in 10 min: no new builds until calm`); }
    else if (throttled && m.whea <= CALM) { fs.writeFileSync(MAXF, String(NORMAL_MAX)); throttled = false; info('drive calm: builds allowed again'); }

    for (const r of all) {
      if (!r.end || seen.has(r.d)) continue;
      seen.add(r.d);
      // A worker that wrote its receipt and was then cut off while idle exits 1 but did its job; the reviewer picks it up.
      const finished = /"receipt":\s*true/.test(read(`${r.dir}/EXIT.json`)) && /^Result:\s*DONE/m.test(read(`${r.dir}/RECEIPT.md`));
      if (r.code !== 0 && !finished) wake('FAILED', `${r.packet} on ${r.backend} exit ${r.code}; receipt ${r.dir}/RECEIPT.md`);
      if (r.packet === 'DOC-TRIAGE' && r.code === 0) wake('DONE', 'DOC-TRIAGE finished; the reviewer checks a sample before anything is deleted');
      if (r.packet === 'LAND-REVIEW') wake('REVIEWED', `pass ended exit ${r.code}; landed ${landedSince(r.start)}`);
    }

    const lastRev = Math.max(0, ...all.filter((r) => r.packet === 'LAND-REVIEW').map((r) => r.start));
    const pending = all.filter((r) => r.packet !== 'LAND-REVIEW' && !/^DOC-TRIAGE/.test(r.packet) && r.end > lastRev);
    if (!m.running.includes('LAND-REVIEW') && pending.length && Date.now() - lastLaunch > 600000) {
      lastLaunch = Date.now();
      detached('node', ['scripts/fleet/run.mjs', 'LAND-REVIEW', reviewBackend(), '--timeout-min=100']);
      info(`reviewer started for ${[...new Set(pending.map((p) => p.packet))].join(' ')}`);
    }

    if (!m.queue) { detached(BASH, ['scripts/fleet/director-queue.sh'], `${FLEET}/director-queue.out`); info('restarted the queue runner'); }
    if (!m.feeder) { detached('node', ['scripts/fleet/perf-feed.mjs'], `${FLEET}/perf-feed.out`); info('restarted the feeder'); }

    const busy = m.running.filter((x) => x.startsWith('FND-')).length, waiting = waitingJobs(), max = Number(read(MAXF).trim()) || 0;
    idle = max > 0 && busy < max && waiting === 0 ? idle + 1 : 0;
    stalled = max > 0 && busy < max && waiting > 0 ? stalled + 1 : 0;
    if (idle >= 10 && Date.now() - lastStarved > 3600000) { lastStarved = Date.now(); wake('STARVED', `builders idle ${idle * 2} min with nothing queued. Feeder: ${lastLine(`${FLEET}/perf-feed.out`)}`); }
    if (stalled >= 8 && Date.now() - lastStalled > 3600000) { lastStalled = Date.now(); wake('STALLED', `${waiting} job(s) queued, ${busy} running of ${max}. Queue: ${lastLine(`${FLEET}/director-queue.out`)}`); }

    if (Date.now() - lastBeat > 3 * 3600000) {
      lastBeat = Date.now();
      wake('ALIVE', `running ${m.running.join(' ') || 'none'} | queued ${waiting} | landed in 3h: ${landedSince(Date.now() - 3 * 3600000)} | drive warnings (10 min) ${m.whea}`);
    }
  }
  await new Promise((r) => setTimeout(r, CYCLE_MS));
}
info('watcher stopped');
