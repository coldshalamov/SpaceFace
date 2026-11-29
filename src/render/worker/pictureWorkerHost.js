import { createPicturePacketIngress } from './picturePacketIngress.js';
import { PICTURE_ASSETS_PENDING } from './pictureSubmission.js';

export const PICTURE_PROTOCOL = 1;
export const PICTURE_PROGRESS_INTERVAL_MS = 250;

const positiveInteger = value => Number.isSafeInteger(value) && value > 0;
const generationNumber = value => Number.isSafeInteger(value) && value >= 0;
const validTimeScale = value => Number.isFinite(value) && value >= 0;
const maxCoverageTimeoutMs = 30_000;
const renewableSourceFailures = new Set([
  'packet-port-failed', 'packet-source-retired', 'packet-source-detached',
  'packet-source-message-error', 'packet-source-post-failed', 'packet-coverage-stalled',
]);

function flightMark(name, tick) {
  performance.mark(name, tick === undefined ? undefined : { detail: { tick } });
  performance.clearMarks(name);
}

function preparedSceneIdentity(message) {
  return Object.freeze({
    generation: message.generation,
    sceneRevision: message.sceneRevision,
  });
}

function validViewport(viewport) {
  return positiveInteger(viewport?.width) && positiveInteger(viewport.height)
    && Number.isFinite(viewport.pixelRatio) && viewport.pixelRatio > 0
    && positiveInteger(Math.floor(viewport.width * viewport.pixelRatio))
    && positiveInteger(Math.floor(viewport.height * viewport.pixelRatio));
}

function validCameraControls(controls) {
  const field = controls?.fieldBuild;
  return Number.isFinite(controls?.zoom) && controls.zoom > 0
    && Number.isFinite(controls?.fov) && controls.fov > 0
    && typeof field?.active === 'boolean'
    && Number.isFinite(field.panX) && Number.isFinite(field.panZ)
    && Number.isFinite(field.zoomMult) && field.zoomMult > 0;
}

function submittedLine(snapshot, packetReceipt, player) {
  if (snapshot.line?.managed !== true) return null;
  const { acquisition, actors, line: { tether } } = snapshot;
  const { epoch, admissionGeneration, coverageTick } = packetReceipt;
  const selected = acquisition?.selected;
  const target = actors.byId.get(selected?.targetId);
  let acquired = null;
  if (acquisition?.worldEpoch === epoch && acquisition.admissionGeneration === admissionGeneration
    && acquisition.sourceId === player.id && acquisition.sourceGeneration === player.occupantGeneration
    && acquisition.publishedTick <= coverageTick && target?.alive === true && target.worldEpoch === epoch
    && target.occupantGeneration === selected.occupantGeneration) {
    acquired = {
      id: acquisition.id, publishedTick: acquisition.publishedTick, publishedAt: acquisition.publishedAt,
      validUntil: acquisition.validUntil, sourceId: player.id, sourceGeneration: player.occupantGeneration,
      worldEpoch: epoch, admissionGeneration,
      selected: {
        targetId: selected.targetId, occupantGeneration: selected.occupantGeneration, status: selected.status,
        targetType: selected.targetType, targetLabel: selected.targetLabel, reason: selected.reason ?? null,
        defId: selected.defId ?? null,
      },
    };
  }
  let attachment = null;
  const tetherSource = actors.byId.get(tether?.sourceId);
  const tetherTarget = actors.byId.get(tether?.targetId);
  if (tether?.active === true && tether.worldEpoch === epoch
    && (tether.remote === true || (tether.sourceId === player.id && tether.sourceGeneration === player.occupantGeneration))
    && (!tetherSource || (tetherSource.alive === true && tetherSource.worldEpoch === epoch
      && tetherSource.occupantGeneration === tether.sourceGeneration))
    && (!tetherTarget || (tetherTarget.alive === true && tetherTarget.worldEpoch === epoch
      && tetherTarget.occupantGeneration === tether.targetGeneration))) {
    const { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration, worldEpoch, remote } = tether;
    attachment = { attachmentId, sourceId, sourceGeneration, targetId, targetGeneration, worldEpoch, remote };
  }
  return { acquisition: acquired, attachment };
}

