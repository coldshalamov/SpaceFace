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

// A held Enter or Space repeats, and a repeat presses the focused button. The press that caused the
// redraw must not also press whatever the redraw put under it.
const ignoreHeldPress = (ev) => { if (ev.repeat && (ev.key === 'Enter' || ev.key === ' ')) ev.preventDefault(); };

/**
 * Redraw a pane without dropping the keyboard or pad out of it. The same control keeps focus when
 * it is still there; otherwise `fallback(old, neighbour)` names the control to land on, and with no
 * answer the nearest one of the same kind takes it. Focus outside the pane is never touched.
 * @param {string[]} opts.keys  the data attributes that name a control, most specific first
 * @param {Element} [opts.origin]  the control the player pressed, when disabling it already cost it focus
 */
export function renderKeepingFocus(root, render, { keys, fallback = null, origin = null }) {
  const doc = globalThis.document;
  const active = doc?.activeElement;
  const at = active && active !== doc.body ? (active !== root && root.contains?.(active) ? active : null) : origin;
  const kind = at && keys.find((name) => at.getAttribute?.(name) != null);
  const value = kind && at.getAttribute(kind);
  const peers = () => (kind ? [...root.querySelectorAll(`[${kind}]`)] : []);
  const named = () => peers().filter((el) => el.getAttribute(kind) === value);
  const place = Math.max(0, peers().indexOf(at));
  const copy = Math.max(0, named().indexOf(at));
  render();
  if (!at || (doc.activeElement === at && root.contains(at))) return;
  const usable = (list) => list.filter((el) => !el.disabled);
  const near = (list, index) => list[Math.min(index, list.length - 1)];
  const same = near(usable(named()), copy);
  const neighbour = near(usable(peers()), place);
  const next = same || fallback?.(at, neighbour) || neighbour;
  if (!next || typeof next.focus !== 'function') return;
  next.addEventListener('keydown', ignoreHeldPress);
  next.focus({ preventScroll: next === same });
}
