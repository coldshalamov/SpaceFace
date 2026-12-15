// Presentation-frame owner for render / VFX / feel / HUD.
//
// A VFX or draw failure used to abort before feel.frame and ui.frame. That froze the overlay on
// the last successful paint (Massline still reading LOCKED after MASSLINE BROKEN) even though the
// sim kept running. Cosmetic lanes must not strand the HUD or hit-stop clock.

import { updateBombPresentation, releaseBombPresentation } from '../render/bombPresentation.js';
import { vfx as liveVfx } from '../render/vfx.js';
import { installNpcJobLiveSignatureDraw } from '../render/npcJobSignatureVfx.js';
import { shouldFreezeFlightSubmit, shouldPresentPausedPhotoFrame } from './presentationFreeze.js';
import { advancePresentationHolds } from './timeEffects.js';
import { loadOwnsFrame } from './loadSession.js';
import { publishSceneTruthPlayStep } from '../render/sceneTruthHook.js';
import { presentProExperiencesFrame, releaseProExperiencesPresentation } from '../features/proExperiencesBrowser.js';
import { attachSectorDimmer, applySectorDimmer } from '../render/sectorDimmer.js';
import { beginWorldFrame, getWorldFrame } from '../render/worldFrame.js';

installNpcJobLiveSignatureDraw(liveVfx);
import {
  presentUiStage,
  releaseUiStage,
  tickUiStagePrewarm,
  uiStageResident,
} from '../render/uiStage.js';
import { wallNowMs as defaultNow } from './wallNow.js';

const VFX_ERROR_LOG_CAP = 20;
let vfxErrorLogCount = 0;
// A persistently-throwing resident UI stage used to error every presented
// frame for the session's life. Same cap shape the vfx lane already carries.
const UI_STAGE_ERROR_LOG_CAP = 20;
let uiStageErrorLogCount = 0;
let uiStagePrewarmErrorLogCount = 0;

