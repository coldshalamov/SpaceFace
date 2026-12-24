// The one owner of measured HUD geometry.
//
// CSS owns the HUD's layout; the placers (receipt lane, alert lane, captions, the text-obstacle snapshot,
// the Swarm receipt top, the centre foot, the why card) and the world-label avoid list only need to KNOW
// where the plates are. They used to ask the browser mid-frame, right after their own style writes, and
// every such read made the browser lay the whole page out on the spot (the T4 round-12 trace: scrollHeight
// 440 ms, getBoundingClientRect 99 + 76 + 181 ms over 20 s).
//
// Now there is one cache. Every plate a placer needs is registered once; a single ResizeObserver reports
// size changes and its callback runs AFTER the browser has laid out, so reading each plate there (rect,
// scroll height, the few computed-style words the snapshot needs) costs nothing. Position-only changes (a
// window resize, a lane we just moved) are caught by refresh(), which reads in a task queued after the
// next paint, again on a clean layout. Selector-driven sets (the world-label avoid plate set, the pad
// panel list, the massline HUD panel list) are resolved by this same owner: once on mount / first use and
// again only on layout-invalidation edges (resize, invalidateAvoid(), a plate show/hide). Their rects live
// in the same ResizeObserver cache. The renderer publishes the CSS viewport with the frame.
// Per-frame code reads this cache and never the DOM:
//   rect(el)          the last measured rectangle, or null until the plate has been seen once
//   scrollHeight(el)  the plate's content height as of its last layout
//   style(el)         { display, visibility, opacity, rowGap } as of its last layout
//   selectorRows(s) / avoidRows() / rowsForKeys(keys)  cached visible { el, rect } rows in document order
//   viewport()        the cached { width, height } CSS viewport
// When a measurement actually changes, `onChange` runs once so the placers re-seat from the new numbers
// (a width write is followed by a measurement of the new wrap on the next callback: one pass behind, then
// stable). Nothing here is read inside a placement flush or a frame.
//
// This owner also publishes the camera frame insets from the default avoid plate set (src/core/frameInsets.js)
// whenever those rectangles or the cached viewport change; no other module measures the page for them.

import { requestUiFrame } from './uiFrameClock.js';
import { setFrameInsets } from '../core/frameInsets.js';

// One canvas and flight HUD per window. Either may mount first. A standalone
// HUD still follows its host when no renderer is attached.
const displays = new WeakMap();
function displayFor(win) {
  if (!win) return null;
  let display = displays.get(win);
  if (!display) {
    display = { viewport: null, changed: null };
    displays.set(win, display);
  }
  return display;
}

export function publishHudViewport(win, viewport) {
  const display = displayFor(win);
  if (!display || display.viewport === viewport) return;
  display.viewport = viewport;
  if (viewport) display.changed?.(viewport);
}

const EPS = 0.5;

const sameRect = (a, b) => !!a && !!b
  && Math.abs(a.left - b.left) < EPS && Math.abs(a.top - b.top) < EPS
  && Math.abs(a.width - b.width) < EPS && Math.abs(a.height - b.height) < EPS;

function copyRect(r) {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, x: r.left, y: r.top };
}

function visibleRect(r) {
  if (!r) return null;
  const w = r.width ?? r.w;
  const h = r.height ?? r.h;
  const x = r.left ?? r.x;
  const y = r.top ?? r.y;
  return w > 1 && h > 1 && Number.isFinite(x) && Number.isFinite(y) ? { x, y, w, h } : null;
}

/** Keep only rects with real area, as plain {x,y,w,h}. */
export function visibleRects(list) {
  const out = [];
  for (const r of list) {
    const rect = visibleRect(r);
    if (rect) out.push(rect);
  }
  return out;
}

