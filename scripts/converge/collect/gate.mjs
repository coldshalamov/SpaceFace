// CX-080 — the gate half of the scoreboard.
//
// CX-006's show-route gate (`scripts/gate-show-route.mjs`) is the plan's first input. It does not
// exist yet. Until it lands, this collector runs the three checks the gate's own steps 1-3 name,
// directly, in parallel, and reports them as three steps with a note that the show-route gate is
// still unbuilt. When the gate lands, the collector runs it with `--no-boot` (its own target is
// six minutes without a boot) and parses its per-step summary, so nothing here needs rewriting.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, lastMeaningfulLine, nodeScriptArgv, runChild, slug } from '../util.mjs';

const GATE_SCRIPT = join(ROOT, 'scripts', 'gate-show-route.mjs');
const GATE_SUMMARY_DIR = join(ROOT, '.devshots', 'gate');

const DIRECT_STEPS = Object.freeze([
  { id: 'sim-golden', script: 'check:sim', timeoutMs: 9 * 60 * 1000 },
  { id: 'src-syntax', script: 'check:src-syntax', timeoutMs: 6 * 60 * 1000 },
  { id: 'src-imports', script: 'check:src-imports', timeoutMs: 9 * 60 * 1000 },
]);

async function runDirectStep(step, outDir) {
  const argv = nodeScriptArgv(step.script);
  const started = Date.now();
  const child = argv
    ? await runChild({
      command: process.execPath,
      args: argv,
      timeoutMs: step.timeoutMs,
      logPath: join(outDir, 'gate', `${slug(step.id)}.log`),
    })
    : { ok: false, code: null, timedOut: false, wallMs: 0, out: '', err: `script ${step.script} does not start with node` };
  const detail = lastMeaningfulLine(child.ok ? child.out : (child.err || child.out));
  return {
    id: step.id,
    pass: child.ok === true,
    wallMs: child.wallMs || Date.now() - started,
    timedOut: child.timedOut === true,
    failure: child.ok ? null : (detail || `exit ${child.code}`),
    logPath: `gate/${slug(step.id)}.log`,
  };
}

function parseGateSummary(text) {
  const steps = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(PASS|FAIL)\s+([^\s:]+)(?::\s*(.*))?$/);
    if (m) steps.push({ id: m[2], pass: m[1] === 'PASS', failure: m[1] === 'PASS' ? null : (m[3] || 'failed') });
  }
  return steps;
}

// Only this invocation's summary counts. A summary left by an earlier agent must never be read
// as this run's steps, even when the gate itself did not write one.
function gateSummarySince(startedMs) {
  try {
    const dates = readdirSync(GATE_SUMMARY_DIR)
      .map((name) => ({ name, path: join(GATE_SUMMARY_DIR, name, 'summary.md') }))
      .filter((row) => existsSync(row.path))
      .map((row) => ({ ...row, mtime: statSync(row.path).mtimeMs }))
      .filter((row) => row.mtime >= startedMs)
      .sort((a, b) => b.mtime - a.mtime);
    return dates.length ? readFileSync(dates[0].path, 'utf8') : null;
  } catch {
    return null;
  }
}

export async function collectGate({ outDir, withBoot = false, log = console.log }) {
  if (existsSync(GATE_SCRIPT)) {
    const started = Date.now();
    const args = [GATE_SCRIPT, '--no-boot'];
    log('[gate] scripts/gate-show-route.mjs is present; running it with --no-boot');
    const child = await runChild({
      command: process.execPath,
      args,
      timeoutMs: 15 * 60 * 1000,
      logPath: join(outDir, 'gate', 'gate-show-route.log'),
    });
    const steps = parseGateSummary(gateSummarySince(started));
    return {
      route: 'gate-show-route',
      present: true,
      withBoot: withBoot === true,
      pass: child.ok,
      wallMs: child.wallMs || Date.now() - started,
      steps,
      passed: steps.filter((s) => s.pass).length,
      total: steps.length,
      failure: child.ok ? null : lastMeaningfulLine(child.err || child.out),
      note: 'CX-006 show-route gate, --no-boot (its boot step runs separately through the game lock).',
    };
  }

  log('[gate] scripts/gate-show-route.mjs is absent; running the gate\'s steps 1-3 directly, in parallel');
  const started = Date.now();
  const steps = await Promise.all(DIRECT_STEPS.map((step) => runDirectStep(step, outDir)));
  return {
    route: 'direct-subset',
    present: false,
    withBoot: false,
    pass: steps.every((s) => s.pass),
    wallMs: Date.now() - started,
    steps,
    passed: steps.filter((s) => s.pass).length,
    total: steps.length,
    failure: steps.find((s) => !s.pass)?.failure || null,
    note: 'CX-006 show-route gate is not built yet; these are its steps 1-3 (sim golden, syntax, '
      + 'imports). Steps 4-6 (Swarm bot, Adventure bot, playable boot) are covered by the scoreboard\'s '
      + 'own bot panel and are recorded separately.',
  };
}