function withSubmittedCamera(pipeline, snapshot, packetReceipt) {
  const player = snapshot.actors.byId.get(packetReceipt.playerId);
  if (player?.isPlayer !== true || player.worldEpoch !== packetReceipt.epoch
    || !positiveInteger(player.occupantGeneration) || !generationNumber(player.birthTick)) return packetReceipt;
  const frame = pipeline.readSubmittedCameraFrame?.(packetReceipt.presentationSequence);
  if (!frame) return packetReceipt;
  const adventure = snapshot.adventureScene;
  return {
    ...packetReceipt,
    cameraFrame: { ...frame, playerGeneration: player.occupantGeneration, playerBirthTick: player.birthTick,
      ...(adventure ? { playerId: player.id, sectorId: adventure.sectorId, enterSerial: adventure.enterSerial } : null) },
    lineFrame: pipeline.supportsSubmittedLine === true ? submittedLine(snapshot, packetReceipt, player) : null,
  };
}

function changedPausedCamera(previous, current) {
  if (!current) return false;
  if (!previous) return true;
  for (const name in current) {
    const before = previous[name];
    const after = current[name];
    if (before === after) continue;
    if (!Number.isFinite(before) || !Number.isFinite(after) || Math.abs(before - after) > 1e-6) return true;
  }
  return false;
}

function submittedPacket(session, snapshot, packetReceipt) {
  const { pipeline, viewportRevision } = session;
  return withSubmittedCamera(pipeline, snapshot, viewportRevision > 0
    || session.cameraRevision > 0
    ? { ...packetReceipt, viewportRevision, cameraRevision: session.cameraRevision } : packetReceipt);
}

function applyPendingViewport(session) {
  const pending = session.pendingViewport;
  if (!pending) return true;
  try {
    if (session.pipeline.resize?.(pending.viewport) === true && !session.signal.aborted) {
      session.stagedViewportRevision = pending.viewportRevision;
      session.pendingViewport = null;
      return true;
    }
  } catch { /* An incomplete viewport cannot own the visible surface. */ }
  session.invalidate('viewport-resize-failed');
  return false;
}

function confirmViewport(session) {
  if (session.stagedViewportRevision == null) return;
  session.viewportRevision = session.stagedViewportRevision;
  session.stagedViewportRevision = null;
}

