// Deterministic headless bot sessions and fun-metric collection.

import { performance } from 'node:perf_hooks';
import { bootHeadlessGame, BotInputBridge, BOT_FRAME_DT, swarmLaunchConfig } from './harness.js';
import { createBotWorldSnapshot, createPilotBot } from './pilotBot.js';
import { IRON_MAW } from '../../data/encounters/capital-boss/iron-maw.js';
import { lineBodyMassT, lineRelationWord } from '../../ui/lineRelation.js';
import { isHostileToPlayer } from '../../systems/scannerReadModel.js';
import { swarmKillClass } from '../../systems/survivalRewards.js';

const SHIPLIKE = new Set(['ship', 'drone']);

// CX-010 gap 1 — the Line's throw measures. A release counts when its payload leaves at the
// shipped "genuinely moving" bar; a hit is the shipped whip receipt at solid or crushing tier.
export const THROW_HIT_WINDOW_S = 2;
export const THROW_MIN_PAYLOAD_SPEED = 25;
export const THROW_TARGET_RANGE_WU = 600;
const THROW_SOLID_RATINGS = new Set(['solid', 'crushing']);
const RELEASE_GRADES = Object.freeze(['razor', 'clean', 'good', 'messy']);
const THROW_MISS_LOG_CAP = 200;

function round3(v) {
  return Math.round((Number(v) || 0) * 1000) / 1000;
}

function entityFrame(entity) {
  if (!entity) return null;
  return {
    id: entity.id ?? null,
    generation: entity.occupantGeneration ?? null,
    type: entity.type ?? null,
    pos: entity.pos ? { x: round3(entity.pos.x), z: round3(entity.pos.z) } : null,
    vel: entity.vel ? { x: round3(entity.vel.x), z: round3(entity.vel.z) } : null,
    hull: Number.isFinite(entity.hull) ? round3(entity.hull) : null,
    shield: Number.isFinite(entity.shield) ? round3(entity.shield) : null,
    alive: entity.alive !== false,
  };
}

function emptyGrades() {
  return { razor: 0, clean: 0, good: 0, messy: 0, total: 0 };
}

function emptyReleaseGrades() {
  return { deliberate: emptyGrades(), all: emptyGrades() };
}

function emptyThrowHit() {
  return {
    releases: 0,          // every massline:throw receipt
    qualifiedReleases: 0, // releases whose payload left at >= THROW_MIN_PAYLOAD_SPEED
    hits: 0,
    percent: null,
    slowReleases: 0,
    unresolved: 0,
    causes: { blocked: 0, noTarget: 0, outsideWindow: 0, targetMoved: 0 },
    misses: [],
  };
}

function gradeBlock(counts) {
  const shares = {};
  for (const grade of RELEASE_GRADES) {
    shares[grade] = counts.total > 0 ? round3(counts[grade] / counts.total) : null;
  }
  return { counts: { ...counts }, shares };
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
    hummingbird: { latchedSeconds: 0, orbitSeconds: 0 },
    throwHit: emptyThrowHit(),
    releaseGradeMix: emptyReleaseGrades(),
    firstControlT: null,
    firstThrowHitT: null,
    throwTrackers: [],
    stuckEvents: [],
    roundsCleared: [],
    deaths: [],
    ironMaw: null,
    log: [],
  };
}

// R13-1: the harness reads the class the run pays (survivalRewards' swarmKillClass)
// instead of guessing from the cause string: a player-owned room kill, a player-owned gun
// kill (the bullet counter), or nobody's (the other counter).
const SWARM_CLASS_TO_METRIC = Object.freeze({ room: 'room', gun: 'bullets', unowned: 'other' });

