#!/usr/bin/env node
// LEAN COMPARE (LEAN-SIM, 2026-12-04) — reads the per-run result files behaviour-lock writes and
// answers the two questions a GAMEPLAY step under SF_SIM_LEAN must answer before the lead flips it:
//
//   1. Is the lean run deterministic? Two flag-on runs must give identical state/pop/ev digests and
//      pose pulses for every replay, main and reload variant (default: the two latest complete runs).
//   2. How far did it move from the recorded game? Final body and event counts against the recorded
//      expected files (±10% band), family deltas, and every kill/award/loot/xp/credit event delta.
//      Every replay's manifest `mustHappen` floors are judged with behaviour-lock's own judge: a run
//      that lost a promised event (a boss phase, a reinforcement call) fails however close its counts.
//
//   node scripts/engine/lean-compare.mjs                      two latest complete runs, A vs B
//   node scripts/engine/lean-compare.mjs --a=<pid> --b=<pid>  named runs
//   node scripts/engine/lean-compare.mjs --vs-expected=<pid>  one run against the recorded files
//                                                             (--vs-expected alone = the latest run)
//   node scripts/engine/lean-compare.mjs --list               every run found, newest first
//   [--only=id,id]                                            judge completeness on these replays
//
// Result files: .devshots/behaviour-lock/<id>.<main|reload>.<pid>.json, where pid is the
// behaviour-lock PARENT process. Other agents run behaviour-lock in this checkout too and the files
// do not record the flags, so the tool prints which runs it picked and how many replays of each run
// match the recorded files: a lean run that matches every recorded file was a flag-off run.
// Exit 1 when A/B is not identical, adv-47a's reload stopped being identical, a count leaves the band,
// or a --vs-expected run falls short of a mustHappen floor.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeGaps, floorGaps } from './behaviour-lock.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPLAY_DIR = join(ROOT, 'design', 'program', 'engine', 'replays');
const WORK_DIR = join(ROOT, '.devshots', 'behaviour-lock');
const PULSE_EVERY = 10;
// A behaviour-lock check takes ~2-5 minutes; a pid whose files span longer is a reused pid.
const RUN_SPAN_MS = 30 * 60 * 1000;
const BAND = 0.10;
const REWARD_EVENT = /kill|award|loot|pickup|xp|credit|bounty|reward|payout|salvage/i;

const argv = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return [m[1], m[2] ?? true];
}));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

const manifest = readJson(join(REPLAY_DIR, 'manifest.json'));
const only = typeof argv.only === 'string' ? new Set(argv.only.split(',').filter(Boolean)) : null;
const specs = manifest.replays.filter((s) => !only || only.has(s.id));
const wantedKeys = [];
for (const s of specs) {
  wantedKeys.push(`${s.id}.main`);
  if (s.reloadAt) wantedKeys.push(`${s.id}.reload`);
}

// ------------------------------------------------------------------------------------------------
// Run discovery
// ------------------------------------------------------------------------------------------------

function discoverRuns() {
  const byPid = new Map();
  if (!existsSync(WORK_DIR)) return byPid;
  for (const name of readdirSync(WORK_DIR)) {
    const m = name.match(/^(.+)\.(main|reload)\.(\d+)\.json$/);
    if (!m) continue;
    const [, id, variant, pid] = m;
    const path = join(WORK_DIR, name);
    const mtime = statSync(path).mtimeMs;
    if (!byPid.has(pid)) byPid.set(pid, []);
    byPid.get(pid).push({ key: `${id}.${variant}`, id, variant, path, mtime });
  }
  const runs = new Map();
  for (const [pid, files] of byPid) {
    // Keep only the files of the pid's newest run (a reused pid leaves older files behind).
    const newest = Math.max(...files.map((f) => f.mtime));
    const kept = new Map();
    for (const f of files) {
      if (newest - f.mtime > RUN_SPAN_MS) continue;
      const prior = kept.get(f.key);
      if (!prior || prior.mtime < f.mtime) kept.set(f.key, f);
    }
    const first = Math.min(...[...kept.values()].map((f) => f.mtime));
    const complete = wantedKeys.every((k) => kept.has(k));
    runs.set(pid, { pid, files: kept, first, newest, complete });
  }
  return runs;
}

