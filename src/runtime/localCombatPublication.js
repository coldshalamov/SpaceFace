import { createCombatDrawPacketWriter } from './combatDrawPacket.js';
import { getLatestSnapshotFence } from '../render/snapshotFence.js';
import { createCombatLineAcquisitionWriter } from './combatLineFrames.js';
import { createProjectileDrawWriter } from './projectileDrawFrames.js';
import {
  COMMITTED_IMPACT_CUE_EVENTS,
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
  createRequiredCombatOutcomeProducer,
  isRequiredCombatOutcome,
  presentedCombatCuePayload,
  snapshotCombatImpactCue,
  snapshotDoctrineTell,
} from './requiredCombatOutcomes.js';
import { snapshotWeaponOutcome } from './requiredWeaponOutcomes.js';
import { ACTIVE_COMBAT_BEAM_CAPACITY } from './combatBeamFrames.js';
import { createCommittedCombatFrameView, writeCommittedCombatFrame } from './committedCombatFrame.js';
import { createRepresentativeCombatActorWriter } from './representativeCombatActors.js';

const OUTCOME_CAPACITY = 256;

/** In-process adapter for the worker draw and ordered presentation contracts. */
export function createLocalCombatPublication(state, physics, bus, fixedDt) {
  const frameView = createCommittedCombatFrameView();
  const { projectiles: projectileView, actors: actorView, beams: beamView, line: lineView } = frameView;
  const fillAcquisition = createCombatLineAcquisitionWriter();
  const actors = {
    entities: actorView.byId,
    get epoch() { return actorView.epoch; },
    get coverageTick() { return actorView.coverageTick; },
    get active() { return currentWorld() && actorView.active; },
    owns: actorView.owns,
    handedBack: actorView.handedBack,
    removedAt: actorView.removedAt,
    coversStructuralHandback: () => true,
    get handbackPoses() { return actorView.handbackPoses; },
  };
  const line = {
    get managed() { return currentWorld() && lineView.managed; },
    get tether() { return currentWorld() ? lineView.tether : null; },
    get acquisition() { return currentWorld() ? frameView.acquisition : null; },
  };
  const beams = {
    beams: beamView.beams,
    get active() { return currentWorld() && beamView.sequence > 0; },
    get epoch() { return beamView.epoch; },
    get sequence() { return beamView.sequence; },
    get tick() { return beamView.tick; },
  };

  let closed = false;
  let epoch = 0;
  let committedSteps = 0;
  let identity = null;
  let binding = null;
  let writer = null;
  let reader = null;
  let actorWriter = null;
  let projectileWriter = null;
  let coverageTick = -1;
  let pendingContinue = null;
  let capturingStep = false;
  let outcomeOverflow = 0;
  const stepOutcomes = [];
  const outcomes = createRequiredCombatOutcomeProducer({ capacity: OUTCOME_CAPACITY });
  const presentation = createRequiredCombatOutcomeConsumer({
    capacity: OUTCOME_CAPACITY,
    ridesLeadClock: (record) => combatCueRidesLeadClock(record.kind, record.payload, state.playerId),
    onAccept: (record) => frameView.noteOutcome(record),
    dispatch: ({ kind, payload }, coverage) => {
      const prepared = presentedCombatCuePayload(kind, payload, actorView, coverage.presentedTick);
      if (prepared == null) return true;
      bus.emitCommittedPresentation(kind, {
        ...prepared, presentationCommitted: true,
        presentationCoverageTick: coverage.coverageTick, presentationEpoch: coverage.epoch,
      });
      return true;
    },
  });

  function currentWorld() {
    return identity !== null && state.mode !== 'menu'
      && identity.admission === (state.render?.admissionRunGeneration ?? 0)
      && identity.render === state.render
      && identity.entities === state.entities
      && identity.player === (state.entities?.get(state.playerId) ?? null)
      && identity.sector === (state.world?.currentSectorId ?? null)
      && identity.enterSerial === state.world?.enterSerial;
  }

  function restoreProperty(owner, name, installed, prior) {
    if (owner[name] !== installed) return;
    if (prior) Object.defineProperty(owner, name, prior);
    else delete owner[name];
  }

  function retire() {
    if (pendingContinue && identity?.render.continueAdmission === pendingContinue) {
      delete identity.render.continueAdmission;
    }
    pendingContinue = null;
    if (binding) {
      const render = binding.render;
      restoreProperty(render, 'combatActors', actors, binding.actors);
      restoreProperty(render, 'combatLine', line, binding.line);
      restoreProperty(render, 'combatBeams', beams, binding.beams);
      restoreProperty(state, 'weaponVfxProjectiles', projectileView.entities, binding.projectiles);
    }
    binding = null;
    identity = null;
    stepOutcomes.length = 0;
    writer = reader = actorWriter = projectileWriter = null;
    coverageTick = -1;
    frameView.clear();
  }

  function ensureWorld() {
    if (currentWorld()) return;
    if (identity) retire();
    identity = {
      admission: state.render.admissionRunGeneration ?? 0,
      render: state.render,
      entities: state.entities,
      player: state.entities.get(state.playerId) ?? null,
      sector: state.world?.currentSectorId ?? null,
      enterSerial: state.world?.enterSerial,
    };
    epoch++;
    outcomes.reset(epoch);
    presentation.reset(epoch);
    actorWriter = createRepresentativeCombatActorWriter();
  }

  const offSpawn = bus?.on?.('entity:spawned', payload => {
    if (closed || !state.render || state.mode === 'menu') return;
    ensureWorld();
    actorWriter.recordBirth(state, payload?.entity ?? state.entities.get(payload?.id));
  });

  const offOutcomeCapture = bus?.installCommittedPresentationCapture?.((kind, payload) => {
    if (!capturingStep || state.mode !== 'flight' || !state.render) return false;
    let snapshot;
    if (kind === 'ai:telegraph' || kind === 'ai:doctrinePhase') {
      snapshot = snapshotDoctrineTell(state, payload);
      if (!isRequiredCombatOutcome(kind, snapshot, state.playerId)) return false;
    } else if ((kind === 'combat:fire' || kind === 'combat:beamStop')
        && isRequiredCombatOutcome(kind, payload, state.playerId)) {
      snapshot = snapshotWeaponOutcome(payload);
    } else if (COMMITTED_IMPACT_CUE_EVENTS.has(kind) && isRequiredCombatOutcome(kind, payload, state.playerId)) {
      snapshot = snapshotCombatImpactCue(state, kind, payload);
    } else return false;
    ensureWorld();
    const { staged, retained } = outcomes.getStats();
    if (stepOutcomes.length + staged + retained >= OUTCOME_CAPACITY) {
      outcomeOverflow++;
      // Keep the failed admission on this lane. Dispatching it inline would expose
      // an event from a step whose native completion has not been established.
      // An impact cue is paint and cleanup only: it plays now rather than being lost.
      return !COMMITTED_IMPACT_CUE_EVENTS.has(kind);
    }
    stepOutcomes.push({ kind, tick: state.tick, payload: snapshot,
      beamEndpoint: kind === 'combat:fire' && snapshot.continuous === true ? payload.to : null });
    return true;
  });

  function writePacket(commit, inputSequence) {
    const { tick } = state;
    if (tick <= coverageTick) return false;
    if (!writer) {
      writer = createCombatDrawPacketWriter(null, {
        attachmentCapacity: 1, cueCapacity: 0, beamCapacity: ACTIVE_COMBAT_BEAM_CAPACITY,
      });
      reader = frameView.createReader(() => identity.admission);
      reader.reset(epoch);
      projectileWriter = createProjectileDrawWriter();
    }
    const coverage = { epoch, coverageTick: tick, gameplayCommit: commit };
    const sequence = writeCommittedCombatFrame(writer, state, coverage, {
      admissionGeneration: identity.admission,
      physicsCommit: commit,
      // The view codecs represent at 60 Hz. On the same thread the fixed-step
      // simulation clock, rather than the timing of each catch-up call, spaces two samples.
      timeOrigin: 1,
      monotonicMs: state.simTime * 1000,
      resolvedInputSequence: inputSequence,
      outcomes,
      fillProjectileRows: projectileWriter,
      appendCombatActorRows: actorWriter,
      fillAcquisition,
    });
    if (!sequence) return false;
    outcomes.seal(coverage);
    coverageTick = tick;
    return sequence;
  }

  function continueAdmissionHeld() {
    return !!pendingContinue && currentWorld() && state.render.continueAdmission === pendingContinue
      && !(pendingContinue.picture && pendingContinue.submittedFrame > 0
        && pendingContinue.uncoveredFrame === pendingContinue.submittedFrame);
  }

  const offRestore = bus?.on?.('save:restoreCommitted', ({ restoredMotion } = {}) => {
    const admission = state.render?.admissionRunGeneration;
    const player = state.entities?.get(state.playerId);
    if (closed || state.mode === 'menu' || !Number.isSafeInteger(admission) || admission < 1
        || !Number.isSafeInteger(player?.occupantGeneration) || !restoredMotion
        || state.tick !== restoredMotion.tick || state.simTime !== restoredMotion.simTime
        || !physics.canStepAuthoritativeWorld(state)) return;
    if (pendingContinue?.admission === admission && currentWorld()) return;
    retire();
    ensureWorld();
    committedSteps = 0;
    const packetSequence = writePacket(0, 0);
    const receipt = packetSequence ? {
      admission, epoch, packetSequence, tick: restoredMotion.tick, playerId: player.id,
      playerGeneration: player.occupantGeneration, sectorId: identity.sector, enterSerial: identity.enterSerial,
    } : null;
    pendingContinue = { admission, receipt, picture: null, submittedFrame: 0, uncoveredFrame: 0 };
    state.accumulator = 0;
    state.render.continueAdmission = pendingContinue;
  });

  function publish(inputSequence = 0) {
    if (closed || state.mode !== 'flight' || !state.render || continueAdmissionHeld()
        || !physics.hasCompletedAuthoritativeStep(state, state.tick)) return false;
    ensureWorld();
    for (const { beamEndpoint, ...outcome } of stepOutcomes) {
      if (beamEndpoint) outcome.payload.to = { ...beamEndpoint };
      outcomes.capture(outcome);
    }
    return !!writePacket(++committedSteps, inputSequence);
  }

  function refreshBeforeDraw() {
    if (closed) return;
    if (identity && !currentWorld()) retire();
    if (!writer) return;
    const transfer = writer.takeTransfer();
    if (transfer) {
      writer.returnCredit(reader.acceptTransfer(transfer));
      const frame = reader.read();
      if (frameView.applyAccepted(frame, identity.admission)) {
        const receipt = pendingContinue?.receipt;
        if (receipt && frame.epoch === receipt.epoch && frame.sequence === receipt.packetSequence
            && frame.coverageTick === receipt.tick && frame.playerId === receipt.playerId
            && frame.gameplayCommit === 0 && frame.physicsCommit === 0
            && identity.player.occupantGeneration === receipt.playerGeneration) {
          pendingContinue.picture = receipt;
        }
        if (!binding) {
          const render = identity.render;
          binding = {
            render,
            actors: Object.getOwnPropertyDescriptor(render, 'combatActors'),
            line: Object.getOwnPropertyDescriptor(render, 'combatLine'),
            beams: Object.getOwnPropertyDescriptor(render, 'combatBeams'),
            projectiles: Object.getOwnPropertyDescriptor(state, 'weaponVfxProjectiles'),
          };
          render.combatActors = actors;
          render.combatLine = line;
          render.combatBeams = beams;
          state.weaponVfxProjectiles = projectileView.entities;
        }
        const batch = outcomes.pending();
        if (batch) presentation.accept(batch);
      }
    }
    const shown = frameView.observation;
    if (!shown || state.mode !== 'flight' || !(state.timeScale > 0)) return;
    const phase = continueAdmissionHeld() ? 0 : shown.coverageTick === state.tick
      ? Math.min(fixedDt, Math.max(0, state.accumulator || 0)) : fixedDt;
    const displayTime = shown.timeOrigin + shown.monotonicMs + phase * 1000;
    frameView.present(displayTime, state.timeScale, true);
    coverPresentedOutcomes(shown);
  }

  function coverPresentedOutcomes(shown) {
    if (Number.isFinite(frameView.presentedTimeS) && presentation.cover(frameView.outcomeCoverage(shown))) {
      const credit = presentation.acknowledgement();
      if (credit) outcomes.ack(credit);
    }
  }

  /** Put bolts, actors and cues on the clocks the renderer just drew ships at (see the lane twin). */
  function presentOnDrawnClock(fence = getLatestSnapshotFence()) {
    if (closed || !fence) return;
    const shown = frameView.observation;
    if (!shown || state.mode !== 'flight') return;
    if (frameView.presentOnClock(fence.presentedTimeS, fence.leadTimeS)) coverPresentedOutcomes(shown);
  }

  return {
    publish, refreshBeforeDraw, presentOnDrawnClock, continueAdmissionHeld,
    beginStep() { capturingStep = true; },
    endStep() {
      capturingStep = false;
      stepOutcomes.length = 0;
    },
    diagnostics() {
      const shown = frameView.observation;
      return shown ? { epoch, tick: shown.coverageTick, sequence: shown.sequence,
        resolvedInputSequence: shown.resolvedInputSequence,
        requiredOutcomeSequence: shown.outcomeSequence, outcomeOverflow } : null;
    },
    close() {
      if (closed) return;
      closed = true;
      offOutcomeCapture?.();
      offSpawn?.();
      offRestore?.();
      retire();
    },
  };
}
