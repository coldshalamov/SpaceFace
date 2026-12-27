// The bag (CARGO-BAG-UI, ruling R22): the hold as a compact grid you open in flight.
//
// One key opens a small panel at the right edge — it never pauses a calm flight and never covers
// the ship or the aim point. Square slots four across; each filled slot shows the item's icon, its
// count in the corner and a thin bar when the stack is partial; bulky goods, sealed contract
// freight and illegal goods carry a small mark. Separate freight, supplies, spares and salvage. The header reads
// slots used of total, the hold's value at the market in reach, and its mass.
//
// Hands: drag a stack off the panel and let go to drop it as a crate beside the ship (Shift-drag
// drops half); drop it on another slot to move it or merge it. Click or Enter picks a stack up
// (its card shows; Drop, Split and Sort sit under the grid); click another slot to put it there.
// Keyboard: arrows move, Enter picks/places, Delete drops, Escape closes. Controller: the pad
// moves focus across the same buttons (ui/input.js), A picks/places. Touch: tap to pick, then Drop.
//
// The panel only emits the owner's intents (cargo:jettisonStack with a slot, cargo:splitStack,
// cargo:mergeStacks, cargo:moveStack, cargo:sortBag); the cargo system mutates the hold. When a
// drop would reach into contract-sealed freight the owner answers cargo:jettisonSealed and the bag
// asks the one question itself. Nothing runs per frame: the grid re-renders on cargo:changed or
// salvage:changed (bay loot) while open, writing only the slots that changed.

import { ensureStyle } from './kit/style.js';
import { COMMODITY_BY_ID as CMDTY } from '../data/commodities.js';
import { MODULES } from '../data/modules.js';
import { CARGO_SLOTS } from '../data/cargoSlots.js';
import { bagSections, salvageScrapValue, unitsPerSlotFor } from '../systems/cargoHold.js';
import { storeCapacity } from '../systems/shipStores.js';
import { reservedCargoQty } from '../systems/cargoReservations.js';
import { bestKnownSellFor, calculateHoldWorth, resolveCargoSellPrice } from './market/tradeLogic.js';
import { itemThumbHtml, injectItemThumbnailStyles } from './icons/itemThumbnails.js';
import { counted, formatCount } from './numberFormat.js';
import { promptLabel } from './bindings.js';
import { confirm } from './confirm.js';
import { ownListener } from './kit/listeners.js';
import { planFuelCrack, FUEL_CELL_ID, FUEL_CELL_SIP } from '../systems/fuelCrack.js';

const STYLE_ID = 'sf-bag-css';
const COLS = CARGO_SLOTS.rowSize;
const DRAG_START_PX = 6;
let MODULE_BY_ID = null;
function moduleDef(id) {
  if (!MODULE_BY_ID) MODULE_BY_ID = new Map((Array.isArray(MODULES) ? MODULES : Object.values(MODULES || {})).map((m) => [m && m.id, m]));
  return MODULE_BY_ID.get(id) || null;
}

export const BAG_TABS = Object.freeze([
  { id: 'cargo', label: 'Cargo' },
  { id: 'stores', label: 'Stores' },
  { id: 'gear', label: 'Spares' },
  { id: 'salvage', label: 'Salvage' },
]);

function titleCase(s) { return String(s || '').replace(/(^|[\s_-])([a-z])/g, (_, a, b) => `${a === '_' || a === '-' ? ' ' : a}${b.toUpperCase()}`); }

/**
 * fh2-u-ore-purity (fix round) — the hold's purity readout for one good: the
 * qty-weighted average purity over its rich lots (the same lots the claim
 * refinery reads FIFO), as a tag the slot can wear: "Pure 100%" / "Mixed 62%".
 * No purity-stamped lots (old saves, desk-bought goods) read null — no tag.
 */
export function lotPurityTag(state, commodityId) {
  const lots = state && state.player && state.player.cargo && state.player.cargo.richLots;
  if (!Array.isArray(lots) || !commodityId) return null;
  let qty = 0;
  let weighted = 0;
  for (const lot of lots) {
    if (!lot || lot.commodityId !== commodityId || !(lot.qty > 0)) continue;
    if (lot.purity == null || !Number.isFinite(Number(lot.purity))) continue;
    const p = Math.max(0, Math.min(1, Number(lot.purity)));
    qty += lot.qty;
    weighted += lot.qty * p;
  }
  if (!(qty > 0)) return null;
  const purity = weighted / qty;
  const pct = Math.round(purity * 100);
  return {
    purity,
    pct,
    tag: `${purity >= 0.99 ? 'Pure' : 'Mixed'} ${pct}%`,
    yieldMult: 0.75 + 0.5 * purity,
  };
}

/** Plain name for a bag item. */
export function bagItemName(item) {
  if (!item) return '';
  if (item.kind === 'module') {
    const def = moduleDef(item.defId);
    return (def && (def.name || def.displayName)) || titleCase(String(item.defId || 'Gear').replace(/^(mod|wpn|module)_/, ''));
  }
  const def = CMDTY.get(item.commodityId);
  return (def && def.name) || titleCase(String(item.commodityId || 'Cargo').replace(/^cmdty_/, ''));
}

/**
 * The bag's read model for one tab — pure. Slots carry what a slot draws (count, fill, marks).
 * @returns {{ tab, slots: Array<object|null>, slotCount: number, used: number, overCapacity: boolean, droppable: boolean }}
 */
