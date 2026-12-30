// Player-owned placement for movable flight HUD surfaces. This is presentation state only: it is
// stored under settings so a normal game save carries it, without touching simulation ownership.

import { applyLaneSetting, laneWriteSetting } from '../core/simLaneSharedCommands.js';
import { HUD_SCALE_MIN, HUD_SCALE_MAX } from './hudSize.js';
import { finiteOr, clampNumber, round2 } from '../core/math.js';

const LAYOUT_KEY = 'hudLayout';
const EDGE_GUTTER = 12;
const DRAG_START_PX = 4; // a Ctrl-click that never travels this far moves nothing

/**
 * Lets the player Ctrl-drag `element`. A placement is saved in window pixels, exactly where the player
 * left it, and is held inside the window only when it is drawn: a smaller window shows the panel at its
 * edge and a larger one puts it back.
 *
 * `host` is the element a placed panel lives in. The panel moves there if it is somewhere else, and its
 * position is worked out against the host's own corner and scale, because a contained or scaled host is
 * what `position:fixed` resolves against. Without one the panel is placed against the window.
 */
export function createHudDragController({ state, bus, element, key, host = null, documentRef, windowRef } = {}) {
  const doc = documentRef || (element && element.ownerDocument) || (typeof document !== 'undefined' ? document : null);
  const view = windowRef || (typeof window !== 'undefined' ? window : null);
  if (!state || !element || !key) return inertController();

  let dragging = null;
  let suppressClick = false;
  let destroyed = false;
  let sizeObserver = null;
  const offs = [];

  if (element.dataset) element.dataset.hudDraggable = key;
  element.setAttribute('title', 'Hold Ctrl and drag to reposition. Saved with this game.');
  element.setAttribute('data-hud-draggable', key);
  element.classList && element.classList.add('sf-hud-draggable');

  function apply() {
    if (destroyed) return null;
    // Phone flight has its own seats and no Ctrl-drag to undo a placement with.
    const phone = doc?.documentElement?.dataset?.sfMobileFlight === '1';
    const placement = phone ? null : (dragging && dragging.at) || readHudLayout(state, key);
    if (!placement) {
      if (element.classList?.contains('sf-hud-positioned')) {
        clearInlinePlacement(element);
        element.classList.remove('sf-hud-positioned');
      }
      return null;
    }
    if (host && element.parentNode !== host) host.appendChild(element);
    element.classList && element.classList.add('sf-hud-positioned');
    const style = element.style;
    style.position = 'fixed';
    style.right = 'auto';
    style.bottom = 'auto';
    style.transform = 'none';
    style.transformOrigin = '0 0';
    style.zIndex = '40';
    // Measured from the host's corner: near the far edge a box with no width of its own shrinks.
    if (!dragging) { style.left = '0px'; style.top = '0px'; }
    const shown = holdInWindow(placement, dragging || measure(element), viewportSize(view, doc));
    const frame = hostFrame(host);
    style.left = `${round2((shown.x - frame.left) / frame.scale)}px`;
    style.top = `${round2((shown.y - frame.top) / frame.scale)}px`;
    return shown;
  }

  function onPointerDown(event) {
    if (destroyed || !event || event.button !== 0 || !event.ctrlKey) return;
    const rect = measure(element);
    const startX = finiteOr(event.clientX, rect.left);
    const startY = finiteOr(event.clientY, rect.top);
    dragging = {
      pointerId: event.pointerId,
      startX,
      startY,
      offsetX: startX - rect.left,
      offsetY: startY - rect.top,
      width: rect.width,
      height: rect.height,
      at: null, // the live position, once the pointer has really moved
    };
    stopEvent(event);
  }

  function onPointerMove(event) {
    if (!dragging || !samePointer(event, dragging.pointerId)) return;
    const x = finiteOr(event.clientX, dragging.startX);
    const y = finiteOr(event.clientY, dragging.startY);
    const starting = !dragging.at;
    if (starting && Math.hypot(x - dragging.startX, y - dragging.startY) < DRAG_START_PX) return;
    dragging.at = holdInWindow({ x: x - dragging.offsetX, y: y - dragging.offsetY }, dragging, viewportSize(view, doc));
    apply();
    if (starting) {
      suppressClick = true;
      element.classList && element.classList.add('is-hud-dragging');
      // Taken after apply(): moving the panel to its host would drop an earlier capture.
      if (typeof element.setPointerCapture === 'function' && dragging.pointerId != null) {
        try { element.setPointerCapture(dragging.pointerId); } catch (_) {}
      }
    }
    stopEvent(event);
  }

  function finishDrag(event) {
    if (!dragging || !samePointer(event, dragging.pointerId)) return;
    const { at, pointerId } = dragging;
    dragging = null;
    if (!at) return;
    element.classList && element.classList.remove('is-hud-dragging');
    if (typeof element.releasePointerCapture === 'function' && pointerId != null) {
      try { element.releasePointerCapture(pointerId); } catch (_) {}
    }
    const placement = writeHudLayout(state, key, at);
    apply();
    if (bus && typeof bus.emit === 'function') bus.emit('hud:layoutChanged', { key, placement });
    stopEvent(event);
    // A browser normally follows pointerup with click. Drop that click so Ctrl-dragging the Band
    // never also retunes it; the timeout also clears the guard when the browser suppresses click.
    setTimeout(() => { suppressClick = false; }, 0);
  }

  function onClick(event) {
    if (!suppressClick) return;
    suppressClick = false;
    stopEvent(event);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    for (const off of offs.splice(0)) {
      try { off(); } catch (_) {}
    }
    if (sizeObserver) sizeObserver.disconnect();
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('click', onClick, true);
    element.classList && element.classList.remove('is-hud-dragging');
  }

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('click', onClick, true);
  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('pointermove', onPointerMove);
    doc.addEventListener('pointerup', finishDrag);
    doc.addEventListener('pointercancel', finishDrag);
    offs.push(() => doc.removeEventListener('pointermove', onPointerMove));
    offs.push(() => doc.removeEventListener('pointerup', finishDrag));
    offs.push(() => doc.removeEventListener('pointercancel', finishDrag));
  }
  if (view && typeof view.addEventListener === 'function') {
    view.addEventListener('resize', apply);
    offs.push(() => view.removeEventListener('resize', apply));
  }
  if (bus && typeof bus.on === 'function') {
    offs.push(bus.on('save:loaded', apply));
    offs.push(bus.on('game:new', apply));
    // After every settings listener, so a new HUD size is already on the page when this measures.
    offs.push(bus.on('settings:changed', () => queueMicrotask(apply)));
  }
  apply();
  // A panel can load hidden and grow later. Only its size at the time says where it still fits.
  if (view && typeof view.ResizeObserver === 'function') {
    sizeObserver = new view.ResizeObserver(() => { if (!dragging) apply(); });
    sizeObserver.observe(element);
  }
  return { apply, destroy };
}