function classifyKill(payload, state) {
  const playerId = state.playerId;
  if (!payload || payload.id === playerId) return null;
  if (!SHIPLIKE.has(payload.type)) return null;
  const victim = state.entities && typeof state.entities.get === 'function' ? state.entities.get(payload.id) : null;
  return SWARM_CLASS_TO_METRIC[swarmKillClass(payload, victim, state)] || 'other';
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

// CX-010 — the hummingbird measure is a TIME SHARE, not the old angular-velocity trace:
// the share of latched time in which the player, not the payload, is the body that orbits.
// `lineRelationWord` is the same owner that names the relation on the HUD.
function updateHummingbird(metrics, state, dt) {
  const player = state.entities.get(state.playerId);
  const tether = state.player?.tether?.active ? state.player.tether
    : (state.player?.remoteMassline?.active ? state.player.remoteMassline : null);
  if (!player?.pos || !tether || tether.targetId == null) return;
  const anchor = state.entities.get(tether.targetId);
  if (!anchor?.pos) return;
  const step = Number.isFinite(dt) && dt > 0 ? dt : BOT_FRAME_DT;
  metrics.hummingbird.latchedSeconds += step;
  if (lineRelationWord(anchor, lineBodyMassT(player)) === 'ANCHOR') {
    metrics.hummingbird.orbitSeconds += step;
  }
}

function hostileInRange(state, body, range) {
  const player = state.entities.get(state.playerId);
  if (!player || !body?.pos) return false;
  const team = player.team;
  const list = Array.isArray(state.entityList) ? state.entityList : [...state.entities.values()];
  return list.some((e) => e && e !== body && e.alive !== false && e.pos
    && isHostileToPlayer(e, team, state)
    && Math.hypot(e.pos.x - body.pos.x, e.pos.z - body.pos.z) <= range);
}

// One tracker per release. Resolved when the two-second window closes; the cause is one of the
// plan's four, decided only after the window (never guessed at release time).
function endThrowFlight(metrics, payloadId, payloadGeneration) {
  if (payloadId == null || payloadGeneration == null) return;
  for (const tr of metrics.throwTrackers) {
    if (tr.payloadId === payloadId && tr.payloadGeneration === payloadGeneration) tr.flightEnded = true;
  }
}

function trackThrow(metrics, state, payload) {
  const payloadId = payload.payloadId ?? payload.entityId ?? payload.id ?? null;
  const currentBody = state.entities.get(payloadId);
  const payloadGeneration = payload.payloadGeneration ?? currentBody?.occupantGeneration ?? null;
  const body = currentBody?.occupantGeneration === payloadGeneration ? currentBody : null;
  endThrowFlight(metrics, payloadId, payloadGeneration);
  const speed = body?.vel
    ? Math.hypot(Number(body.vel.x) || 0, Number(body.vel.z) || 0)
    : Math.max(0, Number(payload.payloadSpeed) || 0);
  const qualified = speed >= THROW_MIN_PAYLOAD_SPEED;
  metrics.throwHit.releases += 1;
  if (!qualified) {
    metrics.throwHit.slowReleases += 1;
    return;
  }
  metrics.throwHit.qualifiedReleases += 1;
  const aimTargetId = payload.aimTargetId ?? null;
  const aimTarget = aimTargetId != null ? state.entities.get(aimTargetId) : null;
  const predicted = payload.prediction?.predicted || null;
  metrics.throwTrackers.push({
    t: Number(state.simTime) || 0,
    tick: payload.tick ?? state.tick,
    payloadId,
    payloadGeneration,
    flightEnded: false,
    speed,
    aimTargetId,
    aimAtRelease: aimTarget?.pos ? { x: aimTarget.pos.x, z: aimTarget.pos.z } : null,
    aimRadius: Number.isFinite(aimTarget?.radius) ? aimTarget.radius : 0,
    predicted: predicted && Number.isFinite(predicted.x) && Number.isFinite(predicted.z)
      ? { x: predicted.x, z: predicted.z } : null,
    windowOpen: payload.windowOpen === true || payload.prediction?.onSolution === true,
    hadHostileInRange: hostileInRange(state, body, THROW_TARGET_RANGE_WU),
    releaseFrame: {
      tick: Number.isInteger(state.tick) ? state.tick : null,
      player: entityFrame(state.entities.get(state.playerId)),
      payload: entityFrame(body),
      aimTarget: entityFrame(aimTarget),
    },
    hit: false,
    hitT: null,
    blocked: false,
    blockedT: null,
    resolved: false,
  });
}

function noteWhipContact(metrics, state, payload) {
  const now = Number(state.simTime) || 0;
  const massId = payload.targetId ?? null;
  const victim = payload.victimId != null ? state.entities.get(payload.victimId) : null;
  const player = state.entities.get(state.playerId);
  if (massId == null || payload.slung === false || victim?.occupantGeneration == null
    || (payload.victimGeneration != null && payload.victimGeneration !== victim.occupantGeneration)) return;
  const massGeneration = payload.targetGeneration ?? state.entities.get(massId)?.occupantGeneration;
  if (massGeneration == null) return;
  const hostile = isHostileToPlayer(victim, player?.team, state);
  for (const tr of metrics.throwTrackers) {
    if (tr.resolved || tr.flightEnded || tr.payloadId !== massId || tr.payloadGeneration !== massGeneration) continue;
    if (Number.isInteger(payload.tick) && payload.tick < tr.tick) continue;
    if (now - tr.t > THROW_HIT_WINDOW_S + 1e-6) continue;
    if (hostile) {
      if (THROW_SOLID_RATINGS.has(payload.rating) && !tr.hit) {
        tr.hit = true;
        tr.hitT = now;
      }
    } else if (!tr.hit && !tr.blocked
        && (victim.type === 'asteroid' || victim.type === 'wreck' || victim.type === 'station'
          || victim.type === 'ship' || victim.type === 'drone')) {
      tr.blocked = true;
      tr.blockedT = now;
    }
  }
}

function noteReleaseGrade(metrics, payload) {
  const classification = payload.classification;
  if (!RELEASE_GRADES.includes(classification)) return;
  metrics.releaseGradeMix.all[classification] += 1;
  metrics.releaseGradeMix.all.total += 1;
  if (payload.deliberate === true) {
    metrics.releaseGradeMix.deliberate[classification] += 1;
    metrics.releaseGradeMix.deliberate.total += 1;
  }
}

function resolveThrowTrackers(metrics, now, { final = false } = {}) {
  const time = Number(now) || 0;
  for (const tr of metrics.throwTrackers) {
    if (tr.resolved) continue;
    const elapsed = time - tr.t;
    if (!final && elapsed < THROW_HIT_WINDOW_S) continue;
    tr.resolved = true;
    if (tr.hit) {
      metrics.throwHit.hits += 1;
      if (metrics.firstThrowHitT == null) metrics.firstThrowHitT = tr.hitT;
      continue;
    }
    if (final && elapsed < THROW_HIT_WINDOW_S) {
      // The run ended inside the window; "no hit" was not observed. Never score it as a miss.
      metrics.throwHit.unresolved += 1;
      continue;
    }
    let cause;
    if (tr.blocked) cause = 'blocked';
    else if (!tr.hadHostileInRange) cause = 'noTarget';
    else if (tr.windowOpen !== true) cause = 'outsideWindow';
    else cause = 'targetMoved';
    metrics.throwHit.causes[cause] += 1;
    if (metrics.throwHit.misses.length < THROW_MISS_LOG_CAP) {
      metrics.throwHit.misses.push({
        t: round3(tr.t),
        payloadId: tr.payloadId,
        speed: round3(tr.speed),
        cause,
        aimTargetId: tr.aimTargetId,
        windowOpen: tr.windowOpen,
        blockedT: tr.blockedT == null ? null : round3(tr.blockedT),
        hadHostileInRange: tr.hadHostileInRange,
        releaseFrame: tr.releaseFrame,
      });
    }
  }
  metrics.throwTrackers = metrics.throwTrackers.filter((tr) => !tr.resolved);
}

function finalizeMetrics(metrics, extra, finalSimTime = 0) {
  resolveThrowTrackers(metrics, finalSimTime, { final: true });
  const windows = metrics.tenSecondWindows.filter((w) => w.index >= 0);
  const passing = windows.filter((w) => w.acted && w.reacted).length;
  const killTotal = metrics.roomKills + metrics.bulletKills + metrics.otherKills;
  const qualified = metrics.throwHit.qualifiedReleases;
  metrics.throwHit.percent = qualified > 0 ? round3((metrics.throwHit.hits / qualified) * 100) : null;
  const latchedS = metrics.hummingbird.latchedSeconds;
  const orbitS = metrics.hummingbird.orbitSeconds;
  const firstThrowS = metrics.firstControlT != null && metrics.firstThrowHitT != null
    ? round3(metrics.firstThrowHitT - metrics.firstControlT)
    : null;
  // Keep the opening trace for the convergence collector and the final decisions for failure diagnosis.
  const intentLog = metrics.log.slice(0, 1200);
  const finalIntentLog = metrics.log.slice(Math.max(intentLog.length, metrics.log.length - 160));
  return {
    schema: 'spaceface.botMetrics.v1',
    ...extra,
    roundsCleared: metrics.roundsCleared,
    deaths: metrics.deaths.slice(0, 100),
    ironMaw: metrics.ironMaw,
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
    // CX-010: share of latched time in which the player is the orbiting body (lineRelation ANCHOR).
    hummingbird: {
      latchedSeconds: round3(latchedS),
      orbitSeconds: round3(orbitS),
      share: latchedS > 0 ? round3(orbitS / latchedS) : null,
    },
    // CX-010 gap 1: did the throw land, how soon, and — when it did not — why.
    throwHitWithin2s: {
      ...metrics.throwHit,
      causes: { ...metrics.throwHit.causes },
      misses: metrics.throwHit.misses.slice(),
    },
    firstThrowS,
    releaseGradeMix: {
      deliberate: gradeBlock(metrics.releaseGradeMix.deliberate),
      all: gradeBlock(metrics.releaseGradeMix.all),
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
  wave = Array.isArray(rounds) && Number.isInteger(rounds[0]) && rounds[0] > 0 ? rounds[0] : 1,
  difficulty = 'standard',
  instrumentation = null,
  completion = null,
} = {}) {
  const wallStart = performance.now();
  const adventureRoute = mode === 'adventure' && route === 'first-hour' ? await import('./adventureRoute.js') : null;
  const config = mode === 'swarm' ? swarmLaunchConfig({ seed, hullId, loadout, wave }) : null;
  const rt = await bootHeadlessGame({ seed, swarm: mode === 'swarm', config });
  const state = rt.state;
  // CX-010: the plan's Easy tier is the game's Casual profile; Hard and above map to Veteran/Ironman.
  const difficultyId = difficulty === 'easy' ? 'casual'
    : difficulty === 'hard' ? 'veteran' : difficulty;
  if (state.settings && state.settings.gameplay) state.settings.gameplay.difficulty = difficultyId;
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
  on('capitalBoss:start', (p) => {
    if (mode !== 'swarm' || state.run?.wave !== 5 || p.encounterId !== IRON_MAW.id) return;
    const boss = state.entities.get(p.bossId);
    if (!boss) return;
    metrics.ironMaw = {
      fightId: p.fightId,
      start: { tick: state.tick, t: round3(state.simTime), boss: entityFrame(boss) },
      swallowed: [],
      defeated: null,
    };
  });
  on('capitalBoss:mawSwallowed', (p) => {
    const maw = metrics.ironMaw;
    if (!maw || p.fightId !== maw.fightId) return;
    maw.swallowed.push({ tick: state.tick, t: round3(state.simTime), ...p });
  });
  on('entity:killed', (p) => {
    const cls = classifyKill(p, state);
    if (!cls) return;
    const maw = metrics.ironMaw;
    const victim = entityFrame(state.entities.get(p.id));
    if (maw && !maw.defeated && victim?.id === maw.start.boss.id
      && victim.generation === maw.start.boss.generation) {
      maw.defeated = {
        tick: state.tick,
        secondsFromArrival: round3(state.simTime - maw.start.t),
        boss: victim,
        cause: p.cause || null,
      };
    }
    if (cls === 'room') metrics.roomKills += 1;
    else if (cls === 'bullets') metrics.bulletKills += 1;
    else metrics.otherKills += 1;
    metrics.kills.push({
      t: round3(state.simTime), id: p.id, type: p.type, class: cls, cause: p.cause || null,
      frame: {
        tick: Number.isInteger(state.tick) ? state.tick : null,
        player: entityFrame(state.entities.get(state.playerId)),
        victim,
        impactor: entityFrame(state.entities.get(p.impactorId)),
      },
    });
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
  on('tether:latched', (p = {}) => {
    metrics.verbUse.lineLatches += 1;
    markAction(metrics, state.simTime);
    if (p.sourceId == null || p.sourceId === state.playerId) {
      const target = state.entities.get(p.targetId);
      endThrowFlight(metrics, p.targetId, p.targetGeneration ?? target?.occupantGeneration);
    }
  });
  on('massline:throw', (p = {}) => {
    metrics.verbUse.throws += 1;
    markAction(metrics, state.simTime);
    markReaction(metrics, state.simTime, 'massline-throw');
    trackThrow(metrics, state, p);
  });
  on('tether:whipImpact', (p = {}) => noteWhipContact(metrics, state, p));
  on('tether:releaseRated', (p = {}) => noteReleaseGrade(metrics, p));
  on('player:death', (p = {}) => {
    metrics.deaths.push({
      t: round3(state.simTime), wave: state.run?.wave ?? null, cause: p.cause || null,
      frame: {
        tick: Number.isInteger(state.tick) ? state.tick : null,
        player: entityFrame(state.entities.get(state.playerId)),
      },
    });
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

      if (metrics.firstControlT == null) metrics.firstControlT = Number(state.simTime) || 0;
      updateHummingbird(metrics, state, BOT_FRAME_DT);
      bridge.apply(intent);
      rt.step(BOT_FRAME_DT);
      bridge.drainActionReceipts();
      resolveThrowTrackers(metrics, state.simTime);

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
    difficulty: difficultyId,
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
  }, state.simTime);
  rt.dispose();
  return result;
}