export function bagModel(state, tab = 'cargo') {
  const sections = bagSections(state);
  if (tab === 'gear') {
    const gear = sections.gear.slots || [];
    const count = gear.length;
    const slots = [];
    for (let i = 0; i < count; i++) {
      const g = gear[i];
      slots.push(g ? { index: i, kind: 'module', defId: g.defId, instanceId: g.instanceId, qty: 1, cap: 1, name: bagItemName(g) } : null);
    }
    return { tab, slots, slotCount: count, used: gear.length, overCapacity: false, droppable: false };
  }
  const stores = tab === 'stores';
  const sec = stores ? sections.stores : tab === 'salvage' ? sections.salvage : sections.cargo;
  if (!sec) return { tab, slots: Array(COLS * 2).fill(null), slotCount: 0, used: 0, overCapacity: false, droppable: false, empty: true };
  const list = Array.isArray(sec.slots) ? sec.slots : [];
  const bound = stores ? list.length : sec.slotCount || 0;
  const count = Math.max(bound, list.length);
  const slots = [];
  for (let i = 0; i < count; i++) {
    const s = list[i];
    if (!s || !(s.qty > 0)) { slots.push(null); continue; }
    const def = CMDTY.get(s.commodityId);
    const cap = stores ? storeCapacity(s.commodityId) : Math.max(1, unitsPerSlotFor(state, s.commodityId) || CARGO_SLOTS.stackOrdinary);
    const purity = tab === 'cargo' ? lotPurityTag(state, s.commodityId) : null;
    slots.push({
      index: i,
      kind: 'commodity',
      commodityId: s.commodityId,
      qty: s.qty,
      cap,
      name: bagItemName(s),
      purityTag: purity ? purity.tag : null,
      purityPct: purity ? purity.pct : null,
      purityYieldMult: purity ? purity.yieldMult : null,
      bulky: !stores && cap === CARGO_SLOTS.stackBulky,
      sealed: tab === 'cargo' && reservedCargoQty(state, s.commodityId) > 0,
      illegal: !!(def && def.legality && def.legality !== 'legal'),
      over: i >= bound,
    });
  }
  return {
    tab, slots, slotCount: bound,
    used: Math.min(list.length, bound),
    overCapacity: list.length > bound,
    droppable: tab === 'cargo',
  };
}

