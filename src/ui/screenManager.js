// ScreenManager (ARCHITECTURE §5.1) — owns the modal screen stack.
import { laneSetMode } from '../core/simLaneSharedCommands.js';
//
//   state.ui.screenStack: string[]   (top = active modal; empty = pure flight HUD)
//
// Every modal screen is built ONCE and cached in #screens; only the top of the stack is
// display:flex, all others display:none (DOM retained so scroll/tab state persists).
// Every pushed screen is an interruption surface: the simulation freezes, the flight HUD becomes
// inaccessible, and the active screen owns input until the stack returns to empty.
// Popping back to an empty stack removes modal chrome and resumes the prior aggregate time state.
//
// Screen modules never write timeScale. ScreenManager owns one aggregate ui:pausing-screen request
// and emits sim:pause/sim:resume exactly once at the empty/non-empty boundary.

import { createTimeEffects } from '../core/timeEffects.js';
import { registerScreenHandler } from '../core/inputCapture.js';
import { createScreenMemory } from './screenMemory.js';
import { requestUiFrame, cancelUiFrame } from './uiFrameClock.js';
import { markArrival, turnMenuPage } from './uiFeel.js';

// Known inventory retained as an auditable product contract and for audio-policy probes. Runtime
// pause ownership is deliberately based on stack occupancy, so a newly registered future screen
// cannot accidentally become a live combat overlay because somebody forgot to extend this list.
const PAUSING_SCREENS = new Set([
  'pause', 'mainMenu', 'newGame', 'gameOver', 'settings', 'saveLoad', 'help', 'codex',
  'drill', 'base', 'station', 'sandbox',
  'ship', 'range', 'footprint',
  'galaxyMap', 'missionLog', 'techTree', 'pilotTree', 'automation',
  'crucible', 'crucibleDraft', 'crucibleRefit', 'crucibleResults', 'pilotCards',
]);
const PAUSE_REQUEST = Object.freeze({ scale: 0 });

// Injected screen layouts pin `display` with !important; only an important inline none beats
// them. Plain style objects (headless fixtures) fall back to the ordinary property.
function hideImportant(style) {
  if (typeof style.setProperty === 'function') style.setProperty('display', 'none', 'important');
  else style.display = 'none';
}

function clearInlineDisplay(style) {
  if (typeof style.removeProperty === 'function') style.removeProperty('display');
}

/** The inline display every open screen gets. A kit screen (styles/kit.css `.k-screen`) and the
 * deckplate frame (`.dp-frame`) are grid shells; every other screen keeps the legacy flex root. */
export function screenShellDisplay(el) {
  return typeof el.classList?.contains === 'function'
    && (el.classList.contains('k-screen') || el.classList.contains('dp-frame')) ? 'grid' : 'flex';
}