export function runRenderUpdatePhase({
  state,
  bus,
  render,
  vfx,
  feel,
  ui,
  alpha,
  frameDt,
  presentationFrame = null,
  recordPhase,
  now,
} = {}) {
  // Retire page-owned requests even on a skipped draw. Only the worker eases
  // the rate. It also receives each absolute deadline so a late page cannot
  // extend a hit stop or overwrite a newer request with a stale minimum.
  const clock = typeof now === 'function' ? now : defaultNow;
  const impact = advancePresentationHolds(state, clock);
  // Also covers direct render updates and a veil raised during snapshot
  // selection. Nothing consumed the journal or produced a world picture.
  if (loadOwnsFrame(state)) {
    if (presentationFrame) presentationFrame.worldSubmitted = false;
    return false;
  }
  const record = typeof recordPhase === 'function' ? recordPhase : noopPhase;
  // Lights Out (C01-05): the sim's `swarm:arenaLights` request lands on the frame bus once;
  // the apply below scales the four sector-rig lights after the palette write, before the draw.
  attachSectorDimmer(bus);
  const splitRender = !!(render
    && typeof render.prepareFrame === 'function'
    && typeof render.drawPreparedFrame === 'function');
  const photoFrame = splitRender && shouldPresentPausedPhotoFrame(state);
  // The world/fence is wall-paced by the accumulated present elapsed, not the last rAF callback.
  // VFX, camera follow, feel and the UI's frame clock must advance at the same wall speed or a
  // 30 Hz cap makes them run at 0.5x (0.25x on a 120 Hz panel) while the ship moves at 1x.
  const presentDt = presentedIntervalS(presentationFrame, frameDt);

  // The renderer keeps this flag set from deliberate context park through resource rehydration.
  // The parked state clears as soon as the browser restores its GL context, before that rebuild.
  if (render?._contextLost === true) {
    beginFreeWorldFrame(state, presentDt);
    if (presentationFrame) presentationFrame.worldSubmitted = false;
    record('render', 0);
    recordRenderSplit(record, 0, 0, 0);
    record('vfx', 0);
    const parked = runFeelAndUi({ feel, ui, frameDt: presentDt, state, record, clock });
    if (parked.feelError) throw parked.feelError;
    if (parked.uiError) throw parked.uiError;
    // Only a world prepared on this surface can acknowledge its renderer's journal.
    return false;
  }

  if (state?.mode !== 'flight') {
    releaseBombPresentation(state);
    releaseProExperiencesPresentation(state);
  }

  const titleCinematic = state?.mode === 'menu' && ui?.isTitleCinematicActive?.() === true;
  const heldDeathFrame = typeof feel?.isDeathBellFrameHeld === 'function' && feel.isDeathBellFrameHeld(state);
  if (titleCinematic || heldDeathFrame) {
    // Preserve the framebuffer under the opaque title film or a held death frame.
    // The UI and feel still get their clocks. The world journal waits for the next prepare.
    beginFreeWorldFrame(state, presentDt);
    if (presentationFrame) presentationFrame.worldSubmitted = false;
    record('render', 0);
    recordRenderSplit(record, 0, 0, 0);
    record('vfx', 0);
    const errors = runFeelAndUi({ feel, ui, frameDt: presentDt, state, record, clock });
    if (errors.feelError) throw errors.feelError;
    if (errors.uiError) throw errors.uiError;
    return false;
  }

  if (shouldFreezeFlightSubmit(state) && !photoFrame) {
    // The flight submit is frozen; the picture is not. A screen that asked for a stage gets its own
    // lit world drawn here, in the game's one context, while the simulation stays stopped. A screen
    // that asked for nothing leaves the canvas exactly as it found it (pause keeps the held flight
    // frame), and the stage costs nothing at all.
    beginFreeWorldFrame(state, presentDt);
    const stageStart = clock();
    let stageMs = 0;
    try {
      presentUiStage({ render, state, frameDt: presentDt });
    } catch (error) {
      uiStageErrorLogCount++;
      if (uiStageErrorLogCount <= UI_STAGE_ERROR_LOG_CAP) console.error('[loop] ui stage error:', error);
      else if (uiStageErrorLogCount === UI_STAGE_ERROR_LOG_CAP + 1) console.error('[loop] further ui stage errors suppressed');
    } finally {
      stageMs = clock() - stageStart;
    }
    record('render', stageMs);
    recordRenderSplit(record, stageMs, 0, 0);
    record('vfx', 0);
    record('feel', 0);
    runFeelAndUi({ feel, ui, frameDt: presentDt, state, record, clock });
    // A stage draw is not a world presentation frame: `prepareFrame` never ran, so the journal range
    // this frame carries has not been consumed and must not be acknowledged.
    return false;
  }

  if (splitRender && presentationFrame) presentationFrame.worldSubmitted = false;

  // A stage cannot cover a flight/loading or Photo picture in the one GL context.
  if (uiStageResident() && state && (state.mode === 'flight' || state.mode === 'loading' || photoFrame)) {
    releaseUiStage(photoFrame ? 'photo-entered' : state.mode === 'loading' ? 'loading-started' : 'flight-resumed');
  }

  let t = clock();
  let renderMs = 0;
  // MEASURE-SPLIT-1 fix 3: the two intervals the old code lumped into one
  // `renderMs` sum are kept separately so the split sums to the same total.
  // `prepareMs` is the prepareFrame call (scene/entity sync before draw);
  // `drawMs` is the drawPreparedFrame call (scene + post chain). The post
  // portion inside drawMs is refined in perfRuntime.readFrameSample from the
  // bloom pass times that arrive through recordRenderWork, so this file never
  // needs a renderer hook. No extra clocks: the same two clock() reads.
  let prepareMs = 0;
  let drawMs = 0;
  let renderedPreparedScene = false;
  // Start berth compilation and residency on approach. The docked stage owns its first
  // draw under the station plate, so the flight frame submits only the world.
  if (state && state.mode === 'flight') {
    try { tickUiStagePrewarm({ render, state }); }
    catch (error) {
      uiStagePrewarmErrorLogCount++;
      if (uiStagePrewarmErrorLogCount <= UI_STAGE_ERROR_LOG_CAP) console.error('[loop] ui stage prewarm error:', error);
      else if (uiStagePrewarmErrorLogCount === UI_STAGE_ERROR_LOG_CAP + 1) console.error('[loop] further ui stage prewarm errors suppressed');
    }
  }
  let renderError = null;
  const worldFrameBeforeRender = getWorldFrame().frame;
  try {
    // Photo advances only its camera controls. Every world presenter inside prepareFrame gets
    // zero elapsed time, even the lanes that do not multiply their delta by timeScale.
    // Preserve responsive manual framing and photo movement. During a hit
    // stop the chase travels exactly as far as the presented hull and effects.
    const cameraDt = impact && !photoFrame ? (presentationFrame?.worldFrame?.gameDt ?? presentDt) : presentDt;
    if (splitRender) renderedPreparedScene = render.prepareFrame(alpha, photoFrame ? 0 : presentDt,
      presentationFrame, cameraDt) !== false;
    else if (render && typeof render.renderFrame === 'function') {
      render.renderFrame(alpha, presentDt, presentationFrame);
    }
    applySectorDimmer(render, presentDt);
  } catch (err) {
    renderError = err;
  } finally {
    prepareMs = clock() - t;
    renderMs = prepareMs;
  }
  const frameWorld = getWorldFrame();
  const worldFrameDt = presentationFrame?.worldFrame?.gameDt
    ?? (frameWorld.frame !== worldFrameBeforeRender ? frameWorld.gameDt : presentDt);

  let vfxError = null;
  t = clock();
  const updateVfx = !photoFrame && render?._contextLost !== true;
  if (updateVfx) {
    try { updateBombPresentation(state, alpha); }
    catch (err) { vfxError ||= err; }
    try { presentProExperiencesFrame(state, bus, alpha); }
    catch (err) { vfxError ||= err; }
    // One cosmetic lane failing cannot suppress the existing detonation presenter either.
    if (vfx && typeof vfx.update === 'function') {
      try { vfx.update(worldFrameDt, state); }
      catch (err) { vfxError ||= err; }
    }
  }
  record('vfx', updateVfx ? clock() - t : 0);

  let drawError = null;
  if (splitRender) {
    t = clock();
    try {
      if (!renderError && renderedPreparedScene && render._contextLost !== true) {
        const submitted = render.drawPreparedFrame();
        if (presentationFrame) presentationFrame.worldSubmitted = submitted === true;
        if (submitted === true) {
          presentationFrame?.recordPictureSubmitted?.();
          if (typeof __SPACEFACE_DEV__ === 'undefined' || __SPACEFACE_DEV__) publishSceneTruthPlayStep(render);
        }
      }
    } catch (err) {
      drawError = err;
    } finally {
      drawMs = clock() - t;
      renderMs = prepareMs + drawMs;
      record('render', renderMs);
      recordRenderSplit(record, prepareMs, drawMs, 0);
    }
  } else {
    record('render', renderMs);
    recordRenderSplit(record, prepareMs, 0, 0);
  }

  let feelError = null;
  let uiError = null;
  // Feel's world-attached beats take the world frame; its screen overlays fade on the wall step.
  const overlayErrors = runFeelAndUi({ feel, ui, frameDt: presentDt, feelFrameDt: photoFrame ? 0 : worldFrameDt,
    feelWallDt: photoFrame ? 0 : presentDt, state, record, clock });
  feelError = overlayErrors.feelError;
  uiError = overlayErrors.uiError;

  // HUD/feel already ran. World-lane failures still throw so the loop logger sees them. A VFX-only
  // failure returns true so the presentation journal can advance: prepare already consumed the range.
  const worldError = renderError || drawError;
  if (worldError) throw worldError;
  if (feelError) throw feelError;
  if (uiError) throw uiError;
  if (vfxError) {
    vfxErrorLogCount++;
    if (vfxErrorLogCount <= VFX_ERROR_LOG_CAP) console.error('[loop] vfx error:', vfxError);
    else if (vfxErrorLogCount === VFX_ERROR_LOG_CAP + 1) console.error('[loop] further vfx errors suppressed');
    return true;
  }
  return true;
}