// One generation owns its transfer, prepared scene and surface. No queued snapshots
// cross a loading, context loss, or replacement boundary.
export function createPictureWorkerHost({
  prepare,
  post,
  requestFrame = globalThis.requestAnimationFrame?.bind(globalThis),
  cancelFrame = globalThis.cancelAnimationFrame?.bind(globalThis),
  now = () => performance.now(),
  allowSourceRenewal = false,
}) {
  let active = null;
  let latestGeneration = 0;

  function receipt(message, status, reason, packetReceipt, contextReleased, source) {
    post({
      protocol: PICTURE_PROTOCOL,
      type: 'picture-receipt',
      ...preparedSceneIdentity(message),
      sequence: message.sequence ?? null,
      status,
      ...(reason ? { reason } : {}),
      ...(packetReceipt ? { packetReceipt } : {}),
      ...(typeof contextReleased === 'boolean' ? { contextReleased } : {}),
      ...(allowSourceRenewal && positiveInteger(message.packetSourceToken)
        ? { packetSourceToken: message.packetSourceToken } : null),
      ...source,
    });
  }

  function disposePipeline(pipeline) {
    try { pipeline?.dispose(); }
    catch { /* A failure to release a retired surface must not suppress the fallback receipt. */ }
  }

  function dropIngress(session) {
    const frame = session.flight?.frame;
    session.flight = null;
    if (frame != null) cancelFrame(frame);
    const ingress = session.ingress;
    session.ingress = null;
    session.packetPort = null;
    session.stagedPacket = null;
    try { ingress?.dispose(); }
    catch { /* An old packet port cannot outlive its binding. */ }
  }

  function retire(session) {
    if (!session || session.signal.aborted) return session?.contextRelease;
    dropIngress(session);
    session.controller.abort();
    const pipeline = session.pipeline;
    session.pipeline = null;
    disposePipeline(pipeline);
    return session.contextRelease;
  }

  function canRenew(session) {
    return allowSourceRenewal && session?.signal.aborted === false && session.hasSubmittedPacket
      && session.pipeline?.isUsable?.() === true;
  }

  function createIngress(session, packetPort, sourceToken) {
    const ingress = createPicturePacketIngress(
      packetPort, session.admissionGeneration, session.lifecycleGeneration,
      reason => { if (session.ingress === ingress) session.sourceFailed(reason); },
      sourceToken, session.observeOpening,
    );
    return ingress;
  }

  function bindIngress(session, packetPort, sourceToken, ingress) {
    session.sourceToken = sourceToken;
    session.packetPort = packetPort;
    session.ingress = ingress;
  }

  function renew(message) {
    const { packetPort, packetSourceToken, admissionGeneration, lifecycleGeneration } = message;
    const reply = { ...message, sequence: null };
    const source = { packetSourceToken };
    const session = active;
    if (packetPort === session?.packetPort || session?.generation !== message.generation || session.sceneRevision !== message.sceneRevision
      || !canRenew(session) || !positiveInteger(packetSourceToken) || packetSourceToken <= (session.sourceToken ?? 0)
      || session.admissionGeneration !== admissionGeneration || session.lifecycleGeneration !== lifecycleGeneration
      || typeof packetPort?.postMessage !== 'function' || typeof packetPort.close !== 'function') {
      if (packetPort !== session?.packetPort) packetPort?.close?.();
      return receipt(reply, 'declined', 'invalid-source-renewal', null, null, source);
    }
    let incoming;
    try { incoming = createIngress(session, packetPort, packetSourceToken); }
    catch {
      packetPort.close();
      return receipt(reply, 'declined', 'invalid-packet-source', null, null, source);
    }
    dropIngress(session);
    bindIngress(session, packetPort, packetSourceToken, incoming);
    session.renewedSource = true;
    return receipt(reply, 'source-ready', null, null, null, { ...source, sourceSequence: session.sequence });
  }

  async function start(message) {
    const { packetPort, admissionGeneration, lifecycleGeneration } = message;
    if (message.generation <= latestGeneration) {
      packetPort?.close?.();
      return receipt(message, 'declined', 'stale-generation');
    }
    latestGeneration = message.generation;
    retire(active);
    const controller = new AbortController();
    const identity = preparedSceneIdentity(message);
    const session = {
      ...identity, controller, signal: controller.signal, pipeline: null, ingress: null,
      sequence: 0, stagedPacket: null, flight: null,
      viewportRevision: 0, stagedViewportRevision: null, pendingViewport: null,
      admissionGeneration, lifecycleGeneration, cameraRevision: 0, cameraControls: null,
      traceTimeline: message.recipe?.data?.traceTimeline === true,
      hasSubmittedPacket: false,
    };
    active = session;
    const isCurrent = () => active === session && !session.signal.aborted;
    const invalidate = reason => {
      if (!isCurrent()) return;
      retire(session);
      receipt({ ...identity, packetSourceToken: session.sourceToken }, 'invalidated', reason);
    };
    session.invalidate = invalidate;
    session.sourceFailed = reason => {
      if (!isCurrent()) return;
      if (!renewableSourceFailures.has(reason) || !canRenew(session)) return invalidate(reason);
      dropIngress(session);
      receipt({ ...identity, packetSourceToken: session.sourceToken }, 'source-lost', reason);
    };
    try {
      if (packetPort != null) {
        if (typeof packetPort.postMessage !== 'function' || typeof packetPort.close !== 'function'
          || !generationNumber(admissionGeneration) || !generationNumber(lifecycleGeneration)) {
          packetPort.close?.();
          retire(session);
          return receipt(message, 'declined', 'invalid-packet-source');
        }
        if (message.recipe?.data?.observeFailure === true) {
          session.observeOpening = details => {
            try { post({ type: 'native-picture-fixture', stage: 'picture-opening-port', details }); }
            catch (_) { /* Opening diagnostics cannot invalidate a packet. */ }
          };
        }
        const sourceToken = message.packetSourceToken;
        bindIngress(session, packetPort, sourceToken, createIngress(session, packetPort, sourceToken));
      }
      const pipeline = await prepare({
        identity,
        surface: message.surface,
        recipe: message.recipe,
        quality: message.quality,
        viewport: message.viewport,
        waitForWavePlan: session.ingress?.waitForWavePlan,
        waitForAdventureScene: session.ingress?.waitForAdventureScene,
        signal: session.signal,
        invalidate,
        postObservation(stage, details) {
          if (!isCurrent()) return;
          try { post({ type: 'native-picture-fixture', stage, details }); }
          catch (_) { /* Diagnostics must not invalidate an otherwise usable picture. */ }
        },
        observeContextRelease: completion => { session.contextRelease = completion; },
      });
      if (!isCurrent()) {
        disposePipeline(pipeline);
        return receipt(message, 'declined', 'superseded');
      }
      if (!pipeline) {
        retire(session);
        return receipt(message, 'declined', 'unsupported-scene');
      }
      session.pipeline = pipeline;
      receipt(message, 'prepared');
    } catch {
      if (isCurrent()) retire(session);
      receipt(message, 'declined', 'preparation-failed');
    }
  }

  function submit(message) {
    const session = active;
    if (session?.generation !== message.generation || session.sceneRevision !== message.sceneRevision) {
      return receipt(message, 'declined', 'stale-scene');
    }
    if (allowSourceRenewal && message.packetSourceToken != null && message.packetSourceToken !== session.sourceToken) {
      return receipt(message, 'declined', 'stale-packet-source');
    }
    if (allowSourceRenewal) message = { ...message, packetSourceToken: session.sourceToken };
    if (!session.pipeline) return receipt(message, 'declined', 'not-prepared');
    if (session.hasSubmittedPacket && !session.ingress) return receipt(message, 'waiting-for-packet');
    if (session.flight) return receipt(message, 'declined', 'flight-running');
    if (!positiveInteger(message.sequence) || message.sequence <= session.sequence) {
      return receipt(message, 'declined', 'stale-snapshot');
    }
    session.sequence = message.sequence;
    try {
      const { ingress } = session;
      const timeScale = message.timeScale ?? 1;
      if (ingress && !validTimeScale(timeScale)) {
        retire(session);
        return receipt(message, 'declined', 'invalid-time-scale');
      }
      const snapshot = ingress ? ingress.select(message.sequence, timeScale) : message.snapshot;
      if (session.ingress !== ingress || session.signal.aborted) return;
      if (ingress && !snapshot) return receipt(message, 'waiting-for-packet');
      if (session.renewedSource && snapshot.observation.epoch !== session.submittedEpoch) {
        return session.invalidate('packet-source-epoch-changed');
      }
      if (!applyPendingViewport(session)) return;
      const result = session.pipeline.submit(snapshot, message.sequence, session.cameraControls);
      if (session.signal.aborted) return receipt(message, 'declined', 'invalidated');
      if (result === PICTURE_ASSETS_PENDING && ingress && !session.stagedPacket) {
        return receipt(message, 'waiting-for-assets');
      }
      if (result === true) {
        const packetReceipt = ingress?.confirm();
        if (packetReceipt) {
          session.stagedPacket = packetReceipt;
          session.hasSubmittedPacket = true;
          session.submittedEpoch = packetReceipt.epoch;
        }
        if (!ingress || packetReceipt) {
          confirmViewport(session);
          return receipt(message, 'submitted', null, packetReceipt && submittedPacket(session, snapshot, packetReceipt));
        }
      }
      retire(session);
      const reason = session.renewedSource && result === true ? 'renewed-source-receipt-refused' : 'incomplete-picture';
      return receipt(message, 'declined', reason);
    } catch {
      retire(session);
      return receipt(message, 'declined', 'submission-failed');
    }
  }

  function startFlight(session, message) {
    if (allowSourceRenewal && message.packetSourceToken != null && message.packetSourceToken !== session.sourceToken) {
      return receipt(message, 'declined', 'stale-packet-source');
    }
    if (allowSourceRenewal) message = { ...message, packetSourceToken: session.sourceToken };
    if (!session.stagedPacket || !session.pipeline || session.flight
        || !positiveInteger(message.sequence) || message.sequence <= session.sequence) {
      return receipt(message, 'declined', 'flight-not-staged');
    }
    if (!requestFrame || !cancelFrame) return session.invalidate('flight-scheduler-unavailable');
    const { timeScale, coverageTimeoutMs } = message;
    if (!validTimeScale(timeScale) || !positiveInteger(coverageTimeoutMs) || coverageTimeoutMs > maxCoverageTimeoutMs) {
      return session.invalidate('invalid-flight-settings');
    }
    const flight = {
      timeScale, coverageTimeoutMs, lastProgressAt: now(), frame: null,
      presentationSuspended: false,
      coverageTick: session.stagedPacket.coverageTick, first: true, lastReceiptAt: -Infinity,
      lastReceiptViewportRevision: 0, lastReceiptCameraRevision: 0,
    };
    session.flight = flight;
    session.sequence = message.sequence;

    function scheduleFrame() {
      if (session.flight !== flight || session.signal.aborted || flight.presentationSuspended || flight.frame != null) return;
      const frame = requestFrame(() => {
        // Disown a callback cancelled during suspension even if it was already queued.
        if (flight.frame !== frame) return;
        flight.frame = null;
        drawFrame();
      });
      flight.frame = frame;
    }

    flight.setTimeScale = (nextScale, suspendPresentation) => {
      const wasSuspended = flight.presentationSuspended;
      flight.presentationSuspended = suspendPresentation;
      if (flight.timeScale === 0 && !suspendPresentation) flight.lastProgressAt = now();
      flight.timeScale = nextScale;
      if (nextScale > 0 || (wasSuspended && !suspendPresentation)) flight.lastPausedSequence = null;
      if (suspendPresentation) {
        const frame = flight.frame;
        flight.frame = null;
        if (frame != null) cancelFrame(frame);
      } else if (wasSuspended) {
        flight.assetsPendingAt = null;
        scheduleFrame();
      }
    };

    function drawFrame() {
      if (session.flight !== flight || session.signal.aborted || flight.presentationSuspended) return;
      try {
        const { ingress } = session;
        if (session.traceTimeline) flightMark('sf.picture.ingress.begin');
        const snapshot = ingress.select(session.sequence, flight.timeScale);
        if (session.flight !== flight || session.signal.aborted) return;
        const clock = now();
        const observation = snapshot?.observation;
        if (observation && session.renewedSource && observation.epoch !== session.submittedEpoch) {
          return session.invalidate('packet-source-epoch-changed');
        }
        if (session.traceTimeline) flightMark('sf.picture.ingress.end', observation?.coverageTick);
        if (observation && observation.coverageTick > flight.coverageTick) {
          flight.coverageTick = observation.coverageTick;
          flight.lastProgressAt = clock;
        }
        if (flight.timeScale > 0 && clock - flight.lastProgressAt >= flight.coverageTimeoutMs) {
          return session.sourceFailed('packet-coverage-stalled');
        }
        if (snapshot) {
          // An ordinary pause can publish the same picture repeatedly. Exact
          // changes to packet, camera and viewport still get a new draw.
          if (flight.timeScale === 0 && Number.isSafeInteger(observation.sequence)
              && flight.lastPausedSequence === observation.sequence && flight.lastPausedEpoch === observation.epoch
              && session.cameraRevision === flight.lastReceiptCameraRevision && !session.pendingViewport) {
            scheduleFrame();
            return;
          }
          if (!applyPendingViewport(session)) return;
          const submitted = session.pipeline.submit(snapshot, session.sequence, session.cameraControls);
          if (session.flight !== flight || session.signal.aborted) return;
          if (submitted === PICTURE_ASSETS_PENDING) {
            const startedWaiting = flight.assetsPendingAt == null;
            if (startedWaiting) flight.assetsPendingAt = clock;
            const assetsStalled = clock - flight.assetsPendingAt >= flight.coverageTimeoutMs;
            if (startedWaiting || assetsStalled) {
              try { session.pipeline.reportPendingAssets?.(snapshot, assetsStalled); }
              catch { /* Diagnostics cannot block recovery. */ }
            }
            if (assetsStalled) return session.invalidate('picture-assets-stalled');
            // Keep the last submitted mapping while a new required root is
            // prepared. An incomplete selection produces no picture receipt.
            scheduleFrame();
            return;
          }
          flight.assetsPendingAt = null;
          const packetReceipt = submitted === true && ingress.confirm();
          if (!packetReceipt) return session.invalidate('incomplete-picture');
          session.submittedEpoch = packetReceipt.epoch;
          confirmViewport(session);
          const completedAt = now();
          if (session.traceTimeline) flightMark('sf.picture.submit', packetReceipt.coverageTick);
          const cameraReceipt = submittedPacket(session, snapshot, packetReceipt);
          if (flight.first) {
            flight.first = false;
            flight.lastReceiptAt = completedAt;
            flight.lastCameraFrame = cameraReceipt.cameraFrame;
            receipt(message, 'submitted', null, cameraReceipt);
          } else if (flight.timeScale > 0 || session.viewportRevision > flight.lastReceiptViewportRevision
              || session.cameraRevision > flight.lastReceiptCameraRevision
              || changedPausedCamera(flight.lastCameraFrame, cameraReceipt.cameraFrame)) {
            const beat = flight.timeScale > 0 && completedAt - flight.lastReceiptAt >= PICTURE_PROGRESS_INTERVAL_MS;
            if (beat) flight.lastReceiptAt = completedAt;
            if (beat || cameraReceipt.cameraFrame || session.viewportRevision > flight.lastReceiptViewportRevision
                || session.cameraRevision > flight.lastReceiptCameraRevision) {
              flight.lastCameraFrame = cameraReceipt.cameraFrame;
              receipt({ ...message, sequence: session.sequence },
                beat ? 'flight-progress' : 'flight-camera', null, cameraReceipt);
            }
          }
          flight.lastReceiptViewportRevision = session.viewportRevision;
          flight.lastReceiptCameraRevision = session.cameraRevision;
          flight.lastPausedSequence = flight.timeScale === 0 ? observation.sequence : null;
          flight.lastPausedEpoch = flight.timeScale === 0 ? observation.epoch : null;
          if (session.flight !== flight || session.signal.aborted) return;
          session.sequence += 1;
        }
        scheduleFrame();
      } catch {
        session.invalidate('flight-submission-failed');
      }
    }

    try { scheduleFrame(); }
    catch { session.invalidate('flight-scheduler-unavailable'); }
  }

  return function receive(message) {
    if (!message || message.protocol !== PICTURE_PROTOCOL ||
        !positiveInteger(message.generation) || !positiveInteger(message.sceneRevision)) {
      if (message?.type === 'renew-picture-source' && message.packetPort !== active?.packetPort) message.packetPort?.close?.();
      return;
    }
    switch (message.type) {
      case 'prepare-picture': return start(message);
      case 'draw-picture': return submit(message);
      case 'renew-picture-source': return renew(message);
    }
    if (active?.generation !== message.generation || active.sceneRevision !== message.sceneRevision) return;
    switch (message.type) {
      case 'set-picture-camera': {
        const { cameraRevision, cameraControls, admissionGeneration, lifecycleGeneration } = message;
        if (active.signal.aborted || !active.ingress || admissionGeneration !== active.admissionGeneration
          || lifecycleGeneration !== active.lifecycleGeneration || !positiveInteger(cameraRevision)
          || cameraRevision <= active.cameraRevision || !validCameraControls(cameraControls)) return;
        active.cameraRevision = cameraRevision;
        active.cameraControls = cameraControls;
        return;
      }
      case 'resize-picture': {
        const { viewportRevision, viewport } = message;
        const latestRevision = active.pendingViewport?.viewportRevision
          ?? active.stagedViewportRevision ?? active.viewportRevision;
        if (active.signal.aborted || !positiveInteger(viewportRevision) || viewportRevision <= latestRevision
          || !validViewport(viewport)) return;
        active.pendingViewport = { viewportRevision, viewport };
        return;
      }
      case 'start-picture-flight': return startFlight(active, message);
      case 'set-picture-flight-time-scale': {
        const flight = active.flight;
        if (!flight) return;
        const { timeScale, suspendPresentation = false } = message;
        if (!validTimeScale(timeScale) || typeof suspendPresentation !== 'boolean'
            || (suspendPresentation && timeScale !== 0)) return active.invalidate('invalid-time-scale');
        try { flight.setTimeScale(timeScale, suspendPresentation); }
        catch { return active.invalidate('flight-scheduler-unavailable'); }
        return;
      }
      case 'retire-picture': {
        if (allowSourceRenewal) message = { ...message, packetSourceToken: active.sourceToken };
        const completion = retire(active);
        return completion
          ? completion.then(released => receipt(message, 'retired', null, null, released === true))
          : receipt(message, 'retired');
      }
    }
  };
}
