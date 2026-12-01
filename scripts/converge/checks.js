// Pure evaluation of the ten-minute card from one played session's telemetry.
//
// Nothing here boots a game. The session object is the shape written by
// scripts/converge/session.js; tests build it by hand.

import { CARD_LINES, MACHINE_CHECKS, VISION_MOMENTS, coverage, lineVerdict } from './card.js';

export const SESSION_SCHEMA = 'spaceface.tenMinuteCard.session.v1';
export const EVALUATION_SCHEMA = 'spaceface.tenMinuteCard.evaluation.v1';

export const THROW_IMPACT_WINDOW_S = 5;
export const MAX_STEP_MS = 150;
export const LONG_STEP_MS = 100;
export const LONG_STEPS_PER_MINUTE = 2;
export const STUTTER_STEP_MS = 50;
export const STUTTER_SHARE = 0.10;

function finite(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function legsOf(session) {
  if (Array.isArray(session?.legs)) return session.legs;
  if (session?.leg) return [session.leg];
  return [];
}

function eventsOf(leg, key) {
  return Array.isArray(leg?.[key]) ? leg[key] : [];
}

function samplesOf(leg) {
  return Array.isArray(leg?.samples) ? leg.samples : [];
}

/** First player-driven body that struck another body: a Line throw, or a Line swing/whip. */
export function findThrownImpact({ throws = [], impacts = [], windowS = THROW_IMPACT_WINDOW_S } = {}) {
  for (const thrown of throws) {
    const id = thrown?.entityId ?? thrown?.id ?? null;
    if (id == null || !Number.isFinite(thrown?.t)) continue;
    const hit = impacts.find((impact) => {
      if (!Number.isFinite(impact?.t) || impact.t < thrown.t || impact.t > thrown.t + windowS) return false;
      if (impact.aId !== id && impact.bId !== id) return false;
      return finite(impact.impulse, 0) > 0 || finite(impact.preSolveClosingSpeed, 0) > 0;
    });
    if (hit) {
      return {
        ok: true,
        thrownId: id,
        throwT: thrown.t,
        impactT: hit.t,
        otherId: hit.aId === id ? hit.bId : hit.aId,
        impulse: finite(hit.impulse, 0),
        playerCaused: hit.playerCaused === true || hit.causalActorId === thrown.actorId,
        details: `thrown body ${id} struck body ${hit.aId === id ? hit.bId : hit.aId} ${(hit.t - thrown.t).toFixed(2)} s after release`,
      };
    }
  }
  // The Line's swing is the same experience: the player's tethered mass driven into a body.
  // masslineImpacts emits this only for the player's Line target at >=25 wu/s, so it is a real
  // player-caused hit; a glance is not.
  const whip = impacts.find((impact) => impact?.whip === true
    && (impact.rating == null || impact.rating !== 'glance'));
  if (whip) {
    return {
      ok: true,
      thrownId: whip.aId,
      throwT: whip.t,
      impactT: whip.t,
      otherId: whip.bId,
      impulse: finite(whip.impulse, 0),
      playerCaused: true,
      whip: true,
      details: `the Line swung body ${whip.aId} into body ${whip.bId}${whip.rating ? ` (${whip.rating})` : ''}`,
    };
  }
  return {
    ok: false,
    thrownId: null,
    details: throws.length
      ? `${throws.length} throw(s), none of the thrown bodies struck another body within ${windowS} s`
      : 'no throw or Line swing struck another body',
  };
}

/** Step-time and clock summary for one leg. */
export function smoothnessOf(leg) {
  const summary = leg?.smooth || {};
  const steps = finite(summary.flightSteps, 0);
  const maxMs = finite(summary.maxMs, 0);
  const maxAtSim = Number.isFinite(summary.maxAtSim) ? summary.maxAtSim : null;
  const warmup = summary.warmup && Number.isFinite(summary.warmup.maxMs)
    ? ` (${summary.warmup.seconds || 2} s warm-up excluded, max ${summary.warmup.maxMs.toFixed(0)} ms)`
    : '';
  const over50 = finite(summary.over50, 0);
  const over100 = finite(summary.over100, 0);
  const simJumps = finite(summary.simJumps, 0);
  const minutes = Math.max(1 / 60, finite(leg?.simSeconds, 0) / 60);
  const stutterShare = steps > 0 ? over50 / steps : 1;
  const failures = [];
  if (steps <= 0) failures.push('no flight steps were measured');
  if (maxMs > MAX_STEP_MS) failures.push(`longest step ${maxMs.toFixed(0)} ms exceeds ${MAX_STEP_MS} ms`);
  if (over100 > Math.max(LONG_STEPS_PER_MINUTE, Math.ceil(minutes * LONG_STEPS_PER_MINUTE))) {
    failures.push(`${over100} steps over ${LONG_STEP_MS} ms (${minutes.toFixed(1)} min)`);
  }
  if (stutterShare > STUTTER_SHARE) {
    failures.push(`${(stutterShare * 100).toFixed(1)}% of steps over ${STUTTER_STEP_MS} ms`);
  }
  if (simJumps > 0) failures.push(`${simJumps} sim-time jump(s)`);
  return {
    ok: failures.length === 0,
    steps,
    maxMs,
    maxAtSim,
    p95Ms: finite(summary.p95Ms, 0),
    p99Ms: finite(summary.p99Ms, 0),
    over50,
    over100,
    simJumps,
    stutterShare,
    minutes,
    failures,
    details: failures.length
      ? `${failures.join('; ')}${warmup}`
      : `${steps} flight steps, longest ${maxMs.toFixed(1)} ms${maxAtSim != null ? ` at ${maxAtSim.toFixed(1)} s` : ''}, p99 ${finite(summary.p99Ms, 0).toFixed(1)} ms, no clock jump${warmup}`,
  };
}

/** A next action must be present at every half-second sample in play. */
export function nextAffordanceOf(legs = []) {  const samples = legs.flatMap((leg) => samplesOf(leg));
  const missing = samples.filter((sample) => sample?.inPlay === true && sample?.next !== true);
  const inPlay = samples.filter((sample) => sample?.inPlay === true);
  if (!inPlay.length) {
    return { ok: false, samples: 0, missing: 0, details: 'no in-play sample carried a next-action fact' };
  }
  return {
    ok: missing.length === 0,
    samples: inPlay.length,
    missing: missing.length,
    firstMissing: missing[0] || null,
    details: missing.length
      ? `${missing.length} of ${inPlay.length} in-play samples had no next action (first at ${missing[0].t.toFixed(1)} s, ${missing[0].mode})`
      : `${inPlay.length} in-play samples, every one named a next action`,
  };
}

/** What exists at Helios for a first job, and whether it accepted. */
export function firstJobOf(legs = []) {
  const leg = legs.find((row) => row?.mode === 'adventure') || null;
  const job = leg?.firstJob || null;
  if (!job) return { ok: false, details: 'the Adventure leg never reached a job board' };
  if (job.offered !== true) {
    return { ok: false, offered: false, details: job.reason || 'the first berth posted no job offer' };
  }
  if (job.accepted !== true) {
    return { ok: false, offered: true, offerId: job.offerId || null, details: job.reason || 'the first job was offered but did not accept' };
  }
  return {
    ok: true,
    offered: true,
    accepted: true,
    offerId: job.offerId || null,
    stationId: job.stationId || null,
    source: job.source || null,
    title: job.title || null,
    payCr: Number.isFinite(job.payCr) ? job.payCr : null,
    details: `${job.title || job.offerId} accepted at ${job.stationId || 'the first berth'}${Number.isFinite(job.payCr) ? ` for ${job.payCr} cr` : ''}`,
  };
}

/** Vision is only PASS when a reader has answered every rubric question from real frames. */
export function visionStatusOf(captures = {}, momentId) {
  const moment = VISION_MOMENTS.find((row) => row.id === momentId);
  if (!moment) return { status: 'UNCAPTURED', details: 'no such moment', frames: [], unanswered: [] };
  const capture = captures?.[momentId] || null;
  const frames = Array.isArray(capture?.frames) ? capture.frames.filter(Boolean) : [];
  const answers = capture?.answers && typeof capture.answers === 'object' ? capture.answers : {};
  const unanswered = moment.rubric
    .map((question, index) => ({ question, answer: answers[index] ?? answers[question] ?? null }))
    .filter((row) => row.answer !== true && row.answer !== 'yes' && row.answer !== 'pass');
  if (!frames.length) {
    return { status: 'UNCAPTURED', details: 'no frames captured', frames, unanswered: moment.rubric };
  }
  if (capture.uncertain === true) {
    return { status: 'UNCLEARED', details: capture.note || 'the reader was not sure', frames, unanswered };
  }
  if (unanswered.length) {
    return { status: 'UNCLEARED', details: `${unanswered.length} rubric question(s) not answered pass`, frames, unanswered };
  }
  return { status: 'PASS', details: capture.note || `${frames.length} frames passed the rubric`, frames, unanswered: [] };
}

function densestWindow(times, spanS = 2) {
  const sorted = times.filter(Number.isFinite).sort((a, b) => a - b);
  let best = { t: null, count: 0 };
  for (let i = 0; i < sorted.length; i += 1) {
    let count = 0;
    for (let j = i; j < sorted.length && sorted[j] <= sorted[i] + spanS; j += 1) count += 1;
    if (count > best.count) best = { t: sorted[i], count };
  }
  return best;
}

/** Where the frame pass should look, in the same seed and route. */
export function buildCapturePlan(legs = [], throwImpact = null) {
  const plan = {};
  if (throwImpact?.ok) {
    const leg = legs.find((row) => (row.throws || []).some((thrown) => thrown.entityId === throwImpact.thrownId
      && thrown.t === throwImpact.throwT)) || legs.find((row) => row.mode === 'swarm') || legs[0];
    plan.throwImpact = {
      leg: leg?.mode || null,
      atSim: throwImpact.impactT,
      beforeS: 1,
      afterS: 1,
      reason: throwImpact.whip
        ? `the Line swung body ${throwImpact.thrownId} into body ${throwImpact.otherId}`
        : `thrown body ${throwImpact.thrownId} struck body ${throwImpact.otherId}`,
    };
  } else {
    plan.throwImpact = { leg: null, atSim: null, reason: 'no throw contact in this session' };
  }

  const swarm = legs.find((row) => row.mode === 'swarm') || legs[0] || null;
  if (swarm) {
    const dense = densestWindow((swarm.impacts || []).map((impact) => impact.t), 2);
    const fallbackSample = (swarm.samples || []).reduce((best, sample) => (
      sample?.inPlay && (!best || (sample.hostiles || 0) > (best.hostiles || 0)) ? sample : best
    ), null);
    plan.rhythm = {
      leg: 'swarm',
      atSim: dense.t ?? fallbackSample?.t ?? null,
      spanS: 2,
      reason: dense.count
        ? `${dense.count} body contact(s) in two seconds`
        : 'the busiest sampled frame of the Swarm leg',
    };
  } else {
    plan.rhythm = { leg: null, atSim: null, reason: 'no Swarm leg' };
  }

  const adventure = legs.find((row) => row.mode === 'adventure') || null;
  const readLeg = adventure || swarm;
  const busiest = (readLeg?.samples || [])
    .filter((sample) => sample?.inPlay)
    .reduce((best, sample) => (!best || (sample.hostiles || 0) > (best.hostiles || 0) ? sample : best), null);
  plan.read = {
    leg: readLeg?.mode || null,
    atSim: busiest?.t ?? null,
    reason: busiest ? `${busiest.hostiles || 0} hostile body(ies) on the visible picture` : 'no in-play sample',
  };

  const firstObjective = (adventure?.samples || []).find((sample) => sample?.nextKind === 'objective');
  const firstDock = (adventure?.dockings || [])[0] || null;
  plan.next = {
    leg: 'adventure',
    atSim: firstObjective?.t ?? firstDock?.t ?? null,
    alsoAtSim: firstDock?.t ?? null,
    reason: firstDock
      ? 'the opening objective, then the first berth and its board'
      : 'the opening objective',
  };
  return plan;
}

export function evaluateSession(session, { captures = {} } = {}) {
  const legs = legsOf(session);
  const throws = legs.flatMap((leg) => eventsOf(leg, 'throws'));
  const impacts = legs.flatMap((leg) => eventsOf(leg, 'impacts'));

  const throwImpact = findThrownImpact({ throws, impacts });
  const smoothRows = legs.filter((leg) => leg?.mode === 'swarm' || leg?.mode === 'adventure').map((leg) => {
    const row = smoothnessOf(leg);
    return { mode: leg.mode, ...row };
  });
  const smooth = {
    ok: smoothRows.length > 0 && smoothRows.every((row) => row.ok),
    rows: smoothRows,
    details: smoothRows.length
      ? smoothRows.map((row) => `${row.mode}: ${row.details}`).join(' · ')
      : 'no leg was measured',
  };

  const next = nextAffordanceOf(legs);
  const firstJob = firstJobOf(legs);
  const vision = {};
  for (const row of CARD_LINES) {
    if (row.vision) vision[row.id] = visionStatusOf(captures, row.vision);
    else vision[row.id] = { status: 'NONE', details: 'this line has no vision check', frames: [], unanswered: [] };
  }

  const rows = CARD_LINES.map((card) => {
    let machineStatus = 'NONE';
    let machineDetail = null;
    if (card.machine === 'throwImpact') {
      machineStatus = throwImpact.ok ? 'PASS' : 'FAIL';
      machineDetail = throwImpact.details;
    } else if (card.machine === 'smooth') {
      machineStatus = smooth.ok ? 'PASS' : 'FAIL';
      machineDetail = smooth.details;
    } else if (card.machine === 'next') {
      machineStatus = next.ok ? 'PASS' : 'FAIL';
      machineDetail = next.details;
    }
    const visionRow = vision[card.id];
    const visionStatus = card.vision ? visionRow.status : 'NONE';
    const verdict = lineVerdict({
      machine: machineStatus === 'NONE' ? null : machineStatus,
      vision: visionStatus === 'PASS' ? 'PASS'
        : visionStatus === 'NONE' ? null
          : visionStatus === 'UNCLEARED' ? 'FAIL' : 'UNCAPTURED',
      hasOwner: !!card.owner,
    });
    return {
      id: card.id,
      number: card.number,
      line: card.line,
      primary: card.primary,
      machine: machineStatus,
      machineDetail,
      vision: visionStatus,
      visionDetail: visionRow.details,
      visionFrames: visionRow.frames,
      owner: card.owner || null,
      verdict,
    };
  });

  const verdicts = rows.map((row) => row.verdict);
  return {
    schema: EVALUATION_SCHEMA,
    generatedAt: session?.generatedAt || null,
    seed: session?.seed ?? null,
    persona: session?.persona || null,
    session: session || null,
    coverage: coverage(),
    rows,
    machine: {
      throwImpact,
      smooth,
      next,
      firstJob,
    },
    vision,
    capturePlan: buildCapturePlan(legs, throwImpact),
    owner: rows.filter((row) => row.owner).map((row) => ({
      number: row.number,
      line: row.line,
      question: row.owner,
      tick: null,
    })),
    summary: {
      pass: verdicts.filter((v) => v === 'PASS').length,
      fail: verdicts.filter((v) => v === 'FAIL').length,
      owner: verdicts.filter((v) => v === 'OWNER').length,
      machinePass: rows.filter((row) => row.machine === 'PASS').length,
      machineFail: rows.filter((row) => row.machine === 'FAIL').length,
      visionPass: rows.filter((row) => row.vision === 'PASS').length,
      visionUncaptured: rows.filter((row) => row.vision === 'UNCAPTURED').length,
    },
    checks: MACHINE_CHECKS,
  };
}
