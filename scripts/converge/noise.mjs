#!/usr/bin/env node
// CX-080 — measure the scoreboard's noise band instead of asserting it.
//
//   node scripts/converge/noise.mjs [--runs=3] [--persona=gunner] [--seed=73311] [--rounds=1-1]
//
// The bot metrics are meant to be deterministic: one seed, one scenario, one input policy. If the
// same fixed session run three times produces three different ten-second percentages, the sim has
// a hidden non-determinism and the scoreboard's band of 0 is a lie. This script runs the same
// session N times, prints every number side by side, and writes noise.json with the spread. A
// non-zero spread exits 1 and names the metric — that is a bug report, not a noise band.
//
// Frame and load times are not measured here: they are wall-clock numbers, and their band comes
// from the last three recorded `check:smooth` runs (see collect/perf.mjs).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregateSessions, collectBots } from './collect/bots.mjs';
import { CONVERGE_DIR, round, stamp } from './util.mjs';

function parseArgs(argv) {
  const out = { runs: 3, persona: 'gunner', seed: 73311, rounds: [1, 1], out: null, jobs: 3 };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    if (key === 'runs') out.runs = Math.max(2, Math.min(6, Number.parseInt(value, 10) || 3));
    else if (key === 'jobs') out.jobs = Math.max(1, Number.parseInt(value, 10) || 3);
    else if (key === 'persona') out.persona = value;
    else if (key === 'seed') out.seed = Number.parseInt(value, 10) || 73311;
    else if (key === 'rounds') out.rounds = value.split('-').map((v) => Number.parseInt(v, 10)).filter(Number.isFinite);
    else if (key === 'out') out.out = value;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const started = new Date();
const outDir = args.out || join(CONVERGE_DIR, stamp(started));
mkdirSync(outDir, { recursive: true });

const sessions = Array.from({ length: args.runs }, () => ({
  mode: 'swarm',
  persona: args.persona,
  seed: args.seed,
  rounds: args.rounds,
}));
console.log(`[noise] ${args.runs} identical ${args.persona} sessions, seed ${args.seed}, rounds ${args.rounds.join('-')}`);
const { rows } = await collectBots({ sessions, outDir: join(outDir, 'runs'), jobs: Math.min(args.jobs, args.runs), log: console.log });

const aggregates = rows.map((row) => aggregateSessions([row]));
const metrics = [
  ['tenSecondTestPercent', (agg) => agg.tenSecondTestPercent],
  ['roomKillShare', (agg) => agg.roomKillShare],
  ['verbCoverage', (agg) => agg.verbCoverage],
  ['dangerReadMedianMs', (agg) => agg.dangerReadMedianMs],
  ['deadEnds', (agg) => agg.deadEnds],
  ['simSeconds', (agg, i) => rows[i].simSeconds],
  ['kills', (agg, i) => rows[i].kills.total],
];

const values = {};
for (const [id, pick] of metrics) values[id] = aggregates.map((agg, i) => pick(agg, i));

const report = {
  schema: 'spaceface.convergeNoise.v1',
  at: started.toISOString(),
  runs: args.runs,
  persona: args.persona,
  seed: args.seed,
  rounds: args.rounds,
  sessions: rows.map((r) => ({ id: r.id, ok: r.ok, simSeconds: r.simSeconds, endReason: r.endReason, error: r.error })),
  metrics: {},
  deterministic: true,
};
for (const [id] of metrics) {
  const xs = values[id];
  const numbers = xs.filter((v) => Number.isFinite(Number(v))).map(Number);
  const spread = numbers.length >= 2 ? round(Math.max(...numbers) - Math.min(...numbers), 3) : null;
  const empty = numbers.length === 0;
  report.metrics[id] = { values: xs, spread, deterministic: empty ? true : spread === 0 };
  if (!empty && spread !== 0) report.deterministic = false;
}

writeFileSync(join(outDir, 'noise.json'), `${JSON.stringify(report, null, 2)}\n`);

const lines = [
  `# Noise band — ${report.at.slice(0, 16).replace('T', ' ')}`,
  '',
  `${args.runs} identical sessions (${args.persona}, seed ${args.seed}, rounds ${args.rounds.join('-')}).`,
  report.deterministic
    ? 'Every sim-derived metric is identical across the runs, so its band is 0 and the scoreboard says why.'
    : '**A sim-derived metric moved across identical runs**: the band of 0 is not safe and the non-determinism must be fixed.',
  '',
  '| Metric | ' + Array.from({ length: args.runs }, (_, i) => `run ${i + 1}`).join(' | ') + ' | spread |',
  '|---|' + Array.from({ length: args.runs }, () => '---:').join('|') + '|---:|',
];
for (const [id] of metrics) {
  const m = report.metrics[id];
  lines.push(`| ${id} | ${m.values.map((v) => (v == null ? 'n/a' : v)).join(' | ')} | ${m.spread ?? 'n/a'} |`);
}
lines.push('');
lines.push('Frame and load bands are not measured here; they come from the last three recorded `check:smooth` runs.');
writeFileSync(join(outDir, 'noise.md'), `${lines.join('\n')}\n`);

console.log(lines.join('\n'));
console.log(`wrote ${join(outDir, 'noise.json').replaceAll('\\', '/')}`);
process.exit(report.deterministic ? 0 : 1);
