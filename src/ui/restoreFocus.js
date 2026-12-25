// Restore focus only when dismissing a surface. A new toast never takes focus.
const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

export function isRestorableTarget(el) {
  if (!el?.isConnected || el.disabled || typeof el.focus !== 'function') return false;
  if (el === document.body || el === document.documentElement) return false;
  for (let p = el; p && p !== document && p !== document.body && p !== document.documentElement; p = p.parentNode) {
    if (p.hidden || p.inert || p.getAttribute?.('aria-hidden') === 'true'
      || p.style?.display === 'none' || p.style?.visibility === 'hidden') return false;
  }
  return true;
}

function tryFocus(el) {
  if (!isRestorableTarget(el)) return false;
  try { el.focus({ preventScroll: true }); }
  catch { try { el.focus(); } catch { return false; } }
  return document.activeElement === el;
}

// Prefer the opener or adjacent toast, then try visible screen controls in DOM order.
// Never blur another live toast or move focus to the page body.
export function restoreFocus(candidates, { blurWithin, shouldBlur }) {
  if (candidates.some(tryFocus)) return true;
  const screens = document.getElementById('screens');
  for (const screen of screens?.children || []) {
    if (screen.style?.display === 'none') continue;
    for (const item of screen.querySelectorAll?.(FOCUSABLE) || []) {
      if (tryFocus(item)) return true;
    }
  }
  const active = document.activeElement;
  if (active && active !== document.body && blurWithin?.contains?.(active) && (!shouldBlur || shouldBlur(active))) {
    try { active.blur?.(); } catch { /* The node may have just unmounted. */ }
  }
  return false;
}
