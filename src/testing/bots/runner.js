// Deterministic headless bot sessions and fun-metric collection.

import { performance } from 'node:perf_hooks';
import { bootHeadlessGame, BotInputBridge, BOT_FRAME_DT, swarmLaunchConfig } from './harness.js';
import { createBotWorldSnapshot, createPilotBot } from './pilotBot.js';

const SHIPLIKE = new Set(['ship', 'drone']);

function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

function emptyVerbCounts() {
  return {
    lineLatches: 0,
    throws: 0,
    swings: 0,
    powerCasts: 0,
    gunShots: 0,
    evasiveInputs: 0,
  };
}

function createMetricState() {
  return {
    verbUse: emptyVerbCounts(),
    kills: [],
    roomKills: 0,
    bulletKills: 0,
    otherKills: 0,
    telegraphs: [],
    dangerReads: [],
    reactions: [],
    tenSecondWindows: [],
    hummingbird: [],
    stuckEvents: [],
    roundsCleared: [],
    deaths: [],
    log: [],
  };
}

function classifyKill(payload, playerId) {
  if (!payload || payload.id === playerId) return null;
  if (!SHIPLIKE.has(payload.type)) return null;
  const cause = String(payload.cause || '').toLowerCase();
  const roomish = payload.impactorId != null
    || cause.includes('collision')
    || cause.includes('impact')
    || cause.includes('massline')
    || cause.includes('rock')
    || cause.includes('hazard');
  if (roomish) return 'room';
  if (payload.killerId === playerId) return 'bullets';
  return 'other';
}

function windowIndex(simTime) {
  return Math.max(0, Math.floor((simTime || 0) / 10));
}

function noteWindow(metrics, simTime) {
  const i = windowIndex(simTime);
  while (metrics.tenSecondWindows.length <= i) {
    metrics.tenSecondWindows.push({ index: metrics.tenSecondWindows.length, acted: false, reacted: false });
  }
  return metrics.tenSecondWindows[i];
}

function markAction(metrics, simTime) {
  noteWindow(metrics, simTime).acted = true;
}

function markReaction(metrics, simTime, kind, payload = {}) {
  noteWindow(metrics, simTime).reacted = true;
  metrics.reactions.push({ t: round3(simTime), kind, ...payload });
}

function updateHummingbird(metrics, state) {
  const player = state.entities.get(state.playerId);
  const line = state.player?.tether?.active ? state.player.tether : state.player?.remoteMassline;
  if (!player?.pos || !line?.active || line.targetId == null) {
    metrics._humming = null;
    return;
  }
  const anchor = state.entities.get(line.targetId);
  if (!anchor?.pos) {
    metrics._humming = null;
    return;
  }
  const dx = player.pos.x - anchor.pos.x;
  const dz = player.pos.z - anchor.pos.z;
  const angle = Math.atan2(dz, dx);
  const radius = Math.hypot(dx, dz);
  const prev = metrics._humming;
  if (prev && prev.anchorId === anchor.id) {
    let da = angle - prev.angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    const omega = da / BOT_FRAME_DT;
    metrics.hummingbird.push({
      t: round3(state.simTime),
      anchorId: anchor.id,
      radius: round3(radius),
      angularVelocity: round3(omega),
    });
  }
  metrics._humming = { anchorId: anchor.id, angle };
}

function finalizeMetrics(metrics, extra) {
  const windows = metrics.tenSecondWindows.filter((w) => w.index >= 0);
  const passing = windows.filter((w) => w.acted && w.reacted).length;
  const hummingRates = metrics.hummingbird.map((h) => Math.abs(h.angularVelocity));
  const killTotal = metrics.roomKills + metrics.bulletKills + metrics.otherKills;
  // Keep the opening trace for the convergence collector and the final decisions for failure diagnosis.
  const intentLog = metrics.log.slice(0, 1200);
  const finalIntentLog = metrics.log.slice(Math.max(intentLog.length, metrics.log.length - 160));
  return {
    schema: 'spaceface.botMetrics.v1',
    ...extra,
    roundsCleared: metrics.roundsCleared,
    kills: {
      total: killTotal,
      room: metrics.roomKills,
      bullets: metrics.bulletKills,
      other: metrics.otherKills,
      roomShareVsBullets: metrics.roomKills + metrics.bulletKills > 0
        ? round3(metrics.roomKills / (metrics.roomKills + metrics.bulletKills))
        : null,
      events: metrics.kills.slice(0, 200),
    },
    verbUse: metrics.verbUse,
    tenSecondTest: {
      windows: windows.length,
      passing,
      percent: windows.length ? round3((passing / windows.length) * 100) : 0,
      detail: windows.slice(0, 120),
    },
    hummingbird: {
      samples: metrics.hummingbird.length,
      maxAngularVelocity: hummingRates.length ? round3(Math.max(...hummingRates)) : null,
      meanAngularVelocity: hummingRates.length
        ? round3(hummingRates.reduce((a, b) => a + b, 0) / hummingRates.length)
        : null,
      trace: metrics.hummingbird.slice(0, 240),
    },
    dangerReads: {
      telegraphs: metrics.telegraphs.length,
      answered: metrics.dangerReads.length,
      medianMs: median(metrics.dangerReads.map((d) => d.ms)),
      readings: metrics.dangerReads.slice(0, 160),
    },
    stuckAndDeadEnds: metrics.stuckEvents,
    intentLog,
    finalIntentLog,
  };
}

