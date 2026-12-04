#!/usr/bin/env node
// Headless player-bot runner. Example:
// node scripts/bot-run.mjs --mode=swarm --rounds=1-5 --persona=rigger:ordinary --seed=73311

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBotSession } from '../src/testing/bots/runner.js';

function parseArgs(argv) {
  const out = { mode: 'swarm', rounds: '1-5', persona: 'gunner:ordinary', seed: 73311, runs: 1, route: 'first-hour' };
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [key, value = 'true'] = arg.slice(2).split('=');
    out[key] = value;
  }
  out.seed = Number.parseInt(out.seed, 10) || 73311;
  out.runs = Math.max(1, Number.parseInt(out.runs, 10) || 1);
  out.difficulty = String(out.difficulty || 'standard');
  out.maxTicks = Number.isFinite(Number.parseInt(out['max-ticks'], 10)) ? Number.parseInt(out['max-ticks'], 10) : null;
  if (typeof out.rounds === 'string') {
    const [a, b] = out.rounds.split('-').map((v) => Number.parseInt(v, 10));
    out.rounds = [Number.isFinite(a) ? a : 1, Number.isFinite(b) ? b : (Number.isFinite(a) ? a : 5)];
  }
  return out;
}

function safeRunId(args, index) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${args.mode}-${args.persona.replace(':', '-')}-seed${args.seed + index}-${stamp}`;
}

const args = parseArgs(process.argv.slice(2));
const results = [];
for (let i = 0; i < args.runs; i += 1) {
  const runSeed = args.seed + i;
  const result = await runBotSession({
    mode: args.mode,
    route: args.route,
    persona: args.persona,
    seed: runSeed,
    rounds: args.rounds,
    difficulty: args.difficulty,
    maxTicks: args.maxTicks,
  });
  const id = safeRunId(args, i);
  const dir = join('.devshots', 'bots', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'metrics.json'), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(join(dir, 'intents.log'), result.intentLog.map((row) => `${row.t.toFixed(3)} ${row.text}`).join('\n') + '\n');
  results.push({ id, result });
  console.log(`${id}: ${result.endReason}; wave=${result.final.wave}; phase=${result.final.phase}; sim=${result.simSeconds}s; wall=${(result.wallMs / 1000).toFixed(2)}s; speedup=${result.speedup}x; ten-second=${result.tenSecondTest.percent}%`);
}

if (args.runs > 1) {
  const clears = results.filter(({ result }) => result.endReason.startsWith('cleared')).length;
  const deaths = results.filter(({ result }) => result.endReason === 'player-death').length;
  const summary = { runs: results.length, clears, deaths, ids: results.map(({ id }) => id) };
  if (args.mode === 'swarm' && args.rounds[0] <= 5 && args.rounds[1] >= 5) {
    summary.ironMaw = results.map(({ id, result }) => ({
      id,
      seed: result.seed,
      arrived: result.ironMaw?.start != null,
      swallowed: result.ironMaw?.swallowed.length ?? 0,
      defeated: result.ironMaw?.defeated != null,
      secondsFromArrival: result.ironMaw?.defeated?.secondsFromArrival ?? null,
      roundCleared: result.roundsCleared.includes(5),
      playerDied: result.deaths.some(death => death.wave === 5),
      endReason: result.endReason,
    }));
  }
  console.log(JSON.stringify(summary));
}
