import { Vector2 } from 'three';
import { FOUNDRY_ARENA_ID } from '../data/survivalArenas.js';
import { shouldFreezeFlightSubmit } from '../core/presentationFreeze.js';
import { prepareWorldHoldPicture, submitWorldHoldPicture, worldHoldPlateVisible } from '../ui/focusPausePlate.js';
import { preparePictureWorkerCandidate } from './pictureWorkerCandidate.js';
import { ADVENTURE_FLIGHT_PICTURE_RECIPE, FOUNDRY_FLIGHT_PICTURE_RECIPE } from './runtimeWorkers.js';

const stagingBudgetMs = 60_000;
const maxReceiptAgeMs = 500;
const sectorEnterWaitMs = 2000;
const windowPacketHandbackBudgetMs = 30_000;
const workerPictureLossReasons = new Set(['context-lost', 'worker-picture-stale', 'worker-failed', 'picture-flight-stalled']);
const wallNow = () => performance.timeOrigin + performance.now();

function scheduleAfterWindowPaint(callback) {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(callback, 0));
  else setTimeout(callback, 0);
}

function waitForCanvasDetachment(canvas) {
  const document = canvas.ownerDocument;
  const view = document?.defaultView;
  if (document?.visibilityState === 'hidden' || typeof view?.requestAnimationFrame !== 'function') return;
  return new Promise(resolve => {
    let afterFrame;
    const finish = () => {
      clearTimeout(fallback);
      clearTimeout(afterFrame);
      view.cancelAnimationFrame?.(frame);
      resolve();
    };
    // An occluded or offscreen surface may stop receiving animation frames.
    const fallback = setTimeout(finish, 48);
    const frame = view.requestAnimationFrame(() => { afterFrame = setTimeout(finish, 0); });
  });
}

