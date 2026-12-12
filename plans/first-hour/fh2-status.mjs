#!/usr/bin/env node
// Status of every fh2 build job, read from git: a job is LANDED when the newest commit subject
// carrying [fh2:<id>] is not a Revert of it (a reverted job stops unlocking its dependents).
// The job list is plans/first-hour/fh2-jobs.json (tracked; the lanes and seat feeders read it).
//
//   node plans/first-hour/fh2-status.mjs              # counts by lane and risk, then the open jobs by wave
//   node plans/first-hour/fh2-status.mjs --open       # open jobs only, one line each (id, lane, seat, risk, wave)
//   node plans/first-hour/fh2-status.mjs --find=rope  # search open jobs by id, title, owner path or area
//   node plans/first-hour/fh2-status.mjs --job=carry-fitted # one brief and scoped checks, no game boot
//   node plans/first-hour/fh2-status.mjs --parallel=4 # plan disjoint writes against the current checkout
//   node plans/first-hour/fh2-status.mjs --json       # { landed: [...ids], open: [...ids] }
//   node plans/first-hour/fh2-status.mjs --tier       # (re)write each job's `risk` tier by the AGENTS.md table
//   node plans/first-hour/fh2-status.mjs --lint --open # outstanding work, retaining landed dependency ids
//   node plans/first-hour/fh2-status.mjs --lint       # job-list defects; exits 1 when any finding exists
//   node plans/first-hour/fh2-status.mjs --lint --jobs=<path>   # lint a fixture jobs file instead (tests use this)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
const DEFAULT_JOBS = join(HERE, 'fh2-jobs.json');
const FH2_TAG = /\[fh2:([^\]]+)\]/g;

export function tagsInSubject(subject) {
  return [...subject.matchAll(FH2_TAG)].map((m) => m[1]);
}

export function isRevertSubject(subject) {
  return /^Revert\b/.test(subject);
}

// Subjects arrive newest first, so the first sighting of a tag decides: a tag whose newest
// commit is a Revert is not landed (the Revert subtracts the original landing); a later
// re-landing commit (newer than the Revert) makes it landed again.
export function landedTagsFromSubjects(subjects) {
  const decided = new Map();
  for (const subject of subjects) {
    const revert = isRevertSubject(subject);
    for (const tag of tagsInSubject(subject)) {
      if (!decided.has(tag)) decided.set(tag, !revert);
    }
  }
  return new Set([...decided].filter(([, landed]) => landed).map(([tag]) => tag));
}

export function isLanded(job, landedTags) {
  return landedTags.has(job.id) || landedTags.has(job.id.replace(/^fh2-/, ''));
}

