#!/usr/bin/env node
// CX-018 Gap 6 before/after measurement on 3 seeded Swarm bot runs (rounds 1..10).
// Logs every combatPace ease-in with hostile count inside the 720x640 WU radius,
// checks for any false ease-in (< 3 hostiles), and records per-tick wall-time p50/p95 in rounds 8..10.
import { performance } from 'node:perf_hooks';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runBotSession } from '../src/testing/bots/runner.js';
import { countCombatPaceHostiles } from '../src/systems/combatPace.js';
import { ADAPTIVE_PACE_DEFAULT } from '../src/core/gameState.js';
import {
  COMBAT_PACE_TIME_SOURCE,
  readTimeEffectScale,
  readTimeEffectsRequests,
} from '../src/core/timeEffects.js';

const SEEDS = [73311, 73312, 73313];
const label = process.argv.find((a) => a.startsWith('--label='))?.split('=')[1] || 'run';
const paceArg = process.argv.find((a) => a.startsWith('--pace='))?.split('=')[1] || 'default';
const paceForced = paceArg === 'off' ? false : paceArg === 'on' ? true : null;
const outDir = path.join('.devshots', 'codex', 'CX-018');
mkdirSync(outDir, { recursive: true });

function percentile(arr, p) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return Math.round(sorted[idx] * 1000) / 1000;
}

const runs = [];
for (const seed of SEEDS) {
  const easeIns = [];
  const stuntSlowMos = [];
  const r8to10StepMs = [];
  let wasPaceActive = false;
  let wasStuntSlow = false;
  let lastTickAt = null;
  let paceTicks = 0;
  let totalTicks = 0;
  let r8to10PaceTicks = 0;
  let r8to10TotalTicks = 0;

  const makeCompletion = (leg) => ({ state, bus }) => {
    if (paceForced !== null && state.settings?.accessibility?.slowMotionInHeavyFights !== paceForced) {
      state.settings.accessibility.slowMotionInHeavyFights = paceForced;
      bus?.emit?.('settings:changed', {
        section: 'accessibility',
        key: 'slowMotionInHeavyFights',
        value: paceForced,
      });
    }
    const nowMs = performance.now();
    const tickMs = lastTickAt != null ? nowMs - lastTickAt : null;
    lastTickAt = nowMs;
    totalTicks += 1;

    const wave = state.run?.wave || 0;
    const paceScale = readTimeEffectScale(state, COMBAT_PACE_TIME_SOURCE);
    const reqs = readTimeEffectsRequests(state);
    const hasMomentSource = Object.keys(reqs).some((k) => k.includes('moment') || k.includes('stunt'));
    const stuntActive = hasMomentSource
      || (state.stunts?.moment?.pulseUntil > (state.simTime || 0) && state.settings?.gameplay?.stuntMoments === 'cinematic');
    const paceActive = paceScale < 0.999;

    if (paceActive) paceTicks += 1;
    if (wave >= 8 && wave <= 10) {
      r8to10TotalTicks += 1;
      if (paceActive) r8to10PaceTicks += 1;
      if (tickMs != null && tickMs >= 0 && tickMs < 200) r8to10StepMs.push(tickMs);
    }

    if (paceActive && !wasPaceActive) {
      const player = state.entities?.get(state.playerId);
      const hostiles = countCombatPaceHostiles(state, player);
      easeIns.push({
        leg,
        wave,
        simTime: Math.round((state.simTime || 0) * 100) / 100,
        hostilesInRadius: hostiles,
        paceScale: Math.round(paceScale * 1000) / 1000,
      });
    }
    if (stuntActive && !wasStuntSlow) {
      stuntSlowMos.push({
        leg,
        wave,
        simTime: Math.round((state.simTime || 0) * 100) / 100,
        paceScale: Math.round(paceScale * 1000) / 1000,
      });
    }
    wasPaceActive = paceActive;
    wasStuntSlow = stuntActive;
    return null;
  };

  lastTickAt = null;
  const mainRes = await runBotSession({
    mode: 'swarm',
    persona: 'rigger:ordinary',
    seed,
    rounds: [1, 10],
    maxTicks: 60 * 180,
    completion: makeCompletion('r1-10'),
  });

  // Ensure rounds 8-10 are measured directly even if the r1-10 bot died or hit tick limit before round 8.
  let lateRes = null;
  if (r8to10TotalTicks < 600) {
    wasPaceActive = false;
    wasStuntSlow = false;
    lastTickAt = null;
    lateRes = await runBotSession({
      mode: 'swarm',
      persona: 'rigger:ordinary',
      seed,
      wave: 8,
      rounds: [8, 10],
      maxTicks: 60 * 90,
      completion: makeCompletion('r8-10'),
    });
  }

  const falseEaseIns = easeIns.filter((e) => e.hostilesInRadius < 3);
  const row = {
    seed,
    adaptivePaceDefault: ADAPTIVE_PACE_DEFAULT,
    mainEndReason: mainRes.endReason,
    mainFinalWave: mainRes.final.wave,
    mainSimS: mainRes.simSeconds,
    lateLegEndReason: lateRes ? lateRes.endReason : null,
    lateLegWave: lateRes ? lateRes.final.wave : null,
    easeInCount: easeIns.length,
    falseEaseInCount: falseEaseIns.length,
    easeIns: easeIns.slice(0, 30),
    stuntSlowMoCount: stuntSlowMos.length,
    paceActiveSharePct: totalTicks ? Math.round((paceTicks / totalTicks) * 1000) / 10 : 0,
    r8to10Samples: r8to10StepMs.length,
    r8to10PaceSharePct: r8to10TotalTicks ? Math.round((r8to10PaceTicks / r8to10TotalTicks) * 1000) / 10 : 0,
    r8to10StepP50Ms: percentile(r8to10StepMs, 0.5),
    r8to10StepP95Ms: percentile(r8to10StepMs, 0.95),
  };
  runs.push(row);
  console.log(JSON.stringify(row));
}

const summary = {
  label,
  adaptivePaceDefault: ADAPTIVE_PACE_DEFAULT,
  runs,
};
writeFileSync(path.join(outDir, `gap6-bot-${label}.json`), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`Saved ${path.join(outDir, `gap6-bot-${label}.json`)}`);