/** `at` moved the least it takes to keep a box of `size` inside the window's gutter. */
function holdInWindow(at, size, viewport) {
  return {
    x: clampNumber(at.x, EDGE_GUTTER, Math.max(EDGE_GUTTER, viewport.width - size.width - EDGE_GUTTER)),
    y: clampNumber(at.y, EDGE_GUTTER, Math.max(EDGE_GUTTER, viewport.height - size.height - EDGE_GUTTER)),
  };
}

/** Where a placed panel's own 0,0 is on screen, and how many screen pixels one of its pixels covers. */
function hostFrame(host) {
  const rect = host && typeof host.getBoundingClientRect === 'function' ? host.getBoundingClientRect() : null;
  // Read from the width alone. A placed panel no longer holds its host open, so the host can be 0 px tall.
  // offsetWidth is a whole number, so a difference under a pixel is rounding, not a scale.
  const drawn = finiteOr(rect && rect.width, 0);
  const own = finiteOr(host && host.offsetWidth, 0);
  return {
    left: finiteOr(rect && rect.left, 0),
    top: finiteOr(rect && rect.top, 0),
    scale: own > 0 && Math.abs(drawn - own) >= 1 ? drawn / own : 1,
  };
}

// FB-100: HUD presentation keys live on settings.video so they persist with the profile and
// ride the same settings:changed apply path as --ui-scale. hudLayout owns turning them into
// the two CSS variables #hud consumes — scale composes with --ui-scale, opacity is the HUD's
// own multiplier so it never fights the pause-dim or blowout animations on other surfaces.
// The HUD scale limits live with the size steps (hudSize.js), so the arrows and the chart clamp the same way.
export { HUD_SCALE_MIN, HUD_SCALE_MAX };
export const HUD_OPACITY_MIN = 0.3;
export const HUD_OPACITY_MAX = 1;

