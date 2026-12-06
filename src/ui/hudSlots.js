// The one HUD slot table. A pure function of numbers: viewport, HUD size, safe-area insets, HUD margin,
// mode and input class go in; named rects come out. Nothing here reads the DOM, a clock or `window`, so
// the flight HUD can seat every plate from these rects and never ask the browser where anything is.
//
// Rule (2026-12-06): the flight HUD reads declared slot rects and measures nothing; geometry is a pure
// function of viewport, scale, safe area, margin, mode and input class.
//
// How it is built
//   1. The viewport class is chosen from the window and the input (wide / standard / compact /
//      phone-landscape). The desktop numbers are the ones the authored CSS and the old
//      resolveObjectiveHudLayout produced (objective, vitals, right dock, action are the same rects at
//      HUD size 1 and margin 0), so desktop does not move.
//   2. Every slot gets its ideal seat. Slots that are not shown in this mode are left out.
//   3. Conflicts (two shown plates overlapping, a plate outside the safe frame, a plate on the reticle
//      clear zone) are resolved by collapsing the lowest-priority plate that is involved, in the fixed
//      COLLAPSE_ORDER. A collapse hides the plate, or drops it to its compact form; it never moves it.
//      The result is disjoint by construction; `unresolved` lists any conflict the order could not clear
//      (the tests require it empty).
// The reticle is a point, not a plate: it is exempt from the disjoint rule, and a clear zone around it
// is kept free of every slot.

import { effectiveHudSize } from './hudSize.js';

export const HUD_VIEWPORT_CLASSES = Object.freeze(['wide', 'standard', 'compact', 'phone-landscape']);
export const HUD_MODES = Object.freeze(['flight', 'swarm', 'docked-overlay']);
export const HUD_MARGIN_MAX_PERCENT = 10;
/** The reticle keeps this radius (px) free once the window is tall enough; shorter windows keep 14 % of the height, phone decks 10 %. */
export const RETICLE_CLEAR_RADIUS_PX = 120;

/**
 * Lowest priority first. Each step hides the slot, or (the two `compact` steps) drops it to its compact form.
 * Never collapsed: shipCluster, speed, scope, reticle, alertLane, verbDeck, voiceSeat, and the phone's
 * pause / powerArc (touch controls). targetCard is the last thing to go: compact, then (after the Swarm round
 * column has dropped to its chip) hidden.
 */
export const COLLAPSE_ORDER = Object.freeze([
  Object.freeze({ slot: 'tellBand', how: 'hide' }),
  Object.freeze({ slot: 'leftContext', how: 'hide' }),
  Object.freeze({ slot: 'captionLane', how: 'hide' }),
  Object.freeze({ slot: 'receiptLane', how: 'hide' }),
  Object.freeze({ slot: 'objective', how: 'compact' }),
  Object.freeze({ slot: 'targetCard', how: 'compact' }),
  Object.freeze({ slot: 'swarmColumn', how: 'compact' }),
  Object.freeze({ slot: 'targetCard', how: 'hide' }),
]);
export const NEVER_COLLAPSED = Object.freeze(['shipCluster', 'speed', 'scope', 'reticle', 'alertLane', 'verbDeck', 'voiceSeat', 'pause', 'powerArc']);

const ALWAYS_NUMBER = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const rect = (x, y, width, height) => ({ x, y, width, height });
const right = (r) => r.x + r.width;
const bottom = (r) => r.y + r.height;

/** The class names, at exactly these thresholds. Touch (the deck) or a window 460 px tall or less is phone-landscape. */
export function hudViewportClass(width, height, touch = false) {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (touch || h <= 460) return 'phone-landscape';
  if (w >= 1600) return 'wide';
  if (w >= 1200) return 'standard';
  return 'compact'; // 900 and up is the class; a narrower non-touch window keeps the compact seats
}

export function reticleClearRadius(height, touch = false) {
  return Math.min(RETICLE_CLEAR_RADIUS_PX, Math.round(height * (touch ? 0.1 : 0.14)));
}

export function rectsIntersect(a, b) {
  return a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y;
}

function inside(r, f) {
  return r.x >= f.left - 0.01 && r.y >= f.top - 0.01 && right(r) <= f.right + 0.01 && bottom(r) <= f.bottom + 0.01;
}

