import assert from 'node:assert/strict';
import path from 'node:path';
import { consumePageConditionValue } from './playwrightCspPolling.mjs';

function readRecoveredSurface(packetHandback) {
  const { state } = window.SF;
  const render = state.render;
  if (packetHandback) {
    const proof = window.__sfRecoveredPacketSurface;
    const canvas = document.getElementById('gl-canvas');
    const receipt = render.workerPicture?.receipt;
    if (state.mode !== 'flight' || render.workerPictureRecovering || render.workerPicture?.hostKind !== 'window-packet'
        || !proof || proof.canvas !== canvas || !canvas.isConnected || !canvas.getClientRects().length
        || getComputedStyle(canvas).visibility !== 'visible' || proof.context.isContextLost()
        || document.querySelector('#sf-world-hold, #sf-focus-pause') || !receipt?.lineFrame
        || receipt.epoch !== proof.epoch || receipt.admissionGeneration !== proof.admission
        || receipt.lifecycleGeneration !== proof.lifecycle || receipt.playerId !== proof.playerId
        || receipt.cameraFrame?.playerGeneration !== proof.playerGeneration
        || receipt.cameraFrame?.sectorId !== proof.sectorId || receipt.cameraFrame?.enterSerial !== proof.enterSerial) return null;
    return { width: canvas.width, height: canvas.height, receipt };
  }
  const renderer = render.renderer;
  const canvas = renderer?.domElement;
  const context = renderer?.getContext?.();
  if (state.mode !== 'flight' || render.workerPicture || render.workerPictureRecovering
      || render.contextRecovery?.pending || !context || context.isContextLost()
      || !canvas?.isConnected || canvas !== document.getElementById('gl-canvas')
      || !canvas.getClientRects().length || document.querySelector('#sf-world-hold, #sf-focus-pause')) return null;
  return { generation: render.contextRecovery?.generation ?? null, width: canvas.width, height: canvas.height };
}

