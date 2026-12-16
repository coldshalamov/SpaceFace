// whyReveal.js — the tier-2 "why" reveal, generalised from causeLedger.js (INSTRUMENT_GRAMMAR §7).
//
// THE LADDER SLOT. Tier 2 is hover / focus, NO CLICK: the reason a value reads the way it does,
// one non-diegetic line of text, never a drawer and never a second layer. Tier 3 (DRAWER) and
// tier 1 (always-visible) are other people's jobs; this module must not grow either.
//
// ONE MECHANISM, NOT TWO. `causeLedger.js` already shipped this exact shape for market rows: one
// delegated capture listener pair on `document`, one lazily-created `role="tooltip"` element with
// inline styles, `pointer-events:none`, never speaks. That module now delegates its display to
// THIS one (`showWhyTip` / `hideWhyTip`), so there is a single tooltip element, a single
// positioning routine, and a single visual identity in the codebase. The generalisation adds the
// two things the market hover could not do:
//   • `[data-why]` is read on ANY surface (station workspace and modal screens alike) — the
//     capture-phase listeners sit on `document`, which fires before the screenManager pointer
//     shield can stopPropagation (uiRoot.js documents that a document-level BUBBLE delegate never
//     fires; capture is the only seat in the house).
//   • keyboard focus reveals the same text (`focusin` / `focusout`), anchored to the element rect
//     because a keyboard player has no cursor. A hover-only affordance does not exist for a
//     keyboard player, so every carrier must be focusable (button, or tabindex="0").
//
// ENUMERATED PHRASES ONLY, NEVER INVENTED TEXT (§7). This module renders the literal
// `[data-why]` string or its authored `[data-why-brief]` variant. The bank
// discipline lives at the write sites (causePhrases for prices, CONTRACT_CLAUSES/missionConditions
// for contract terms, REP_REASON_LABELS for standings). An empty or whitespace attribute renders
// nothing at all: if a cause has no phrase, the honest UI is no tooltip, never a guess.
//
// Accessibility contract: while shown, the carrier gets `aria-describedby` pointing at the tip, so
// the same enumerated phrase reaches screen readers. No animation exists to reduce (the reveal is
// display:none → block, readable under reduced-motion by construction), and under forced-colors
// the UA substitutes system canvas colors while the border and text remain.
//
// Headless-safe: importing this module in Node (no `document`) touches no DOM; every access is
// call-time guarded, matching the causeLedger import-before-DOM proof.

import { getStage } from './stage.js';
import { injectMenuSlip } from './orrery/menuSlip.js';

const TIP_ID = 'sf-why-tip';

/** The enumerated reason an element carries, or '' when it carries none (render NOTHING then). */
export function whyTextFor(el) {
  if (!el || typeof el.getAttribute !== 'function') return '';
  const raw = el.getAttribute('data-why-brief') || el.getAttribute('data-why');
  return typeof raw === 'string' ? raw.trim() : '';
}

function tipElement() {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(TIP_ID);
  if (!el || !el.isConnected) {
    // The tip is the printed slip: its sheet lands before the first tip is built.
    injectMenuSlip();
    el = document.createElement('div');
    el.id = TIP_ID;
    el.setAttribute('role', 'tooltip');
    el.style.display = 'none';
    // G16-02: the tip mounts inside the Stage's banner slot — the lane (position:fixed,
    // z-index 1100 to clear the screens) and the look both live in styles/kit.css. A page
    // without the slot host keeps the body mount.
    const stage = getStage();
    const slot = stage && typeof stage.slotEl === 'function' ? stage.slotEl('banner') : null;
    (slot || document.body || document.documentElement).appendChild(el);
  }
  return el;
}

let describedCarrier = null;
let tipOwner = null;

