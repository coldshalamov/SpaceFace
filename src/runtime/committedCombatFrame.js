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
// A drawn clock is only adopted while it is plausibly about this stream's newest commit. The
// fence may trail a delivery burst by its whole re-seat gap (2 s) and lead a silence by its
// extrapolation window (1 s); anything further is another stream's clock.
const DRAWN_CLOCK_WINDOW_S = 3.5;
// Live (unpaused) time tolerated after the last drawn-clock present before the view assumes the
// drawing surface stopped supplying one (context loss, a worker-owned picture) and plays itself.
// Counted per present and capped, so a pause, a hidden tab or several pose reads in one frame
// never knock the fight off the surface's clock.
const DRAWN_CLOCK_GRACE_MS = 250;
const DRAWN_CLOCK_STEP_MAX_MS = 50;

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
    // A null filler means the render table publishes all three groups under
    // its seqlock. Keep actor recipes and acquisition on the actor stream.
    const tableFed = fillProjectileRows === null;
    let rowCount = tableFed ? 0 : fillProjectileRows(state, columns).rowCount;
    if (rowCount > columns.capacity) return { rowCount };
    rowCount += appendCombatActorRows(state, columns, rowCount);
    if (rowCount > columns.capacity) return { rowCount };
    const playerRecipe = appendCombatActorRows.playerRecipe?.();
    return {
      rowCount,
      attachmentCount: tableFed ? 0 : fillCommittedLine(state, columns, rowCount),
      beamCount: tableFed ? 0 : fillCombatBeamRows(state, columns),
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
  const readerProofs = new WeakMap();
  // Bolts, beams and the tether line are fed from the render table when a feeder is attached
  // (setTableFed: the worker lane with a shared table). Otherwise (the in-process lane, or a page
  // without a shared table) the committed packet feeds them, as before.
  let tableFed = false;
  let validatedProjectileFrame = null;
  let validatedProjectileEnd;
  const projectiles = createProjectileDrawView({
    scope: REPRESENTATIVE_COMBAT_SCOPE,
    isActorRecipe: key => isAdventurePlayerRecipeKey(key) || representativeCombatActorRecipe(key),
    getValidatedProjectileEnd: frame => frame === validatedProjectileFrame ? validatedProjectileEnd : undefined,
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
  let leadSimTime = 0;
  let drawnClock = false;
  let drawnClockIdleMs = 0;
  let lastPresentMs = NaN;
  let suspendedSequence = 0;
  let resumedSample = false;
  let projectileProjectionPending = false;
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
    leadSimTime = drawnClockIdleMs = 0;
    drawnClock = false;
    resumedSample = false;
    projectileProjectionPending = false;
  }

  function createReader(admissionGeneration, lifecycleGeneration) {
    let validated = null;
    const ranges = {};
    const reader = createCombatDrawPacketReader({
      validateSample(frame) {
        if (frame.contentVersion !== CONTENT_VERSION || frame.admissionGeneration !== admissionGeneration()
            || (lifecycleGeneration && frame.lifecycleGeneration !== lifecycleGeneration())
            || (!tableFed && !beams.validate(frame)) || !validatePlayerRecipe(frame)
            || !actors.validateRows(frame, ranges)) return false;
        validated = frame;
        return true;
      },
    });
    const read = reader.read;
    reader.read = () => {
      const frame = read();
      if (!frame || frame !== validated) return frame;
      validated = null;
      // Stamp only the accepted private sample, after the shared-bank race check.
      let proof = readerProofs.get(frame);
      if (!proof) {
        proof = {};
        readerProofs.set(frame, proof);
      }
      proof.rows = frame.rows;
      proof.rowCount = frame.rowCount;
      proof.epoch = frame.epoch;
      proof.sequence = frame.sequence;
      proof.actorStart = ranges.actorStart;
      proof.projectileEnd = ranges.projectileEnd;
      return frame;
    };
    return reader;
  }

  function applyAccepted(frame, admissionGeneration) {
    if (!frame || frame.admissionGeneration !== admissionGeneration) return false;
    if (frame.layout) {
      // RTB2 owns the row, key and bytes under one validated slot. A recipe
      // key is immutable for a given epoch, including a held Continue frame.
      const prior = acceptedPlayerRecipe;
      if (prior && prior.epoch === frame.epoch && prior.admission === admissionGeneration
          && prior.lifecycle === frame.lifecycleGeneration && prior.playerId === frame.playerId
          && prior.recipe.key === frame.playerRecipeKey) {
        frame.playerRecipe = prior.recipe;
        frame.playerRecipeBytes = prior.bytes;
      } else if (!validatePlayerRecipe(frame)) return false;
    } else if (frame.contentVersion !== CONTENT_VERSION) return false;
    const proof = readerProofs.get(frame);
    const verified = proof && proof.rows === frame.rows && proof.rowCount === frame.rowCount
      && proof.epoch === frame.epoch && proof.sequence === frame.sequence;
    if (!actors.applyAccepted(frame, verified ? proof.actorStart : undefined)) return false;
    if (frame.playerRecipe && (acceptedPlayerRecipe?.bytes !== frame.playerRecipeBytes
        || acceptedPlayerRecipe?.epoch !== frame.epoch)) {
      acceptedPlayerRecipe = { bytes: frame.playerRecipeBytes, recipe: frame.playerRecipe, epoch: frame.epoch,
        admission: frame.admissionGeneration, lifecycle: frame.lifecycleGeneration, playerId: frame.playerId };
    } else if (acceptedPlayerRecipe && acceptedPlayerRecipe.epoch !== frame.epoch) {
      acceptedPlayerRecipe = null;
    }
    if (!tableFed) {
      if (verified) {
        validatedProjectileFrame = frame;
        validatedProjectileEnd = proof.projectileEnd;
      }
      try {
        projectiles.apply(frame);
      } finally {
        validatedProjectileFrame = null;
      }
      beams.apply(frame);
      line.apply(frame);
    }
    projectileProjectionPending = false;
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
    /** Attach (true) or detach the render-table feeder; the packet then stops feeding bolts, beams and the rope. */
    setTableFed(value) { tableFed = value === true; },
    get observation() { return shown ? observation : null; },
    get acquisition() { return shownAcquisition; },
    get presentedTimeS() { return shown ? presentedSimTime : NaN; },
    /** The moment the player's own ship, muzzle and bolts are drawn at; equals presentedTimeS without a lead. */
    get leadTimeS() { return shown ? leadSimTime : NaN; },
    /** True while the drawing surface's clock (the snapshot fence) is timing this view. */
    get onDrawnClock() { return drawnClock; },
    /**
     * Stamp a commit coverage with the clocks the picture is on, as committed ticks. Cues compare
     * these same integers that end a bolt, so a hit flash and its bolt change on one frame. Ticks
     * come from the sample history: the tick counter also runs through frozen steps, so
     * `time * 60` is not a tick.
     */
    outcomeCoverage(coverage = shown ? observation : null) {
      if (!coverage || !shown) return coverage;
      return {
        ...coverage,
        presentedTimeS: presentedSimTime,
        presentedTick: projectiles.tickAt(presentedSimTime),
        leadTick: projectiles.tickAt(leadSimTime),
      };
    },
    /**
     * See a required outcome as it arrives. A projectile contact names the tick its bolt stopped
     * on, which a coalesced packet stream can only bound.
     */
    noteOutcome(record) {
      if (record?.kind === 'projectile:hit' && record.payload?.projectileId != null) {
        projectiles.noteImpact(record.payload.projectileId, record.tick, record.payload.pos);
      }
    },
    presentPendingProjectiles() {
      if (!projectileProjectionPending) return;
      projectileProjectionPending = false;
      projectiles.presentAt(presentedSimTime, leadSimTime, observation.playerId, drawnClock);
    },
    /**
     * Put the whole fight on the drawing surface's clocks: `presentedTimeS` is the sim moment the
     * snapshot fence draws ships at this frame, `leadTimeS` the moment it draws the player's ship
     * at. The player's own bolts ride the lead so gun and bolt never slide apart; everything else
     * rides the presented time. The surface owns pacing, pause and re-seats; this view follows it
     * exactly, with no hold of its own. Returns false (and keeps its own clock) when the supplied
     * clock is not about this stream.
     */
    presentOnClock(presentedTimeS, leadTimeS = presentedTimeS) {
      if (!shown || !Number.isFinite(presentedTimeS)
          || Math.abs(presentedTimeS - sourceSimTime) > DRAWN_CLOCK_WINDOW_S) {
        // A refused clock must not leave the fight parked on the last accepted one.
        if (drawnClock) {
          drawnClock = false;
          suspendedSequence = 0;
        }
        return false;
      }
      drawnClock = true;
      drawnClockIdleMs = 0;
      presentedSimTime = presentedTimeS;
      leadSimTime = Number.isFinite(leadTimeS) ? Math.max(leadTimeS, presentedTimeS) : presentedTimeS;
      projectileProjectionPending = false;
      projectiles.presentAt(presentedSimTime, leadSimTime, observation.playerId, true);
      actors.presentAt(presentedSimTime, leadSimTime, observation.playerId);
      return true;
    },
    present(nowMs, timeScale = 1, projectProjectilePose = true) {
      if (!shown || !Number.isFinite(nowMs) || !Number.isFinite(timeScale)) return;
      const sincePresentMs = Number.isFinite(lastPresentMs)
        ? Math.max(0, Math.min(DRAWN_CLOCK_STEP_MAX_MS, nowMs - lastPresentMs)) : 0;
      lastPresentMs = nowMs;
      if (drawnClock) {
        if (timeScale > 0) drawnClockIdleMs += sincePresentMs;
        if (drawnClockIdleMs <= DRAWN_CLOCK_GRACE_MS) {
          // The drawing surface times this view. A commit applied since its last present re-reads
          // the same moment from the new history; the clock itself only moves in presentOnClock.
          if (projectProjectilePose) {
            projectileProjectionPending = false;
            projectiles.presentAt(presentedSimTime, leadSimTime, observation.playerId, true);
          } else projectileProjectionPending = true;
          actors.presentAt(presentedSimTime, leadSimTime, observation.playerId);
          return;
        }
        // The surface stopped supplying a clock: carry on from the newest commit without a hold.
        drawnClock = false;
        suspendedSequence = 0;
      }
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
      // Without a drawing surface clock, stay one fixed step behind the source on its wall
      // clock. Only the coast after the latest commit converts elapsed wall time to sim time.
      // Play the first step after a pause over one tick, excluding paused time.
      const phase = resumedSample ? wallAgeMs * timeScale / TICK_MS
        : previousWallMs > 0 && wallSpanMs > 0 ? 1 + (wallAgeMs - delayMs) / wallSpanMs : 1;
      const alpha = Math.max(0, Math.min(1, phase));
      const coast = Math.max(0, Math.min(TICK_SECONDS, wallAgeMs * timeScale / 1000 - TICK_SECONDS));
      const candidate = sourceSimTime - (1 - alpha) * simSpan + coast;
      // The presentation clock is monotonic; there is no independent combat hold.
      presentedSimTime = Math.max(presentedSimTime, candidate);
      leadSimTime = presentedSimTime;
      if (projectProjectilePose) {
        projectileProjectionPending = false;
        projectiles.presentAt(presentedSimTime, leadSimTime, observation.playerId);
      } else projectileProjectionPending = true;
      actors.presentAt(presentedSimTime, leadSimTime, observation.playerId);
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
