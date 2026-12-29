import { launchVisualBrowser, openVisualFlight } from './lib/visualProbeFlight.mjs';
import { withPlaywrightDeadline } from './lib/playwrightCspPolling.mjs';
import { createShipMeshIdentityObserver } from './lib/shipMeshIdentityDiagnostics.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { collectPageIssues, summarizeIssues } from './lib/browser-issues.mjs';
import { loadPlaywright } from './lib/load-playwright.mjs';
import { finalizeVisualProbeResources } from './lib/visualProbeCleanup.mjs';
import { acquireVisualProbeServer } from './lib/visualProbeServer.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
// Default samples 75 fresh presentations after warmup. --endurance retains the
// original 300+ inspected-frame requirement, 360-frame sweep and long admission drain.
const endurance = process.argv.includes('--endurance');
const DEFAULT_FRAMES = endurance ? 360 : 90;
const DEFAULT_WARMUP_FRAMES = endurance ? 45 : 15;
const DEFAULT_MIN_INSPECTED_FRAMES = endurance ? 300 : 75;
const DEFAULT_RESOLVE_FRAME_CAP = 1800;
const DEFAULT_RESOLVE_MS = endurance ? 360_000 : 90_000;
const DEFAULT_PENDING_GRACE_FRAMES = 120;
const PRESENTATION_STALL_MS = 30_000;
const PROTOCOL_GRACE_MS = 5000;
// Software WebGL on a shared runner can take over two seconds per frame.
// Keep the full sample and fail a stopped renderer well before the overall limit.
const normalSampleMs = process.env.GITHUB_ACTIONS === 'true' ? 360_000 : 180_000;
const SAMPLE_MS = readIntArg('--sample-ms', endurance ? 600_000 : normalSampleMs);
const PLAYER_LOD_SETTLE_FRAMES = 30;
const PLAYER_READABLE_SCREEN_RADIUS_PX = 80;
const PLAYER_MIN_VISIBLE_AUTHORED_SURFACES = 8;
// V5 carries 17 semantic materials and 33 texture bindings, then consolidates them into five
// stable LOD0 authored draw surfaces. Keep the modular floor at eight while requiring every one
// of those production whole-ship surfaces to remain visible.
const PLAYER_WHOLE_SHIP_MIN_VISIBLE_AUTHORED_SURFACES = 5;
const AUTHORED_BODY_PROOF = Object.freeze({
  minSurfaceCount: 1,
  minRadiusRatio: 0.20,
  minDiagonalRatio: 0.50,
  minBodyToReadabilityDiagonalRatio: 0.35,
  minPlayerScreenRadiusPx: 18,
});
// D224 serial-route allowance: on the software-GL CI runner (no KHR_parallel_shader_compile) the
// playable-flight gate waits behind serial shader compilation while the authored admission queue
// drains one compile batch per presented frame — measured environment work, not the verdict. The
// 90 s default was sized for a faster host; the stability assertions after this wait are
// unchanged, and --flight-timeout / SF_VISUAL_STABILITY_FLIGHT_MS still override per route.
const DEFAULT_FLIGHT_START_TIMEOUT_MS = 180000;
const WIDTH = readIntArg('--width', 1440);
const HEIGHT = readIntArg('--height', 900);
const FRAME_COUNT = readIntArg('--frames', Number(process.env.SF_VISUAL_STABILITY_FRAMES) || DEFAULT_FRAMES);
const WARMUP_FRAMES = Math.min(readIntArg('--warmup-frames', DEFAULT_WARMUP_FRAMES), Math.max(0, FRAME_COUNT - 1));
const RESOLVE_FRAME_CAP = readIntArg('--resolve-frames',
  Number(process.env.SF_VISUAL_STABILITY_RESOLVE_FRAMES) || DEFAULT_RESOLVE_FRAME_CAP);
const RESOLVE_MS = readIntArg('--resolve-ms',
  Number(process.env.SF_VISUAL_STABILITY_RESOLVE_MS) || DEFAULT_RESOLVE_MS);
const PENDING_GRACE_FRAMES = readIntArg('--pending-grace',
  Number(process.env.SF_VISUAL_STABILITY_GRACE_FRAMES) || DEFAULT_PENDING_GRACE_FRAMES);
const SF_BOOT_TIMEOUT_MS = readIntArg('--boot-timeout', Number(process.env.SF_VISUAL_STABILITY_BOOT_MS) || 90000);
const FLIGHT_START_TIMEOUT_MS = readIntArg('--flight-timeout',
  Number(process.env.SF_VISUAL_STABILITY_FLIGHT_MS) || DEFAULT_FLIGHT_START_TIMEOUT_MS);

if (import.meta.url === pathToFileURL(resolve(process.argv[1] || '')).href) {
  const { chromium } = await loadPlaywright();
  let server = null;
  let browser = null;
  let probeError = null;
  let observerModules;

  try {
    const requestedBaseUrl = process.env.SF_PROBE_URL || '';
    server = await acquireVisualProbeServer({ explicitUrl: requestedBaseUrl, root: ROOT });
    browser = await launchVisualBrowser(chromium);
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
    const pageIssues = collectPageIssues(page, { includeWarnings: true, ignoreProbeWarnings: true });

    const log = message => console.error(`[ship-stability] ${message}`);
    await openVisualFlight(page, server.baseUrl, {
      bootTimeout: SF_BOOT_TIMEOUT_MS, flightTimeout: FLIGHT_START_TIMEOUT_MS, log,
      onLaunch() { observerModules = prepareShipObserver(page); },
    });
    log(`sampling ${FRAME_COUNT} submitted frames (${WARMUP_FRAMES} warmup)`);
    const stability = await watchVisualStability(page, {
      observerModules,
      frames: FRAME_COUNT,
      warmupFrames: WARMUP_FRAMES,
      minInspectedFrames: DEFAULT_MIN_INSPECTED_FRAMES,
      pendingGraceFrames: PENDING_GRACE_FRAMES,
      resolveFrameCap: RESOLVE_FRAME_CAP,
      resolveMs: RESOLVE_MS,
      sampleMs: SAMPLE_MS,
      playerLodSettleFrames: PLAYER_LOD_SETTLE_FRAMES,
      playerReadableScreenRadiusPx: PLAYER_READABLE_SCREEN_RADIUS_PX,
      playerMinVisibleAuthoredSurfaces: PLAYER_MIN_VISIBLE_AUTHORED_SURFACES,
      playerWholeShipMinVisibleAuthoredSurfaces: PLAYER_WHOLE_SHIP_MIN_VISIBLE_AUTHORED_SURFACES,
      authoredBodyProof: AUTHORED_BODY_PROOF,
    }, pageIssues);
    const errorIssues = pageIssues.errorIssues();
    const ok = stability.failures.length === 0 && errorIssues.length === 0;
    console.log(JSON.stringify({
      ok,
      baseUrl: server.baseUrl,
      viewport: { width: WIDTH, height: HEIGHT },
      frames: FRAME_COUNT,
      warmupFrames: WARMUP_FRAMES,
      resolveFrameCap: RESOLVE_FRAME_CAP,
      resolveMs: RESOLVE_MS,
      pendingGraceFrames: PENDING_GRACE_FRAMES,
      stability,
      pageErrors: summarizeIssues(errorIssues),
    }, null, 2));
    if (!ok) process.exitCode = 1;
  } catch (error) {
    probeError = error;
  } finally {
    if (observerModules) void observerModules.then(handle => handle.dispose()).catch(() => {});
    await finalizeVisualProbeResources({ browser, server, primaryError: probeError });
  }
}