export function applyHudPresentationFromSettings(settings, root) {
  const video = settings && settings.video && typeof settings.video === 'object' ? settings.video : {};
  const hudScale = Number.isFinite(Number(video.hudScale))
    ? Math.min(HUD_SCALE_MAX, Math.max(HUD_SCALE_MIN, Number(video.hudScale))) : 1;
  const hudOpacity = Number.isFinite(Number(video.hudOpacity))
    ? Math.min(HUD_OPACITY_MAX, Math.max(HUD_OPACITY_MIN, Number(video.hudOpacity))) : 1;
  const el = root && root.style && typeof root.style.setProperty === 'function' ? root : null;
  if (el) {
    el.style.setProperty('--sf-hud-scale', String(hudScale));
    el.style.setProperty('--sf-hud-opacity', String(hudOpacity));
    // The flight HUD's corner groups take a scale only while the player has sized the HUD (UI scale ×
    // HUD scale away from 1); at 1 they carry no scale at all, so their stacking is untouched
    // (visorHudSkin.js HUD_SIZE_CSS).
    const uiScale = Number(settings && settings.uiScale) > 0 ? Number(settings.uiScale) : 1;
    const sized = Math.abs(uiScale * hudScale - 1) > 1e-3;
    if (typeof el.setAttribute === 'function' && typeof el.removeAttribute === 'function') {
      if (sized) el.setAttribute('data-sf-hud-sized', '1'); else el.removeAttribute('data-sf-hud-sized');
    }
  }
  return { hudScale, hudOpacity };
}

export function readHudLayout(state, key) {
  const slot = state && state.settings && state.settings.ui && state.settings.ui[LAYOUT_KEY];
  const placement = slot && slot[key];
  if (!placement || !Number.isFinite(placement.x) || !Number.isFinite(placement.y)) return null;
  return { x: Math.round(placement.x), y: Math.round(placement.y) };
}

export function writeHudLayout(state, key, placement) {
  if (!state || !key || !placement || !Number.isFinite(placement.x) || !Number.isFinite(placement.y)) return null;
  const entry = { x: Math.round(placement.x), y: Math.round(placement.y) };
  // The HUD reads its own copy of the settings. The simulation worker keeps the copy that is saved.
  applyLaneSetting(state, 'settings.ui.hudLayout', { key, ...entry });
  laneWriteSetting(state, 'settings.ui.hudLayout', { key, ...entry });
  return entry;
}

/** True once the player has moved any HUD panel. */
export function hudLayoutMoved(state) {
  const slot = state?.settings?.ui?.[LAYOUT_KEY];
  return !!slot && Object.keys(slot).some((key) => readHudLayout(state, key));
}

/** Every moved panel goes back to its own seat. */
export function resetHudLayout(state, bus) {
  applyLaneSetting(state, 'settings.ui.hudLayout', null);
  laneWriteSetting(state, 'settings.ui.hudLayout', null);
  if (bus && typeof bus.emit === 'function') {
    bus.emit('settings:changed', { section: 'ui', key: LAYOUT_KEY });
    bus.emit('hud:layoutChanged', { key: null, placement: null });
  }
}

function clearInlinePlacement(element) {
  element.style.position = '';
  element.style.left = '';
  element.style.top = '';
  element.style.right = '';
  element.style.bottom = '';
  element.style.transform = '';
  element.style.transformOrigin = '';
  element.style.zIndex = '';
}

function measure(element) {
  const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
  return {
    left: finiteOr(rect && rect.left, 0),
    top: finiteOr(rect && rect.top, 0),
    width: Math.max(1, finiteOr(rect && rect.width, finiteOr(element.offsetWidth, 160))),
    height: Math.max(1, finiteOr(rect && rect.height, finiteOr(element.offsetHeight, 42))),
  };
}

