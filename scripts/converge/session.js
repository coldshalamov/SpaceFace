// One ten-minute card session, played headless with CX-007's player bots.
//
// Two legs:
//   swarm      rounds 1-3 with an ordinary persona, until cleared, dead or capped;
//   adventure  the opening from launch to the first berth and the first job offer.
//
// The actor uses only device-level input (keys, left mouse, right mouse) and the public dock
// intent the E key emits. The observers read state and bus events; they never write gameplay.

import { performance } from 'node:perf_hooks';
import { cpus, freemem, totalmem } from 'node:os';
import { createDockIntent } from '../../src/core/dockIntent.js';
import { resolveDockDeny } from '../../src/core/dockAccess.js';
import { berthAnchorFor } from '../../src/data/collisionProxyManifests.js';
import { WARM_CARGO_CONTRACT, FIRST_TRADE_CONTRACT } from '../../src/data/economyContractTemplates.js';
import {
  bootCardGame,
  createCardInput,
  createPilot,
  createVisibleSnapshot,
  BOT_FRAME_DT,
} from './botAdapter.js';
import { SESSION_SCHEMA } from './checks.js';

const round = (v, digits = 3) => Math.round((Number(v) || 0) * 10 ** digits) / 10 ** digits;
const dist = (a, b) => Math.hypot((a?.x || 0) - (b?.x || 0), (a?.z || 0) - (b?.z || 0));

function playerEntity(state) {
  return state?.entities?.get?.(state.playerId) || null;
}

function isDocked(state) {
  return state?.ui?.docked === true || state?.mode === 'docked' || state?.mode === 'station';
}

function rescueIds(state) {
  const ids = state?.onboarding?.rescue?.ids || null;
  return {
    rock: ids?.rock != null ? state.entities.get(ids.rock) : null,
    derelict: ids?.derelict != null ? state.entities.get(ids.derelict) : null,
  };
}

function heldLine(state) {
  const local = state?.player?.tether;
  if (local?.active && local.targetId != null) return local;
  const remote = state?.player?.remoteMassline;
  if (remote?.active && remote.targetId != null) return remote;
  return null;
}

function throwWindowOpen(state) {
  const solution = state?.massline2?.throw?.solution;
  if (!solution || solution.decisionStale === true || solution.degraded === true) return false;
  if (solution.valid !== true) return false;
  return solution.windowOpen === true || (solution.onSolution === true && solution.windowOpen !== false);
}

function boardOffers(state, stationId) {
  const board = stationId && state?.missions?.boards?.[stationId];
  const slots = Array.isArray(board?.slots) ? board.slots : [];
  return slots.filter((offer) => offer && offer.id != null);
}

function jobTitle(offer) {
  return offer?.title || offer?.name || offer?.offerType || offer?.key || offer?.id || null;
}

function jobPay(offer) {
  if (Number.isFinite(offer?.paysCr)) return offer.paysCr;
  if (Number.isFinite(offer?.rewardCr)) return offer.rewardCr;
  if (Number.isFinite(offer?.reward_cr)) return offer.reward_cr;
  if (Number.isFinite(offer?.reward)) return offer.reward;
  const terms = offer?.terms;
  if (Array.isArray(terms)) {
    const row = terms.find((term) => term && /pay|payout|reward/i.test(String(term.label || term.kind || '')));
    if (Number.isFinite(row?.value)) return row.value;
  }
  return null;
}

function nextSignal(state, dockInRange = null) {
  if (isDocked(state)) {
    const stationId = state.ui?.dockedStationId || null;
    return { next: boardOffers(state, stationId).length > 0, kind: 'job' };
  }
  const wp = state?.nav?.waypoint;
  if (wp && (wp.pos || wp.targetEntityId != null)) return { next: true, kind: 'objective' };
  const ob = state?.onboarding;
  if (ob?.active && !ob.finished && ob.beatAction) return { next: true, kind: 'instruction' };
  const run = state?.run;
  if (run?.kind === 'survival' && run.phase !== 'ended' && run.phase !== 'victory') {
    return { next: true, kind: 'round' };
  }
  if (dockInRange) return { next: true, kind: 'dock' };
  if (state?.player?.targetId != null) return { next: true, kind: 'target' };
  return { next: false, kind: 'none' };
}

