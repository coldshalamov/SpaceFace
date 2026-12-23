// A hull on a kit stage (design/frontend/direction/tasks/TASK_B_SHELL_AND_HUD.md §1.1, §1.2).
// The new-game and load screens both put a ship in its dock interior on `.k-stage`: the same
// shipPreviewMount the Shipworks uses, on a host bounded to the stage. The hull is not drawn on the
// host: it is drawn by the UI stage into the host's box, in the game's one WebGL context, so the
// screen keeps the title's slow yaw and its "photograph me" contract (`data-k-ready="1"` on the
// screen root once the authored hull has settled). No CSS lives here; `.k-world--stage` is a kit rule.
import { NEW_GAME } from '../../data/newGameDefaults.js';
import { createShipPreviewMount, dockInteriorIdForArchetype } from '../shipPreviewMount.js';
import { el, reducedMotion } from '../kit/index.js';
import { hullPosterUrl } from '../hullPosters.js';
import { onUiAnimation } from '../uiFrameClock.js';

// The title's drift: ≈ 3.4° per second. The sheet says the hull turns very slowly, never spins.
const DRIFT_RAD_PER_S = 0.06;
export const STAGE_HULL_ZOOM = 1.1;
// The loading shell fades in over 0.8 s (#boot-overlay in styles/intro.css). A screen that hands its
// stage to the shell takes its hull off the UI stage with release() once the shell covers it.
export const STAGE_HULL_RELEASE_MS = 900;

function motionReduced(ctx) {
  const video = ctx && ctx.state && ctx.state.settings && ctx.state.settings.video;
  return reducedMotion() || !!(video && video.motionReduce);
}

/**
 * @param {HTMLElement} stageEl  the screen's `.k-stage`
 * @param {object} o
 * @param {HTMLElement} o.rootEl   the screen root; receives data-k-ready
 * @param {number} [o.zoom]
 * @param {() => void} [o.onReady]  fires once the authored hull has drawn (the arrival moment)
 * @param {Function} [o.mountFactory]  the preview mount constructor; tests substitute a fake
 * @param {boolean} [o.live]  mount the live hull (default); false keeps the produced poster as the stage and mounts a
 *                              live hull only for a ship with no poster (New Game: the hero never changes ship)
 * @param {boolean} [o.dock]  draw the hull in its dock interior (default); false draws the hull alone on a
 *                              transparent canvas, for a stage that is its own instrument (New Game's ring)
 */
