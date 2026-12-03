#!/usr/bin/env node
// CX-080 — one headless bot session, in its own process.
//
// The scoreboard never runs CX-007's pilot loop in its own process: a session that faults must
// cost one row, not the run. This file is the one adapter between the scoreboard and the
// documented CX-007 interface (`runBotSession` from src/testing/bots/runner.js). It changes no
// existing file and reuses the bot's own pilot, bridge and metrics.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBotSession } from '../../src/testing/bots/runner.js';

function parse(argv) {
  const out = { mode: 'swarm', persona: 'gunner:ordinary', seed: 73311, route: 'first-hour', out: null };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    out[key] = value;
  }
  out.seed = Number.parseInt(out.seed, 10) || 73311;
  out.persona = String(out.persona);
  out.difficulty = String(out.difficulty || 'standard');
  if (out.rounds && typeof out.rounds === 'string') {
    const [a, b] = out.rounds.split('-').map((v) => Number.parseInt(v, 10));
    out.rounds = [Number.isFinite(a) ? a : 1, Number.isFinite(b) ? b : (Number.isFinite(a) ? a : 10)];
  }
  if (out['max-ticks']) out.maxTicks = Number.parseInt(out['max-ticks'], 10) || null;
  return out;
}

function summary(result) {
  return {
    ok: true,
    mode: result.mode,
    persona: result.persona,
    seed: result.seed,
    endReason: result.endReason,
    simSeconds: result.simSeconds,
    wallMs: result.wallMs,
    speedup: result.speedup,
    roundsCleared: result.roundsCleared,
    tenSecondTest: result.tenSecondTest,
    kills: result.kills,
    verbUse: result.verbUse,
    throwHitWithin2s: result.throwHitWithin2s,
    firstThrowS: result.firstThrowS,
    releaseGradeMix: result.releaseGradeMix,
    hummingbird: result.hummingbird,
    dangerReads: result.dangerReads,
    stuckAndDeadEnds: result.stuckAndDeadEnds,
    intentLog: result.intentLog,
    final: result.final,
  };
}

const args = parse(process.argv.slice(2));
const started = Date.now();
try {
  const result = await runBotSession({
    mode: args.mode,
    route: args.route,
    persona: args.persona,
    seed: args.seed,
    rounds: args.rounds || [1, 5],
    difficulty: args.difficulty,
    maxTicks: args.maxTicks || null,
  });
  const row = summary(result);
  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(join(args.out, 'metrics.json'), `${JSON.stringify(row, null, 2)}\n`);
  }
  row.wallMsTotal = Date.now() - started;
  console.log(`CONVERGE_SESSION ${JSON.stringify(row)}`);
  process.exit(0);
} catch (error) {
  const row = {
    ok: false,
    mode: args.mode,
    persona: args.persona,
    seed: args.seed,
    error: String(error && error.message ? error.message : error),
    stack: String(error && error.stack ? error.stack : '').split('\n').slice(0, 12).join('\n'),
    wallMsTotal: Date.now() - started,
  };
  if (args.out) {
    mkdirSync(args.out, { recursive: true });
    writeFileSync(join(args.out, 'error.json'), `${JSON.stringify(row, null, 2)}\n`);
  }
  console.log(`CONVERGE_SESSION ${JSON.stringify(row)}`);
  process.exit(0); // the scoreboard reads `ok:false`; a non-zero child exit is reserved for crashes.
}
