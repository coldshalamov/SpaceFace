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
import { equipmentIcon } from './orrery/equipmentGlyphs.js';
import { counted, formatCount } from './numberFormat.js';
import { promptText } from './bindings.js';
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
/* Keep the right-hand berth clear of the radar and the prompt-deck offset. */
.sf-bag {
  --brass:#ffbd44; --ink:#f8f3e5; --cold:#70deed; --line:#41515c; --muted:#bbc8ce;
  --bag-top:92px; --bag-bottom:calc(262px + max(0px, (100vh - 720px) * .1));
  --bag-edge:20px;
  position:absolute; z-index:40; display:none; flex-direction:column; gap:9px;
  top:calc(var(--bag-top) + var(--sf-safe-top, 0px)); right:calc(var(--bag-edge) + var(--sf-safe-right, 0px));
  width:min(352px, calc(100% - 2 * var(--bag-edge) - var(--sf-safe-left, 0px) - var(--sf-safe-right, 0px)));
  max-height:calc(100% - var(--bag-top) - var(--bag-bottom) - var(--sf-safe-top, 0px) - var(--sf-safe-bottom, 0px));
  padding:0 12px 12px; border:1px solid #586570; border-top:3px solid var(--brass);
  background:linear-gradient(165deg,#18232b 0%,#101820 42%,#0b1118 100%);
  box-shadow:inset 0 0 0 2px #0a1016,0 8px 24px #0009;
  color:var(--ink); font:550 14px/1.28 var(--dp-face-read,sans-serif); text-shadow:none;
  pointer-events:auto; user-select:none; text-transform:none; letter-spacing:0;
}
.sf-bag, .sf-bag * { box-sizing:border-box; }
.sf-bag.is-open { display:flex; }
#hud > .sf-bag.is-open { pointer-events:auto; }
.sf-bag [hidden], .sf-bag-ghost[hidden] { display:none !important; }
.sf-bag button {
  font:700 14px/1.15 var(--dp-face-read,sans-serif); text-transform:none; letter-spacing:0;
  cursor:pointer; background:#19242d; border:1px solid var(--line); border-radius:0;
  color:var(--ink); min-width:0; padding:3px 6px; touch-action:manipulation;
  transition:background-color .12s ease,border-color .12s ease,color .12s ease;
}
.sf-bag button:not(:disabled):where(:hover) { color:#fff; background-color:#243541; border-color:#95bfce; }
#hud .sf-bag button:focus-visible, .sf-bag.sf-bag button:focus-visible {
  outline:2px solid #fff6d9 !important; outline-offset:-3px !important; z-index:1;
  box-shadow:inset 0 0 0 6px #080b10 !important;
}
/* On the selected brass tab the thin light outline disappeared into the
   bevel. Leave two bright pixels between the key edge and the ink cursor. */
@layer base {
  .sf-bag .sf-bag__tab[aria-selected="true"]:focus-visible {
    outline:2px solid #14110a !important; outline-offset:-5px !important; box-shadow:none !important;
  }
}
.sf-bag kbd {
  display:inline-grid; place-items:center; min-width:21px; min-height:21px; padding:1px 4px;
  border:1px solid #687985; background:#0c131b; color:var(--ink); border-radius:2px;
  font:600 12px/1 var(--dp-face-num,monospace); letter-spacing:0; text-transform:none; text-shadow:none;
}
.sf-bag__head {
  display:flex; gap:10px; align-items:center; padding:4px 8px 4px 10px; margin:0 -11px;
  background:linear-gradient(100deg,#21313a,#121b22 63%); border-bottom:1px solid var(--line);
}
.sf-bag__title {
  display:flex; gap:8px; align-items:center; font:900 23px/1 var(--dp-face-stencil,sans-serif);
  text-transform:uppercase; letter-spacing:.045em; min-width:0;
}
.sf-bag__title svg { color:var(--brass); flex:none; }
.sf-bag__title kbd { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.sf-bag__head::after {
  content:""; height:8px; flex:1; margin-right:2px;
  background:repeating-linear-gradient(-60deg,#dfac59 0 4px,transparent 4px 8px) right / 34px 100% no-repeat,
    linear-gradient(#52616b,#52616b) left / max(0px,100% - 40px) 1px no-repeat;
}
.sf-bag .sf-bag__close { order:1; display:flex; align-items:center; gap:8px; min-height:40px; padding:4px 9px; }
.sf-bag__tabs, .sf-bag__actions { display:flex; gap:4px; }
.sf-bag__tabs button, .sf-bag__actions button { flex:1 1 0; min-height:38px; padding:4px 2px; }
.sf-bag .sf-bag__tab { color:#cddae0; background:#101820; }
.sf-bag .sf-bag__tab[aria-selected="true"] {
  color:#13181a; background:var(--brass); border-color:#ffdb8d; box-shadow:inset 0 -3px 0 #cf8025;
}
.sf-bag__meta { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:4px 9px;
  color:var(--muted); font-size:13px; padding-bottom:7px; border-bottom:1px solid var(--line); }
.sf-bag__meta b { color:var(--cold); font-variant-numeric:tabular-nums; }
.sf-bag__meta.is-hold { display:grid; grid-template-columns:1fr 1.3fr auto; align-items:start; }
.sf-bag__meta.is-hold > span { font:650 12px/1.15 var(--dp-face-label,sans-serif); letter-spacing:.06em; text-transform:uppercase; }
.sf-bag__meta.is-hold b { display:block; color:var(--ink); text-transform:none; letter-spacing:0; font-size:15px; margin-top:3px; overflow-wrap:anywhere; }
.sf-bag__meta.is-hold > span:first-child b { color:var(--brass); }
.sf-bag__meta.is-hold > span:nth-child(3) { text-align:right; }
.sf-bag__meta .is-over, .sf-bag__meta.is-hold > span:first-child b.is-over { color:#ff9988; grid-column:1/-1; }
.sf-bag__gridwrap { min-height:0; padding:3px; margin:-1px; overflow-y:auto; overflow-x:hidden; overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:#607682 #0b1118; }
.sf-bag__grid { display:grid; grid-template-columns:repeat(${COLS}, minmax(0,1fr)); gap:6px; }
.sf-bag .sf-bag__slot { position:relative; padding:0; display:grid; place-items:center; width:100%; height:62px;
  background:#080f16; border:1px solid #394955; }
.sf-bag .sf-bag__slot.is-empty { cursor:default; border-color:#273741; background:linear-gradient(135deg,#33414b 0 5px,transparent 5px) #0d151d; }
.sf-bag__slot .sf-thumb { pointer-events:none; }
.sf-bag__slot.is-over { border-color:#ff9988; }
.sf-bag .sf-bag__slot.is-picked { border-color:var(--brass); box-shadow:0 0 0 1px var(--brass); background:#27251e; }
.sf-bag .sf-bag__slot.is-target { border-color:var(--cold); background:#17343f; }
.sf-bag__count, .sf-bag__mark, .sf-bag__purity { position:absolute; font:700 12px/1.15 var(--dp-face-label,sans-serif); pointer-events:none; }
.sf-bag__count { right:3px; bottom:4px; padding:1px 4px; color:var(--ink); background:#071019ed; font-variant-numeric:tabular-nums; }
.sf-bag__count.is-tick { animation:sf-bag-tick .3s ease-out 1; }
@keyframes sf-bag-tick { 0% { transform:scale(1.22); color:#fff; } 100% { transform:scale(1); } }
.sf-bag__fill { position:absolute; left:3px; right:3px; bottom:1px; height:2px; background:#36424c; }
.sf-bag__fill i { display:block; height:100%; background:var(--brass); transform-origin:left center; }
.sf-bag__mark { top:2px; left:2px; padding:1px 3px; }
.sf-bag__mark--bulky { color:#d5e7ed; background:#192c38; }
.sf-bag__mark--sealed { color:#121b20; background:var(--brass); }
.sf-bag__mark--illegal { color:#121b20; background:#ff9988; left:auto; right:2px; }
.sf-bag__purity { left:2px; bottom:17px; padding:0 3px; color:#cfe3ea; background:#10222eec; }
.sf-bag__purity-line { display:block; }
.sf-bag__purity--pure { color:var(--brass); }
.sf-bag__grid.is-list { grid-template-columns:minmax(0,1fr); }
.sf-bag__grid.is-list .sf-bag__slot {
  grid-template-columns:44px minmax(0,1fr) auto; gap:9px; min-height:60px; height:auto;
  padding:6px 10px 6px 7px; text-align:left; justify-items:start; background-color:#0a121a;
}
.sf-bag__grid.is-list .sf-thumb { --sf-thumb-size:44px; border-radius:1px; }
.sf-bag__grid.is-list .sf-bag__mark { left:2px; right:auto; }
.sf-bag__name { overflow-wrap:anywhere; font-size:15px; line-height:1.2; }
.sf-bag__type { display:block; margin-top:3px; color:var(--muted); font-size:12px; font-weight:550; }
.sf-bag__grid.is-list .sf-bag__count { position:static; justify-self:end; color:var(--cold); font-size:16px;
  padding:3px 0 3px 9px; border-left:1px solid var(--line); background:none; overflow-wrap:anywhere; max-width:10ch; }
.sf-bag__grid.is-list .sf-bag__fill i { background:var(--cold); }
.sf-bag__empty { margin:0; padding:13px 8px; text-align:center; color:#d3dfe5; border:1px dashed var(--line); }
.sf-bag__card {
  position:absolute; right:calc(100% + 8px); top:94px; width:240px; padding:10px 12px;
  font-size:13px; line-height:1.35; color:#d5e1e5; background:#101a22;
  border:1px solid var(--line); border-left:3px solid var(--brass); box-shadow:0 7px 18px #0009; overflow-wrap:anywhere;
}
.sf-bag__card b { display:block; color:var(--ink); font-size:15px; margin-bottom:4px; }
.sf-bag__actions button:disabled { color:#9aa6ae; background:#101820; border-color:#303d47; cursor:not-allowed; }
.sf-bag__act--drop:not(:disabled) { border-color:#d37968; color:#ffac9b; background:#311f20; }
.sf-bag .sf-bag__act--drop:not(:disabled):hover { background:#ff9074; border-color:#ffaf90; color:#111a1d; }
.sf-bag__hint { font-size:13px; color:var(--muted); line-height:1.3; }
.sf-bag-ghost { position:fixed; left:0; top:0; z-index:60; pointer-events:none; display:flex; align-items:center; gap:8px;
  padding:4px 10px 4px 4px; background:#111b23; border:1px solid #ffbd44; color:#fff3db;
  font:600 13px/1 var(--dp-face-read,sans-serif); box-shadow:0 10px 24px #0008; will-change:transform; }
.sf-bag-ghost__word { white-space:nowrap; }
.sf-bag-ghost.is-out { border-color:#ff9074; }
.sf-bag-ghost.is-dropping { transition:transform .18s ease-in, opacity .18s ease-in; opacity:0; }
html[data-sf-mobile-flight="1"] .sf-bag { --bag-top:60px; --bag-bottom:130px; --bag-edge:10px; }
@media (max-width:680px), (max-height:700px) {
  .sf-bag { --bag-edge:10px; --bag-top:24px; --bag-bottom:200px; }
}
@media (pointer:coarse) {
  .sf-bag .sf-bag__close, .sf-bag__tabs button, .sf-bag__actions button { min-height:44px; }
}
@media (max-width:680px), (max-height:560px), (pointer:coarse) {
  .sf-bag { gap:6px; padding:0 8px 8px; overflow-y:auto; overscroll-behavior:contain; }
  .sf-bag__head { margin:0 -7px; }
  .sf-bag__gridwrap { min-height:68px; }
  .sf-bag__card { position:static; width:auto; max-height:90px; overflow-y:auto; flex:none; }
  .sf-bag__tabs button, .sf-bag__actions button { font-size:13px; }
}
@media (max-height:560px) {
  html .sf-bag, html[data-sf-mobile-flight="1"] .sf-bag {
    --bag-top:10px; --bag-bottom:10px;
  }
  .sf-bag__head { position:sticky; top:0; z-index:2; }
}
html.sf-reduce-motion .sf-bag button, html.sf-reduce-motion .sf-bag-ghost.is-dropping { transition:none; }
html.sf-reduce-motion .sf-bag__count.is-tick { animation:none; }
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
  const title = el(doc, 'span', 'sf-bag__title');
  const bagKey = el(doc, 'kbd');
  title.innerHTML = equipmentIcon('cargo', 28);
  title.append('Bag', bagKey);
  const closeBtn = el(doc, 'button', 'sf-bag__close', 'Close');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Close bag');
  closeBtn.setAttribute('aria-keyshortcuts', 'Escape');
  const closeKey = el(doc, 'kbd', null, 'Esc');
  closeBtn.appendChild(closeKey);
  head.append(title, closeBtn);
  const tabs = el(doc, 'div', 'sf-bag__tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Bag sections');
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
  const emptyNote = el(doc, 'p', 'sf-bag__empty');
  gridWrap.append(grid, emptyNote);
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
    grid.setAttribute('aria-label', tab === 'cargo' ? 'Freight manifest' : tabBtns.get(tab).textContent);
    grid.hidden = !!model.empty || !model.slots.length;
    emptyNote.hidden = !grid.hidden;
    if (grid.hidden) emptyNote.textContent = tab === 'stores' ? 'No supplies or personal effects aboard'
      : tab === 'gear' ? 'No spare parts aboard'
      : tab === 'salvage' ? 'No salvage bay on this hull' : 'No freight slots on this hull';
    for (const [id, b] of tabBtns) b.setAttribute('aria-selected', String(id === tab));
    // Header: slots used of total, value at the market in reach, mass.
    meta.classList.toggle('is-hold', tab === 'cargo');
    meta.textContent = '';
    if (tab === 'cargo') {
      const worth = (() => { try { return calculateHoldWorth(state, ctx || { state }); } catch { return null; } })();
      const mass = Number(state.player && state.player.cargo && state.player.cargo.usedMass) || 0;
      const used = el(doc, 'span'); used.append(el(doc, 'span', null, 'Freight slots '), el(doc, 'b', model.overCapacity ? 'is-over' : '', `${model.slots.filter(Boolean).length} / ${model.slotCount}`));
      const val = el(doc, 'span'); val.append(el(doc, 'span', null, 'Worth '), el(doc, 'b', '', worth ? `≈ ${formatCount(worth.totalWorth, state)} cr` : '—'));
      const m = el(doc, 'span'); m.append(el(doc, 'span', null, 'Mass '), el(doc, 'b', '', `${mass >= 10 ? Math.round(mass) : mass.toFixed(1)} t`));
      meta.append(used, val, m);
      if (model.overCapacity) meta.appendChild(el(doc, 'span', 'is-over', 'Over capacity · Drop a stack'));
    } else if (tab === 'gear' || tab === 'stores') {
      const label = tab === 'gear' ? counted(model.used, 'spare part') : 'Supplies & effects';
      meta.append(el(doc, 'span', null, label), el(doc, 'b', null, 'No cargo space used'));
    } else {
      meta.appendChild(el(doc, 'span', null, 'Salvage bay'));
      if (!model.empty) meta.appendChild(el(doc, 'b', model.overCapacity ? 'is-over' : '',
        `${model.slots.filter(Boolean).length} / ${model.slotCount} slots`));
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
    const prevQty = slotSig[i] && slotSig[i] !== 'empty' ? Number(slotSig[i].split('|')[3]) : null;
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
    let detail = '';
    if (list) {
      const label = el(doc, 'span', 'sf-bag__name', s.name);
      if (s.kind === 'module') {
        const gear = moduleDef(s.defId);
        detail = gear?.slotType ? `${titleCase(gear.slotType)} slot${gear.size ? ' · ' + gear.size : ''}` : 'Spare part';
      } else {
        detail = s.commodityId === 'cmdty_munitions' ? 'Magazine' : s.commodityId === 'cmdty_impulse_charge' ? 'Impulse rack'
          : def?.category === 'bioresource' ? 'Field sample' : def?.category === 'protocol' ? 'Protocol' : 'Personal effects';
      }
      label.appendChild(el(doc, 'span', 'sf-bag__type', detail));
      b.appendChild(label);
    }
    if (s.cap > 1) {
      const qty = !list ? String(s.qty) : Number.isFinite(s.cap) ? `${s.qty}/${s.cap}` : `×${formatCount(s.qty, state)}`;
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
    b.setAttribute('aria-label', `${s.name}${detail ? ', ' + detail : ''}${amount}${marks ? `, ${marks}` : ''}`);
  }

  function showCard(i) {
    const s = model && model.slots[i];
    if (!s) { if (picked < 0) { card.hidden = true; hint.hidden = false; } return; }
    card.hidden = false;
    hint.hidden = true;
    card.textContent = '';
    card.appendChild(el(doc, 'b', null, s.kind === 'module' ? s.name : `${s.name} · ${s.qty}`));
    if (s.kind === 'module') {
      card.appendChild(el(doc, 'div', null, 'Spare part. Pick a matching slot in the Shipyard to fit it.'));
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
    else card.hidden = true;
    hint.hidden = !!s;
    hint.textContent = tab === 'gear' ? 'Dock at the Shipyard to fit spares or refit gear you bought.'
      : tab === 'stores' ? 'These stay with you when you change ships.'
      : tab === 'salvage' ? 'Dock at any station to cash in salvage at the scrap rate.' : s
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
      picked = drag.i;
      syncPicked();
      panelRect = panel.getBoundingClientRect(); // the in-panel card can resize a small screen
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
    if (drag) onPointerCancel();
    tab = id;
    picked = -1;
    gridWrap.scrollTop = 0;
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
      bagKey.textContent = promptText('cargo');
      render();
      // No focus is taken on open: flight keys (Space, Enter) stay with the ship. Tab, arrows
      // after a click, or the pad's d-pad move into the grid.
      // Opening shows the grid; a stack's card appears when the pilot points at or picks one.
      card.hidden = true; hint.hidden = false;
    } else {
      if (drag) onPointerCancel();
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