function viewportSize(view, doc) {
  const root = doc && doc.documentElement;
  return {
    width: Math.max(320, finiteOr(view && view.innerWidth, finiteOr(root && root.clientWidth, 1280))),
    height: Math.max(240, finiteOr(view && view.innerHeight, finiteOr(root && root.clientHeight, 720))),
  };
}

function samePointer(event, pointerId) {
  return pointerId == null || !event || event.pointerId == null || event.pointerId === pointerId;
}

function stopEvent(event) {
  if (!event) return;
  if (typeof event.preventDefault === 'function') event.preventDefault();
  if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();
  else if (typeof event.stopPropagation === 'function') event.stopPropagation();
}

function inertController() { return { apply: () => null, destroy() {} }; }

// ── Bottom-center lane contract (planetHud / fieldHud / massSeedHud) ────────────────────────
// The three flight tell pills share one centered lane above the bottom band. Solo, each keeps
// its authored seat (PLANET/FIELD/MSEED_LANE_BASE — the tuned offsets). Co-visible, they
// negotiate one-way: the highest-priority voice keeps its seat, the lower visible voices stack
// one LANE_SLOT_STEP above it, and a cooldown voice stays silent entirely while a load-bearing
// voice (environmental or better) occupies the lane — readiness seconds are the least valuable
// line on the deck. Negotiation is a pure function of the visible-claim set (claim-then-query),
// so the registry's update order cannot flip who wins; at most one frame settles after a
// simultaneous appearance.

export const LANE_PILL_HEIGHT = 26; // the pills' rendered height (12px etch, padding, hairline)
export const LANE_GAP = 10; // clear glass between stacked instruments
export const LANE_SLOT_STEP = LANE_PILL_HEIGHT + LANE_GAP;

// Voice classes, highest value first. Denial is fieldHud's charter and never yields or hides.
export const LANE_PRIORITY = { cooldown: 0, environmental: 1, active: 2, denial: 3 };
// Same-class ties resolve to a fixed instrument rank: the band readout leads, then fieldwork,
// then the seed. Constant, so a stable lane never flickers between two equal voices.
export const LANE_TIE_RANK = { planet: 0, field: 1, mseed: 2 };

// The authored seats — the offsets the three sheets already paint at. Solo output is unchanged.
export const PLANET_LANE_BASE = 142;
export const FIELD_LANE_BASE = 146;
export const MSEED_LANE_BASE = 118;

const laneClaims = new Map();
const LANE_CLAIM_TTL_S = 2; // sim seconds; a claim whose owner stops refreshing expires (pause-safe)

export function resetBottomLaneClaims() { laneClaims.clear(); }

export function releaseBottomLaneClaim(id) { laneClaims.delete(id); }

// Claim this frame's voice, then read the whole lane. Returns the bottom offset to sit at in px,
// or { visible: false } when this voice must stay silent (cooldown under a load-bearing voice).
export function claimBottomLaneSeat(id, priority, base, now = 0) {
  laneClaims.set(id, {
    id,
    priority: Number.isFinite(priority) ? priority : LANE_PRIORITY.active,
    base: Number.isFinite(base) ? base : 0,
    tie: LANE_TIE_RANK[id] ?? 9,
    at: Number.isFinite(now) ? now : 0,
  });
  return negotiateBottomLaneSeat(Array.from(laneClaims.values()), id, now);
}

export function negotiateBottomLaneSeat(claims, id, now = Infinity) {
  const live = (claims || []).filter((claim) => claim && Number.isFinite(claim.priority)
    && (now === Infinity || !(Number.isFinite(claim.at) && now - claim.at > LANE_CLAIM_TTL_S)));
  const loadBearing = live.some((claim) => claim.priority > LANE_PRIORITY.cooldown);
  const seats = live.filter((claim) => claim.priority !== LANE_PRIORITY.cooldown || !loadBearing);
  seats.sort((a, b) => (b.priority - a.priority) || (a.tie - b.tie));
  const mine = seats.find((claim) => claim.id === id);
  if (!mine) return { visible: false };
  return { visible: true, bottom: seats[0].base + seats.indexOf(mine) * LANE_SLOT_STEP };
}