export async function exercisePictureWorkerFault(page, output, fault, publishReport, observeProgress, {
  packetHandback = false, nativeSourceFault = false, verifyLine = true,
} = {}) {
  const { before } = fault;
  const packetRecovery = packetHandback || nativeSourceFault;
  let worker;
  if (!nativeSourceFault) {
    const candidates = page.workers().filter(worker => new URL(worker.url()).pathname.endsWith('/pictureBrowserWorker.js'));
    assert.equal(candidates.length, 1, 'exact mounted picture worker must be uniquely owned by this page');
    worker = candidates[0];
  }
  fault.method = nativeSourceFault ? 'native-picture-source-detach' : 'picture-worker-self-close';
  if (packetRecovery) {
    fault.destination = 'window-packet';
    assert.ok(await page.evaluate(retainContext => {
      const { render } = window.SF.state;
      const canvas = document.getElementById('gl-canvas');
      if (render.workerPicture?.hostKind !== (retainContext ? 'window-packet' : 'worker') || !canvas?.isConnected) return false;
      window.__sfFaultedWorkerCanvas = canvas;
      if (retainContext) {
        const context = canvas.getContext('webgl2');
        if (!context || context.isContextLost()) return false;
        window.__sfFaultedNativeContext = context;
      }
      return true;
    }, nativeSourceFault), 'The expected packet owner must be on the displayed canvas before the fault');
  }
  fault.progress = [];
  const reportProgress = nativeSourceFault ? '__sfRecordNativeSourceFaultProgress' : '__sfRecordPictureFaultProgress';
  await page.exposeFunction(reportProgress, async row => {
    if (fault.progress.length >= 24) fault.progress.splice(1, 1);
    fault.progress.push(row);
    observeProgress?.(row);
    await publishReport();
  });
  await publishReport();
  if (nativeSourceFault) {
    fault.requestedAtMs = Date.now();
    const detached = await page.evaluate(() => {
      // Opening another receiver displaces the original publisher on the actual
      // authority lane. Close that probe receiver too, leaving the scene in place.
      const source = window.SF.loop.openCombatPictureSource();
      if (!source) return null;
      source.close();
      return { atMs: Date.now(), token: source.token };
    });
    assert.ok(Number.isSafeInteger(detached?.token), 'The authority must accept the source replacement fault');
    fault.sourceDetachedAtMs = detached.atMs;
    fault.displacedByToken = detached.token;
  } else {
    const closed = Promise.withResolvers();
    const noteClose = () => closed.resolve(Date.now());
    worker.once('close', noteClose);
    let timer;
    try {
      const requestAndWait = async () => {
        const name = await worker.evaluate(() => {
          if (self.name === 'spaceface-picture') setTimeout(() => self.close(), 0);
          return self.name;
        });
        assert.equal(name, 'spaceface-picture');
        return closed.promise;
      };
      fault.requestedAtMs = Date.now();
      fault.workerClosedAtMs = await Promise.race([requestAndWait(), new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Picture worker fault was not acknowledged within 5 seconds')), 5000);
      })]);
    } finally {
      clearTimeout(timer);
      worker.off('close', noteClose);
    }
  }
  await publishReport();

  const recovered = await page.waitForFunction(({
    faultClosedAtMs, tick, player, line, generation, worldSubmitted, packetScope, nativeSourceFault, faultToken, reportProgress,
  }) => {
    const sf = window.SF;
    const state = sf?.state;
    const render = state?.render;
    const rendererOwner = sf?.registry?.get?.('render');
    const marker = render?.workerPictureGpuHandoffs?.find(row => row.generation === generation);
    const canvas = document.getElementById('gl-canvas');
    const picture = render?.workerPicture;
    const packetPaint = packetScope ? render?.workerPictureHandback : null;
    const renewal = nativeSourceFault ? render?.workerPictureSourceRenewal : null;
    const observation = packetScope ? render?.workerPictureObservation : null;
    const packetPreparation = observation?.stage === 'picture-preparation'
      ? observation.details?.phase ?? null
      : ['adventure-model-census', 'adventure-preparing-sector', 'adventure-environment-ready'].includes(observation?.stage)
        ? observation.stage : null;
    const root = rendererOwner?._meshes?.get(player.id);
    const attached = render?.combatLine?.tether;
    const stage = render?.workerPictureStatus?.status ?? null;
    const retired = marker?.workerRetiredAtMs != null;
    const rebuilding = marker?.windowRebuildStartedAtMs != null;
    const rebuilt = marker?.windowRebuildSettledAtMs != null;
    const rebuildSucceeded = marker?.windowRebuildSucceeded ?? null;
    const windowCanvasActive = Boolean(canvas && (packetScope ? picture?.hostKind === 'window-packet' : canvas === render?.renderer?.domElement)
      && canvas.getClientRects().length);
    const covered = Boolean(document.querySelector('#sf-world-hold, #sf-focus-pause'));
    const submitted = render?.worldSubmittedFrames > worldSubmitted;
    const now = Date.now();
    const elapsed = now - faultClosedAtMs;
    const sample = elapsed >= 45_000 ? 3 : elapsed >= 25_000 ? 2 : elapsed >= 12_000 ? 1 : 0;
    const authoredWait = render?.windowRecoveryAuthoredWait;
    const assetId = authoredWait?.id ?? player.id;
    const mountedRoot = rendererOwner?._meshes?.get(assetId);
    const sectorPreparation = rendererOwner?._sectorBoundaryPreparations?.get(assetId);
    const authoredOwner = (mountedRoot || sectorPreparation?.boundary)?.userData;
    const authoredPhase = authoredOwner?.authoredPreparePhase;
    const authoredGpuLeg = authoredOwner?.authoredRecoveryGpuLeg;
    const key = [stage, retired, rebuilding, rebuilt, rebuildSucceeded, windowCanvasActive, covered, submitted, packetPaint?.tick, packetPreparation,
      renewal?.phase, renewal?.declined,
      sample, render?.windowRecoveryWait, authoredWait?.frame, authoredWait?.reason, authoredWait?.id,
      authoredWait?.layer, authoredPhase, authoredGpuLeg, sectorPreparation?.state].join('/');
    const progressKey = reportProgress + 'Key';
    if (window[progressKey] !== key) {
      window[progressKey] = key;
      const diagnostics = sf?.loop?.getDiagnostics?.();
      const lane = sf?.simLaneDiag?.();
      const blockedId = authoredWait?.id;
      const blockedEntity = state?.entities?.get(blockedId);
      const meshQueueHead = rendererOwner?._meshBuildQueueHead;
      window[reportProgress]({ atMs: now, stage, reason: render?.workerPictureStatus?.reason,
        retired, rebuilding, rebuilt, rebuildSucceeded, windowCanvasActive, covered, tick: state?.tick,
        ...(packetScope ? { pictureHost: picture?.hostKind, packetPaint, packetPreparation } : {}),
        ...(nativeSourceFault ? { renewal } : {}),
        worldSubmitted: render?.worldSubmittedFrames,
        windowDraw: {
          recoveryWait: render?.windowRecoveryWait,
          authoredWait,
          authoredPhase,
          authoredGpuLeg,
          journalGeneration: diagnostics?.windowRecoveryJournalGeneration,
          renderUpdates: diagnostics?.renderUpdates, lastFrameError: diagnostics?.lastFrameError,
          contextLost: rendererOwner?._contextLost, contextPending: render?.contextRecovery?.pending,
          ibl: render?.windowRecoveryIbl,
          environmentPending: rendererOwner?._environmentVariantAdmissionPending,
          orientationPending: rendererOwner?._orientationResizePending === true && !rendererOwner._orientationResizeReady,
          openingPhase: render?.openingFirstPicturePhase?.stage,
          openingHold: rendererOwner?._openingPictureHoldSinceMs != null,
          admissionHold: rendererOwner?._openingAdmissionHoldSinceMs != null,
          meshBuild: blockedId == null || mountedRoot ? undefined : {
            deferred: rendererOwner?._deferNoncriticalMeshStreaming === true,
            holdUntil: render?.firstFlightDeferredHoldUntil,
            required: rendererOwner?._windowRecoveryWaitScope?.requiredRows?.has(blockedId) === true,
            atHead: rendererOwner?._meshBuildQueue?.[meshQueueHead] === blockedId,
            sectorPreparation: sectorPreparation?.state,
            prewarmActive: sectorPreparation?.prewarm?.active,
            preparedStatus: sectorPreparation?.boundary?.userData?.authoredAssetState,
            previousFailures: blockedEntity?._meshBuildFailures,
            lastError: blockedEntity?._meshBuildLastError,
          },
          missingHold: rendererOwner?._openingMissingHoldSinceMs != null,
          openingMissing: render?.openingSubmissionPreSubmitValidation?.missingProgramKeys?.length,
          screen: state?.ui?.screenStack?.at(-1),
        },
        lane: { closed: lane?.closed, error: lane?.closeCauseMessage,
          command: lane?.workerClockCommandSequence, applied: lane?.workerClockLastAppliedCommandSequence,
          retainedRows: lane?.workerClockLastDiagnostics?.retainedRows,
          clockRequested: lane?.workerClockRequested },
      }).catch(() => {});
      const failure = (lane?.closed && lane.closeCauseMessage) || diagnostics?.presentationFailure?.message;
      if (failure) return { failure };
    }
    if (nativeSourceFault && (retired || rebuilding)) {
      return { failure: `The retained native context fell back at ${renewal?.phase ?? 'source validation'}` };
    }
    if (packetScope) {
      const receipt = picture?.receipt;
      const drawLine = receipt?.lineFrame?.attachment;
      const expectedSurface = nativeSourceFault
        ? canvas === window.__sfFaultedWorkerCanvas && packetPaint?.retainedContext === true && packetPaint.sourceToken > faultToken
        : canvas !== window.__sfFaultedWorkerCanvas && retired;
      if (!windowCanvasActive || !expectedSurface || packetPaint?.hostKind !== 'window-packet'
          || packetPaint.epoch !== packetScope.epoch || packetPaint.tick < packetScope.tick
          || receipt?.epoch !== packetPaint.epoch || receipt.sequence < packetPaint.sequence
          || receipt.coverageTick < packetPaint.tick || !(receipt.presentationSequence > (nativeSourceFault ? packetScope.presentationSequence : 0))
          || receipt.admissionGeneration !== packetScope.admission || receipt.lifecycleGeneration !== packetScope.lifecycle
          || receipt.playerId !== player.id || receipt.cameraFrame?.playerGeneration !== player.generation
          || receipt.cameraFrame?.sectorId !== packetScope.sectorId || receipt.cameraFrame?.enterSerial !== packetScope.enterSerial
          || drawLine?.attachmentId !== line.attachmentId || drawLine.sourceId !== player.id
          || drawLine.sourceGeneration !== player.generation || drawLine.targetId !== line.targetId
          || drawLine.targetGeneration !== line.targetGeneration || drawLine.remote !== false
          || covered || render.workerPictureRecovering || state.mode !== 'flight' || state.timeScale <= 0
          || state.tick <= tick || !canvas.isConnected || getComputedStyle(canvas).visibility !== 'visible') return false;
      const context = canvas.getContext('webgl2');
      if (!context || context.canvas !== canvas || context.isContextLost()
          || (nativeSourceFault && context !== window.__sfFaultedNativeContext)) return false;
      window.__sfRecoveredPacketSurface = { ...packetScope, playerId: player.id, playerGeneration: player.generation, canvas, context };
      return { atMs: now, tick: state.tick, timeScale: state.timeScale, packetPaint, receipt };
    }
    if (!marker?.windowRebuildSettledAtMs || render.workerPicture || render.workerPictureRecovering
        || state.mode !== 'flight' || state.timeScale <= 0 || state.tick <= tick
        || render.worldSubmittedFrames <= worldSubmitted || canvas !== render.renderer?.domElement
        || !canvas?.isConnected || !canvas.getClientRects().length
        || getComputedStyle(canvas).visibility !== 'visible'
        || covered
        || root?.userData?.presentationOccupantGeneration !== player.generation
        || root.userData.authoredAssetState !== 'authored' || !root.visible
        || attached?.attachmentId !== line.attachmentId || attached.targetId !== line.targetId
        || attached.targetGeneration !== line.targetGeneration
        || attached.sourceId !== player.id || attached.sourceGeneration !== player.generation) return false;
    return { atMs: Date.now(), tick: state.tick, worldSubmitted: render.worldSubmittedFrames,
      timeScale: state.timeScale, authoredAssetState: root.userData.authoredAssetState, handoff: marker };
  }, { faultClosedAtMs: fault.workerClosedAtMs ?? fault.sourceDetachedAtMs, tick: before.tick, player: before.player, line: before.line,
    generation: before.workerPicture.gpuHandoffs.at(-1).generation,
    nativeSourceFault, faultToken: fault.displacedByToken ?? null, reportProgress, worldSubmitted: before.worldSubmitted, packetScope: packetRecovery ? {
      epoch: before.workerPicture.active.epoch, tick: before.workerPicture.active.coverageTick,
      presentationSequence: before.workerPicture.active.presentationSequence,
      admission: before.workerPicture.active.admissionGeneration, lifecycle: before.workerPicture.active.lifecycleGeneration,
      sectorId: before.workerPicture.active.cameraFrame.sectorId, enterSerial: before.workerPicture.active.cameraFrame.enterSerial,
    } : null }, { timeout: 75_000 });
  const recovery = await consumePageConditionValue(recovered);
  if (recovery.failure) throw new Error(`Runtime closed before a recovered picture: ${recovery.failure}`);
  fault.recovered = recovery;
  await publishReport();
  if (!verifyLine) return;
  if (packetRecovery) {
    await exerciseRecoveredPacketLine(page, output, fault, publishReport);
    return;
  }
  const surface = await page.evaluate(readRecoveredSurface);
  assert.ok(surface, 'Recovery lost its visible graphics surface before the held-Line capture');
  await page.screenshot({ path: path.join(output, 'recovered-line.png'), timeout: 10_000 });
  assert.deepEqual(await page.evaluate(readRecoveredSurface), surface, 'Graphics surface changed during the held-Line capture');
  fault.heldFrame = 'recovered-line.png';

  await page.evaluate(() => {
    const { bus, state } = window.SF;
    bus.on('massline:throw', event => {
      if (event.cut?.accepted === true) {
        window.__sfRecoveredWindowThrow = { event, worldSubmitted: state.render.worldSubmittedFrames };
      }
    });
  });
  await page.keyboard.press('f');
  const cleared = await page.waitForFunction(({ tick, attachmentId, targetId, targetGeneration }) => {
    const witness = window.__sfRecoveredWindowThrow;
    const event = witness?.event;
    const { state } = window.SF;
    const render = state.render;
    if (event?.tick < tick || event?.payloadId !== targetId || event?.payloadGeneration !== targetGeneration
        || event.cut.attachmentId !== attachmentId || render.combatLine?.tether || render.workerPicture
        || render.worldSubmittedFrames <= witness.worldSubmitted || state.tick <= event.tick
        || render.workerPictureRecovering || document.querySelector('#sf-world-hold, #sf-focus-pause')
        || render.contextRecovery?.pending || render.renderer?.getContext?.()?.isContextLost() !== false
        || document.getElementById('gl-canvas') !== render.renderer?.domElement) return false;
    return { atMs: Date.now(), tick: state.tick, worldSubmitted: render.worldSubmittedFrames, event };
  }, { tick: fault.recovered.tick, ...before.line }, { timeout: 9_000 });
  fault.cleared = await consumePageConditionValue(cleared);
  await publishReport();
  assert.deepEqual(await page.evaluate(readRecoveredSurface), surface, 'Graphics surface changed before the throw capture');
  await page.screenshot({ path: path.join(output, 'recovered-line-cleared.png'), timeout: 10_000 });
  assert.deepEqual(await page.evaluate(readRecoveredSurface), surface, 'Graphics surface changed during the throw capture');
  fault.clearedFrame = 'recovered-line-cleared.png';
}

