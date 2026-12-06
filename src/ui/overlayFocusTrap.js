// Shared keyboard focus trap for overlay surfaces (photo mode, replay, clips, modals).
// Pure DOM helpers — no game state, no imports. Tab and Shift+Tab cycle inside the overlay
// and never leak focus into the hidden screen beneath it.

export const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

function isVisible(el) {
  if (!el) return false;
  // Real DOM: strict connectivity. Test doubles without the property are not penalised for it.
  if ('isConnected' in el && !el.isConnected) return false;
  if (el.hidden || el.disabled) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  for (let node = el.parentElement; node; node = node.parentElement) {
    if (node.hidden || node.getAttribute('aria-hidden') === 'true') return false;
  }
  return true;
}

/** All visible, connected, focusable elements inside `container`, in document order. */
export function focusableIn(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisible);
}

/**
 * Focus `preferred` when it is a valid focusable inside `container`, otherwise the first
 * focusable element. Returns the focused element or null when the overlay has nothing focusable.
 */
export function focusFirstControl(container, preferred = null) {
  const items = focusableIn(container);
  if (!items.length) return null;
  const target = preferred && items.includes(preferred) ? preferred : items[0];
  target.focus();
  return target;
}

/**
 * Trap Tab / Shift+Tab inside `container`. Returns true when the event was handled (caller
 * should stopImmediatePropagation); false when native Tab should advance within the overlay.
 */
export function trapOverlayTab(container, ev, { stops = null, step = false } = {}) {
  if (!ev || ev.key !== 'Tab') return false;
  // `stops` lets a screen name its own Tab order (a function returning the elements, in order) when
  // document order is not the order the player sees; `step` makes the trap walk the order itself
  // instead of leaving the middle of it to native Tab (roving lists park most buttons at tabindex -1).
  const items = stops ? stops(container) : focusableIn(container);
  if (!items.length) return false;
  const active = container.ownerDocument?.activeElement ?? globalThis.document?.activeElement;
  if (step) {
    const at = active ? items.indexOf(active) : -1;
    const next = at < 0
      ? (ev.shiftKey ? items.length - 1 : 0)
      : (at + (ev.shiftKey ? -1 : 1) + items.length) % items.length;
    ev.preventDefault();
    items[next].focus();
    return true;
  }
  if (!active || !items.includes(active)) {
    ev.preventDefault();
    (ev.shiftKey ? items[items.length - 1] : items[0]).focus();
    return true;
  }
  if (ev.shiftKey && active === items[0]) {
    ev.preventDefault();
    items[items.length - 1].focus();
    return true;
  }
  if (!ev.shiftKey && active === items[items.length - 1]) {
    ev.preventDefault();
    items[0].focus();
    return true;
  }
  return false;
}