/** Stages the alternate presenter on the actual flight route for controlled comparisons. */
export function createOrdinaryFlightPicture({ state, bus, render, simulationRunner, modelTruthCensusUrl,
  isPresentationActive,
  releaseControls = () => {}, setRecoveryHold = () => {}, prepare = preparePictureWorkerCandidate, now = wallNow,
  setArrivalTimeHold = () => {}, onRecoveryFailure = () => {}, allowLateStage = true, adventureOpening = false,
  afterWindowPaint = scheduleAfterWindowPaint, hostKind = 'worker', prepareWindowHandback,
  driveFlightFromWindowFrame = false }) {
  let generation = 0;
  let attempt = null;
  let active = null;
  let recovery = null;
  let arrival = null;
  let closed = false;
  let windowReceipt = null;
  let lifecycleGeneration;
  const logicalSize = new Vector2();

  function observeStatus(renderState, update) {
    if (typeof renderState.observeWorkerPictureStatus === 'function') {
      try {
        renderState.observeWorkerPictureStatus({
          ...update, tick: state.tick, phase: state.run?.phase,
          observation: renderState.workerPictureObservation ?? null,
          stockRejection: renderState.workerPictureStockRejection ?? null,
          lastRequiredDrawFailure: renderState.workerPictureRequiredDrawFailure ?? null,
          stall: renderState.workerPictureStall ?? null,
          openingAuthority: renderState.workerPictureOpeningAuthority ?? null,
          openingPort: renderState.workerPictureOpeningPort ?? null,
          rigidBatchCoverage: renderState.workerPictureRigidBatch ?? null,
        });
      } catch (_) { /* The diagnostic consumer is advisory. */ }
    }
  }

  function setStatus(status, reason = null) {
    const renderState = state.render;
    if (!renderState) return;
    const update = { status, reason };
    renderState.workerPictureStatus = update;
    observeStatus(renderState, update);
  }

  async function detachReturningCanvas(returning) {
    const { canvas } = returning;
    if (!canvas.parentNode || returning.detachedCanvasAnchor) return;
    const anchor = canvas.ownerDocument.createElement('span');
    anchor.hidden = true;
    canvas.replaceWith(anchor);
    canvas.removeAttribute('id');
    returning.detachedCanvasAnchor = anchor;
    await waitForCanvasDetachment(anchor);
  }

  function ensureWindowGpu(job) {
    if (!job.parking) return Promise.resolve(true);
    job.restoring ??= job.parking.then(async parked => {
      if (parked && !closed) {
        await job.workerRetired;
        const returning = recovery?.job === job && job.cold ? recovery : null;
        if (!closed && returning) await detachReturningCanvas(returning);
        if (!closed) {
          job.gpuHandoff.windowRebuildStartedAtMs = wallNow();
          try {
            const resumed = await job.scope.render.resumeWindowGpu() === true;
            job.gpuHandoff.windowRebuildSucceeded = resumed;
            return resumed;
          }
          finally { job.gpuHandoff.windowRebuildSettledAtMs = wallNow(); }
        }
      }
      return true;
    }).catch(() => false);
    return job.restoring;
  }

  function retireJob(job) {
    if (!job || job.retired) return;
    job.retired = true;
    job.abort.abort();
    job.owner?.close();
    job.source.close();
  }

  function discard(reason, renewNativeSource = false) {
    const job = attempt;
    if (!job || job.retired) return;
    if (recovery?.job === job && recovery.packetRecovery) {
      retireJob(job);
      return;
    }
    const retainNative = renewNativeSource && active?.job === job && job.cold
      && job.hostKind === 'window-packet' && typeof job.owner?.renewSource === 'function';
    if (active?.job === job) {
      recovery = active;
      active = null;
      delete job.scope.render.workerPicture;
      job.scope.render.workerPictureRecovering = true;
      releaseControls(reason);
      setRecoveryHold(true);
      prepareWorldHoldPicture(true);
    }
    if (!retainNative) retireJob(job);
    if (recovery?.job === job && job.cold) {
      delete job.scope.render.workerOpeningPaints;
      const returning = recovery;
      const replacePacketHost = prepareWindowHandback && job.hostKind === 'worker' && workerPictureLossReasons.has(reason);
      void (async () => {
        if (replacePacketHost || retainNative) {
          returning.packetRecovery = recoverPacketWindow(returning, retainNative);
          if (await returning.packetRecovery) return;
          if (retainNative) retireJob(job);
        }
        if (recovery !== returning || closed) return;
        setStatus('recovering', reason);
        const restored = await ensureWindowGpu(job);
        if (recovery !== returning || closed) return;
        if (!restored) {
          onRecoveryFailure('The window graphics context could not be restored.');
          return;
        }
        returning.ready = true;
        if (job.scope.admission === job.scope.render.admissionRunGeneration) job.scope.render.resumeWindowOpening?.();
        if (coveredWindowDestination(job)) restoreWindow();
        else attachWindowForProof();
      })();
    }
    setStatus(recovery ? 'recovering' : 'window', reason);
  }

  function waitForSectorEnter(job) {
    if (closed || active?.job !== job || !job.scope.adventure || state.mode !== 'flight') return null;
    if (arrival) return arrival.previous.job === job ? arrival : null;
    const entry = { previous: active, started: false, cancelled: false };
    arrival = entry;
    job.scope.render.workerPictureRecovering = true;
    releaseControls('worker-sector-arrival');
    setRecoveryHold(true);
    prepareWorldHoldPicture(true);
    entry.timer = setTimeout(() => {
      if (arrival !== entry || entry.started) return;
      arrival = null;
      discard('worker-sector-enter-unavailable');
    }, sectorEnterWaitMs);
    setStatus('waiting-for-sector');
    return entry;
  }

  function scopeFor(frame, cold = false) {
    const windowRenderer = render?.renderer;
    const canvas = windowRenderer?.domElement;
    const context = windowRenderer?.getContext?.();
    const renderState = state.render;
    const run = state.run;
    const committed = frame.committedPicture;
    const epoch = cold ? active?.job.scope.epoch ?? null : committed?.epoch ?? active?.job.scope.epoch;
    const admission = committed?.admissionGeneration ?? renderState?.admissionRunGeneration;
    const parked = cold && renderState?.windowGpuParked === true;
    const parkedViewport = parked ? renderState.windowGpuParkedViewport : null;
    if (!parkedViewport) windowRenderer?.getSize(logicalSize);
    // Preserve logical dimensions across parking. The picture host floors the backing size once.
    const width = parkedViewport?.width ?? logicalSize.x;
    const height = parkedViewport?.height ?? logicalSize.y;
    const adventure = adventureOpening && cold && run?.kind === 'adventure';
    const foundry = run?.kind === 'survival' && run.arenaId === FOUNDRY_ARENA_ID && (cold || run.phase === 'active');
    if (state.mode !== 'flight' || (!cold && shouldFreezeFlightSubmit(state)) || (!foundry && !adventure)
        || !state.settings?.video?.renderGraph
        || !canvas?.isConnected || typeof canvas.transferControlToOffscreen !== 'function'
        || !windowRenderer.capabilities?.isWebGL2 || !context || (!parked && context.isContextLost?.())
        || (!cold && (!render._renderGraph?.options || !Number.isFinite(renderState?.firstPlayableFrameAt)
          || renderState.flightVeilHoldsSim || !epoch))
        || renderState?.contextRecovery?.pending || !admission || !(width > 0 && height > 0)) return null;
    return { render: renderState, canvas, context, token: run.retireToken, epoch, adventure,
      sectorId: adventure ? state.world?.currentSectorId : null, enterSerial: adventure ? state.world?.enterSerial : null,
      lifecycle: frame.lifecycleGeneration, admission,
      width, height,
      ratio: parkedViewport?.pixelRatio ?? windowRenderer.getPixelRatio() };
  }

  function sameScene(a, b) {
    return a && b && a.render === b.render && a.canvas === b.canvas && a.context === b.context
      && a.token === b.token && a.epoch === b.epoch && a.lifecycle === b.lifecycle && a.admission === b.admission
      && a.adventure === b.adventure && a.sectorId === b.sectorId && a.enterSerial === b.enterSerial;
  }

  function sameViewport(a, b) {
    return a.width === b.width && a.height === b.height && a.ratio === b.ratio;
  }

  function sameScope(a, b) {
    return sameScene(a, b) && sameViewport(a, b);
  }

  function relayCameraControls(job) {
    if (!job.owner?.setCameraControls) return true;
    // The window controller still owns ordinary input accumulation, even while
    // its drawing surface is parked. Displayed zoom and focus belong to receipts.
    const field = job.scope.render.cameraCtrl?.getFieldBuildState?.();
    const zoom = state.camera?.zoom;
    const fov = state.settings?.video?.fov ?? 50;
    if (!Number.isFinite(zoom) || !Number.isFinite(fov) || !field) return true;
    const { active, panX, panZ, zoomMult } = field;
    const prior = job.cameraControls;
    if (prior?.zoom === zoom && prior.fov === fov && prior.fieldBuild.active === active
      && prior.fieldBuild.panX === panX && prior.fieldBuild.panZ === panZ
      && prior.fieldBuild.zoomMult === zoomMult) return true;
    const controls = { zoom, fov, fieldBuild: { active, panX, panZ, zoomMult } };
    const revision = (job.cameraRevision ?? 0) + 1;
    if (!job.owner.setCameraControls(controls, revision)) return false;
    job.cameraRevision = revision;
    job.cameraControls = controls;
    return true;
  }

  function begin(scope, cold = false, { destination, previous, restore, handback } = {}) {
    const source = simulationRunner.openCombatPictureSource?.(cold
      ? { opening: true, ...(destination ? { arrival: destination } : null), ...(restore ? { restore: restore.picture } : null),
        ...(handback ? { handback } : null) }
      : undefined);
    if (!source) return null;
    const budget = handback ? windowPacketHandbackBudgetMs : stagingBudgetMs;
    const job = { scope, source, cold, restore, hostKind: handback ? 'window-packet' : previous?.hostKind ?? hostKind,
      abort: new AbortController(), retired: false, sequence: 0, viewportRevision: 0, expires: now() + budget };
    if (cold) {
      const handoffs = scope.render.workerPictureGpuHandoffs ??= [];
      job.gpuHandoff = { admissionGeneration: scope.admission, lifecycleGeneration: scope.lifecycle,
        generation: null, windowAlreadyParked: scope.render.windowGpuParked === true, windowParkedAtMs: null,
        workerContextReleased: null, workerRetiredAtMs: null,
        windowRebuildStartedAtMs: null, windowRebuildSettledAtMs: null, windowRebuildSucceeded: null };
      handoffs.push(job.gpuHandoff);
      if (handoffs.length > 4) handoffs.shift();
    }
    attempt = job;
    delete scope.render.workerPictureDevice;
    delete scope.render.workerPictureObservation;
    delete scope.render.workerPictureAssetMemory;
    delete scope.render.workerPictureRigidBatch;
    delete scope.render.workerPictureStockRejection;
    delete scope.render.workerPictureRequiredDrawFailure;
    delete scope.render.workerPictureStall;
    delete scope.render.workerPictureOpeningAuthority;
    delete scope.render.workerPictureOpeningPort;
    if (source.lifecycleGeneration !== scope.lifecycle || source.admissionGeneration !== scope.admission) {
      source.close();
      discard('packet-generation-changed');
      return null;
    }
    if (!handback) setStatus('staging');
    const canvas = scope.canvas;
    const contextAttributes = previous?.contextAttributes ?? scope.context.getContextAttributes();
    if (!contextAttributes) {
      source.close();
      discard('window-context-unavailable');
      return null;
    }
    job.contextAttributes = contextAttributes;
    if (destination || handback) {
      const timeout = setTimeout(() => source.close(), sectorEnterWaitMs);
      job.arrivalPrime = source.primeOpening().finally(() => clearTimeout(timeout));
    }
    if (restore) {
      const timeout = setTimeout(() => source.close(), stagingBudgetMs);
      job.restorePrime = source.primeOpening().finally(() => clearTimeout(timeout));
    }
    const graph = cold ? (scope.adventure ? render._worldGraphOptions?.() : render.workerFoundryGraphOptions?.())
      : render._renderGraph?.options;
    const prepareCandidate = () => {
      const candidateGeneration = ++generation;
      if (job.gpuHandoff) job.gpuHandoff.generation = candidateGeneration;
      const prepareHost = job.hostKind === 'window-packet' && hostKind !== 'window-packet' ? prepareWindowHandback : prepare;
      return prepareHost({ canvas, generation: candidateGeneration, sceneRevision: 1, timeoutMs: budget,
        viewport: { width: scope.width, height: scope.height, pixelRatio: scope.ratio },
        driveFlightFromWindowFrame: job.hostKind === 'window-packet' && driveFlightFromWindowFrame,
        quality: { contextAttributes, graph: { ...graph } }, packetSource: source, signal: job.abort.signal, isPresentationActive,
        recipe: { module: scope.adventure ? ADVENTURE_FLIGHT_PICTURE_RECIPE : FOUNDRY_FLIGHT_PICTURE_RECIPE, data: {
          admissionGeneration: scope.admission, lifecycleGeneration: scope.lifecycle, settings: state.settings,
          background: render.scene?.background?.getHex?.() ?? 0x141d31,
          shadows: cold ? render._shadowSettingOn === true : render.renderer.shadowMap.enabled,
          gpuTier: scope.render.gpu?.tier, modelTruthCensusUrl, observeFailure: cold, releaseGpuOnRetire: cold,
          traceTimeline: scope.render.traceWorkerPictureTimeline === true,
          ...(!scope.adventure && scope.render.prepareWorkerShadowDepth === true ? { prepareShadowDepth: true } : null),
          ...(!scope.adventure && scope.render.prepareWorkerNormals === true ? { prepareNormals: true } : null),
          ...(!scope.adventure && typeof scope.render.observeFoundryStreamWitness === 'function'
            ? { foundryStreamWitnessLives: scope.render.foundryStreamWitnessLives } : null),
          ...(scope.adventure && scope.render.traceAdventureAssetMemory === true
            ? { traceAdventureAssetMemory: true } : null),
          ...(scope.adventure && scope.render.traceAdventureResidency === true ? {
            traceAdventureResidency: true,
            adventurePrefetchLimit: scope.render.adventurePrefetchLimit,
            adventureSpatialLiveActors: scope.render.adventureSpatialLiveActors === true,
          } : null),
        } },
        onObservation(observation) {
          if (attempt !== job || job.retired) return;
          if (observation.stage === 'picture-opening-port') {
            scope.render.workerPictureOpeningPort = observation.details;
            observeStatus(scope.render, { status: 'opening-port' });
            return;
          }
          if (observation.stage === 'foundry-stream-witness') {
            scope.render.observeFoundryStreamWitness?.(observation.details);
            return;
          }
          if (observation.stage === 'adventure-asset-memory') {
            scope.render.workerPictureAssetMemory = observation.details;
            return;
          }
          if (observation.stage === 'adventure-ktx2-first-submit-trim' && job.gpuHandoff) {
            job.gpuHandoff.ktx2FirstSubmitTrim = observation.details;
            return;
          }
          if (observation.stage === 'adventure-residency-seat') {
            scope.render.observeAdventureResidency?.(observation.details);
            return;
          }
          if (observation.stage === 'roster-environment-ready') scope.render.workerPictureDevice = observation.details;
          const detail = observation.details;
          let batchEdge;
          if (observation.stage === 'roster-rigid-batch-status') {
            batchEdge = detail?.active === true ? 'activated' : 'retired';
          } else if (observation.stage === 'roster-rigid-batch-trial') {
            batchEdge = detail?.phase === 'start' ? 'started' : 'trial';
          } else if (observation.stage === 'roster-rigid-batch-direct-retry') {
            batchEdge = 'directRetry';
          }
          if (observation.stage === 'roster-asset-rejected' && observation.details?.stock === true) {
            const previous = scope.render.workerPictureStockRejection;
            if (!previous?.mandatory || observation.details.mandatory) {
              scope.render.workerPictureStockRejection = observation.details;
            }
          }
          if (observation.stage === 'roster-color-missing' && detail) {
            scope.render.workerPictureRequiredDrawFailure = { ...detail, observedAtMs: now() };
          }
          scope.render.workerPictureObservation = observation;
          if (batchEdge && detail) {
            scope.render.workerPictureRigidBatch = {
              ...scope.render.workerPictureRigidBatch,
              [batchEdge]: { ...detail, observedAtMs: now() },
            };
            observeStatus(scope.render, { status: 'rigid-batch-' + batchEdge });
          }
        },
        onSubmitted(receipt) {
          if (active?.job === job) scope.render.observeWorkerPicture?.(receipt);
        },
        onRetiring(retiring) {
          job.workerRetired = retiring;
          if (job.gpuHandoff) {
            const recordRetirement = released => {
              job.gpuHandoff.workerContextReleased = typeof released === 'boolean' ? released : null;
              job.gpuHandoff.workerRetiredAtMs = wallNow();
            };
            void retiring.then(recordRetirement, () => recordRetirement(null));
          }
        },
        ...(job.cold && job.hostKind === 'window-packet' ? {
          onSourceLost(reason) {
            if (attempt === job) discard(reason, true);
          },
        } : null),
        onDeclined(reason) {
          if (attempt !== job) return;
          if (recovery?.renewal && recovery.incoming === job) recovery.renewal.declined = reason;
          if (reason === 'packet-source-epoch-changed' && waitForSectorEnter(job)) return;
          discard(job.source.openingFailure || reason);
        },
      });
    };
    if (handback) {
      job.parking = Promise.resolve(scope.render.windowGpuParked === true);
    } else if (cold) {
      job.parking = Promise.resolve(job.restorePrime).then(async prime => {
        if (job.retired || (restore && !prime)) return false;
        setStatus('parking-window');
        const parked = await scope.render.parkWindowGpu();
        if (parked) job.gpuHandoff.windowParkedAtMs = wallNow();
        return parked;
      });
    }
    const preparation = cold ? Promise.all([job.parking, job.arrivalPrime]).then(([parked, prime]) => {
      if (!parked || job.retired || ((destination || handback) && !prime)) return null;
      if (!handback) setStatus('staging');
      return prepareCandidate();
    }) : prepareCandidate();
    job.preparation = preparation.then(owner => {
      if (attempt !== job || job.retired) owner?.close();
      else if (owner) job.owner = owner;
      else discard(job.source.openingFailure || 'prepare-unavailable');
    }, () => {
      source.close();
      if (attempt === job) discard('prepare-failed');
    });
    return job;
  }

  function mount(job, openingReceipt = null, previous = null) {
    const { scope, owner } = job;
    const canvas = owner.readyCanvas;
    const previousCanvas = previous?.canvas ?? scope.canvas;
    const outgoing = previous?.packetCanvas ?? previousCanvas;
    const parent = outgoing.parentNode;
    if (!canvas || !parent) return discard('canvas-unavailable');
    const parking = previous?.parking ?? previousCanvas.ownerDocument.createElement('div');
    parking.hidden = true;
    const id = previous?.id ?? previousCanvas.id;
    if (previousCanvas !== canvas) previousCanvas.removeAttribute('id');
    if (outgoing !== canvas) outgoing.replaceWith(canvas);
    canvas.id = id;
    if (!previous) {
      parent.appendChild(parking);
      parking.appendChild(previousCanvas);
    }
    active = { job, canvas, parking, id, ready: !job.cold, lastSequence: openingReceipt?.presentationSequence ?? 0,
      lastReceipt: openingReceipt };
    if (openingReceipt && !previous) {
      scope.render.workerOpeningPaints = 1;
      scope.render.firstPlayableFrameAt = performance.now();
    }
    scope.render.workerPicture = {
      hostKind: job.hostKind,
      get receipt() { return owner.aimedPicture; },
      worldToScreen(v, out) { return owner.worldToScreen(v, out); },
      projectAim(ndc, out) { return owner.projectAim(ndc, out); },
      screenToWorldDirection(axes, out) { return owner.screenToWorldDirection(axes, out); },
    };
    setStatus('worker');
    if (previousCanvas !== canvas) bus?.emit('render:canvas-replaced', { previousCanvas, canvas });
  }

  async function recoverPacketWindow(returning, retainNative = false) {
    const previous = returning.job;
    const identity = returning.lastReceipt;
    const { lifecycle, admission, epoch, adventure } = previous.scope;
    const playerId = state.playerId;
    const playerGeneration = identity?.cameraFrame?.playerGeneration;
    const run = state.run;
    const renewal = retainNative ? { phase: 'scope' } : null;
    if (renewal) previous.scope.render.workerPictureSourceRenewal = returning.renewal = renewal;
    const handback = {
      kind: adventure ? 'adventure' : 'foundry',
      sectorId: state.world?.currentSectorId, enterSerial: state.world?.enterSerial,
      playerId, playerGeneration, epoch, minimumTick: Math.max(identity?.coverageTick, state.tick),
      ...(!adventure ? { arenaId: run?.arenaId, runToken: run?.retireToken, wave: run?.wave } : null),
    };
    const stillCurrent = () => !closed && recovery === returning && state.mode === 'flight'
      && state.render === previous.scope.render && state.render.admissionRunGeneration === admission
      && (simulationRunner.getLifecycleGeneration?.() ?? lifecycleGeneration) === lifecycle
      && state.render.workerPictureRecovering === true && state.render.windowGpuParked === true
      && state.world?.currentSectorId === handback.sectorId && state.world?.enterSerial === handback.enterSerial
      && state.playerId === playerId && state.entities?.get(playerId)?.occupantGeneration === playerGeneration
      && (adventure ? state.run?.kind === 'adventure'
        : state.run?.arenaId === handback.arenaId && state.run.retireToken === handback.runToken
          && state.run.wave === handback.wave && state.run.phase === 'active') && isPresentationActive();
    if (identity?.epoch !== epoch || !handback.sectorId || !Number.isSafeInteger(handback.minimumTick)
        || !Number.isSafeInteger(playerGeneration) || playerGeneration < 1 || !stillCurrent()) return false;
    if (retainNative && (run?.retireToken !== previous.scope.token
        || (adventure && (handback.sectorId !== previous.scope.sectorId
          || handback.enterSerial !== previous.scope.enterSerial)))) return false;
    returning.packetScopeCurrent = stillCurrent;

    let incoming;
    let timeout;
    let mounted = false;
    try {
      if (!retainNative) {
        // Even without a GPU acknowledgement, retirement waits for termination.
        if (!previous.workerRetired) return false;
        await previous.workerRetired;
        if (!stillCurrent()) return false;
        await detachReturningCanvas(returning);
        if (!stillCurrent()) return false;
      }
      const scope = scopeFor({ lifecycleGeneration: lifecycle }, true);
      if (!scope || scope.adventure !== adventure) return false;
      if (retainNative && !sameViewport(scope, previous.scope)) return false;
      let prime;
      if (retainNative) {
        renewal.phase = 'opening-source';
        const source = simulationRunner.openCombatPictureSource?.({ opening: true, handback });
        if (!source) return false;
        if (source.admissionGeneration !== admission || source.lifecycleGeneration !== lifecycle) {
          source.close();
          return false;
        }
        incoming = previous;
        returning.incoming = incoming;
        incoming.source = source;
        incoming.expires = now() + windowPacketHandbackBudgetMs;
        renewal.sourceToken = source.token;
        renewal.phase = 'await-held-source';
        timeout = setTimeout(() => retireJob(incoming), windowPacketHandbackBudgetMs);
        const primeTimeout = setTimeout(() => source.close(), sectorEnterWaitMs);
        let sourceSequence;
        try {
          [prime, sourceSequence] = await Promise.all([source.primeOpening(), incoming.owner.renewSource(source)]);
        } finally {
          clearTimeout(primeTimeout);
        }
        renewal.sourceSequence = sourceSequence;
        renewal.primeTick = prime?.coverageTick ?? null;
        renewal.primeSequence = prime?.sequence ?? null;
        renewal.primeFailure = source.openingFailure ?? null;
        if (!Number.isSafeInteger(sourceSequence) || sourceSequence < 0 || incoming.retired) return false;
        incoming.sequence = sourceSequence;
        incoming.start = incoming.waiting = incoming.chartOpen = false;
        incoming.nextDraw = incoming.resumedAt = null;
      } else {
        incoming = begin(scope, true, { previous, handback });
        if (!incoming) return false;
        returning.incoming = incoming;
        timeout = setTimeout(() => retireJob(incoming), windowPacketHandbackBudgetMs);
        [prime] = await Promise.all([incoming.arrivalPrime, incoming.preparation]);
      }
      if (!incoming.owner || !prime || prime.epoch !== epoch || prime.playerId !== playerId
        || prime.playerGeneration !== playerGeneration || prime.coverageTick < handback.minimumTick
        || prime.sectorId !== handback.sectorId || prime.enterSerial !== handback.enterSerial
        || (!adventure && (prime.arenaId !== handback.arenaId || prime.runToken !== handback.runToken
          || prime.wave !== handback.wave))) return false;
      const current = () => stillCurrent() && !incoming.retired && incoming.source.detached !== true
        && sameScope(scope, scopeFor({ lifecycleGeneration: lifecycle }, true));
      if (!current() || !relayCameraControls(incoming)) return false;
      // An exact held sample cannot be replaced by a later tick or by a pose from
      // the retiring canvas. The shared host also has to draw the authored roster and Line.
      const matches = receipt => receipt?.admissionGeneration === admission && receipt.lifecycleGeneration === lifecycle
        && receipt.epoch === prime.epoch && receipt.sequence === prime.sequence && receipt.coverageTick === prime.coverageTick
        && receipt.gameplayCommit === prime.gameplayCommit && receipt.physicsCommit === prime.physicsCommit
        && receipt.playerId === playerId && receipt.cameraFrame?.playerGeneration === playerGeneration
        && (!adventure || (receipt.cameraFrame.sectorId === handback.sectorId
          && receipt.cameraFrame.enterSerial === handback.enterSerial));
      let receipt;
      if (renewal) renewal.phase = 'draw-held';
      while (current() && now() < incoming.expires) {
        const drawn = await incoming.owner.draw(++incoming.sequence, { timeScale: 0 });
        if (!current()) return false;
        if (drawn?.packetReceipt) {
          if (renewal) renewal.drawTick = drawn.packetReceipt.coverageTick;
          if (!matches(drawn.packetReceipt)) return false;
          receipt = drawn.packetReceipt;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 33));
      }
      if (!receipt || !current()) return false;
      const canvas = incoming.owner.readyCanvas;
      const mountPoint = retainNative ? returning.canvas : returning.detachedCanvasAnchor;
      const parent = mountPoint?.parentNode;
      if (!canvas || !parent) return false;
      if (retainNative) {
        if (canvas !== returning.canvas) return false;
        renewal.phase = 'paint-held';
      } else {
        canvas.id = returning.id;
        mountPoint.replaceWith(canvas);
        returning.packetCanvas = canvas;
      }
      const retainedContext = retainNative ? canvas.getContext('webgl2') : null;
      const surfaceStillUsable = () => !retainNative || (retainedContext?.isContextLost() === false
        && canvas.getContext('webgl2') === retainedContext);
      if (!surfaceStillUsable()) return false;
      const painted = await new Promise(resolve => {
        const { signal } = incoming.abort;
        const cancelled = () => resolve(false);
        signal.addEventListener('abort', cancelled, { once: true });
        afterWindowPaint(() => {
          signal.removeEventListener('abort', cancelled);
          resolve(!signal.aborted && current() && canvas.parentNode === parent && surfaceStillUsable()
            && matches(incoming.owner.aimedPicture));
        });
      });
      if (!painted || !current() || !surfaceStillUsable()) return false;
      scope.epoch = epoch;
      incoming.scope = scope;
      mount(incoming, receipt, returning);
      mounted = active?.job === incoming;
      if (mounted) {
        if (renewal) renewal.phase = 'complete';
        recovery = null;
        scope.render.workerPictureHandback = {
          epoch, tick: prime.coverageTick, sequence: prime.sequence, hostKind: incoming.hostKind,
          ...(renewal ? { retainedContext: true, sourceToken: renewal.sourceToken } : null),
        };
        delete scope.render.workerPictureRecovering;
        setRecoveryHold(false);
        prepareWorldHoldPicture(false);
        submitWorldHoldPicture();
      }
      return mounted;
    } catch { return false; }
    finally {
      clearTimeout(timeout);
      if (!mounted && incoming) {
        retireJob(incoming);
        if (returning.packetCanvas?.parentNode) returning.packetCanvas.replaceWith(returning.detachedCanvasAnchor);
        delete returning.packetCanvas;
        await incoming.workerRetired;
      }
    }
  }

  function prepareArrival(destination, lifecycleGeneration) {
    const previous = active;
    const { sectorId, enterSerial, minimumTick } = destination;
    if (closed || !Number.isSafeInteger(enterSerial) || !Number.isSafeInteger(minimumTick) || state.mode !== 'flight'
        || state.world?.currentSectorId !== sectorId || state.world?.enterSerial !== enterSerial) return null;
    if (arrival?.started) {
      if (enterSerial > arrival.destination.enterSerial) arrival.cancel();
      return arrival.result;
    }
    if (recovery?.job.scope.adventure) {
      const returning = recovery;
      retireJob(returning.incoming);
      return Promise.resolve(returning.packetRecovery).then(() => ensureWindowGpu(returning.job))
        .then(restored => restored ? false : null);
    }
    if (!previous?.job.scope.adventure || enterSerial <= previous.job.scope.enterSerial
        || previous.job.scope.lifecycle !== lifecycleGeneration) return null;
    const entry = waitForSectorEnter(previous.job);
    if (!entry) return null;
    if (entry.started) return null;
    entry.started = true;
    entry.destination = destination;
    clearTimeout(entry.timer);
    setArrivalTimeHold(true);
    const stillCurrent = () => !closed && arrival === entry && !entry.cancelled && state.mode === 'flight'
      && state.world?.currentSectorId === sectorId && state.world?.enterSerial === enterSerial
      && state.render === previous.job.scope.render
      && state.render.admissionRunGeneration === previous.job.scope.admission;
    active = null;
    delete state.render.workerPicture;
    retireJob(previous.job);
    let incoming;
    let failure = 'worker-sector-arrival-declined';
    entry.cancel = () => {
      entry.cancelled = true;
      retireJob(incoming);
    };
    async function stageDestination() {
      try {
        if (await previous.job.workerRetired !== true) {
          failure = 'worker-sector-context-release-unconfirmed';
          return false;
        }
        if (!stillCurrent()) return false;
        const scope = scopeFor({ lifecycleGeneration }, true);
        if (!scope?.adventure) return false;
        incoming = begin(scope, true, { destination, previous: previous.job });
        if (!incoming) {
          failure = 'worker-sector-source-unavailable';
          return false;
        }
        const [prime] = await Promise.all([incoming.arrivalPrime, incoming.preparation]);
        if (!prime || prime.sectorId !== sectorId || prime.enterSerial !== enterSerial) return false;
        while (incoming.owner && !incoming.retired && stillCurrent() && now() < incoming.expires) {
          if (!sameScope(scope, scopeFor({ lifecycleGeneration }, true)) || !relayCameraControls(incoming)) return false;
          const drawn = await incoming.owner.draw(++incoming.sequence, { timeScale: 0 });
          const receipt = drawn?.packetReceipt;
          const frame = receipt?.cameraFrame;
          if (stillCurrent() && !incoming.retired && sameScope(scope, scopeFor({ lifecycleGeneration }, true))
              && receipt?.epoch === prime.epoch && receipt.coverageTick >= Math.max(prime.coverageTick, minimumTick)
              && receipt.playerId === prime.playerId && frame?.playerGeneration === prime.playerGeneration
              && frame?.sectorId === sectorId && frame?.enterSerial === enterSerial) {
            scope.epoch = prime.epoch;
            mount(incoming, receipt, previous);
            return active?.job === incoming;
          }
          await new Promise(resolve => setTimeout(resolve, 33));
        }
        return false;
      } catch { return false; }
    }

    entry.result = stageDestination().then(async mounted => {
      if (mounted) {
        arrival = null;
        setArrivalTimeHold(false);
        delete previous.job.scope.render.workerPictureRecovering;
        setRecoveryHold(false);
        prepareWorldHoldPicture(false);
        submitWorldHoldPicture();
        return true;
      }
      retireJob(incoming);
      await incoming?.workerRetired;
      if (arrival === entry) arrival = null;
      setArrivalTimeHold(false);
      if (closed) {
        recovery = previous;
        restoreWindow();
        return null;
      }
      recovery = previous;
      setStatus('recovering', incoming?.source.openingFailure || failure);
      if (!await ensureWindowGpu(previous.job)) {
        onRecoveryFailure('The window graphics context could not be restored.');
        return null;
      }
      previous.ready = true;
      if (state.render === previous.job.scope.render) state.render.resumeWindowOpening?.();
      if (coveredWindowDestination(previous.job)) restoreWindow();
      else attachWindowForProof();
      return false;
    });
    return entry.result;
  }

  function matchesRestoredPicture(job, receipt) {
    const restore = job.restore;
    const picture = restore?.picture;
    const camera = receipt?.cameraFrame;
    return !!picture && job.scope.render.continueAdmission === restore
      && receipt?.admissionGeneration === picture.admission && receipt.lifecycleGeneration === job.scope.lifecycle
      && receipt.epoch === picture.epoch && receipt.sequence === picture.packetSequence
      && receipt.coverageTick === picture.tick && receipt.gameplayCommit === 0 && receipt.physicsCommit === 0
      && receipt.playerId === picture.playerId && camera?.playerGeneration === picture.playerGeneration
      && camera.sectorId === picture.sectorId && camera.enterSerial === picture.enterSerial;
  }

  async function prepareOpening(isCurrent, lifecycleGeneration, restore = null) {
    if (closed || recovery || active || !isCurrent()) return false;
    const scope = scopeFor({ lifecycleGeneration }, true);
    if (!scope || !scope.render.workerOpening || !scope.render.flightVeilHoldsSim
        || typeof scope.render.parkWindowGpu !== 'function' || typeof scope.render.resumeWindowGpu !== 'function') {
      setStatus('window', 'opening-surface-or-hold-unavailable');
      return false;
    }
    if (restore && (!scope.adventure || scope.render.continueAdmission !== restore || !restore.picture)) return false;
    const job = begin(scope, true, { restore });
    if (!job) { setStatus('window', 'opening-source-unavailable'); return false; }
    let failure = 'opening-picture-timeout';
    try {
      const prime = await (job.restorePrime ?? job.source.primeOpening());
      if (attempt === job && !job.retired && isCurrent()) {
        scope.render.workerPictureOpeningAuthority = prime ? {
          token: job.source.token, epoch: prime.epoch, tick: prime.coverageTick, sequence: prime.sequence, playerId: prime.playerId,
        } : { token: job.source.token, reason: job.source.openingFailure ?? 'opening-authority-unavailable' };
        observeStatus(scope.render, { status: 'opening-authority' });
      }
      if (!prime) failure = job.source.openingFailure || 'opening-authority-unavailable';
      else await job.preparation;
      while (prime && job.owner && !job.retired && isCurrent() && now() < job.expires) {
        const current = scopeFor({ lifecycleGeneration }, true);
        if (!sameScope(scope, current)) {
          failure = 'opening-picture-scope-changed';
          break;
        }
        if (!relayCameraControls(job)) {
          failure = 'camera-controls-unavailable';
          break;
        }
        const drawn = await job.owner.draw(++job.sequence, { timeScale: 0 });
        const receipt = drawn?.packetReceipt;
        if (isCurrent() && !job.retired && sameScope(scope, scopeFor({ lifecycleGeneration }, true))
            && receipt?.cameraFrame && receipt.epoch === prime.epoch
            && receipt.coverageTick >= prime.coverageTick && (!restore || matchesRestoredPicture(job, receipt))) {
          scope.epoch = prime.epoch;
          mount(job, receipt);
          if (active?.job === job) {
            if (restore) {
              restore.workerSubmission = { picture: receipt, sequence: receipt.presentationSequence };
              restore.workerSubmittedFrame = receipt.presentationSequence;
            }
            return true;
          }
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 33));
      }
      if (!isCurrent()) failure = 'opening-picture-superseded';
    } catch { failure = 'opening-picture-failed'; }
    if (attempt === job) discard(failure);
    if (!await ensureWindowGpu(job)) throw new Error('The window graphics context could not be restored.');
    return false;
  }

  function driveOpening(job, scale) {
    if (job.waiting) return;
    if (scale === 0 && now() < (job.nextDraw ?? 0)) return;
    job.waiting = true;
    job.nextDraw = now() + 120;
    const source = job.source;
    const isCurrent = () => !job.retired && active?.job === job && job.source === source;
    const request = scale === 0
      ? job.owner.draw(++job.sequence, { timeScale: 0 }) : job.owner.startFlight({ timeScale: scale });
    void request.then(result => {
      if (!isCurrent() || scale === 0) return;
      if (result?.packetReceipt?.epoch !== job.scope.epoch) { discard('autonomous-start-failed'); return; }
      job.timeScale = scale;
      job.start = true;
    }).catch(() => {
      if (isCurrent()) discard('worker-draw-failed');
    }).finally(() => {
      if (job.source === source) job.waiting = false;
    });
  }

  function windowProofScope(previous) {
    const renderState = state.render;
    const renderer = render.renderer;
    const canvas = renderer?.domElement || previous.job.scope.canvas;
    const context = renderer?.getContext?.();
    if (renderState !== previous.job.scope.render || renderState.windowGpuParked || renderState.contextRecovery?.pending
      || !canvas?.isConnected || !context || context.isContextLost?.()) return null;
    return { renderState, renderer, canvas, context, world: state.world, enter: state.world?.enterSerial,
      admission: renderState.admissionRunGeneration, contextGeneration: renderState.contextRecovery?.generation,
      lifecycle: simulationRunner.getLifecycleGeneration?.() ?? lifecycleGeneration,
      width: canvas.width, height: canvas.height };
  }

  function sameWindowProof(a, b) {
    return a && b && a.renderState === b.renderState && a.renderer === b.renderer && a.canvas === b.canvas
      && a.context === b.context && a.world === b.world && a.enter === b.enter && a.admission === b.admission
      && a.contextGeneration === b.contextGeneration && a.lifecycle === b.lifecycle
      && a.width === b.width && a.height === b.height;
  }

  function attachWindowForProof() {
    const previous = recovery;
    if (!previous?.ready || !previous.job.cold || state.mode !== 'flight') return;
    const scope = windowProofScope(previous);
    if (!scope) return;
    const outgoing = previous.attachment?.canvas ?? previous.packetCanvas ?? previous.detachedCanvasAnchor ?? previous.canvas;
    const parent = previous.attachment?.parent ?? outgoing.parentNode;
    if (!parent) return;
    if (scope.canvas.parentNode !== parent) {
      if (outgoing.parentNode !== parent || scope.canvas.parentNode !== previous.parking) return;
      scope.canvas.id = previous.id;
      outgoing.replaceWith(scope.canvas);
    }
    if (!sameWindowProof(scope, previous.attachment)) {
      previous.attachment = { ...scope, parent, baseline: scope.renderState.worldSubmittedFrames || 0 };
    }
  }

  function restoreWindow() {
    const previous = recovery;
    if (!previous || (!previous.ready && !closed)) return;
    recovery = null;
    const canvas = render.renderer?.domElement || previous.job.scope.canvas;
    canvas.id = previous.id;
    const outgoing = previous.attachment?.canvas ?? previous.packetCanvas ?? previous.detachedCanvasAnchor ?? previous.canvas;
    if (outgoing !== canvas && outgoing.parentNode) outgoing.replaceWith(canvas);
    previous.detachedCanvasAnchor?.remove();
    previous.parking.remove();
    delete previous.job.scope.render.workerPictureRecovering;
    delete previous.job.scope.render.windowRecoveryWait;
    delete previous.job.scope.render.windowRecoveryAuthoredWait;
    setRecoveryHold(false);
    bus?.emit('render:canvas-replaced', { previousCanvas: previous.canvas, canvas });
    prepareWorldHoldPicture(false);
    submitWorldHoldPicture();
    setStatus('window', state.render?.workerPictureStatus?.reason);
  }

  function coveredWindowDestination(job) {
    return job.cold ? state.mode === 'menu' || state.mode === 'loading' : state.mode !== 'flight';
  }

  function select(frame) {
    if (closed) return null;
    lifecycleGeneration = frame.lifecycleGeneration;
    if (arrival) return { receipt: null };
    if (recovery) {
      if (recovery.packetScopeCurrent?.() === false) retireJob(recovery.incoming);
      if (coveredWindowDestination(recovery.job) || (!recovery.job.cold && shouldFreezeFlightSubmit(state))) restoreWindow();
      else attachWindowForProof();
      return null;
    }
    if (attempt?.cold && !attempt.retired && !active) return null;
    const scope = scopeFor(frame, active?.job.cold === true);
    if (!scope) {
      discard('flight-boundary');
      if (recovery && (coveredWindowDestination(recovery.job)
          || (!recovery.job.cold && shouldFreezeFlightSubmit(state)))) restoreWindow();
      return null;
    }
    if (attempt && !sameScope(attempt.scope, scope)) {
      if (scope.adventure && active?.job === attempt && scope.enterSerial > attempt.scope.enterSerial
          && waitForSectorEnter(attempt)) return { receipt: null };
      if (active?.job.cold && sameScene(attempt.scope, scope) && attempt.owner.resize?.(
        { width: scope.width, height: scope.height, pixelRatio: scope.ratio }, ++attempt.viewportRevision,
      )) {
        attempt.scope = scope;
      } else {
        discard('scene-or-viewport-changed');
        if (recovery) return null;
        attempt = null;
      }
    }
    if (allowLateStage && !attempt && !worldHoldPlateVisible()) begin(scope);
    const job = attempt;
    if (!job || job.retired) return null;
    if (active?.job === job && job.hostKind === 'window-packet' && job.source.detached === true
        && isPresentationActive()) {
      discard('packet-source-detached', true);
      return null;
    }
    if (!relayCameraControls(job)) {
      discard('camera-controls-unavailable');
      return null;
    }
    if (active) {
      const chartOpen = scope.adventure && state.ui?.screenStack?.includes('galaxyMap') === true;
      const scale = scope.render.flightVeilHoldsSim || shouldFreezeFlightSubmit(state) ? 0 : Number(state.timeScale);
      if (job.cold && !job.start && !chartOpen) driveOpening(job, scale);
      if (job.start && scope.render.workerPicture && (scale !== job.timeScale || chartOpen !== !!job.chartOpen)) {
        if (!job.owner.setFlightTimeScale(scale, chartOpen)) { discard('worker-clock-failed'); return null; }
        job.resumedAt = job.timeScale === 0 && scale > 0 ? now() : null;
        job.timeScale = scale;
        job.chartOpen = chartOpen;
      }
      // The local host services its pending draw after the frame's camera and
      // pause controls. HUD and aim then read that same accepted submission.
      // A Chart opened during the first request still lets that receipt settle
      // under cover. The next selection can then suspend the live scheduler.
      if (!chartOpen || (!job.start && job.waiting)) {
        job.owner.serviceFrame?.();
        if (active?.job !== job || job.retired) return null;
      }
      if (chartOpen) return { receipt: null };
      const receipt = job.owner.aimedPicture;
      const observedAt = now();
      const receiptAgeMs = receipt ? observedAt - receipt.submittedAtMs : null;
      const awaitingResumedPicture = job.resumedAt != null && receipt?.epoch === scope.epoch
        && receipt.submittedAtMs < job.resumedAt;
      if (awaitingResumedPicture && observedAt - job.resumedAt < maxReceiptAgeMs) return { receipt: null };
      if (!awaitingResumedPicture) job.resumedAt = null;
      if (!receipt || receipt.epoch !== scope.epoch || (job.start && scale > 0 && receiptAgeMs > maxReceiptAgeMs)) {
        scope.render.workerPictureStall = {
          receiptAgeMs,
          workerCoverageTick: receipt?.coverageTick ?? null,
          windowCoverageTick: frame.committedPicture?.coverageTick ?? null,
          authorityTick: state.tick ?? null,
        };
        discard('worker-picture-stale', true);
        return null;
      }
      if (receipt.presentationSequence <= active.lastSequence) return { receipt: null };
      active.lastSequence = receipt.presentationSequence;
      active.lastReceipt = receipt;
      if (job.restore && !job.restore.uncoveredFrame && matchesRestoredPicture(job, receipt)) {
        job.restore.workerSubmittedFrame = receipt.presentationSequence;
      }
      return { receipt };
    }
    if (now() >= job.expires) { discard('staging-timeout'); return null; }
    const staged = job.start && job.owner.stagedPicture;
    const coversWindow = windowReceipt?.epoch !== scope.epoch || windowReceipt.lifecycleGeneration !== scope.lifecycle
      || windowReceipt.admissionGeneration !== scope.admission || staged?.coverageTick >= windowReceipt.coverageTick;
    if (staged?.cameraFrame && staged.epoch === scope.epoch && now() - staged.submittedAtMs <= maxReceiptAgeMs
        && coversWindow && !worldHoldPlateVisible()) {
      mount(job);
      return active ? select(frame) : null;
    }
    if (job.owner && !job.waiting && !job.start) {
      job.waiting = true;
      job.timeScale = Number(state.timeScale);
      void job.owner.draw(++job.sequence, { timeScale: job.timeScale }).then(async drawn => {
        if (job.retired || !drawn?.packetReceipt?.cameraFrame || drawn.packetReceipt.epoch !== scope.epoch) return;
        const started = await job.owner.startFlight({ timeScale: job.timeScale });
        if (job.retired) return;
        if (started?.packetReceipt?.cameraFrame && started.packetReceipt.epoch === scope.epoch) job.start = true;
        else discard('autonomous-start-failed');
      }).catch(() => discard('staging-failed')).finally(() => { job.waiting = false; });
    }
    return null;
  }

  return {
    prepareOpening,
    prepareArrival,
    select,
    recordWindowPicture() {
      const previous = recovery;
      if (!previous) return;
      if (!previous.job.cold || coveredWindowDestination(previous.job)) {
        restoreWindow();
        return;
      }
      const proof = previous.attachment;
      const current = windowProofScope(previous);
      const renderState = previous.job.scope.render;
      if (!proof || !sameWindowProof(proof, current) || proof.canvas.parentNode !== proof.parent) {
        renderState.windowRecoveryWait = 'canvas-scope';
        return;
      }
      if (proof.paintPending || !(renderState.worldSubmittedFrames > proof.baseline)) return;
      if (proof.contextGeneration != null && renderState.presentedContextGeneration !== proof.contextGeneration) {
        renderState.windowRecoveryWait = 'context-generation';
        return;
      }
      const recoveryFrame = current.renderState.worldSubmittedFrames;
      proof.baseline = recoveryFrame;
      const authored = renderState.authoredVisualReadiness?.({ recoveryFrame });
      if (authored?.ready !== true || typeof authored.isCurrent !== 'function') {
        renderState.windowRecoveryWait = 'authored-draw';
        return;
      }
      renderState.windowRecoveryWait = 'paint';
      proof.paintPending = true;
      afterWindowPaint(() => {
        proof.paintPending = false;
        if (closed || recovery !== previous || previous.attachment !== proof || state.mode !== 'flight'
          || proof.canvas.parentNode !== proof.parent || !sameWindowProof(proof, windowProofScope(previous))) return;
        if (!authored.isCurrent()) {
          renderState.windowRecoveryWait = 'paint-stale';
          return;
        }
        restoreWindow();
      });
    },
    recordWindowReceipt(receipt) { windowReceipt = receipt; },
    retire(reason) {
      if (arrival) {
        clearTimeout(arrival.timer);
        if (arrival.started) arrival.cancel();
        else arrival = null;
      }
      discard(reason);
      // Menus and hidden surfaces have their own cover and need the window canvas back now.
      if (recovery && coveredWindowDestination(recovery.job)) restoreWindow();
    },
    close() {
      closed = true;
      if (arrival) {
        clearTimeout(arrival.timer);
        if (arrival.started) arrival.cancel();
      }
      discard('presentation-closed');
      restoreWindow();
    },
  };
}