function normalise(input = {}) {
  const w = Math.max(320, ALWAYS_NUMBER(input.width, 1280));
  const h = Math.max(240, ALWAYS_NUMBER(input.height, 720));
  const ins = input.insets || {};
  const mode = HUD_MODES.includes(input.mode) ? input.mode : 'flight';
  return {
    w,
    h,
    touch: !!input.touch,
    lefty: !!input.lefty,
    mode,
    uiScale: ALWAYS_NUMBER(input.uiScale, 1),
    hudScale: ALWAYS_NUMBER(input.hudScale, 1),
    mfScale: clamp(ALWAYS_NUMBER(input.mfScale, 1), 0.75, 1),
    margin: clamp(ALWAYS_NUMBER(input.margin, 0), 0, HUD_MARGIN_MAX_PERCENT) / 100,
    insets: {
      top: Math.max(0, ALWAYS_NUMBER(ins.top, 0)),
      right: Math.max(0, ALWAYS_NUMBER(ins.right, 0)),
      bottom: Math.max(0, ALWAYS_NUMBER(ins.bottom, 0)),
      left: Math.max(0, ALWAYS_NUMBER(ins.left, 0)),
    },
  };
}

function safeFrame(n, phone) {
  // Ultrawide safe frame: anchored instruments sit in a centred 16:9 box. At 16:9 and narrower it is 0.
  const insetX = phone ? 0 : Math.max(0, (n.w - n.h * 16 / 9) / 2);
  return {
    insetX,
    left: insetX + n.insets.left + n.w * n.margin,
    right: n.w - insetX - n.insets.right - n.w * n.margin,
    top: n.insets.top + n.h * n.margin,
    bottom: n.h - n.insets.bottom - n.h * n.margin,
  };
}

// Which slots exist in which mode. Docked overlay shows only the lanes and chips that sit over a station screen.
const FLIGHT_ONLY = new Set(['shipCluster', 'speed', 'scope', 'targetCard', 'verbDeck', 'tellBand', 'voiceSeat', 'reticle', 'powerArc']);
function shownInMode(name, mode) {
  if (name === 'swarmColumn') return mode === 'swarm';
  if (mode === 'docked-overlay') return !FLIGHT_ONLY.has(name);
  return true;
}

// ── desktop and short-window seats (the authored numbers) ──────────────────────────────────────
function desktopSeats(n, f, size, compact) {
  const dense = n.w <= 760 || n.h <= 620; // the old resolveObjectiveHudLayout "compact"
  const frameW = f.right - f.left;
  const edge = dense ? 8 : 12;
  const floorPad = dense ? 96 : 12;
  const baseY = f.bottom - floorPad;
  const vW = (dense ? 152 : 272) * size;
  const vH = (dense ? 124 : 170) * size;
  const oH = (dense ? 68 : 84) * size;
  const oChipH = (dense ? 40 : 44) * size;
  const dockW = (dense ? 150 : 198) * size;
  const dockH = (dense ? 320 : 410) * size;
  const scopeSide = dockW;
  const cardFullH = dockH - scopeSide - 8 * size;
  const cardH = compact.has('targetCard') ? Math.min(cardFullH, 56 * size) : cardFullH;
  const seats = {};

  seats.shipCluster = rect(f.left + edge, baseY - vH, vW, vH);
  const objH = compact.has('objective') ? oChipH : oH;
  seats.objective = rect(f.left + edge, Math.max(f.top + edge, seats.shipCluster.y - 8 - objH),
    Math.min((compact.has('objective') ? 188 : (dense ? 300 : 245)) * size, frameW - edge * 2), objH);
  const dockX = f.right - edge - dockW;
  const scopeY = Math.max(f.top + edge + cardH + 8 * size, baseY - scopeSide);
  seats.scope = rect(dockX, scopeY, dockW, scopeSide);
  seats.targetCard = rect(dockX, scopeY - 8 * size - cardH, dockW, cardH);

  // The bottom centre: verb deck, then the speed readout, then the receipt lane, stacked upward.
  const sideReserve = Math.max(vW, dockW) + edge + 16;
  const actionW = Math.max(200, Math.min(dense ? 420 : 520, frameW - sideReserve * 2));
  const actionH = dense ? 64 : 76;
  const actionY = f.bottom - (dense ? 72 : 88);
  seats.verbDeck = rect(f.left + (frameW - actionW) / 2, actionY, actionW, actionH);
  const deckW = Math.min(320, Math.max(190, frameW - 640));
  const centreX = f.left + frameW / 2;
  seats.speed = rect(centreX - deckW / 2, actionY - 4 - 55, deckW, 55);
  const receiptW = Math.min(actionW, 320);
  seats.receiptLane = rect(centreX - receiptW / 2, Math.max(f.top + 8, seats.speed.y - 8 - 44), receiptW, 44);

  // The top centre: alert lane, voice seat, tell band, caption lane, stacked downward between the two side columns.
  const colW = clamp(frameW - 2 * (236 + edge + 16), 160, 520);
  const colX = centreX - colW / 2;
  const step = dense ? [40, 40, 32, 32] : [48, 56, 40, 40];
  let y = f.top + edge;
  seats.alertLane = rect(colX, y, colW, step[0]); y += step[0] + 6;
  seats.voiceSeat = rect(colX, y, colW, step[1]); y += step[1] + 6;
  seats.tellBand = rect(colX, y, colW, step[2]); y += step[2] + 6;
  seats.captionLane = rect(colX, y, colW, step[3]);
  seats.leftContext = rect(f.left + edge, f.top + edge, 236, dense ? 150 : 150);
  seats.swarmColumn = compact.has('swarmColumn')
    ? rect(f.right - edge - 150, f.top + edge, 150, 56)
    : rect(f.right - edge - 200, f.top + edge, 200, dense ? 150 : 190);

  // The old resolveObjectiveHudLayout shape, so every importer keeps one parity reference.
  const cdW = Math.min(320, Math.max(190, frameW - 640));
  const legacyObjective = rect(f.left + edge, Math.max(f.top + edge, baseY - vH - 8 - oH),
    Math.min((dense ? 300 : 245) * size, frameW - edge * 2), oH);
  const legacyDock = rect(f.right - edge - dockW, Math.max(f.top + edge, baseY - dockH), dockW, dockH);
  const legacyReceipt = rect(seats.verbDeck.x + (seats.verbDeck.width - receiptW) / 2,
    Math.max(8, seats.verbDeck.y - 44 - 8 - 59), receiptW, 44);
  legacyReceipt.bottomInset = 155;
  const legacy = {
    objective: legacyObjective,
    vitals: rect(seats.shipCluster.x, seats.shipCluster.y, vW, vH),
    action: seats.verbDeck,
    rightDock: legacyDock,
    commandDeck: rect(f.left + (frameW - cdW) / 2, n.h - 74 - 220, cdW, 220),
    centerSafe: null,
    receipt: legacyReceipt,
  };
  const cw = Math.max(legacyObjective.width + edge + 32, frameW * 0.28);
  legacy.centerSafe = rect(f.left + cw, Math.max(72, n.h * 0.14), Math.max(0, frameW - cw - Math.max(dockW + edge + 32, frameW * 0.2)), Math.max(0, n.h * 0.56));
  return { seats, legacy };
}