async function exerciseRecoveredPacketLine(page, output, fault, publishReport) {
  const { before, recovered } = fault;
  async function capture(file, minimumFrame, attached) {
    const matches = sample => {
      if (!(sample?.receipt.presentationSequence >= minimumFrame)) return false;
      const line = sample.receipt.lineFrame.attachment;
      return attached ? line?.attachmentId === before.line.attachmentId && line.remote === false
        && line.sourceId === before.player.id && line.sourceGeneration === before.player.generation
        && line.targetId === before.line.targetId && line.targetGeneration === before.line.targetGeneration : line === null;
    };
    // Screenshot encoding may take longer than a live receipt's freshness budget.
    // Pause the diagnostic image only. Recovery and the physical input run live.
    const hold = 'probe:continue-handback-capture';
    const bracket = { file, status: 'holding' };
    (fault.captureBrackets ??= []).push(bracket);
    await page.evaluate(key => window.SF.ctx.timeEffects.set(key, { scale: 0 }), hold);
    try {
      await consumePageConditionValue(await page.waitForFunction(() => window.SF.state.timeScale === 0,
        null, { timeout: 3000, polling: 50 }));
      const first = await page.evaluate(readRecoveredSurface, true);
      bracket.before = first?.receipt ?? null;
      assert.ok(matches(first), 'Expected the exact held packet Line before compositor capture');
      await page.screenshot({ path: path.join(output, file), timeout: 10_000 });
      const last = await page.evaluate(readRecoveredSurface, true);
      bracket.after = last?.receipt ?? null;
      assert.ok(matches(last) && last.width === first.width && last.height === first.height
        && last.receipt.presentationSequence >= first.receipt.presentationSequence,
      'Expected the same packet surface and Line after the held compositor capture');
      bracket.status = 'captured';
      return { first: first.receipt, last: last.receipt };
    } finally {
      await page.evaluate(key => window.SF.ctx.timeEffects.clear(key), hold).catch(() => {});
    }
  }
  fault.heldCapture = await capture('recovered-line.png', recovered.receipt.presentationSequence, true);
  fault.heldFrame = 'recovered-line.png';
  await publishReport();
  await page.evaluate(({ attachmentId, targetId, targetGeneration }) => {
    const { bus, state } = window.SF;
    bus.on('massline:throw', event => {
      if (event.cut?.accepted === true && event.cut.attachmentId === attachmentId
          && event.payloadId === targetId && event.payloadGeneration === targetGeneration) {
        window.__sfRecoveredWindowThrow = { event, receipt: state.render.workerPicture?.receipt };
      }
    });
  }, before.line);
  await consumePageConditionValue(await page.waitForFunction(({ sequence, coverageTick, id }) => {
    const { state } = window.SF;
    const render = state.render;
    const proof = window.__sfRecoveredPacketSurface;
    const receipt = render.workerPicture?.receipt;
    return state.mode === 'flight' && state.timeScale > 0 && !render.workerPictureRecovering
      && render.workerPicture?.hostKind === 'window-packet' && proof?.canvas === document.getElementById('gl-canvas')
      && receipt?.presentationSequence > sequence && receipt.coverageTick > coverageTick
      && receipt.lineFrame?.attachment?.attachmentId === id;
  }, { sequence: fault.heldCapture.last.presentationSequence, coverageTick: fault.heldCapture.last.coverageTick,
    id: before.line.attachmentId }, { timeout: 5000, polling: 50 }));
  await page.keyboard.press('f');
  const cleared = await page.waitForFunction(({ tick, line }) => {
    const witness = window.__sfRecoveredWindowThrow;
    const event = witness?.event;
    const { state } = window.SF;
    const { render } = state;
    const paint = window.__sfRecoveredPacketSurface;
    const receipt = render.workerPicture?.receipt;
    if (!event || event.tick < tick || event.payloadId !== line.targetId || event.payloadGeneration !== line.targetGeneration
        || event.cut.attachmentId !== line.attachmentId || render.combatLine?.tether || state.mode !== 'flight'
        || render.workerPicture?.hostKind !== 'window-packet' || render.workerPictureRecovering
        || !paint || paint.canvas !== document.getElementById('gl-canvas') || paint.context.isContextLost()
        || document.querySelector('#sf-world-hold, #sf-focus-pause') || receipt?.lineFrame?.attachment !== null
        || receipt.epoch !== paint.epoch || receipt.admissionGeneration !== paint.admission
        || receipt.lifecycleGeneration !== paint.lifecycle || receipt.playerId !== paint.playerId
        || receipt.cameraFrame?.playerGeneration !== paint.playerGeneration
        || receipt.cameraFrame?.sectorId !== paint.sectorId || receipt.cameraFrame?.enterSerial !== paint.enterSerial
        || !(receipt.coverageTick >= event.tick) || !(receipt.presentationSequence > witness.receipt?.presentationSequence)) return false;
    return { atMs: Date.now(), tick: state.tick, event, receipt };
  }, { tick: recovered.tick, line: before.line }, { timeout: 9_000 });
  fault.cleared = await consumePageConditionValue(cleared);
  await publishReport();
  fault.clearedCapture = await capture('recovered-line-cleared.png', fault.cleared.receipt.presentationSequence, false);
  fault.clearedFrame = 'recovered-line-cleared.png';
}
