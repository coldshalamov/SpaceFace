// The instrument and native media own the first frame BEFORE the game graph.
import { bootMark } from '../core/bootTimeline.js';
import { getSharedLoadingDriver } from './loadingProgressDriver.js';
import { yieldForBootPaint } from '../core/bootScheduler.js';
import { getBootVisualizer } from './bootVisualizer.js';
import {
  annotateStartupFailure, clearStartupRetry,
  findBrokenModules, presentStartupFailure, startupProbeHrefs, summarizeStartupError,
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

async function start() {
  // WEB-FIRST-RUN-1: the inline gate has already painted the one plain refusal page. Do not fetch
  // the game graph behind it (the graph is a dynamic import, so returning here keeps the phone or
  // the no-WebGL2 browser on the text page instead of downloading and parsing 39 MB for nothing).
  if (typeof window !== 'undefined' && window.__SF_REFUSAL__) return;
  const overlay = document.getElementById('boot-overlay');
  watchBootVeil(overlay);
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
  // The game graph evaluates while the movie proves itself — native playback is
  // compositor-driven, so the eval burst cannot freeze the film. The old
  // media-first handoff serialized the whole module graph behind the playback
  // proof: up to 9 s of dead time before main.js even began.
  bootMark('main-import-start');
  const mainModule = import('../main.js');
  // BOOT-PARALLEL-1: the presentation registry graph (renderer, HUD and screen owners, the
  // modules main.js does not import itself) used to start downloading only when boot() reached
  // it, after the game graph had downloaded and evaluated and the opening data had arrived:
  // three network phases in series, which a phone's high-latency link pays in full. Every lane
  // needs it (main.js imports it on the worker lane; core/registry.js imports it statically on
  // the in-process lane), so request it beside the game graph. The module map keeps one record
  // per URL: main.js's own import('./runtime/presentationRegistry.js') joins this load instead
  // of starting another, and a failure resurfaces there, inside boot()'s recovery path, as it
  // did before. The refusal return above keeps a refused page from fetching either graph.
  // Its modules may now evaluate before boot() has loaded the census, set the locale or read the
  // saved settings, so none of them may read those at module scope (none does today).
  import('../runtime/presentationRegistry.js').catch(() => { /* boot() re-imports and reports */ });
  void Promise.all([ring?.ready, artwork?.playbackReady ?? artwork?.ready])
    .then((proofs) => {
      bootMark('boot-media-proof', proofs?.[1]?.reason || proofs?.[1]?.status || 'settled');
    })
    .catch(() => {});
  await yieldForBootPaint();
  try {
    await mainModule;
    bootMark('main-module-evaluated');
    clearStartupRetry(sessionStore());
    // Boot's rich optics are baked into its clip. The live remix remains on the
    // title route, but cannot put a frozen opaque GL canvas over native boot media.
    void import('./introSignalRemixBoot.js').then(module => module.installIntroSignalRemix())
      .catch(() => { /* Decoration cannot block boot. */ });
  } catch (error) {
    ring?.stop(); artwork?.stop();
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
