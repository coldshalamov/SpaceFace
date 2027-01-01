// src/ui/orrery/scrollExtent.js — the Ladder's light cursor (design/frontend/ORRERY.md §4 #9): a
// scrolling list shows where its viewport sits on its own rail — a short bright segment on the rail
// whose length is the visible fraction and whose position is the scroll. It only appears when the
// list overflows; a list that fits carries nothing, and no fade is laid over a fitted list either
// (`data-overflow="0"` lets a sheet drop its fold mask).
//
// `syncScrollExtent(el)` is idempotent: call it after every render of the scroll container. It puts a
// zero-height sticky marker first in the container and sizes the marker's segment from the scroll.
// The MORE cue at the scroller's foot is seated in viewport pixels, then seated again every frame until
// the seat holds (see watch). Returns whether the cue's seat changed.

const MARK = 'orr-extent';
// the watch: at most this many frames after a seat, and it ends once the seat has held this many frames
const WATCH_FRAMES = 300;
const CALM_FRAMES = 60;
const bound = new WeakMap();

// The rendered bottom band of the frame the scroller lives in: a Deckplate frame foot or the
// station ops bar. Unlike the sibling scan in paint, this band sits outside the scroller's own box,
// often many levels up the screen (the Market register's MORE pill). Resolved once per scroller
// and re-resolved only when the cached node leaves the document.
function frameFoot(el) {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const cls = node.classList;
    if (!cls || typeof cls.contains !== 'function') continue;
    if (!(cls.contains('dp-frame') || cls.contains('screen') || cls.contains('k-screen'))) continue;
    if (typeof node.querySelector !== 'function') return null;
    return node.querySelector('.dp-frame__foot, .sxb-ops, :scope > .k-foot');
  }
  return null;
}