function sortedRuns(runs) {
  return [...runs.values()].sort((a, b) => b.newest - a.newest);
}

function stamp(ms) {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
}

const resultCache = new Map();
function result(run, key) {
  const f = run.files.get(key);
  if (!f) return null;
  if (!resultCache.has(f.path)) {
    try { resultCache.set(f.path, readJson(f.path)); } catch { resultCache.set(f.path, null); }
  }
  return resultCache.get(f.path);
}

const expectedCache = new Map();
function expected(id) {
  if (!expectedCache.has(id)) {
    const p = join(REPLAY_DIR, `${id}.expected.json`);
    expectedCache.set(id, existsSync(p) ? readJson(p) : null);
  }
  return expectedCache.get(id);
}

// ------------------------------------------------------------------------------------------------
// Comparisons
// ------------------------------------------------------------------------------------------------

// First differing checkpoint / pulse between two result documents; null when identical.
function digestDiff(a, b) {
  if (!a || !b) return { fields: ['missing'], tick: 0 };
  const fields = new Set(); let tick = null;
  const note = (f, t) => { fields.add(f); if (tick == null || t < tick) tick = t; };
  const ac = a.checkpoints || []; const bc = b.checkpoints || [];
  for (let i = 0; i < Math.max(ac.length, bc.length); i++) {
    const x = ac[i]; const y = bc[i];
    if (!x || !y) { note('length', (x || y).tick); break; }
    if (x.tick !== y.tick || x.simTick !== y.simTick) { note('tick', Math.min(x.tick, y.tick)); break; }
    if (x.state !== y.state) note('state', x.tick);
    if (x.pop.digest !== y.pop.digest || x.pop.n !== y.pop.n) note('pop', x.tick);
    if (x.ev.digest !== y.ev.digest || x.ev.n !== y.ev.n) note('ev', x.tick);
  }
  if ((a.pulses || '') !== (b.pulses || '')) {
    const ap = (a.pulses || '').split(','); const bp = (b.pulses || '').split(',');
    for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
      if (ap[i] !== bp[i]) { note('pulse', (i + 1) * (a.pulseEvery || PULSE_EVERY)); break; }
    }
  }
  return fields.size ? { fields: [...fields], tick } : null;
}

// behaviour-lock's reload verdict: the continuation equals the straight run after the reload tick.
function reloadVerdict(main, rel, atTick) {
  if (!main || !rel) return { identical: false, firstDivergenceTick: null, missing: true };
  let first = null;
  const after = (c) => c.tick > atTick;
  const mc = main.checkpoints.filter(after); const rc = rel.checkpoints.filter(after);
  for (let i = 0; i < Math.max(mc.length, rc.length) && first == null; i++) {
    const a = mc[i]; const b = rc[i];
    if (!a || !b || a.state !== b.state || a.pop.digest !== b.pop.digest || a.ev.digest !== b.ev.digest) first = (a || b).tick;
  }
  const mp = (main.pulses || '').split(','); const rp = (rel.pulses || '').split(',');
  let pulseFirst = null;
  for (let i = Math.floor(atTick / PULSE_EVERY); i < Math.max(mp.length, rp.length); i++) {
    if (mp[i] !== rp[i]) { pulseFirst = (i + 1) * PULSE_EVERY; break; }
  }
  return { identical: first == null && pulseFirst == null, firstDivergenceTick: first ?? pulseFirst };
}

function matchesExpected(run) {
  let match = 0; let total = 0;
  for (const s of specs) {
    const exp = expected(s.id);
    const main = result(run, `${s.id}.main`);
    if (!exp || !main) continue;
    total++;
    let same = !digestDiff(exp, main);
    if (same && s.reloadAt && exp.reloadRun) same = !digestDiff(exp.reloadRun, result(run, `${s.id}.reload`));
    if (same) match++;
  }
  return { match, total };
}

