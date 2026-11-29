import { COMBAT_DRAW_PACKET_SCHEMA, createCombatDrawPacketReader } from './combatDrawPacket.js';
import { createCombatBeamDrawView, fillCombatBeamRows } from './combatBeamFrames.js';
import { createCombatLineAcquisitionView, createCommittedLineView, fillCommittedLine } from './combatLineFrames.js';
import { createProjectileDrawView } from './projectileDrawFrames.js';
import { isAdventurePlayerRecipeKey, readAdventurePlayerRecipe } from './adventurePlayerPictureRecipe.js';
import {
  REPRESENTATIVE_COMBAT_SCOPE, createRepresentativeCombatActorView, representativeCombatActorRecipe,
} from './representativeCombatActors.js';

const CONTENT_VERSION = 1;
const TICK_SECONDS = 1 / 60;
const TICK_MS = TICK_SECONDS * 1000;

function wallNowMs() {
  const clock = globalThis.performance;
  return Number.isFinite(clock?.timeOrigin) ? clock.timeOrigin + clock.now() : null;
}

/** Assemble one committed picture using the publication adapter's clock and writers. */
export function writeCommittedCombatFrame(writer, state, coverage, {
  admissionGeneration, lifecycleGeneration = 0, physicsCommit, timeOrigin, monotonicMs, resolvedInputSequence,
  adventureSceneRevision = 0,
  outcomes, fillProjectileRows, appendCombatActorRows, fillAcquisition,
}) {
  const sequence = writer.write({
    ...coverage,
    admissionGeneration,
    lifecycleGeneration,
    adventureSceneRevision,
    schema: COMBAT_DRAW_PACKET_SCHEMA,
    contentVersion: CONTENT_VERSION,
    scope: REPRESENTATIVE_COMBAT_SCOPE,
    physicsCommit,
    timeOrigin,
    monotonicMs,
    simTime: state.simTime,
    resolvedInputSequence,
    outcomeSequence: outcomes.sequenceForCoverage(coverage),
    playerId: state.playerId ?? 0,
  }, columns => {
    let { rowCount } = fillProjectileRows(state, columns);
    if (rowCount > columns.capacity) return { rowCount };
    rowCount += appendCombatActorRows(state, columns, rowCount);
    if (rowCount > columns.capacity) return { rowCount };
    const playerRecipe = appendCombatActorRows.playerRecipe?.();
    return {
      rowCount,
      attachmentCount: fillCommittedLine(state, columns, rowCount),
      beamCount: fillCombatBeamRows(state, columns),
      playerRecipeKey: playerRecipe?.playerRecipeKey,
      playerRecipeBytes: playerRecipe?.playerRecipeBytes,
      ...fillAcquisition(state, columns),
    };
  });
  if (sequence) appendCombatActorRows.confirmPublication();
  return sequence;
}

