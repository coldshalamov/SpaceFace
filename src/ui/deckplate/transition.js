// Deckplate transitions — C3. Screens morph instead of cutting.
//
// Every screen change in this game has been a hard swap: one element display:none, the next
// display:block. Console interfaces do not do that. The thing you pressed becomes the thing you
// are looking at, and the parts that are common to both screens — the nameplate, the standing
// column, the foot — hold their place while the rest changes under them.
//
// The View Transitions API does exactly that natively. `startViewTransition(fn)` screenshots the
// old state, runs fn, screenshots the new state, and cross-fades them; any element carrying a
// `view-transition-name` is tweened between its old and new box instead of fading. No library, no
// animation bookkeeping, and no second clock — which matters, because Intake §0 forbids a motion
// library on anything sim-tied.
//
// THE ONE RULE: a `view-transition-name` must be unique among RENDERED elements. screenManager
// keeps mounted screens in the DOM and hides them, and a display:none element is not rendered, so
// two screens both carrying `--dp-vt-head` is fine as long as only one is visible. If that ever
// stops being true the browser aborts the transition and falls back to an instant swap, which is
// the pre-2026-09-22 behaviour: a degraded transition is never a broken screen.

/** Reduced motion is a promise, not a preference: an instant swap is the correct output. The
 * game setting (html.sf-reduce-motion) is the only source — the OS hint feeds it through the
 * System preference (accessibility.js) and is never read here as well. */
function reduced(doc) {
  return doc?.documentElement?.classList?.contains('sf-reduce-motion') === true;
}

/**
 * Run a screen change inside a view transition where the platform has one.
 *
 * The callback MUST perform the whole DOM change synchronously — the API screenshots immediately
 * after it returns. Anything async inside it lands after the snapshot and will not be tweened.
 *
 * @param {() => void} change the synchronous DOM mutation
 * @param {string} [kind] 'push' | 'pop' | 'replace', exposed to CSS as html[data-dp-vt]
 * @param {Document} [doc]
 * @returns {void}
 */
export function withScreenTransition(change, kind = 'push', doc = globalThis.document) {
  if (typeof change !== 'function') return;
  const root = doc && doc.documentElement;
  if (!doc || typeof doc.startViewTransition !== 'function' || reduced(doc) || !root) {
    change();
    return;
  }
  // The direction is a CSS input: a push slides the column in from the leading edge, a pop sends
  // it back the way it came. Without it every change reads the same and the stack loses its sense
  // of depth.
  root.dataset.dpVt = kind;
  let transition;
  try {
    transition = doc.startViewTransition(() => { change(); });
  } catch {
    // A transition already running, or an engine that changed its mind about support.
    delete root.dataset.dpVt;
    change();
    return;
  }
  const clear = () => { delete root.dataset.dpVt; };
  // `finished` rejects when a transition is skipped (a second change arrives mid-flight). That is
  // normal and must not surface as an unhandled rejection.
  transition?.finished?.then?.(clear, clear);
}

// ── Mechanical strokes (FX-53) ────────────────────────────────────────────────────────────────
// A screen change is the deckplate transition above. What happens INSIDE a screen — a part seated
// in a socket, a catch that will not close, a clamp that does, a receipt line from the row you
// traded to the figure it changed, a tab indexed under the card you picked, the lock on a confirm,
// a stencil stroke on a reward you earned — is one short local stroke on a transient child.
//
// Contract:
//  - The state change is the caller's and is already published (class, aria, text, focus) before
//    the stroke starts. A stroke is a visual envelope only: nothing waits on it.
//  - Transform and opacity on a child the stroke owns. The host's text and box never move, so
//    prices and labels stay stationary and hit boxes stay put.
//  - The compositor runs it (Web Animations). No timer, no frame clock, no layout read per frame.
//    Where Element.animate is missing the stroke is skipped: the state alone is the direct swap.
//  - One live stroke per host and kind. A second stroke of the same kind cancels the first and its
//    late finish callback is discarded, so rapid selection never stacks or resurrects a stroke.
//  - Reduced motion skips every travel. Reduced flash keeps travel but trades any brightening for
//    a steady inset mark that stays until the next stroke or teardown.
//  - stopStrokes(root) cancels every stroke under a root: Play Again, dismiss, title return.

