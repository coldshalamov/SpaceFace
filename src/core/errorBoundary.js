// Global error boundary + the bounded ring of recent runtime errors.
//
// An uncaught exception or an unhandled promise rejection used to die silently in the console:
// the player saw a frozen game and a beta tester had nothing to copy into a report. This module
//  - keeps the last RING_MAX errors (message, short stack head, mode, sim time) for the
//    diagnostics report (src/ui/diagnosticsReport.js), and
//  - tells the player once per TOAST_COOLDOWN_MS that something went wrong, through the
//    presentation-only receipt route (src/core/receiptPresenter.js), never the event bus: the
//    notice is raised by the wall clock, and a bus `toast` is heard by simulation listeners too.
//    It does NOT read `window.SF`: that handle exists only inside SF_DEBUG_ONLY blocks that the
//    retail bundle strips, so a boundary that used it was silent in exactly the build players run.
//
// Defensive by construction: the boundary guards everything else, so nothing here may throw.
// Pure of main.js (which runs boot() at import time) so the behaviour is unit-testable.

import { describeError, sanitizeErrorText } from './errorText.js';
import { presentReceipt } from './receiptPresenter.js';
import { wallNowMs as defaultNow } from './wallNow.js';

export const RING_MAX = 20;
export const TOAST_COOLDOWN_MS = 10000;

export { sanitizeErrorText };

/**
 * createErrorBoundary({ now, log }) -> { install, attach, record, recent, reset }
 *  - install(target)  listen for `error` / `unhandledrejection` on a window-like target.
 *  - attach({ getState, present })  the toast route: `present(spec)` shows a receipt (default: the
 *    shared presentation-only presenter, never the event bus). Errors before attach are ringed,
 *    never toasted.
 *  - record(label, err, { silent })  put one error in the ring (and toast when attached + off
 *    cooldown, unless silent).
 *  - recent()  copy of the ring, oldest first.
 */
export function createErrorBoundary({ now = defaultNow, log } = {}) {
  const ring = [];
  let present = null;
  let getState = null;
  let lastToastAt = -Infinity;
  let suppressed = 0;
  const installed = new WeakSet();
  const logError = typeof log === 'function'
    ? log
    : (label, err) => { if (typeof console !== 'undefined' && console.error) console.error('[SpaceFace]', label, err); };

  function snapshotState() {
    try {
      const state = typeof getState === 'function' ? getState() : null;
      if (!state) return {};
      const out = {};
      if (typeof state.mode === 'string') out.mode = state.mode;
      if (Number.isFinite(state.simTime)) out.simTime = Math.round(state.simTime * 10) / 10;
      return out;
    } catch (_) { return {}; }
  }

  function toast() {
    if (typeof present !== 'function') return;
    const t = now();
    if (t - lastToastAt < TOAST_COOLDOWN_MS) { suppressed += 1; return; }
    const extra = suppressed;
    const text = extra > 0
      ? `Something went wrong again — ${extra + 1} errors were logged. If the game stops responding, reload it.`
      : 'Something went wrong, and the error was logged. If the game stops responding, reload it.';
    let shown = false;
    try { shown = present({ text, kind: 'warn', ttl: 6 }) !== false; } catch (_) { /* never throw from the boundary */ }
    // A line nobody could show (the receipt lane is not up yet) spends neither the cooldown nor the count.
    if (shown) { suppressed = 0; lastToastAt = t; }
  }

  function record(label, err, opts) {
    // Console always gets the full error (devtools is the source of truth).
    try { logError(label, err); } catch (_) { /* ignore */ }
    let entry;
    try {
      const d = describeError(err);
      entry = { at: Math.round(now()), label: String(label), message: d.message, stack: d.stack, ...snapshotState() };
      ring.push(entry);
      while (ring.length > RING_MAX) ring.shift();
    } catch (_) { entry = null; }
    if (!(opts && opts.silent)) { try { toast(); } catch (_) { /* ignore */ } }
    return entry;
  }

  function install(target) {
    if (!target || typeof target.addEventListener !== 'function' || installed.has(target)) return false;
    installed.add(target);
    try {
      target.addEventListener('error', (ev) => {
        // The browser's "ResizeObserver loop" notice is not a fault: it reports that a layout
        // change was carried into the next frame, nothing threw (ev.error is null), and every
        // engine's crash reporter drops it. Toasting it told players something went wrong whenever
        // the window or a panel resized (lane 1 and the lead, 12-07).
        if (ev && !ev.error && /^ResizeObserver loop/.test(String(ev.message || ''))) return;
        // ev.error is the thrown value for uncaught exceptions; ev.message is the fallback.
        record('uncaught error', ev && (ev.error || ev.message));
      });
      target.addEventListener('unhandledrejection', (ev) => {
        // ev.reason is the rejection value (an Error, a string, or anything thrown).
        record('unhandled rejection', ev && (ev.reason != null ? ev.reason : ev));
      });
    } catch (_) { return false; }
    return true;
  }

  return {
    install,
    attach(opts) {
      present = opts && typeof opts.present === 'function' ? opts.present : (opts ? presentReceipt : null);
      getState = opts && typeof opts.getState === 'function' ? opts.getState : null;
    },
    record,
    recent: () => ring.map((e) => ({ ...e })),
    reset() { ring.length = 0; present = null; getState = null; lastToastAt = -Infinity; suppressed = 0; },
  };
}

// The shared instance main.js installs and the diagnostics report reads.
const shared = createErrorBoundary();

/** Install the global listeners on the page (idempotent). Safe before the game exists. */
export function installGlobalErrorBoundary(target = (typeof window !== 'undefined' ? window : null)) {
  return shared.install(target);
}
/** Arm the receipt route (and hand over a state reader for mode / sim time). */
export function attachErrorBoundary(opts) { shared.attach(opts); }
/** Put an error in the ring from a caught site (e.g. a boot failure) without a global event. */
export function recordRuntimeError(label, err, opts) { return shared.record(label, err, opts); }
/** The last RING_MAX errors, oldest first. */
export function recentRuntimeErrors() { return shared.recent(); }
