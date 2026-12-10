// The one owner of measured HUD geometry.
//
// CSS owns the HUD's layout; the placers (receipt lane, alert lane, captions, the text-obstacle snapshot,
// the Swarm receipt top, the centre foot, the why card) only need to KNOW where the plates are. They used
// to ask the browser mid-frame, right after their own style writes, and every such read made the browser
// lay the whole page out on the spot (the T4 round-12 trace: scrollHeight 440 ms, getBoundingClientRect
// 99 + 76 + 181 ms over 20 s).
//
// Now there is one cache. Every plate a placer needs is registered once; a single ResizeObserver reports
// size changes and its callback runs AFTER the browser has laid out, so reading each plate there (rect,
// scroll height, the few computed-style words the snapshot needs) costs nothing. Position-only changes (a
// window resize, a lane we just moved) are caught by refresh(), which reads in a task queued after the
// next paint, again on a clean layout. Per-frame code reads this cache and never the DOM:
//   rect(el)          the last measured rectangle, or null until the plate has been seen once
//   scrollHeight(el)  the plate's content height as of its last layout
//   style(el)         { display, visibility, opacity, rowGap } as of its last layout
// When a measurement actually changes, `onChange` runs once so the placers re-seat from the new numbers
// (a width write is followed by a measurement of the new wrap on the next callback: one pass behind, then
// stable). Nothing here is read inside a placement flush or a frame.

import { requestUiFrame } from './uiFrameClock.js';

const EPS = 0.5;

const sameRect = (a, b) => !!a && !!b
  && Math.abs(a.left - b.left) < EPS && Math.abs(a.top - b.top) < EPS
  && Math.abs(a.width - b.width) < EPS && Math.abs(a.height - b.height) < EPS;

function copyRect(r) {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, x: r.left, y: r.top };
}