const CSS = `
.sf-bag { position:absolute; z-index:40; top:calc(92px + var(--sf-safe-inset-top, 0px)); right:calc(20px + var(--sf-safe-inset-right, 0px));
  width:min(322px, 92vw); min-height:220px;
  /* Ends above the minimap at every size (the minimap grows with the viewport). */
  max-height:calc(100% - 92px - 262px - max(0px, (100vh - 720px) * .1) - var(--sf-safe-inset-top, 0px)); display:none; flex-direction:column; gap:8px; padding:10px 12px 12px;
  color:#eef4f4; font:500 13px/1.25 var(--visor-font, var(--dp-face-read, sans-serif));
  background:linear-gradient(160deg, rgb(13 27 36 / .95), rgb(8 18 25 / .92)); border:1px solid rgb(188 222 234 / .32);
  border-top:2px solid #e8d3a4; box-shadow:0 14px 34px rgb(0 0 0 / .45); pointer-events:auto; user-select:none; }
.sf-bag, .sf-bag button { text-transform:none; letter-spacing:.01em; }
.sf-bag__gridwrap { flex:1 1 auto; min-height:118px; }
.sf-bag.is-open { display:flex; }
/* The passive flight HUD disables hits on its direct children. Only the open bag is interactive. */
#hud > .sf-bag.is-open { pointer-events:auto; }
.sf-bag__head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.sf-bag__title { font-weight:700; font-size:13px; letter-spacing:.1em; text-transform:uppercase; color:#fff1cf; }
.sf-bag__close { min-height:28px; padding:2px 9px; border:1px solid rgb(188 222 234 / .4); background:rgb(16 34 46 / .7);
  color:#dfeaee; font:600 12px/1 inherit; cursor:pointer; }
.sf-bag__close kbd { margin-left:6px; font:700 12px/1 inherit; color:#15202b; background:#faf0d0; padding:1px 4px; border-radius:2px; }
.sf-bag__tabs { display:flex; gap:4px; }
.sf-bag__tab { flex:1 1 0; min-height:34px; border:1px solid rgb(188 222 234 / .26); background:rgb(12 26 36 / .6);
  color:#b9cbd2; font:600 13px/1 inherit; cursor:pointer; }
.sf-bag__tab[aria-selected="true"] { color:#15202b; background:#e8d3a4; border-color:#e8d3a4; }
.sf-bag__meta { font-size:12px; color:#b9cbd2; display:flex; flex-wrap:wrap; gap:2px 10px; }
.sf-bag__meta b { color:#fff1cf; font-weight:700; }
.sf-bag__meta .is-over { color:#ff8a70; }
.sf-bag__gridwrap { overflow-y:auto; overflow-x:hidden; min-height:0; flex:1 1 auto; padding:2px; scrollbar-width:thin; }
.sf-bag__grid { display:grid; grid-template-columns:repeat(${COLS}, 1fr); gap:6px; }
.sf-bag__slot { position:relative; aspect-ratio:1; min-width:44px; max-height:56px; padding:0; display:grid; place-items:center;
  border:1px solid rgb(188 222 234 / .22); background:rgb(6 14 20 / .66); color:inherit; cursor:pointer;
  transition:transform .12s ease, box-shadow .12s ease, border-color .12s ease; }
.sf-bag__slot.is-empty { background:repeating-linear-gradient(135deg, rgb(188 222 234 / .05) 0 4px, transparent 4px 8px), rgb(6 14 20 / .5); cursor:default; }
.sf-bag__slot.is-over { border-color:rgb(255 138 112 / .7); }
.sf-bag__slot:focus-visible { outline:2px solid #ecf07e; outline-offset:1px; }
.sf-bag__slot:not(.is-empty):hover { border-color:rgb(232 211 164 / .8); }
.sf-bag__slot.is-picked { transform:scale(1.06); border-color:#ecf07e; box-shadow:0 6px 14px rgb(0 0 0 / .5), 0 0 0 1px #ecf07e; z-index:1; }
.sf-bag__slot.is-target { border-color:#ecf07e; background:rgb(236 240 126 / .12); }
.sf-bag__slot .sf-thumb { pointer-events:none; }
.sf-bag__count { position:absolute; right:3px; bottom:2px; font:700 12px/1 inherit; color:#fff; text-shadow:0 1px 2px #000, 0 0 3px #000; font-variant-numeric:tabular-nums; }
.sf-bag__count.is-tick { animation:sf-bag-tick .3s ease-out 1; }
@keyframes sf-bag-tick { 0% { transform:scale(1.35); color:#ecf07e; } 100% { transform:scale(1); } }
.sf-bag__fill { position:absolute; left:3px; right:3px; bottom:0; height:2px; background:rgb(188 222 234 / .18); }
.sf-bag__fill i { display:block; height:100%; background:#e8d3a4; transform-origin:left center; }
.sf-bag__mark { position:absolute; top:2px; left:3px; font:700 12px/1 inherit; padding:0 2px; border-radius:2px; }
.sf-bag__mark--bulky { color:#cfe3ea; background:rgb(16 34 46 / .85); }
.sf-bag__mark--sealed { color:#15202b; background:#e8d3a4; }
.sf-bag__mark--illegal { color:#15202b; background:#ff8a70; left:auto; right:3px; }
.sf-bag__purity { position:absolute; left:3px; bottom:16px; z-index:5; font:700 12px/1.15 var(--visor-font, var(--dp-face-read, sans-serif)); padding:1px 3px; border-radius:2px; white-space:nowrap; pointer-events:none; }
.sf-bag__purity-line { display:block; }
.sf-bag__purity--pure { color:#e8d3a4; background:rgb(16 34 46 / .88); }
.sf-bag__purity--mixed { color:#cfe3ea; background:rgb(16 34 46 / .85); }
.sf-bag__card { position:absolute; right:calc(100% + 8px); top:118px; width:228px; box-shadow:0 10px 24px rgb(0 0 0 / .45); background:rgb(8 18 25 / .94) !important; min-height:0; padding:7px 9px; border:1px solid rgb(188 222 234 / .2); background:rgb(6 14 20 / .6); font-size:12px; color:#c9d8de; }
.sf-bag__card[hidden] { display:none; }
.sf-bag__card b { display:block; color:#fff1cf; font-size:13px; margin-bottom:2px; }
.sf-bag__actions { display:flex; gap:6px; }
.sf-bag__actions[hidden] { display:none; }
.sf-bag__act { flex:1 1 0; min-height:32px; border:1px solid rgb(188 222 234 / .4); background:rgb(16 34 46 / .75);
  color:#e9f1f3; font:600 13px/1 inherit; cursor:pointer; }
.sf-bag__act:disabled { opacity:.4; cursor:default; }
.sf-bag__act[hidden] { display:none; }
.sf-bag__act--drop { border-color:rgb(255 138 112 / .6); color:#ffd2c6; }
.sf-bag__act:not(:disabled):is(:hover, :focus-visible) { border-color:#ecf07e; color:#fff; }
.sf-bag__hint { font-size:12px; color:#8ea5ae; }
.sf-bag__hint[hidden] { display:none; }
.sf-bag-ghost { position:fixed; left:0; top:0; z-index:60; pointer-events:none; display:flex; align-items:center; gap:8px;
  padding:4px 10px 4px 4px; background:rgb(8 18 25 / .92); border:1px solid #ecf07e; color:#fff1cf;
  font:600 13px/1 var(--visor-font, sans-serif); box-shadow:0 10px 24px rgb(0 0 0 / .55); will-change:transform; }
.sf-bag-ghost[hidden] { display:none; }
.sf-bag-ghost__word { white-space:nowrap; }
.sf-bag-ghost.is-out { border-color:#ff8a70; }
.sf-bag-ghost.is-dropping { transition:transform .18s ease-in, opacity .18s ease-in; opacity:0; }
html[data-sf-mobile-flight="1"] .sf-bag__card { position:static; width:auto; }
html[data-sf-mobile-flight="1"] .sf-bag { top:calc(60px + var(--sf-safe-inset-top, 0px)); right:10px; width:min(300px, 86vw); max-height:calc(100% - 190px); }
/* A short screen (a phone on its side) has no room between the edges and the minimap: while it is open
   the bag takes the height, so the stacks are what you see. */
@media (max-height:560px) {
  html .sf-bag, html[data-sf-mobile-flight="1"] .sf-bag { top:calc(12px + var(--sf-safe-inset-top, 0px));
    max-height:calc(100% - 24px - var(--sf-safe-inset-top, 0px) - var(--sf-safe-inset-bottom, 0px)); }
}
 html.sf-reduce-motion .sf-bag__slot, html.sf-reduce-motion .sf-bag-ghost.is-dropping { transition:none; } html.sf-reduce-motion .sf-bag__count.is-tick { animation:none; } 

/* Shared arcade-industrial popup family: top-lit dark-iron plate, 6px precision corners, amber crown,
   grounded shadow (no glow blobs, no blur), legible disabled states and crisp count chips over art. */
body .sf-bag {
  background:linear-gradient(180deg, #1d2026 0%, #14161b 55%, #101216 100%);
  border:1px solid rgb(242 240 234 / .16); border-top:3px solid #f2b950; border-radius:2px;
  box-shadow:inset 0 1px 0 rgb(255 255 255 / .08), 0 18px 42px rgb(0 0 0 / .62), 0 3px 10px rgb(0 0 0 / .42);
  clip-path:none; color:#f4f2ec; padding:12px 13px 13px; gap:9px;
}
body .sf-bag__title { display:inline-flex; align-items:center; gap:7px; text-transform:none; letter-spacing:0; font-size:14px; font-weight:700; color:#f4f2ec; }
body .sf-bag__title kbd { display:inline-grid; place-items:center; min-width:20px; padding:2px 5px; font-size:12px; font-weight:700; line-height:1; }
body .sf-bag__close { display:inline-flex; align-items:center; background:#1c1f26; border:1px solid rgb(242 240 234 / .16); border-radius:2px; color:#f4f2ec; padding:3px 9px; }
body .sf-bag__close:is(:hover, :focus-visible) { background:#272b34; border-color:rgb(242 240 234 / .3); }
body .sf-bag__close kbd { background:#0c0e12; color:rgb(242 240 234 / .78); border-radius:4px; box-shadow:inset 0 -1px 0 rgb(0 0 0 / .55); }
.sf-bag__grid.is-list { grid-template-columns:minmax(0,1fr); }
.sf-bag__grid.is-list .sf-bag__slot { display:grid; grid-template-columns:40px minmax(0,1fr) auto; gap:8px; align-items:center; justify-items:start; min-height:52px; max-height:none; aspect-ratio:auto; padding:5px 10px 5px 6px; text-align:left; }
.sf-bag__grid.is-list .sf-bag__slot.is-picked { transform:none; }
.sf-bag__grid.is-list .sf-bag__name { font-size:13px; line-height:1.2; letter-spacing:0; overflow-wrap:anywhere; }
.sf-bag__grid.is-list .sf-bag__count { position:static; justify-self:end; color:#ffda8e; font-variant-numeric:tabular-nums; }
.sf-bag__grid.is-list .sf-bag__mark { left:1px; right:auto; }
body .sf-bag__tab { min-width:0; padding:3px 1px; font:600 12px/1.1 var(--visor-font, sans-serif); letter-spacing:0; background:#1a1d23; border:1px solid rgb(242 240 234 / .14); border-radius:2px; color:rgb(242 240 234 / .78); }
body .sf-bag__tab:hover { background:#242830; color:#f4f2ec; }
body .sf-bag__tab[aria-selected="true"] { background:rgb(242 185 80 / .16); border-color:#f2b950; color:#ffd98c; }
body .sf-bag__meta { color:rgb(242 240 234 / .68); font-size:12px; padding-bottom:2px; border-bottom:1px solid rgb(255 255 255 / .08); }
body .sf-bag__meta b { color:#f4f2ec; font-variant-numeric:tabular-nums; }
body .sf-bag__slot { background:#0c0e12; border:1px solid rgb(242 240 234 / .12); border-radius:2px; }
body .sf-bag__slot.is-empty { background:#0b0d10; border-color:rgb(255 255 255 / .08); }
body .sf-bag__slot:not(.is-empty):hover { border-color:rgb(242 185 80 / .72); background:#14171e; }
body .sf-bag__slot.is-picked { border-color:#f2b950; box-shadow:0 0 0 1px #f2b950; background:#171a22; }
body .sf-bag__slot.is-target { border-color:#f2b950; background:rgb(242 185 80 / .16); }
body .sf-bag__slot:focus-visible { outline:2px solid #f2b950; outline-offset:1px; }
body .sf-bag__count { right:3px; bottom:3px; padding:1px 4px; border-radius:3px; background:rgb(10 12 16 / .86);
  border:1px solid rgb(255 255 255 / .14); color:#f6f4ee; text-shadow:none; line-height:1.05; }
body .sf-bag__fill { left:4px; right:4px; bottom:1px; height:2px; background:rgb(255 255 255 / .12); }
body .sf-bag__fill i { background:#f2b950; }
body .sf-bag__card {
  background:linear-gradient(180deg, #1d2026 0%, #14161b 100%) !important;
  border:1px solid rgb(242 240 234 / .18); border-left:3px solid #f2b950; border-radius:2px;
  box-shadow:0 14px 32px rgb(0 0 0 / .62); color:rgb(242 240 234 / .84); padding:9px 11px; line-height:1.4;
}
body .sf-bag__card b { color:#f6f4ee; margin-bottom:4px; }
body .sf-bag__act { background:#1c1f26; border:1px solid rgb(242 240 234 / .16); border-radius:2px; color:#f4f2ec; }
body .sf-bag__act:disabled { opacity:1; color:rgb(242 240 234 / .5); border-color:rgb(255 255 255 / .11); background:#13151a; cursor:not-allowed; }
body .sf-bag__act--drop:not(:disabled) { border-color:rgb(255 98 74 / .62); color:#ff9c8a; background:rgb(255 80 56 / .1); }
body .sf-bag__act:not(:disabled):is(:hover, :focus-visible) { background:#272b34; border-color:rgb(242 240 234 / .32); color:#f6f4ee; }
body .sf-bag__act--drop:not(:disabled):is(:hover, :focus-visible) { background:#ff5e48; border-color:#ff5e48; color:#121010; }
body .sf-bag__hint { color:rgb(242 240 234 / .68); line-height:1.35; }
body .sf-bag-ghost { background:#161920; border:1px solid #f2b950; border-radius:2px; color:#f4f2ec; box-shadow:0 12px 28px rgb(0 0 0 / .58); }
body .sf-bag-ghost.is-out { border-color:#ff624a; }
body .sf-bag kbd { box-shadow:inset 0 -1px 0 rgb(0 0 0 / .55); text-shadow:none; text-transform:none; letter-spacing:0;
  border:1px solid rgb(242 240 234 / .18); background:#0c0e12; color:rgb(242 240 234 / .78); border-radius:4px; }
`;