function median(values) {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return null;
  return Math.round(xs[Math.floor(xs.length / 2)]);
}

export async function runBotSession({
  mode = 'swarm',
  persona = 'gunner:ordinary',
  seed = 73311,
  rounds = [1, 5],
  route = 'first-hour',
  maxTicks = null,
  hullId = 'ship_hornet',
  loadout = null,
  wave = 1,
  instrumentation = null,
  completion = null,
} = {}) {
  const wallStart = performance.now();
  const adventureRoute = mode === 'adventure' && route === 'first-hour' ? await import('./adventureRoute.js') : null;
  const config = mode === 'swarm' ? swarmLaunchConfig({ seed, hullId, loadout, wave }) : null;
  const rt = await bootHeadlessGame({ seed, swarm: mode === 'swarm', config });
  const state = rt.state;
  const adventure = adventureRoute?.createAdventureFirstHour(rt);
  const metrics = createMetricState();
  const bot = createPilotBot({ persona, seed });
  const bridge = new BotInputBridge(rt);
  const targetRound = Array.isArray(rounds) ? rounds[1] : 5;
  const tickLimit = maxTicks || (mode === 'swarm' ? targetRound * 60 * 95 : 60 * 60 * 8);
  let fireWasHeld = false;
  let endReason = 'tick-limit';
  let targetDistanceSince = null;
  let targetDistanceBest = Infinity;
  let targetHullBest = Infinity;
  let lastTargetId = null;
  let lowMotionSince = null;

  const offs = [];
  const on = (event, fn) => offs.push(rt.bus.on(event, fn));
  on('entity:killed', (p) => {
    const cls = classifyKill(p, state.playerId);
    if (!cls) return;
    if (cls === 'room') metrics.roomKills += 1;
    else if (cls === 'bullets') metrics.bulletKills += 1;
    else metrics.otherKills += 1;
    metrics.kills.push({ t: round3(state.simTime), id: p.id, type: p.type, class: cls, cause: p.cause || null });
    markReaction(metrics, state.simTime, 'kill', { id: p.id, class: cls });
  });
  on('combat:damage', (p = {}) => {
    if (p.targetId !== state.playerId) markReaction(metrics, state.simTime, 'damage', { targetId: p.targetId ?? null });
  });
  on('ai:telegraph', (p = {}) => {
    metrics.telegraphs.push({
      t: round3(state.simTime),
      tick: state.tick,
      entityId: p.entityId ?? p.id ?? null,
      kind: p.kind || p.telegraphKind || p.doctrineId || 'attack',
      answered: false,
    });
  });
  on('run:waveCleared', (p = {}) => {
    const wave = Number.isInteger(p.wave) ? p.wave : state.run?.wave;
    if (Number.isInteger(wave) && !metrics.roundsCleared.includes(wave)) metrics.roundsCleared.push(wave);
  });
  on('tether:latched', () => {
    metrics.verbUse.lineLatches += 1;
    markAction(metrics, state.simTime);
  });
  on('massline:throw', () => {
    metrics.verbUse.throws += 1;
    markAction(metrics, state.simTime);
    markReaction(metrics, state.simTime, 'massline-throw');
  });
  on('player:death', (p = {}) => {
    metrics.deaths.push({ t: round3(state.simTime), wave: state.run?.wave ?? null, cause: p.cause || null });
  });
  const instrumentCleanup = typeof instrumentation === 'function'
    ? instrumentation({ rt, state, bus: rt.bus, metrics, bot, bridge })
    : null;

  try {
    for (let tick = 0; tick < tickLimit; tick += 1) {
      const snapshot = createBotWorldSnapshot(state);
      const intent = adventure?.controls(snapshot) ?? bot.decide(snapshot);
      if (intent.verbPress) {
        bridge.pressOneShot(intent.verbPress, 2);
        if (intent.verb !== 'latch') {
          metrics.verbUse.powerCasts += 1;
        }
        markAction(metrics, state.simTime);
      }
      if (intent.fire && !fireWasHeld) {
        metrics.verbUse.gunShots += 1;
        markAction(metrics, state.simTime);
      }
      fireWasHeld = intent.fire === true;
      if (intent.evasive) {
        metrics.verbUse.evasiveInputs += 1;
        const open = metrics.telegraphs.find((t) => !t.answered && state.simTime - t.t <= 4);
        if (open) {
          open.answered = true;
          metrics.dangerReads.push({
            telegraphT: open.t,
            responseT: round3(state.simTime),
            ms: Math.max(0, Math.round((state.simTime - open.t) * 1000)),
            kind: open.kind,
            entityId: open.entityId,
          });
        }
      }
      if (intent.log) metrics.log.push({ t: round3(state.simTime), text: intent.log });

      // Stuck/dead-end detection: if a live hostile target exists and the bot neither closes
      // distance nor moves for twenty seconds, record it once. This is a reachability smoke alarm,
      // not a hidden-world query — it uses only the visible target picture.
      if (intent.targetId != null) {
        const target = snapshot.hostiles.find((h) => h.id === intent.targetId);
        if (target) {
          const d = Math.hypot(target.pos.x - snapshot.player.pos.x, target.pos.z - snapshot.player.pos.z);
          if (lastTargetId !== intent.targetId) {
            lastTargetId = intent.targetId;
            targetDistanceBest = d;
            targetHullBest = Number.isFinite(target.hull) ? target.hull : Infinity;
            targetDistanceSince = state.simTime;
          } else if (d < targetDistanceBest - 12) {
            targetDistanceBest = d;
            targetDistanceSince = state.simTime;
          } else if (d < 650 || (Number.isFinite(target.hull) && target.hull < targetHullBest - 1)) {
            targetHullBest = Number.isFinite(target.hull) ? target.hull : targetHullBest;
            targetDistanceSince = state.simTime;
          } else if (targetDistanceSince != null && state.simTime - targetDistanceSince > 20
              && !metrics.stuckEvents.some((s) => s.kind === 'enemy-unreachable' && s.id === intent.targetId)) {
            metrics.stuckEvents.push({
              kind: 'enemy-unreachable', id: intent.targetId,
              t: round3(state.simTime), seconds: round3(state.simTime - targetDistanceSince),
            });
          }
        }
      }
      const speed = Math.hypot(snapshot.player?.vel?.x || 0, snapshot.player?.vel?.z || 0);
      if (snapshot.hostiles.length && speed < 4) {
        if (lowMotionSince == null) lowMotionSince = state.simTime;
        else if (state.simTime - lowMotionSince > 20
            && !metrics.stuckEvents.some((s) => s.kind === 'pilot-motionless')) {
          metrics.stuckEvents.push({ kind: 'pilot-motionless', t: round3(state.simTime), seconds: round3(state.simTime - lowMotionSince) });
        }
      } else {
        lowMotionSince = null;
      }

      updateHummingbird(metrics, state);
      bridge.apply(intent);
      rt.step(BOT_FRAME_DT);
      bridge.drainActionReceipts();

      const player = state.entities.get(state.playerId);
      if (!player || player.alive === false) {
        endReason = 'player-death';
        break;
      }
      const adventureMilestones = adventure?.milestones;
      if (adventureMilestones?.payout != null && adventureMilestones.beacon != null
        && adventureMilestones.beacon <= adventureMilestones.heliosDock) {
        endReason = 'first-hour-payout';
        break;
      }
      if (typeof completion === 'function') {
        const reason = completion({ state, metrics, tick, mode, route, adventureMilestones });
        if (reason) {
          endReason = String(reason);
          break;
        }
      }
      const adventureFailure = adventure?.failureReason;
      if (adventureFailure) {
        endReason = adventureFailure;
        break;
      }
      if (mode === 'swarm') {
        const clearedMax = metrics.roundsCleared.reduce((a, b) => Math.max(a, b), 0);
        if (clearedMax >= targetRound) {
          endReason = `cleared-round-${targetRound}`;
          break;
        }
        if (state.run?.phase === 'ended' || state.run?.phase === 'victory') {
          endReason = `run-${state.run.phase}`;
          break;
        }
      }
    }
  } finally {
    bridge.releaseAll();
    adventure?.dispose();
    if (typeof instrumentCleanup === 'function') instrumentCleanup();
    for (const off of offs) {
      if (typeof off === 'function') off();
    }
  }

  const wallMs = performance.now() - wallStart;
  const player = state.entities.get(state.playerId);
  const result = finalizeMetrics(metrics, {
    mode,
    route: mode === 'adventure' ? route : undefined,
    adventureMilestones: adventure?.milestones,
    adventureFirstHaulEncounter: adventure?.firstHaulEncounter,
    adventureLastManualGateApproach: adventure?.lastManualGateApproach,
    persona,
    seed,
    endReason,
    simSeconds: round3(state.simTime),
    wallMs: Math.round(wallMs),
    speedup: wallMs > 0 ? round3((state.simTime * 1000) / wallMs) : null,
    final: {
      wave: state.run?.wave ?? null,
      phase: state.run?.phase ?? null,
      playerAlive: player?.alive !== false,
      hull: player?.hull ?? null,
      hullMax: player?.hullMax ?? null,
      entities: state.entityList.length,
    },
  });
  rt.dispose();
  return result;
}
