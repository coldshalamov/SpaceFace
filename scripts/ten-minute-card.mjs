#!/usr/bin/env node
// The ten-minute card harness.
//
//   node scripts/ten-minute-card.mjs
//   node scripts/ten-minute-card.mjs --quick
//   node scripts/ten-minute-card.mjs --minutes=10 --seed=73311 --persona=rigger:ordinary
//   node scripts/ten-minute-card.mjs --captures=.devshots/converge/captures.json
//
// Plays a headless session with CX-007's player bots: Swarm rounds 1-3, then Adventure from
// launch to the first berth and job. Evaluates every machine-checkable line of the owner's card,
// lists the vision moments with their rubric, writes the daily report and never ticks an owner
// line. A game boot runs under the fleet lock when invoked through:
//   node scripts/fleet/game-lock.mjs run -- node scripts/ten-minute-card.mjs

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runCardSession } from './converge/session.js';
import { evaluateSession, SESSION_SCHEMA } from './converge/checks.js';
import { renderJSON, renderReport } from './converge/report.js';
import { coverage } from './converge/card.js';

function parseArgs(argv) {
  const out = {
    seed: 73311,
    persona: 'rigger:ordinary',
    minutes: 10,
    swarmSeconds: 240,
    maxWallMinutes: 14,
    out: '.devshots/converge',
    captures: null,
    write: true,
    check: false,
    quick: false,
    log: true,
  };
  for (const raw of argv) {
    if (raw === '--help' || raw === '-h') { out.help = true; continue; }
    const m = raw.match(/^--([^=]+)(?:=(.*))?$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key === 'seed') out.seed = Number.parseInt(value, 10) || out.seed;
    else if (key === 'persona') out.persona = String(value || out.persona);
    else if (key === 'minutes') out.minutes = Math.max(1, Number(value) || out.minutes);
    else if (key === 'swarm-seconds') out.swarmSeconds = Math.max(30, Number(value) || out.swarmSeconds);
    else if (key === 'max-wall-minutes') out.maxWallMinutes = Math.max(0, Number(value) || 0);
    else if (key === 'out') out.out = String(value || out.out);
    else if (key === 'captures') out.captures = String(value || '');
    else if (key === 'no-write') out.write = false;
    else if (key === 'quiet') out.log = false;
    else if (key === 'check') out.check = true;
    else if (key === 'quick') out.quick = true;
  }
  if (out.quick) {
    out.minutes = 2;
    out.swarmSeconds = 60;
    out.maxWallMinutes = 5;
  }
  return out;
}

function help() {
  return [
    'The ten-minute card harness',
    '',
    '  node scripts/ten-minute-card.mjs [options]',
    '',
    'Plays Swarm rounds 1-3 with an ordinary personality, then Adventure from launch to',
    'the first berth and the first job. Writes .devshots/converge/TEN_MINUTE_CARD.md.',
    '',
    '  --seed=N             session seed (default 73311)',
    '  --persona=P:S        CX-007 persona (default rigger:ordinary)',
    '  --minutes=N          total play minutes (default 10)',
    '  --swarm-seconds=N    Swarm cap in sim seconds (default 240)',
    '  --max-wall-minutes=N hard wall cap for the whole run (default 14, 0 = none)',
    '  --quick              two-minute smoke session',
    '  --captures=FILE      vision answers and frame paths as JSON',
    '  --out=DIR            report directory (default .devshots/converge)',
    '  --no-write           print the report, write nothing',
    '  --check              exit 1 when a machine check failed',
    '  --quiet              only the final summary',
    '',
    'The game boot must run under the fleet lock.',
  ].join('\n');
}

function readCaptures(path) {
  if (!path) return {};
  if (!existsSync(path)) throw new Error(`captures file not found: ${path}`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(help());
  process.exit(0);
}

const log = args.log ? (line) => console.log(line) : null;
const cov = coverage();
if (!cov.complete) {
  console.error(`The card is not fully covered: ${cov.machineCovered}/${cov.machineLines} machine lines have a check.`);
  process.exit(2);
}

const totalSimSeconds = Math.round(args.minutes * 60);
log?.(`Ten-minute card: seed ${args.seed}, ${args.persona}, ${totalSimSeconds} s of play, Swarm cap ${args.swarmSeconds} s.`);

const session = await runCardSession({
  seed: args.seed,
  persona: args.persona,
  totalSimSeconds,
  swarmSeconds: args.swarmSeconds,
  maxWallMinutes: args.maxWallMinutes,
  log,
}).catch((error) => {
  const message = String(error?.stack || error?.message || error).slice(0, 2000);
  log?.(`Session failed: ${message.split('\n')[0]}`);
  return {
    schema: SESSION_SCHEMA,
    generatedAt: new Date().toISOString(),
    seed: args.seed,
    persona: args.persona,
    totalSimSeconds: 0,
    plan: { totalSimSeconds, swarmSeconds: args.swarmSeconds, adventureSeconds: Math.max(0, totalSimSeconds - args.swarmSeconds) },
    stoppedBecause: 'the session failed to start',
    legs: [{
      mode: 'session', simSeconds: 0, wallMs: 0, endReason: 'error', error: message,
      throws: [], impacts: [], kills: [], deaths: [], dockings: [], samples: [], smooth: null,
    }],
  };
});

const captures = readCaptures(args.captures);
const evaluation = evaluateSession(session, { captures });
const report = renderReport(evaluation);
const json = renderJSON(evaluation);

if (args.write) {
  const outDir = resolve(args.out);
  mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const runDir = join(outDir, 'runs', stamp);
  mkdirSync(runDir, { recursive: true });
  writeFileSync(join(outDir, 'TEN_MINUTE_CARD.md'), report);
  writeFileSync(join(outDir, 'TEN_MINUTE_CARD.json'), json);
  writeFileSync(join(runDir, 'session.json'), `${JSON.stringify(session, null, 2)}\n`);
  writeFileSync(join(runDir, 'report.md'), report);
  writeFileSync(join(runDir, 'evaluation.json'), json);
  log?.(`Wrote ${join(outDir, 'TEN_MINUTE_CARD.md')}`);
} else {
  console.log(report);
}

const summary = evaluation.summary;
console.log(`Card: ${summary.pass} PASS · ${summary.fail} FAIL · ${summary.owner} OWNER · ${session.totalSimSeconds} s played`);
for (const row of evaluation.rows) {
  console.log(`  ${row.number}. ${row.verdict.padEnd(5)} machine=${row.machine} vision=${row.vision} — ${row.line}`);
  if (row.machine === 'FAIL') console.log(`     ${row.machineDetail}`);
}
if (evaluation.machine.firstJob && !evaluation.machine.firstJob.ok) {
  console.log(`  first job: FAIL — ${evaluation.machine.firstJob.details}`);
}

if (args.check && (summary.fail > 0 || evaluation.machine.firstJob?.ok !== true)) process.exit(1);
