// The god-build load for scripts/bench-sim-fight.mjs (--load=god, --gate=<ms>).
//
// The advisor's density target: at most 400 live player bolts, 30 hulls, 40 chunks and 6,000 GPU
// particles, with the sim at 12 ms a tick or less at that load. This module owns the parts of that
// command that do not need a booted sim: argument parsing, the rank list, the load-holding
// controller and the gate. The bench wires them to a live host.
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID,
  SWARM_RANK_KNOCK_ID, SWARM_RANK_PLATING_ID, SWARM_RANK_SHIELD_ID, SWARM_RANK_MIND_ID, SWARM_RANK_MAX,
} from '../../src/data/swarmRanks.js';

export const GOD_LOAD = Object.freeze({ hulls: 30, bolts: 400, chunks: 40, particles: 6000, gateMs: 12 });
/** The build the advisor named: +1 Shot 2, Bounce 3, Pierce 3, Flame 3, Knockback 3. */
export const GOD_RANKS = 'shot:2,bounce:3,pierce:3,flame:3,knock:3';
/** Sub-rows the report must show so the next job can see which row carried the rise. */
export const GOD_SUB_ROWS = Object.freeze([
  'physics.post.sweepProjectiles', 'physics.sweep.search', 'physics.sweep.hitEmit', 'physics.impacts.fanout',
]);
export const RANK_CARD_IDS = Object.freeze({
  shot: SWARM_RANK_SHOT_ID, bounce: SWARM_RANK_BOUNCE_ID, pierce: SWARM_RANK_PIERCE_ID,
  flame: SWARM_RANK_FLAME_ID, knock: SWARM_RANK_KNOCK_ID, plating: SWARM_RANK_PLATING_ID,
  shield: SWARM_RANK_SHIELD_ID, mind: SWARM_RANK_MIND_ID,
});

/** "shot:2,bounce:3" -> the card ids to append to a pilot record's nodes (one id per rank). */
export function rankNodesFor(spec) {
  const out = [];
  for (const part of String(spec || '').split(',').filter(Boolean)) {
    const [name, n] = part.split(':');
    const id = RANK_CARD_IDS[name];
    if (!id) throw new Error('Unknown rank name: ' + name);
    for (let i = 0; i < Math.min(SWARM_RANK_MAX, Number(n) || 0); i++) out.push(id);
  }
  return out;
}

/** Parse --load / --gate. Returns { god, gateMs, ranks }. Throws on anything unusable. */
export function parseLoadArgs(argv) {
  const load = argv.load;
  if (load != null && load !== 'god') throw new Error('--load only knows "god", got ' + String(load));
  const god = load === 'god';
  let gateMs = null;
  if (argv.gate != null) {
    if (!god) throw new Error('--gate needs --load=god');
    gateMs = Number(argv.gate);
    if (!(gateMs > 0) || !Number.isFinite(gateMs)) throw new Error('--gate takes a positive number of milliseconds');
  }
  const ranks = god ? (typeof argv.ranks === 'string' ? argv.ranks : GOD_RANKS) : null;
  return { god, gateMs, ranks };
}

/** { ok, message } for a mean tick against the gate. */
export function evaluateGate(meanMs, gateMs) {
  const ok = Number.isFinite(meanMs) && meanMs <= gateMs;
  return { ok, message: `god load gate ${gateMs} ms: mean tick ${meanMs} ms ${ok ? 'holds' : 'EXCEEDS'}` };
}

/**
 * The load-holding controller. Each tick it is told how many hulls and bolts are live and answers
 * how many hulls to materialize and what multiplier the guns' rate of fire should carry. Bolts are
 * held by firing faster, never by spawning rows.
 */
export function createGodLoadHolder({ hulls = GOD_LOAD.hulls, bolts = GOD_LOAD.bolts, maxRof = 64 } = {}) {
  let rof = 1;
  const s = { ticks: 0, boltSum: 0, boltMax: 0, chunkMax: 0, hulls: 0, hits: 0, topUps: 0 };
  return {
    tick({ hulls: liveHulls, bolts: liveBolts, chunks = 0 }) {
      s.ticks++; s.boltSum += liveBolts; s.hulls += liveHulls;
      if (liveBolts > s.boltMax) s.boltMax = liveBolts;
      if (chunks > s.chunkMax) s.chunkMax = chunks;
      if (liveBolts < bolts) rof = Math.min(maxRof, rof * (liveBolts < bolts * 0.5 ? 1.15 : 1.04));
      else if (liveBolts > bolts * 1.05) rof = Math.max(1, rof * 0.96);
      const topUp = Math.max(0, hulls - liveHulls);
      if (topUp > 0) s.topUps += topUp;
      return { topUp, rofMult: rof };
    },
    noteHit() { s.hits++; },
    report(simSeconds) {
      return {
        boltsMean: s.ticks ? Math.round(s.boltSum / s.ticks * 10) / 10 : 0,
        boltsMax: s.boltMax,
        hullsMean: s.ticks ? Math.round(s.hulls / s.ticks * 10) / 10 : 0,
        chunksMax: s.chunkMax,
        hitsPerSecond: simSeconds > 0 ? Math.round(s.hits / simSeconds * 10) / 10 : 0,
        hullsToppedUp: s.topUps,
        rofMultFinal: Math.round(rof * 100) / 100,
        target: { ...GOD_LOAD },
      };
    },
  };
}
