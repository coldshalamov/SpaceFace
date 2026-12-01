#!/usr/bin/env node
// SWARM-LATE-ROUNDS-1 — the late course rounds on the real authoritative runtime.
//
// For every non-boss round 11-29, opens a Swarm run at that round on the Foundry's authored
// ladder seed and plays it with the bench pilot for the round's designed length. Reports the
// per-second peak of live cohort hulls (the number the frame budget pays for), the round's
// peak, its mean, and every second at or over the room's own concurrency gate.
//
// CLI: node scripts/check-swarm-late-rounds.mjs [--arena=helios_core] [--seconds=50] [--json]
import { simulateCrucibleSwarm } from './lib/bench/crucibleBench.mjs';
import { SWARM_ARCADE_SEEDS } from '../src/data/swarmLadder.js';
import { SWARM_SPAWN_CAP } from '../src/data/swarmMode.js';
import { swarmTwistFor } from '../src/data/swarmTwists.js';

const arg = (name, fallback) => {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};
const ARENA = arg('arena', 'helios_core');
const SECONDS = Math.max(10, Number(arg('seconds', '50')) || 50);
const JSON_OUT = process.argv.includes('--json');
const ONLY = arg('rounds', '').split(',').map((n) => Number(n)).filter((n) => Number.isInteger(n));
const SEED = SWARM_ARCADE_SEEDS[ARENA];
const ROUNDS = (ONLY.length ? ONLY : [11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23, 24, 26, 27, 28, 29]);

if (!Number.isInteger(SEED)) {
  console.error(`unknown arena '${ARENA}' — the course check needs a ladder room`);
  process.exit(2);
}

const report = { arena: ARENA, seed: SEED, seconds: SECONDS, gate: SWARM_SPAWN_CAP, rounds: [] };

for (const wave of ROUNDS) {
  const perSecond = [];
  let activeT0 = null;
  let peak = 0;
  let sum = 0;
  let samples = 0;
  const diag = { singers: 0, singerWardenActive: 0, riders: 0, departureDirs: [], castSeen: [] };
  const castSeen = new Set();
  let busHooked = false;
  const started = Date.now();
  const result = await simulateCrucibleSwarm({
    arenaId: ARENA,
    seed: SEED,
    startWave: wave,
    waveCount: wave,
    tickCap: (SECONDS + 4) * 60,
    pilot: 'bench',
    onTick({ state, tick, runtime }) {
      if (!busHooked && runtime && runtime.bus && typeof runtime.bus.on === 'function') {
        busHooked = true;
        runtime.bus.on('freight:departed', (p) => {
          if (p && Number.isInteger(p.dir)) diag.departureDirs.push(p.dir);
        });
      }
      if (!state.run || state.run.wave !== wave || state.run.phase !== 'active') return;
      if (activeT0 == null) activeT0 = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
      const t = (Number.isFinite(state.simTime) ? state.simTime : tick / 60) - activeT0;
      if (t < 0 || t > SECONDS) return;
      const sec = Math.floor(t);
      let live = 0;
      for (const e of state.entityList || []) {
        if (!e || e.alive === false || !e.data) continue;
        if (e.data.runCohort !== 'survival') continue;
        if (e.type !== 'ship' && e.type !== 'drone') continue;
        live += 1;
        if (typeof e.data.lootTableId === 'string') castSeen.add(e.data.lootTableId);
        if (e.data.swarmChoirSinger === true) {
          diag.singers = Math.max(diag.singers, 1);
          if (e.data.swarmSpecialist?.kind === 'warden' && e.data.swarmSpecialist.phase === 'active') {
            diag.singerWardenActive = 1;
          }
        }
        if (e.data.swarmFreightRider) diag.riders = Math.max(diag.riders, 1);
      }
      perSecond[sec] = Math.max(perSecond[sec] || 0, live);
      peak = Math.max(peak, live);
      sum += live;
      samples += 1;
    },
  });
  const overGate = perSecond.map((n, s) => (n >= SWARM_SPAWN_CAP ? s : -1)).filter((s) => s >= 0);
  diag.castSeen = [...castSeen].sort();
  const row = {
    round: wave,
    twist: swarmTwistFor(wave, ARENA)?.id || null,
    peak,
    mean: samples ? Number((sum / samples).toFixed(2)) : 0,
    alivePerSecond: perSecond.map((n) => (Number.isFinite(n) ? n : 0)),
    overGateSeconds: overGate,
    stopReason: result.stopReason,
    wavesReached: result.wavesReached,
    wallMs: Date.now() - started,
    diag,
  };
  report.rounds.push(row);
  if (!JSON_OUT) {
    console.log(`round ${wave}: peak ${row.peak} mean ${row.mean} overGate ${overGate.length ? overGate.join(',') : 'none'}`
      + ` (${row.stopReason}, ${row.wallMs} ms)`);
    console.log(`  twist ${row.twist || '-'}`);
    console.log(`  alive/s ${row.alivePerSecond.join(' ')}`);
    console.log(`  cast ${diag.castSeen.join(' ')}`);
    if (wave === 16) console.log(`  lane dirs ${diag.departureDirs.join(' ')}`);
    if (wave === 23) console.log(`  singer ${diag.singers ? 'stamped' : 'MISSING'}, guard link ${diag.singerWardenActive ? 'active' : 'not seen'}`);
    if (wave === 27) console.log(`  freight rider ${diag.riders ? 'seen' : 'MISSING'}`);
  }
}

if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const over = report.rounds.filter((r) => r.overGateSeconds.length > 0);
  console.log(over.length
    ? `FLAG: ${over.length} round(s) held live hulls at the ${SWARM_SPAWN_CAP} gate: ${over.map((r) => r.round).join(', ')}`
    : `all ${report.rounds.length} rounds stayed under the ${SWARM_SPAWN_CAP}-hull gate`);
}
