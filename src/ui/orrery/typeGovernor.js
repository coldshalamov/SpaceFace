// Type governor — one voice for every UPPERCASE label and caption on the 2D screens.
//
// Why this exists. Each screen sheet defines its own `LABEL` (Archivo, wdth 112-125, uppercase) and
// then tracks it by hand: the UI sources carry 30+ distinct letter-spacing values across 146 files
// (.14em x216, .16em x153, .18em x127, .22em x62, .24em x49 ...). Seen side by side the screens read
// as one poster style repeated at six different widths, which is the "slop" the owner called out
// (STATION_STANDARD §2: labels `letter-spacing <= .08em`, sentences in sentence case).
// CSS cannot select on a computed `text-transform`, so the screens' own rules cannot be capped from
// the shared sheet. This module applies the standard where it can be measured: after a screen's
// elements exist, from their computed style.
//
// The rules only ever NARROW or CALM type (no tracking, normal width, the words as written), so they
// cannot push a layout into a new overflow. They never touch SVG text, form fields, or anything marked
// `data-type-ink="keep"`. The flight HUD lives outside `#screens` and is untouched.
//
//   case       every label a sheet forces into capitals is shown as written — sentence case, untracked
//              (the flat system, owner 2026-11-28: tracked capitals read as a poster from another decade).
//              A word the author wrote in capitals, or in lower case, stays exactly as written: the rule
//              lifts the transform and the tracking and rewrites no text. A word set in the stencil
//              keeps its capitals: that face is cut for them, and it is the screens' one title voice.
//   width      STATIC uppercase <22px with a wide axis (wdth > 105) -> wdth 100, weight kept (<= 800).
//              Interactive elements (buttons, links, tabs, anything focusable) keep their own width
//              and weight: their selected / hover states often change exactly those axes, and an
//              inline value would freeze the state styling (seen on the Credits and Settings tabs).
//   sentence   uppercase running text (>= 7 words or >= 44 chars, <= 17px, not a chain joined by
//              separators such as "SECTOR · CONCORD") -> Instrument Sans, 500, 13px floor
//
// Cost. Writing styles needs a measure per text element (getComputedStyle): ~5ms on a simple screen
// and 10-30ms on the densest station/armory screens. That must never be one long task at boot, when
// every screen is pre-built, so the work is sliced: the visible screen first (8ms a frame), hidden
// pre-built screens only in idle time (3ms a slice). `typeGovernorStats()` reports what it has done.
//
// While the loading shell owns the screen every write is an invalidation nobody can see, so a step
// stands down until it lifts — the task stays queued and resumes on the next frame.

import { afterLayout, writeHudPlacement } from '../hudAvoidRects.js';
import { requestUiFrame } from '../uiFrameClock.js';
import { loadingShellVisible } from '../../localization/idleWarmPolicy.js';

export const TYPE_GOVERNOR = Object.freeze({
  wideAxisCeiling: 105,   // wdth above this is "poster width" at label sizes
  labelCeilingPx: 22,     // below this the width rule applies
  sentenceMaxPx: 17,
  sentenceWords: 7,
  sentenceChars: 44,
  sentenceMinPx: 13,
  maxWeight: 800,
  visibleBudgetMs: 8,     // per animation frame, for the screen the player is looking at
  idleBudgetMs: 3,        // per idle slice, for pre-built hidden screens
  chunk: 48,              // upper bound per tree walk before checking the queue
});

const READ_FACE = '"Instrument Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'CANVAS', 'IMG', 'VIDEO']);
const INTERACTIVE = 'button, a, summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="radio"], [role="link"], [tabindex]:not([tabindex="-1"])';
const SVG_NS = 'http://www.w3.org/2000/svg';
const governed = new WeakSet();
const installed = new WeakSet();
let hiddenBacklogIntake = null;
/** Injected by the title dwell runner's owner: take the hidden-root measure backlog into the runner, or return false. */
export function setHiddenBacklogIntake(fn) { hiddenBacklogIntake = typeof fn === 'function' ? fn : null; }
function noteCost(ms) {
  stats.ms += ms;
  if (ms > stats.maxSliceMs) stats.maxSliceMs = ms;
}
const stats = { roots: 0, elements: 0, changed: 0, slices: 0, ms: 0, maxSliceMs: 0,
  steps: 0, enqueued: 0, queueVisible: 0, queueHidden: 0 };

