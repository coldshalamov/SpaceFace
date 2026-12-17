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
import { requestUiFrame } from './uiFrameClock.js';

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

export function createScreenManager(ctx) {
  const { state, bus } = ctx;
  const timeEffects = ctx.timeEffects || createTimeEffects(state);
  const screensRoot = document.getElementById('screens');
  const backdrop = document.getElementById('modal-backdrop');

  // id -> { def, el, mounted, exitTimer }
  const registry = new Map();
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
  function cancelPendingFocus() {
    pendingFocus?.disconnect();
    pendingFocus = null;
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
    observer.observe(root);
  }
  // one keydown trap (active whenever a modal is open)
  const disposeKeyTrap = registerScreenHandler({ shortcut: 'global', onKeyDown: _trapKeydown });

  function register(def) {
    if (!def || !def.id) throw new Error('screen def needs an id');
    registry.set(def.id, { def, el: null, mounted: false, exitTimer: null });
  }

  function cancelPendingExit(rec) {
    if (!rec || rec.exitTimer == null) return;
    clearTimeout(rec.exitTimer);
    rec.exitTimer = null;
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
        rec.el = null;
        if (el.parentNode) el.parentNode.removeChild(el);
        return rec;
      }
      rec.mounted = true;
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
    // Mirror the display choice syncVisibility makes for a real open — a kit
    // screen's grid shell must not be clobbered by a flex write.
    el.style.display = (typeof el.classList?.contains === 'function'
      && (el.classList.contains('k-screen') || el.classList.contains('dp-frame'))) ? 'grid' : 'flex';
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

  function syncVisibility() {
    const topId = stack[stack.length - 1] || null;
    for (const [id, rec] of registry) {
      if (!rec.el) continue;
      if (id === topId) {
        if (stack[stack.length - 2] === 'pause') rec.el.setAttribute('data-from-pause', '');
        else rec.el.removeAttribute('data-from-pause');
        // A cached screen may be reopened before its previous 200ms exit transition settles.
        // Cancel that stale callback so it cannot hide the newly active screen.
        cancelPendingExit(rec);
        // A kit screen (styles/kit.css `.k-screen`) lays out as a grid; an inline `flex` here
        // would override it. The deckplate frame (.dp-frame, src/ui/deckplate/layout.js) is the
        // same head/body/foot grid — the station dropped k-screen but still is a grid shell.
        // Every other screen keeps the legacy flex root.
        // Injected screen layouts (e.g. orrery constellation screens) pin `display` with
        // !important on the root; that rule outranks the hide path's important none only if the
        // none is still sitting on the element — clear the property so the fresh value applies.
        clearInlineDisplay(rec.el.style);
        rec.el.style.display = (typeof rec.el.classList?.contains === 'function'
          && (rec.el.classList.contains('k-screen') || rec.el.classList.contains('dp-frame'))) ? 'grid' : 'flex';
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
        requestUiFrame(() => {
          rec.el.classList.remove('sf-screen--entering');
          rec.el.classList.add('sf-screen--visible');
        });
      } else {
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
    document.body.dataset.kScreen = topEl ? (topEl.dataset.screen || '') : '';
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
    ensureStagePlate(topEl);
    applyStageStatus(topEl, 'loading');
    state.ui.stageRequest = {
      scene: spec.scene,
      hullFile: spec.hullFile || null,
      hullDefId: spec.hullDefId || null,
      onStatus: (status) => {
        // Late statuses from a stage whose screen has already closed must not relabel the new top.
        if (stageOwnerId !== topId) return;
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
    if (!registry.has(id)) { console.warn(`[screenManager] unknown screen "${id}"`); return; }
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
    const prev = activeDef();
    if (prev && prev.onHide) { try { prev.onHide(ctx); } catch (e) { console.error(e); } }
    if (prevId) captureScroll(prevId, registry.get(prevId));
    const rec = build(id);
    if (!rec || !rec.el) {
      focusStack.pop();
      if (prev && prev.onShow) { try { prev.onShow(ctx); } catch (e) { console.error(e); } }
      syncVisibility();
      return false;
    }
    stack.push(id);
    syncVisibility();
    if (rec && rec.def.onShow) { try { rec.def.onShow(ctx); } catch (e) { console.error(e); } }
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
    const closing = activeDef();
    if (closing && closing.onHide) { try { closing.onHide(ctx); } catch (e) { console.error(e); } }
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
        el.classList.remove('sf-screen--exiting');
        hideImportant(el.style);
      }, 200); // matches the 0.2s exiting transition
    }

    stack.pop();
    const restoreTarget = focusStack.pop();
    cancelPendingFocus();
    syncVisibility();
    const next = activeDef();
    if (next && next.onShow) { try { next.onShow(ctx); } catch (e) { console.error(e); } }
    if (next && next.refresh) { try { next.refresh(ctx); } catch (e) { console.error(e); } }
    // Focus after visibility + onShow so the newly exposed top screen is the fallback root.
    if (stack.length) {
      const nextId = stack[stack.length - 1];
      const nextRec = nextId && registry.get(nextId);
      restoreScroll(nextId, nextRec);
      // Prefer the captured opener when still connected, visible, and inside the top screen.
      // Invalid openers → deterministic first focusable in the exposed screen (locked root menu too).
      focusShownScreen(nextRec, restoreTarget);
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
      const closing = activeDef();
      if (closing && closing.onHide) { try { closing.onHide(ctx); } catch (e) { console.error(e); } }
      stack.pop();
      focusStack.pop();
      cancelPendingFocus();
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
    while (stack.length) {
      const closing = activeDef();
      if (closing && closing.onHide) { try { closing.onHide(ctx); } catch (e) { console.error(e); } }
      stack.pop();
    }
    focusStack.length = 0;
    cancelPendingFocus();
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
    const stacked = stack.indexOf(id);
    if (stacked >= 0) {
      stack.splice(stacked, 1);
      // A submenu above a released station must return to the station's opener.
      // Its own opener was inside the element we're about to dispose.
      focusStack.splice(stacked < stack.length ? stacked + 1 : stacked, 1);
    }
    if (!rec.mounted) {
      if (stacked >= 0) syncVisibility();
      return;
    }
    if (rec.def.onHide) { try { rec.def.onHide(ctx); } catch (e) { console.error(e); } }
    if (rec.def.dispose) { try { rec.def.dispose(); } catch (e) { console.error(e); } }
    rec.mounted = false;
    if (rec.el && rec.el.parentNode) rec.el.parentNode.removeChild(rec.el);
    rec.el = null;
    // The warm stamp answered for the dropped element's layout pass — a released screen
    // that stays prewarm-queued (newGame/saveLoad ride BOOT_SCREEN_EXPORTS) would hit
    // `painted === true` on every later wave and pay a cold mount+layout at its next open.
    rec.painted = false;
    if (stacked >= 0) syncVisibility();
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
    timeEffects.clear('ui:pausing-screen');
    for (const rec of registry.values()) {
      cancelPendingExit(rec);
      if (rec && rec.mounted && rec.def && rec.def.onHide) {
        try { rec.def.onHide(ctx); } catch (_) {}
      }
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

  return {
    register, pushScreen, popScreen, replaceScreen, closeAll, releaseScreen,
    isOpen, hasScreen, top, getActiveScreenDef, refreshTop, syncVisibility, syncHudAccessibility,
    isLiveOverlay, locked, destroy, prewarm, paintWarm,
    // The mode presentation shows, worker edges included: the same answer body[data-game-mode] paints.
    mode: () => effectiveMode(),
    screenMemory,
  };
}