function pct(actual, base) {
  if (!Number.isFinite(actual) || !Number.isFinite(base)) return null;
  if (base === 0) return actual === 0 ? 0 : null;
  return (actual - base) / base;
}

function fmtPct(p) {
  if (p == null) return 'n/a';
  return `${p >= 0 ? '+' : ''}${(p * 100).toFixed(1)}%`;
}

function mapDelta(base = {}, actual = {}, filter = null) {
  const out = [];
  for (const k of [...new Set([...Object.keys(base), ...Object.keys(actual)])].sort()) {
    if (filter && !filter.test(k)) continue;
    const b = base[k] || 0; const a = actual[k] || 0;
    if (a !== b) out.push(`${k} ${b}->${a} (${a - b >= 0 ? '+' : ''}${a - b})`);
  }
  return out;
}

function describeRun(run, label) {
  const m = matchesExpected(run);
  const span = Math.round((run.newest - run.first) / 1000);
  console.log(`${label} pid ${run.pid}  ${stamp(run.first)} .. ${stamp(run.newest)} (${span}s)  ${run.files.size} files`
    + `${run.complete ? '' : '  INCOMPLETE'}  matches recorded files ${m.match}/${m.total}`
    + `${m.total && m.match === m.total ? '  (looks like a flag-off run)' : ''}`);
}

function adv47aReload(run, label) {
  const spec = manifest.replays.find((s) => s.id === 'adv-47a');
  if (!spec || !spec.reloadAt) return true;
  const main = result(run, 'adv-47a.main'); const rel = result(run, 'adv-47a.reload');
  if (!main || !rel) { console.log(`adv-47a reload (${label}): not in this run`); return !specs.some((s) => s.id === 'adv-47a'); }
  const v = reloadVerdict(main, rel, spec.reloadAt);
  const exp = expected('adv-47a');
  const recorded = exp && exp.reload ? exp.reload.identical : null;
  console.log(`adv-47a reload@${spec.reloadAt} (${label}): ${v.identical ? 'identical' : `DIVERGES@${v.firstDivergenceTick}`}`
    + `  (recorded: ${recorded == null ? 'none' : recorded ? 'identical' : 'gap'})`);
  return v.identical || recorded === false;
}

// ------------------------------------------------------------------------------------------------

const runs = discoverRuns();
const ordered = sortedRuns(runs);
const complete = ordered.filter((r) => r.complete);
let bad = false;

if (argv.list) {
  for (const run of ordered) describeRun(run, run.complete ? 'run' : 'partial');
  process.exit(0);
}

const pick = (pid, label) => {
  const run = runs.get(String(pid));
  if (!run) { console.error(`no behaviour-lock run with pid ${pid} in ${WORK_DIR}`); process.exit(2); }
  if (!run.complete) console.log(`warning: ${label} pid ${pid} is missing ${wantedKeys.filter((k) => !run.files.has(k)).join(', ')}`);
  return run;
};

const vsExpected = argv['vs-expected'];
const wantAB = argv.a != null || argv.b != null || vsExpected == null;