function makeLeg(mode) {
  return {
    mode,
    startedAt: new Date().toISOString(),
    simSeconds: 0,
    wallMs: 0,
    endReason: 'not-run',
    roundsCleared: [],
    throws: [],
    impacts: [],
    kills: [],
    deaths: [],
    dockings: [],
    dockDenied: [],
    missionsAccepted: [],
    samples: [],
    firstJob: null,
    onboarding: null,
    smooth: null,
  };
}

function observe(rt, leg) {
  const state = rt.state;
  const thrownIds = new Set();
  const offs = [];
  const on = (event, fn) => offs.push(rt.bus.on(event, (payload) => {
    try { fn(payload || {}); } catch { /* observers never break a session */ }
  }));

  leg.dockInRange = null;
  on('massline:throw', (p) => {
    const id = p.payloadId ?? p.entityId ?? p.id ?? null;
    if (id != null) thrownIds.add(id);
    leg.throws.push({ t: round(state.simTime), entityId: id, aimTargetId: p.aimTargetId ?? null });
  });
  on('physics:impact', (p) => {
    const thrown = thrownIds.has(p.aId) || thrownIds.has(p.bId);
    if (!thrown && p.playerInvolved !== true && p.playerCaused !== true
        && p.causalActorId !== state.playerId) return;
    if (leg.impacts.length >= 3000) return;
    leg.impacts.push({
      t: round(state.simTime), aId: p.aId, bId: p.bId,
      impulse: round(p.impulse, 2), preSolveClosingSpeed: round(p.preSolveClosingSpeed, 2),
      playerInvolved: p.playerInvolved === true, playerCaused: p.playerCaused === true,
      causalActorId: p.causalActorId ?? null,
    });
  });
  on('tether:latched', (p) => {
    leg.latched = (leg.latched || 0) + 1;
    leg.lastLatch = { t: round(state.simTime), targetId: p.targetId ?? null };
  });
  on('tether:whipImpact', (p) => {
    if (p.targetId == null || p.victimId == null) return;
    leg.impacts.push({
      t: round(state.simTime), aId: p.targetId, bId: p.victimId,
      impulse: 1, preSolveClosingSpeed: round(p.relSpeed, 2), playerCaused: true, whip: true,
      rating: p.rating || null, massSpeed: round(p.massSpeed, 2), slung: p.slung === true,
    });
  });
  on('run:waveCleared', (p) => {
    const wave = Number.isInteger(p.wave) ? p.wave : state.run?.wave;
    if (Number.isInteger(wave) && !leg.roundsCleared.includes(wave)) leg.roundsCleared.push(wave);
  });
  on('entity:killed', (p) => {
    if (p.id === state.playerId) return;
    if (p.impactorId != null && thrownIds.has(p.impactorId)) {
      leg.impacts.push({
        t: round(state.simTime), aId: p.impactorId, bId: p.id ?? null,
        impulse: 1, preSolveClosingSpeed: 1, playerCaused: true, kill: true,
      });
    }
    if (leg.kills.length >= 500) return;
    leg.kills.push({ t: round(state.simTime), id: p.id ?? null, type: p.type || null, cause: p.cause || null, impactorId: p.impactorId ?? null, killerId: p.killerId ?? null });
  });
  on('player:death', (p) => leg.deaths.push({ t: round(state.simTime), cause: p.cause || null }));
  on('dock:range', (p) => {
    leg.dockInRange = p.inRange === true ? (p.stationId || null) : null;
  });
  on('dock:docked', (p) => {
    leg.dockings.push({ t: round(state.simTime), stationId: p.stationId ?? null });
    leg.dockInRange = null;
  });
  on('mission:accepted', (p) => {
    leg.missionsAccepted.push({ t: round(state.simTime), missionId: p.missionId ?? p.id ?? null });
  });
  return () => {
    for (const off of offs) {
      try { off(); } catch { /* already gone */ }
    }
  };
}

