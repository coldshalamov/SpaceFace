// Deckplate transitions: the one mechanical envelope every panel, part and receipt moves on.
//
// A panel settles into a stable frame, a choice indexes sideways, a confirmed part clamps, a
// refusal rattles and comes back, and leaving retracts. The shapes differ in direction, so they
// read apart without colour or brightness.
//
// THE ONE RULE: the envelope is a picture of a change that has ALREADY happened. Callers publish
// state, focus and enabled controls first and then call playMechanical. Nothing waits on it, it
// never reads layout, and it never snapshots the page. It animates the individual translate,
// scale and opacity properties, so an element that already owns a CSS transform keeps it.
//
// No entry or selection fades: values stay readable on the first frame, and there is no
// brightness change for reduced flash to remove.

/** Entry 100-160 ms, selection and answers 60-100 ms, exit shorter than entry. */
export const MECHANICAL_MS = Object.freeze({
  enter: 130, back: 110, select: 80, confirm: 100, refuse: 100, leave: 70,
  stroke: 420, accent: 160,
});

const FRAMES = Object.freeze({
  // Forward drops the panel onto its frame; going back seats it from the other side.
  enter: [{ translate: '0 6px' }, { translate: '0 0' }],
  back: [{ translate: '0 -4px' }, { translate: '0 0' }],
  select: [{ translate: '-5px 0' }, { translate: '0 0' }],
  confirm: [{ scale: '1.12' }, { scale: '.97', offset: 0.7 }, { scale: '1' }],
  refuse: [{ translate: '0 0' }, { translate: '4px 0', offset: 0.3 }, { translate: '-3px 0', offset: 0.65 }, { translate: '0 0' }],
  leave: [{ translate: '0 0', opacity: 1 }, { translate: '0 4px', opacity: 0 }],
  // One mark drawn from its origin, held long enough to read, then gone.
  stroke: [{ scale: '0 1', opacity: 1 }, { scale: '1 1', opacity: 1, offset: 0.3 }, { scale: '1 1', opacity: 1, offset: 0.8 }, { scale: '1 1', opacity: 0 }],
  // A mark that stays once drawn: the resting style already shows it whole.
  accent: [{ scale: '0 1' }, { scale: '1 1' }],
});

const live = new WeakMap();

/** The game setting (html.sf-reduce-motion) is the only source: the OS hint feeds it through the
 * System preference (accessibility.js) and is never read here as well. */
function reduced(doc) {
  return doc?.documentElement?.classList?.contains('sf-reduce-motion') === true;
}

/** Finish whatever is moving on an element now. Its onSettled still runs, exactly once. */
export function stopMechanical(element) {
  live.get(element)?.();
}

/**
 * Play one envelope. A second call on the same element finishes the first before it starts.
 * Reduced motion, a hidden document or a missing animation engine all settle synchronously.
 *
 * @param {Element} element
 * @param {'enter'|'back'|'select'|'confirm'|'refuse'|'leave'|'stroke'|'accent'} kind
 * @param {{ pseudoElement?: string, onSettled?: () => void }} [options]
 * @returns {() => void} settles now; safe to call late or twice
 */
export function playMechanical(element, kind, { pseudoElement, onSettled } = {}) {
  if (!FRAMES[kind]) throw new RangeError(`Unknown mechanical envelope: ${kind}`);
  stopMechanical(element);
  let animation = null;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    if (live.get(element) === settle) live.delete(element);
    if (animation) {
      animation.onfinish = null;
      animation.oncancel = null;
      animation.cancel();
    }
    onSettled?.();
  };
  const doc = element?.ownerDocument;
  if (typeof element?.animate === 'function' && doc && doc.hidden !== true && !reduced(doc)) {
    try {
      animation = element.animate(FRAMES[kind], {
        duration: MECHANICAL_MS[kind],
        easing: 'cubic-bezier(.2, .8, .2, 1)',
        ...(pseudoElement ? { pseudoElement } : {}),
      });
    } catch { /* an engine without this support takes the direct swap */ }
  }
  if (!animation) {
    settle();
    return settle;
  }
  live.set(element, settle);
  animation.onfinish = settle;
  animation.oncancel = settle;
  return settle;
}

/**
 * Run a screen change, then settle its frame. The change is synchronous and complete before any
 * travel starts, so a press during the travel always meets the new screen.
 *
 * @param {() => void} change the whole DOM mutation
 * @param {'push'|'pop'} [kind]
 * @param {Element} [frame] the persistent element the new content sits in
 */
export function withScreenTransition(change, kind = 'push', frame = null) {
  if (typeof change !== 'function') return;
  stopMechanical(frame);
  change();
  if (frame) playMechanical(frame, kind === 'pop' ? 'back' : 'enter');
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