/** Retain the covered picture and its observation across all presentation adapters. */
export function createCommittedCombatFrameView() {
  const projectiles = createProjectileDrawView({
    scope: REPRESENTATIVE_COMBAT_SCOPE,
    isActorRecipe: key => isAdventurePlayerRecipeKey(key) || representativeCombatActorRecipe(key),
  });
  const actors = createRepresentativeCombatActorView();
  const beams = createCombatBeamDrawView();
  const line = createCommittedLineView();
  const acquisition = createCombatLineAcquisitionView();
  const observation = {};
  let shown = false;
  let shownAcquisition = null;
  let previousWallMs = 0;
  let previousSimTime = 0;
  let sourceWallMs = 0;
  let sourceSimTime = 0;
  let presentedSimTime = 0;
  let suspendedSequence = 0;
  let resumedSample = false;
  let projectileProjectionPending = false;
  let projectileBlend = 0;
  let projectileCoast = 0;
  let acceptedPlayerRecipe = null;
  const decodedPlayerRecipes = new WeakMap();
  const decodePlayerRecipe = new TextDecoder('utf-8', { fatal: true });

  function validatePlayerRecipe(frame) {
    frame.playerRecipe = null;
    const { playerRecipeBytes: bytes, playerRecipeKey: key } = frame;
    if (!key) return bytes == null;
    if (!bytes || !isAdventurePlayerRecipeKey(key)) return false;
    let recipe = decodedPlayerRecipes.get(bytes);
    if (recipe === undefined) {
      recipe = readAdventurePlayerRecipe(JSON.parse(decodePlayerRecipe.decode(bytes)));
      decodedPlayerRecipes.set(bytes, recipe);
    }
    if (recipe?.key !== key) return false;
    const accepted = acceptedPlayerRecipe;
    if (accepted?.epoch === frame.epoch && accepted.admission === frame.admissionGeneration
        && accepted.lifecycle === frame.lifecycleGeneration && accepted.playerId === frame.playerId) {
      // A producer can only mint a greater key for another appearance. A torn
      // sample may be validated before the shared-bank publication recheck.
      if (key < accepted.recipe.key || (key === accepted.recipe.key && bytes !== accepted.bytes)) return false;
    }
    frame.playerRecipe = recipe;
    return true;
  }

  function resetSampleClock() {
    previousWallMs = sourceWallMs = previousSimTime = sourceSimTime = presentedSimTime = suspendedSequence = 0;
    resumedSample = false;
    projectileProjectionPending = false;
  }

  function createReader(admissionGeneration, lifecycleGeneration) {
    return createCombatDrawPacketReader({
      validateSample: (frame) => frame.contentVersion === CONTENT_VERSION
        && frame.admissionGeneration === admissionGeneration()
        && (!lifecycleGeneration || frame.lifecycleGeneration === lifecycleGeneration())
        && beams.validate(frame) && validatePlayerRecipe(frame) && actors.validateRows(frame),
    });
  }

  function applyAccepted(frame, admissionGeneration) {
    if (!frame || frame.contentVersion !== CONTENT_VERSION || frame.admissionGeneration !== admissionGeneration
      || !actors.applyAccepted(frame)) return false;
    if (frame.playerRecipe && (acceptedPlayerRecipe?.bytes !== frame.playerRecipeBytes
        || acceptedPlayerRecipe?.epoch !== frame.epoch)) {
      acceptedPlayerRecipe = { bytes: frame.playerRecipeBytes, recipe: frame.playerRecipe, epoch: frame.epoch,
        admission: frame.admissionGeneration, lifecycle: frame.lifecycleGeneration, playerId: frame.playerId };
    } else if (acceptedPlayerRecipe && acceptedPlayerRecipe.epoch !== frame.epoch) {
      acceptedPlayerRecipe = null;
    }
    // The reader already checked all visual keys and handback markers, and the
    // actor view admitted this sample's lifetime and commit.
    projectiles.apply(frame);
    projectileProjectionPending = false;
    beams.apply(frame);
    line.apply(frame);
    shownAcquisition = acquisition.apply(frame, admissionGeneration);
    if (shown && (frame.epoch !== observation.epoch || frame.lifecycleGeneration !== observation.lifecycleGeneration)) {
      resetSampleClock();
    }
    resumedSample = shown && observation.sequence === suspendedSequence;
    previousWallMs = sourceWallMs;
    previousSimTime = sourceSimTime;
    sourceWallMs = frame.timeOrigin + frame.monotonicMs;
    sourceSimTime = frame.simTime;
    // Codec readers recycle their frame objects. Keep only the accepted header
    // fields here, so later wire traffic cannot advance credit or picture age.
    observation.admissionGeneration = frame.admissionGeneration;
    observation.lifecycleGeneration = frame.lifecycleGeneration;
    observation.adventureSceneRevision = frame.adventureSceneRevision;
    observation.epoch = frame.epoch;
    observation.sequence = frame.sequence;
    observation.coverageTick = frame.coverageTick;
    observation.simTime = frame.simTime;
    observation.gameplayCommit = frame.gameplayCommit;
    observation.physicsCommit = frame.physicsCommit;
    observation.playerId = frame.playerId;
    observation.timeOrigin = frame.timeOrigin;
    observation.monotonicMs = frame.monotonicMs;
    observation.resolvedInputSequence = frame.resolvedInputSequence;
    observation.outcomeSequence = frame.outcomeSequence;
    shown = true;
    return true;
  }

  return {
    projectiles, actors, beams, line, createReader, applyAccepted,
    get observation() { return shown ? observation : null; },
    get acquisition() { return shownAcquisition; },
    get presentedTimeS() { return shown ? presentedSimTime : NaN; },
    presentPendingProjectiles() {
      if (!projectileProjectionPending) return;
      projectileProjectionPending = false;
      projectiles.presentSample(projectileBlend, projectileCoast);
    },
    present(nowMs, timeScale = 1, projectProjectilePose = true, sharedPresentedTimeS = NaN) {
      if (!shown || !Number.isFinite(nowMs) || !Number.isFinite(timeScale)) return;
      if (timeScale <= 0) {
        suspendedSequence = observation.sequence;
        return;
      }
      // Wait for a new commit before coasting again after a pause.
      if (suspendedSequence === observation.sequence) return;
      const wallAgeMs = nowMs - sourceWallMs;
      const delayMs = TICK_MS / timeScale;
      const wallSpanMs = sourceWallMs - previousWallMs;
      const simSpan = sourceSimTime - previousSimTime;
      // An explicit presented time is honoured, but this view holds only the two newest samples.
      // A caller may pass one only when it lies within a tick of the newest commit. The snapshot
      // fence's playout clock runs 33-100 ms behind the newest pack, so feeding it here pins every
      // bolt and combat actor to its previous sample: they hold, then hop once per packet. One
      // shared clock needs this view to keep a short sample history first.
      let candidate;
      if (Number.isFinite(sharedPresentedTimeS)) {
        candidate = sharedPresentedTimeS;
      } else {
        // Stay one fixed step behind the source on its wall clock. Only the
        // coast after the latest commit converts elapsed wall time to sim time.
        // Play the first step after a pause over one tick, excluding paused time.
        const phase = resumedSample ? wallAgeMs * timeScale / TICK_MS
          : previousWallMs > 0 && wallSpanMs > 0 ? 1 + (wallAgeMs - delayMs) / wallSpanMs : 1;
        const alpha = Math.max(0, Math.min(1, phase));
        const coast = Math.max(0, Math.min(TICK_SECONDS, wallAgeMs * timeScale / 1000 - TICK_SECONDS));
        candidate = sourceSimTime - (1 - alpha) * simSpan + coast;
      }
      // The presentation clock is monotonic; there is no independent combat hold.
      presentedSimTime = Math.max(presentedSimTime, candidate);
      const blend = simSpan > 0 ? Math.max(0, Math.min(1, 1 + (presentedSimTime - sourceSimTime) / simSpan)) : 1;
      const coastSeconds = Math.max(0, Math.min(TICK_SECONDS, presentedSimTime - sourceSimTime));
      if (projectProjectilePose) {
        projectileProjectionPending = false;
        projectiles.presentSample(blend, coastSeconds);
      } else {
        projectileProjectionPending = true;
        projectileBlend = blend;
        projectileCoast = coastSeconds;
      }
      actors.presentSample(blend, coastSeconds);
    },
    clear() {
      projectiles.clear();
      actors.clear();
      beams.clear();
      line.managed = false;
      line.tether = null;
      acquisition.clear();
      resetSampleClock();
      shown = false;
      shownAcquisition = null;
      acceptedPlayerRecipe = null;
    },
  };
}