// The camera fits a locked shot into the open part of the frame, so the geometry owner publishes the
// bands its default avoid plates cover as fractions of the viewport. The bottom band is every panel whose
// top is in the lower 40% of the viewport (the open rectangle ends at the highest such top); the top and
// side bands are the panels anchored to that edge (a top banner, a left column, the phone deck's corner
// stick and wheel). setFrameInsets clamps the published record (0.30 a side, 0.45 left+right), so no
// layout squeezes the shot to nothing. Pure: one small record per change, never per frame.
export function frameInsetsFromRects(rects, viewportWidth, viewportHeight) {
  const insets = { top: 0, bottom: 0, left: 0, right: 0 };
  const W = Number(viewportWidth);
  const H = Number(viewportHeight);
  if (!(W > 0) || !(H > 0) || !rects) return insets;
  let topPx = 0;
  let bottomTopPx = Infinity;
  let leftPx = 0;
  let rightLeftPx = Infinity;
  for (const raw of rects) {
    const r = visibleRect(raw);
    if (!r) continue;
    // In landscape a plate wholly inside one of the camera's 30% bands
    // needs only that band. Counting its width too would turn the little
    // corner scope into a full-height wall. Keep tall columns and the
    // portrait thumb controls in the side calculation.
    if (W > H && r.y + r.h <= H * 0.30) {
      topPx = Math.max(topPx, r.y + r.h);
      continue;
    }
    if (r.y >= H * 0.6 && r.y < bottomTopPx) bottomTopPx = r.y;
    if (r.y <= H * 0.15 && r.y + r.h > topPx) topPx = r.y + r.h;
    if (W > H && r.y >= H * 0.70) continue;
    if (r.x <= W * 0.15 && r.x + r.w > leftPx) leftPx = r.x + r.w;
    if (r.x + r.w >= W * 0.85 && r.x < rightLeftPx) rightLeftPx = r.x;
  }
  const frac = (px, total) => { const v = px / total; return v < 0 ? 0 : v > 1 ? 1 : v; };
  if (Number.isFinite(bottomTopPx)) insets.bottom = frac(H - bottomTopPx, H);
  if (Number.isFinite(rightLeftPx)) insets.right = frac(W - rightLeftPx, W);
  insets.top = frac(topPx, H);
  insets.left = frac(leftPx, W);
  return insets;
}

function hasHiddenAncestor(el) {
  if (!el) return false;
  if (el.parentElement === undefined && typeof el.closest === 'function') {
    return !!el.closest('[hidden]');
  }
  for (let p = el; p; p = p.parentElement) {
    if (p.hidden || (typeof p.hasAttribute === 'function' && p.hasAttribute('hidden'))) return true;
  }
  return false;
}

function normalizeSelectors(selectors) {
  if (!selectors) return '';
  return Array.isArray(selectors) ? selectors.join(',') : String(selectors);
}

function byDocumentOrder(a, b) {
  if (a === b) return 0;
  if (typeof a.compareDocumentPosition !== 'function') return 0;
  return a.compareDocumentPosition(b) & 4 ? -1 : 1;
}

// One long selector list tests every rule against every node of the page: 6 ms, several times a second in a
// fight. Asked one at a time the browser starts from the id or class it has indexed: 0.4 ms, same plates.
function selectAll(doc, parts) {
  if (parts.length === 1) return Array.from(doc.querySelectorAll(parts[0]));
  const found = new Set();
  for (const part of parts) for (const el of doc.querySelectorAll(part)) found.add(el);
  return [...found].sort(byDocumentOrder);
}

