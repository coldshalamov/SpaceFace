// How the screens answer a hand: the pointer tick, the paint flecks a commit key throws, and the lean
// of a card under the pointer. One set of delegated listeners for every screen; no screen opts in.
//
// Capture phase on the document, because the screen manager's pointer shield stops propagation at
// #screens. Nothing here runs while no screen is open, and nothing here reads or writes game state.

const KEYS = 'button, summary, a[href], [role="button"], [role="tab"], [role="option"], input, select';
const LIT = '.orr-lampkey, .sf-play__go, .sf-runover__again, .orr-armory-purchase, .manifest-primary, .k-word--primary, .pc__card';
const LEANS = '.pc__card';
const TICK_GAP_MS = 55;
const TICK_GAIN = 0.16;
const LEAN_DEG = 5;
const FLECKS = 9;

const still = (doc) => doc.documentElement.classList.contains('sf-reduce-motion');
const skipInk = (doc) => still(doc) || doc.documentElement.classList.contains('sf-reduce-flash')
  || doc.defaultView?.matchMedia?.('(forced-colors: active)').matches;
const usable = (el) => !!el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';

const ARRIVAL_MS = 900;
const arrivals = new WeakMap();

// Only cross between menu pages. The first frame, flight, the map, draft picks
// and the return to the ship should all be immediately clear.
const MENU_PAGES = new Set([
  'mainMenu', 'newGame', 'crucible', 'swarmPlay', 'crucibleResults', 'gameOver',
  'pause', 'settings', 'saveLoad', 'help', 'codex', 'credits', 'achievements', 'statistics',
]);

/** A disposable print over the cut. No snapshot of the old screen, input gate
 * or animation callback on the navigation path. A second input cuts straight
 * through it, so rapid trips through the stack never pile up effects. */
export function turnMenuPage(root, from, to, back = false) {
  if (!root || from === to) return;
  const previous = root.querySelector?.('.sf-menu-wipe');
  if (previous) { previous.remove(); return; }
  if (!MENU_PAGES.has(from) || !MENU_PAGES.has(to)) return;
  const doc = root.ownerDocument;
  if (!doc?.defaultView || skipInk(doc)) return;

  const ink = doc.createElement('div');
  ink.className = 'sf-menu-wipe';
  ink.setAttribute('aria-hidden', 'true');
  if (back || to === 'mainMenu' || to === 'pause') ink.setAttribute('data-back', '');
  const clear = () => ink.remove();
  ink.addEventListener('animationend', clear);
  ink.addEventListener('animationcancel', clear);
  root.appendChild(ink);
}

/**
 * Mark a screen as just opened, for as long as its arrival plays (houseFinish.js). Arrival motion keys
 * on this and not on `sf-screen--visible`: a live screen rebuilds its rows many times a second, and
 * rows that animate whenever they exist would never finish fading in.
 */
export function markArrival(el) {
  clearTimeout(arrivals.get(el));
  el.classList.add('sf-screen--arriving');
  arrivals.set(el, setTimeout(() => el.classList.remove('sf-screen--arriving'), ARRIVAL_MS));
}

/** The angle and axis a card leans at, for a pointer at (x, y) inside a box. Exported for its test. */
export function leanFor(x, y, width, height) {
  if (!(width > 0) || !(height > 0)) return { x: 0, y: 0, deg: 0 };
  const dx = Math.max(-1, Math.min(1, (x / width) * 2 - 1));
  const dy = Math.max(-1, Math.min(1, (y / height) * 2 - 1));
  const reach = Math.min(1, Math.hypot(dx, dy));
  return { x: -dy, y: dx, deg: reach * LEAN_DEG };
}

function throwFlecks(doc, x, y) {
  const host = doc.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(host);
  let last = null;
  for (let i = 0; i < FLECKS; i += 1) {
    const fleck = doc.createElement('i');
    fleck.className = 'sf-fleck';
    host.appendChild(fleck);
    // An even fan with a small per-fleck offset. Presentation only, so it needs no random source.
    const angle = -Math.PI * (0.08 + 0.84 * (i / (FLECKS - 1)));
    const reach = 26 + ((i * 17) % 5) * 9;
    const ex = x + Math.cos(angle) * reach;
    const ey = y + Math.sin(angle) * reach;
    last = fleck.animate([
      { transform: `translate(${x}px, ${y}px) rotate(${angle}rad) scale(1)`, opacity: 1 },
      { transform: `translate(${ex}px, ${ey}px) rotate(${angle}rad) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${ex}px, ${ey + 14}px) rotate(${angle}rad) scale(.2)`, opacity: 0 },
    ], { duration: 400, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'both' });
  }
  last.onfinish = () => host.remove();
  last.oncancel = last.onfinish;
}

export function installUiFeel({ bus, doc = globalThis.document, now = () => performance.now() } = {}) {
  if (!doc?.addEventListener || !doc.documentElement) return () => {};
  let over = null;
  let lastTick = -Infinity;
  let card = null;

  const inScreens = (target) => (target?.closest?.('#screens') ? target : null);
  const settle = () => {
    if (!card) return;
    card.setAttribute('data-sf-lean', 'off');
    card = null;
  };

  function onOver(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const key = inScreens(ev.target)?.closest(KEYS) || null;
    if (key === over) return;
    over = key;
    if (!usable(key) || now() - lastTick < TICK_GAP_MS) return;
    lastTick = now();
    bus?.emit?.('audio:cue', { id: 'ui_hover', gain: TICK_GAIN });
  }

  function onMove(ev) {
    if (ev.pointerType && ev.pointerType !== 'mouse') return;
    const button = inScreens(ev.target)?.closest(LEANS);
    const next = button && !skipInk(doc) ? button.querySelector('.pc__plate') : null;
    if (next !== card) settle();
    if (!next) return;
    // Measure the stationary button and tilt only the hanging print. An
    // angle must never move the hit area or change the next pointer sample.
    const box = button.getBoundingClientRect();
    const lean = leanFor(ev.clientX - box.left, ev.clientY - box.top, box.width, box.height);
    next.style.setProperty('--sf-lean-x', lean.x.toFixed(3));
    next.style.setProperty('--sf-lean-y', lean.y.toFixed(3));
    next.style.setProperty('--sf-lean', `${lean.deg.toFixed(2)}deg`);
    if (next !== card) { card = next; card.setAttribute('data-sf-lean', 'on'); }
  }

  function onPress(ev) {
    // Pointer presses already fired on down. Keyboard and pad generate a
    // zero-detail click instead, with no useful pointer coordinates.
    if (ev.button || (ev.type === 'click' && ev.detail !== 0)) return;
    const key = inScreens(ev.target)?.closest(LIT);
    if (!usable(key) || skipInk(doc) || typeof doc.body.animate !== 'function') return;
    if (ev.type === 'click') {
      const box = key.getBoundingClientRect();
      if (box.width && box.height) throwFlecks(doc, box.left + box.width * .5, box.top + 6);
    } else throwFlecks(doc, ev.clientX, ev.clientY);
  }

  const passive = { capture: true, passive: true };
  doc.addEventListener('pointerover', onOver, passive);
  doc.addEventListener('pointermove', onMove, passive);
  doc.addEventListener('pointerdown', onPress, passive);
  doc.addEventListener('click', onPress, passive);
  return () => {
    settle();
    doc.removeEventListener('pointerover', onOver, passive);
    doc.removeEventListener('pointermove', onMove, passive);
    doc.removeEventListener('pointerdown', onPress, passive);
    doc.removeEventListener('click', onPress, passive);
  };
}
