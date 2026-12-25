import { deepFreeze, defineEncounter } from './encounters/catalog.js';
import { lazyVignette } from '../systems/vignetteInterpreter.js';

// The catalog needs the choice cards on load. Allocate ships and their phase
// graphs only when a director first uses a scene. Slot names are saved IDs.
const CAST_X = [0, -150, 160], CAST_Z = [0, 90, 70];
export function livedEncounter({
  order, id, title, factionId, voice, archetype, count, choices, story, shape,
  stranger, physical, primaryLine = story.hail, receipts = story.spoken,
}) {
  let cast, phases;
  const timeoutChoice = choices[choices.length - 1].id;
  const spec = {
    id, title, factionId, start: 'spawn',
    get cast() {
      return cast ??= Array.from({ length: count }, (_, i) => ({
        role: 'hull_' + i, archetype, factionId,
        dx: CAST_X[i] ?? -80 - 140 * (i - 2),
        dz: CAST_Z[i] ?? -110,
        scanLabel: voice + ' ' + (i + 1),
      }));
    },
    choices, timeoutChoice,
    get phases() { return phases ??= buildPhases(spec, story); },
  };
  const trigger = deepFreeze(livedTrigger(id, shape.place));
  const encounter = defineEncounter(trigger, {
    shape, livedVignette: true, ...(stranger && { stranger }),
    motive: 'lane_courtesy', engagementTrigger: 'hailed',
    title, primaryLine, factionId, choices, timeoutChoice, receipts,
    ...(physical && { livedRotation: true, livedPhysical: physical }),
  });
  return Object.freeze({
    encounterOrder: order, trigger, runtime: lazyVignette(spec), default: encounter,
    ...(physical && { spec }),
  });
}

// Orders 372–566 share the same choreography. Keep their authored lines, choices and
// physical requirements in scripts/build-lived-vignettes.mjs.
// Phase ids and ordering are save data, including silent beats and zero-credit grants.
// RC-16 — the pre-offer beat used to run 25–35 s of silent motion before the choice
// appeared. Cap the total timed orbit before 'offer' at ten seconds: a short move,
// one-beat pauses between color lines, and the work beat takes whatever is left.
const PRE_OFFER_BUDGET_S = 10;
const MOVE_S = 2;
const COLOR_PAUSE_S = 1;
// RC-14 — a toll is a debit: "Pay the count" charges the count instead of granting it.
const TOLL_CR = 36;

function livedTrigger(id, place) {
  return {
    id,
    tier: 'ambient',
    deck: 'civilian',
    weight: 1,
    zoneTypes: [place],
    script: 'selfRegistered',
    fallbackScript: 'whisper',
    pressureCost: 6,
    cooldownS: 900,
    proximity: true,
    rare: true,
    gates: { externalOnly: true },
  };
}

