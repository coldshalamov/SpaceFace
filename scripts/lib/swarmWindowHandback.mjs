import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startBoundedDiagnosticTrace } from './boundedDiagnosticTrace.mjs';

function readPicture({ includeSourceDiagnostics, mark, packetHandback }) {
  const sf = window.SF;
  const state = sf.state;
  const render = state.render;
  const canvas = document.getElementById('gl-canvas');
  const picture = render.workerPicture;
  const nativePacket = packetHandback && picture?.hostKind === 'window-packet';
  const receipt = nativePacket ? picture.receipt : null;
  const root = sf.registry?.get?.('render')?._meshes?.get(state.playerId);
  const context = nativePacket ? canvas?.getContext('webgl2') : render.renderer?.getContext?.();
  const player = state.entities.get(state.playerId);
  const hold = document.querySelector('#sf-world-hold, #sf-focus-pause');
  const lane = includeSourceDiagnostics ? sf.simLaneDiag?.() : null;
  const packet = lane?.combatDrawPackets;
  const pose = lane?.poseTable;
  const frameRing = includeSourceDiagnostics ? state.frameTruth?.frames : null;
  const frameFields = ['tick', 'rawFrameDtMs', 'callbackMs', 'presentMs', 'applyMs', 'replyAgeMs'];
  const recentFrames = [];
  if (frameRing) {
    const count = Math.min(frameRing.count, 32);
    for (let offset = count; offset > 0; offset--) {
      const index = (frameRing.write + frameRing.size - offset) % frameRing.size;
      recentFrames.push(Object.fromEntries(frameFields.map(field => [field, frameRing.columns[field]?.[index] ?? null])));
    }
  }
  if (mark) {
    performance.mark(mark, { detail: { tick: state.tick, cover: hold?.id ?? null,
      packetTick: packet?.tick ?? null, sampledTransferTick: packet?.sampledTransfer?.coverageTick ?? null } });
    performance.clearMarks(mark);
  }
  const surfaces = window.__sfSwarmHandbackSurfaces ??= { ids: new WeakMap(), next: 1 };
  if (canvas && !surfaces.ids.has(canvas)) surfaces.ids.set(canvas, surfaces.next++);
  return {
    atMs: Date.now(),
    mode: state.mode,
    run: { kind: state.run?.kind, arenaId: state.run?.arenaId, wave: state.run?.wave },
    sectorId: state.world?.currentSectorId,
    enterSerial: state.world?.enterSerial,
    timeScale: state.timeScale,
    tick: state.tick,
    player: { id: state.playerId, generation: player?.occupantGeneration, pose: root?.position.toArray(),
      authored: root?.visible === true && root.userData.authoredAssetState === 'authored'
        && root.userData.presentationOccupantGeneration === player?.occupantGeneration },
    submitted: render.worldSubmittedFrames ?? 0,
    presentedContextGeneration: render.presentedContextGeneration,
    journalGeneration: sf.loop?.getDiagnostics?.()?.windowRecoveryJournalGeneration ?? null,
    worker: !!render.workerPicture,
    pictureHost: picture?.hostKind ?? null,
    ...(packetHandback ? {
      packetPaint: render.workerPictureHandback ?? null,
      packetReceipt: receipt ? {
        epoch: receipt.epoch, sequence: receipt.sequence, tick: receipt.coverageTick,
        frame: receipt.presentationSequence, playerId: receipt.playerId,
        generation: receipt.cameraFrame?.playerGeneration,
        focus: [receipt.cameraFrame?.focusX, receipt.cameraFrame?.focusZ],
      } : null,
    } : {}),
    recovering: render.workerPictureRecovering === true,
    stage: render.workerPictureStatus?.status,
    reason: render.workerPictureStatus?.reason,
    wait: render.windowRecoveryWait,
    authoredWait: render.windowRecoveryAuthoredWait,
    handoff: render.workerPictureGpuHandoffs?.at(-1),
    cover: hold != null,
    coverId: hold?.id ?? null,
    ...(includeSourceDiagnostics ? { sources: {
      packet: packet ? { mode: packet.mode, epoch: packet.epoch, tick: packet.tick, ageMs: packet.ageMs,
        accepted: packet.accepted, stale: packet.stale, invalid: packet.invalid,
        latestTransfer: packet.latestTransfer, sampledTransfer: packet.sampledTransfer } : null,
      pose: pose ? { mode: pose.mode, active: pose.active, tick: pose.tick, ageMs: pose.ageMs,
        transferArrivals: pose.transferArrivals } : null,
      recentFrames,
    } } : {}),
    contextGeneration: render.contextRecovery?.generation ?? null,
    native: !!(context && !context.isContextLost()
      && (nativePacket ? context.canvas === canvas : !render.contextRecovery?.pending && canvas === render.renderer?.domElement)
      && canvas?.isConnected
      && canvas.getClientRects().length && getComputedStyle(canvas).visibility === 'visible'),
    surface: canvas ? surfaces.ids.get(canvas) : null,
    failure: sf.loop?.getDiagnostics?.()?.presentationFailure?.message ?? null,
  };
}