function describe(carrier) {
  if (describedCarrier === carrier) return;
  if (describedCarrier) {
    const others = (describedCarrier.getAttribute('aria-describedby') || '').split(/\s+/)
      .filter(id => id && id !== TIP_ID);
    if (others.length) describedCarrier.setAttribute('aria-describedby', others.join(' '));
    else describedCarrier.removeAttribute('aria-describedby');
  }
  describedCarrier = carrier || null;
  if (carrier) {
    const ids = (carrier.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    if (!ids.includes(TIP_ID)) ids.push(TIP_ID);
    carrier.setAttribute('aria-describedby', ids.join(' '));
  }
}

function placement(el, x, y, preferAbove, anchorRect = null) {
  const pad = 14;
  const gap = 10;
  const edge = 10;
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
  const w = el.offsetWidth || 280;
  const h = el.offsetHeight || 40;
  let left;
  let top;
  if (anchorRect) {
    // Anchored to a control (keyboard focus or explicit element): place cleanly below its bottom
    // edge, or above its top edge when below would clip — never covering the control itself.
    left = anchorRect.left;
    if (left + w > vw - edge) left = (anchorRect.right ?? anchorRect.left) - w;
    left = Math.max(edge, Math.min(left, vw - w - edge));
    const below = (anchorRect.bottom ?? y) + gap;
    const above = (anchorRect.top ?? y) - gap - h;
    if (preferAbove) {
      top = above >= edge ? above : (below + h <= vh - edge ? below : Math.max(edge, vh - h - edge));
    } else {
      top = below + h <= vh - edge ? below : (above >= edge ? above : Math.max(edge, vh - h - edge));
    }
  } else {
    // Pointer seat: flip left of the cursor when near the right viewport edge so right-side
    // readouts (e.g. Hold 0/12) are not obscured by a clamped tip sliding back under the cursor.
    left = x + pad;
    if (left + w > vw - edge && x - pad - w >= edge) left = x - pad - w;
    left = Math.max(edge, Math.min(left, vw - w - edge));
    top = preferAbove ? y - pad - h : y + pad;
    if (!preferAbove && top + h > vh - edge && y - pad - h >= edge) top = y - pad - h;
    else if (preferAbove && top < edge && y + pad + h <= vh - edge) top = y + pad;
    top = Math.max(edge, Math.min(top, vh - h - edge));
  }
  return { left: Math.round(left), top: Math.round(top), width: w, height: h };
}

function place(el, x, y, preferAbove, anchorRect = null) {
  const seat = placement(el, x, y, preferAbove, anchorRect);
  el.style.left = seat.left + 'px';
  el.style.top = seat.top + 'px';
}

function visibleReserveRect(panel) {
  // Inverse-scaled HUD lines can project outside the panel's measured box; marked lines keep their lane.
  const node = panel && typeof panel.querySelector === 'function'
    ? panel.querySelector('[data-why-reserve]')
    : null;
  if (!node || node.hidden === true) return null;
  if (typeof node.getAttribute === 'function' && node.getAttribute('hidden') !== null) return null;
  return typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
}

function overlaps(a, b) {
  return !!(a && b && a.left < b.right && a.left + a.width > b.left
    && a.top < b.bottom && a.top + a.height > b.top);
}

function show(text, x, y, owner, anchorEl) {
  const el = tipElement();
  if (!el) return;
  if (anchorEl && typeof anchorEl.getAttribute === 'function' && anchorEl.getAttribute('data-why-brief') !== null) {
    el.setAttribute('data-visor-tip', '');
  } else {
    el.removeAttribute('data-visor-tip');
  }
  el.textContent = String(text);
  el.style.display = 'block';
  if (anchorEl) {
    const rect = typeof anchorEl.getBoundingClientRect === 'function'
      ? anchorEl.getBoundingClientRect()
      : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 };
    const panel = anchorEl.closest?.('[data-why-above]');
    if (panel) {
      const bounds = panel.getBoundingClientRect();
      const centered = rect.left + (rect.width - el.offsetWidth) / 2;
      const left = Math.max(bounds.left, Math.min(centered, bounds.right - el.offsetWidth));
      const x = left - 14;
      const y = bounds.top + 5;
      const reserve = visibleReserveRect(panel);
      const first = placement(el, x, y, true);
      if (reserve && overlaps(first, reserve)) place(el, x, reserve.top + 5, true);
      else place(el, x, y, true);
    }
    else {
      const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
      const h = el.offsetHeight || 60;
      place(el, rect.left, rect.bottom, rect.bottom + 10 + h > vh - 10, rect);
    }
  } else {
    place(el, x, y, false);
  }
  tipOwner = owner;
}

/**
 * Show the shared tip with EXACTLY `text` (enumerated prose; never composed here).
 * `(x, y)` is the pointer seat; the tip seats beside it, clamped to the viewport.
 * `owner` names the showing mechanism ('data-why' for the reveal itself, 'causeLedger' for the
 * market hover) so a sibling consumer's stale hide calls cannot erase another's live tip: ONE
 * element, many sanctioned writers, each able to retract only what it showed.
 */
export function showWhyTip(text, x, y, owner = 'shared') {
  show(text, x, y, owner, null);
}

/** Anchor the shared tip to an element rect — the keyboard-focus seat (no cursor exists). */
export function showWhyTipForElement(text, el, owner = 'shared') {
  show(text, 0, 0, owner, el);
}