export function createHudGeometry({ onChange = null, windowRef = null, makeObserver = null, defer = null } = {}) {
  const win = windowRef || (typeof window !== 'undefined' ? window : null);
  const entries = new Map(); // el -> { rect, scrollHeight, style }
  let destroyed = false;
  let refreshQueued = false;
  let version = 0;

  function measureRect(el) {
    if (!el || el.isConnected === false) return null;
    const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return rect ? copyRect(rect) : null;
  }
  function measureStyle(el) {
    const view = (el && el.ownerDocument && el.ownerDocument.defaultView)
      || (typeof document !== 'undefined' && document.defaultView) || win || globalThis;
    const getStyle = view && view.getComputedStyle ? view.getComputedStyle : globalThis.getComputedStyle;
    if (typeof getStyle !== 'function') return null;
    try {
      const cs = getStyle.call(view, el);
      return { display: cs.display, visibility: cs.visibility, opacity: cs.opacity, rowGap: cs.rowGap };
    } catch (_) { return null; }
  }
  function measure(el) {
    const rect = measureRect(el);
    if (!rect) return null;
    return { rect, scrollHeight: Number(el.scrollHeight) || 0, style: measureStyle(el) };
  }

  // Reads happen only where the layout is already clean: inside the ResizeObserver callback, or in the
  // task queued after a paint. Returns true when anything changed.
  function read(el) {
    const next = measure(el);
    if (!next) return false;
    const prev = entries.get(el);
    entries.set(el, { ...next, dirty: false });
    return !prev || !sameRect(prev.rect, next.rect) || Math.abs(prev.scrollHeight - next.scrollHeight) >= EPS
      || (prev.style && next.style && (prev.style.display !== next.style.display
        || prev.style.visibility !== next.style.visibility || prev.style.opacity !== next.style.opacity));
  }

  const onEntries = (list) => {
    if (destroyed) return;
    // ResizeObserver reports SIZE changes only. Re-reading every tracked plate on any callback was
    // ~18 rect+scrollHeight reads a frame in a fight (one resizing lane re-read the whole HUD), and
    // the onChange it fed looped into another full sweep. Now only the plates that fired are re-read,
    // plus same-parent siblings (the pushed-by-a-growing-neighbour case: lane columns stack siblings).
    // Position-only moves by a placer are its own writes: it touches (or notes) the plate it moved, and
    // refreshTouched() re-reads exactly those. A window resize still takes the full refresh() below.
    let changed = false;
    const fired = new Set();
    const parents = new Set();
    for (const item of list) {
      if (!item.target) continue;
      if (!entries.has(item.target)) register(item.target);
      fired.add(item.target);
      if (item.target.parentElement) parents.add(item.target.parentElement);
    }
    for (const el of Array.from(entries.keys())) {
      if (el.isConnected === false) { entries.delete(el); if (ro) ro.unobserve(el); continue; }
      if (!fired.has(el) && !(el.parentElement && parents.has(el.parentElement))) continue;
      if (read(el)) changed = true;
    }
    if (changed) { version += 1; notify(); }
  };
  // The re-seat runs in a microtask, never inside the observer callback that measured the plates.
  onEntries.measuresPlates = true;
  const notify = () => { if (onChange) queueMicrotask(() => { if (!destroyed) onChange(); }); };
  const ro = makeObserver ? makeObserver(onEntries)
    : (typeof ResizeObserver === 'function' ? new ResizeObserver(onEntries) : null);

  function register(el) {
    if (!el || entries.has(el)) return;
    entries.set(el, { rect: null, scrollHeight: 0, style: null });
    if (ro) ro.observe(el);
  }

  const later = defer || ((fn) => {
    if (win && typeof win.requestAnimationFrame === 'function') requestUiFrame(() => setTimeout(fn, 0));
    else setTimeout(fn, 0);
  });

  /** Re-read registered plates in a task queued after the next paint (layout is clean there).
   *  With `onlyDirty`, just the plates a placer touched since their last read (its own writes moved
   *  them); a full refresh stays for window resize, where everything may have moved. */
  let refreshWantsFull = false;
  function refresh(onlyDirty = false) {
    if (!onlyDirty) refreshWantsFull = true;
    if (destroyed || refreshQueued) return;
    refreshQueued = true;
    later(() => {
      refreshQueued = false;
      const full = refreshWantsFull;
      refreshWantsFull = false;
      if (destroyed) return;
      let changed = false;
      for (const el of Array.from(entries.keys())) {
        if (el.isConnected === false) { entries.delete(el); if (ro) ro.unobserve(el); continue; }
        if (!full && !entries.get(el)?.dirty) continue;
        if (read(el)) changed = true;
      }
      if (changed) { version += 1; notify(); }
    });
  }

  const onResize = () => refresh();
  if (win && typeof win.addEventListener === 'function') win.addEventListener('resize', onResize);

  // A host with no ResizeObserver (headless tests, very old shells) has no clean-layout callback to fill the
  // cache from, so it measures on demand exactly as the placers always did. Every browser takes the cache path.
  const direct = !ro;
  return {
    rect(el) {
      if (direct) return measureRect(el);
      register(el); const e = entries.get(el); return e && e.rect ? e.rect : null;
    },
    scrollHeight(el) {
      if (direct) return el && el.isConnected !== false ? Number(el.scrollHeight) || 0 : null;
      register(el); const e = entries.get(el); return e && e.rect ? e.scrollHeight : null;
    },
    style(el) {
      if (direct) return measureStyle(el);
      register(el); const e = entries.get(el); return e ? e.style : null;
    },
    /** A placer that moved a plate itself records the box it wrote, so the cache is right before the next read. */
    note(el, box) {
      const e = entries.get(el);
      if (!e || !e.rect || !box) return;
      const left = Number.isFinite(box.left) ? box.left : e.rect.left;
      const top = Number.isFinite(box.top) ? box.top : e.rect.top;
      const width = Number.isFinite(box.width) ? box.width : e.rect.width;
      const height = Number.isFinite(box.height) ? box.height : e.rect.height;
      entries.set(el, { ...e, dirty: false, rect: { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } });
    },
    /** Mark a plate a placer just wrote as needing a re-read after the next paint (refreshTouched). */
    touch(el) {
      if (!el) return;
      register(el);
      const e = entries.get(el);
      if (e) e.dirty = true;
    },
    refreshTouched() { refresh(true); },
    has(el) { const e = entries.get(el); return !!(e && e.rect); },
    refresh,
    forget(el) { entries.delete(el); if (ro) ro.unobserve(el); },
    get version() { return version; },
    destroy() {
      destroyed = true;
      if (ro && typeof ro.disconnect === 'function') ro.disconnect();
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('resize', onResize);
      entries.clear();
    },
  };
}