function loadObserverModules() {
  return Promise.all([import('three'), import('../src/render/renderer.js'),
    import('../src/render/entityMeshVisibility.js'), import('../src/render/frameCoordinates.js')]);
}

// Start imports while the title page is responsive. Keep a handle to the game's
// actual modules, never an early scene, entity, or frame. Do not delay Launch.
export function prepareShipObserver(page) {
  const pending = page.evaluateHandle(loadObserverModules);
  // Launch itself can fail before sampling awaits this same promise.
  void pending.catch(() => {});
  return pending;
}

// Playwright serializes a callback rather than its lexical imports. Both functions below are
// repository-controlled source, never page/user strings. Compile the closure on the Node side.
export function bindShipMeshIdentityObserver(sample) {
  return new Function('options', `const createShipMeshIdentityObserver = ${createShipMeshIdentityObserver.toString()};
    const loadObserverModules = ${loadObserverModules.toString()}; return (${sample.toString()})(options);`);
}

// A blocked page cannot run its own timers or answer a final diagnostic query.
// Keep the last inspected picture on the host without pausing the render loop.
export async function watchVisualStability(page, options, pageIssues) {
  const progressPrefix = '[ship-stability:frame] ';
  let last = { phase: options.observerModules ? 'awaiting prepared modules' : 'starting observer', sampled: 0 };
  let watchdog, refresh;
  const stalled = new Promise((_, reject) => {
    const stop = () => reject(new Error('Ship stability stopped receiving fresh frames'));
    refresh = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(stop, PRESENTATION_STALL_MS + PROTOCOL_GRACE_MS);
    };
    refresh();
  });
  function progress(message) {
    if (message.type() !== 'debug' || !message.text().startsWith(progressPrefix)) return;
    let update;
    try { update = JSON.parse(message.text().slice(progressPrefix.length)); } catch { return; }
    // Setup reports locate a stall before the first sample. Only a newer
    // inspected picture can restart the inactivity timer.
    if (update?.sampled === 0 && last.sampled === 0) {
      last = update;
      return;
    }
    if (!Number.isSafeInteger(update?.submitted) || update.submitted <= (last.submitted ?? 0)) return;
    last = update;
    refresh();
  }
  try {
    page.on('console', progress);
    return await withPlaywrightDeadline(options.sampleMs + (options.resolveMs ?? 0) + PROTOCOL_GRACE_MS,
      () => new Error('Ship stability sampling exceeded its presentation and resolution budgets'),
      () => Promise.race([stalled, sampleVisualStability(page, { ...options, progressPrefix })]));
  } catch (error) {
    const pageErrors = summarizeIssues(pageIssues?.errorIssues());
    throw new Error(`${error.message}. Last progress: ${JSON.stringify({ ...last, pageErrors })}`, { cause: error });
  } finally {
    clearTimeout(watchdog);
    page.off('console', progress);
  }
}