// ── the phone held sideways (touch deck) ──────────────────────────────────────────────────────
// Left column: vitals strip, left context, objective chip. Right: pause, powers arc, then the verb deck
// with the radar scope and the target card beside it. Centre: receipt, alert and voice lines on top, the
// tell band, speed readout and caption lane at the bottom, with the aim clear in between.
function phoneSeats(n, f, compact) {
  const m = n.mfScale;
  const seats = {};
  const narrow = n.w < 720; // 667x375 and smaller: the left column and the powers arc both shrink
  const leftW = narrow ? 220 : 236;
  const colX = f.left + 14;
  seats.shipCluster = rect(colX, f.top + 10, leftW, 44);
  seats.leftContext = rect(colX, f.top + 60, leftW, 70);
  seats.objective = rect(colX, f.top + 134, leftW, compact.has('objective') ? 36 : 44);
  seats.swarmColumn = rect(colX, f.top + 184, leftW, compact.has('swarmColumn') ? 56 : 100);
  const pauseSize = Math.max(44, 52 * m);
  seats.pause = rect(f.right - 12 - pauseSize, f.top + 10, pauseSize, pauseSize);
  const armW = 296 * m * (narrow ? 0.75 : 1); // narrow phones draw the powers arc at .75
  seats.powerArc = rect(f.right - 60 - armW, f.top + 70, armW, 78 * m);
  const deckW = 92 * m;
  const deckH = 196 * m;
  seats.verbDeck = rect(f.right - 144 - deckW, f.bottom - 18 - deckH, deckW, deckH);
  const side = clamp(f.right - 12 - (right(seats.verbDeck) + 6), 96, 124);
  seats.scope = rect(right(seats.verbDeck) + 6, bottom(seats.powerArc) + 8, side, side);
  seats.targetCard = rect(seats.scope.x, bottom(seats.scope) + 6, side, compact.has('targetCard') ? 36 : 60);
  const colLeft = f.left + 14 + leftW + 12;
  const topRight = Math.max(colLeft + 120, seats.powerArc.x - 8);
  const lowRight = Math.max(colLeft + 120, seats.verbDeck.x - 8);
  seats.receiptLane = rect(colLeft, f.top + 10, topRight - colLeft, 32);
  seats.alertLane = rect(colLeft, f.top + 46, topRight - colLeft, 32);
  seats.voiceSeat = rect(colLeft, f.top + 82, topRight - colLeft, 34);
  seats.captionLane = rect(colLeft, f.bottom - 12 - 32, lowRight - colLeft, 32);
  seats.speed = rect(colLeft, seats.captionLane.y - 6 - 36, Math.min(160, lowRight - colLeft), 36);
  seats.tellBand = rect(colLeft, seats.speed.y - 6 - 24, lowRight - colLeft, 24);
  if (n.lefty) {
    for (const key of Object.keys(seats)) {
      const r = seats[key];
      seats[key] = rect(f.left + f.right - r.x - r.width, r.y, r.width, r.height);
    }
  }
  return { seats, legacy: null };
}