/** @type {Record<string, { ms: number, frames: Keyframe[], easing?: string, steady?: boolean }>} */
export const MECH_STROKES = Object.freeze({
  // Selection: the indexed part drops into the socket ring — 80 ms, two escapement ticks.
  seat: { ms: 80, easing: 'steps(2, jump-end)', frames: [
    { transform: 'translateY(-5px) scale(1.12)', opacity: 0.4 },
    { transform: 'translateY(-2px) scale(1.05)', opacity: 0.85 },
    { transform: 'none', opacity: 1 },
  ] },
  // Refused fit: the catch swings open and chatters back. It never closes on its own.
  catch: { ms: 150, easing: 'linear', steady: true, frames: [
    { transform: 'rotate(0deg)', opacity: 1 },
    { transform: 'rotate(-24deg)', opacity: 1, offset: 0.3 },
    { transform: 'rotate(-14deg)', opacity: 1, offset: 0.55 },
    { transform: 'rotate(-22deg)', opacity: 1, offset: 0.8 },
    { transform: 'rotate(-18deg)', opacity: 1 },
  ] },
  // Confirmed equip: the clamp jaws close — 120 ms, a hard bite with one rebound.
  clamp: { ms: 120, easing: 'cubic-bezier(.3,.7,.2,1)', frames: [
    { transform: 'scale(1.32)', opacity: 0 },
    { transform: 'scale(0.94)', opacity: 1, offset: 0.62 },
    { transform: 'scale(1)', opacity: 1 },
  ] },
  // Upgrade selection: a mechanical tab indexes under the chosen card.
  tab: { ms: 90, easing: 'steps(3, jump-end)', frames: [
    { transform: 'scaleX(0.1)', opacity: 0.6 },
    { transform: 'scaleX(1)', opacity: 1 },
  ] },
  // Confirmation: the shackle drops once and stays locked.
  lock: { ms: 110, easing: 'cubic-bezier(.4,0,.2,1)', frames: [
    { transform: 'translateY(-7px)', opacity: 0 },
    { transform: 'translateY(1px)', opacity: 1, offset: 0.7 },
    { transform: 'none', opacity: 1 },
  ] },
  // An earned reward: one stencil spray stroke wipes in under it, then holds.
  accent: { ms: 260, easing: 'cubic-bezier(.2,.8,.2,1)', steady: true, frames: [
    { transform: 'scaleX(0)', opacity: 0 },
    { transform: 'scaleX(1.04)', opacity: 1, offset: 0.7 },
    { transform: 'scaleX(1)', opacity: 0.9 },
  ] },
});

const live = new Set();
const byHost = new WeakMap();

function docOf(node) { return node?.ownerDocument || globalThis.document || null; }
function motionReduced(doc) { return doc?.documentElement?.classList?.contains('sf-reduce-motion') === true; }
function flashReduced(doc) { return doc?.documentElement?.classList?.contains('sf-reduce-flash') === true; }

function retire(entry) {
  if (!entry || entry.done) return;
  entry.done = true;
  live.delete(entry);
  const slot = byHost.get(entry.host);
  if (slot && slot.get(entry.kind) === entry) slot.delete(entry.kind);
  try { entry.anim?.cancel?.(); } catch (_) {}
  if (!entry.keep && entry.node?.parentNode) entry.node.remove();
}

/**
 * Play one mechanical stroke on a host. Returns a cancel function (also the stale-callback guard).
 * @param {Element|null} host the element the stroke belongs to (its box and text never move)
 * @param {keyof typeof MECH_STROKES} kind
 * @returns {() => void}
 */
export function mechStroke(host, kind) {
  const spec = MECH_STROKES[kind];
  const doc = docOf(host);
  if (!spec || !host || !doc || typeof doc.createElement !== 'function' || typeof host.appendChild !== 'function') return () => {};
  let slot = byHost.get(host);
  if (!slot) { slot = new Map(); byHost.set(host, slot); }
  retire(slot.get(kind));
  // A held mark of this kind from a previous stroke (reduced flash, or an accent that holds) is
  // replaced, never doubled.
  for (const old of Array.from(host.querySelectorAll?.(':scope > .dp-stroke--' + kind) || [])) old.remove();
  if (motionReduced(doc) && !spec.steady) return () => {};
  const node = doc.createElement('i');
  node.className = 'dp-stroke dp-stroke--' + kind;
  node.setAttribute('aria-hidden', 'true');
  host.classList?.add?.('dp-stroke-host');
  host.appendChild(node);
  const entry = { host, kind, node, anim: null, done: false, keep: !!spec.steady };
  // Reduced motion: a steady stroke lands at rest. Reduced flash: the same, as an inset mark.
  if (motionReduced(doc) || flashReduced(doc) || typeof node.animate !== 'function') {
    if (flashReduced(doc)) node.classList.add('dp-stroke--steady');
    if (!spec.steady && typeof node.animate !== 'function') { node.remove(); return () => {}; }
    if (spec.steady || flashReduced(doc)) {
      entry.keep = true;
      live.add(entry);
      slot.set(kind, entry);
      return () => { entry.keep = false; retire(entry); };
    }
  }
  entry.anim = node.animate(spec.frames, { duration: spec.ms, easing: spec.easing || 'linear', fill: 'forwards' });
  live.add(entry);
  slot.set(kind, entry);
  const finish = () => {
    // A newer stroke of the same kind owns the slot now: this late callback does nothing.
    if (entry.done || slot.get(kind) !== entry) return;
    if (entry.keep) { live.delete(entry); slot.delete(kind); entry.done = true; return; }
    retire(entry);
  };
  entry.anim?.finished?.then?.(finish, () => {});
  return () => { entry.keep = false; retire(entry); };
}