export async function sampleVisualStability(page, options) {
  // A slow import stays inside the original sample and inactivity deadlines.
  const observerModules = options.observerModules && await options.observerModules;
  return page.evaluate(bindShipMeshIdentityObserver(async ({
    observerModules,
    frames,
    warmupFrames,
    minInspectedFrames,
    pendingGraceFrames,
    resolveFrameCap,
    resolveMs,
    sampleMs,
    stallMs,
    progressPrefix,
    playerLodSettleFrames,
    playerReadableScreenRadiusPx,
    playerMinVisibleAuthoredSurfaces,
    playerWholeShipMinVisibleAuthoredSurfaces,
    authoredBodyProof,
  }) => {
    const failures = [];
    const unresolved = [];
    const tracks = new Map();
    const observeMeshIdentity = createShipMeshIdentityObserver();
    const plannedInspectedFrames = Math.max(0, frames - warmupFrames);
    let inspectedFrameCount = 0;
    let maxShipCount = 0;
    let finalShips = [];
    const wallNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now());

    // Record which pipeline-compile route this context took — the same check the renderer's own
    // queue pacer (makeGpuQueuePacer) makes. No KHR_parallel_shader_compile means every admission
    // unit pays a presented-frame wait plus a synchronous gl.finish() drain: diagnostic context for
    // how long `compiling-pipelines` legitimately spans on this host, not a verdict input.
    const bootRender = (window.SF && window.SF.state && window.SF.state.render) || null;
    const stage = phase => {
      if (progressPrefix) console.debug(progressPrefix + JSON.stringify({
        phase, sampled: 0, tick: window.SF?.state?.tick, worldSubmittedFrames: bootRender?.worldSubmittedFrames,
      }));
    };
    stage('checking graphics context');
    const bootRenderer = bootRender && bootRender.renderer || null;
    let serialCompileRoute = !!(bootRender && bootRender.gpu
      && (bootRender.gpu.software === true || bootRender.gpu.tier === 'software'));
    if (!serialCompileRoute) {
      try {
        let parallel = bootRenderer && bootRenderer.extensions
          && typeof bootRenderer.extensions.get === 'function'
          ? bootRenderer.extensions.get('KHR_parallel_shader_compile')
          : null;
        if (!parallel) {
          const gl = bootRenderer && typeof bootRenderer.getContext === 'function'
            ? bootRenderer.getContext()
            : null;
          parallel = gl && typeof gl.getExtension === 'function'
            ? gl.getExtension('KHR_parallel_shader_compile')
            : null;
        }
        serialCompileRoute = !parallel;
      } catch (_) {
        serialCompileRoute = true;
      }
    }

    // Load the same modules as the running game. A second copy of the draw registry
    // would report every occupant as unsubmitted.
    stage(observerModules ? 'using prepared modules' : 'loading observer modules');
    const [THREE, { isOnLiveCameraView, entityVisualCullRadius, isEntityAuthoredUpgradeRelevant,
      isEntityRenderRelevant, resolveWorldPresentationEntity }, { bodyDrawn, isAuthoredPendingStatus }, { readFrameOrigin }] =
      observerModules ?? await loadObserverModules();
    stage('waiting for first inspection');
    const frustum = new THREE.Frustum();
    const viewProjection = new THREE.Matrix4();
    const geometryRadii = new WeakMap();
    const offscreenPending = new Map();

    if (plannedInspectedFrames < minInspectedFrames) {
      fail(null, null, 'insufficient-inspected-frames', { inspectedFrameCount: plannedInspectedFrames, minInspectedFrames });
    }

    const sampleFrame = (frame) => {
      const ships = captureShips(frame);
      maxShipCount = Math.max(maxShipCount, ships.length);
      finalShips = ships;
      if (frame >= warmupFrames) inspectFrame(frame, ships);
      if (progressPrefix) {
        const pending = unresolvedTrack(frame + 1)?.lastShip;
        const failure = failures[0];
        console.debug(progressPrefix + JSON.stringify({
          phase: frame + 1 < frames ? 'sampling' : pending ? 'resolving' : 'finishing',
          sampled: frame + 1, submitted: lastSubmission, tick: window.SF?.state?.tick,
          pending: pending && { id: pending.id, state: pending.authoredState, preparation: pending.authoredPreparePhase },
          firstFailure: failure && { frame: failure.frame, id: failure.ship?.id, reason: failure.reason },
        }));
      }
    };

    // Only extend the sample for a hull still missing from the current picture.
    const unresolvedTrack = frame => {
      for (const track of tracks.values()) {
        if (!track.sawTerminal && track.lastFrame === frame - 1) return track;
      }
    };

    // Wait on the renderer's real submit counter. A parked tab or a stopped game
    // must never earn repeated "stable" samples of one picture. Timers only check the deadline.
    let lastSubmission = 0;
    const nextPresentation = async deadline => {
      const stallAt = wallNow() + stallMs;
      while (wallNow() < Math.min(deadline, stallAt)) {
        const submitted = window.SF?.state?.render?.worldSubmittedFrames;
        if (Number.isSafeInteger(submitted) && submitted > lastSubmission) {
          lastSubmission = submitted;
          return true;
        }
        await new Promise(resolve => {
          const id = requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
          const timer = setTimeout(() => { cancelAnimationFrame(id); resolve(); }, 250);
        });
      }
      if (stallAt <= deadline) {
        throw new Error(`No fresh presentation after ${frame} frames, last submission ${lastSubmission}, tick ${window.SF?.state?.tick}`);
      }
      return false;
    };
    let frame = 0;
    const sampleStart = wallNow();
    const sampleDeadline = sampleStart + sampleMs;
    while (frame < frames) {
      if (!await nextPresentation(sampleDeadline)) {
        throw new Error(`Only ${frame}/${frames} fresh frames in ${Math.round(wallNow() - sampleStart)}ms, last submission ${lastSubmission}, tick ${window.SF?.state?.tick}`);
      }
      sampleFrame(frame++);
    }
    // Only renderer-relevant pending hulls can extend the window. A parked admission
    // still owes the same never-resolved verdict at the budget below.
    const frameCap = Math.max(frames, Number(resolveFrameCap) || 0);
    const resolveDeadlineMs = wallNow() + Math.max(0, Number(resolveMs) || 0);
    while (frame < frameCap && unresolvedTrack(frame)
        && await nextPresentation(resolveDeadlineMs)) sampleFrame(frame++);
    inspectedFrameCount = Math.max(0, frame - warmupFrames);
    // The grace is measured against the window actually inspected: a ship must resolve within the
    // frame budget the route's admission cost can honestly fit inside.
    const graceSource = Number.isFinite(Number(pendingGraceFrames)) ? Number(pendingGraceFrames) : 120;
    const pendingRelevantGraceFrames = Math.min(graceSource, Math.max(1, inspectedFrameCount - 1));
    inspectFinalPlayer(finalShips, Math.max(0, frame - 1));
    for (const track of tracks.values()) {
      if (track.sawTerminal !== false) continue;
      if (track.unresolvedFrames <= pendingRelevantGraceFrames) continue;
      fail(track.lastFrame, track.lastShip, 'ship-never-resolved-past-window', {
        authoredState: track.lastAuthoredState,
        unresolvedFrames: track.unresolvedFrames,
        relevantPendingFrames: track.relevantPendingFrames,
        meshlessRelevantFrames: track.meshlessRelevantFrames,
        deferredPendingFrames: track.deferredPendingFrames,
        graceFrames: pendingRelevantGraceFrames,
        frameCap,
      });
    }

    // A repeated pop must not crowd the never-resolved verdict out of the report.
    const failureCount = failures.length + unresolved.length;
    return {
      ok: failureCount === 0,
      frameCount: frames,
      sampledFrameCount: frame,
      warmupFrames,
      inspectedFrameCount,
      serialCompileRoute,
      frameCap,
      maxShipCount,
      failureCount,
      failures: [...unresolved, ...failures].slice(0, 80),
      offscreenPending: Array.from(offscreenPending.values()),
      trackedShips: Array.from(tracks.values()).map((track) => summarizeTrack(track)),
      finalShips: finalShips.map((ship) => summarizeShip(ship)),
    };

    function trackKey(ship) {
      return `${ship.id}:${ship.generation ?? ship.defId}`;
    }

    function inspectFrame(frame, ships) {
      for (const ship of ships) {
        if (ship.concealed || (!ship.meshExists && !ship.renderRelevant)) continue;
        const key = trackKey(ship);
        if (!ship.inView) {
          // The approach queue can owe work with no on-screen deadline. Retain
          // the evidence, including whether it was still outstanding at the end.
          if (ship.upgradeRelevant || ship.renderRelevant) {
            const prior = offscreenPending.get(key);
            offscreenPending.set(key, {
              id: ship.id, generation: ship.generation, defId: ship.defId,
              frames: (prior?.frames || 0) + 1, lastFrame: frame,
              authoredState: ship.authoredState, authoredPreparePhase: ship.authoredPreparePhase,
              presentationTier: ship.presentationTier, submitted: ship.submitted,
              centerNdc: ship.centerNdc, viewRadius: ship.viewRadius,
            });
          }
          continue;
        }
        let track = tracks.get(key);
        const continuous = track?.lastFrame === frame - 1;
        if (!ship.meshExists || isAuthoredPendingStatus(ship.authoredState)) {
          if (continuous && track.sawTerminal) {
            // A published authored identity regressing to pending or losing its mesh is the
            // swap/flicker class this probe exists to catch — not a designed transition. Mark
            // the track unresolved again so the slip reports once here instead of every frame,
            // and so a ship that never recovers still lands in the window-end check.
            fail(frame, ship, 'authored-state-regressed-to-pending', {
              was: track.lastAuthoredState,
              now: ship.meshExists ? ship.authoredState : 'missing',
            });
          }
          if (!track) {
            track = makeTrack(ship, frame, false);
            tracks.set(key, track);
          }
          noteTrack(track, ship);
          track.lastFrame = frame;
          track.lastShip = ship;
          track.lastAuthoredState = ship.authoredState;
          track.sawTerminal = false;
          track.unresolvedFrames++;
          if (!ship.meshExists) track.meshlessRelevantFrames++;
          else {
            // A ship already in the camera cannot defer its picture indefinitely,
            // even if the approach policy has not yet requested its upgrade.
            track.relevantPendingFrames++;
            if (!ship.upgradeRelevant) track.deferredPendingFrames++;
          }
          continue;
        }
        if (!track) {
          track = makeTrack(ship, frame, true);
          tracks.set(key, track);
        }
        if (!track.sawTerminal || !continuous) {
          // A stand-in can resolve or a hull can change LOD while off camera.
          // Only compare successive visible pictures of the same occupant.
          rebaseTrackIdentity(track, ship);
          track.sawTerminal = true;
          track.unresolvedFrames = 0;
        }
        track.lastFrame = frame;
        track.lastShip = ship;
        track.lastAuthoredState = ship.authoredState;

        if (ship.meshExists !== track.meshExists) {
          fail(frame, ship, 'mesh-existence-changed-after-warmup', { was: track.meshExists, now: ship.meshExists });
        }
        if (ship.rootUuid && track.rootUuid && ship.rootUuid !== track.rootUuid) {
          fail(frame, ship, 'mesh-root-changed', { was: track.rootUuid, now: ship.rootUuid });
        }
        if (ship.authoredState !== track.authoredState) {
          fail(frame, ship, 'authored-state-changed-after-warmup', { was: track.authoredState, now: ship.authoredState });
        }
        if (ship.lodLevel !== track.lodLevel) {
          track.lodTransitionFrames.push(frame);
          const recentTransitions = track.lodTransitionFrames.filter((entry) => entry >= frame - 60);
          if (recentTransitions.length > 2) {
            fail(frame, ship, 'visible-lod-thrashing', {
              was: track.lodLevel,
              now: ship.lodLevel,
              recentTransitionFrames: recentTransitions,
            });
          }
          // A single distance-driven LOD transition is expected — and a designed whole-ship
          // level swap presents a different authored root under the same boundary: mesh,
          // authored-surface, batch, and composition counts legitimately differ per level.
          // Rebase them together with the level so the churn asserts below still fire only
          // when a root mutates within a level (the flicker class), not on the designed swap.
          track.lodLevel = ship.lodLevel;
          track.meshCount = ship.meshCount;
          track.authoredSurfaceCount = ship.authoredSurfaceCount;
          track.authoredBodySurfaceCount = ship.authoredBodySurfaceCount;
          track.staticBatchCount = ship.staticBatchCount;
          track.instanceProxyCount = ship.instanceProxyCount;
          track.compositionId = ship.compositionId;
          track.slotsKey = ship.slotsKey;
        }
        // A live render-package pool promotion or restore flips a mesh's draw path in place
        // (promoteRenderPackageMeshToPoolProxy / restoreDirectPackageMesh): the node keeps its
        // geometry, part tags and visibility while isMesh and the spacefaceInstanceProxy flag
        // trade — one designed mount-path event, not authored churn. Its arithmetic signature is
        // exact: every mesh count lost became a proxy (or back) in the same frame, and the
        // surface/batch counters move only by the converted meshes' own flags — same direction as
        // the mesh delta, bounded by its magnitude. Rebase the mount-shape baselines on that
        // signature — the same designed-transition class as the whole-ship level swap above — so
        // a deferred pool publish landing mid-window does not report as churn on every remaining
        // frame. Identity counters (rootUuid, composition, slots, authoredState) are untouched and
        // still assert below; a mesh added or lost outside a proxy conversion still fails.
        {
          const meshDelta = ship.meshCount - track.meshCount;
          const proxyDelta = ship.instanceProxyCount - track.instanceProxyCount;
          const withinSwap = (before, after) => {
            const delta = after - before;
            return delta === 0
              || (Math.sign(delta) === Math.sign(meshDelta) && Math.abs(delta) <= Math.abs(meshDelta));
          };
          if (meshDelta !== 0 && proxyDelta === -meshDelta
            && withinSwap(track.authoredSurfaceCount, ship.authoredSurfaceCount)
            && withinSwap(track.authoredBodySurfaceCount, ship.authoredBodySurfaceCount)
            && withinSwap(track.staticBatchCount, ship.staticBatchCount)) {
            track.meshCount = ship.meshCount;
            track.authoredSurfaceCount = ship.authoredSurfaceCount;
            track.authoredBodySurfaceCount = ship.authoredBodySurfaceCount;
            track.staticBatchCount = ship.staticBatchCount;
            track.instanceProxyCount = ship.instanceProxyCount;
          }
        }
        if (ship.compositionId !== track.compositionId) {
          fail(frame, ship, 'composition-changed-after-warmup', { was: track.compositionId, now: ship.compositionId });
        }
        if (ship.slotsKey !== track.slotsKey) {
          fail(frame, ship, 'authored-slots-changed-after-warmup', { was: track.slotsKey, now: ship.slotsKey });
        }
        if (ship.meshCount !== track.meshCount) {
          fail(frame, ship, 'child-mesh-count-changed-after-warmup', { was: track.meshCount, now: ship.meshCount, identityChange: ship.meshIdentityChange });
        }
        if (ship.authoredSurfaceCount !== track.authoredSurfaceCount) {
          fail(frame, ship, 'authored-surface-count-changed-after-warmup', { was: track.authoredSurfaceCount, now: ship.authoredSurfaceCount });
        }
        if (ship.authoredBodySurfaceCount !== track.authoredBodySurfaceCount) {
          fail(frame, ship, 'authored-body-surface-count-changed-after-warmup', { was: track.authoredBodySurfaceCount, now: ship.authoredBodySurfaceCount });
        }
        if (ship.staticBatchCount !== track.staticBatchCount) {
          fail(frame, ship, 'static-batch-count-changed-after-warmup', { was: track.staticBatchCount, now: ship.staticBatchCount });
        }
        if (ship.instanceProxyCount !== track.instanceProxyCount) {
          fail(frame, ship, 'instance-proxy-count-changed-after-warmup', { was: track.instanceProxyCount, now: ship.instanceProxyCount });
        }
        if (ship.authoredState !== 'authored') {
          fail(frame, ship, 'ship-not-authored-during-flight', { authoredState: ship.authoredState });
        }
        if (ship.authoredBodySurfaceCount < authoredBodyProof.minSurfaceCount) {
          fail(frame, ship, 'ship-missing-authored-body-surface', {
            authoredBodySurfaceCount: ship.authoredBodySurfaceCount,
            minimum: authoredBodyProof.minSurfaceCount,
          });
        }
        if (!ship.rootVisible) {
          fail(frame, ship, 'visible-ship-root-hidden', {});
        } else if (!ship.submitted) {
          fail(frame, ship, 'visible-ship-occupant-not-submitted', ship.submissionMismatch);
        } else if (ship.visibleRenderableCount <= 0) {
          fail(frame, ship, 'visible-ship-has-no-renderable-meshes', {});
        } else if (ship.visibleAuthoredSurfaceCount <= 0) {
          fail(frame, ship, 'visible-authored-ship-has-no-authored-surfaces', {});
        } else if (ship.visibleAuthoredBodySurfaceCount < authoredBodyProof.minSurfaceCount) {
          fail(frame, ship, 'ship-missing-visible-authored-body-surface', {
            visibleAuthoredBodySurfaceCount: ship.visibleAuthoredBodySurfaceCount,
            minimum: authoredBodyProof.minSurfaceCount,
          });
        }
        if (ship.entityRadius > 0 && ship.authoredBodyRadiusRatio < authoredBodyProof.minRadiusRatio) {
          fail(frame, ship, 'ship-authored-body-radius-too-small', {
            authoredBodyRadiusRatio: ship.authoredBodyRadiusRatio,
            minimum: authoredBodyProof.minRadiusRatio,
          });
        }
        if (ship.entityRadius > 0 && ship.authoredBodyDiagonalRatio < authoredBodyProof.minDiagonalRatio) {
          fail(frame, ship, 'ship-authored-body-bounds-too-small', {
            authoredBodyDiagonalRatio: ship.authoredBodyDiagonalRatio,
            minimum: authoredBodyProof.minDiagonalRatio,
          });
        }
        if (ship.readabilityCoreSurfaceCount > 0
          && ship.authoredBodyToReadabilityDiagonalRatio < authoredBodyProof.minBodyToReadabilityDiagonalRatio) {
          fail(frame, ship, 'ship-readability-shell-carrying-silhouette', {
            authoredBodyToReadabilityDiagonalRatio: ship.authoredBodyToReadabilityDiagonalRatio,
            minimum: authoredBodyProof.minBodyToReadabilityDiagonalRatio,
          });
        }
        if (ship.visibleRenderableCount > 0 && !(ship.maxWorldPrimitiveRadius > 0)) {
          fail(frame, ship, 'ship-bounds-disappeared', { maxWorldPrimitiveRadius: ship.maxWorldPrimitiveRadius });
        }
        if (ship.isPlayer && frame >= warmupFrames + playerLodSettleFrames
          && ship.screenRadiusPx >= playerReadableScreenRadiusPx && ship.lodLevel !== 'lod0') {
          fail(frame, ship, 'player-readable-ship-not-lod0', {
            lodLevel: ship.lodLevel,
            screenRadiusPx: ship.screenRadiusPx,
            minScreenRadiusPx: playerReadableScreenRadiusPx,
          });
        }
        const playerSurfaceMinimum = ship.wholeShip
          ? playerWholeShipMinVisibleAuthoredSurfaces
          : playerMinVisibleAuthoredSurfaces;
        if (ship.isPlayer && frame >= warmupFrames + playerLodSettleFrames
          && ship.screenRadiusPx >= playerReadableScreenRadiusPx
          && ship.visibleAuthoredSurfaceCount < playerSurfaceMinimum) {
          fail(frame, ship, 'player-readable-ship-too-few-visible-authored-surfaces', {
            visibleAuthoredSurfaceCount: ship.visibleAuthoredSurfaceCount,
            minimum: playerSurfaceMinimum,
            wholeShip: ship.wholeShip,
          });
        }
        if (ship.isPlayer && frame >= warmupFrames + playerLodSettleFrames
          && ship.screenRadiusPx >= playerReadableScreenRadiusPx
          && ship.authoredBodyScreenRadiusPx < authoredBodyProof.minPlayerScreenRadiusPx) {
          fail(frame, ship, 'player-readable-authored-body-screen-occupancy-too-small', {
            authoredBodyScreenRadiusPx: ship.authoredBodyScreenRadiusPx,
            minimum: authoredBodyProof.minPlayerScreenRadiusPx,
          });
        }
        if (ship.boundsBad) {
          fail(frame, ship, 'ship-bounds-non-finite', {});
        }
        if (ship.entityRadius > 0 && ship.maxWorldPrimitiveRadius > ship.entityRadius * 12) {
          fail(frame, ship, 'ship-primitive-radius-exploded', {
            entityRadius: ship.entityRadius,
            maxWorldPrimitiveRadius: ship.maxWorldPrimitiveRadius,
          });
        }
        if (ship.screenRadiusPx > Math.max(window.innerWidth || 1, window.innerHeight || 1) * 2.2) {
          fail(frame, ship, 'ship-screen-bounds-exploded', { screenRadiusPx: ship.screenRadiusPx });
        }
        noteTrack(track, ship);
      }
    }

    function inspectFinalPlayer(ships, frame) {
      const player = (ships || []).find((ship) => ship && ship.isPlayer);
      if (!player) {
        fail(frame, null, 'player-ship-missing-from-final-visual-snapshot', {});
        return;
      }
      if (!player.inView || !player.meshExists || isAuthoredPendingStatus(player.authoredState)) {
        fail(frame, player, 'final-player-ship-not-presented', {});
        return;
      }
      if (player.screenRadiusPx < playerReadableScreenRadiusPx) return;
      if (player.lodLevel !== 'lod0') {
        fail(frame, player, 'final-player-readable-ship-not-lod0', {
          lodLevel: player.lodLevel,
          screenRadiusPx: player.screenRadiusPx,
          minScreenRadiusPx: playerReadableScreenRadiusPx,
        });
      }
      const playerSurfaceMinimum = player.wholeShip
        ? playerWholeShipMinVisibleAuthoredSurfaces
        : playerMinVisibleAuthoredSurfaces;
      if (player.visibleAuthoredSurfaceCount < playerSurfaceMinimum) {
        fail(frame, player, 'final-player-readable-ship-too-few-visible-authored-surfaces', {
          visibleAuthoredSurfaceCount: player.visibleAuthoredSurfaceCount,
          minimum: playerSurfaceMinimum,
          wholeShip: player.wholeShip,
        });
      }
      if (player.authoredBodyScreenRadiusPx < authoredBodyProof.minPlayerScreenRadiusPx) {
        fail(frame, player, 'final-player-readable-authored-body-screen-occupancy-too-small', {
          authoredBodyScreenRadiusPx: player.authoredBodyScreenRadiusPx,
          minimum: authoredBodyProof.minPlayerScreenRadiusPx,
        });
      }
    }

    function makeTrack(ship, frame, sawTerminal) {
      return {
        id: ship.id,
        generation: ship.generation,
        defId: ship.defId,
        firstFrame: frame,
        rootUuid: ship.rootUuid,
        meshExists: ship.meshExists,
        authoredState: ship.authoredState,
        authoredMode: ship.authoredMode,
        compositionId: ship.compositionId,
        slotsKey: ship.slotsKey,
        lodLevel: ship.lodLevel,
        meshCount: ship.meshCount,
        authoredSurfaceCount: ship.authoredSurfaceCount,
        authoredBodySurfaceCount: ship.authoredBodySurfaceCount,
        staticBatchCount: ship.staticBatchCount,
        instanceProxyCount: ship.instanceProxyCount,
        lodTransitionFrames: [],
        framesSeen: 0,
        inViewFrames: 0,
        missingMeshFrames: 0,
        sawTerminal: sawTerminal === undefined ? !isAuthoredPendingStatus(ship.authoredState) : sawTerminal,
        unresolvedFrames: 0,
        relevantPendingFrames: 0,
        meshlessRelevantFrames: 0,
        deferredPendingFrames: 0,
        lastFrame: frame,
        lastShip: ship,
        lastAuthoredState: ship.authoredState,
        rootUuids: new Set(),
        authoredStates: new Set(),
        compositionIds: new Set(),
        lodLevels: new Set(),
        meshCounts: new Set(),
        authoredBodySurfaceCounts: new Set(),
        staticBatchCounts: new Set(),
      };
    }

    // The pending stand-in shares the boundary root but not the authored identity. When the
    // body commits, re-seed every identity baseline so the designed swap is not reported as
    // composition/LOD/surface churn.
    function rebaseTrackIdentity(track, ship) {
      track.rootUuid = ship.rootUuid;
      track.meshExists = ship.meshExists;
      track.authoredState = ship.authoredState;
      track.authoredMode = ship.authoredMode;
      track.compositionId = ship.compositionId;
      track.slotsKey = ship.slotsKey;
      track.lodLevel = ship.lodLevel;
      track.meshCount = ship.meshCount;
      track.authoredSurfaceCount = ship.authoredSurfaceCount;
      track.authoredBodySurfaceCount = ship.authoredBodySurfaceCount;
      track.staticBatchCount = ship.staticBatchCount;
      track.instanceProxyCount = ship.instanceProxyCount;
    }

    function noteTrack(track, ship) {
      track.framesSeen++;
      if (ship.inView) track.inViewFrames++;
      if (!ship.meshExists) track.missingMeshFrames++;
      track.rootUuids.add(ship.rootUuid || 'missing');
      track.authoredStates.add(ship.authoredState || 'unknown');
      track.compositionIds.add(ship.compositionId || 'missing');
      track.lodLevels.add(ship.lodLevel == null ? 'none' : String(ship.lodLevel));
      track.meshCounts.add(String(ship.meshCount));
      track.authoredBodySurfaceCounts.add(String(ship.authoredBodySurfaceCount));
      track.staticBatchCounts.add(String(ship.staticBatchCount));
    }

    function fail(frame, ship, reason, detail) {
      const entries = reason === 'ship-never-resolved-past-window' ? unresolved : failures;
      if (entries.length >= 200) return;
      entries.push({
        frame,
        reason,
        detail,
        ship: ship ? summarizeShip(ship) : null,
      });
    }

    function captureShips(frame) {
      const sf = window.SF || null;
      const state = sf && sf.state || null;
      const render = state && state.render || null;
      const camera = state?.camera?.obj || render?.camera;
      const height = render?.renderer?.domElement?.clientHeight || window.innerHeight || 1;
      const world = sf?.registry?.get('render')?._presentationWorld;
      const origin = readFrameOrigin(state);
      if (camera) frustum.setFromProjectionMatrix(
        viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const ships = [];
      // The structural mirror and the presentation packet can carry different
      // lives for one id. Resolve the same owner the renderer binds, once per id.
      const ids = new Set();
      for (const row of state?.entityList || []) if (row?.type === 'ship') ids.add(row.id);
      if (render?.combatActors?.active) {
        for (const row of render.combatActors.entities.values()) if (row.type === 'ship') ids.add(row.id);
      }
      for (const id of ids) {
        const entity = resolveWorldPresentationEntity(state, id);
        if (entity?.type !== 'ship' || entity.alive === false) continue;
        ships.push(inspectShip(entity, frame, camera, height, state, world, origin));
      }
      return ships;
    }

    function inspectShip(entity, frame, camera, height, state, world, origin) {
      const { meshes, scene } = state.render;
      const root = meshes ? meshes.get(entity.id) : entity.mesh || entity.view?.root;
      const handle = world?.handleForEntityId(entity.id);
      const generation = entity.occupantGeneration ?? handle?.sourceGeneration ?? null;
      const data = root?.userData || {};
      const isPlayer = entity.id === state.playerId;
      const boundLife = data.presentationOccupantGeneration;
      const submitted = (boundLife == null || boundLife === generation) && bodyDrawn(entity.id, entity.occupantGeneration);
      const rootVisible = !!root && visibleThroughRoot(root, scene);
      const concealed = !isPlayer && data.presentationConcealed === true;
      // Hidden roots freeze their transforms. Use the current frame-local position
      // for those and for unmounted ships. Never refresh a live scene matrix here.
      const center = new THREE.Vector3();
      if (rootVisible) center.setFromMatrixPosition(root.matrixWorld);
      else center.set(entity.pos.x - origin.x, entity.pos.y || 0, entity.pos.z - origin.z);
      const slotRadius = handle && root && world.meshRefs[handle.slot] === root
        ? world.radii[handle.slot] : 0;
      const viewRadius = Math.max(entityVisualCullRadius(entity), slotRadius || 0);
      const inView = !!camera && isOnLiveCameraView(frustum, center, viewRadius);
      const depth = camera ? -center.clone().applyMatrix4(camera.matrixWorldInverse).z : 0;
      const centerNdc = camera ? center.project(camera).toArray().map(roundFinite) : null;
      const authoredState = root ? data.authoredAssetState || 'unknown' : 'missing';
      const upgradeRelevant = isAuthoredPendingStatus(authoredState)
        ? isEntityAuthoredUpgradeRelevant(entity, state, viewRadius) : null;
      const renderRelevant = root ? null
        : isPlayer || entity._noMeshByRenderer === true || isEntityRenderRelevant(entity, state, viewRadius);
      const row = {
        frame, id: entity.id, generation, defId: entity.data?.defId || null, isPlayer,
        meshExists: !!root, rootUuid: root?.uuid || null, rootVisible, submitted, concealed,
        submissionMismatch: !submitted && rootVisible && inView ? {
          boundLife, slotLife: handle && world.occupantGenerations?.[handle.slot],
          structuralLife: state.entities?.get(entity.id)?.occupantGeneration,
          packetLife: state.render.combatActors?.entities?.get(entity.id)?.occupantGeneration,
          idDrawn: bodyDrawn(entity.id),
        } : null,
        entityRadius: Number(entity.radius) || 0, viewRadius, centerNdc, depth: roundFinite(depth),
        inView, authoredState, upgradeRelevant, renderRelevant,
        authoredPreparePhase: data.authoredPreparePhase || null,
        authoredResolvingMarker: data.authoredResolvingMarker === true,
        presentationTier: entity.activity?.presentationTier || null,
      };
      if (authoredState === 'unavailable' && data.authoredFailureReason) {
        row.authoredFailureReason = data.authoredFailureReason;
        // A recycled occupant can share the ship id. Only quote the failing root's receipt.
        const jobs = scene?.userData?.authoredUpgradeDiagnostics?.jobs;
        const timeout = data.authoredFailureReason === 'admission-deadline' && root?.uuid
          && jobs?.findLast(job => job.timeoutEvidence?.root?.uuid === root.uuid)?.timeoutEvidence;
        if (timeout) row.admissionTimeout = {
          elapsedMs: timeout.elapsedMs,
          preparePhase: timeout.preparePhase,
          glContextLost: timeout.graphicsContext?.glContextLost,
          renderContextLost: timeout.graphicsContext?.renderContextLost,
        };
      }
      if (!root || !inView || concealed) return {
        ...row, meshCount: 0, visibleRenderableCount: 0, visibleStandInCount: 0,
        visibleAuthoredSurfaceCount: 0, visibleAuthoredBodySurfaceCount: 0, screenRadiusPx: 0,
      };

      let visibleStandInCount = 0;
      let meshCount = 0;
      let visibleRenderableCount = 0;
      let authoredSurfaceCount = 0;
      let visibleAuthoredSurfaceCount = 0;
      let authoredBodySurfaceCount = 0;
      let visibleAuthoredBodySurfaceCount = 0;
      let authoredBodyTriangleCount = 0;
      let authoredBodyMaxWorldPrimitiveRadius = 0;
      let readabilityCoreSurfaceCount = 0;
      let visibleReadabilityCoreSurfaceCount = 0;
      let readabilityCoreMaxWorldPrimitiveRadius = 0;
      let staticBatchCount = 0;
      let visibleStaticBatchCount = 0;
      let instanceProxyCount = 0;
      let boundsBad = false;
      let maxWorldPrimitiveRadius = 0;
      let firstHiddenAncestor = null;
      const largePrimitives = [];

      root.traverse((object) => {
        if (!object) return;
        if (object.userData && object.userData.spacefaceInstanceProxy) instanceProxyCount++;
        if (!object.isMesh) return;
        meshCount++;
        const worldVisible = rootVisible && visibleThroughRoot(object, root);
        const draws = submitted && worldVisible && object.layers.test(camera.layers)
          && object.geometry?.drawRange?.count !== 0 && (!object.isInstancedMesh || object.count > 0)
          && materialIsVisible(object.material);
        if (isStandIn(object, root)) {
          if (draws) visibleStandInCount++;
          return;
        }
        if (draws) visibleRenderableCount++;
        if (!worldVisible && !firstHiddenAncestor) {
          const chain = [];
          for (let current = object; current && current !== root; current = current.parent) {
            if (current.visible === false) {
              chain.push({
                name: current.name || null,
                type: current.type || null,
                isMesh: !!current.isMesh,
                partUrl: current.userData && (current.userData.spacefacePartUrl
                  || (Array.isArray(current.userData.spacefacePartUrls) ? current.userData.spacefacePartUrls[0] : null)),
                lodTag: current.userData && current.userData.lod ? current.userData.lod.level : null,
                authoredReadableFallbackLayer: !!(current.userData && current.userData.authoredReadableFallbackLayer),
                authoredSuppressedByReadableFallback: !!(current.userData && current.userData.authoredSuppressedByReadableFallback),
                authoredReadableSilhouetteSuppressed: !!(current.userData && current.userData.authoredReadableSilhouetteSuppressed),
                rosterPrewarm: current.userData && current.userData.rosterPrewarm || null,
              });
            }
          }
          if (root.visible === false) chain.push({ name: root.name || null, type: root.type || null, isRoot: true });
          firstHiddenAncestor = chain;
        }

        const isAuthoredSurface = !!(object.userData && (
          object.userData.spacefacePartUrl
          || object.userData.spacefaceStaticBatch
          || object.userData.spacefacePartUrls
        ));
        const partUrls = partUrlsForObject(object);
        const isReadabilityCore = !!(object.userData && object.userData.spacefaceReadabilityCore)
          || partUrls.some((url) => String(url || '').includes('readability/'));
        const isAuthoredBodySurface = partUrls.some(isAuthoredBodyUrl) && !isReadabilityCore;
        const radius = worldPrimitiveRadius(object);
        if (!Number.isFinite(radius)) {
          boundsBad = true;
          return;
        }
        if (isAuthoredSurface) authoredSurfaceCount++;
        if (isAuthoredSurface && draws) visibleAuthoredSurfaceCount++;
        if (isAuthoredBodySurface) {
          authoredBodySurfaceCount++;
          authoredBodyTriangleCount += triangleCount(object.geometry);
          if (radius > authoredBodyMaxWorldPrimitiveRadius) authoredBodyMaxWorldPrimitiveRadius = radius;
          if (draws) visibleAuthoredBodySurfaceCount++;
        }
        if (isReadabilityCore) {
          readabilityCoreSurfaceCount++;
          if (radius > readabilityCoreMaxWorldPrimitiveRadius) readabilityCoreMaxWorldPrimitiveRadius = radius;
          if (draws) visibleReadabilityCoreSurfaceCount++;
        }
        if (object.userData && object.userData.spacefaceStaticBatch) {
          staticBatchCount++;
          if (draws) visibleStaticBatchCount++;
        }

        if (radius > maxWorldPrimitiveRadius) maxWorldPrimitiveRadius = radius;
        if (radius > Math.max(1, entity.radius || 0) * 12) {
          largePrimitives.push({ name: object.name || '', radius });
        }
      });

      const pixelScale = height * 0.5 * Math.abs(camera.projectionMatrix.elements[5])
        / (camera.isPerspectiveCamera ? Math.max(1e-6, depth) : 1);
      return {
        ...row,
        visibleStandInCount,
        authoredMode: data.authoredAssetMode || null,
        wholeShip: Object.values(data.authoredSlots || {}).flat()
          .some((url) => String(url || '').includes('/wholeships/')),
        compositionId: data.authoredCompositionId || null,
        slotsKey: stableSlotKey(data.authoredSlots),
        // A whole-ship LOD request stamps boundary.userData.lod.level synchronously, but the
        // family controller only mounts the demoted root after its async decode + pipeline
        // compile/upload finishes — swapTo stamps wholeShipLodActiveLevel atomically with the
        // child add/remove. On contended machines that gap spans many frames: rebasing on the
        // request level would capture the still-mounted old level's counts, so the real mount
        // then reads as a within-level mutation every remaining frame. The mounted-level stamp
        // flips in the same synchronous swap as the geometry the counts measure, so a level
        // change observed here always coincides with the change in children. Boundaries without
        // the family controller (the player, per-part LOD ships) keep the resolver level.
        lodLevel: data.wholeShipLodActiveLevel || (data.lod && data.lod.level) || null,
        requestedLodLevel: data.lod && data.lod.level || null,
        screenRadiusPx: maxWorldPrimitiveRadius * pixelScale,
        meshCount,
        meshIdentityChange: observeMeshIdentity(root, meshCount, {
          frame, entityId: entity.id, generation,
          compositionId: data.authoredCompositionId, authoredState, slotsKey: stableSlotKey(data.authoredSlots),
          lodLevel: data.wholeShipLodActiveLevel || (data.lod && data.lod.level) || null,
        }),
        visibleRenderableCount,
        firstHiddenAncestor,
        pipelinesPending: data.pipelinesPending === true,
        pipelinesPendingBy: data.pipelinesPendingBy || null,
        pipelinesPendingHolds: Number.isFinite(data.pipelinesPendingHolds) ? data.pipelinesPendingHolds : null,
        geometryPending: data.geometryPending === true,
        authoredUpgradePromiseActive: data.authoredUpgradePromise != null,
        authoredSurfaceCount,
        visibleAuthoredSurfaceCount,
        authoredBodySurfaceCount,
        visibleAuthoredBodySurfaceCount,
        authoredBodyTriangleCount,
        authoredBodyMaxWorldPrimitiveRadius,
        authoredBodyRadiusRatio: roundFinite((Number(entity.radius) || 0) > 0
          ? authoredBodyMaxWorldPrimitiveRadius / (Number(entity.radius) || 1)
          : 0),
        authoredBodyDiagonalRatio: roundFinite((Number(entity.radius) || 0) > 0
          ? (authoredBodyMaxWorldPrimitiveRadius * 2) / (Number(entity.radius) || 1)
          : 0),
        authoredBodyScreenRadiusPx: authoredBodyMaxWorldPrimitiveRadius * pixelScale,
        readabilityCoreSurfaceCount,
        visibleReadabilityCoreSurfaceCount,
        readabilityCoreMaxWorldPrimitiveRadius,
        authoredBodyToReadabilityDiagonalRatio: roundFinite(readabilityCoreMaxWorldPrimitiveRadius > 0
          ? authoredBodyMaxWorldPrimitiveRadius / readabilityCoreMaxWorldPrimitiveRadius
          : (authoredBodyMaxWorldPrimitiveRadius > 0 ? Infinity : 0)),
        staticBatchCount,
        visibleStaticBatchCount,
        instanceProxyCount,
        maxWorldPrimitiveRadius,
        boundsBad,
        largePrimitives: largePrimitives.slice(0, 5),
      };
    }

    function worldPrimitiveRadius(object) {
      const geometry = object.geometry;
      if (!geometry) return 0;
      let radius = geometry.boundingSphere?.radius ?? geometryRadii.get(geometry);
      if (radius == null) {
        const position = geometry.getAttribute('position');
        if (!position) return 0;
        // Three computes bounds lazily. Never populate the renderer's own caches.
        const scratch = new THREE.BufferGeometry().setAttribute('position', position);
        scratch.computeBoundingSphere();
        radius = scratch.boundingSphere.radius;
        geometryRadii.set(geometry, radius);
      }
      return radius * object.matrixWorld.getMaxScaleOnAxis();
    }

    function isStandIn(object, root) {
      // The root retains substrate flags after the real hull has mounted.
      for (let node = object; node && node !== root; node = node.parent) {
        if (node.userData?.admissionStandInHull || node.userData?.authoredResolvingMarker
          || /^(StandIn_|AuthoredResolvingStandIn$|AuthoredResolvingMarker)/.test(node.name)) return true;
      }
      return false;
    }

    function visibleThroughRoot(object, root) {
      for (let current = object; current; current = current.parent) {
        if (current.visible === false) return false;
        if (current === root) return true;
      }
      return false;
    }

    function materialIsVisible(material) {
      if (Array.isArray(material)) return material.some(materialIsVisible);
      return !!material && material.visible !== false && material.colorWrite !== false
        && !(material.transparent && material.opacity <= 0);
    }

    function partUrlsForObject(object) {
      if (!object || !object.userData) return [];
      if (Array.isArray(object.userData.spacefacePartUrls)) return object.userData.spacefacePartUrls.filter(Boolean);
      return object.userData.spacefacePartUrl ? [object.userData.spacefacePartUrl] : [];
    }

    function isAuthoredBodyUrl(url) {
      const text = String(url || '');
      return text.includes('/hulls/') || text.includes('/wholeships/') || text.includes('hero/kestrel');
    }

    function triangleCount(geometry) {
      if (!geometry) return 0;
      const index = typeof geometry.getIndex === 'function' ? geometry.getIndex() : geometry.index;
      if (index && Number.isFinite(index.count)) return Math.floor(index.count / 3);
      const position = geometry.getAttribute && geometry.getAttribute('position');
      return position && Number.isFinite(position.count) ? Math.floor(position.count / 3) : 0;
    }

    function stableSlotKey(slots) {
      if (!slots || typeof slots !== 'object') return '{}';
      const pairs = Object.entries(slots)
        .map(([slot, urls]) => [slot, Array.isArray(urls) ? [...urls].sort() : []])
        .sort(([a], [b]) => a.localeCompare(b));
      return JSON.stringify(pairs);
    }

    function summarizeShip(ship) {
      return {
        id: ship.id,
        generation: ship.generation,
        defId: ship.defId,
        isPlayer: ship.isPlayer,
        meshExists: ship.meshExists,
        authoredState: ship.authoredState,
        authoredMode: ship.authoredMode,
        upgradeRelevant: ship.upgradeRelevant,
        renderRelevant: ship.renderRelevant,
        wholeShip: ship.wholeShip,
        compositionId: ship.compositionId,
        lodLevel: ship.lodLevel,
        inView: ship.inView,
        submitted: ship.submitted,
        rootVisible: ship.rootVisible,
        concealed: ship.concealed,
        viewRadius: roundFinite(ship.viewRadius),
        centerNdc: ship.centerNdc,
        depth: ship.depth,
        visibleStandInCount: ship.visibleStandInCount,
        meshCount: ship.meshCount,
        meshIdentityChange: ship.meshIdentityChange || null,
        visibleRenderableCount: ship.visibleRenderableCount,
        firstHiddenAncestor: ship.firstHiddenAncestor || null,
        pipelinesPending: ship.pipelinesPending === true,
        pipelinesPendingBy: ship.pipelinesPendingBy || null,
        pipelinesPendingHolds: Number.isFinite(ship.pipelinesPendingHolds) ? ship.pipelinesPendingHolds : null,
        authoredPreparePhase: ship.authoredPreparePhase || null,
        ...(ship.authoredFailureReason ? {
          authoredFailureReason: ship.authoredFailureReason,
          admissionTimeout: ship.admissionTimeout,
        } : {}),
        geometryPending: ship.geometryPending === true,
        authoredUpgradePromiseActive: ship.authoredUpgradePromiseActive === true,
        authoredResolvingMarker: ship.authoredResolvingMarker === true,
        presentationTier: ship.presentationTier || null,
        authoredSurfaceCount: ship.authoredSurfaceCount,
        visibleAuthoredSurfaceCount: ship.visibleAuthoredSurfaceCount,
        authoredBodySurfaceCount: ship.authoredBodySurfaceCount,
        visibleAuthoredBodySurfaceCount: ship.visibleAuthoredBodySurfaceCount,
        authoredBodyTriangleCount: ship.authoredBodyTriangleCount,
        authoredBodyMaxWorldPrimitiveRadius: roundFinite(ship.authoredBodyMaxWorldPrimitiveRadius),
        authoredBodyRadiusRatio: roundFinite(ship.authoredBodyRadiusRatio),
        authoredBodyDiagonalRatio: roundFinite(ship.authoredBodyDiagonalRatio),
        authoredBodyScreenRadiusPx: roundFinite(ship.authoredBodyScreenRadiusPx),
        readabilityCoreSurfaceCount: ship.readabilityCoreSurfaceCount,
        visibleReadabilityCoreSurfaceCount: ship.visibleReadabilityCoreSurfaceCount,
        readabilityCoreMaxWorldPrimitiveRadius: roundFinite(ship.readabilityCoreMaxWorldPrimitiveRadius),
        authoredBodyToReadabilityDiagonalRatio: roundFinite(ship.authoredBodyToReadabilityDiagonalRatio),
        staticBatchCount: ship.staticBatchCount,
        visibleStaticBatchCount: ship.visibleStaticBatchCount,
        maxWorldPrimitiveRadius: roundFinite(ship.maxWorldPrimitiveRadius),
        screenRadiusPx: roundFinite(ship.screenRadiusPx),
        largePrimitives: ship.largePrimitives,
      };
    }

    function summarizeTrack(track) {
      return {
        id: track.id,
        generation: track.generation,
        defId: track.defId,
        firstFrame: track.firstFrame,
        framesSeen: track.framesSeen,
        inViewFrames: track.inViewFrames,
        missingMeshFrames: track.missingMeshFrames,
        sawTerminal: track.sawTerminal,
        relevantPendingFrames: track.relevantPendingFrames,
        meshlessRelevantFrames: track.meshlessRelevantFrames,
        deferredPendingFrames: track.deferredPendingFrames,
        lastFrame: track.lastFrame,
        lastAuthoredState: track.lastAuthoredState,
        rootUuids: Array.from(track.rootUuids).sort(),
        authoredStates: Array.from(track.authoredStates).sort(),
        compositionIds: Array.from(track.compositionIds).sort(),
        lodLevels: Array.from(track.lodLevels).sort(),
        visibleLodTransitionFrames: [...track.lodTransitionFrames],
        meshCounts: Array.from(track.meshCounts).sort(),
        authoredBodySurfaceCounts: Array.from(track.authoredBodySurfaceCounts).sort(),
        staticBatchCounts: Array.from(track.staticBatchCounts).sort(),
      };
    }

    function roundFinite(value) {
      return Number.isFinite(value) ? Number(value.toFixed(3)) : value;
    }
  }), { ...options, observerModules, stallMs: PRESENTATION_STALL_MS });
}

function readIntArg(name, fallback) {
  const direct = process.argv.find((arg) => arg.startsWith(`${name}=`));
  if (!direct) return fallback;
  const value = Number.parseInt(direct.slice(name.length + 1), 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}
