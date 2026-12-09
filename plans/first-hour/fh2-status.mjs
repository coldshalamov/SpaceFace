#!/usr/bin/env node
// Status of every fh2 build job, read from git: a job is LANDED when a commit subject carries [fh2:<id>].
// The job list is plans/first-hour/fh2-jobs.json (tracked; the lanes and seat feeders read it).
//
//   node plans/first-hour/fh2-status.mjs              # counts by lane and risk, then the open jobs by wave
//   node plans/first-hour/fh2-status.mjs --open       # open jobs only, one line each (id, lane, seat, risk, wave)
//   node plans/first-hour/fh2-status.mjs --json       # { landed: [...ids], open: [...ids] }
//   node plans/first-hour/fh2-status.mjs --tier       # (re)write each job's `risk` tier by the AGENTS.md table
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const JOBS = join(HERE, 'fh2-jobs.json');
const jobs = JSON.parse(readFileSync(JOBS, 'utf8'));
const argv = new Set(process.argv.slice(2));

// One bounded log read (the clone is partial and huge: never walk all history or use -S).
const subjects = execFileSync('git', ['log', '--since=2026-11-25', '--format=%s'], { cwd: join(HERE, '..', '..'), encoding: 'utf8', maxBuffer: 256 << 20 });
const tags = new Set([...subjects.matchAll(/\[fh2:([^\]]+)\]/g)].map((m) => m[1]));
const landed = (j) => tags.has(j.id) || tags.has(j.id.replace(/^fh2-/, ''));

// Risk tier by the AGENTS.md table ("How much checking a job gets"); a brief may override with its own tier.
function tier(j) {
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

if (argv.has('--tier')) {
  for (const j of jobs) j.risk = j.riskOverride || tier(j);
  writeFileSync(JOBS, JSON.stringify(jobs, null, 2) + '\n');
  console.log(`risk tiers written: ${[1, 2, 3].map((n) => `tier ${n}: ${jobs.filter((j) => j.risk === n).length}`).join(', ')}`);
  process.exit(0);
}

const open = jobs.filter((j) => !landed(j));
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