if (wantAB) {
  let a; let b;
  if (argv.a === true || argv.b === true) { console.error('--a and --b take a pid: --a=<pid>'); process.exit(2); }
  if (argv.a != null && argv.b != null) { a = pick(argv.a, 'A'); b = pick(argv.b, 'B'); }
  else if (argv.a != null || argv.b != null) {
    // One named run: pair it with the newest OTHER complete run, and say which one that is,
    // because other agents' flag-off runs land in the same folder.
    const given = String(argv.a ?? argv.b);
    const named = pick(given, argv.a != null ? 'A' : 'B');
    const other = complete.find((r) => r.pid !== given);
    if (!other) { console.error(`no other complete run to pair with pid ${given} (use --list, or name both)`); process.exit(2); }
    console.log(`only one pid named: pairing ${given} with the newest other complete run, pid ${other.pid}`);
    if (argv.a != null) { a = named; b = other; } else { a = other; b = named; }
  } else {
    if (complete.length < 2) { console.error(`need two complete runs, found ${complete.length} (use --list)`); process.exit(2); }
    [b, a] = complete; // B is the newest
  }
  describeRun(a, 'A');
  describeRun(b, 'B');
  console.log('');
  let identical = 0; let compared = 0;
  for (const s of specs) {
    for (const variant of s.reloadAt ? ['main', 'reload'] : ['main']) {
      const key = `${s.id}.${variant}`;
      const ra = result(a, key); const rb = result(b, key);
      if (!ra && !rb) continue;
      compared++;
      const d = digestDiff(ra, rb);
      if (!d) { identical++; console.log(`SAME ${key}`); }
      else { bad = true; console.log(`DIFF ${key}  first at tick ${d.tick} (${d.fields.join('+')})`); }
    }
  }
  console.log(`\nA/B: ${identical}/${compared} identical (state, pop, ev digests and pose pulses)`);
  if (!adv47aReload(a, 'A')) bad = true;
  if (!adv47aReload(b, 'B')) bad = true;
}

if (vsExpected != null) {
  const run = vsExpected === true
    ? (complete[0] || (() => { console.error('no complete run found (use --list)'); process.exit(2); })())
    : pick(vsExpected, 'vs-expected');
  if (wantAB) console.log('');
  describeRun(run, 'vs-expected');
  console.log('');
  for (const s of specs) {
    const exp = expected(s.id); const actual = result(run, `${s.id}.main`);
    const gaps = actual ? floorGaps(s, actual.eventsByName) : [];
    if (gaps.length) { bad = true; console.log(`FLOOR ${s.id}  mustHappen short: ${describeGaps(gaps)}`); }
    if (!exp || !actual) { console.log(`---- ${s.id}  ${!exp ? 'no recorded file' : 'not in this run'}`); continue; }
    const e = exp.checkpoints.at(-1); const x = actual.checkpoints.at(-1);
    const external = e.pop.digest === 'external';
    const popP = external ? null : pct(x.pop.n, e.pop.n);
    const evP = external ? null : pct(x.ev.n, e.ev.n);
    const out = (p) => p != null && Math.abs(p) > BAND;
    const flag = out(popP) || out(evP) ? 'OUT ' : '    ';
    if (flag.trim()) bad = true;
    const same = !digestDiff(exp, actual);
    console.log(`${flag}${s.id}${same ? '  (identical to recorded)' : ''}`
      + (external ? `  external: state ${x.state === e.state ? 'same' : 'moved'}`
        : `  pop.n ${e.pop.n}->${x.pop.n} ${fmtPct(popP)}  ev.n ${e.ev.n}->${x.ev.n} ${fmtPct(evP)}`));
    const fam = mapDelta(e.pop.families || {}, x.pop.families || {});
    if (fam.length) console.log(`      families: ${fam.join(', ')}`);
    const rewards = mapDelta(exp.eventsByName || {}, actual.eventsByName || {}, REWARD_EVENT);
    if (rewards.length) console.log(`      kill/award/loot/xp/credit: ${rewards.join(', ')}`);
    const ef = exp.final || {}; const xf = actual.final || {};
    if (ef.credits != null && ef.credits !== xf.credits) console.log(`      final credits ${ef.credits}->${xf.credits}`);
    if (ef.wave != null && ef.wave !== xf.wave) console.log(`      final wave ${ef.wave}->${xf.wave}`);
    if (ef.playerAlive != null && ef.playerAlive !== xf.playerAlive) console.log(`      player alive ${ef.playerAlive}->${xf.playerAlive}`);
  }
  console.log(`\nband: final pop.n and ev.n within ±${BAND * 100}% of the recorded files; floors: manifest mustHappen`);
  if (!adv47aReload(run, 'vs-expected')) bad = true;
}

process.exit(bad ? 1 : 0);
