// CX-080 — the gate half of the scoreboard.
//
// Collect the machine-readable receipt of this exact CX-006 invocation. The optional
// no-boot run is useful for development without qualifying the real player route.

import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { ROOT, lastMeaningfulLine, nodeScriptArgv, readJson, runChild, slug } from '../util.mjs';

const GATE_SCRIPT = join(ROOT, 'scripts', 'gate-show-route.mjs');
const GATE_SCHEMA = 'spaceface.showRouteGate.v1';
const BASE_STEPS = ['sim-47a', 'src-checks', 'swarm-bot', 'adventure-bot'];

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

export function summarizeGateReceipt(doc, { withBoot = false, childOk = false, childFailure = '' } = {}) {
  const scope = withBoot ? 'full' : 'no-boot';
  const expected = [...BASE_STEPS, ...(withBoot ? ['real-boot'] : []), 'ui-bench'];
  const usable = doc?.schema === GATE_SCHEMA && doc.mode === scope && Array.isArray(doc.steps);
  const steps = usable ? doc.steps.map(step => ({
    id: step?.id,
    pass: step?.ok === true,
    wallMs: step?.durationMs ?? null,
    failure: step?.ok === true ? null : (step?.detail || 'failed'),
  })) : [];
  const covered = steps.length === expected.length && steps.every((step, i) => step.id === expected[i]);
  const pass = childOk && usable && covered && doc.ok === true && steps.every(step => step.pass);
  const firstRed = steps.find(step => !step.pass);
  return {
    scope, withBoot, pass, complete: pass && withBoot, steps,
    passed: steps.filter(step => step.pass).length,
    total: expected.length,
    failure: pass ? null : firstRed?.failure || (!usable ? 'no valid receipt for this gate invocation'
      : !covered ? 'gate receipt omitted a requested step' : childFailure || 'gate did not pass'),
  };
}

export async function collectGate({ outDir, withBoot = false, budgetScale = 1, log = console.log }) {
  if (existsSync(GATE_SCRIPT)) {
    const gateDir = resolve(outDir, 'gate');
    mkdirSync(gateDir, { recursive: true });
    // Even a reused --out directory needs an invocation-specific receipt.
    const receiptDir = mkdtempSync(join(gateDir, 'show-route-'));
    const receiptPath = join(receiptDir, 'result.json');
    const args = [GATE_SCRIPT, `--out=${receiptDir}`, ...(withBoot ? [] : ['--no-boot'])];
    if (budgetScale > 1) args.push(`--budget-scale=${budgetScale}`);
    log(`[gate] running CX-006 ${withBoot ? 'including real boot' : 'without real boot'} at budget x${budgetScale}`);
    const child = await runChild({
      command: process.execPath,
      args,
      timeoutMs: (withBoot ? 16 : 7) * 60_000 * Math.max(1, budgetScale),
      logPath: join(receiptDir, 'gate-show-route.log'),
    });
    const doc = readJson(receiptPath, null);
    return {
      route: 'gate-show-route', present: true, budgetScale, wallMs: child.wallMs,
      ...summarizeGateReceipt(doc, { withBoot, childOk: child.ok, childFailure: lastMeaningfulLine(child.err || child.out) }),
      evidence: doc ? relative(outDir, receiptPath).replaceAll('\\', '/') : null,
      note: withBoot ? 'CX-006 full show-route gate.' : 'Real player boot is not covered by this gate invocation.',
    };
  }

  log('[gate] scripts/gate-show-route.mjs is absent; running the gate\'s steps 1-3 directly, in parallel');
  const started = Date.now();
  const steps = await Promise.all(DIRECT_STEPS.map((step) => runDirectStep(step, outDir)));
  return {
    route: 'direct-subset',
    present: false,
    scope: 'direct-subset',
    complete: false,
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