function el(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * Mount the bag into the flight HUD.
 * @param {{ root: HTMLElement, state: object, bus: object, ctx?: object, confirm?: Function }} opts
 */
export function createCargoBag({ root, state, bus, ctx = null, confirm: ask = confirm }) {
  const doc = root.ownerDocument || document;
  ensureStyle(doc, STYLE_ID, CSS);
  try { injectItemThumbnailStyles(doc); } catch { /* thumbnails fall back to text */ }

  const panel = el(doc, 'div', 'sf-bag');
  panel.id = 'sf-bag';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Bag');
  const head = el(doc, 'div', 'sf-bag__head');
  const title = el(doc, 'span', 'sf-bag__title', 'Bag');
  const closeBtn = el(doc, 'button', 'sf-bag__close', 'Close');
  closeBtn.type = 'button';
  const closeKey = el(doc, 'kbd', null, 'Esc');
  closeBtn.appendChild(closeKey);
  head.append(title, closeBtn);
  const tabs = el(doc, 'div', 'sf-bag__tabs');
  tabs.setAttribute('role', 'tablist');
  const tabBtns = new Map();
  for (const t of BAG_TABS) {
    const b = el(doc, 'button', 'sf-bag__tab', t.label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.dataset.tab = t.id;
    b.addEventListener('click', () => setTab(t.id));
    tabs.appendChild(b);
    tabBtns.set(t.id, b);
  }
  const meta = el(doc, 'div', 'sf-bag__meta');
  const gridWrap = el(doc, 'div', 'sf-bag__gridwrap');
  const grid = el(doc, 'div', 'sf-bag__grid');
  grid.setAttribute('role', 'grid');
  gridWrap.appendChild(grid);
  const card = el(doc, 'div', 'sf-bag__card');
  card.setAttribute('aria-live', 'polite');
  const actions = el(doc, 'div', 'sf-bag__actions');
  const mkAct = (label, cls, fn) => { const b = el(doc, 'button', `sf-bag__act ${cls || ''}`.trim(), label); b.type = 'button'; b.addEventListener('click', fn); actions.appendChild(b); return b; };
  const dropBtn = mkAct('Drop', 'sf-bag__act--drop', () => dropPicked(false));
  const splitBtn = mkAct('Split', '', () => splitPicked());
  const sortBtn = mkAct('Sort', '', () => { bus.emit('cargo:sortBag', {}); clearPick(); });
  // A fuel cell is used from the bag: crack one into the tank.
  const crackBtn = mkAct('Crack cell', 'sf-bag__act--crack', () => {
    const plan = planFuelCrack(state);
    if (!plan || plan.mode === 'refuse') return;
    bus.emit('audio:cue', { id: 'ui_click' });
    bus.emit('fuel:crackCell', {});
    clearPick();
  });
  crackBtn.hidden = true;
  const hint = el(doc, 'div', 'sf-bag__hint', 'Drag a stack out of the bag to drop it in space.');
  panel.append(head, tabs, meta, gridWrap, card, actions, hint);
  root.appendChild(panel);

  const ghost = el(doc, 'div', 'sf-bag-ghost');
  ghost.hidden = true;
  const ghostThumb = el(doc, 'span');
  const ghostWord = el(doc, 'span', 'sf-bag-ghost__word');
  ghost.append(ghostThumb, ghostWord);
  (doc.body || root).appendChild(ghost);

  let open = false;
  let tab = 'cargo';
  let model = null;
  let picked = -1;
  const slotEls = [];
  const slotSig = [];

  function slotEl(i) {
    let b = slotEls[i];
    if (b) return b;
    b = el(doc, 'button', 'sf-bag__slot is-empty');
    b.type = 'button';
    b.dataset.slot = String(i);
    b.setAttribute('role', 'gridcell');
    // Blur after a pointer click (detail > 0) so Space/Enter in flight never re-fires a slot;
    // keyboard and pad activation (detail 0) keep focus so they keep their place.
    b.addEventListener('click', (ev) => { onSlotActivate(i); if (ev && ev.detail > 0) { try { b.blur(); } catch { /* fine */ } } });
    b.addEventListener('pointerdown', (ev) => onPointerDown(ev, i));
    b.addEventListener('focus', () => showCard(i));
    b.addEventListener('mouseenter', () => showCard(i));
    b.addEventListener('keydown', (ev) => onSlotKey(ev, i));
    slotEls[i] = b;
    return b;
  }

  function render() {
    if (!open) return;
    model = bagModel(state, tab);
    grid.classList.toggle('is-list', tab === 'stores' || tab === 'gear');
    for (const [id, b] of tabBtns) b.setAttribute('aria-selected', String(id === tab));
    // Header: slots used of total, value at the market in reach, mass.
    if (tab === 'cargo') {
      const worth = (() => { try { return calculateHoldWorth(state, ctx || { state }); } catch { return null; } })();
      const mass = Number(state.player && state.player.cargo && state.player.cargo.usedMass) || 0;
      meta.innerHTML = '';
      const used = el(doc, 'span'); used.append(el(doc, 'span', null, 'Slots '), el(doc, 'b', model.overCapacity ? 'is-over' : '', `${model.slots.filter(Boolean).length} / ${model.slotCount}`));
      const val = el(doc, 'span'); val.append(el(doc, 'span', null, 'Worth '), el(doc, 'b', '', worth ? `≈ ${formatCount(worth.totalWorth, state)} cr` : '—'));
      const m = el(doc, 'span'); m.append(el(doc, 'span', null, 'Mass '), el(doc, 'b', '', `${mass >= 10 ? Math.round(mass) : mass.toFixed(1)} t`));
      meta.append(used, val, m);
      if (model.overCapacity) meta.appendChild(el(doc, 'span', 'is-over', 'Over capacity: drop a stack'));
    } else if (tab === 'gear') {
      meta.textContent = `${counted(model.used, 'spare part')} · Swap owned gear in the Shipyard`;
    } else if (tab === 'stores') {
      meta.textContent = model.used ? 'Supplies and effects · No cargo space used' : 'No supplies or personal effects aboard';
    } else {
      meta.textContent = model.empty ? 'No salvage bay on this hull' : `Salvage bay · ${model.slots.filter(Boolean).length} / ${model.slotCount} slots · cash in at any station`;
    }
    const n = model.slots.length;
    for (let i = 0; i < n; i++) {
      const b = slotEl(i);
      if (b.parentNode !== grid) grid.appendChild(b);
      paintSlot(b, i, model.slots[i]);
    }
    for (let i = n; i < slotEls.length; i++) if (slotEls[i] && slotEls[i].parentNode) { slotEls[i].remove(); slotSig[i] = ''; }
    if (picked >= n || (picked >= 0 && !model.slots[picked])) picked = -1;
    syncPicked();
  }

  function paintSlot(b, i, s) {
    const sig = s ? `${tab}|${s.kind}|${s.commodityId || s.defId}|${s.qty}|${s.cap}|${s.sealed}|${s.illegal}|${s.over}|${s.purityTag || ''}` : 'empty';
    if (slotSig[i] === sig) return;
    const prevQty = slotSig[i] && slotSig[i] !== 'empty' ? Number(slotSig[i].split('|')[2]) : null;
    slotSig[i] = sig;
    b.textContent = '';
    b.classList.toggle('is-empty', !s);
    b.classList.toggle('is-over', !!(s && s.over));
    if (!s) {
      b.dataset.id = '';
      b.setAttribute('aria-label', `Empty slot ${i + 1}`);
      b.tabIndex = -1;
      return;
    }
    b.tabIndex = 0;
    b.dataset.id = s.commodityId || s.defId || '';
    const def = s.kind === 'commodity' ? CMDTY.get(s.commodityId) : null;
    const thumbInput = s.kind === 'module'
      ? { id: s.defId, kind: 'module' }
      : { id: s.commodityId, kind: 'commodity', category: def && def.category, legality: def && def.legality };
    try { b.insertAdjacentHTML('beforeend', itemThumbHtml(thumbInput, { size: 'md', showPips: false })); }
    catch { b.appendChild(el(doc, 'span', null, s.name.slice(0, 3))); }
    const list = tab === 'stores' || tab === 'gear';
    if (list) b.appendChild(el(doc, 'span', 'sf-bag__name', s.name));
    if (s.cap > 1) {
      const qty = list && Number.isFinite(s.cap) ? `${s.qty}/${s.cap}` : String(s.qty);
      const count = el(doc, 'span', 'sf-bag__count', qty);
      if (prevQty != null && prevQty !== s.qty) count.classList.add('is-tick');
      b.appendChild(count);
      if (Number.isFinite(s.cap) && s.qty < s.cap) {
        const fill = el(doc, 'span', 'sf-bag__fill');
        const bar = el(doc, 'i');
        bar.style.transform = `scaleX(${Math.max(0.04, s.qty / s.cap).toFixed(3)})`;
        fill.appendChild(bar);
        b.appendChild(fill);
      }
    }
    if (s.sealed) b.appendChild(el(doc, 'span', 'sf-bag__mark sf-bag__mark--sealed', 'Sealed'));
    else if (s.bulky) b.appendChild(el(doc, 'span', 'sf-bag__mark sf-bag__mark--bulky', 'Bulky'));
    if (s.illegal) b.appendChild(el(doc, 'span', 'sf-bag__mark sf-bag__mark--illegal', '!'));
    if (s.purityTag) {
      const pure = s.purityTag.startsWith('Pure');
      // Two stacked lines ("Pure" over "100%"): the full wording at the 12px
      // floor fits inside one slot (~54px) where a single line would clip.
      const tagEl = el(doc, 'span', `sf-bag__purity ${pure ? 'sf-bag__purity--pure' : 'sf-bag__purity--mixed'}`);
      const [word, pct] = String(s.purityTag).split(' ');
      tagEl.appendChild(el(doc, 'span', 'sf-bag__purity-line', word || s.purityTag));
      if (pct) tagEl.appendChild(el(doc, 'span', 'sf-bag__purity-line', pct));
      b.appendChild(tagEl);
    }
    const marks = [s.sealed && 'sealed for a contract', s.bulky && 'bulky', s.illegal && 'illegal here', s.over && 'over capacity', s.purityTag].filter(Boolean).join(', ');
    const amount = !Number.isFinite(s.cap) ? `, ${s.qty}` : s.cap > 1 ? `, ${s.qty} of ${s.cap}` : '';
    b.setAttribute('aria-label', `${s.name}${amount}${marks ? `, ${marks}` : ''}`);
  }

  function showCard(i) {
    const s = model && model.slots[i];
    if (!s) { if (picked < 0) { card.hidden = true; hint.hidden = false; } return; }
    card.hidden = false;
    hint.hidden = true;
    card.textContent = '';
    card.appendChild(el(doc, 'b', null, s.kind === 'module' ? s.name : `${s.name} · ${s.qty}`));
    if (s.kind === 'module') {
      card.appendChild(el(doc, 'div', null, 'Unfitted part. Fit it in the Shipyard at a station.'));
      return;
    }
    if (model.tab === 'stores') {
      const rack = s.commodityId === 'cmdty_munitions' ? 'Magazine' : 'Impulse rack';
      card.appendChild(el(doc, 'div', null, Number.isFinite(s.cap)
        ? `${rack} · ${s.qty} / ${s.cap} · Separate from cargo`
        : 'Travels with you when you change ships.'));
    } else if (model.tab === 'salvage') {
      // The bay is never sold at market: docking cashes it in at the scrap rate (cargo.js
      // cashInSalvage), so the card quotes the dock's own number, not a market ask.
      const stack = salvageScrapValue(state, s.commodityId, s.qty);
      if (stack > 0) {
        const each = salvageScrapValue(state, s.commodityId, 1);
        card.appendChild(el(doc, 'div', null, `Dock pays ${formatCount(each, state)} cr each · ${formatCount(stack, state)} cr for this stack (scrap rate, paid when you dock)`));
      } else {
        card.appendChild(el(doc, 'div', null, 'The dock will not buy this: it stays in the bay.'));
      }
    } else {
      let each = 0;
      try { const q = resolveCargoSellPrice(state, ctx || { state }, s.commodityId); each = q && !q.unsellable ? q.unitSell : 0; } catch { each = 0; }
      card.appendChild(el(doc, 'div', null, each > 0
        ? `${formatCount(each, state)} cr each · ${formatCount(each * s.qty, state)} cr for this stack`
        : 'No buyer in reach for this'));
      const lots = state.player && state.player.tradeLots && state.player.tradeLots[s.commodityId];
      let origin = 'Mined or found';
      if (Array.isArray(lots) && lots.length) {
        let c = 0; let q = 0;
        for (const lot of lots) { c += (lot.qty || 0) * (lot.unit || 0); q += lot.qty || 0; }
        if (q > 0) origin = `Bought for about ${formatCount(Math.round(c / q), state)} cr each`;
      }
      card.appendChild(el(doc, 'div', null, origin));
      if (s.purityTag) {
        const mult = s.purityYieldMult != null ? ` · refinery yield ×${Number(s.purityYieldMult).toFixed(2)}` : '';
        card.appendChild(el(doc, 'div', null, `${s.purityTag} ore${mult}`));
      }
      let best = null;
      try { best = bestKnownSellFor(state, s.commodityId); } catch { best = null; }
      const where = best && best.stationName && !/_/.test(best.stationName) ? best.stationName : 'a station you visited';
      if (best && best.sell > 0) card.appendChild(el(doc, 'div', null, `Best price you know: ${where} · ${formatCount(best.sell, state)} cr`));
    }
    if (s.sealed) card.appendChild(el(doc, 'div', null, 'Sealed for a contract: dropping it fails the job.'));
    else if (s.illegal) card.appendChild(el(doc, 'div', null, 'Illegal in lawful space.'));
  }

  function syncPicked() {
    for (let i = 0; i < slotEls.length; i++) {
      const b = slotEls[i];
      if (!b) continue;
      b.classList.toggle('is-picked', i === picked);
      // Lit as a target: a stack of the same goods it can merge into (any other slot is a plain move).
      const held = picked >= 0 && model ? model.slots[picked] : null;
      const there = model ? model.slots[i] : null;
      b.classList.toggle('is-target', !!(held && there && i !== picked && there.commodityId === held.commodityId && there.qty < there.cap));
    }
    const s = picked >= 0 && model ? model.slots[picked] : null;
    const droppable = !!(s && model.droppable);
    dropBtn.disabled = !droppable;
    splitBtn.disabled = !(droppable && s.qty > 1 && model.slots.filter(Boolean).length < model.slotCount);
    sortBtn.disabled = !(model && model.droppable && model.slots.some(Boolean));
    // Gear and salvage stay aboard until a station: their tabs carry no drop/split/sort row.
    actions.hidden = !(model && model.droppable);
    const isCell = !!(s && s.commodityId === FUEL_CELL_ID);
    crackBtn.hidden = !isCell;
    if (isCell) {
      const plan = planFuelCrack(state);
      crackBtn.disabled = !plan || plan.mode === 'refuse';
      crackBtn.title = crackBtn.disabled ? ((plan && plan.reason) || 'Cannot crack a fuel cell') : `Crack one cell into the tank (${FUEL_CELL_SIP})`;
    }
    if (s) showCard(picked);
    hint.hidden = !card.hidden && !!s;
    hint.textContent = tab === 'stores' ? 'These stay with you when you change ships.' : s
      ? (droppable ? 'Pick another slot to move it there, or Drop to set it outside.' : 'This item stays aboard.')
      : (model && model.droppable ? 'Drag a stack out of the bag to drop it in space. Shift-drag drops half.' : 'Open Cargo to move or drop stacks.');
  }

  function clearPick() { picked = -1; syncPicked(); }

  function placePicked(to) {
    const from = picked;
    const a = model.slots[from];
    const b = model.slots[to];
    picked = -1;
    if (!a || from === to || !model.droppable) { syncPicked(); return; }
    if (b && b.commodityId === a.commodityId) bus.emit('cargo:mergeStacks', { from, to });
    else bus.emit('cargo:moveStack', { from, to: b ? to : Math.min(to, model.slots.filter(Boolean).length - 1) });
    syncPicked();
  }

  function onSlotActivate(i) {
    if (suppressClick) { suppressClick = false; return; }
    const s = model && model.slots[i];
    if (picked >= 0) { if (i === picked) clearPick(); else placePicked(i); return; }
    if (!s) return;
    picked = i;
    syncPicked();
  }

  // A player drop arms the toast for its own cargo:jettisoned (auto-spills and bribes also emit it).
  let awaiting = null;
  let pendingSealed = false;

  function dropStack(i, half) {
    const s = model && model.slots[i];
    if (!s || !model.droppable) return false;
    const locked = state && state.story && state.story.persistentCargo;
    if (Array.isArray(locked) && locked.includes(s.commodityId)) {
      bus.emit('toast', { text: 'Personal effects stay aboard', kind: 'info', ttl: 2 });
      return false;
    }
    const qty = half ? Math.max(1, Math.floor(s.qty / 2)) : s.qty;
    // The one jettison path: the sim command. The owner refuses a dump into sealed freight and
    // hands back its numbers (cargo:jettisonSealed, answered below). No "are you sure" for an
    // ordinary drop: it sets a crate beside the ship that can be picked up again.
    awaiting = { commodityId: s.commodityId, until: performance.now() + 2000 };
    bus.emit('cargo:jettisonStack', { slotIndex: i, qty });
    return true;
  }

  function dropPicked(half) {
    if (picked < 0) return;
    const i = picked;
    picked = -1;
    dropStack(i, half);
    syncPicked();
  }

  function splitPicked() {
    if (picked < 0) return;
    bus.emit('cargo:splitStack', { slotIndex: picked });
    clearPick();
  }

  // --- keyboard -------------------------------------------------------------------------------
  function onSlotKey(ev, i) {
    const n = model ? model.slots.length : 0;
    const stride = tab === 'stores' || tab === 'gear' ? 1 : COLS;
    let to = -1;
    if (ev.key === 'ArrowRight') to = Math.min(n - 1, i + 1);
    else if (ev.key === 'ArrowLeft') to = Math.max(0, i - 1);
    else if (ev.key === 'ArrowDown') to = Math.min(n - 1, i + stride);
    else if (ev.key === 'ArrowUp') to = Math.max(0, i - stride);
    else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault(); ev.stopPropagation();
      if (picked >= 0) dropPicked(false); else dropStack(i, ev.shiftKey);
      return;
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
    const target = slotEls[to];
    if (target) { if (target.tabIndex < 0) target.tabIndex = -1; target.focus({ preventScroll: false }); showCard(to); }
  }

  // --- drag out to drop -------------------------------------------------------------------------
  let drag = null;
  let suppressClick = false;
  function onPointerDown(ev, i) {
    if (ev.button !== 0 || !model || !model.slots[i] || !model.droppable) return;
    drag = { i, x0: ev.clientX, y0: ev.clientY, half: !!ev.shiftKey, live: false, pointerId: ev.pointerId };
    doc.addEventListener('pointermove', onPointerMove, true);
    doc.addEventListener('pointerup', onPointerUp, true);
    doc.addEventListener('pointercancel', onPointerCancel, true);
  }
  function insidePanel(x, y) {
    const r = panelRect || (panelRect = panel.getBoundingClientRect());
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  let panelRect = null;
  function slotAtPoint(x, y) {
    const hit = doc.elementFromPoint ? doc.elementFromPoint(x, y) : null;
    const slot = hit && hit.closest ? hit.closest('.sf-bag__slot') : null;
    return slot && panel.contains(slot) ? Number(slot.dataset.slot) : -1;
  }
  function onPointerMove(ev) {
    if (!drag) return;
    const dx = ev.clientX - drag.x0;
    const dy = ev.clientY - drag.y0;
    if (!drag.live) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      drag.live = true;
      panelRect = panel.getBoundingClientRect(); // once per gesture: the panel does not move mid-drag
      picked = drag.i;
      syncPicked();
      const s = model.slots[drag.i];
      ghostThumb.innerHTML = itemThumbHtml({ id: s.commodityId, kind: 'commodity' }, { size: 'sm', showPips: false });
      ghost.hidden = false;
      ghost.classList.remove('is-dropping');
    }
    const out = !insidePanel(ev.clientX, ev.clientY);
    const s = model.slots[drag.i];
    const qty = drag.half ? Math.max(1, Math.floor(s.qty / 2)) : s.qty;
    const word = out ? `Drop in space · ${qty} ${s.name}` : `${s.name} · ${s.qty}`;
    if (ghostWord.textContent !== word) ghostWord.textContent = word;
    ghost.classList.toggle('is-out', out);
    ghost.style.transform = `translate3d(${Math.round(ev.clientX + 14)}px,${Math.round(ev.clientY + 10)}px,0)`;
    ev.preventDefault();
  }
  function endDrag() {
    doc.removeEventListener('pointermove', onPointerMove, true);
    doc.removeEventListener('pointerup', onPointerUp, true);
    doc.removeEventListener('pointercancel', onPointerCancel, true);
  }
  function onPointerUp(ev) {
    const d = drag;
    drag = null;
    endDrag();
    if (!d || !d.live) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    const out = !insidePanel(ev.clientX, ev.clientY);
    if (out) {
      picked = -1;
      dropStack(d.i, d.half);
      // The crate leaves with a short slide away from the panel.
      ghost.classList.add('is-dropping');
      ghost.style.transform = `translate3d(${Math.round(ev.clientX - 40)}px,${Math.round(ev.clientY + 26)}px,0)`;
      setTimeout(() => { ghost.hidden = true; ghost.classList.remove('is-dropping'); }, 200);
    } else {
      ghost.hidden = true;
      const to = slotAtPoint(ev.clientX, ev.clientY);
      if (to >= 0 && to !== d.i) { picked = d.i; placePicked(to); return; }
      picked = -1;
    }
    syncPicked();
  }
  function onPointerCancel() { drag = null; endDrag(); ghost.hidden = true; clearPick(); }

  // --- open / close ---------------------------------------------------------------------------
  let opener = null;
  function setTab(id) {
    if (!BAG_TABS.some((t) => t.id === id)) return;
    tab = id;
    picked = -1;
    for (let i = 0; i < slotSig.length; i++) slotSig[i] = '';
    render();
  }
  function setOpen(next) {
    if (next === open) return;
    open = next;
    if (state.ui) state.ui.cargoPanelOpen = open;
    panel.classList.toggle('is-open', open);
    panelRect = null;
    if (open) {
      opener = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
      closeKey.textContent = 'Esc';
      const bagKey = promptLabel('cargo').replace(/^\[\s*|\s*\]$/g, '');
      title.textContent = '';
      title.append('Bag', el(doc, 'kbd', null, bagKey));
      render();
      // No focus is taken on open: flight keys (Space, Enter) stay with the ship. Tab, arrows
      // after a click, or the pad's d-pad move into the grid.
      // Opening shows the grid; a stack's card appears when the pilot points at or picks one.
      card.hidden = true; hint.hidden = false;
    } else {
      picked = -1;
      ghost.hidden = true;
      if (opener && opener.isConnected) { try { opener.focus({ preventScroll: true }); } catch { /* fine */ } }
      opener = null;
    }
    bus.emit('audio:cue', { id: open ? 'ui_open' : 'ui_back' });
  }
  closeBtn.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); setOpen(false); }
  });

  const offs = [];
  const listen = (name, fn) => { const off = bus && bus.on ? bus.on(name, fn) : null; if (typeof off === 'function') offs.push(off); };
  listen('cargo:changed', () => render());
  // The bay owns its own event: scooped loot lands in salvageBay and only says salvage:changed.
  listen('salvage:changed', () => render());
  listen('cargo:massSettled', () => render());
  listen('cargo:jettisoned', (p) => {
    if (!awaiting || !p || performance.now() > awaiting.until) { if (awaiting && performance.now() > awaiting.until) awaiting = null; return; }
    if (p.commodityId !== awaiting.commodityId || !(Number(p.amount) > 0)) return;
    awaiting = null;
    bus.emit('toast', { text: 'Jettisoned ' + p.amount + '× ' + bagItemName({ commodityId: p.commodityId }), kind: 'warn', ttl: 2 });
  });
  // Sealed freight: the owner refused the dump and sent its numbers; ask once, then send the
  // same command with the pilot's yes. The slot is re-read first: the pilot may have sorted or
  // merged while the dialog was up, and the command carries no commodity id.
  listen('cargo:jettisonSealed', (p) => {
    awaiting = null;
    if (!p || pendingSealed || !Number.isInteger(p.slotIndex) || p.slotIndex < 0) return;
    const reserved = Math.max(0, Number(p.reserved) || Math.floor(Number(p.requested) - Number(p.sellable)) || 0);
    const name = bagItemName({ commodityId: p.commodityId });
    pendingSealed = true;
    Promise.resolve(ask({
      title: 'Drop sealed freight?',
      body: `${p.requested} ${name}: ${reserved} of them are sealed for a contract. The contract will fail.`,
      confirmLabel: 'Drop it',
      danger: true,
    })).then((ok) => {
      pendingSealed = false;
      if (!ok) return;
      const slot = bagModel(state, 'cargo').slots[p.slotIndex];
      if (!slot || slot.commodityId !== p.commodityId) {
        bus.emit('toast', { text: 'The hold changed. Nothing was dropped.', kind: 'info', ttl: 2 });
        return;
      }
      awaiting = { commodityId: p.commodityId, until: performance.now() + 2000 };
      bus.emit('cargo:jettisonStack', { slotIndex: p.slotIndex, qty: p.requested, confirmSealed: true });
    }, () => { pendingSealed = false; });
  });
  if (typeof window !== 'undefined' && window.addEventListener) {
    const clearBagPanelRect = () => { panelRect = null; };
    offs.push(ownListener(window, 'resize', clearBagPanelRect));
  }

  return {
    el: panel,
    isOpen: () => open,
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggle: () => setOpen(!open),
    setTab,
    refresh: render,
    /** Bench/test hook: pick a slot as if clicked. */
    pick: (i) => { picked = i; syncPicked(); },
    destroy() { for (const off of offs) off(); endDrag(); panel.remove(); ghost.remove(); },
  };
}