function buildPhases(spec, story) {
  const { motion, prop } = story;
  const phases = [{ id: 'spawn', verb: 'spawn', next: prop?.verb === 'prop' ? 'prop' : 'hail' }];
  if (prop) phases.push(prop);
  phases.push({ id: 'hail', verb: 'say', line: story.hail, channel: 'info', primary: true, next: 'move' });
  phases.push({ id: 'move', verb: 'motion', seconds: MOVE_S, motion, next: 'a0' });
  const beats = story.silentBeats ?? story.lines.length;
  for (let index = 0; index < beats; index++) {
    const sayId = `a${index}`;
    const pauseId = `p${index}`;
    const next = index === beats - 1 ? 'work' : `a${index + 1}`;
    const interstitial = index === 2 ? story.interstitial : null;
    phases.push(story.physical ? { id: sayId, verb: 'noop', next: pauseId }
      : { id: sayId, verb: 'say', line: story.lines[index], channel: 'info', next: interstitial ? 'a2x' : pauseId });
    if (interstitial) {
      phases.push({ id: 'a2x', verb: 'say', line: interstitial, channel: 'info', next: pauseId });
    }
    phases.push({ id: pauseId, verb: 'motion', seconds: COLOR_PAUSE_S, motion, next });
  }
  phases.push({
    id: 'work',
    verb: 'motion',
    seconds: Math.max(2, PRE_OFFER_BUDGET_S - MOVE_S - COLOR_PAUSE_S * beats),
    motion,
    next: 'work_line',
  });
  phases.push({
    id: 'work_line',
    verb: 'say',
    line: story.work,
    channel: 'info',
    next: 'offer',
  });
  if (story.physical) return physicalPhases(spec, story.physical, motion, phases);
  const onChoice = {};
  for (const choice of spec.choices) onChoice[choice.id] = `say_${choice.id}`;
  phases.push({ id: 'offer', verb: 'offer', windowS: 56, motion, onChoice });
  for (const choice of spec.choices) {
    const isTollPay = story.toll && choice.id === 'a';
    const grant = choice.id === 'a' && !isTollPay ? 36 : 0;
    const rep = choice.id === 'c' ? -1 : 2;
    const next = isTollPay ? `cost_${choice.id}` : grant ? `grant_${choice.id}` : `rep_${choice.id}`;
    phases.push({ id: `say_${choice.id}`, verb: 'say', line: story.spoken[choice.id], channel: 'info', next });
    if (isTollPay) phases.push({ id: `cost_${choice.id}`, verb: 'cost', amount: TOLL_CR, reason: spec.id, next: `grant_${choice.id}` });
    // The grant phase stays (the interpreter skips amount ≤ 0) — a paid toll just no
    // longer pays the player; the debit already happened on the cost phase.
    if (grant || isTollPay) phases.push({ id: `grant_${choice.id}`, verb: 'grant', amount: grant, reason: spec.id, next: `rep_${choice.id}` });
    phases.push({ id: `rep_${choice.id}`, verb: 'rep', factionId: spec.factionId, delta: rep, reason: spec.id, next: `done_${choice.id}` });
    phases.push({ id: `done_${choice.id}`, verb: 'resolve', outcome: choice.id });
  }
  return phases;
}

function physicalPhases(spec, { isToll, grantA, chargeB, aSteps, bSteps, timeout, keepMotion }, motion, phases) {
  const onChoice = isToll
    ? { a: 'charge_a', b: 'await_b', c: 'await_c' }
    : { a: 'await_a', b: 'charge_b', c: 'await_c' };
  phases.push({ id: 'offer', verb: 'offer', windowS: 56, motion, onChoice });

  if (isToll) {
    phases.push({ id: 'charge_a', verb: 'charge', amount: TOLL_CR, reason: spec.id, next: 'await_a' });
  } else {
    phases.push({ id: 'charge_b', verb: 'charge', amount: chargeB, reason: `${spec.id}:sponsor`, next: 'await_b' });
  }
  for (const [choiceId, stepsList, nextPhase] of [
    ['a', aSteps, 'grant_a'],
    ['b', bSteps, 'rep_b'],
    ['c', [{ kind: 'depart', dist: 180, far: 1000 }], 'done_c'],
  ]) {
    phases.push({
      id: `await_${choiceId}`,
      verb: 'await',
      timeoutS: 120,
      timeoutLine: timeout[choiceId],
      // Relief meets a stopped player under five WU/s for two continuous seconds.
      // Brake at the captured berth for that handoff; the escort and departure
      // branches still retain their authored procession.
      keepMotion: keepMotion && (isToll || choiceId !== 'b'),
      steps: stepsList,
      next: nextPhase,
    });
  }
  phases.push({ id: 'grant_a', verb: 'grant', amount: isToll ? 0 : grantA, reason: spec.id, next: 'rep_a' });
  phases.push({ id: 'rep_a', verb: 'rep', factionId: spec.factionId, delta: 2, reason: spec.id, next: 'done_a' });
  phases.push({ id: 'rep_b', verb: 'rep', factionId: spec.factionId, delta: isToll ? 1 : 3, reason: `${spec.id}:sponsor`, next: 'done_b' });
  // Legacy phase IDs stay (dormant no-ops) so compiled references and phase-ID sets survive;
  // the receipts ride d.resolve alone — say_* must not repeat them.
  for (const choiceId of ['a', 'b', 'c']) {
    phases.push({ id: `say_${choiceId}`, verb: 'noop' });
    phases.push({ id: `done_${choiceId}`, verb: 'resolve', outcome: choiceId });
  }
  phases.push({ id: 'cost_a', verb: 'noop' });
  phases.push({ id: 'rep_c', verb: 'noop' });
  phases.push({ id: 'grant_b', verb: 'noop' });
  return phases;
}