async function within(work, ms, message) {
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export async function exerciseSwarmWindowHandback(page, outputDir, arm, { traceWindow = false, packetHandback = false } = {}) {
  const fault = arm.windowHandback = {
    method: 'picture-worker-self-close', destination: packetHandback ? 'window-packet' : 'window-legacy', progress: [],
  };
  const read = (timeout = 4000, includeSourceDiagnostics = false, boundary = null) =>
    within(page.evaluate(readPicture, { includeSourceDiagnostics, mark: traceWindow && boundary, packetHandback }),
      timeout, 'Swarm picture snapshot timed out');
  let trace;
  let traceSession;
  let cpuProfileStarted = false;
  function armWindowTrace(sample) {
    if (!traceWindow || trace) return;
    fault.trace = { startTick: sample.tick, startFrame: sample.submitted };
    trace = (async () => {
      traceSession = await page.context().newCDPSession(page);
      const finish = await startBoundedDiagnosticTrace(traceSession, ['blink.user_timing', 'devtools.timeline', 'toplevel',
        'gpu', 'viz', 'disabled-by-default-v8.gc'], {
        streamFormat: 'proto', requirePageEndMark: false, bufferSizeInKb: 8 * 1024, maxBytes: 20 * 1024 * 1024,
      });
      try {
        await within(traceSession.send('Profiler.enable'), 3000, 'Window CPU profiler enable timed out');
        await within(traceSession.send('Profiler.setSamplingInterval', { interval: 1000 }), 3000,
          'Window CPU sampling interval timed out');
        await within(traceSession.send('Profiler.start'), 3000, 'Window CPU profiler start timed out');
        cpuProfileStarted = true;
      } catch (error) {
        fault.trace.cpuError = error.message;
      }
      return finish;
    })().catch(error => { fault.trace.error = error.message; });
  }
  try {
    const before = fault.before = await read();
    assert.ok(before.worker && before.stage === 'worker' && before.mode === 'flight'
      && (!packetHandback || before.pictureHost === 'worker')
      && !before.cover && before.timeScale > 0 && before.run.kind === 'survival'
      && before.run.arenaId && before.sectorId && Number.isSafeInteger(before.enterSerial)
      && before.player.generation > 0, 'Swarm must have an active worker picture and exact player life');
    const workers = page.workers().filter(worker => new URL(worker.url()).pathname.endsWith('/pictureBrowserWorker.js'));
    assert.equal(workers.length, 1, 'exact mounted picture worker must belong to this page');
    const worker = workers[0];
    const closed = Promise.withResolvers();
    const onClose = () => closed.resolve(Date.now());
    worker.once('close', onClose);
    try {
      fault.requestedAtMs = Date.now();
      fault.closedAtMs = await within((async () => {
        const name = await worker.evaluate(() => {
          if (self.name === 'spaceface-picture') setTimeout(() => self.close(), 0);
          return self.name;
        });
        assert.equal(name, 'spaceface-picture');
        return closed.promise;
      })(), 5000, 'Swarm picture worker did not acknowledge the targeted close');
    } finally {
      worker.off('close', onClose);
    }

    const sameScope = sample => sample.mode === 'flight'
      && sample.run.kind === before.run.kind && sample.run.arenaId === before.run.arenaId
      && sample.run.wave === before.run.wave
      && sample.sectorId === before.sectorId && sample.enterSerial === before.enterSerial
      && sample.player.id === before.player.id && sample.player.generation === before.player.generation;
    const healthy = (sample, captureHeld = false) => {
      if (!sameScope(sample) || !sample.native || sample.recovering || sample.cover
          || (captureHeld ? sample.timeScale !== 0 : !(sample.timeScale > 0))) return false;
      if (!packetHandback) return !sample.worker && sample.player.authored;
      const { packetPaint: paint, packetReceipt: receipt } = sample;
      return sample.pictureHost === 'window-packet' && paint?.hostKind === 'window-packet'
        && receipt?.epoch === paint.epoch && receipt.sequence >= paint.sequence && receipt.tick >= paint.tick
        && receipt.frame > 0 && receipt.playerId === sample.player.id
        && receipt.generation === sample.player.generation && receipt.focus.every(Number.isFinite);
    };
    let lastProgress;
    let heldStart;
    async function waitForPicture(ms, accept, message) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        const sample = fault.last = await read(Math.min(4000, Math.max(1, deadline - Date.now())));
        const progress = [sample.stage, sample.cover, sample.native, sample.player.authored,
          sample.pictureHost, sample.packetPaint?.tick,
          sample.submitted > before.submitted, sample.wait, sample.journalGeneration,
          sample.authoredWait?.reason, sample.authoredWait?.id, sample.authoredWait?.layer,
          sample.authoredWait?.ownerStatus, sample.failure].join('/');
        if (progress !== lastProgress) {
          lastProgress = progress;
          if (fault.progress.length === 24) fault.progress.splice(1, 1);
          fault.progress.push(sample);
        }
        if (sample.wait === 'paint') armWindowTrace(sample);
        if (sample.failure) throw new Error(sample.failure);
        if (accept(sample)) return sample;
        await sleep(25);
      }
      throw new Error(message);
    }
    fault.recovered = await waitForPicture(Math.max(1, fault.requestedAtMs + 65_000 - Date.now()), sample => {
      // Handback stops the authority clock without changing the player's requested pace.
      if (sameScope(sample) && sample.recovering && sample.cover) {
        if (heldStart?.tick !== sample.tick) heldStart = sample;
        else if (sample.atMs - heldStart.atMs >= 50) fault.held ??= heldStart;
      } else heldStart = null;
      if (!fault.held || !healthy(sample)) return false;
      if (packetHandback) return sample.surface !== before.surface && sample.packetPaint.tick >= fault.held.tick;
      return sample.handoff?.windowRebuildSucceeded === true
        && sample.handoff.generation === before.handoff?.generation
        && sample.submitted > Math.max(before.submitted, fault.held.submitted);
    }, 'Covered Swarm recovery never produced a fresh authored window picture');

    const image = path.join(outputDir, 'swarm-window-handback.png');
    const first = fault.recovered;
    const sameSurface = (sample, captureHeld = false) => healthy(sample, captureHeld) && sample.surface === first.surface
      && (packetHandback ? sample.packetPaint.epoch === first.packetPaint.epoch
        && sample.packetPaint.sequence === first.packetPaint.sequence : sample.contextGeneration === first.contextGeneration);
    const moved = (sample, origin) => {
      if (!sameSurface(sample)) return false;
      if (packetHandback) {
        const a = sample.packetReceipt;
        const b = origin.packetReceipt;
        return a.frame > b.frame && a.tick > b.tick && a.sequence > b.sequence
          && a.focus.some((axis, index) => Math.abs(axis - b.focus[index]) > 0.01);
      }
      return sample.submitted > origin.submitted && sample.tick > origin.tick && !!sample.player.pose && !!origin.player.pose
        && sample.player.pose.some((axis, index) => Math.abs(axis - origin.player.pose[index]) > 0.01);
    };
    armWindowTrace(first);
    if (trace) await trace;
    const thrustBefore = fault.thrustBefore = await read(4000, true, 'sf.handback.thrust.before');
    assert.ok(sameSurface(thrustBefore), 'Recovered Swarm surface changed before thrust');
    try {
      await within(page.keyboard.down('w'), 2000, 'Swarm thrust press timed out');
      fault.thrustFirst = await waitForPicture(4000, sample => moved(sample, thrustBefore), 'Swarm thrust produced no first moving picture');
      fault.thrustSecond = await waitForPicture(4000, sample => moved(sample, fault.thrustFirst), 'Swarm thrust produced no second moving picture');
    } finally {
      await within(page.keyboard.up('w'), 2000, 'Swarm thrust release timed out');
    }
    if (packetHandback) {
      const liveStart = fault.liveStart = await read();
      assert.ok(sameSurface(liveStart), 'Recovered packet window changed before the live interval');
      await sleep(2400);
      const liveEnd = fault.liveEnd = await read(4000, true);
      fault.cadence = await within(page.evaluate(({ startMs, endMs, startTick, endTick, scale }) => {
        const frames = (window.__adaptivePaceFrames ?? []).filter(frame => frame.owner === 'worker'
          && frame.at + performance.timeOrigin >= startMs && frame.at + performance.timeOrigin <= endMs);
        const arrivals = frames.map(frame => frame.at + performance.timeOrigin);
        const gaps = arrivals.map((at, index) => at - (arrivals[index - 1] ?? startMs));
        gaps.push(endMs - (arrivals.at(-1) ?? startMs));
        const durationMs = endMs - startMs;
        return { durationMs, submissions: frames.length, submissionsPerSecond: frames.length * 1000 / durationMs,
          worldPaceOfRequested: (endTick - startTick) * 1000 / (60 * scale * durationMs),
          gapsAtLeast50Ms: gaps.filter(gap => gap >= 50).length, maxGapMs: Math.max(...gaps) };
      }, { startMs: liveStart.atMs, endMs: liveEnd.atMs, startTick: liveStart.tick, endTick: liveEnd.tick,
        scale: liveStart.timeScale }), 4000, 'Window submission sample timed out');
      assert.ok(sameSurface(liveEnd), 'Recovered packet window stalled before screenshot collection');
      await within(page.evaluate(() => window.SF.ctx.timeEffects.set('probe:handback-picture', { scale: 0 })),
        3000, 'Handback capture pose could not be held');
    }
    try {
      const captureBefore = fault.captureBefore = packetHandback
        ? await waitForPicture(3000, sample => sameSurface(sample, true), 'Held packet window disappeared before screenshot')
        : await read(4000, true, 'sf.handback.capture.before');
      assert.ok(sameSurface(captureBefore, packetHandback), 'Recovered Swarm surface changed before screenshot');
      await page.screenshot({ path: image, timeout: 8000 });
      fault.screenshot = image;
      const captureAfter = fault.captureAfter = await read(4000, true, 'sf.handback.capture.after');
      assert.ok(sameSurface(captureAfter, packetHandback), 'Recovered Swarm surface changed during screenshot');
    } finally {
      if (packetHandback) await within(page.evaluate(() => window.SF.ctx.timeEffects.clear('probe:handback-picture')),
        1000, 'Handback capture pose did not release').catch(() => {});
    }
    fault.pass = true;
    return fault;
  } catch (error) {
    fault.failure = error.message;
    throw error;
  } finally {
    if (trace) {
      try {
        const finish = await trace;
        if (cpuProfileStarted) {
          try {
            const { profile } = await within(traceSession.send('Profiler.stop'), 5000, 'Window CPU profiler stop timed out');
            const output = path.join(outputDir, 'swarm-window-handback.cpuprofile');
            await writeFile(output, JSON.stringify(profile));
            fault.trace.cpuProfile = output;
          } catch (error) {
            fault.trace.cpuError = error.message;
          }
        }
        if (finish) {
          const { nativeTrace, bytes } = await finish();
          const output = path.join(outputDir, 'swarm-window-handback.pftrace');
          await writeFile(output, nativeTrace);
          Object.assign(fault.trace, { output, bytes });
        }
      } catch (error) {
        fault.trace.error = error.message;
      } finally {
        await traceSession?.detach().catch(() => {});
      }
    }
  }
}