function paint(el) {
  const mark = el.querySelector(`:scope > .${MARK}`);
  if (!mark) return false;
  const sh = el.scrollHeight || 0;
  const ch = el.clientHeight || 0;
    // a fold and a thumb only over a real overflow: a few pixels of padding are not a list to scroll
  const over = sh - ch > 6;
  el.setAttribute('data-overflow', over ? '1' : '0');
  if (!over) {
    mark.style.setProperty('--orr-ext-top', '0px');
    mark.style.setProperty('--orr-ext-h', '0px');
    el.dataset.extEnd = '0';
    return false;
  }
  const frac = Math.max(0.06, Math.min(1, ch / sh));
  const pos = sh - ch > 0 ? Math.max(0, Math.min(1, el.scrollTop / (sh - ch))) : 0;
  const h = Math.round(ch * frac);
  const top = Math.round((ch - h) * pos);
  mark.style.setProperty('--orr-ext-top', `${top}px`);
  mark.style.setProperty('--orr-ext-h', `${h}px`);
  // the rim cue stands down once the player reaches the end (fresh-eyes 2026-11-15: a bare
  // dissolve read as broken clipping, so the list now says "more" and stops saying it at the end)
  el.dataset.extEnd = pos >= 0.999 ? '1' : '0';
  // the cue is viewport-fixed and seat-tracked here (paint runs on scroll and resize): a
  // host-anchored absolute cue inherited whatever transform the screen root carried and landed
  // anywhere; fixed viewport coords are deterministic and sit above the fold's fade
  const foot = el.nextElementSibling;
  if (foot && foot.classList.contains(`${MARK}--foot`)) {
    const r = el.getBoundingClientRect();
    const vw = globalThis.innerWidth || 1440;
    const vh = globalThis.innerHeight || 900;
    // Never seat over a sibling band below the scroller (a modal foot bar with its own tabs and
    // controls — base-claimed's Overview/Ledger/Construction read straight through the pill at
    // 1440×900). The cue belongs inside the scrollable content, above any such band: measure the
    // band's top edge and clamp the rim to it. A flex sibling that simply starts where the
    // scroller ends changes nothing.
    let rim = r.bottom;
    let clampedBySibling = false;
    const scanSiblings = (start) => {
      for (let sib = start; sib; sib = sib.nextElementSibling) {
        if (sib.classList && sib.classList.contains(`${MARK}--foot`)) continue;
        if (typeof sib.getBoundingClientRect !== 'function') continue;
        const sr = sib.getBoundingClientRect();
        // only a band that stands under the scroller: the Codex dial plate, a sibling off to the right
        // at 844x390, clamped both lists' cues up to its top edge, mid-list
        if (sr.height > 0 && sr.width > 0 && sr.top < rim && sr.top > r.top + 40 && sr.left < r.right && sr.right > r.left) {
          rim = sr.top;
          clampedBySibling = true;
        }
      }
    };
    scanSiblings(el.nextElementSibling);
    if (el.parentElement) scanSiblings(el.parentElement.nextElementSibling);
    // The frame's own bottom band (the station footer `.sxb-ops`, a `.dp-frame__foot`) is not a
    // sibling of the rail: the Market register sits deep inside the screen, so its MORE pill's
    // rendered box hid its bottom half behind the station footer at 1280x720. Clamp against the
    // rendered band whenever it overlaps the scroller's bottom region.
    const binding = bound.get(el);
    let band = binding ? binding.footBand : null;
    if (!band || band.isConnected === false) {
      band = frameFoot(el);
      if (binding) binding.footBand = band;
    }
    if (band && typeof band.getBoundingClientRect === 'function') {
      const br = band.getBoundingClientRect();
      if (br && br.height > 0 && br.width > 0 && br.top < rim && br.top > r.top + 40 && br.left < r.right && br.right > r.left) {
        rim = br.top;
        clampedBySibling = true;
      }
    }
    // Seat flush on the scroller's bottom fade rim rather than 38px up inside the last text row
    // The frame's foot row (Close / Back) is measured above, so the viewport floor only keeps the pill on
    // screen: a fixed 98px floor sat the Codex pill over the third line of its 210px list at 844x390
    const seatTop = Math.max(r.top + 8, Math.min(rim - 26, vh - 48));
    // Reserve the left seat only near the bottom-right station controls. When clamped above a
    // modal footer band (like base-claimed's Overview/Ledger/Construction tabs), stay on the right.
    // Only when a control really stands under the right seat: on a phone the Codex reader runs to the
    // right edge, and the left seat put the pill over the start of its last line (bench 844x390), where
    // every line begins. Hit-testing skips the pill itself (pointer-events:none).
    const rightX = Math.max(r.left + 8, r.right - 92);
    const doc = el.ownerDocument;
    const controlUnder = (x, y) => typeof doc?.elementsFromPoint === 'function' && doc.elementsFromPoint(x, y).some((n) => n !== el
      && !(typeof el.contains === 'function' && el.contains(n)) && typeof n.matches === 'function' && n.matches('button, a[href], input, select, textarea, [role="button"], [role="tab"]'));
    const rightBlocked = [[8, 6], [44, 13], [80, 20]].some(([dx, dy]) => controlUnder(rightX + dx, seatTop + dy));
    const leftSeat = !clampedBySibling && r.right > vw - 240 && seatTop > vh - 180 && rightBlocked;
    // The seat is measured in viewport pixels, but a fixed box inside a zoomed screen (Codex, Mission
    // Log, Research and Achievements zoom 1.12 at 1080p) multiplies its own top/left by that zoom:
    // unscaled, the Codex cue landed 75px below its list, floating by the Close key (bench 1920x1080).
    const zoom = Number(foot.currentCSSZoom) > 0 ? Number(foot.currentCSSZoom) : 1;
    // A transformed screen root (`.screen` carries transform:translateY(0)) is the fixed cue's
    // containing block, so its rendered box can start offset from the viewport coordinate we write
    // (the station root rendered a 622px top at 638px). Measure that offset from the cue's own last
    // box (one rect read, before any style write) and subtract it before scaling by zoom. Hidden
    // cues (zero rect at the origin, e.g. `.orr-extent--foot { display:none }`) leave it at 0.
    let offX = 0;
    let offY = 0;
    if (binding && Number.isFinite(binding.footTop) && typeof foot.getBoundingClientRect === 'function') {
      const fr = foot.getBoundingClientRect();
      if (fr && (fr.top !== 0 || fr.left !== 0 || fr.width !== 0 || fr.height !== 0)) {
        offY = fr.top - binding.footTop * binding.footZoom;
        offX = fr.left - binding.footLeft * binding.footZoom;
      }
    }
    const seatLeft = leftSeat ? r.left + 14 : Math.max(r.left + 8, r.right - 92);
    // A sheet that has taken the cue (static under its list, absolute in a corner) leaves it where it put
    // it, so the offset read back is not an origin and the written seat runs off with every seat. A seat
    // is written no further than the document, so that run stops.
    const page = el.ownerDocument?.documentElement;
    const within = (v, near, far) => (v <= near ? v : Math.min(far, v));
    const nextTop = Math.max(0, Math.round(within((seatTop - offY) / zoom, vh, page?.scrollHeight || vh)));
    const nextLeft = Math.max(0, Math.round(within((seatLeft - offX) / zoom, vw, page?.scrollWidth || vw)));
    const changed = !binding || nextTop !== binding.footTop || nextLeft !== binding.footLeft;
    foot.style.top = `${nextTop}px`;
    foot.style.left = `${nextLeft}px`;
    if (binding) {
      binding.footTop = nextTop;
      binding.footLeft = nextLeft;
      binding.footZoom = zoom;
    }
    return changed;
  }
  return false;
}