export function createHudGeometry({
  onChange = null, windowRef = null, makeObserver = null, defer = null,
  doc = null, avoidSelectors = null,
} = {}) {
  const docRef = doc || (windowRef && windowRef.document)
    || (typeof document !== 'undefined' ? document : null);
  const win = windowRef || (docRef && docRef.defaultView)
    || (typeof window !== 'undefined' ? window : null);
  const entries = new Map(); // el -> { rect, scrollHeight, style, dirty }
  const selectorSets = new Map(); // key -> { key, selectors, elements, resolved, needsResolve, rows, rowsVersion }
  let defaultAvoidKey = '';
  let destroyed = false;
  let refreshQueued = false;
  let refreshWantsFull = false;
  let touched = false;
  let version = 0;
  let dataVersion = 0;
  const display = displayFor(win);
  let viewport = display?.viewport || { width: 0, height: 0 };
  let measuringResize = false;

  function readViewport() {
    let width = 0;
    let height = 0;
    if (win) {
      width = Number(win.innerWidth) || 0;
      height = Number(win.innerHeight) || 0;
    }
    if ((!width || !height) && docRef && docRef.documentElement) {
      width = width || Number(docRef.documentElement.clientWidth) || 0;
      height = height || Number(docRef.documentElement.clientHeight) || 0;
    }
    if (width > 0 && height > 0) viewport = { width, height };
  }
  if (!display?.viewport) readViewport();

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

  // A plate can move a nested readout without resizing it (e.g. the radar under a growing
  // contact list). Finish that subtree in the same clean layout pass. Avoid a second global
  // survey from the placement callback, including when the changed parent was a pushed sibling.
  function readPlates(wants) {
    let changed = false;
    const moved = new Set();
    const skipped = [];
    for (const [el, entry] of entries) {
      if (el.isConnected === false) { entries.delete(el); if (ro) ro.unobserve(el); continue; }
      if (wants && !wants(el, entry)) {
        if (el.parentElement) skipped.push(el);
        continue;
      }
      if (!read(el)) continue;
      changed = true;
      if (entry.rect) moved.add(el);
    }
    if (moved.size) {
      for (const el of skipped) {
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          if (moved.has(parent)) { read(el); break; }
        }
      }
    }
    return changed;
  }

  const onEntries = (list) => {
    if (destroyed) return;
    // ResizeObserver reports SIZE changes only. Re-reading every tracked plate on any callback was
    // ~18 rect+scrollHeight reads a frame in a fight (one resizing lane re-read the whole HUD), and
    // the onChange it fed looped into another full sweep. Now only the plates that fired are re-read,
    // plus same-parent siblings (the pushed-by-a-growing-neighbour case: lane columns stack siblings).
    // Position-only moves by a placer are its own writes: it touches (or notes) the plate it moved, and
    // refreshTouched() re-reads exactly those. A window resize still takes the full refresh() below.
    const fired = new Set();
    const parents = new Set();
    for (const item of list) {
      if (!item.target) continue;
      if (!entries.has(item.target)) register(item.target);
      fired.add(item.target);
      if (item.target.parentElement) parents.add(item.target.parentElement);
    }
    const changed = readPlates(el => fired.has(el) || parents.has(el.parentElement));
    if (changed) {
      version += 1;
      dataVersion += 1;
      publishFrameInsets();
      notify();
    }
  };
  // The re-seat runs in a microtask, never inside the observer callback that measured the plates.
  onEntries.measuresPlates = true;
  const notify = () => { if (onChange) queueMicrotask(() => { if (!destroyed) onChange(); }); };
  const ro = makeObserver ? makeObserver(onEntries)
    : (typeof ResizeObserver === 'function' ? new ResizeObserver(onEntries) : null);
  // A host with no ResizeObserver (headless tests, very old shells) has no clean-layout callback to fill the
  // cache from, so it measures on demand exactly as the placers always did. Every browser takes the cache path.
  const direct = !ro;

  function register(el) {
    if (!el || entries.has(el)) return;
    entries.set(el, { rect: null, scrollHeight: 0, style: null, dirty: true });
    if (ro) ro.observe(el);
  }

  function resolveSet(set) {
    if (!set) return false;
    set.needsResolve = false;
    set.resolved = true;
    let elements = [];
    if (docRef && typeof docRef.querySelectorAll === 'function' && set.selectors) {
      try { elements = selectAll(docRef, set.selectors); }
      catch (_) { elements = []; }
    }
    let changed = elements.length !== set.elements.length;
    if (!changed) {
      for (let i = 0; i < elements.length; i += 1) {
        if (elements[i] !== set.elements[i]) { changed = true; break; }
      }
    }
    set.elements = elements;
    for (let i = 0; i < elements.length; i += 1) register(elements[i]);
    if (changed) dataVersion += 1;
    return changed;
  }

  function trackSelectors(selectors) {
    const key = normalizeSelectors(selectors);
    if (!key) return '';
    let set = selectorSets.get(key);
    if (!set) {
      set = {
        key, selectors: key.split(/,(?![^(]*\))/), elements: [], resolved: false, needsResolve: true,
        rows: [], rowsVersion: -1,
      };
      selectorSets.set(key, set);
      resolveSet(set);
    }
    return key;
  }

  function buildSetRows(set) {
    if (!set) return [];
    if (!set.resolved && set.needsResolve) resolveSet(set);
    if (!direct && set.rowsVersion === dataVersion) return set.rows;
    const rows = [];
    for (let i = 0; i < set.elements.length; i += 1) {
      const el = set.elements[i];
      if (!el || el.isConnected === false) continue;
      if (el.hidden || hasHiddenAncestor(el)) continue;
      let raw;
      if (direct) raw = measureRect(el);
      else {
        let e = entries.get(el);
        if (!e) { register(el); e = entries.get(el); }
        if (e?.style?.visibility === 'hidden' || e?.style?.display === 'none') continue;
        raw = e?.rect;
      }
      const rect = visibleRect(raw);
      if (rect) rows.push({ el, rect });
    }
    set.rows = rows;
    set.rowsVersion = dataVersion;
    return rows;
  }

  function rowsForKeys(keys) {
    const sets = [];
    for (let i = 0; i < keys.length; i += 1) {
      const set = selectorSets.get(keys[i]);
      if (set) sets.push(set);
    }
    if (!sets.length) return [];
    if (sets.length === 1) {
      const rows = buildSetRows(sets[0]);
      if (sets[0].key === defaultAvoidKey) publishRows(rows);
      return rows;
    }
    const seen = new Set();
    const merged = [];
    for (let i = 0; i < sets.length; i += 1) {
      const rows = buildSetRows(sets[i]);
      if (sets[i].key === defaultAvoidKey) publishRows(rows);
      for (let j = 0; j < rows.length; j += 1) {
        if (!seen.has(rows[j].el)) { seen.add(rows[j].el); merged.push(rows[j]); }
      }
    }
    merged.sort((a, b) => byDocumentOrder(a.el, b.el));
    return merged;
  }

  let publishedRows = null;
  let publishedWidth = -1;
  let publishedHeight = -1;
  function publishRows(rows) {
    // Keep the last measured fractions until the plates and their denominator
    // describe the same layout. Never divide old screen positions by a new size.
    if (measuringResize || !(viewport.width > 0 && viewport.height > 0)) return;
    if (!direct && rows === publishedRows
      && viewport.width === publishedWidth && viewport.height === publishedHeight) return;
    publishedRows = rows;
    publishedWidth = viewport.width;
    publishedHeight = viewport.height;
    const rects = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) rects[i] = rows[i].rect;
    setFrameInsets(frameInsetsFromRects(rects, viewport.width, viewport.height));
  }
  function publishFrameInsets() {
    if (!defaultAvoidKey) return;
    const set = selectorSets.get(defaultAvoidKey);
    if (!set) return;
    publishRows(buildSetRows(set));
  }

  const later = defer || ((fn) => {
    if (win && typeof win.requestAnimationFrame === 'function') requestUiFrame(() => setTimeout(fn, 0));
    else setTimeout(fn, 0);
  });

  /** Re-read registered plates in a task queued after the next paint (layout is clean there).
   *  With `onlyDirty`, just the plates a placer touched since their last read (its own writes moved
   *  them); a full refresh stays for window resize, where everything may have moved. Selector sets
   *  marked for re-resolution are resolved here too, on the same clean-layout edge. */
  function refresh(onlyDirty = false) {
    if (!onlyDirty) refreshWantsFull = true;
    if (destroyed || refreshQueued) return;
    refreshQueued = true;
    later(() => {
      refreshQueued = false;
      const full = refreshWantsFull;
      refreshWantsFull = false;
      touched = false;
      if (destroyed) return;
      let resolvedChanged = false;
      let resolvedEdge = false;
      for (const set of selectorSets.values()) {
        if (!set.needsResolve) continue;
        resolvedEdge = true;
        if (resolveSet(set)) resolvedChanged = true;
      }
      if (full && measuringResize && (!display?.viewport
          || (win.innerWidth === viewport.width && win.innerHeight === viewport.height))) {
        measuringResize = false;
        resolvedEdge = true;
      }
      const changed = readPlates(full ? null : (_el, entry) => entry.dirty);
      if (changed || resolvedChanged || resolvedEdge) {
        version += 1;
        dataVersion += 1;
        publishFrameInsets();
      }
      if (changed) notify();
    });
  }

  const onResize = () => {
    if (!display?.viewport) readViewport();
    measuringResize = !direct && !!display?.viewport;
    for (const set of selectorSets.values()) set.needsResolve = true;
    refresh();
  };
  const onFrameViewport = next => {
    viewport = next;
    version += 1;
    onResize();
    notify();
  };
  if (display) display.changed = onFrameViewport;
  if (win && typeof win.addEventListener === 'function') win.addEventListener('resize', onResize);

  if (avoidSelectors) defaultAvoidKey = trackSelectors(avoidSelectors);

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
      const next = { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
      if (sameRect(e.rect, next)) return;
      entries.set(el, { ...e, dirty: false, rect: next });
      dataVersion += 1;
      publishFrameInsets();
    },
    /** Mark a plate a placer just wrote as needing a re-read after the next paint (refreshTouched). */
    touch(el) {
      if (!el) return;
      register(el);
      const e = entries.get(el);
      if (e) { e.dirty = true; touched = true; }
    },
    refreshTouched() { if (touched) refresh(true); },
    has(el) { const e = entries.get(el); return !!(e && e.rect); },
    refresh,
    /** Resolve the selector-driven plate sets again and re-read them on the next clean-layout pass. */
    invalidateAvoid() {
      if (destroyed) return;
      for (const set of selectorSets.values()) {
        set.needsResolve = true;
        for (let i = 0; i < set.elements.length; i += 1) {
          const e = entries.get(set.elements[i]);
          if (e) e.dirty = true;
        }
      }
      refresh(true);
    },
    trackSelectors,
    selectorRows(selectors) {
      const set = selectorSets.get(normalizeSelectors(selectors));
      return set ? rowsForKeys([set.key]) : [];
    },
    rowsForKeys(keys) { return rowsForKeys(keys); },
    avoidRows(extraSelectors) {
      if (!defaultAvoidKey) return [];
      const keys = [defaultAvoidKey];
      const extra = normalizeSelectors(extraSelectors);
      if (extra) keys.push(trackSelectors(extra));
      return rowsForKeys(keys);
    },
    get defaultKey() { return defaultAvoidKey; },
    viewport() { return viewport; },
    forget(el) { entries.delete(el); if (ro) ro.unobserve(el); dataVersion += 1; },
    get version() { return version; },
    get revision() { return dataVersion; },
    get directMode() { return direct; },
    destroy() {
      destroyed = true;
      if (display?.changed === onFrameViewport) display.changed = null;
      if (ro && typeof ro.disconnect === 'function') ro.disconnect();
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('resize', onResize);
      entries.clear();
      selectorSets.clear();
      defaultAvoidKey = '';
    },
  };
}
