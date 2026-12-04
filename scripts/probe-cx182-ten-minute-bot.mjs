#!/usr/bin/env node
/**
 * CX-182 — a real bot run, heard by the real floor-marks code.
 *
 * Runs headless bot sessions (the sim, no renderer) and lets src/render/floorMarks.js listen to
 * the live bus exactly as it does in the game: the same events, the same tumble and loaded-swing
 * pollers. The floor it produces is recorded as snapshots, for capture-cx182-floor-marks.mjs to
 * render on the real Foundry deck. Read-only towards the sim: the system never writes it.
 *
 *   node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-ten-minute-bot.mjs [--seconds=600] [--persona=rigger:expert] [--seed=73311]
 */
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';
import { runBotSession } from '../src/testing/bots/runner.js';
import { BOT_FRAME_DT } from '../src/testing/bots/harness.js';
import {
  FLOOR_MARK_CAPACITY,
  FLOOR_MARK_KIND_COUNT,
  FLOOR_MARK_KIND_NAMES,
  createFloorMarksSystem,
} from '../src/render/floorMarks.js';
import { requireGameLock } from './lib/gameLockOwnership.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
requireGameLock('node scripts/fleet/game-lock.mjs run -- node scripts/probe-cx182-ten-minute-bot.mjs');
const OUT = path.join(ROOT, '.devshots', 'codex', 'CX-182');

const argv = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
  const [k, v = 'true'] = a.slice(2).split('=');
  return [k, v];
}));
const SECONDS = Number(argv.seconds) || 600;
const PERSONA = String(argv.persona || 'rigger:expert');
const SEED = Number(argv.seed) || 73311;
const SNAP_EVERY_S = 37.5;
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

function snapshotFloor(fm, vis) {
  const ring = fm.ring;
  const marks = [];
  const byKind = new Array(FLOOR_MARK_KIND_COUNT).fill(0);
  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    if (ring.active[i] === 0) continue;
    const v = ring.computeSlotVisual(i, vis);
    if (!v.active || v.alpha <= 0.001) continue;
    byKind[v.kind] += 1;
    // Each mark as it stands at this moment: its kind and shape, where and how big, the heat it
    // was laid with, and how old it is now (the age is what a replay must restore, or every
    // cooled trail would stand on the floor as if just laid).
    marks.push([v.kind, v.shape, r2(v.worldX), r2(v.worldZ), r2(v.sizeX), r2(v.sizeZ), r3(v.angle),
      r3(ring.heat0[i]), r2(ring.age[i]), v.retiring ? 1 : 0, r2(ring.retireElapsed[i])]);
  }
  return { active: ring.activeCount, reused: ring.reusedCount, byKind, marks };
}