/**
 * Hide the shared tip and drop the live aria-describedby link. With `requestedOwner`, hides ONLY
 * if that mechanism is the current owner — the ownership guard that stops a legacy mouseover
 * sweep (causeLedger hides on every non-market row it sees) from erasing a [data-why] reveal the
 * pointer is still resting on. No argument hides unconditionally (teardown).
 */
export function hideWhyTip(requestedOwner) {
  if (requestedOwner !== undefined && tipOwner !== null && requestedOwner !== tipOwner) return;
  tipOwner = null;
  describe(null);
  if (typeof document === 'undefined') return;
  const el = document.getElementById(TIP_ID);
  if (el) el.style.display = 'none';
}

function carrierFrom(ev) {
  const target = ev && ev.target;
  if (!target || typeof target.closest !== 'function') return null;
  const carrier = target.closest('[data-why]');
  return carrier && whyTextFor(carrier) ? carrier : null;
}

/**
 * mountWhyReveal() — install the ONE delegated reveal for `[data-why]`.
 * Returns { destroy } (idempotent). Safe headless: a no-op with no document.
 */
export function mountWhyReveal(quiet = null) {
  if (typeof document === 'undefined') return { destroy() {} };
  // OPENING-1b: an optional gate (the opening rail is speaking) keeps hover/focus tips off the glass.
  const hushed = () => { try { return typeof quiet === 'function' && quiet() === true; } catch { return false; } };

  let pointerCarrier = null;
  // Hover means the pointer moved onto the carrier. A screen or HUD element appearing beneath a
  // stationary cursor must not read as a deliberate hover and cover the first thing the player is
  // trying to read.
  const onPointerMove = (ev) => {
    const carrier = carrierFrom(ev);
    const powerTile = !!(carrier && carrier.closest('[data-why-above]'));
    if (!carrier || (hushed() && !powerTile)) {
      pointerCarrier = null;
      hideWhyTip('data-why');
      return;
    }
    if (carrier === pointerCarrier && tipOwner === 'data-why') return;
    if (powerTile) showWhyTipForElement(whyTextFor(carrier), carrier, 'data-why');
    else showWhyTip(whyTextFor(carrier), ev.clientX, ev.clientY, 'data-why');
    describe(carrier);
    pointerCarrier = carrier;
  };
  const onPointerOut = (ev) => {
    const target = ev && ev.target;
    if (!target || typeof target.closest !== 'function') return;
    const carrier = target.closest('[data-why]');
    if (!carrier) return;
    const next = ev.relatedTarget;
    if (next && typeof carrier.contains === 'function' && carrier.contains(next)) return;
    hideWhyTip('data-why');
  };
  const onFocusIn = (ev) => {
    const carrier = carrierFrom(ev);
    const powerTile = !!(carrier && carrier.closest('[data-why-above]'));
    if (!carrier || (hushed() && !powerTile)) { hideWhyTip('data-why'); return; }
    showWhyTipForElement(whyTextFor(carrier), carrier, 'data-why');
    describe(carrier);
  };
  const onFocusOut = (ev) => {
    const target = ev && ev.target;
    if (!target || typeof target.closest !== 'function') return;
    const carrier = target.closest('[data-why]');
    if (!carrier) return;
    const next = ev.relatedTarget;
    if (next && typeof carrier.contains === 'function' && carrier.contains(next)) return;
    hideWhyTip('data-why');
  };

  // Touch has no hover. Reveal while a finger rests on the carrier and
  // leave its native tap and scroll gestures alone.
  const onTouchStart = (ev) => {
    if (ev.pointerType === 'touch') onFocusIn(ev);
  };
  const onTouchEnd = (ev) => {
    if (ev.pointerType === 'touch') hideWhyTip('data-why');
  };

  // CAPTURE on document: the seat that fires before any inner stopPropagation (see header).
  document.addEventListener('pointerdown', onTouchStart, true);
  document.addEventListener('pointerup', onTouchEnd, true);
  document.addEventListener('pointercancel', onTouchEnd, true);
  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('pointerout', onPointerOut, true);
  document.addEventListener('focusin', onFocusIn, true);
  document.addEventListener('focusout', onFocusOut, true);

  let destroyed = false;
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener('pointerdown', onTouchStart, true);
      document.removeEventListener('pointerup', onTouchEnd, true);
      document.removeEventListener('pointercancel', onTouchEnd, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      hideWhyTip();
      const el = document.getElementById(TIP_ID);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    },
  };
}

export default mountWhyReveal;