export function createStageHull(stageEl, {
  rootEl, zoom = STAGE_HULL_ZOOM, onReady, mountFactory = createShipPreviewMount, dock = true, live = true,
} = {}) {
  let canvas = null;
  let mount = null;
  let framed = false;
  let readyFired = false;
  let stopRotation = null;
  let ctxRef = null;
  let released = false;
  let shownSignature = null;
  let shownDefId = null;

  // The produced render of the hull on show (src/ui/hullPosters.js). It sits over the hull until
  // the authored hull has drawn, then fades out (.k-stage.is-live, a kit rule): the stage is never
  // an empty frame, not while the GLB streams in and not where WebGL never arrives.
  const poster = el('img', 'k-stage__poster');
  poster.alt = '';
  poster.setAttribute('aria-hidden', 'true');
  poster.decoding = 'async';
  poster.draggable = false;
  stageEl.prepend(poster);
  const setPoster = (defId) => {
    const url = hullPosterUrl(defId || NEW_GAME.shipId);
    if (url) { if (poster.getAttribute('src') !== url) poster.src = url; poster.hidden = false; }
    else { poster.removeAttribute('src'); poster.hidden = true; }
    // With a poster the hull waits behind it until live (the dock and hull stream in under it); a
    // hull with no render keeps the old behaviour and shows the stage at once.
    if (stageEl.classList) stageEl.classList.toggle('has-poster', !!url);
  };
  const setLive = (on) => { if (stageEl.classList) stageEl.classList.toggle('is-live', !!on); };
  // a poster-only stage is ready as soon as it shows its poster: it never goes live, so the poster stays up
  const posterReady = () => {
    if (rootEl) rootEl.dataset.kReady = '1';
    if (readyFired) return;
    readyFired = true;
    if (typeof onReady === 'function') onReady();
  };

  const ready = () => {
    setLive(true);
    if (rootEl) rootEl.dataset.kReady = '1';
    if (readyFired) return;
    readyFired = true;
    if (typeof onReady === 'function') onReady();
  };

  function mountHull() {
    // The host is a box, not a drawing surface: the UI stage draws the hull into this element's
    // rectangle on the game's own canvas, beneath the screen.
    canvas = el('canvas', 'k-world k-world--stage');
    canvas.setAttribute('aria-hidden', 'true');
    // Before the poster in document order: both sit at the kit's z-index -1, so the poster paints
    // over the hull's box until the stage goes live.
    stageEl.prepend(canvas);
    try {
      mount = mountFactory(canvas, {
        dockId: dock ? dockInteriorIdForArchetype(null) : null,
        authoredShips: true,
        authoredWarmup: true,
        fastPreview: false,
        allowFastFallback: false,
        onFirstFrame: () => {
          framed = true;
          if (mount && mount.getAssetState() === 'authored') ready();
        },
        onAssetSettled: ({ state, defId }) => {
          if (state === 'authored' && (!defId || defId === shownDefId)) ready();
        },
      });
    } catch (e) {
      mount = null;
      console.warn('[stageHull] hull mount unavailable; the screen renders without it', e);
    }
  }
  if (live) mountHull();

  function show(defId, o = {}) {
    const next = defId || NEW_GAME.shipId;
    const nextSignature = JSON.stringify([next, o.fittings || null, o.weapons || null, o.appearance || null]);
    const changed = nextSignature !== shownSignature;
    shownSignature = nextSignature;
    shownDefId = next;
    setPoster(next);
    // poster-only: the produced render IS the stage; a ship without one falls back to the live hull
    if (!live && !poster.hidden) { posterReady(); return; }
    if (!live && !mount && !released) mountHull();
    // A different hull is not on the glass until its own authored frame; the poster covers the swap.
    if (!mount || changed) setLive(false);
    if (!mount) return;
    try {
      mount.show(defId || NEW_GAME.shipId, {
        rotating: false,
        fittings: Array.isArray(o.fittings) ? o.fittings : null,
        weapons: Array.isArray(o.weapons) ? o.weapons : null,
        ...(o.appearance ? { appearance: o.appearance } : {}),
        preserveView: o.preserveView === true,
        isPlayer: true,
      });
      if (o.preserveView !== true) mount.setZoom(zoom);
      // A cached authored fit may be ready synchronously; it will not emit a second
      // asset-settled event. Reveal that actual fit after show() draws it.
      if (mount.getAssetState?.() === 'authored') ready();
    } catch (e) {
      console.warn('[stageHull] hull show failed', e);
    }
  }

  function stopDrift() {
    stopRotation?.();
    stopRotation = null;
  }
  function startDrift() {
    stopDrift();
    if (!mount) return;
    if (motionReduced(ctxRef) || typeof requestAnimationFrame !== 'function') {
      try { mount.frame(); } catch (_) {}
      return;
    }
    let pendingRad = 0;
    let renderAcc = 0;
    let drawn = false;
    // W141-F2: the drift is the only aux GL surface ticking at display rate for the whole
    // stage dwell. The angle is dt-driven, so accumulating it and drawing at ≤30 Hz keeps
    // the identical yaw rate and picture while halving the preview's presented renders —
    // the same cap introSignalRemix already runs.
    const DRIFT_RENDER_S = 1 / 30;
    stopRotation = onUiAnimation((_, dt) => {
      if (!mount || motionReduced(ctxRef)) return false;
      // The Launch path replaces the screen stack without always routing through onHide, which used
      // to leave this drift running for the whole flight — the hull kept being re-posed behind the
      // world. A stage that has left layout cannot be seen, so stop; activate()
      // starts a fresh drift if the screen comes back.
      if (!canvas.isConnected || canvas.clientWidth < 1 || canvas.clientHeight < 1) {
        try { mount.setActive(false); } catch (_) {}
        return false;
      }
      pendingRad += dt * DRIFT_RAD_PER_S;
      renderAcc += dt;
      if (!drawn || renderAcc >= DRIFT_RENDER_S) {
        drawn = true;
        renderAcc = 0;
        const rad = pendingRad;
        pendingRad = 0;
        try { mount.rotateBy(rad); } catch (_) {}
      }
    });
  }

  function activate(ctx) {
    ctxRef = ctx || ctxRef;
    if (!mount) return;
    try { mount.setActive(true); } catch (_) {}
    startDrift();
  }
  function deactivate() {
    stopDrift();
    if (mount) try { mount.setActive(false); } catch (_) {}
  }
  function dispose() {
    stopDrift();
    if (mount) { try { mount.dispose(); } catch (_) {} mount = null; }
    if (canvas && canvas.parentNode) canvas.remove();
  }
  // Launch hands the stage to the loading shell for the whole load, but the hull mount kept
  // drifting, linking and uploading behind it until flight (profiled: 2.4 s of main thread in the
  // drift renders alone during gpu-resources). release() disposes the mount and takes its canvas
  // off the stage; the mount withdraws its hull from the UI stage at once, and frees its programs
  // when they have finished linking (deleting them mid-link froze a fresh install's loading screen
  // 1.9 s). restore() builds a fresh canvas and mount when a failed start hands the screen back.
  function release() {
    if (released) return false;
    released = true;
    dispose();
    return true;
  }
  function restore() {
    if (!released) return false;
    released = false;
    shownSignature = null;
    setLive(false);
    if (live) mountHull();
    return true;
  }

  return {
    get canvas() { return canvas; },
    get poster() { return poster; },
    hasMount: () => !!mount,
    isReady: () => readyFired,
    show,
    activate,
    deactivate,
    release,
    restore,
    dispose,
  };
}
