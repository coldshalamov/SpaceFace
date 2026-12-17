// The instrument and native media own the first frame BEFORE the game graph.
import { bootMark } from '../core/bootTimeline.js';
import { startBrowserFrameHost } from './uiFrameClock.js';
import { getSharedLoadingDriver } from './loadingProgressDriver.js';
import { afterPresent } from '../core/pacedSlice.js';
import { getBootVisualizer } from './bootVisualizer.js';
import { createWorkerRestartSession } from '../core/gameStartRecovery.js';
import {
  annotateStartupFailure, clearStartupRetry,
  findBrokenModules, presentStartupFailure, presentWorkerRestartFailure, startupProbeHrefs, summarizeStartupError,
} from './bootStartupFailure.js';

bootMark('boot-entry-evaluated');

/** The cold boot's real byte receipt: every resource this page has actually received, summed
 *  from the browser's own timing entries. It never drives the bar (the counted stage work does);
 *  it is the honest number beside it, and it stops when the veil lifts. */
function trackBootBytes(doc, win) {
  if (!doc || !win || typeof win.PerformanceObserver !== 'function') return;
  const el = doc.querySelector?.('[data-loading-bytes]');
  const overlay = doc.getElementById?.('boot-overlay');
  if (!el || !overlay) return;
  const seen = new Set();
  let total = 0;
  const paint = () => { el.textContent = total > 0 ? `${(total / 1048576).toFixed(1)} MB loaded` : ''; };
  const add = (entries) => {
    for (const entry of entries || []) {
      if (!entry || seen.has(entry.name)) continue;
      seen.add(entry.name);
      const bytes = Number(entry.transferSize) || Number(entry.encodedBodySize) || 0;
      if (bytes > 0) total += bytes;
    }
    paint();
  };
  const observer = new win.PerformanceObserver((list) => add(list.getEntries()));
  try { observer.observe({ type: 'resource', buffered: true }); } catch (_) { return; }
  add(win.performance?.getEntriesByType?.('resource'));
  if (typeof win.MutationObserver === 'function') {
    const stop = () => {
      if (!overlay.classList.contains('hidden')) return;
      try { observer.disconnect(); } catch (_) { /* already gone */ }
      try { watch.disconnect(); } catch (_) { /* already gone */ }
    };
    const watch = new win.MutationObserver(stop);
    watch.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }
}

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

// The boot film is decoration: any key or click dismisses it from its first
// frame, and it never blocks the game graph. The listener is armed before the
// movie can paint and detaches when the loading veil first lifts — loading
// transitions after the title keep their own movies.
function armBootFilmSkip(overlay, artwork) {
  if (!artwork || typeof artwork.skipFilm !== 'function' || typeof window === 'undefined') return;
  const skip = () => { try { artwork.skipFilm(); } catch (_) { /* decoration */ } };
  // index.html's parse-time catch held the seconds before this module evaluated: take over from
  // it, and honour a key or click that already landed there.
  try { window.__SF_BOOT_FILM_EARLY_SKIP__?.detach?.(); } catch (_) { /* decoration */ }
  if (window.__SF_BOOT_FILM_SKIPPED__ === true) { skip(); return; }
  const detach = () => {
    window.removeEventListener('keydown', skip, true);
    window.removeEventListener('pointerdown', skip, true);
  };
  window.addEventListener('keydown', skip, true);
  window.addEventListener('pointerdown', skip, true);
  if (overlay && typeof MutationObserver === 'function') {
    const observer = new MutationObserver(() => {
      if (!overlay.classList.contains('hidden')) return;
      detach();
      observer.disconnect();
    });
    observer.observe(overlay, { attributes: true, attributeFilter: ['class'] });
  } else {
    setTimeout(detach, 600000); // observers missing: bound the listener's life
  }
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

async function start() {
  const overlay = document.getElementById('boot-overlay');
  watchBootVeil(overlay);
  const workerRestart = createWorkerRestartSession(window);
  const recoveryUi = workerRestart.pending ? await import('./runtimeFailurePresenter.js') : null;
  recoveryUi?.setRuntimeReconnecting(document, 'worker', true);
  const frameHost = startBrowserFrameHost(window);
  let ring = null, artwork = null;
  try {
    // FIRST-PICTURE-1: the shared linear bar (no ring). The loading
    // presenter takes over this same driver when main.js lands, so the
    // boot's first percent is also the presenter's first percent.
    ring = getSharedLoadingDriver(document, window);
    ring.report({ id: 'boot-modules', progress: .01, ceiling: .14, label: 'Loading flight systems' });
    ring.start();
    trackBootBytes(document, window);
    bootMark('boot-instrument-mounted');
  } catch (error) { console.warn('[boot] progress instrument unavailable', error); }
  try {
    artwork = getBootVisualizer(document);
    artwork.start();
    armBootFilmSkip(overlay, artwork);
    bootMark('boot-media-requested');
  } catch (error) { console.warn('[boot] artwork unavailable', error); }
  // TITLE-FIRST: the page waits only for the title chunk (titleEntry.js, ~100 small modules with
  // no simulation, render or vendor code). The game graph streams in behind the title, one small
  // wave per presented frame (gameGraphWaves.js), and main.js boots under the title when the last
  // wave has evaluated. The refusal return above keeps a refused page from fetching any of it.
  bootMark('main-import-start');
  const titleModule = import('./titleEntry.js');
  const bootFonts = awaitBootFonts({ doc: document, timeoutMs: 1500 });
  void Promise.all([ring?.ready, artwork?.playbackReady ?? artwork?.ready])
    .then((proofs) => {
      bootMark('boot-media-proof', proofs?.[1]?.reason || proofs?.[1]?.status || 'settled');
    })
    .catch(() => {});
  await afterPresent({ required: true });
  try {
    const { mountTitle } = await titleModule;
    bootMark('title-module-evaluated');
    await bootFonts;
    bootMark('boot-fonts-settled');
    const title = await mountTitle({ document, window, workerRestart, frameHost });
    bootMark('main-module-pending');
    // The retry guard only clears once the game itself has booted under the title.
    title.gameReady.then(() => {
      bootMark('main-module-evaluated');
      clearStartupRetry(sessionStore());
    }).catch(() => { /* the title already presented the failure pane */ });
    // Boot's rich optics are baked into its clip. The live remix remains on the
    // title route, but cannot put a frozen opaque GL canvas over native boot media.
    void import('./introSignalRemixBoot.js').then(module => module.installIntroSignalRemix())
      .catch(() => { /* Decoration cannot block boot. */ });
  } catch (error) {
    frameHost.stop();
    ring?.stop(); artwork?.stop();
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