const memo = new Map();

/**
 * input: { width, height, uiScale, hudScale, margin (0-10, percent), insets {top,right,bottom,left}, mode,
 *          touch, lefty, mfScale, overrides }
 * Returns a frozen { viewportClass, size, frame, slots, collapsed, compacted, unresolved, reticle,
 *   reticleClear, legacy }. `slots` holds only the shown slots; `collapsed` names the hidden ones in
 * COLLAPSE_ORDER; `compacted` the ones drawn in compact form.
 */
export function computeHudSlots(input = {}) {
  const n = normalise(input);
  const key = [n.w, n.h, n.touch, n.lefty, n.mode, n.uiScale, n.hudScale, n.mfScale, n.margin,
    n.insets.top, n.insets.right, n.insets.bottom, n.insets.left].join('|');
  const cached = memo.get(key);
  if (cached) return cached;

  const viewportClass = hudViewportClass(n.w, n.h, n.touch);
  const phone = n.touch;
  const size = phone ? 1 : effectiveHudSize(n.uiScale, n.hudScale, n.w, n.h);
  const frame = safeFrame(n, phone);
  const clearR = reticleClearRadius(n.h, phone);
  const reticle = rect(n.w / 2, n.h / 2, 0, 0);
  const reticleClear = rect(n.w / 2 - clearR, n.h / 2 - clearR, clearR * 2, clearR * 2);

  const hidden = new Set();
  const compact = new Set();
  let built = null;
  let unresolved = [];
  const build = () => {
    const seatsAndLegacy = phone ? phoneSeats(n, frame, compact) : desktopSeats(n, frame, size, compact);
    const shown = {};
    for (const name of Object.keys(seatsAndLegacy.seats)) {
      if (shownInMode(name, n.mode) && !hidden.has(name)) shown[name] = seatsAndLegacy.seats[name];
    }
    if (shownInMode('reticle', n.mode)) shown.reticle = reticle;
    return { shown, legacy: seatsAndLegacy.legacy };
  };
  const conflictsOf = (shown) => {
    const found = [];
    const names = Object.keys(shown).filter((name) => name !== 'reticle');
    for (const name of names) {
      if (!inside(shown[name], frame)) found.push([name]);
      if (shown.reticle && rectsIntersect(shown[name], reticleClear)) found.push([name, 'reticle']);
    }
    for (let i = 0; i < names.length; i += 1) {
      for (let j = i + 1; j < names.length; j += 1) {
        if (rectsIntersect(shown[names[i]], shown[names[j]])) found.push([names[i], names[j]]);
      }
    }
    return found;
  };
  for (let guard = 0; guard < 16; guard += 1) {
    built = build();
    const conflicts = conflictsOf(built.shown);
    if (!conflicts.length) { unresolved = []; break; }
    const involved = new Set(conflicts.flat());
    const step = COLLAPSE_ORDER.find((s) => involved.has(s.slot) && built.shown[s.slot]
      && (s.how === 'hide' ? !hidden.has(s.slot) : !compact.has(s.slot)));
    if (!step) { unresolved = conflicts; break; }
    if (step.how === 'hide') hidden.add(step.slot); else compact.add(step.slot);
  }

  const slots = {};
  for (const name of Object.keys(built.shown)) slots[name] = Object.freeze({ ...built.shown[name] });
  const collapsed = COLLAPSE_ORDER.filter((s) => s.how === 'hide' && hidden.has(s.slot)).map((s) => s.slot);
  const compacted = COLLAPSE_ORDER.filter((s) => s.how === 'compact' && compact.has(s.slot) && slots[s.slot]).map((s) => s.slot);
  const result = Object.freeze({
    viewportClass,
    size,
    mode: n.mode,
    touch: phone,
    frame: Object.freeze({ ...frame }),
    slots: Object.freeze(slots),
    collapsed: Object.freeze(collapsed),
    compacted: Object.freeze(compacted),
    unresolved: Object.freeze(unresolved.map((pair) => Object.freeze(pair.slice()))),
    reticle: shownInMode('reticle', n.mode) ? reticle : null,
    reticleClear: Object.freeze({ ...reticleClear }),
    reticleClearRadius: clearR,
    legacy: built.legacy ? Object.freeze({
      viewport: rect(0, 0, n.w, n.h),
      safe: Object.freeze({ insetX: frame.insetX, left: frame.left, right: frame.right, width: frame.right - frame.left }),
      ...built.legacy,
    }) : null,
  });
  if (memo.size > 24) memo.clear();
  memo.set(key, result);
  return result;
}
