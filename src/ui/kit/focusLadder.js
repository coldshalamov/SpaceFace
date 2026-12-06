// ONE keyboard ladder for every menu screen.
//
// A screen names its stops (an ordered list of elements, in the order the player sees them); the ladder
// owns the rest: Tab / Shift+Tab step along the list, wrap at both ends, skip anything that cannot act,
// and a rebuild of the screen can keep the player's place (remember / restore by a stable row key).
// The title, pause and settings screens all use it. Arrow keys and the D-pad stay the kit's roving
// behaviour inside a group (kit/dom.js roving) or the screen's own spatial walk; this module is Tab only.
//
// Pure DOM: no timers, no per-frame work, no layout read beyond getClientRects().length.

const CONTROL_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
const GROUP_SELECTORS = ['.k-words', '[role="radiogroup"]'];

const attr = (node, name) => (node && typeof node.getAttribute === 'function' ? node.getAttribute(name) : null);
const parentOf = (node) => (node && (node.parentElement || node.parentNode)) || null;

/** Hidden by itself or by any ancestor up to (and including) `root`. */
function hiddenIn(node, root) {
  for (let n = node; n; n = parentOf(n)) {
    if (n.hidden === true || attr(n, 'aria-hidden') === 'true') return true;
    if (n === root) break;
  }
  return false;
}

function usable(el, root, isUsable) {
  if (!el || el.disabled || attr(el, 'aria-disabled') === 'true') return false;
  if (hiddenIn(el, root)) return false;
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
  return isUsable ? !!isUsable(el) : true;
}

/** Real controls under `node` in document order (the node itself counts); a select's options do not. */
function controlsIn(node, out = []) {
  if (!node || node.hidden === true || attr(node, 'aria-hidden') === 'true') return out;
  const tag = String(node.tagName || '').toUpperCase();
  if (CONTROL_TAGS.has(tag) && !node.disabled) out.push(node);
  if (tag === 'SELECT') return out;
  for (const child of node.children || []) controlsIn(child, out);
  return out;
}

const defaultRowKey = (el) => {
  const row = el && typeof el.closest === 'function' ? el.closest('[data-sf-row]') : null;
  return row ? row.getAttribute('data-sf-row') : null;
};

const docOf = (node) => (node && node.ownerDocument) || (typeof document !== 'undefined' ? document : null);

/**
 * Bind the ladder to `root`.
 *   stops(root)   the ordered stop elements (the screen's order, not document order)
 *   isUsable(el)  optional extra rule (the title keeps a "loading" door as a stop)
 *   rowKey(el)    stable key of the row an element sits in (default: closest [data-sf-row] value)
 *   enabled()     optional; return false to leave Tab to the browser for now (a key capture, photo mode)
 *   capture       listen in the capture phase (a screen whose own handlers must not see Tab first)
 *   focusOptions  passed to focus() (the title passes { preventScroll: true }; a scrolling pane wants none)
 *   onMove(el)    called after the ladder moved focus (the title plays its move cue)
 * Returns { dispose(), remember(scope?), restore(memory, scope?), stops() }.
 */
export function bindFocusLadder(root, { stops, isUsable = null, rowKey = defaultRowKey, enabled = null, capture = false, focusOptions = null, onMove = null } = {}) {
  if (!root || typeof root.addEventListener !== 'function' || typeof stops !== 'function') {
    return { dispose() {}, remember: () => null, restore() {}, stops: () => [] };
  }

  /** The usable stops, with a roving radio group counted once (its checked member, else its first). */
  const ladder = () => {
    const list = [];
    const grouped = new Map();
    for (const el of stops(root) || []) {
      if (!usable(el, root, isUsable) || list.includes(el)) continue;
      const group = typeof el.closest === 'function' ? el.closest('[role="radiogroup"]') : null;
      if (!group) { list.push(el); continue; }
      const at = grouped.get(group);
      if (at === undefined) { grouped.set(group, list.length); list.push(el); }
      else if (attr(el, 'aria-checked') === 'true') list[at] = el;
    }
    return list;
  };

  const onKey = (ev) => {
    if (!ev || ev.key !== 'Tab' || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (enabled && enabled() === false) return;
    const items = ladder();
    if (!items.length) return;
    const doc = docOf(root);
    const active = doc ? doc.activeElement : null;
    let at = items.indexOf(active);
    // Focus on a parked member of a roving group (arrows moved it): that group's one stop is where we are.
    if (at < 0 && active && typeof active.closest === 'function') {
      const group = GROUP_SELECTORS.map((sel) => active.closest(sel)).find(Boolean);
      if (group) at = items.findIndex((stop) => group.contains(stop));
    }
    const last = items.length - 1;
    let next;
    if (at < 0) next = ev.shiftKey ? last : 0;
    else next = ev.shiftKey ? (at === 0 ? last : at - 1) : (at === last ? 0 : at + 1);
    ev.preventDefault();
    const target = items[next];
    if (target === active) return;
    try { target.focus(focusOptions || undefined); } catch (_) { target.focus(); }
    if (typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (onMove) onMove(target);
  };
  root.addEventListener('keydown', onKey, capture);

  return {
    dispose() { if (typeof root.removeEventListener === 'function') root.removeEventListener('keydown', onKey, capture); },
    stops: ladder,
    /** Which row, and which control inside it, holds focus now (null when focus is not inside `scope`). */
    remember(scope = root) {
      const at = docOf(scope) && docOf(scope).activeElement;
      if (!at || at === scope || typeof scope.contains !== 'function' || !scope.contains(at)) return null;
      const key = rowKey(at);
      if (key == null) return null;
      const row = typeof at.closest === 'function' ? at.closest('[data-sf-row]') : null;
      return { key, index: Math.max(0, row ? controlsIn(row).indexOf(at) : 0) };
    },
    /** Focus the remembered row's control again after a rebuild; the first row when that row is gone. */
    restore(memory, scope = root) {
      if (!memory || !scope || typeof scope.querySelector !== 'function') return;
      const row = scope.querySelector(`[data-sf-row="${memory.key}"]`) || scope.querySelector('[data-sf-row]');
      const controls = row ? controlsIn(row) : [];
      const target = controls[Math.min(memory.index, controls.length - 1)];
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    },
  };
}
