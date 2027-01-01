import { bootMark } from '../core/bootTimeline.js';
import { SF_DEV } from '../core/devMode.js';
import { startBrowserFrameHost } from './uiFrameClock.js';
import { getSharedLoadingDriver } from './loadingProgressDriver.js';
import { afterPresent } from '../core/pacedSlice.js';
import { createWorkerRestartSession } from '../core/gameStartRecovery.js';
import {
  annotateStartupFailure, clearStartupRetry,
  findBrokenModules, presentStartupFailure, presentWorkerRestartFailure, startupProbeHrefs, summarizeStartupError,
} from './bootStartupFailure.js';

bootMark('boot-entry-evaluated');

function sessionStore() {
  try { return window.sessionStorage; } catch { return null; }
}

// intro.css used to stand the HUD down through body:has(#boot-overlay:not(.hidden)) — a document
// :has() whose re-scan ran on every HUD mutation all session. The overlay's .hidden flag now mirrors
// into body.sf-boot-open here; every writer (loadingPresenter, failure panes, boot error paths) is
// covered by the one observer. index.html ships the class set because the veil starts visible.
//
// HITCH-HUNT-3: a veil that is presenting the real flight picture under itself (the pre-roll, when
// loadingPresenter sets data-veil-scene) is not a reason to keep the HUD out of the render tree: the
// HUD and the screens are laid out and painted *behind* it there, so the frame that uncovers the
// picture is one class change instead of their first layout.
function watchBootVeil(overlay) {
  if (!overlay || typeof MutationObserver !== 'function' || !document.body) return;
  const sync = () => {
    const open = !overlay.classList.contains('hidden') && overlay.dataset?.veilScene !== '1';
    if (document.body.classList.contains('sf-boot-open') !== open) {
      document.body.classList.toggle('sf-boot-open', open);
    }
  };
  new MutationObserver(sync).observe(overlay, { attributes: true, attributeFilter: ['class', 'data-veil-scene'] });
  sync();
}

// The shipped faces load in parallel with the title chunk, and the title is not
// mounted until they settle — so its first frame is already in the game's type.
// Capped and never throwing: a hung or missing file costs at most the timeout
// (fonts.css keeps font-display:swap, so text still shows either way).
const BOOT_FONT_SPECS = [
  '400 12px "Instrument Sans"',
  '500 12px "Spline Sans Mono"',
  '400 12px "Archivo"',
  '400 12px "Bricolage Grotesque"',
  '800 28px "SpaceFace Stencil"',
];

async function awaitBootFonts({ doc, timeoutMs = 1500 } = {}) {
  try {
    const load = doc?.fonts?.load;
    if (typeof load !== 'function') return;
    const cap = Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : 1500;
    let timer = null;
    try {
      await Promise.race([
        Promise.allSettled(BOOT_FONT_SPECS.map((spec) => {
          try { return load.call(doc.fonts, spec); } catch (_) { return Promise.reject(_); }
        })),
        new Promise((resolve) => { timer = setTimeout(resolve, cap); }),
      ]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  } catch (_) { /* fonts never block boot */ }
}

// index.html parks the game's sheets on media="print" so they never hold the start picture back.
// Each one goes live as it lands (or fails); the title is built once none is parked.
function lateSheets(doc) {
  return Promise.all([...doc.querySelectorAll?.('link[rel="stylesheet"][media="print"]') || []].map((link) => new Promise((done) => {
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
  })));
}

async function start() {
  if (SF_DEV && new URLSearchParams(window.location.search).get('opening') === 'tare') {
    const { startTare } = await import('./tareOpening.js');
    return startTare(new URLSearchParams(window.location.search).get('beat'), null, start);
  }
  const overlay = document.getElementById('boot-overlay');
  watchBootVeil(overlay);
  const workerRestart = createWorkerRestartSession(window);
  const recoveryUi = workerRestart.pending ? await import('./runtimeFailurePresenter.js') : null;
  recoveryUi?.setRuntimeReconnecting(document, 'worker', true);
  const frameHost = startBrowserFrameHost(window);
  let bar, stopPainting;
  try {
    // Paint the same track until mountTitle subscribes the presenter.
    bar = getSharedLoadingDriver(document, window);
    const fill = document.querySelector('[data-loading-progress]');
    if (fill) stopPainting = bar.subscribe(fraction => {
      fill.style.transform = `scaleX(${fraction})`;
      fill.parentNode.setAttribute('aria-valuenow', String(Math.floor(fraction * 100)));
    });
    bar.report({ id: 'boot-modules', progress: .01, ceiling: .14 });
    bar.start();
    bootMark('boot-instrument-mounted');
  } catch (error) { console.warn('[boot] progress unavailable', error); }
  // TITLE-FIRST: the page waits only for the title chunk (titleEntry.js, ~100 small modules with
  // no simulation, render or vendor code). The game graph streams in behind the title, one small
  // wave per presented frame (gameGraphWaves.js), and main.js boots under the title when the last
  // wave has evaluated.
  bootMark('main-import-start');
  const titleModule = import('./titleEntry.js');
  const bootFonts = awaitBootFonts({ doc: document, timeoutMs: 1500 });
  const sheets = lateSheets(document);
  await afterPresent({ required: true });
  try {
    const { mountTitle } = await titleModule;
    bootMark('title-module-evaluated');
    await Promise.all([bootFonts, sheets]);
    bootMark('boot-fonts-settled');
    stopPainting?.();
    const title = await mountTitle({ document, window, workerRestart, frameHost });
    bootMark('main-module-pending');
    // The retry guard only clears once the game itself has booted under the title.
    title.gameReady.then(() => {
      bootMark('main-module-evaluated');
      clearStartupRetry(sessionStore());
    }).catch(() => { /* the title already presented the failure pane */ });
    return title;
  } catch (error) {
    stopPainting?.();
    frameHost.stop();
    bar?.stop();
    if (workerRestart.pending) {
      presentWorkerRestartFailure({ presenter: recoveryUi.createRuntimeFailurePresenter({ document }), session: workerRestart, failure: error });
      return;
    }
    // A failed dynamic import is cached for the document's life, so the one recovery that works
    // is a fresh load: reload once on our own, then stop and say what failed rather than loop.
    const outcome = presentStartupFailure({
      overlay, error, storage: sessionStore(), reload: () => window.location.reload(),
    });
    console.error('[SpaceFace] game module failed to load', error);
    // On the dead end, name the file that cannot parse — the bare "Unexpected token" message
    // does not say. Parse failures only: a fetch or resolution error has no file to re-parse.
    if (outcome === 'failed' && error instanceof SyntaxError) {
      findBrokenModules({ hrefs: startupProbeHrefs(document) }).then((culprits) => {
        if (culprits.length) console.error('[SpaceFace] module file(s) failed to parse:', culprits);
        annotateStartupFailure({ overlay, culprits, summary: summarizeStartupError(error) });
      }).catch(() => { /* the dead-end message already stands */ });
    }
  }
}
void start();