// A chain joined by separators ("SECTOR · CONCORD · YOU ARE HERE") keeps
// its own face and size even when it is longer than a sentence.
function isSentence(m, cfg, fontSize) {
  return fontSize <= cfg.sentenceMaxPx && !m.chain
    && (m.words >= cfg.sentenceWords || m.chars >= cfg.sentenceChars);
}

/**
 * Pure rule: given the measured style of one uppercase text element, return the declarations to
 * apply (property -> value). A label a sheet forces into capitals always carries the case rule, so
 * the result is never empty; only text no sheet uppercases (never measured) meets the standard.
 * @param {{fontSize:number, words:number, chars:number, chain?:boolean, interactive?:boolean, wdth:number, weight:number}} m
 */
export function governType(m, cfg = TYPE_GOVERNOR) {
  const fs = m.fontSize > 0 ? m.fontSize : 12;
  const out = {};
  // The words as written, untracked: the sheet's capitals and tracking come off together.
  out['text-transform'] = 'none';
  out['letter-spacing'] = '0';
  if (isSentence(m, cfg, fs)) {
    out['font-family'] = READ_FACE;
    out['font-stretch'] = '100%';
    out['font-variation-settings'] = 'normal';
    out['font-weight'] = '500';
    if (fs < cfg.sentenceMinPx) out['font-size'] = `${cfg.sentenceMinPx}px`;
    return out;
  }
  if (!m.interactive && fs < cfg.labelCeilingPx && m.wdth > cfg.wideAxisCeiling) {
    const weight = Math.min(cfg.maxWeight, Math.round(m.weight || 650));
    out['font-stretch'] = '100%';
    out['font-variation-settings'] = `"wdth" 100, "wght" ${weight}`;
  }
  return out;
}