// A write is not the end of a seat. The seat depends on the scroller's box, the bands below it, and on
// which ancestor is the cue's containing block (the cue is viewport-fixed, but any transformed ancestor
// between it and the viewport takes that role, and those come and go). None of it is still while a sheet
// slides in or a panel opens: the shipyard's parts panel carries a translateY while it opens, the cue was
// seated against it and from a half-open list, and when the transition ended nothing was left to repaint
// it. It sat 117px above its list, over the first card's Buy (bench rig-adventure 1280x720), until the
// player scrolled.
//
// So after every seat the cue is seated again on each following frame, from the geometry of that frame,
// until the seat has held for CALM_FRAMES. Nothing is compared or remembered between frames: a seat is
// exact for the frame it is computed in, so re-seating is always right, and a write that changes nothing
// costs no style work. The watch ends when the seat has held, at WATCH_FRAMES, or when the scroller leaves.
function watch(el) {
  const binding = bound.get(el);
  if (!binding) return;
  binding.watchLeft = WATCH_FRAMES;
  binding.calm = 0;
  if (binding.watchFrame || typeof globalThis.requestAnimationFrame !== 'function') return;
  const raf = globalThis.requestAnimationFrame;
  const tick = () => {
    binding.watchFrame = 0;
    // A screen put away or built ahead of time is not displayed: each look would lay the page out for
    // nothing, five seconds long, over the fight. Showing it resizes the scroller, which seats it again.
    if (typeof el.checkVisibility === 'function' && !el.checkVisibility()) return;
    const foot = el.nextElementSibling;
    if (!el.isConnected || binding.watchLeft <= 0 || binding.calm >= CALM_FRAMES || !foot || !foot.classList.contains(`${MARK}--foot`)) return;
    // a screen's entrance class often lands a frame after its content mounts: look for its motion once
    if (binding.watchLeft === WATCH_FRAMES && binding.watched) paintWhenSeated(el, binding);
    binding.watchLeft -= 1;
    binding.calm = paint(el) ? 0 : binding.calm + 1;
    binding.watchFrame = raf(tick);
  };
  binding.watchFrame = raf(tick);
}

/** Seat the cue now and start (or refill) its watch. Every path that can move the seat comes through here. */
function seat(el) {
  paint(el);
  watch(el);
}

// A screen arrives in motion: the station sheet slides, a ladder's column scales open. Every such move is
// an animation or a transition on one of the scroller's ancestors, and none of them resizes the scroller,
// so neither ResizeObserver nor the next frame sees where it lands (the Codex ladder was still a half-
// height box at the first paint, so its MORE pill stood mid-list until a 700ms timer re-seated it). Seat
// the cue again the moment each such move finishes, whether it runs out or is finished early. Motion
// that loops forever never lands and is skipped; scroll-driven motion belongs to the scroll and is too.
function paintWhenSeated(el, binding) {
  const doc = el.ownerDocument;
  if (!doc || typeof doc.getAnimations !== 'function') return;
  let anims;
  try { anims = doc.getAnimations(); } catch { return; }
  for (const anim of anims) {
    if (!anim || binding.watched.has(anim) || anim.playState === 'finished') continue;
    const effect = anim.effect;
    const target = effect && effect.target;
    if (!target || target === el || typeof target.contains !== 'function' || !target.contains(el)) continue;
    if (anim.timeline && anim.timeline !== doc.timeline) continue;
    const timing = typeof effect.getTiming === 'function' ? effect.getTiming() : null;
    if (timing && timing.iterations === Infinity) continue;
    binding.watched.add(anim);
    const reseat = () => { if (el.isConnected !== false) seat(el); };
    if (anim.finished && typeof anim.finished.then === 'function') anim.finished.then(reseat, reseat);
  }
}