export function createScreenManager(ctx) {
  const { state, bus } = ctx;
  const timeEffects = ctx.timeEffects || createTimeEffects(state);
  const screensRoot = document.getElementById('screens');
  const backdrop = document.getElementById('modal-backdrop');

  // id -> { def, el, mounted, exitTimer }
  const registry = new Map();
  // The painted rooms load right behind the title, never in front of it: the title's own closure has a
  // module budget (boot-chunk-split.test.mjs). A screen built before they arrive gets its room on arrival.
  let hangRoom = null, roomsComing = null;
  function fetchRooms() {
    roomsComing ||= import('./screenRooms.js').then((rooms) => {
      hangRoom = rooms.hangRoom;
      for (const [id, rec] of registry) seatRoom(id, rec);
    }).catch((err) => console.warn('[screenManager] the painted rooms did not load:', err));
  }
  function seatRoom(id, rec) {
    if (!hangRoom || !rec.mounted || rec.room) return;
    rec.room = hangRoom(id, rec.el);
    if (rec.shown) rec.room?.enter();
  }
  // ensure the stack lives on ui state (transient; reset on load)
  if (!Array.isArray(state.ui.screenStack)) state.ui.screenStack = [];
  const stack = state.ui.screenStack;

  // G16-03 the Stage enforces: while a station/menu screen is on the stack the Stage's dialog
  // seat is held — a centre dialog raised underneath (confirm.js) waits in the slot's queue and
  // mounts when the last screen closes, never drawn over the open screen.
  const uiStage = ctx.stage && typeof ctx.stage.hold === 'function' ? ctx.stage : null;
  let dialogHold = null;
  function syncDialogHold(open) {
    if (!uiStage) return;
    if (open && !dialogHold) dialogHold = uiStage.hold('dialog');
    else if (!open && dialogHold) { dialogHold.release(); dialogHold = null; }
  }

  let pauseEmitted = false;
  // A worker-lane mode write is asynchronous: opening Pause can leave the main
  // mirror in `flight` while the queued `paused` write is still in flight. Keep
  // the aggregate boundary's resume eligibility separately from that mirror so
  // releasing the last modal can queue the matching `flight` write as well.
  let pauseResumeEligible = false;
  // Worker mode edges are authoritative for presentation before the main mirror
  // catches up. Keep the latest published edge for lock and pause decisions.
  let latestPublishedMode = null;
  // A main-side menu transition publishes its edge before the worker has applied the queued
  // paused write that opened Pause. Worker mode ACKs carry only `mode`, while main-side
  // transitions carry `previousMode`; keep a narrow fence so that one stale paused ACK cannot
  // unlock the title. A later loading/flight intent keeps the same fence until the worker crosses
  // the old menu boundary, so starting a new game is not regressed by that delayed ACK.
  let menuHandoffFence = null; // { intentMode: string }
  let destroyed = false;

  function effectiveMode() {
    return latestPublishedMode || state.mode;
  }

  // J4 screen state memory (build map §11.12). A per-screen bag persisted per save, so the map, the
  // ship and the station open where the player left them. Published on ctx so screens read/write it
  // in their own onShow/onHide — the manager cannot know what a screen considers state.
  //
  // The manager DOES own scroll position generically: it is the one piece of per-screen state that
  // is uniform across every screen, invisible until missing, and costs each screen zero code. Tabs,
  // filters and layer sets are screen-specific and stay opt-in.
  const screenMemory = ctx.screenMemory || createScreenMemory(state);
  ctx.screenMemory = screenMemory;

  const SCROLL_KEY = '__scroll';
  function scrollables(root) {
    if (!root || !root.querySelectorAll) return [];
    return Array.from(root.querySelectorAll('[data-sf-scroll]'));
  }
  /** Capture scroll offsets for any element the screen opted in with `data-sf-scroll="<name>"`. */
  function captureScroll(id, rec) {
    if (!rec || !rec.el) return;
    const map = {};
    for (const el of scrollables(rec.el)) {
      const name = el.getAttribute('data-sf-scroll');
      if (name && el.scrollTop > 0) map[name] = Math.round(el.scrollTop);
    }
    if (Object.keys(map).length) screenMemory.set(id, { [SCROLL_KEY]: map });
  }
  /** Restore them after onShow, so the screen has rendered the content being scrolled. */
  function restoreScroll(id, rec) {
    if (!rec || !rec.el) return;
    const map = screenMemory.read(id, SCROLL_KEY, null);
    if (!map) return;
    for (const el of scrollables(rec.el)) {
      const name = el.getAttribute('data-sf-scroll');
      if (name && map[name] != null) el.scrollTop = Number(map[name]) || 0;
    }
  }

  // UX-6: focus management. On each push we snapshot the currently-focused element so popScreen can
  // restore it — keyboard + screen-reader users return to the button that opened the modal instead
  // of being dropped at the document root. Paired with a focus trap (Tab/Shift-Tab cycle inside the
  // active screen) so focus can't escape into the inert HUD.
  const focusStack = [];   // [HTMLElement|null] — the element focused before each push
  function _focusableInside(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )).filter((el) => {
      if (el.disabled) return false;
      if (el.inert) return false;
      if (el.hidden) return false;
      if (el.getAttribute('aria-disabled') === 'true') return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      if (el.style && el.style.display === 'none') return false;
      if (el.style && el.style.visibility === 'hidden') return false;
      const t = el.getAttribute('tabindex');
      if (t != null && Number(t) < 0) return false;
      // Include the screen root: Pause → Replay/Clips sets visibility:hidden + inert on it,
      // and a walk that stops before the root still tabs hidden Resume.
      let parent = el.parentNode;
      while (parent) {
        if (parent.inert) return false;
        if (parent.hidden) return false;
        if (parent.style && (parent.style.display === 'none' || parent.style.visibility === 'hidden')) return false;
        if (parent.getAttribute && parent.getAttribute('aria-hidden') === 'true') return false;
        if (parent === root) break;
        parent = parent.parentNode;
      }
      return true;
    });
  }
  function _trapKeydown(ev) {
    if (ev.key !== 'Tab') return;
    const topId = stack[stack.length - 1];
    if (!topId) return;
    const rec = registry.get(topId);
    if (!rec || !rec.el || rec.el.style.display === 'none') return;
    const items = _focusableInside(rec.el);
    if (!items.length) { ev.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (ev.shiftKey) {
      if (active === first || !rec.el.contains(active)) { ev.preventDefault(); last.focus(); }
    } else {
      if (active === last || !rec.el.contains(active)) { ev.preventDefault(); first.focus(); }
    }
  }
  // Opener is restorable only when still connected, visible, and not inert/disabled.
  // Hidden or detached openers fall through to the deterministic top-screen fallback.
  function _isRestorableOpener(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (!el.isConnected || typeof el.focus !== 'function') return false;
    if (el.disabled) return false;
    if (el.hidden) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
    let p = el.parentNode;
    while (p && p !== document && p !== document.documentElement) {
      if (p.hidden) return false;
      if (p.getAttribute && p.getAttribute('aria-hidden') === 'true') return false;
      if (p.style && (p.style.display === 'none' || p.style.visibility === 'hidden')) return false;
      p = p.parentNode;
    }
    return true;
  }
  function focusControl(el) {
    if (document.activeElement === el) return true;
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      try { el.focus(); } catch (_) { return false; }
    }
    return document.activeElement === el;
  }
  let pendingFocus = null;
  let pendingFocusRec = null;
  function cancelPendingFocus() {
    pendingFocus?.disconnect();
    pendingFocus = null;
    pendingFocusRec = null;
  }
  function focusShownScreen(rec, opener = null) {
    if (!rec?.el || rec !== registry.get(top())) return;
    cancelPendingFocus();
    const root = rec.el;
    const initial = document.activeElement;
    const settle = () => {
      if (destroyed || rec !== registry.get(top()) || rec.el !== root || root.inert) return;
      // On return, the opener beats an onShow default. A newer choice by the
      // player while layout was pending always wins.
      const active = document.activeElement;
      const inScreen = active && root.contains(active) && _isRestorableOpener(active);
      if (inScreen && (active !== initial || !opener)) return;
      if (_isRestorableOpener(opener) && root.contains(opener) && focusControl(opener)) return;
      if (!inScreen) focusControl(_focusableInside(root)[0] || root);
    };
    // The initial size delivery is after layout, before paint. Focusing the
    // freshly mounted dialog synchronously would lay out the whole HUD first.
    const Observer = document.defaultView?.ResizeObserver;
    if (!Observer) { settle(); return; }
    const observer = new Observer(() => {
      if (pendingFocus !== observer) return;
      cancelPendingFocus();
      settle();
    });
    pendingFocus = observer;
    pendingFocusRec = rec;
    observer.observe(root);
  }
  // one keydown trap (active whenever a modal is open)
  const disposeKeyTrap = registerScreenHandler({ shortcut: 'global', onKeyDown: _trapKeydown });

  function register(def) {
    if (!def || !def.id) throw new Error('screen def needs an id');
    registry.set(def.id, {
      def, el: null, mounted: false, exitTimer: null, enterFrame: null,
      shown: false, hiddenNotified: false, _hiding: false,
    });
  }

  function cancelPendingExit(rec) {
    if (!rec || rec.exitTimer == null) return;
    clearTimeout(rec.exitTimer);
    rec.exitTimer = null;
  }

  function cancelPendingEnter(rec) {
    if (!rec || rec.enterFrame == null) return;
    cancelUiFrame(rec.enterFrame);
    rec.enterFrame = null;
  }

  // Exactly one onShow per showing and one onHide per hiding, however the stack churns
  // around the screen (cover, unwind, closeAll, replace, release, destroy) — with one
  // bounded exception: at the seen-guards' break edges (push loop, closeAll allowance)
  // a retained top is left exactly as found rather than hung or double-delivered. Covered
  // screens already received onHide when they were covered, so teardown paths must not
  // deliver it again: screens stop intervals/listeners in onHide, and a second delivery
  // double-stops them and replays the close cue. onHide is gated on hiddenNotified rather
  // than shown so a screen preset on the stack — or prewarmed and never shown — still gets
  // the one teardown onHide the release/destroy paths have always run. Flags flip before
  // the hook runs, so a hook that itself pushes/pops cannot recurse into a second delivery.
  // notifyShow likewise refuses a hiding screen: a nested show inside onHide must not
  // reset shown/hiddenNotified mid-hook (that would re-arm a second onHide delivery and
  // strand shown=true on a screen the outer operation is about to take off-stack).
  function notifyShow(rec) {
    if (!rec || !rec.def || rec.shown || rec._hiding) return;
    rec.shown = true;
    rec.hiddenNotified = false;
    rec.room?.enter();
    if (rec.def.onShow) { try { rec.def.onShow(ctx); } catch (e) { console.error(e); } }
  }
  function notifyHide(rec) {
    if (!rec || !rec.def || rec.hiddenNotified) return;
    rec.hiddenNotified = true;
    rec.shown = false;
    rec.room?.leave();
    if (rec.def.onHide) {
      // shown=false around the hook also describes a covered top, so hiding is tracked
      // separately: a hook re-pushing its own still-top screen must read as "going away"
      // (the outer pop is about to take it off-stack), never as the covered-top reveal
      // in pushScreen. A boolean suffices — hiddenNotified above already stops a
      // re-entrant notifyHide on this rec reaching the hook a second time, so the flag
      // can only ever be raised by this one outer invocation. Hook errors keep today's
      // contract (logged here, never propagated); finally only clears the flag.
      rec._hiding = true;
      try { rec.def.onHide(ctx); } catch (e) { console.error(e); }
      finally { rec._hiding = false; }
    }
  }

  // Re-expose the stack top after the screen above it left: resume its lifecycle (the
  // cover-time onHide stopped its recurring work), then refresh, scroll and focus —
  // the same order popScreen has always used.
  function revealTop(opener = null) {
    if (!stack.length) return;
    const id = stack[stack.length - 1];
    const rec = id && registry.get(id);
    if (!rec) return;
    notifyShow(rec);
    if (rec.def && rec.def.refresh) { try { rec.def.refresh(ctx); } catch (e) { console.error(e); } }
    restoreScroll(id, rec);
    focusShownScreen(rec, opener);
  }

  function build(id) {
    const rec = registry.get(id);
    if (!rec) return null;
    if (!rec.mounted) {
      const el = document.createElement('div');
      el.className = 'screen';
      el.dataset.screen = id;
      el.style.display = 'none';
      // Cached screens stay mounted for scroll/tab continuity. Keep every inactive screen out of
      // both keyboard navigation and the accessibility tree until it becomes the stack owner.
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', _screenAccessibleName(rec.def, id));
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('tabindex', '-1');
      el.inert = true;
      screensRoot.appendChild(el);
      rec.el = el;
      try { if (rec.def.mount) rec.def.mount(el, ctx); }
      catch (err) {
        console.error(`[screenManager] mount("${id}") failed:`, err);
        // A throwing mount leaves a half-built root — drop it and keep mounted:false so the
        // next push rebuilds from scratch instead of presenting the partial tree forever.
        // Identity guard: a mount may navigate (push this same id, whose nested mount
        // installs a replacement element and sets mounted=true). Only reset the record
        // when it still points at THIS attempt's element; touching a replaced record
        // would orphan the nested showing (live element, rec.el=null, dead repush).
        if (rec.el === el) {
          rec.el = null;
          if (el.parentNode) el.parentNode.removeChild(el);
        }
        return rec;
      }
      rec.mounted = true;
      if (hangRoom) seatRoom(id, rec);
      else if (id === 'mainMenu' && typeof requestIdleCallback === 'function') requestIdleCallback(fetchRooms, { timeout: 1500 });
      else fetchRooms();
      // Some screens stamp aria-modal='true' as static markup in mount(); the manager owns that
      // attribute (syncVisibility) — a warmed mount that is not stack top must not keep it.
      if (stack[stack.length - 1] !== id) {
        // Mount can install !important layout rules; preserve the inactive-screen invariant
        // before the prewarm drain yields to its next frame or computed-style observers.
        hideImportant(el.style);
        el.removeAttribute('aria-modal');
      }
    }
    return rec;
  }

  // Mount a registered-but-unbuilt screen while its root stays hidden — the prewarm path
  // lets menu dwell pay the DOM/stylesheet cost that would otherwise land inside the first
  // open's flight frame. build() itself is failure-safe; a throwing mount stays unmounted.
  function prewarm(id) {
    return build(id);
  }

  // Force one style+layout pass on a mounted-but-hidden root. A display:none mount never
  // enters the render tree — its first in-flight open pays stylesheet compile, layout, and
  // lazy font subsets inside the live frame. visibility:hidden still styles and lays out
  // (fonts in laid-out text resolve; paint is skipped), and #ui-root carries
  // contain:layout+paint with absolute-positioned screen roots, so the one-frame flash
  // cannot disturb live UI. A racing real open wins: syncVisibility owns the element then.
  function paintWarm(id) {
    const rec = build(id);
    if (!rec || !rec.el || rec.painted) return;
    // A racing real open owns the element — its open already paid mount+layout,
    // and the warm's hidden write would fight it.
    if (stack[stack.length - 1] === id) return;
    rec.painted = true;
    const el = rec.el;
    clearInlineDisplay(el.style);
    el.style.display = screenShellDisplay(el);
    // position:fixed keeps the warmed root out of #screens' flex flow — an
    // in-flow sibling would reflow the visible screen for exactly one frame.
    el.style.position = 'fixed';
    el.style.visibility = 'hidden';
    // The warm must actually render: a display:none subtree (stack empty →
    // #screens hidden) never enters the render tree, so flip the root to
    // rendered-but-hidden for this one frame instead of latching a dead
    // painted stamp that blocks every later warm.
    const rootHidden = screensRoot && screensRoot.style.display === 'none';
    if (rootHidden) {
      screensRoot.style.display = 'flex';
      screensRoot.style.visibility = 'hidden';
    }
    // Force the style+layout pass synchronously, then restore in the same task — an rAF-spanned
    // warm leaves display:flex/grid on the element for a full frame, and a computed-style probe
    // (check-new-game-layout modal semantics) can land inside that window.
    void el.offsetHeight;
    el.style.visibility = '';
    el.style.position = '';
    if (stack[stack.length - 1] !== id) hideImportant(el.style);
    if (rootHidden && screensRoot) {
      screensRoot.style.visibility = '';
      const stillOpen = stack.length > 0
        || (typeof screensRoot.querySelector === 'function'
          && !!screensRoot.querySelector('.sf-find--host'));
      if (!stillOpen) screensRoot.style.display = 'none';
    }
  }

  function syncVisibility(back = false) {
    const topId = stack[stack.length - 1] || null;
    for (const [id, rec] of registry) {
      if (!rec.el) continue;
      if (id === topId) {
        if (stack[stack.length - 2] === 'pause') rec.el.setAttribute('data-from-pause', '');
        else rec.el.removeAttribute('data-from-pause');
        // A cached screen may be reopened before its previous 200ms exit transition settles.
        // Cancel that stale callback so it cannot hide the newly active screen.
        cancelPendingExit(rec);
        // Injected screen layouts (e.g. orrery constellation screens) pin `display` with
        // !important on the root; that rule outranks the hide path's important none only if the
        // none is still sitting on the element — clear the property so the fresh value applies.
        clearInlineDisplay(rec.el.style);
        rec.el.style.display = screenShellDisplay(rec.el);
        // The top screen is always visibility-clean — a paintWarm frame that
        // raced this open must not leave its hidden write behind.
        rec.el.style.visibility = '';
        rec.el.style.position = '';
        rec.el.removeAttribute('aria-hidden');
        rec.el.setAttribute('aria-modal', 'true');
        rec.el.inert = false;
        // Trigger enter animation: start invisible, then fade in next frame
        rec.el.classList.remove('sf-screen--exiting');
        rec.el.classList.add('sf-screen--entering');
        // One pending enter frame per showing, cancelled on hide: a stale frame
        // landing after a rapid hide/reopen must not mark a hidden screen visible
        // (or touch a released screen's replacement element).
        cancelPendingEnter(rec);
        const enterEl = rec.el;
        rec.enterFrame = requestUiFrame(() => {
          rec.enterFrame = null;
          if (destroyed || rec.el !== enterEl || stack[stack.length - 1] !== id) return;
          enterEl.classList.remove('sf-screen--entering');
          enterEl.classList.add('sf-screen--visible');
          markArrival(enterEl);
        });
      } else {
        cancelPendingEnter(rec);
        if (pendingFocusRec === rec) cancelPendingFocus();
        rec.el.classList.remove('sf-screen--visible', 'sf-screen--entering');
        // Injected screen layouts pin display with !important; only an important inline none wins.
        hideImportant(rec.el.style);
        rec.el.setAttribute('aria-hidden', 'true');
        rec.el.removeAttribute('aria-modal');
        rec.el.inert = true;
      }
    }
    const open = stack.length > 0;
    syncDialogHold(open);
    // Kit screens (design/frontend/direction/KIT_SPEC.md §11.1): `body.k-screen-top` removes the
    // legacy #screens still and gradient for a kit root only; `body[data-k-screen]` and the
    // `ui:screenTop` event let the kit derive the frame's temperature from the top screen.
    const topRec = topId ? registry.get(topId) : null;
    const topEl = topRec && topRec.el ? topRec.el : null;
    document.body.classList.toggle('k-screen-top', !!topEl && topEl.classList.contains('k-screen'));
    const nextScreen = topEl ? (topEl.dataset.screen || '') : '';
    turnMenuPage(screensRoot, document.body.dataset.kScreen, nextScreen, back);
    document.body.dataset.kScreen = nextScreen;
    // <html> carries the same word for the rules that style the page root by top screen (a
    // :has(> body[...]) rule there was re-checked on every DOM insertion in the document).
    if (document.documentElement && document.documentElement.dataset) document.documentElement.dataset.kScreen = document.body.dataset.kScreen;
    // The shell ground (deckplate SHELL): in the menu, with no run in progress, a shell screen stands
    // on the title's world out of focus; in a run it keeps the held world. CSS reads the mode here.
    document.body.dataset.gameMode = String(effectiveMode() || '');
    if (bus && typeof bus.emit === 'function') bus.emit('ui:screenTop', { id: document.body.dataset.kScreen || null });
    // When no modal is open, hide the #screens container ENTIRELY — it carries a full-screen
    // background image (the menu art) at z-index 100, which would otherwise sit on top of the
    // flight canvas (z-index 10) and blank the screen after New Game even though the sim is live.
    // A bare global-find palette (`.sf-find--host`) lives in #screens without a stack entry —
    // it owns the same lifted-lid contract, so an open palette also keeps the layer shown.
    if (screensRoot) {
      const findOpen = !open && typeof screensRoot.querySelector === 'function'
        && !!screensRoot.querySelector('.sf-find--host');
      screensRoot.style.display = (open || findOpen) ? 'flex' : 'none';
      screensRoot.inert = !(open || findOpen);
      if (open || findOpen) screensRoot.removeAttribute('aria-hidden');
      else screensRoot.setAttribute('aria-hidden', 'true');
    }

    // Every stack screen is a modal interruption surface. The chart, mission log, automation,
    // settings, and future registered screens all receive the same input fence and simulation
    // freeze. There is deliberately no `.ui-live-screen` downgrade: a beautiful map that lets an
    // off-screen enemy keep killing the player is not a map, it is an ambush.
    const modalOpen = open || state.ui.docked === true || state.ui.fulfillmentBlackoutActive === true;
    const externalModal = state.ui.docked === true || state.ui.fulfillmentBlackoutActive === true;
    document.body.classList.toggle('ui-modal-open', modalOpen);
    document.body.classList.remove('ui-live-screen');
    syncHudAccessibility(open || externalModal || effectiveMode() !== 'flight');
    if (backdrop) {
      backdrop.hidden = !open;
      // The dimmer is visual chrome; the active screen owns the dialog semantics.
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.style.pointerEvents = open ? 'auto' : 'none';
    }
    syncStageRequest(topRec, topEl);
    syncPause();
  }

  // ------------------------------------------------------------------------------- the UI stage
  //
  // A screen declares the lit world it stands on with `stage` on its def — `{ scene: 'berth' }`
  // or a function of ctx for a screen whose world depends on the run. The manager is the only writer
  // of `state.ui.stageRequest`, because the manager is the only thing that knows which screen is on
  // top: screens under the top are display:none, so their world is not the one to draw.
  //
  // The seam is one-way by design. Nothing in `src/ui/` imports the renderer; the request is plain
  // data on state and `src/render/uiStage.js` reads it inside the frozen presentation frame.
  //
  // The manager also owns `data-k-ready` for a staged screen. `data-k-ready="1"` means "the picture
  // this screen was designed around is on the canvas" — the stage is live, or it could not run and
  // the authored plate is the final image. It must never mean "a background image finished
  // decoding", which is the exact fake this packet was written against.
  let stageOwnerId = null;

  function resolveStageSpec(def) {
    if (!def || !def.stage) return null;
    try {
      const spec = typeof def.stage === 'function' ? def.stage(ctx) : def.stage;
      return spec && typeof spec.scene === 'string' ? spec : null;
    } catch (error) {
      console.error('[screenManager] stage spec failed:', error);
      return null;
    }
  }

  /**
   * Every staged screen gets the authored backdrop still, whether or not its own module built one.
   * It holds the frame while the scene assembles and it is the whole picture when the stage cannot
   * run at all — a blocked GPU, a lost context, a host with no WebGL. This is the line that makes
   * "no screen is ever black" true for screens nobody has revisited yet; `styles/kit.css` chooses
   * the image per screen and fades it out when the stage reports live.
   */
  function ensureStagePlate(el) {
    if (!el || typeof el.querySelector !== 'function') return;
    if (el.querySelector('.k-world--plate')) return;
    const plate = document.createElement('div');
    plate.className = 'k-world k-world--plate';
    plate.setAttribute('aria-hidden', 'true');
    el.prepend(plate);
  }

  function applyStageStatus(el, status) {
    if (!el || !el.dataset) return;
    el.dataset.kStage = status;
    // Ready means "the picture this screen was designed around is on the canvas". That is the lit
    // scene, or — when the stage cannot run — the authored plate, which is then the final image.
    // It never means a background finished decoding. `__SF_UI_STAGE__().status` says which of the
    // two a given frame actually is; a capture that shows the plate is not gate zero.
    // 'plate' = the stage runs but its canvas is hidden; 'unavailable' = it cannot run at all.
    // Both mean the authored still is the final picture, so both are ready to photograph.
    el.dataset.kReady = (status === 'live' || status === 'unavailable' || status === 'plate') ? '1' : '0';
  }

  function syncStageRequest(topRec, topEl) {
    const spec = resolveStageSpec(topRec && topRec.def);
    const topId = topRec ? topRec.def.id : null;
    if (!spec) {
      if (stageOwnerId !== null) {
        stageOwnerId = null;
        state.ui.stageRequest = null;
      }
      return;
    }
    if (stageOwnerId === topId && state.ui.stageRequest
      && state.ui.stageRequest.scene === spec.scene) return;
    stageOwnerId = topId;
    // A held world keeps the previous canvas. Its screen supplies the entire
    // foreground, so no lit set will arrive to replace a temporary backdrop.
    if (spec.scene === 'held-world') applyStageStatus(topEl, 'plate');
    else {
      ensureStagePlate(topEl);
      applyStageStatus(topEl, 'loading');
    }
    state.ui.stageRequest = {
      scene: spec.scene,
      hullFile: spec.hullFile || null,
      hullDefId: spec.hullDefId || null,
      onStatus: (status) => {
        // Late statuses from a stage whose screen has already closed must not relabel the new top.
        if (stageOwnerId !== topId) return;
        // Nor may a status from before a release/rebuild relabel the detached element it captured.
        if (!topRec || topRec.el !== topEl) return;
        applyStageStatus(topEl, status);
      },
    };
  }

  function syncHudAccessibility(hidden) {
    const hud = document.getElementById('hud');
    if (!hud) return;
    // Cached on the element so a rebuilt #hud still receives its first write.
    const next = !!hidden;
    if (hud._sfAriaHidden === next) return;
    hud._sfAriaHidden = next;
    if (next) hud.setAttribute('aria-hidden', 'true');
    else hud.removeAttribute('aria-hidden');
    if ('inert' in hud) hud.inert = next;
  }

  function _screenAccessibleName(def, id) {
    const declared = def && def.data && (def.data.ariaLabel || def.data.title);
    if (declared) return String(declared);
    return String(id || 'screen')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase());
  }

  // Reconcile the request unconditionally. A new game/load resets transient effects, so a visible
  // stack must repair its request even while pauseEmitted still reflects the same boundary.
  // pauseEmitted gates only the aggregate event pair.
  function syncPause(modeEvent) {
    // In worker mode the local mirror can still say `flight` when the worker
    // has already accepted a transition to the menu.  Consume that published
    // mode before a later closeAll/pop release can decide whether to resume.
    if (modeEvent && typeof modeEvent.mode === 'string') {
      const nextMode = modeEvent.mode;
      const hasPreviousMode = Object.prototype.hasOwnProperty.call(modeEvent, 'previousMode');

      if (hasPreviousMode) {
        // The immediate main-side edge is the intent fence. Keep it alive across a newer
        // loading/flight intent until the worker has acknowledged the queued menu boundary.
        if (nextMode === 'menu') {
          menuHandoffFence = { intentMode: nextMode };
        } else if (menuHandoffFence) {
          menuHandoffFence.intentMode = nextMode;
        }
      } else if (menuHandoffFence) {
        // The worker's delayed paused edge belongs to the pre-menu command and must not
        // overwrite the published intent. Any non-paused worker edge crosses that fence.
        if (nextMode === 'paused') return;
        const intentMode = menuHandoffFence.intentMode;
        menuHandoffFence = null;
        // A menu ACK that follows a newer loading/flight intent is itself stale. Keep the
        // newer intent visible until its own worker edge arrives.
        if (nextMode === 'menu' && intentMode !== 'menu') return;
      }

      latestPublishedMode = nextMode;
      if (nextMode !== 'flight' && nextMode !== 'paused') {
        pauseResumeEligible = false;
      }
    }
    const mode = effectiveMode();
    if (document.body && document.body.dataset) {
      const nextGameMode = String(mode || '');
      if (document.body.dataset.gameMode !== nextGameMode) document.body.dataset.gameMode = nextGameMode;
    }
    const wantPause = state.ui.docked === true || stack.length > 0;
    if (wantPause) timeEffects.set('ui:pausing-screen', PAUSE_REQUEST);
    else timeEffects.clear('ui:pausing-screen');
    if (wantPause && !pauseEmitted) {
      pauseEmitted = true;
      pauseResumeEligible = mode === 'flight' || mode === 'paused';
      bus.emit('sim:pause', {});
    } else if (!wantPause && pauseEmitted) {
      pauseEmitted = false;
      const shouldResume = pauseResumeEligible
        && (mode === 'flight' || mode === 'paused');
      pauseResumeEligible = false;
      // only resume if the sim is in flight (not at the main menu)
      if (shouldResume) laneSetMode(state, bus, 'flight');
      bus.emit('sim:resume', {});
    }
  }

  function top() { return stack[stack.length - 1] || null; }
  function activeDef() { const id = top(); const rec = id && registry.get(id); return rec ? rec.def : null; }

  function pushScreen(id) {
    if (!registry.has(id)) {
      console.warn(`[screenManager] unknown screen "${id}"`);
      manager.onOpenFailed?.(id);
      return false;
    }
    // Re-pushing the screen already on top is a reopen of the showing in progress:
    // replaying onHide/onShow and growing the stack would re-register the screen's
    // listeners and strand earlier copies under the top. Callers that need a refresh
    // of the top screen use refreshTop(). But stack-top is not the same as showing:
    // replaceScreen pops the screen above and lands here with the below screen as a
    // covered top (shown=false, display:none, inert) — revealing it in place, exactly
    // once, is the only correct answer; a plain early return strands a blank modal.
    // A preset stack top may not even be built yet, so build() runs first (a failed
    // mount reports false and syncs visibility, as in the ordinary push below). The
    // one other not-showing top is a screen inside its own onHide hook (_hiding): the
    // outer pop/replace/closeAll is removing it, so a self-re-push from the hook is a
    // plain no-op — revealing it here would strand shown=true on an off-stack screen
    // and the next real push would then skip its onShow.
    if (top() === id) {
      const topRec = registry.get(id);
      if (topRec?.shown || topRec?._hiding) return;
      const rec = build(id);
      if (!rec || !rec.el) { syncVisibility(); manager.onOpenFailed?.(id); return false; }
      syncVisibility();
      revealTop(focusStack[stack.length - 1]);
      return;
    }
    // A pause submenu links back to an existing screen. Hidden ancestors have
    // already run onHide. Skip them without replaying their onShow effects.
    const pauseIndex = stack.indexOf('pause');
    const existing = stack.lastIndexOf(id);
    if (pauseIndex >= 0 && existing >= pauseIndex) {
      if (existing === stack.length - 1) return;
      const skipped = stack.length - existing - 2;
      stack.splice(existing + 1, skipped);
      focusStack.splice(existing + 2, skipped);
      return popScreen();
    }
    const active = document.activeElement;
    focusStack.push(active && active !== document.body ? active : null);
    // hide currently-visible top
    const prevId = top();
    const prevRec = prevId && registry.get(prevId);
    notifyHide(prevRec);
    // prev's hook may have navigated (pushed/popped above the stack), and hiding
    // the newly revealed top may navigate again (its hook pushes/pops): loop the
    // re-read until the top is stable, so every screen that becomes top here is
    // hidden before syncVisibility covers it — never the screen captured before
    // the hook. Termination is bounded by loopSeen (one hide per screen id):
    // unconditional toggle hooks (P hides→pushes B, B hides→pushes P) oscillate
    // until an id repeats, then break and degrade to the last-seen covered state
    // instead of hanging the caller. One-shot hooks terminate on the stable-top
    // checks. (closeAll carries the same seen guard for its own loop.)
    // curId===id (a hook pushed the target itself; that nested push already
    // showed it) also breaks: hiding it here would only force a second onShow
    // when the outer push below re-shows the cached screen.
    let coveredId = prevId;
    const loopSeen = new Set();
    for (;;) {
      const curId = top();
      if (!curId || curId === coveredId || curId === id) break;
      if (loopSeen.has(curId)) break;
      loopSeen.add(curId);
      const curRec = registry.get(curId);
      notifyHide(curRec);
      captureScroll(curId, curRec);
      coveredId = curId;
    }
    if (prevId) captureScroll(prevId, prevRec);
    const rec = build(id);
    if (!rec || !rec.el) {
      focusStack.pop();
      // Re-read at fail time: build()'s mount may itself have navigated (even
      // emptying the stack), so the screen to restore is whatever is top NOW —
      // never a record captured earlier (showing an off-stack record strands
      // shown=true on a hidden screen). Empty stack: nothing to restore.
      const nowTop = top();
      notifyShow(nowTop ? registry.get(nowTop) : null);
      syncVisibility();
      manager.onOpenFailed?.(id);
      return false;
    }
    // Target already pushed by a hook (or by build's mount) and showing: reuse
    // that showing instead of duplicating the stack entry (two pops to exit,
    // swapped openers). Surplus focus entries trim from the END: the nested
    // push's opener (pushed last, on top) is discarded and our pre-hook pending
    // entry is retained pairing the single entry — pop-end trimming cannot
    // reach it, and revealTop validates the opener with a first-focusable
    // fallback either way (both snapshots usually name the same activeElement).
    // In the common hook-push trace this trims exactly one surplus entry; other
    // navigation shapes leave the arrays equal or short, which trims nothing and
    // the same fallback absorbs. A not-shown top is revealed.
    if (top() === id) {
      while (focusStack.length > stack.length) focusStack.pop();
      if (!rec.shown && !rec._hiding) { syncVisibility(); notifyShow(rec); }
      return;
    }
    stack.push(id);
    syncVisibility();
    notifyShow(rec);
    if (rec && rec.def.refresh) { try { rec.def.refresh(ctx); } catch (e) { console.error(e); } }
    // After onShow AND refresh: the content being scrolled has to exist before an offset means
    // anything. Restoring earlier silently clamps to 0 on an empty container.
    restoreScroll(id, rec);
    focusShownScreen(rec);
  }

  function popScreen() {
    if (!stack.length) return;
    const closingId = stack[stack.length - 1];
    const closingRec = closingId && registry.get(closingId);
    notifyHide(closingRec);
    // Capture AFTER onHide so a screen's own onHide write lands first and this cannot clobber it.
    if (closingId) captureScroll(closingId, closingRec);

    // Fade out the closing screen before removing it
    if (closingRec && closingRec.el) {
      const el = closingRec.el;
      cancelPendingExit(closingRec);
      el.classList.remove('sf-screen--visible', 'sf-screen--entering');
      el.classList.add('sf-screen--exiting');
      closingRec.exitTimer = setTimeout(() => {
        closingRec.exitTimer = null;
        // A reopened or rebuilt screen owns its element again — a stale exit
        // completion must not hide it (syncVisibility also cancels this timer
        // when the screen becomes top; this guards every other route back).
        if (destroyed || closingRec.el !== el || top() === closingId) return;
        el.classList.remove('sf-screen--exiting');
        hideImportant(el.style);
      }, 200); // matches the 0.2s exiting transition
    }

    // Identity-based removal: the hook above may have navigated (pushed, popped,
    // replaced). Pop in place only when the closing screen is still top — the normal
    // path, unchanged. If the hook pushed above it, splice its entry; focusStack is
    // index-aligned with stack (one opener entry per push, kept length-in-sync by every
    // stack splice in this module), so the same index leaves both arrays. If the hook
    // already removed it (self-pop), the entry is gone and popping again would silently
    // take the screen below — off-stack, shown=true, onHide never fired.
    let restoreTarget = null;
    const removedInPlace = top() === closingId;
    if (removedInPlace) {
      stack.pop();
      restoreTarget = focusStack.pop();
      cancelPendingFocus();
    } else {
      const closingIndex = stack.lastIndexOf(closingId);
      if (closingIndex >= 0) {
        stack.splice(closingIndex, 1);
        focusStack.splice(closingIndex, 1);
      }
    }
    syncVisibility(true);
    // Hook navigation already revealed and focused the current top.
    if (!removedInPlace) return;
    // Focus after visibility + onShow so the newly exposed top screen is the fallback root.
    // revealTop prefers the captured opener when still connected, visible, and inside the
    // top screen; invalid openers → deterministic first focusable in the exposed screen.
    if (stack.length) {
      revealTop(restoreTarget);
    } else {
      // Hiding and making #screens inert already releases its active control.
      // An explicit blur here would synchronously lay out the returning flight.
      if (_isRestorableOpener(restoreTarget) && !screensRoot?.contains(restoreTarget)) focusControl(restoreTarget);
    }
  }

  function replaceScreen(id) {
    // Let the same return path hide the outgoing screen and restore its opener.
    if (stack.includes('pause') && stack.lastIndexOf(id) >= stack.indexOf('pause')) return pushScreen(id);
    if (stack.length) {
      const closingId = top();
      notifyHide(closingId && registry.get(closingId));
      // Identity-based removal, as in popScreen: the hook may have navigated, so
      // pop in place only if the closing screen is still top; otherwise splice
      // its index-aligned stack/focus entries, or nothing if the hook removed it.
      if (top() === closingId) {
        stack.pop();
        focusStack.pop();
        cancelPendingFocus();
      } else {
        const closingIndex = stack.lastIndexOf(closingId);
        if (closingIndex >= 0) {
          stack.splice(closingIndex, 1);
          focusStack.splice(closingIndex, 1);
        }
      }
    }
    pushScreen(id);
  }

  function closeAll({ keepTopId = null } = {}) {
    if (keepTopId && top() === keepTopId) {
      // The covered screens have already received onHide. Drop their stack
      // entries and openers while keeping the live modal and its focus fence.
      stack.splice(0, stack.length - 1);
      focusStack.splice(0, focusStack.length, null);
      return;
    }
    // Only the showing top still owes an onHide: covered screens received theirs when
    // they were covered (notifyHide enforces that), so this loop pops them silently.
    // Removal is by identity, as in popScreen: a hook may push above the closing
    // screen, and blind-popping would discard that shown screen without its onHide
    // (invisible zombie) — splice the closing entry instead and close the pushed
    // screen on the next pass. Termination allowance is by INITIAL multiplicity:
    // an id may close at most max(1, initialCount) times, so legitimate duplicate
    // entries ([A,B,A] from ordinary pushes) empty fully, while toggle hooks
    // manufacturing new entries exceed their allowance and break into the teardown
    // below — retained stack top sync-visible exactly as found, never a hang.
    const remaining = new Map();
    for (const id of stack) remaining.set(id, (remaining.get(id) || 0) + 1);
    while (stack.length) {
      const closingId = top();
      const left = remaining.get(closingId) ?? 1;
      if (!left) break;
      remaining.set(closingId, left - 1);
      notifyHide(closingId && registry.get(closingId));
      if (top() === closingId) {
        stack.pop();
        focusStack.pop();
      } else {
        const closingIndex = stack.lastIndexOf(closingId);
        if (closingIndex >= 0) {
          stack.splice(closingIndex, 1);
          focusStack.splice(closingIndex, 1);
        }
      }
    }
    // A new game empties the stack itself (newGameBoot), so the screen it launched from is no longer
    // on it and was never told: it closes here, or its ship ring and loops run on through the flight.
    for (const rec of registry.values()) if (rec.shown && !stack.includes(rec.def.id)) notifyHide(rec);
    if (!stack.length) cancelPendingFocus();
    syncVisibility();
  }

  // Full teardown for a screen the player has permanently left (Launch into flight, a completed
  // load). onHide alone only quiets a screen: the def keeps its cached element, and anything
  // mount() built stays alive with it — a stage hull's WebGLRenderer, its context, its GLBs. That
  // orphaned the New Game / Load stage contexts for entire flights (2026-09-10 census:
  // k-world--stage hasGL:true in flight; design/perf/PERF_ROOT_CAUSE_2026-09-10.md §4). Dispose,
  // drop the cached element, and mark the screen unmounted so the next pushScreen rebuilds it from
  // scratch — every screen's mount() is written to initialize a fresh root.
  function releaseScreen(id) {
    const rec = registry.get(id);
    if (!rec) return;
    cancelPendingExit(rec);
    cancelPendingEnter(rec);
    if (pendingFocusRec === rec) cancelPendingFocus();
    const stacked = stack.indexOf(id);
    const wasTop = stacked >= 0 && stacked === stack.length - 1;
    const opener = wasTop ? focusStack[stacked] : null;
    if (stacked >= 0) {
      stack.splice(stacked, 1);
      // A submenu above a released station must return to the station's opener.
      // Its own opener was inside the element we're about to dispose.
      focusStack.splice(stacked < stack.length ? stacked + 1 : stacked, 1);
    }
    if (rec.mounted) {
      notifyHide(rec);
      rec.room?.dispose();
      rec.room = null;
      if (rec.def.dispose) { try { rec.def.dispose(); } catch (e) { console.error(e); } }
      rec.mounted = false;
      if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
      rec.el = null;
      // The warm stamp answered for the dropped element's layout pass — a released screen
      // that stays prewarm-queued (newGame/saveLoad ride BOOT_SCREEN_EXPORTS) would hit
      // `painted === true` on every later wave and pay a cold mount+layout at its next open.
      rec.painted = false;
    }
    if (stacked >= 0) syncVisibility();
    // Releasing the top uncovers the screen below: syncVisibility displays it, but only
    // its onShow resumes the work its cover-time onHide stopped — without this the
    // uncovered screen is visible and dead.
    if (wasTop && stack.length) revealTop(opener);
  }

  function isOpen() { return stack.length > 0; }
  function hasScreen(id) { return registry.has(id); }
  function getActiveScreenDef() { return activeDef(); }
  function refreshTop() { const d = activeDef(); if (d && d.refresh) { try { d.refresh(ctx); } catch (e) { console.error(e); } } }
  function locked() {
    const d = activeDef();
    if (d && d.data && d.data.locked) return true;
    return effectiveMode() === 'menu' && stack.length === 1 && top() === 'mainMenu';
  }

  function dismissTopFromBackdrop() {
    if (!isOpen() || locked()) return;
    const d = activeDef();
    // Pilot cards own dismissal so the sim hears about a deferred pick.
    if (d?.id === 'pilotCards' && d.onEscape()) return;
    if (d && d.id === 'station') {
      // Implicit station Back: route through the station-exit owner (clean → confirm →
      // committed undock). Nested screens above still pop via the branch below.
      bus.emit('station:exitRequest', {
        intent: 'implicit',
        source: 'backdrop',
        opener: typeof document !== 'undefined' ? document.activeElement : null,
      });
      return;
    }
    popScreen();
  }

  function shieldModalPointerEvent(ev) {
    if (!isOpen()) return;
    if (ev.type === 'contextmenu') ev.preventDefault();
    ev.stopPropagation();
  }

  // Backdrop click dismisses the top screen (unless mid-transaction locked). Station is special:
  // dismissing it is an implicit Back (station:exitRequest) so transient clean + confirm run before
  // any committed dock:undocked — same owner as Esc/B/E, distinct from the explicit Undock control.
  const shieldedPointerEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu'];
  if (screensRoot) {
    shieldedPointerEvents.forEach((type) => {
      screensRoot.addEventListener(type, shieldModalPointerEvent);
    });
  }
  if (backdrop) {
    shieldedPointerEvents.forEach((type) => {
      backdrop.addEventListener(type, shieldModalPointerEvent);
    });
    backdrop.addEventListener('click', dismissTopFromBackdrop);
  }

  // Runtime reset/load paths can clear transient requests without changing the visible stack.
  // Reconcile on their mode/error signals so UI state and the request cannot drift apart.
  const runtimeUnsubscribers = [
    bus.on('mode:changed', syncPause),
    bus.on('save:error', syncPause),
    // Worker-lane UI folds land on the facade after the station screen has
    // already popped.  Reconcile the aggregate source on that main-only
    // resume edge; syncPause still recomputes from the real stack/dock state,
    // so nested screens and other pause owners remain intact.
    bus.on('sim:resume', syncPause),

    // J4, two hooks that are not optional:
    //
    // FLUSH BEFORE A SAVE. Any cached screen can own unsaved tab/filter/scroll state. The save hook
    // writes that state before serialization so every save records the currently visible screen,
    // not the previous session's bag.
    bus.on('save:started', () => {
      const id = top();
      const rec = id && registry.get(id);
      if (!rec || !rec.def) return;
      if (typeof rec.def._rememberScreenState === 'function') {
        try { rec.def._rememberScreenState(); } catch (_) {}
      }
      captureScroll(id, rec);
    }),

    // NOTE — there is deliberately NO `save:loaded` handler clearing the bag here. saveSystem emits
    // save:loaded AFTER it calls _restoreScreenMemory, so clearing on that event would wipe the bag
    // it had just restored. (Written that way first; caught by reading the emit order, not by a
    // test, because an empty bag silently degrades to authored defaults and looks like "the screen
    // just didn't remember.")
    //
    // Cross-save bleed is handled where it actually lives instead: screenMemory.deserialize()
    // REPLACES the bag wholesale, and each screen's restore starts from its authored defaults
    // rather than merging over whatever the singleton happens to be holding from the last save.
  ];

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelPendingFocus();
    disposeKeyTrap();
    if (screensRoot) {
      shieldedPointerEvents.forEach((type) => {
        screensRoot.removeEventListener(type, shieldModalPointerEvent);
      });
    }
    if (backdrop) {
      shieldedPointerEvents.forEach((type) => {
        backdrop.removeEventListener(type, shieldModalPointerEvent);
      });
      backdrop.removeEventListener('click', dismissTopFromBackdrop);
    }
    for (const unsubscribe of runtimeUnsubscribers.splice(0)) {
      try { unsubscribe(); } catch (_) {}
    }
    menuHandoffFence = null;
    stageOwnerId = null;
    screensRoot?.querySelector?.('.sf-menu-wipe')?.remove();
    state.ui.stageRequest = null;
    timeEffects.clear('ui:pausing-screen');
    for (const rec of registry.values()) {
      cancelPendingExit(rec);
      cancelPendingEnter(rec);
      if (rec && rec.mounted) notifyHide(rec);
      if (rec && rec.mounted && rec.def && rec.def.dispose) {
        try { rec.def.dispose(); } catch (_) {}
      }
      if (rec && rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    }
    registry.clear();
    focusStack.length = 0;
    stack.length = 0;
    if (dialogHold) { dialogHold.release(); dialogHold = null; }
    if (screensRoot) {
      screensRoot.style.display = 'none';
      screensRoot.inert = true;
      screensRoot.setAttribute('aria-hidden', 'true');
    }
    if (backdrop) {
      backdrop.hidden = true;
      backdrop.style.pointerEvents = 'none';
    }
    const externalModal = state.ui.docked === true
      || state.ui.fulfillmentBlackoutActive === true;
    document.body.classList.toggle('ui-modal-open', externalModal);
    document.body.classList.remove('ui-live-screen');
    syncHudAccessibility(externalModal || effectiveMode() !== 'flight');
  }

  // Retained for callers that branch on the old API. Universal interruption semantics mean the
  // answer is now always false.
  function isLiveOverlay() {
    return false;
  }

  const manager = {
    // The UI root sets this: every road to a screen (key, pad, door, bus) reports a failed open here.
    onOpenFailed: null,
    register, pushScreen, popScreen, replaceScreen, closeAll, releaseScreen,
    isOpen, hasScreen, top, getActiveScreenDef, refreshTop, syncVisibility, syncHudAccessibility,
    isLiveOverlay, locked, destroy, prewarm, paintWarm,
    // The mode presentation shows, worker edges included: the same answer body[data-game-mode] paints.
    mode: () => effectiveMode(),
    screenMemory,
  };
  return manager;
}