function measure(el, win, cfg) {
  let own = '';
  const kids = el.childNodes;
  for (let i = 0; i < kids.length; i++) { const n = kids[i]; if (n.nodeType === 3 && n.nodeValue.trim()) own += `${own ? ' ' : ''}${n.nodeValue.trim()}`; }
  if (!own) return null;
  const s = win.getComputedStyle(el);
  if (s.textTransform !== 'uppercase' || /^["']?SpaceFace Stencil/.test(s.fontFamily)) return null;
  const fontSize = parseFloat(s.fontSize) || 12;
  const m = { fontSize, words: 0, chars: own.length, wdth: 100, weight: 650 };
  // Read only the properties the applicable rule consumes. A sentence
  // replaces all font axes, a display title keeps all of them.
  if (fontSize <= cfg.sentenceMaxPx) {
    m.chain = /[·•|›»—]/.test(own);
    if (!m.chain && own.length < cfg.sentenceChars) {
      m.words = own.split(/\s+/).filter(token => /[A-Za-z]/.test(token)).length;
    }
    if (isSentence(m, cfg, fontSize)) return m;
  }
  if (fontSize >= cfg.labelCeilingPx) return m;
  const axis = /"wdth"\s*([\d.]+)/.exec(s.fontVariationSettings || '');
  const width = parseFloat(axis ? axis[1] : s.fontStretch);
  if (width > cfg.wideAxisCeiling) {
    m.wdth = width;
    m.interactive = !!el.closest?.(INTERACTIVE);
    if (!m.interactive) m.weight = parseFloat(s.fontWeight) || 650;
  }
  return m;
}

function* elementsOf(root) {
  yield root;
  const walker = root.ownerDocument.createTreeWalker(root, 1 /* SHOW_ELEMENT */, {
    acceptNode: (n) => (n.namespaceURI === SVG_NS || n.dataset?.typeInk === 'keep' ? 2 /* REJECT */ : 1),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) yield n;
}

function skip(el) {
  return el.nodeType !== 1 || SKIP_TAGS.has(el.tagName) || governed.has(el) || el.namespaceURI === SVG_NS || el.dataset?.typeInk === 'keep';
}

// A style read can cost an entire frame on a crowded screen. Pause the
// iterator directly after an expensive read, even in the middle of a row.
function governStep(task, win, cfg, jobs, now, deadline) {
  stats.steps++;
  task.started = true;
  let finished = false;
  for (let i = 0; i < cfg.chunk; i++) {
    const next = task.it.next();
    if (next.done) { finished = true; break; }
    const el = next.value;
    if (skip(el)) continue;
    stats.elements++;
    const m = measure(el, win, cfg);
    // An element is measured once, patched or not — a queued task whose subtree overlaps this
    // one must never pay for the same getComputedStyle again.
    governed.add(el);
    if (m) { const patch = governType(m, cfg); if (patch) jobs.push([el, patch]); }
    if (now && now() >= deadline) break;
  }
  return finished;
}

// A screen can arrive as hundreds of sibling tasks. Complete this slice's
// reads before changing any styles, so the next label sees a clean layout.
function applyPatches(jobs) {
  for (const [el, patch] of jobs) {
    for (const [prop, value] of Object.entries(patch)) {
      // An identical !important declaration is already the rule — rewriting it only invalidates.
      if (typeof el.style.getPropertyValue === 'function' && el.style.getPropertyValue(prop) === value
        && el.style.getPropertyPriority?.(prop) === 'important') continue;
      el.style.setProperty(prop, value, 'important');
    }
  }
  stats.changed += jobs.length;
}

/** Govern every uppercase text element under `root`, synchronously (tests, tools). Returns how many changed. */
export function governTree(root, win = globalThis.window, cfg = TYPE_GOVERNOR) {
  if (!root || !win?.getComputedStyle) return 0;
  // The same veil guard keeps a covered tree from writing (and the step loop from never finishing).
  if (loadingShellVisible(win?.document)) return 0;
  const task = { it: elementsOf(root) };
  const jobs = [];
  while (!governStep(task, win, cfg, jobs)) { /* keep stepping */ }
  applyPatches(jobs);
  stats.roots++;
  return jobs.length;
}

function screenRoot(node) {
  return typeof node.closest === 'function' ? node.closest('.screen, .k-screen') : null;
}

function isVisibleScreenRoot(node) {
  const screen = screenRoot(node);
  return !screen || screen.classList.contains('sf-screen--visible') || screen.classList.contains('sf-screen--entering');
}

/** Watch `#screens`; govern what mounts, in slices. Idempotent per document; never throws into the UI. */
export function installTypeGovernor(doc = globalThis.document) {
  const win = doc?.defaultView;
  if (!doc || !win?.MutationObserver || installed.has(doc)) return;
  installed.add(doc);
  const cfg = TYPE_GOVERNOR;
  const now = () => (win.performance ? win.performance.now() : Date.now());
  const visible = []; const hidden = [];
  const seen = new WeakSet();
  const watchedScreens = new WeakSet();
  let frame = 0; let idle = 0; let screens;
  // screenManager closes the entire stack with an inline display:none.
  // Keep each iterator at its current position until the stack opens again.
  const closed = () => screens.style?.display === 'none';

  const run = (list, budgetMs) => {
    // The frame slice stands down while the shell owns the screen; the queue waits for the next frame.
    if (closed() || (list === hidden && visible.length) || loadingShellVisible(win.document)) return;
    const t0 = now(), deadline = t0 + budgetMs;
    const jobs = [];
    while (list.length && now() < deadline) {
      const task = list[0];
      if (!task.root.isConnected) { seen.delete(task.root); list.shift(); continue; }
      let done = false;
      try { done = governStep(task, win, cfg, jobs, now, deadline); } catch { done = true; /* cosmetic only */ }
      if (done) { list.shift(); stats.roots++; }
    }
    const readsMs = now() - t0;
    stats.slices++;
    if (!jobs.length) { noteCost(readsMs); return; }
    writeHudPlacement(doc, () => {
      const t1 = now();
      try { applyPatches(jobs); } catch { /* cosmetic only */ }
      noteCost(readsMs + (now() - t1));
    });
  };
  const pump = () => {
    stats.queueVisible = visible.length; stats.queueHidden = hidden.length;
    if (closed()) return;
    // The measure reads computed styles. Inside the animation-frame callback that made the browser
    // restyle the whole page on the spot (about 10 ms a slice while a screen opened over a fight);
    // after the frame's own style and layout pass the same reads are already computed.
    if (visible.length && !frame) {
      let ran = false;
      const slice = () => { if (ran) return; ran = true; frame = 0; run(visible, cfg.visibleBudgetMs); pump(); };
      // A window that is not rendering never reaches the post-layout slot: the timer covers it.
      // The visible slice rides the one UI frame clock (uiRoot.frame), then the post-layout slot.
      frame = requestUiFrame(() => { if (!afterLayout(doc, slice)) slice(); else win.setTimeout(slice, 300); });
    }
    if (!visible.length && hidden.length && !idle) {
      // No forced idle timeout: the prewarm backlog must wait for a genuinely idle slice. A
      // timed-out rIC still fires on a busy main thread, which put every queued measure back on
      // flight frames — getComputedStyle against a HUD that dirties styles every frame cost ~3ms
      // per element (PERF-REG-01). Where rIC does not exist, a slow timer drip bounds the cost.
      const legacyLater = (cb) => (typeof win.requestIdleCallback === 'function' ? win.requestIdleCallback(cb) : win.setTimeout(cb, 400));
      const backlog = () => { idle = 0; run(hidden, cfg.idleBudgetMs); pump(); };
      // While the title dwell runner runs, this backlog is a lane inside its 4 ms tick; the visible
      // screen's own measure keeps its post-layout slot above. On hand-over it rides the idle path.
      idle = (hiddenBacklogIntake && hiddenBacklogIntake(backlog, () => { idle = legacyLater(backlog); })) ? -1 : legacyLater(backlog);
    }
  };
  const visibilityObserver = new win.MutationObserver((records) => {
    for (const { target } of records) {
      if (target === screens) continue;
      const opening = isVisibleScreenRoot(target);
      const from = opening ? hidden : visible, to = opening ? visible : hidden;
      for (let i = 0; i < from.length;) {
        if (target === from[i].root || target.contains(from[i].root)) to.push(from.splice(i, 1)[0]);
        else i++;
      }
    }
    pump();
  });
  const enqueue = (node) => {
    if (node.nodeType !== 1 || seen.has(node)) return;
    // A node inside a not-yet-started task's subtree is already covered by that task's lazy walk —
    // queueing a second task only re-walks it. (A task mid-walk may have passed this node's spot,
    // so it does not count as coverage; its own task is the safe path.)
    const covered = (list) => list.some((task) => !task.started && task.root !== node
      && task.root.isConnected !== false && typeof task.root.contains === 'function' && task.root.contains(node));
    if (covered(visible) || covered(hidden)) return;
    seen.add(node);
    stats.enqueued++;
    const screen = screenRoot(node);
    if (screen && !watchedScreens.has(screen)) {
      watchedScreens.add(screen);
      visibilityObserver.observe(screen, { attributes: true, attributeFilter: ['class'] });
    }
    const task = { root: node, it: elementsOf(node) };
    (isVisibleScreenRoot(node) ? visible : hidden).push(task);
  };

  const observer = new win.MutationObserver((records) => {
    // A closed stack can rebuild a screen many times before the next
    // opening. Don't keep released subtrees alive in a parked iterator.
    if (closed() && records.some(rec => rec.removedNodes?.length)) {
      for (const list of [visible, hidden]) {
        let kept = 0;
        for (const task of list) {
          if (task.root.isConnected) list[kept++] = task;
          else seen.delete(task.root);
        }
        list.length = kept;
      }
    }
    for (const rec of records) for (const node of rec.addedNodes) enqueue(node);
    pump();
  });
  const attach = (host) => {
    screens = host;
    visibilityObserver.observe(host, { attributes: true, attributeFilter: ['style'] });
    observer.observe(host, { childList: true, subtree: true });
    for (const child of host.children) enqueue(child);
    pump();
  };
  const host = doc.getElementById('screens');
  if (host) { attach(host); return; }
  const waiter = new win.MutationObserver(() => {
    const found = doc.getElementById('screens');
    if (found) { waiter.disconnect(); attach(found); }
  });
  waiter.observe(doc.documentElement, { childList: true, subtree: true });
  win.setTimeout(() => waiter.disconnect(), 30000); // a page that never mounts #screens costs nothing after boot
}