/** @param {HTMLElement} el the scroll container (overflow auto), whose rail runs down its left edge */
export function syncScrollExtent(el) {
  if (!el || typeof el.querySelector !== 'function') return;
  const doc = el.ownerDocument || globalThis.document;
  if (!doc) return;
  let mark = el.querySelector(`:scope > .${MARK}`);
  if (!mark) {
    mark = doc.createElement('i');
    mark.className = MARK;
    mark.setAttribute('aria-hidden', 'true');
    el.insertBefore(mark, el.firstChild);
  }
  // the foot marker carries the MORE cue. It is a SIBLING positioned right after the scroller, not
  // a child: the fold mask fades everything the scroller paints, so a cue inside it would be
  // dimmed by the very dissolve it annotates (bench 2026-11-15). The host keeps a positioning
  // context; the cue sits at its bottom rim, unmasked.
  let foot = el.nextElementSibling;
  if (!foot || !foot.classList.contains('orr-extent--foot')) {
    foot = doc.createElement('i');
    foot.className = `${MARK} ${MARK}--foot`;
    foot.setAttribute('aria-hidden', 'true');
    el.insertAdjacentElement('afterend', foot);
  }
  const host = el.parentElement;
  if (host && (typeof getComputedStyle !== 'function' || getComputedStyle(host).position === 'static')) host.style.position = 'relative';
  let binding = bound.get(el);
  if (!binding) {
    const onScroll = () => seat(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    let ro = null;
    if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(() => seat(el)); ro.observe(el); if (el.parentElement) ro.observe(el.parentElement); }
    binding = { onScroll, ro, watched: new WeakSet() };
    bound.set(el, binding);
  }
  // Seat now; the watch then follows the cue through whatever is still moving (a sheet mid-slide, a panel
  // still opening, a late face that rewraps the header above the list) until the seat holds.
  seat(el);
  paintWhenSeated(el, binding);
}

export const SCROLL_EXTENT_CSS = `
.orr-extent { position:sticky; top:0; display:block; height:0; z-index:3; pointer-events:none; }
.orr-extent::before { content:""; position:absolute; left:7px; width:2px; top:var(--orr-ext-top, 0px); height:var(--orr-ext-h, 0px);
  background:rgb(248 244 234 / .9); box-shadow:0 0 6px rgb(248 244 234 / .45); border-radius:1px; transition:top .12s linear, height .12s linear; }
[data-overflow="0"] > .orr-extent::before { display:none; }
/* the rim cue says what the fold only implies: the list continues below. It is viewport-fixed —
   paint() seats it at the scroller's bottom-right on every scroll/resize — and it stands down at
   scroll end (paint sets data-ext-end on the scroller; the adjacent sibling reads it). Static —
   no motion, so reduced motion needs no exception. */
.orr-extent--foot { position:fixed; z-index:4; pointer-events:none; width:max-content; height:auto; }
/* A double cut in the lower rim. It has no key face because it isn't a control. */
.orr-extent--foot::before {
  content:"";
  display:block;
  position:static; inset:auto; width:60px; height:18px;
  padding:0; border:0; box-shadow:none;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 18'%3E%3Cpath fill='none' stroke='%23f4e3bd' stroke-opacity='.55' d='M4 9.5h13m26 0h13'/%3E%3Cpath fill='%23ffc04e' d='m22 7 8 4 8-4v3l-8 4-8-4Z'/%3E%3Cpath fill='%23fff1cf' d='m22 2 8 4 8-4v2l-8 4-8-4Z'/%3E%3C/svg%3E") center / contain no-repeat,
    linear-gradient(90deg,transparent,#080d13ed 30% 70%,transparent);
  filter:drop-shadow(0 1px 1px #05080d);
}
@media (forced-colors:active) {
  .orr-extent--foot::before { content:"↓"; color:CanvasText; text-align:center; background:Canvas; filter:none; }
}
[data-overflow="0"] + .orr-extent--foot::before,
[data-ext-end="1"] + .orr-extent--foot::before { display:none; }
html.sf-reduce-motion .orr-extent::before { transition:none; }
`;