/**
 * A receipt stroke: one line drawn from the source row to the figure it changed, once.
 * Two rect reads at the moment of the trade (never per frame); the line lives on the host's own
 * layer and leaves when it finishes.
 * @param {Element|null} host a positioned ancestor of both (the screen root)
 * @param {Element|null} from the source row
 * @param {Element|null} to the changed quantity
 * @returns {() => void}
 */
export function receiptStroke(host, from, to) {
  const doc = docOf(host);
  if (!host || !from || !to || !doc || motionReduced(doc)) return () => {};
  if (typeof from.getBoundingClientRect !== 'function' || typeof to.getBoundingClientRect !== 'function') return () => {};
  let slot = byHost.get(host);
  if (!slot) { slot = new Map(); byHost.set(host, slot); }
  retire(slot.get('receipt'));
  const base = host.getBoundingClientRect();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!a.width || !b.width) return () => {};
  const x0 = a.right - base.left, y0 = a.top + a.height / 2 - base.top;
  const x1 = b.left - base.left, y1 = b.top + b.height / 2 - base.top;
  const len = Math.hypot(x1 - x0, y1 - y0);
  if (!(len > 8)) return () => {};
  const node = doc.createElement('i');
  node.className = 'dp-stroke dp-stroke--receipt' + (flashReduced(doc) ? ' dp-stroke--steady' : '');
  node.setAttribute('aria-hidden', 'true');
  node.style.left = x0 + 'px';
  node.style.top = y0 + 'px';
  node.style.width = len + 'px';
  const turn = 'rotate(' + Math.atan2(y1 - y0, x1 - x0).toFixed(4) + 'rad)';
  node.style.transform = turn;
  host.appendChild(node);
  const entry = { host, kind: 'receipt', node, anim: null, done: false, keep: false };
  live.add(entry);
  slot.set('receipt', entry);
  if (typeof node.animate !== 'function') { retire(entry); return () => {}; }
  // Draw out from the row (100 ms), hold the bite at the figure, then lift (60 ms).
  entry.anim = node.animate([
    { transform: turn + ' scaleX(0)', opacity: 1 },
    { transform: turn + ' scaleX(1)', opacity: 1, offset: 0.62 },
    { transform: turn + ' scaleX(1)', opacity: 0 },
  ], { duration: 160, easing: 'cubic-bezier(.3,.6,.2,1)', fill: 'forwards' });
  entry.anim?.finished?.then?.(() => { if (slot.get('receipt') === entry) retire(entry); }, () => {});
  return () => retire(entry);
}

/** Cancel every stroke under root (or everywhere). Play Again, dismiss and title return call this. */
export function stopStrokes(root = null) {
  for (const entry of Array.from(live)) {
    if (!root || root === entry.host || (typeof root.contains === 'function' && root.contains(entry.host))) {
      entry.keep = false;
      retire(entry);
    }
  }
}

/** The CSS half. Appended to the Deckplate sheet by index.js. */
export const DECKPLATE_TRANSITION_CSS = `
/* The old and new snapshots of the whole page. Short, and never a slide: the page does not move,
   only the parts that changed do. */
/* Capped at 120ms in BOTH directions: at that length a cross-fade reads as a cut, which is the
   only reason it is allowed to survive the kill list at all. */
::view-transition-old(root) { animation: dp-vt-out 120ms var(--dp-ease-lamp) both; }
::view-transition-new(root) { animation: dp-vt-in 120ms var(--dp-ease-lamp) both; }
@keyframes dp-vt-out { to { opacity: 0; } }
@keyframes dp-vt-in { from { opacity: 0; } }

/* The named parts. A screen's head, its standing column and its foot are the same three regions on
   every screen (dp-frame), so the browser tweens each one from its old box to its new one and the
   frame reads as a machine reconfiguring rather than a page replacing. */
.dp-frame__head { view-transition-name: dp-vt-head; }
.dp-frame__body { view-transition-name: dp-vt-body; }
.dp-frame__foot { view-transition-name: dp-vt-foot; }
/* The game's mark holds its place across the whole opening sequence: title to new game to the
   first screen of a run, the wordmark is the one thing that does not move. */
.dp-logotype { view-transition-name: dp-vt-mark; }

::view-transition-group(dp-vt-head),
::view-transition-group(dp-vt-body),
::view-transition-group(dp-vt-foot),
::view-transition-group(dp-vt-mark) {
  animation-duration: var(--dp-d-settle);
  animation-timing-function: var(--dp-ease-settle);
}
/* A region that exists on one side only CUTS. It does not fade in and rise: that is the web-page
   arrival, and it is on the kill list (ONE_PHOTOGRAPH.md §4.10). Only objects that exist on BOTH
   sides travel — the nameplate, the credits lamp, the hull — and they travel because the browser
   tweens their boxes, not because anything fades. Regions cut. */
::view-transition-old(dp-vt-body), ::view-transition-new(dp-vt-body) { animation: none; }

/* No prefers-reduced-motion rule here on purpose: reduced() above is the single gate, and the
   OS hint reaches it through the System preference (accessibility.js). A media query would kill a
   transition for a player who explicitly chose Full on a reduce-OS machine. */
`;