// Risk tier by the AGENTS.md table ("How much checking a job gets"); a brief may override with its own tier.
export function tier(j) {
  const f = j.files || [];
  const t = `${j.title || ''} ${j.id}`;
  const high = j.movesSim || j.kind === 'rebuild'
    || f.some((p) => /^src\/(save|core|sim)\/|migrations|saveSystem|authoritative|scripts\/build-bundle|src\/boot|gamepad|inputContexts|keyboard|touch/.test(p))
    || (j.lane === 'sim' && f.some((p) => /^src\/(systems|ai|combat)\//.test(p)) && !/comment|copy|text|label|test/i.test(t));
  if (high) return 3;
  const low = f.length && f.every((p) => /^(test|docs|design|plans)\//.test(p) || /\.md$/.test(p));
  if (low || /\b(comment|wording|copy line|stale pin|dead test)\b/i.test(t)) return 1;
  return 2;
}

// The editable files named on a brief's **Files:** line. The main list ends at **Lane:** or at a
// "Read only:" tail (read-only paths are deliberately absent from the job's files and must not
// count as omissions). Returns null when the brief has no Files line.
export function parseBriefFiles(text) {
  const line = text.split(/\r?\n/).find((l) => l.includes('**Files:**'));
  if (!line) return null;
  let seg = line.slice(line.indexOf('**Files:**') + '**Files:**'.length);
  let end = seg.length;
  const laneAt = seg.indexOf('**Lane:**');
  if (laneAt >= 0) end = Math.min(end, laneAt);
  const readOnlyAt = seg.search(/read only:/i);
  if (readOnlyAt >= 0) end = Math.min(end, readOnlyAt);
  const boldAt = seg.search(/\*\*[A-Z]/);
  if (boldAt >= 0) end = Math.min(end, boldAt);
  seg = seg.slice(0, end).replace(/https?:\/\/\S+/g, ' ');
  const paths = [];
  for (const chunk of seg.split(/[,;]/)) {
    const m = chunk.match(/[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-\/*]+/)
      || chunk.match(/[A-Za-z0-9_.\-]+\.(?:md|json|mjs|js|cjs|css|html|png|svg|glb|txt|ts)\b/);
    if (!m) continue;
    const p = m[0].replace(/^\.\//, '').replace(/\.+$/, '');
    if (p.startsWith('.devshots/')) continue;
    if (!paths.includes(p)) paths.push(p);
  }
  return paths;
}

function pathCovered(p, files) {
  const norm = (s) => String(s).replace(/\\/g, '/').replace(/^\.\//, '');
  const want = norm(p);
  const star = want.indexOf('*');
  const wantDir = star >= 0 ? want.slice(0, star).replace(/[^/]*$/, '') : null;
  for (const raw of files || []) {
    const f = norm(raw);
    if (f === want) return true;
    if (wantDir && f.startsWith(wantDir)) return true;
    if (want.startsWith(f + '/') || f.startsWith(want + '/')) return true;
  }
  return false;
}

// Job-list defects (fh2-perf-job-lint). readBrief(path) returns the brief text or null.
// Rules:
//   bench-missing            sim/render lane rebuild|fix job with a perfStage and no complete bench {cmd,row,target}
//   depends-unknown          a dependsOn id that is not a job
//   brief-file-omitted       the brief Files line names a path the job's files omits
//   brief-missing            the brief file does not exist
//   brief-files-line-missing the brief has no **Files:** line to check against
//   duplicate-pr             two jobs land from the same PR with no dependsOn order between them
//                            (an ordered split pair, where one piece depends on the other, is one landing, not a duplicate)
export function lintJobs(jobs, readBrief) {
  const findings = [];
  const ids = new Set(jobs.map((j) => j.id));
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const push = (rule, job, detail) => findings.push({ rule, job: job.id, detail });
  const reaches = (from, to) => {
    const seen = new Set();
    const stack = [...(byId.get(from)?.dependsOn || [])];
    while (stack.length) {
      const cur = stack.pop();
      if (cur === to) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const j = byId.get(cur);
      if (j) stack.push(...(j.dependsOn || []));
    }
    return false;
  };

  for (const j of jobs) {
    if (j.perfStage != null && (j.lane === 'sim' || j.lane === 'render') && (j.kind === 'rebuild' || j.kind === 'fix')) {
      const b = j.bench || {};
      const missing = ['cmd', 'row', 'target'].filter((k) => !b[k] || !String(b[k]).trim());
      if (missing.length) {
        push('bench-missing', j, `perfStage ${j.perfStage} ${j.kind} job on lane ${j.lane} has no complete bench {cmd,row,target} (missing: ${missing.join(', ')})`);
      }
    }
    for (const d of j.dependsOn || []) {
      if (!ids.has(d)) push('depends-unknown', j, `dependsOn "${d}" is not a job in fh2-jobs.json`);
    }
    const text = readBrief(j.brief);
    if (text == null) {
      push('brief-missing', j, `brief not found: ${j.brief}`);
    } else {
      const listed = parseBriefFiles(text);
      if (listed == null) {
        push('brief-files-line-missing', j, `brief has no **Files:** line: ${j.brief}`);
      } else {
        for (const p of listed) {
          if (!pathCovered(p, j.files || [])) push('brief-file-omitted', j, `brief Files lists ${p} but the job files omits it`);
        }
      }
    }
  }

  const prJobs = new Map();
  for (const j of jobs) {
    const nums = new Set();
    for (const m of `${j.id} ${j.title || ''}`.matchAll(/\bpr[-\s]?(\d{3,})\b/gi)) nums.add(m[1]);
    for (const n of nums) {
      if (!prJobs.has(n)) prJobs.set(n, []);
      prJobs.get(n).push(j);
    }
  }
  for (const [pr, list] of prJobs) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a];
        const B = list[b];
        if (!reaches(A.id, B.id) && !reaches(B.id, A.id)) {
          push('duplicate-pr', A, `${A.id} and ${B.id} both land from PR ${pr} with no dependsOn order between them`);
        }
      }
    }
  }
  return findings;
}

function briefReaderFor(jobsPath) {
  const dir = dirname(jobsPath);
  return (brief) => {
    if (!brief) return null;
    for (const c of [join(REPO, brief), join(dir, brief), join(dir, 'briefs', basename(brief))]) {
      if (existsSync(c)) return readFileSync(c, 'utf8');
    }
    return null;
  };
}

const normalPath = p => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').toLowerCase();
const overlaps = (a, b) => a === b || a.startsWith(b + '/') || b.startsWith(a + '/');

// A work forecast from the same job list. Recompute after a batch, since anyone
// can start editing between status and assignment. No locks, writes or launches.
export function parallelBatches(open, dirty, width = 4) {
  if (!Number.isInteger(width) || width < 1) throw new Error('Use a positive integer for --parallel');
  const occupied = dirty.map(normalPath);
  const remaining = new Set(open.map(j => j.id));
  const blocked = [];
  const pending = new Map();
  // The catalogue grows by appending jobs. Storage order put retired-menu
  // cleanup ahead of repairing launch. Keep ties in the director's order.
  const ranked = [...open].sort((a, b) =>
    (a.wave ?? Infinity) - (b.wave ?? Infinity)
    || (b.playerValue ?? 0) - (a.playerValue ?? 0));
  for (const job of ranked) {
    const paths = (job.files || []).map(normalPath);
    if (!paths.length || paths.some(p => !p || /[*?]/.test(p))) {
      blocked.push({ id: job.id, reason: 'scope', paths });
      continue;
    }
    const busy = paths.filter(p => occupied.some(f => overlaps(p, f)));
    if (busy.length) blocked.push({ id: job.id, reason: 'dirty', paths: busy });
    else pending.set(job.id, { paths, deps: job.dependsOn || [] });
  }
  const batches = [];
  while (pending.size) {
    const batch = [], used = [];
    for (const [id, { paths, deps }] of pending) {
      if (deps.some(d => remaining.has(d)) || paths.some(p => used.some(f => overlaps(p, f)))) continue;
      batch.push(id);
      used.push(...paths);
      if (batch.length === width) break;
    }
    if (!batch.length) break;
    batches.push(batch);
    for (const id of batch) { remaining.delete(id); pending.delete(id); }
  }
  for (const [id, { deps }] of pending) {
    blocked.push({ id, reason: 'dependency', needs: deps.filter(d => remaining.has(d)) });
  }
  return { batches, blocked };
}

function main() {
  const argvList = process.argv.slice(2);
  const argv = new Set(argvList);
  const jobsArg = argvList.find((a) => a.startsWith('--jobs='));
  const jobsPath = jobsArg ? jobsArg.slice('--jobs='.length) : DEFAULT_JOBS;
  const jobs = JSON.parse(readFileSync(jobsPath, 'utf8'));

  if (argv.has('--tier')) {
    for (const j of jobs) j.risk = j.riskOverride || tier(j);
    writeFileSync(jobsPath, JSON.stringify(jobs, null, 2) + '\n');
    console.log(`risk tiers written: ${[1, 2, 3].map((n) => `tier ${n}: ${jobs.filter((j) => j.risk === n).length}`).join(', ')}`);
    process.exit(0);
  }

  // One bounded log read (the clone is partial and huge: never walk all history or use -S).
  const subjects = argv.has('--lint') && !argv.has('--open') ? '' : execFileSync('git', ['log', '--since=2026-11-25', '--format=%s'], { cwd: REPO, encoding: 'utf8', maxBuffer: 256 << 20 });
  const landedTags = landedTagsFromSubjects(subjects.split('\n'));
  const landed = (j) => isLanded(j, landedTags);

  const open = jobs.filter((j) => !landed(j));
  if (argv.has('--lint')) {
    // Check dependencies against the entire graph even for the open view.
    const active = argv.has('--open') ? new Set(open.map(j => j.id)) : null;
    const findings = lintJobs(jobs, briefReaderFor(jobsPath)).filter(f => !active || active.has(f.job));
    if (argv.has('--json')) {
      console.log(JSON.stringify({ findings }, null, 2));
    } else {
      for (const f of findings) console.log(`${f.rule}\t${f.job}\t${f.detail}`);
      const byRule = {};
      for (const f of findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;
      const parts = Object.keys(byRule).sort().map((r) => `${r}: ${byRule[r]}`).join(', ');
      console.log(`lint: ${active?.size ?? jobs.length} jobs, ${findings.length} findings${parts ? ` (${parts})` : ''}`);
    }
    process.exit(findings.length ? 1 : 0);
  }

  const option = key => argvList.find(a => a.startsWith(key + '='))?.slice(key.length + 1).trim();
  if (argv.has('--parallel') || option('--parallel') !== undefined) {
    const status = execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'],
      { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0');
    const dirty = [];
    for (let i = 0; i < status.length && status[i]; i++) {
      dirty.push(status[i].slice(3));
      if (/[RC]/.test(status[i].slice(0, 2))) dirty.push(status[++i]);
    }
    const plan = parallelBatches(open, dirty, Number(option('--parallel') ?? 4));
    if (argv.has('--json')) console.log(JSON.stringify(plan, null, 2));
    else {
      console.log(open.length, 'open /', plan.batches.length, 'batches /', plan.blocked.length, 'need integration or scoping');
      plan.batches.forEach((jobs, i) => console.log(i + 1, jobs.join(' ')));
      for (const j of plan.blocked) console.log(j.reason, j.id, (j.paths || j.needs).join(' '));
    }
    return;
  }
  const query = option('--find');
  const id = option('--job');
  if (id !== undefined) {
    const job = jobs.find(j => j.id === id || j.id === 'fh2-' + id);
    if (!job) {
      console.error('Unknown job. Search with --find=<words or path>.');
      process.exitCode = 1;
      return;
    }
    console.log(job.id, landed(job) ? 'landed' : 'open', job.brief);
    const dependencies = jobs.filter(j => job.dependsOn?.includes(j.id) && !landed(j));
    if (dependencies.length) console.log('Open dependencies:', dependencies.map(j => j.id).join(', '));
    const brief = briefReaderFor(jobsPath)(job.brief);
    if (brief) console.log(brief.trim());
    else console.log('Brief missing. Check the listed owners:', job.files?.join(', '));
    const files = (job.files || []).filter(p => /^[\w./-]+$/.test(p) && existsSync(join(REPO, p)));
    const tests = files.filter(p => /^test\/.*\.test\.[cm]?js$/.test(p));
    console.log('\nQuick checks from repo root. Keep only paths you own.');
    if (tests.length) {
      console.log('node scripts/test-kit/own-tree.mjs --own=' + files.join(',') + ' -- node --test ' + tests.join(' '));
    } else {
      console.log('No existing test listed. Find a producer test with git grep -l <export> -- test/');
    }
    if (job.lane === 'screens') console.log('Screen stills: node scripts/ui-bench.mjs --shot=<id>');
    if (job.lane === 'render') console.log('World stills: node scripts/engine/world-stills.mjs --help');
    return;
  }
  if (query !== undefined) {
    const words = query.toLowerCase().replaceAll('\\', '/').split(/\s+/);
    const matches = open.filter(j => {
      const text = [j.id, j.title, j.area, j.lane, ...(j.files || [])].join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    }).sort((a, b) => b.playerValue - a.playerValue || a.wave - b.wave);
    for (const j of matches.slice(0, 12)) console.log(j.id, '·', j.title);
    console.log(matches.length + ' open matches. Showing up to 12. Use --job=<id> to read one.');
    return;
  }
  if (argv.has('--json')) { console.log(JSON.stringify({ landed: jobs.filter(landed).map((j) => j.id), open: open.map((j) => j.id) })); process.exit(0); }
  if (argv.has('--open')) { for (const j of open) console.log([j.id, j.lane, j.seat, `risk${j.risk || tier(j)}`, `w${j.wave}`].join('\t')); process.exit(0); }

  console.log(`${jobs.length} fh2 jobs: ${jobs.length - open.length} landed, ${open.length} open`);
  for (const lane of [...new Set(jobs.map((j) => j.lane))]) {
    const all = jobs.filter((j) => j.lane === lane);
    console.log(`  ${lane.padEnd(8)} ${String(all.length - all.filter((j) => !landed(j)).length).padStart(4)} landed / ${String(all.length).padStart(4)}`);
  }
  for (const w of [...new Set(open.map((j) => j.wave))].sort((a, b) => a - b)) {
    const ow = open.filter((j) => j.wave === w);
    console.log(`\nwave ${w}: ${ow.length} open`);
    for (const j of ow.slice(0, 400)) console.log(`  ${j.id.padEnd(58)} ${j.lane.padEnd(7)} risk${j.risk || tier(j)} ${j.seat}`);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();
