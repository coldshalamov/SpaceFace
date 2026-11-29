import { runtimeWorkerUrl } from './runtimeWorkers.js';
import { PICTURE_PROGRESS_INTERVAL_MS, PICTURE_PROTOCOL } from './worker/pictureWorkerHost.js';
import { createPictureWorkerAim } from './pictureWorkerAim.js';
import { clonePictureCanvas } from './windowCanvasParking.js';

const flightProgressTimeoutMs = PICTURE_PROGRESS_INTERVAL_MS * 8;
const wallNowMs = () => performance.timeOrigin + performance.now();

function createWorkerEndpoint(canvas, workerUrl, startWorker) {
  const candidate = clonePictureCanvas(canvas);
  const surface = candidate.transferControlToOffscreen();
  return { candidate, surface, worker: startWorker(workerUrl), transfer: [surface] };
}

/** Prepare a separate surface. The caller retains the current scene and canvas for fallback. */
export async function preparePictureWorkerCandidate({
  canvas, generation, sceneRevision, recipe, quality, viewport, onDeclined, onObservation, onRetiring, onSubmitted,
  signal, packetSource = null, isPresentationActive, onSourceLost,
  timeoutMs = 8_000, workerUrl = runtimeWorkerUrl('flightPicture', import.meta.url),
  startWorker = url => new Worker(url, { type: 'module', name: 'spaceface-picture' }),
  createEndpoint = createWorkerEndpoint,
}) {
  const { port: packetPort, admissionGeneration, lifecycleGeneration, token } = packetSource || {};
  // The source may own the sender after its receiving endpoint is transferred.
  let currentSource = packetSource;
  let sourceToken = token;
  const closedSources = new WeakSet();
  function closeSource(source = currentSource) {
    if (!source || typeof source !== 'object' || closedSources.has(source)) return;
    closedSources.add(source);
    try {
      if (typeof source.close === 'function') source.close();
      else source.port?.close?.();
    } catch { /* The worker and the window fallback still need to retire. */ }
  }

  if (signal?.aborted) {
    closeSource();
    return null;
  }
  if (packetSource && (!packetPort || typeof packetPort.postMessage !== 'function' || typeof packetPort.close !== 'function'
      || !Number.isSafeInteger(admissionGeneration) || admissionGeneration < 1
      || !Number.isSafeInteger(lifecycleGeneration) || lifecycleGeneration < 0)) {
    closeSource();
    onDeclined?.('invalid-packet-source');
    return null;
  }
  let candidate;
  let worker;
  let surface;
  let transfer;
  let serviceFrame;
  let canRenewSource;
  try {
    ({ candidate, surface, worker, transfer, serviceFrame, canRenewSource } = createEndpoint(canvas, workerUrl, startWorker));
  } catch {
    closeSource();
    onDeclined?.('worker-unavailable');
    return null;
  }

  const identity = { protocol: PICTURE_PROTOCOL, generation, sceneRevision };
  let pending = null;
  let retired = false;
  let retiring = null;
  let lastSequence = 0;
  let presented = false;
  let hasPresented = false;
  let sourceLost = false;
  let flight = null;
  let flightTimer = null;
  const aim = packetSource ? createPictureWorkerAim() : null;
  const ownerDocument = canvas.ownerDocument;
  const renewable = canRenewSource === true && typeof onSourceLost === 'function' && !!packetSource;
  const presentationActive = () => isPresentationActive?.() ?? !ownerDocument?.hidden;
  let wasPresentationActive;

  function stopFlightTimer() {
    clearTimeout(flightTimer);
    flightTimer = null;
  }

  function monitorFlight() {
    stopFlightTimer();
    if (!flight?.accepted || flight.timeScale === 0 || !presentationActive()) return;
    const watchedFlight = flight;
    flightTimer = setTimeout(() => {
      if (flight !== watchedFlight || !presentationActive()) return;
      if (renewable) loseSource('picture-flight-stalled', true);
      else close('picture-flight-stalled');
    }, flightProgressTimeoutMs);
  }

  function resetFlightHealth(active) {
    if (flight?.accepted) flight.minSubmittedAt = wallNowMs();
    if (!active) aim?.clear();
    monitorFlight();
  }

  function visibilityChanged() {
    const active = presentationActive();
    if (active === wasPresentationActive) return;
    wasPresentationActive = active;
    resetFlightHealth(active);
  }

  function settle(result) {
    if (!pending) return;
    const { timer, resolve } = pending;
    pending = null;
    clearTimeout(timer);
    resolve(result);
  }

  function suspendSourcePresentation() {
    if (flight) lastSequence = Math.max(lastSequence, flight.sequence);
    flight = null;
    presented = false;
    aim?.clear();
    stopFlightTimer();
    ownerDocument?.removeEventListener('visibilitychange', visibilityChanged);
    settle(null);
  }

  function loseSource(reason, suspendHost = false) {
    if (retired || sourceLost) return;
    if (suspendHost) {
      try {
        worker.postMessage({ ...identity, type: 'set-picture-flight-time-scale', timeScale: 0, suspendPresentation: true });
      } catch {
        close('transfer-failed');
        return;
      }
    }
    sourceLost = true;
    suspendSourcePresentation();
    closeSource();
    onSourceLost(reason);
  }

  function close(reason = null) {
    if (retired) return retiring;
    retired = true;
    presented = false;
    aim?.clear();
    settle(null);
    stopFlightTimer();
    ownerDocument?.removeEventListener('visibilitychange', visibilityChanged);
    worker.removeEventListener('message', receive);
    worker.removeEventListener('error', fail);
    worker.removeEventListener('messageerror', fail);
    signal?.removeEventListener('abort', cancel);
    closeSource();
    if (recipe?.data?.releaseGpuOnRetire) {
      retiring = new Promise(resolve => {
        const finish = (acknowledged) => {
          clearTimeout(timer);
          worker.removeEventListener('message', receiveRetirement);
          worker.terminate();
          resolve(acknowledged);
        };
        const receiveRetirement = ({ data }) => {
          if (data?.type === 'picture-receipt' && data.protocol === identity.protocol
              && data.generation === generation && data.sceneRevision === sceneRevision
              && data.status === 'retired') finish(data.contextReleased === true);
        };
        const timer = setTimeout(() => finish(false), 2_000);
        worker.addEventListener('message', receiveRetirement);
        try { worker.postMessage({ ...identity, type: 'retire-picture' }); }
        catch { finish(false); }
      });
      onRetiring?.(retiring);
    } else worker.terminate();
    if (reason) onDeclined?.(reason);
    return retiring;
  }

  function fail() { close('worker-failed'); }
  function cancel() { close(); }

  function validPacketReceipt(data) {
    const receipt = data.packetReceipt;
    return receipt?.admissionGeneration === admissionGeneration && receipt.lifecycleGeneration === lifecycleGeneration
      && receipt.presentationSequence === data.sequence && Number.isSafeInteger(receipt.sequence) && receipt.sequence > 0
      && Number.isSafeInteger(receipt.epoch) && receipt.epoch > 0 && Number.isFinite(receipt.submittedAtMs);
  }

  function receive({ data }) {
    if (!retired && data?.type === 'native-picture-fixture' && typeof data.stage === 'string') {
      onObservation?.(data);
      return;
    }
    if (data?.protocol !== identity.protocol || data.type !== 'picture-receipt'
        || data.generation !== generation || data.sceneRevision !== sceneRevision) return;
    if (data.status === 'invalidated') return close(data.reason || 'context-lost');
    if (renewable && data.status !== 'prepared' && data.packetSourceToken !== sourceToken) return;
    if (data.status === 'source-lost' && renewable) {
      if (!hasPresented) return close(data.reason || 'packet-source-lost');
      if (pending?.status === 'source-ready') {
        closeSource();
        settle(null);
      } else loseSource(data.reason || 'packet-source-lost');
      return;
    }
    if (pending?.status === 'source-ready') {
      if (data.sequence !== null) return;
      if (data.status === 'declined' || (data.status === 'source-ready'
          && (!Number.isSafeInteger(data.sourceSequence) || data.sourceSequence < 0))) {
        closeSource();
        settle(null);
      } else if (data.status === 'source-ready') {
        lastSequence = Math.max(lastSequence, data.sourceSequence);
        sourceLost = false;
        settle(lastSequence);
      }
      return;
    }
    if (sourceLost) return;
    if (data.status === 'flight-progress' || data.status === 'flight-camera') {
      const revisedViewport = (data.packetReceipt?.viewportRevision ?? 0) > (aim?.receipt?.viewportRevision ?? 0);
      const revisedCamera = (data.packetReceipt?.cameraRevision ?? 0) > (aim?.receipt?.cameraRevision ?? 0);
      if (!flight?.accepted || (flight.timeScale === 0 && !revisedViewport && !revisedCamera) || !presentationActive()
          || !Number.isSafeInteger(data.sequence) || data.sequence <= flight.sequence || !validPacketReceipt(data)) return;
      const { submittedAtMs } = data.packetReceipt;
      if (submittedAtMs < flight.minSubmittedAt || wallNowMs() - submittedAtMs >= flightProgressTimeoutMs) return;
      flight.sequence = data.sequence;
      lastSequence = Math.max(lastSequence, data.sequence);
      flight.minSubmittedAt = submittedAtMs;
      if (aim.accept(data.packetReceipt)) onSubmitted?.(data.packetReceipt);
      // Pointer projection follows each accepted frame. Only the periodic liveness
      // beat resets the health timer so a camera callback doesn't churn timers.
      if (data.status === 'flight-progress') monitorFlight();
      return;
    }
    if (!pending || data.sequence !== pending.sequence) return;
    if ((data.status === 'waiting-for-packet' || data.status === 'waiting-for-assets')
        && packetSource && pending.status === 'submitted') {
      settle(null);
      return;
    }
    if (data.status === 'declined') return close(data.reason || 'picture-declined');
    if (data.status !== pending.status) return;
    if (data.status === 'submitted') {
      if (packetSource && !validPacketReceipt(data)) return close('invalid-packet-receipt');
      if (packetSource && aim.accept(data.packetReceipt)) onSubmitted?.(data.packetReceipt);
      if (flight) {
        flight.accepted = true;
        flight.minSubmittedAt = data.packetReceipt.submittedAtMs;
        wasPresentationActive = presentationActive();
        ownerDocument?.addEventListener('visibilitychange', visibilityChanged);
        monitorFlight();
      }
      presented = true;
      hasPresented = true;
    }
    settle(data);
  }

  function request(message, status, transfer = []) {
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (status === 'source-ready') {
          closeSource();
          settle(null);
        } else close('picture-timeout');
      }, timeoutMs);
      pending = { sequence: message.sequence ?? null, status, timer, resolve };
      try { worker.postMessage({ ...identity, ...message }, transfer); }
      catch {
        if (status === 'source-ready') {
          closeSource();
          settle(null);
        } else close('transfer-failed');
      }
    });
  }

  function renewSource(source) {
    if (source === currentSource || (source?.port && source.port === currentSource?.port)) {
      return Promise.resolve(null);
    }
    if (retired || pending?.status === 'source-ready' || !hasPresented
        || !source?.port || typeof source.port.postMessage !== 'function' || typeof source.port.close !== 'function'
        || source.admissionGeneration !== admissionGeneration || source.lifecycleGeneration !== lifecycleGeneration
        || !Number.isSafeInteger(source.token) || source.token <= 0 || !(source.token > sourceToken)) {
      closeSource(source);
      return Promise.resolve(null);
    }
    sourceLost = true;
    suspendSourcePresentation();
    closeSource();
    currentSource = source;
    sourceToken = source.token;
    return request({ type: 'renew-picture-source', packetPort: source.port, packetSourceToken: sourceToken,
      admissionGeneration, lifecycleGeneration }, 'source-ready');
  }

  worker.addEventListener('message', receive);
  worker.addEventListener('error', fail);
  worker.addEventListener('messageerror', fail);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) {
    close();
    return null;
  }
  const prepare = { type: 'prepare-picture', surface, recipe, quality, viewport };
  if (packetSource) {
    prepare.packetPort = packetPort;
    prepare.admissionGeneration = admissionGeneration;
    prepare.lifecycleGeneration = lifecycleGeneration;
    if (token != null) prepare.packetSourceToken = token;
    transfer?.push(packetPort);
  }
  const prepared = await request(prepare, 'prepared', transfer ?? []);
  if (!prepared || retired) return null;

  return {
    ...(serviceFrame ? { serviceFrame: () => !retired && serviceFrame() } : null),
    ...(renewable ? { renewSource } : null),
    get readyCanvas() { return presented && !retired ? candidate : null; },
    get stagedPicture() { return presented && !retired ? aim?.receipt ?? null : null; },
    get aimedPicture() { return presented && candidate.isConnected ? aim?.receipt ?? null : null; },
    projectAim(ndc, out) { return presented && candidate.isConnected ? aim?.project(ndc, out) ?? null : null; },
    worldToScreen(world, out) {
      if (!presented || !candidate.isConnected || !aim?.receipt) return null;
      return aim.worldToScreen(world, candidate.getBoundingClientRect(), out);
    },
    screenToWorldDirection(axes, out) {
      return presented && candidate.isConnected ? aim?.screenToWorldDirection(axes, out) ?? null : null;
    },
    draw(sequence, snapshot) {
      if (retired || sourceLost || pending || flight || !Number.isSafeInteger(sequence) || sequence <= lastSequence) {
        return Promise.resolve(null);
      }
      lastSequence = sequence;
      return request(packetSource ? { type: 'draw-picture', sequence, timeScale: snapshot?.timeScale ?? 1,
        ...(renewable ? { packetSourceToken: sourceToken } : null) }
        : { type: 'draw-picture', sequence, snapshot }, 'submitted');
    },
    startFlight({ timeScale = 1, coverageTimeoutMs = 2_000 } = {}) {
      if (retired || pending || flight || !packetSource || !presented) return Promise.resolve(null);
      const sequence = ++lastSequence;
      flight = { accepted: false, sequence, timeScale, minSubmittedAt: 0 };
      return request({ type: 'start-picture-flight', sequence, timeScale, coverageTimeoutMs,
        ...(renewable ? { packetSourceToken: sourceToken } : null) }, 'submitted');
    },
    resize(viewport, viewportRevision) {
      if (retired || !(presented || (renewable && hasPresented)) || !Number.isSafeInteger(viewportRevision) || viewportRevision < 1) return false;
      try {
        worker.postMessage({ ...identity, type: 'resize-picture', viewport, viewportRevision });
        return true;
      } catch {
        close('resize-transfer-failed');
        return false;
      }
    },
    setCameraControls(cameraControls, cameraRevision) {
      if (retired || !packetSource || !Number.isSafeInteger(cameraRevision) || cameraRevision < 1) return false;
      try {
        worker.postMessage({ ...identity, type: 'set-picture-camera', cameraControls, cameraRevision,
          admissionGeneration, lifecycleGeneration });
        return true;
      } catch {
        close('camera-transfer-failed');
        return false;
      }
    },
    setFlightTimeScale(timeScale, suspendPresentation = false) {
      if (retired || !flight || !Number.isFinite(timeScale) || timeScale < 0
          || typeof suspendPresentation !== 'boolean' || (suspendPresentation && timeScale !== 0)) return false;
      try {
        worker.postMessage({ ...identity, type: 'set-picture-flight-time-scale', timeScale,
          ...(suspendPresentation ? { suspendPresentation: true } : null) });
        const wasPaused = flight.timeScale === 0;
        flight.timeScale = timeScale;
        if (wasPaused !== (timeScale === 0)) resetFlightHealth(presentationActive());
        return true;
      } catch {
        close('transfer-failed');
        return false;
      }
    },
    close,
  };
}