/** Bind an accepted packet identity to one actual world submission. */
export function createCommittedCombatPictureHost() {
  let selected = null;
  let presentationSequence = 0;
  let lifecycleGeneration = 0;

  return {
    begin(observation, frameSequence, generation) {
      selected = observation?.lifecycleGeneration === generation ? Object.freeze({ ...observation }) : null;
      presentationSequence = frameSequence;
      lifecycleGeneration = generation;
      return selected;
    },
    submit(submittedAtMs) {
      if (!selected) return null;
      const receipt = Object.freeze({
        ...selected, presentationSequence, lifecycleGeneration, submittedAtMs,
      });
      selected = null;
      return receipt;
    },
  };
}

/** Keep the current wire reader while a new transport proves its first sample. */
export function createCommittedCombatFrameReceiver(frameView, admissionGeneration, lifecycleGeneration) {
  let active = null;
  let waitingShared = null;
  let retiredEpoch = 0;
  let refusedTransitions = 0;
  let latestTransfer = null;
  let sampledTransfer = null;

  function accepts(envelope) {
    return Number.isSafeInteger(envelope?.epoch) && envelope.epoch > retiredEpoch
      && envelope.admissionGeneration === admissionGeneration()
      && (!active || envelope.epoch >= active.epoch);
  }

  function makeTransport(envelope, mode) {
    const reader = frameView.createReader(admissionGeneration, lifecycleGeneration);
    reader.reset(envelope.epoch);
    return { reader, mode, epoch: envelope.epoch, admission: envelope.admissionGeneration };
  }

  function activate(transport) {
    active = transport;
    latestTransfer = sampledTransfer = null;
    if (waitingShared && waitingShared.epoch <= active.epoch) waitingShared = null;
  }

  return {
    bindShared(envelope) {
      if (!accepts(envelope) || envelope.epoch === active?.epoch) return false;
      const transport = makeTransport(envelope, 'shared');
      if (!transport.reader.bindShared(envelope.descriptor)) {
        refusedTransitions++;
        return false;
      }
      waitingShared = transport;
      return true;
    },
    acceptTransfer(envelope) {
      if (!(envelope?.buffer instanceof ArrayBuffer)) return null;
      if (!accepts(envelope)) return envelope;
      const receivedAtMs = wallNowMs();
      const transport = active?.epoch === envelope.epoch ? active : makeTransport(envelope, 'transfer');
      const credit = transport.reader.acceptTransfer(envelope);
      const frame = transport.mode === 'transfer' ? transport.reader.read() : null;
      if (transport !== active) {
        if (!frame) {
          refusedTransitions++;
          return credit;
        }
        activate(transport);
      }
      if (frame?.sequence === envelope.sequence && frame.sequence !== latestTransfer?.sequence) {
        latestTransfer = {
          epoch: frame.epoch, sequence: frame.sequence, coverageTick: frame.coverageTick,
          committedAtMs: frame.timeOrigin + frame.monotonicMs,
          sentAtMs: Number.isFinite(envelope.workerSentAtMs) ? envelope.workerSentAtMs : null,
          receivedAtMs,
        };
      }
      return credit;
    },
    read() {
      const staged = waitingShared?.reader.read();
      if (staged) {
        activate(waitingShared);
        return staged;
      }
      const frame = active?.reader.read() ?? null;
      if (latestTransfer && frame?.sequence === latestTransfer.sequence && frame.sequence !== sampledTransfer?.sequence) {
        sampledTransfer = { ...latestTransfer, sampledAtMs: wallNowMs() };
      }
      return frame;
    },
    retire(epoch) {
      retiredEpoch = Math.max(retiredEpoch, epoch);
      waitingShared = null;
      if (active && (active.epoch <= retiredEpoch || active.admission !== admissionGeneration())) {
        retiredEpoch = Math.max(retiredEpoch, active.epoch);
        active = null;
        latestTransfer = sampledTransfer = null;
      }
    },
    getStats() {
      if (!active && !waitingShared && !refusedTransitions) return null;
      return {
        ...active?.reader.getStats(),
        mode: active?.mode ?? null,
        refusedTransitions,
        stagedSharedInvalid: waitingShared?.reader.getStats().invalid ?? 0,
        latestTransfer,
        sampledTransfer,
      };
    },
  };
}