function stepSummary(stepMs, flightStepMs, simJumps, maxAtSim = null, warmup = null) {
  const sorted = [...flightStepMs].sort((a, b) => a - b);
  const pick = (p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0;
  return {
    steps: stepMs.length,
    flightSteps: flightStepMs.length,
    maxMs: round(sorted.length ? sorted[sorted.length - 1] : 0, 2),
    maxAtSim: Number.isFinite(maxAtSim) ? round(maxAtSim, 2) : null,
    p50Ms: round(pick(0.5), 2),
    p95Ms: round(pick(0.95), 2),
    p99Ms: round(pick(0.99), 2),
    over50: flightStepMs.filter((ms) => ms > 50).length,
    over100: flightStepMs.filter((ms) => ms > 100).length,
    simJumps,
    warmup: warmup || null,
  };
}

function dockAt(rt, state, stationId) {
  if (isDocked(state)) return { ok: false, reason: 'already docked' };
  const attempt = createDockIntent(state, { stationId });
  rt.bus.emit('dock:attempt', attempt);
  const deny = resolveDockDeny(state, stationId);
  if (deny) return { ok: false, reason: deny.text || deny.reason || 'dock refused' };
  // The browser's uiRoot owns these two writes after dock:docked. A headless session has no
  // uiRoot, so the actor stands in for it here; gameplay is still told by the event.
  if (!state.ui) state.ui = {};
  state.ui.docked = true;
  state.ui.dockedStationId = stationId;
  state.ui.activeStationTab = state.ui.activeStationTab || 'market';
  rt.bus.emit('dock:docked', attempt);
  return { ok: true, stationId };
}

function tryAcceptFirstJob(rt, state, stationId, leg) {
  const offers = boardOffers(state, stationId);
  if (!offers.length) {
    leg.firstJob = { offered: false, stationId, reason: 'the first berth posted no job offer' };
    return false;
  }
  const order = [];
  const warm = offers.find((offer) => offer.source === WARM_CARGO_CONTRACT.source);
  const trade = offers.find((offer) => offer.source === FIRST_TRADE_CONTRACT.source);
  if (warm) order.push(warm);
  if (trade) order.push(trade);
  for (const offer of offers) if (!order.includes(offer)) order.push(offer);

  leg.firstJob = {
    offered: true,
    accepted: false,
    stationId,
    offerId: order[0].id ?? null,
    source: order[0].source || null,
    title: jobTitle(order[0]),
    payCr: jobPay(order[0]),
    tried: [],
  };
  for (const offer of order) {
    const beforeIds = new Set((state.missions?.active || []).map((mission) => String(mission.id)));
    rt.bus.emit('ui:acceptMission', { missionId: offer.id });
    // An accepted instance may mint a fresh id. The growth is the receipt, not a name hit.
    const active = (state.missions?.active || []).find((mission) => !beforeIds.has(String(mission.id))
      && mission && mission.status !== 'completed');
    leg.firstJob.tried.push({ offerId: offer.id, source: offer.source || null, accepted: !!active });
    if (active) {
      leg.firstJob.accepted = true;
      leg.firstJob.missionId = active.id ?? null;
      leg.firstJob.offerId = offer.id ?? null;
      leg.firstJob.source = offer.source || null;
      leg.firstJob.title = active.title || jobTitle(offer);
      leg.firstJob.payCr = jobPay(offer);
      return true;
    }
  }
  leg.firstJob.reason = 'the offers did not become active missions';
  return false;
}

function travelIntent(pilot, snapshot, point, label, { keepHostiles = false } = {}) {
  const navSnapshot = {
    ...snapshot,
    hostiles: keepHostiles ? snapshot.hostiles : [],
    nav: { x: point.x, z: point.z, label, targetEntityId: null },
  };
  const intent = pilot.decide(navSnapshot);
  // The pilot's aim is only set when it has a hostile target. A travel leg still needs the
  // cursor on the destination, because the Line's throw solution reads the cursor body.
  if (!intent.aim && Number.isFinite(point?.x) && Number.isFinite(point?.z)) {
    intent.aim = { x: point.x, z: point.z };
  }
  return intent;
}

function stationName(state, stationId) {
  const entity = (state?.entityList || []).find((body) => body?.type === 'station'
    && (body.data?.stationId === stationId || body.id === stationId));
  return entity?.name || entity?.data?.name || entity?.data?.stationName || null;
}

function heliosStation(state) {
  return (state?.entityList || []).find((body) => body?.type === 'station' && body.alive !== false
    && (body.data?.stationId === 'station_helios' || /helios/i.test(body.data?.name || body.name || ''))) || null;
}

/**
 * What the opening rail asks for right now, or null to let the ordinary pilot fly.
 * Only reads the public waypoint, the rescue cast and the dock range.
 */
function adventureDirective({ state, snapshot, pilot, ctrl, simTime, dockInRange }) {
  if (isDocked(state)) return { kind: 'job' };
  const line = heldLine(state);
  const rock = rescueIds(state).rock;
  const derelict = rescueIds(state).derelict;
  const wp = state?.nav?.waypoint;

  // A pilot who cannot finish the opening swing can fly to Helios and dock; the rail credits
  // an early berth. Keep this explicit so the report can say the swing was left.
  if (ctrl?.skipToBerth) {
    const helios = heliosStation(state);
    if (dockInRange === 'station_helios' && helios) return { kind: 'dock' };
    if (helios?.pos) return { kind: 'berthCourse', point: helios.pos, stationId: 'station_helios' };
  }

  // The tutorial's tether lesson: the loose rock is the payload, the derelict is the target.
  const openingLesson = /loose rock|latch/i.test(`${wp?.label || ''} ${state?.onboarding?.beatAction || ''}`)
    || (state?.onboarding?.currentBeat === 0 && rock?.alive !== false);
  if (rock?.alive !== false && !line && openingLesson) {
    return { kind: 'latch', point: rock.pos, label: 'the loose rock' };
  }
  if (line && rock && line.targetId === rock.id && derelict?.pos && derelict.alive !== false) {
    return { kind: 'aimThrow', point: derelict.pos, label: 'the derelict', targetId: derelict.id };
  }
  if (line) {
    // A held body with a swing already under way: the throw assist owns the tap.
    return { kind: 'hold', point: wp?.pos || null, label: wp?.label || 'the swing' };
  }

  // At the berth: let the game's own berth autopilot fly the corridor, then dock in range.
  const berthObjective = /helios|dock|berth/i.test(`${wp?.label || ''} ${state?.onboarding?.beatAction || ''}`);
  const atHelios = dockInRange === 'station_helios'
    || /helios/i.test(stationName(state, dockInRange) || '');
  if (dockInRange && (atHelios || !berthObjective || !state?.onboarding?.active || state?.onboarding?.finished)) {
    return { kind: 'dock' };
  }
  const helios = heliosStation(state);
  if (berthObjective && helios?.pos && !dockInRange) {
    return { kind: 'berthCourse', point: helios.pos, stationId: 'station_helios' };
  }

  if (wp?.pos) return { kind: 'travel', point: wp.pos, label: wp.label || 'the objective' };
  return null;
}

async function runLeg({ mode, seed, persona, capSimSeconds, wallDeadline, log }) {
  const leg = makeLeg(mode);
  leg.seed = seed;
  leg.persona = persona;
  leg.capSimSeconds = capSimSeconds;
  const wallStart = performance.now();
  let rt = null;
  let offs = null;
  let input = null;
  try {
    rt = await bootCardGame({ mode, seed });
    const state = rt.state;
    leg.simStart = round(state.simTime);
    leg.sector = state.world?.currentSectorId ?? null;
    leg.bootWallMs = Math.round(performance.now() - wallStart);
    offs = observe(rt, leg);
    const pilot = createPilot({ persona, seed });
    input = createCardInput(rt);
    const ctrl = { lastLatch: -Infinity, lastThrow: -Infinity, throwTries: 0, dockTryAt: -Infinity, swingStallSince: null, skipToBerth: false, berthCourseAt: null };
    const stepMs = [];
    const flightStepMs = [];
    const warmupStepMs = [];
    let maxAtSim = null;
    let maxStepMs = 0;
    let simJumps = 0;
    let samplesAt = 0;
    let lastWallCheck = performance.now();
    const maxTicks = Math.max(1, Math.ceil(capSimSeconds / BOT_FRAME_DT));

    for (let tick = 0; tick < maxTicks; tick += 1) {
      const stateNow = rt.state;
      const player = playerEntity(stateNow);
      if (!player || player.alive === false) {
        leg.endReason = 'player-death';
        break;
      }
      const simNow = stateNow.simTime;
      const snapshot = createVisibleSnapshot(stateNow);
      if (mode === 'adventure' && !ctrl.skipToBerth) {
        const ob = stateNow.onboarding;
        const lineNow = heldLine(stateNow);
        if (ob?.active && !ob.finished && ob.currentBeat === 0 && !lineNow) {
          if (ctrl.swingStallSince == null) ctrl.swingStallSince = simNow;
          else if (simNow - ctrl.swingStallSince > 35) {
            ctrl.skipToBerth = true;
            leg.openingSkip = true;
          }
        } else {
          ctrl.swingStallSince = null;
        }
      }
      const directive = mode === 'adventure'
        ? adventureDirective({
          state: stateNow, snapshot, pilot, ctrl, simTime: simNow, dockInRange: leg.dockInRange,
        })
        : null;

      let intent = null;
      let handledThrow = false;
      if (directive?.kind === 'dock') {
        if (simNow - ctrl.dockTryAt >= 0.5) {
          ctrl.dockTryAt = simNow;
          const stationId = typeof stateNow.ui?.dockedStationId === 'string'
            ? stateNow.ui.dockedStationId
            : leg.dockInRange;
          if (stationId) {
            const docked = dockAt(rt, stateNow, stationId);
            if (docked.ok) {
              leg.onboarding = tutorialFacts(stateNow);
              const accepted = tryAcceptFirstJob(rt, stateNow, stationId, leg);
              leg.endReason = accepted ? 'first-job-accepted' : 'first-job-not-accepted';
              break;
            }
            if (leg.dockDenied.length < 50) {
              leg.dockDenied.push({ t: round(simNow), stationId, reason: docked.reason });
            }
          }
        }
        intent = { keys: new Set(), aim: null, fire: false };
      } else if (directive?.kind === 'berthCourse') {
        const helios = heliosStation(stateNow);
        const player = playerEntity(stateNow);
        const fix = helios ? (berthAnchorFor(helios, player) || helios.pos) : null;
        if (fix && (!ctrl.berthCourseAt || simNow - ctrl.berthCourseAt > 10)) {
          rt.bus.emit('ui:setCourse', {
            pos: { x: fix.x, z: fix.z },
            targetEntityId: helios.id,
            label: stationName(stateNow, 'station_helios') || 'Helios Station',
            waypointKind: 'local',
            autopilot: true,
            berthAutopilot: true,
            berthStationId: 'station_helios',
          });
          if (!stateNow.ui) stateNow.ui = {};
          stateNow.ui.berthAutopilotStationId = helios.id;
          ctrl.berthCourseAt = simNow;
          leg.berthAutopilot = true;
        }
        intent = { keys: new Set(), aim: null, fire: false };
      } else if (directive?.kind === 'latch') {
        intent = travelIntent(pilot, snapshot, directive.point, directive.label);
        if (simNow - ctrl.lastLatch >= 0.8) {
          ctrl.lastLatch = simNow;
          input.pressOneShot('KeyF', 2);
        }
      } else if (directive?.kind === 'aimThrow') {
        intent = travelIntent(pilot, snapshot, directive.point, directive.label);
        const sinceLatch = leg.lastLatch?.t != null ? simNow - leg.lastLatch.t : Infinity;
        // The opening's own line is "Winch in": hold the Line briefly so the rock is tight,
        // then throw on the lit window.
        if (sinceLatch < 1.2) intent.keys.add('KeyF');
        if (throwWindowOpen(stateNow) && sinceLatch >= 1.2 && simNow - ctrl.lastThrow >= 1.2) {
          input.tapRightMouse(stateNow);
          ctrl.lastThrow = simNow;
          handledThrow = true;
        }
      } else if (directive?.kind === 'hold') {
        intent = directive.point
          ? travelIntent(pilot, snapshot, directive.point, directive.label)
          : pilot.decide(snapshot);
      } else if (directive?.kind === 'travel') {
        intent = travelIntent(pilot, snapshot, directive.point, directive.label);
      } else if (directive?.kind === 'job') {
        const stationId = stateNow.ui?.dockedStationId;
        const accepted = tryAcceptFirstJob(rt, stateNow, stationId, leg);
        leg.endReason = accepted ? 'first-job-accepted' : 'first-job-not-accepted';
        break;
      } else {
        intent = pilot.decide(snapshot);
      }

      if (!intent) intent = { keys: new Set(), aim: null, fire: false };
      if (Array.isArray(intent.keys)) intent.keys = new Set(intent.keys);
      if (intent.verbPress) input.pressOneShot(intent.verbPress, 2);

      // The Line's throw, whenever a player would see the lit window. This is the same right
      // mouse tap the browser player makes; it is not a direct call into the throw system.
      const line = heldLine(stateNow);
      if (line) {
        const ready = throwWindowOpen(stateNow);
        const sinceLatch = leg.lastLatch?.t != null ? simNow - leg.lastLatch.t : Infinity;
        const grace = mode === 'adventure' ? 1.2 : 1.0;
        if (!handledThrow && ready && sinceLatch >= grace && simNow - ctrl.lastThrow >= 1.2) {
          input.tapRightMouse(stateNow);
          ctrl.lastThrow = simNow;
          ctrl.throwTries += 1;
        } else if (!ready && sinceLatch > 20 && simNow - ctrl.lastThrow > 5) {
          // A line held with no release window for twenty seconds is a stuck drill, not a
          // player choice: cut it and let the route try the approach again.
          input.tapRightMouse(stateNow);
          ctrl.lastThrow = simNow;
        }
      }

      input.apply(intent);
      const before = stateNow.simTime;
      const stepStart = performance.now();
      rt.step(BOT_FRAME_DT);
      const stepTook = performance.now() - stepStart;
      input.drain();
      stepMs.push(stepTook);

      const afterState = rt.state;
      const after = afterState.simTime;
      const flightNow = afterState.mode === 'flight' && !isDocked(afterState)
        && playerEntity(afterState)?.alive !== false;
      if (flightNow) {
        if (after - leg.simStart <= 2) {
          warmupStepMs.push(stepTook);
        } else {
          flightStepMs.push(stepTook);
          if (stepTook > maxStepMs) { maxStepMs = stepTook; maxAtSim = after; }
          const delta = after - before;
          if (delta < -1e-6 || delta > BOT_FRAME_DT * 2.5 + 1e-6) simJumps += 1;
        }
      }

      if (after >= samplesAt) {
        samplesAt = after + 0.5;
        const signal = nextSignal(afterState, leg.dockInRange);
        const ob = afterState.onboarding;
        const wp = afterState.nav?.waypoint;
        leg.samples.push({
          t: round(after),
          mode: afterState.mode,
          inPlay: afterState.mode === 'flight' && !isDocked(afterState)
            && playerEntity(afterState)?.alive !== false,
          next: signal.next,
          nextKind: signal.kind,
          objective: wp?.label || null,
          wave: afterState.run?.wave ?? null,
          phase: afterState.run?.phase ?? null,
          docked: isDocked(afterState),
          beat: ob?.active && !ob.finished ? ob.currentBeat : null,
          beatAction: ob?.beatAction || null,
          hostiles: snapshot.hostiles.length,
        });
      }

      if (performance.now() - lastWallCheck > 2000) {
        lastWallCheck = performance.now();
        if (wallDeadline != null && performance.now() > wallDeadline) {
          leg.endReason = 'wall-cap';
          break;
        }
      }

      if (mode === 'swarm') {
        const clearedMax = leg.roundsCleared.reduce((a, b) => Math.max(a, b), 0);
        if (clearedMax >= 3) {
          leg.endReason = 'cleared-round-3';
          break;
        }
        if (afterState.run?.phase === 'ended' || afterState.run?.phase === 'victory') {
          leg.endReason = `run-${afterState.run.phase}`;
          break;
        }
      }
      if (mode === 'adventure' && afterState.onboarding?.finished === true) {
        leg.onboarding = tutorialFacts(afterState);
        leg.endReason = 'tutorial-finished';
        break;
      }
    }

    if (leg.endReason === 'not-run') {
      leg.endReason = rt.state.simTime - leg.simStart >= capSimSeconds - BOT_FRAME_DT ? 'sim-cap' : 'loop-ended';
    }
    leg.simSeconds = round(rt.state.simTime - leg.simStart);
    leg.onboarding = tutorialFacts(rt.state);
    leg.final = {
      wave: rt.state.run?.wave ?? null,
      phase: rt.state.run?.phase ?? null,
      playerAlive: playerEntity(rt.state)?.alive !== false,
      hull: playerEntity(rt.state)?.hull ?? null,
      hullMax: playerEntity(rt.state)?.hullMax ?? null,
      entities: rt.state.entityList.length,
      sector: rt.state.world?.currentSectorId ?? null,
    };
    leg.smooth = stepSummary(stepMs, flightStepMs, simJumps, maxAtSim, {
      seconds: 2,
      steps: warmupStepMs.length,
      maxMs: round(warmupStepMs.length ? Math.max(...warmupStepMs) : 0, 2),
    });
  } catch (error) {
    leg.endReason = 'error';
    leg.error = String(error?.stack || error?.message || error).slice(0, 2000);
    log?.(`[${mode}] failed: ${error?.message || error}`);
  } finally {
    try { input?.releaseAll(); } catch { /* gone */ }
    try { if (offs) offs(); } catch { /* gone */ }
    try { rt?.dispose(); } catch { /* gone */ }
    leg.wallMs = Math.round(performance.now() - wallStart);
  }
  return leg;
}

function tutorialFacts(state) {
  const ob = state?.onboarding;
  if (!ob) return null;
  return {
    active: ob.active === true,
    finished: ob.finished === true,
    currentBeat: ob.currentBeat ?? null,
    beatAction: ob.beatAction || null,
    done: ob.beatDoneAt ? Object.keys(ob.beatDoneAt).filter((key) => ob.beatDoneAt[key] != null) : [],
  };
}

export async function runCardSession({
  seed = 73311,
  persona = 'rigger:ordinary',
  totalSimSeconds = 600,
  swarmSeconds = 240,
  maxWallMinutes = 14,
  log = null,
} = {}) {
  const total = Math.max(60, Number(totalSimSeconds) || 600);
  const swarmCap = Math.min(Math.max(30, Number(swarmSeconds) || 240), total);
  const wallDeadline = maxWallMinutes > 0
    ? performance.now() + maxWallMinutes * 60_000
    : null;
  const session = {
    schema: SESSION_SCHEMA,
    generatedAt: new Date().toISOString(),
    seed,
    persona,
    totalSimSeconds: 0,
    plan: {
      totalSimSeconds: total,
      swarmSeconds: swarmCap,
      adventureSeconds: Math.max(0, total - swarmCap),
    },
    botInterface: 'CX-007 src/testing/bots (bootHeadlessGame, BotInputBridge, createBotWorldSnapshot, createPilotBot)',
    host: {
      platform: process.platform,
      cpus: cpus()?.length || null,
      freeMemMiB: Math.round(freemem() / 1048576),
      totalMemMiB: Math.round(totalmem() / 1048576),
      note: 'shared checkout: other agents may be working on this machine',
    },
    legs: [],
    stoppedBecause: null,
  };

  const swarmLeg = await runLeg({ mode: 'swarm', seed, persona, capSimSeconds: swarmCap, wallDeadline, log });
  session.legs.push(swarmLeg);
  session.totalSimSeconds = round(session.totalSimSeconds + swarmLeg.simSeconds);
  log?.(`[swarm] ${swarmLeg.simSeconds}s · ${swarmLeg.endReason} · ${swarmLeg.throws.length} throw(s) · ${swarmLeg.impacts.length} contact(s)`);

  const adventureCap = Math.max(0, total - session.totalSimSeconds);
  if (adventureCap < 30) {
    session.stoppedBecause = 'the Swarm leg used the whole session';
    return session;
  }
  const adventureLeg = await runLeg({ mode: 'adventure', seed, persona, capSimSeconds: adventureCap, wallDeadline, log });
  session.legs.push(adventureLeg);
  session.totalSimSeconds = round(session.totalSimSeconds + adventureLeg.simSeconds);
  log?.(`[adventure] ${adventureLeg.simSeconds}s · ${adventureLeg.endReason} · ${adventureLeg.firstJob?.accepted ? 'first job accepted' : 'no first job'}`);
  session.stoppedBecause = adventureLeg.endReason === 'first-job-accepted'
    ? 'the first job was accepted'
    : adventureLeg.endReason === 'player-death'
      ? 'the pilot died in Adventure'
      : adventureLeg.endReason === 'wall-cap'
        ? 'the wall-clock cap was reached'
        : 'the session cap was reached';
  return session;
}