async function recordSession({ persona, seed, maxTicks, timeOffset, report }) {
  let fm = null;
  const vis = {};
  const prevAlpha = new Float32Array(FLOOR_MARK_CAPACITY);
  const prevBirth = new Uint32Array(FLOOR_MARK_CAPACITY);
  let havePrev = false;
  let nextSnapAt = 0;
  let simT = 0;
  const session = {
    seed, persona, snapshots: [], pops: 0, eventCounts: {}, killCauses: {}, roundsCleared: [],
    tether: { activeTicks: 0, loadedTicks: 0, loadedMovingTicks: 0, maxLoad: 0, firstLoadedMovingAt: null },
  };

  const result = await runBotSession({
    mode: 'swarm',
    route: 'first-hour',
    persona,
    seed,
    rounds: [1, 999],
    maxTicks,
    instrumentation: ({ rt, state, bus, bot, bridge }) => {
      fm = createFloorMarksSystem(new THREE.Scene());
      fm.bindBus(bus, state);
      const ctx = { active: true, state };
      fm.update(0, ctx);
      const listen = ['entity:killed', 'player:death', 'bombs:detonated', 'charge:detonated', 'chain:detonated',
        'environment:detonated', 'swarm:broodBurst', 'combat:shockwavePass', 'physics:floorLanding', 'physics:impact',
        'combat:collisionConsequence', 'tether:whipImpact', 'emergent:contact', 'massline:throw', 'tether:released',
        'tether:broken', 'stageKiller:kill', 'combat:crushed', 'foundry:hearthVent', 'vfx:burst'];
      const offs = listen.map((name) => bus.on(name, (p) => {
        session.eventCounts[name] = (session.eventCounts[name] || 0) + 1;
        if (name === 'entity:killed' && p) {
          const cause = `${p.type || '?'}:${p.damageType || p.cause || p.killerId || 'none'}`;
          session.killCauses[cause] = (session.killCauses[cause] || 0) + 1;
        }
      }));
      const take = (tag) => {
        const player = state.entities.get(state.playerId);
        session.snapshots.push({
          t: r2(timeOffset + simT), tag,
          player: player && player.pos ? { x: r2(player.pos.x), z: r2(player.pos.z) } : null,
          ...snapshotFloor(fm, vis),
        });
      };
      offs.push(bus.on('run:waveCleared', (p = {}) => {
        const wave = Number.isInteger(p.wave) ? p.wave : state.run?.wave;
        if (Number.isInteger(wave) && !session.roundsCleared.includes(wave)) session.roundsCleared.push(wave);
        take(`round-${wave}-cleared`);
      }));
      // The runtime is frozen, so the per-tick hook rides on the bridge call that follows every
      // sim step: the floor hears each tick's events the moment they exist, as it does in the game.
      const afterTick = () => {
        fm.update(BOT_FRAME_DT, ctx);
        // How close the pilot came to a loaded swing (load >= 0.6 with the towed body moving).
        const tether = state.player && state.player.tether;
        if (tether && tether.active && tether.targetId != null) {
          const t = session.tether;
          t.activeTicks += 1;
          const load = Number(tether.load) || 0;
          if (load > t.maxLoad) t.maxLoad = r3(load);
          const towed = state.entities.get(tether.targetId);
          const speed = towed && towed.vel ? Math.hypot(towed.vel.x || 0, towed.vel.z || 0) : 0;
          if (load >= 0.6) {
            t.loadedTicks += 1;
            if (speed >= 60) {
              t.loadedMovingTicks += 1;
              if (t.firstLoadedMovingAt == null) t.firstLoadedMovingAt = r2(timeOffset + state.simTime);
            }
          }
        }
        // Nothing may pop: a slot is only reused after its mark has faded to nothing.
        const ring = fm.ring;
        for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
          if (ring.active[i] === 0) { prevBirth[i] = 0; continue; }
          const v = ring.computeSlotVisual(i, vis);
          if (havePrev && ring.birthOrder[i] !== prevBirth[i] && prevAlpha[i] > 0.03) session.pops += 1;
          prevAlpha[i] = v.alpha;
          prevBirth[i] = ring.birthOrder[i];
        }
        havePrev = true;
        simT = state.simTime;
        if (simT >= nextSnapAt) {
          take(`t-${r2(timeOffset + simT)}`);
          nextSnapAt += SNAP_EVERY_S;
        }
      };
      let restore = () => {};
      let hookSite = 'bridge.drainActionReceipts';
      try {
        const drain = bridge.drainActionReceipts;
        bridge.drainActionReceipts = function tick(...args) {
          afterTick();
          return drain.apply(this, args);
        };
        restore = () => { bridge.drainActionReceipts = drain; };
      } catch (_) {
        // A frozen bridge: the bot's decision runs once per tick, just before the sim step.
        hookSite = 'bot.decide';
        const decide = bot.decide;
        bot.decide = function hooked(...args) {
          afterTick();
          return decide.apply(this, args);
        };
        restore = () => { bot.decide = decide; };
      }
      session.hookSite = hookSite;
      return () => {
        simT = state.simTime;
        take('session-end');
        restore();
        for (const off of offs) if (typeof off === 'function') off();
        fm.dispose();
      };
    },
  });
  session.result = {
    endReason: result.endReason,
    simSeconds: result.simSeconds,
    wallMs: result.wallMs,
    speedup: result.speedup,
    wave: result.final?.wave,
    kills: Array.isArray(result.kills) ? result.kills.length : null,
    verbUse: result.verbUse || null,
  };
  // The floor as the session ended.
  const last = session.snapshots[session.snapshots.length - 1];
  report.sessions.push(session);
  console.log(`[cx-182 bot] seed ${seed}: ${result.endReason} after ${result.simSeconds}s sim (${(result.wallMs / 1000).toFixed(1)}s wall, ${result.speedup}x); rounds cleared ${JSON.stringify(session.roundsCleared)}; last snapshot ${last ? `${last.active} marks, reused ${last.reused}` : 'none'}; pops ${session.pops}`);
  console.log(`[cx-182 bot]   tether: ${JSON.stringify(session.tether)}`);
  console.log(`[cx-182 bot]   kill causes: ${JSON.stringify(session.killCauses)}`);
  return session;
}

await mkdir(OUT, { recursive: true });
const report = {
  packet: 'CX-182',
  recordedAt: new Date().toISOString(),
  persona: PERSONA,
  targetSeconds: SECONDS,
  sessions: [],
  snapshots: [],
};
const wall0 = Date.now();
let offset = 0;
for (let index = 0; index < 8 && offset < SECONDS - 1; index++) {
  const session = await recordSession({
    persona: PERSONA,
    seed: SEED + index * 101,
    maxTicks: Math.ceil((SECONDS - offset) * 60),
    timeOffset: offset,
    report,
  });
  offset = r2(offset + session.result.simSeconds);
  if (session.result.endReason !== 'player-death' && session.result.endReason !== 'tick-limit') break;
}
report.totalSimSeconds = offset;
report.sessionsTotal = report.sessions.length;
report.pops = report.sessions.reduce((a, s) => a + s.pops, 0);
// Every snapshot on one absolute timeline, for the capture to pick from.
report.snapshots = report.sessions.flatMap((session, index) => session.snapshots.map((snap) => ({ session: index, ...snap })));
report.byKindTotals = report.snapshots.reduce((acc, snap) => {
  snap.byKind.forEach((n, kind) => { acc[kind] = Math.max(acc[kind] || 0, n); });
  return acc;
}, {});
report.kindNames = FLOOR_MARK_KIND_NAMES;
report.wallSeconds = (Date.now() - wall0) / 1000;
report.tether = report.sessions.map((session) => session.tether);
report.killCauses = report.sessions.map((session) => session.killCauses);
await writeFile(path.join(OUT, 'bot-run.json'), `${JSON.stringify(report)}\n`);
console.log(`[cx-182 bot] ${report.sessionsTotal} session(s), ${report.totalSimSeconds}s of sim in ${report.wallSeconds.toFixed(1)}s wall; ${report.snapshots.length} snapshots; pops ${report.pops}`);
console.log(`[cx-182 bot] event counts: ${JSON.stringify(report.sessions.map((s) => s.eventCounts))}`);
console.log('[cx-182 bot] max marks of each kind on the floor at once:', JSON.stringify(report.byKindTotals));