function runFeelAndUi({ feel, ui, frameDt, feelFrameDt = frameDt, feelWallDt = frameDt, state, record, clock }) {
  let feelError = null;
  let uiError = null;
  if (feel && typeof feel.frame === 'function') {
    const t = clock();
    try { feel.frame(feelFrameDt, state, feelWallDt); }
    catch (err) { feelError = err; }
    finally { record('feel', clock() - t); }
  } else {
    record('feel', 0);
  }
  if (ui && typeof ui.frame === 'function') {
    const t = clock();
    try { ui.frame(frameDt, state); }
    catch (err) { uiError = err; }
    finally { record('ui', clock() - t); }
  } else {
    record('ui', 0);
  }
  // One reused result: every caller reads both fields at once, before the next frame runs.
  const out = _feelUiResult;
  out.feelError = feelError;
  out.uiError = uiError;
  return out;
}

const _feelUiResult = { feelError: null, uiError: null };

// Free-frame calls reuse the host's record. Standalone render fixtures can still open a frame.
// Wall time since the previous presented frame (cap-skipped callbacks included), with the
// single-callback frameDt as the headless fallback.
export function presentedIntervalS(presentationFrame, frameDt) {
  return presentationFrame && Number.isFinite(presentationFrame.presentElapsedS)
    ? Math.max(0, presentationFrame.presentElapsedS) : frameDt;
}

function beginFreeWorldFrame(state, wallDt) {
  beginWorldFrame({ wallDt, free: true, fallbackS: Number(state && state.simTime) });
}

function noopPhase() {}

// MEASURE-SPLIT-1 fix 3: record the render split beside the `render` total.
// `post` is recorded as 0 here; perfRuntime refines it from bloom pass times
// (recordRenderWork) in readFrameSample. Breakdown-only: perfRuntime does not
// add these to frameAccountedMs.
function recordRenderSplit(record, prepareMs, drawMs, postMs) {
  record('renderPrepare', prepareMs);
  record('renderDraw', drawMs);
  record('renderPost', postMs);
}
