#!/usr/bin/env node
// scripts/probe-gl-draw-errors-repeat.mjs — run the draw-error probe several times inside ONE
// game-lock turn, and stop at the first draw the driver refuses.
//
// GL-ERROR-1 is intermittent: a full playable route raises the refusal in roughly half the runs
// seen in .devshots, so a single capture proves nothing when it is clean. Every probe boot is a
// fresh browser profile, so a repeat is an independent sample of the same cold route. This wrapper
// exists so one lock turn can take three samples instead of one.
//
// Run through the one-game lock (the children inherit its ownership and do not re-lock):
//   node scripts/fleet/game-lock.mjs run -- node scripts/probe-gl-draw-errors-repeat.mjs --attempts=3
//
// Exit codes: 0 every attempt ran and no draw was refused, 1 a refusal was witnessed (the attempt's
// report names the program), 2 the wrapper itself failed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const argv = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const match = arg.match(/^--([^=]+)(?:=(.*))?$/);
  return match ? [match[1], match[2] ?? true] : [arg, true];
}));
if (argv.help) {
  console.log('node scripts/probe-gl-draw-errors-repeat.mjs [--attempts=3] [--seconds=10] [--mode=frame|perdraw] [--out=DIR]');
  console.log('Runs the ordinary New Game route repeatedly in one lock turn; stops at the first refused draw.');
  process.exit(0);
}
const { requireGameLock } = await import('./lib/gameLockOwnership.mjs');
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-gl-draw-errors-repeat.mjs --attempts=3');

const ATTEMPTS = Math.max(1, Math.min(6, Number(argv.attempts || 3) | 0));
const LABEL = String(argv.label || `gl-draw-errors-repeat-${new Date().toISOString().replace(/[:.]/g, '-')}`);
const OUT = path.resolve(ROOT, String(argv.out || `.devshots/gl-draw-errors/${LABEL}`));
mkdirSync(OUT, { recursive: true });
const probe = fileURLToPath(new URL('./probe-gl-draw-errors.mjs', import.meta.url));

const summary = { schema: 'spaceface.gl-draw-error-repeat.v1', label: LABEL, attempts: ATTEMPTS, runs: [], refused: false, refusedAt: null };
for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
  const out = path.join(OUT, `attempt-${attempt}`);
  const args = [probe, `--out=${out}`, `--mode=${String(argv.mode || 'frame')}`,
    `--seconds=${Number(argv.seconds || 10)}`];
  if (argv.route) args.push(`--route=${argv.route}`);
  console.log(`[gl-draw-repeat] attempt ${attempt}/${ATTEMPTS} -> ${out}`);
  const started = Date.now();
  const child = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: process.env, windowsHide: true });
  const run = { attempt, exitCode: child.status, seconds: (Date.now() - started) / 1000, out, report: existsSync(path.join(out, 'report.json')) };
  summary.runs.push(run);
  if (child.status === 1) {
    summary.refused = true;
    summary.refusedAt = out;
    break;
  }
  if (child.status !== 0) {
    summary.error = `attempt ${attempt} exited ${child.status}`;
    break;
  }
}
summary.finishedAt = new Date().toISOString();
writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 1));
console.log(`[gl-draw-repeat] ${summary.runs.length} attempt(s), refused=${summary.refused}${summary.refusedAt ? ` at ${summary.refusedAt}` : ''}`);
process.exit(summary.refused ? 1 : (summary.error ? 2 : 0));
