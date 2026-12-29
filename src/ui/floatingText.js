// Floating combat text — pooled DOM numbers that pop off entities when they take damage (and a few
// other beats: ore yield, credits, bounty, pickups). Pure presentation: subscribes
// to bus events, reads entity transforms via helpers.worldToScreen, never touches sim state. Gated
// on state.settings.gameplay.damageNumbers. Driven each frame by hud.frame() -> update().
import { COMMODITY_BY_ID as CMDTY_BY_ID } from '../data/commodities.js';
import { MODULES } from '../data/modules.js';
import { WEAPONS } from '../data/weapons.js';
import { BODY_MODULES } from '../data/claimableBodies.js';
import { FACTION_BY_ID } from '../data/factions.js';
import { SALVAGE_RIGHTS_KIND, salvageRightsItemsOf, isCreditChipPickup } from '../data/killRewards.js';
import { STATION_BY_ID } from '../data/sectors.js';
import { successfulPickupAmount } from '../core/pickupAcceptance.js';
import { formatCredits } from '../core/numberFormat.js';
import { damageLayer, admitLayerVoice } from '../audio/hitVoice.js';
import { shouldHideOwnRepDelta } from '../story/endings/publicIdentity.js';
import { lawStandingFoldFor } from './lawStandingFold.js';
import { floatLedger, floatPriority, seatOutOfRects } from './floatingTextRules.js';
import { createAvoidRects, createSelectorRects } from './hudAvoidRects.js';
import { loadingShellVisible } from '../localization/idleWarmPolicy.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';
import { swarmTapModById } from '../data/swarmMods.js';
import { isAdventureFlight } from './attentionGlass.js';
import { liveTeachVerb } from './powerRail.js';
import { teachLaneRect } from './threatHalo.js';
import { nearestSwarmFloorPad, swarmFloorPadCanBuy } from '../data/swarmFloor.js';
import { getPromptDevice, promptLabel } from './bindings.js';
import { setText } from './kit/bind.js';
import { entityIndexObject } from '../core/entityIndexRead.js';
import { readPresentedWorldPosition } from '../render/objectHoverFeedback.js';
import { createScreenProjectionMemo } from './flightViewProjection.js';

const POOL = 56;
// The light swarm's damage totals: this many at once, and none over the pilot's own hull.
export const LIGHT_NUMBERS_ON_SCREEN = 4;

// Retained worldToScreen scratch — projection results are consumed synchronously.
const _ftWorld = { x: 0, y: 0, z: 0 };
const _ftScreen = { x: 0, y: 0, onScreen: false };

// Lookup tables built once at module load
// A 'module'-kind pickup carries its def id in `commodityId`, not a commodity — resolve it
// against the same catalogues entityResolver.js:44 merges so a drop names the def, never the id.
const MODULE_BY_ID = Object.create(null);
for (const m of MODULES.concat(WEAPONS, BODY_MODULES)) if (m && m.id) MODULE_BY_ID[m.id] = m;
const STYLE_ID = 'sf-floattext-style';

// Kit geometry, ported inline from src/ui/damageIndicators.js so the floating pips and the
// screen-edge damage indicators are the SAME shapes (ring=shield, diamond outline=armor, solid
// square=hull) and the crit callout wears the indicator's alert ring — the two systems agree at
// a glance. One shared svg per pooled node; CSS reveals exactly the shape the spawn class names,
// so a pooled node swaps meaning by class alone (no per-hit DOM mutation). Drawn marks replace
// the old '○'/'❯'/'✕'/'◈' unicode stand-ins.
const FT_MARK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">'
  + '<path class="sf-ft-shape sf-ft-shape-shield" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" d="M12 3.8 L19.2 6.8 V12.4 C19.2 16.2 16.0 19.0 12 20.4 C8.0 19.0 4.8 16.2 4.8 12.4 V6.8 Z"/>'
  + '<path class="sf-ft-shape sf-ft-shape-armor" stroke="currentColor" stroke-width="2.6" d="M12 3.9 L20.1 12 L12 20.1 L3.9 12 Z"/>'
  + '<rect class="sf-ft-shape sf-ft-shape-hull" x="4.9" y="4.9" width="14.2" height="14.2" fill="currentColor"/>'
  + '<path class="sf-ft-shape sf-ft-shape-crit" stroke="currentColor" stroke-width="2.0" d="M2.5 7.5 V2.5 H7.5 M16.5 2.5 H21.5 V7.5 M21.5 16.5 V21.5 H16.5 M7.5 21.5 H2.5 V16.5"/>'
  + '<path class="sf-ft-shape sf-ft-shape-credit" fill="currentColor" stroke="#07131b" stroke-width="1" d="M12 7 L17 12 L12 17 L7 12 Z M10.6 1 H13.4 V5 H10.6 Z M19 10.6 H23 V13.4 H19 Z M10.6 19 H13.4 V23 H10.6 Z M1 10.6 H5 V13.4 H1 Z"/>'
  + '</svg>';

// Market alerts are for traders. Before the pilot's first dock the market is not yet part of
// their world, and a shortage banner over the rope lesson is noise — phone evidence 12-05:
// "Phosphor Crystal SHORTAGE at Echo Shrine" in minute one of a fresh game.
export function shouldToastMarketAlert(state) {
  const meta = state?.careers?.origins?.__meta;
  return !!meta && meta.firstDockAt != null;
}

/** Direct-to-cargo yield names what the hold took. Loose ore keeps the released quantity. */
export function miningYieldReportedAmount(payload) {
  if (!payload || typeof payload !== 'object') return 0;
  if (Object.prototype.hasOwnProperty.call(payload, 'acceptedAmount')) {
    const requested = Math.max(Number(payload.qty) || 0, Number(payload.acceptedAmount) || 0);
    return successfulPickupAmount(payload, requested);
  }
  const qty = Number(payload.qty);
  return Number.isFinite(qty) && qty > 0 ? Math.floor(qty) : 0;
}

/** A salvage-rights gain reads through the shared money formatter: signed, grouped in the player's locale. */
export function salvageRightsGainText(amount, state = null) {
  return formatCredits(amount, state, { sign: true, unit: 'SALVAGE RIGHTS' });
}

export function pickupFloatingTextSpec(payload) {
  const qty = successfulPickupAmount(payload);
  if (qty <= 0) return null;
  if (payload && payload.kind === SALVAGE_RIGHTS_KIND) {
    return { qty, text: salvageRightsGainText(qty), cls: 'sf-ft--rights' };
  }
  if (isCreditChipPickup(payload)) {
    return { qty, text: '+' + qty + ' cr', cls: 'sf-ft--credits' };
  }
  const def = CMDTY_BY_ID.get(payload && payload.commodityId);
  if (!def) {
    // RC-04 — not a cargo commodity. The run's own pods stamp their worth into `amount` as RUN
    // credits (the swarmEvents 'swarm_supply_pod' drop and the asteroid-mill 'mill_ore' both pay
    // exactly it through run:awardRequested), so they read like the credit chips they are. A
    // module drop names its real def. Anything else — the 'swarm_repair' cell, a custody body,
    // an unrecognised id — floats nothing: its owner already writes the real receipt, and
    // 'Item' or a leaked raw id is a receipt bug, not a label.
    if (payload && (payload.kind === 'swarm_supply_pod' || payload.kind === 'mill_ore')) {
      return { qty, text: '+' + qty + ' cr', cls: 'sf-ft--credits' };
    }
    const mod = MODULE_BY_ID[payload && payload.commodityId];
    if (mod) return { qty, text: '+' + qty + ' ' + (mod.name || 'Module'), cls: 'sf-ft--module' };
    return null;
  }
  const cat = def.category;
  const cls = cat === 'raw ore' || cat === 'crystal' ? 'sf-ft--ore'
    : cat === 'exotic' ? 'sf-ft--exotic'
    : payload && payload.kind === 'module' ? 'sf-ft--module'
    : 'sf-ft--pickup';
  return { qty, text: '+' + qty + ' ' + def.name, cls };
}

/**
 * fh2-refvid-07 §A7 scrap chip value, beside the floating chip: read ONLY the unsettled
 * entitlement the run minted for this chip (survivalRewards owns it) — never the chip body's
 * own amount, and never a settled row. 0 means no label.
 */
export function scrapChipValue(state, entity) {
  const data = entity && entity.data;
  if (!entity || entity.type !== 'pickup' || !isCreditChipPickup(data) || data.entitlementId == null) return 0;
  if (entity.alive === false || data.creditGranted) return 0;
  const row = state?.stunts?.rewards?.entitlements?.[data.entitlementId];
  const value = row ? (row.settled ? 0 : row.credits) : data.runChipValue;
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * The wallet may refuse an award request. Show only its committed delta.
 */
export function scrapAwardText(payload) {
  if (!payload || payload.reason !== 'chip_scooped') return null;
  const qty = Math.floor(Number(payload.credits) || 0);
  return qty > 0 ? '+' + qty + ' Scrap' : null;
}

export function factionRepToastText(state, payload = {}) {
  const fac = FACTION_BY_ID.get(payload.factionId);
  const name = fac ? fac.short : (payload.factionId || 'Unknown');
  if (shouldHideOwnRepDelta(state)) return 'Standing noted · ' + name;
  const delta = Math.round(Number(payload.delta) || 0);
  return (delta > 0 ? '+' : '') + delta + ' standing · ' + name;
}

// comms:log had emitters (barks, encounter acks, survey/rumor lines) and zero
// consumers — every line evaporated. Map it onto the receipt lane so comms
// actually read. Kinds whose emitter already toasts the same beat stay out.
const COMMS_SELF_TOASTED_KINDS = new Set(['salvage', 'machine', 'ecology']);
const COMMS_TOAST_TTL = 5;

export function commsToastSpec(payload = {}) {
  if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) return null;
  // These atmospheric catalog entries live in the Comms backlog, not the receipt lane.
  if (COMMS_SELF_TOASTED_KINDS.has(payload.kind) || payload.kind === 'special500') return null;
  const from = String(payload.from || payload.sender || payload.speaker || '').trim().toUpperCase();
  const text = (from ? from + ': ' : '') + payload.text.trim();
  // Carry the originating channel so the receipt lane can classify a mechanical world event
  // (cargo spill, salvage, machine) instead of demoting every log line to generic 'info'.
  const mechanical = ['cargo', 'salvage', 'machine', 'ecology'].includes(String(payload.kind || ''));
  return { text: text.length > 140 ? text.slice(0, 137) + '...' : text, kind: 'info', ttl: COMMS_TOAST_TTL,
    channel: mechanical ? 'system' : (payload.kind || payload.channel || '') };
}

export function bindCommsLogToasts(bus) {
  if (!bus || typeof bus.on !== 'function') return null;
  return bus.on('comms:log', (p) => {
    const spec = commsToastSpec(p);
    if (spec) bus.emit('toast', spec);
  });
}

// Computed once per receipt, never during the pooled frame update. Keep legacy weak-point copy.
// The old '◈ ' text prefix is gone: the drawn crit ring (see FT_MARK_SVG) is revealed by the
// sf-ft--critical class itself, so the callout reads [ring] CRIT · LABEL with no unicode glyph.
export function weakPointFloatingTextSpec(payload) {
  if (!payload?.pos) return null;
  const critical = payload.critical === true;
  const label = payload.label || 'WEAK POINT';
  return {
    text: (critical ? (payload.criticalLabel || 'CRIT') + ' · ' : '') + label,
    cls: critical ? 'sf-ft--weak sf-ft--critical' : 'sf-ft--weak',
  };
}

/** Plain-word display text for a Foundry floor-shop pad (HUD-2 Item 8: never prints "TAP · STRIPPED"). */
export function formatFloorPadLabel(rec) {
  if (!rec || typeof rec !== 'object') return { title: '', sub: '' };
  if (rec.kind === 'tap') {
    const mod = rec.modId ? swarmTapModById(rec.modId) : null;
    if (mod) {
      const priceStr = Number.isFinite(rec.price) ? rec.price.toLocaleString('en-US') : '';
      return {
        title: `${String(mod.plainName || mod.name).toUpperCase()}${priceStr ? ` · ${priceStr}` : ''}`,
        sub: mod.shortText || mod.text || '',
      };
    }
  }
  let raw = typeof rec.label === 'string' ? rec.label.trim() : '';
  if (/^TAP\s*·\s*SOLD OUT$/i.test(raw)) return { title: 'MODS SOLD OUT', sub: '' };
  if (/^TAP\s*·\s*/i.test(raw)) {
    const rest = raw.replace(/^TAP\s*·\s*/i, '');
    const strippedMatch = /^STRIPPED\b/i.test(rest);
    return {
      title: strippedMatch ? rest.replace(/^STRIPPED\b/i, 'LIGHT FRAME') : rest,
      sub: strippedMatch ? 'Faster turns & speed, lighter hull' : '',
    };
  }
  if (/^THE CRATE\b/i.test(raw)) raw = raw.replace(/^THE CRATE\b/i, 'WEAPON CRATE');
  if (/^THE FORGE\b/i.test(raw)) {
    return { title: raw.replace(/^THE FORGE\b/i, 'WEAPON FORGE'), sub: 'Upgrade your equipped gun' };
  }
  return { title: raw, sub: '' };
}

// Lean (D3): the pad words only change when the sim rewrites the pad record, so the formatted
// title/sub (a toLocaleString and a few regexes per pad per frame on the DOM path) are cached by
// the four fields formatFloorPadLabel reads. The price is quantised to the whole credit it prints.
const PAD_LABEL_CACHE_LIMIT = 64;
const padLabelCache = new Map();
export function formatFloorPadLabelCached(rec) {
  if (!rec || typeof rec !== 'object') return formatFloorPadLabel(rec);
  const price = Number.isFinite(rec.price) ? Math.round(rec.price) : '';
  const key = `${rec.kind ?? ''}|${rec.modId ?? ''}|${price}|${typeof rec.label === 'string' ? rec.label : ''}`;
  let hit = padLabelCache.get(key);
  if (!hit) {
    hit = formatFloorPadLabel(Number.isFinite(rec.price) && rec.price !== price ? { ...rec, price } : rec);
    if (padLabelCache.size >= PAD_LABEL_CACHE_LIMIT) padLabelCache.clear();
    padLabelCache.set(key, hit);
  }
  return hit;
}

/** Lean: true when a label last written at (_lwx, _lwy) must move to (x, y) — half a pixel or more. */
export function labelMoved(node, x, y) {
  return !(Math.abs(x - node._lwx) < 0.5 && Math.abs(y - node._lwy) < 0.5);
}

export const FLOOR_PAD_UNDER_FIRE_WINDOW_S = 2.5;
export const FLOOR_PAD_UNDER_FIRE_HOSTILE_WU = 210;

/** True when the player recently took damage or has a live hostile close enough to fight. */
export function isPlayerUnderFire(state, now = 0, lastPlayerDamageAt = -Infinity) {
  if (Number.isFinite(now) && Number.isFinite(lastPlayerDamageAt)
    && now >= lastPlayerDamageAt && (now - lastPlayerDamageAt) <= FLOOR_PAD_UNDER_FIRE_WINDOW_S) {
    return true;
  }
  const player = state?.playerId != null ? state.entities?.get?.(state.playerId) : null;
  if (!player || player.alive === false || !player.pos) return false;
  const px = Number(player.pos.x);
  const pz = Number(player.pos.z);
  if (!Number.isFinite(px) || !Number.isFinite(pz)) return false;
  const maxSq = FLOOR_PAD_UNDER_FIRE_HOSTILE_WU * FLOOR_PAD_UNDER_FIRE_HOSTILE_WU;
  const entities = state.entityIndex?.ships || (state.entities?.values ? state.entities.values() : []);
  for (const e of entities) {
    if (!e || e === player || e.alive === false || !e.pos) continue;
    if (e.type !== 'ship' && e.type !== 'drone') continue;
    if (!isHostileToPlayer(e, player.team, state)) continue;
    const dx = e.pos.x - px;
    const dz = e.pos.z - pz;
    if (dx * dx + dz * dz <= maxSq) return true;
  }
  return false;
}

/** Place an expanded floor-shop card strictly anchored to its pad (<= maxDisplacement px).
 *  Returns `{ x, y }` center coordinates, or `null` to hide rather than float beside gauges. */
export function seatPadCardNearAnchor(anchor, size, obstacles, bounds, maxDisplacement = 72) {
  if (!anchor || !size || !(size.w > 0) || !(size.h > 0)) return null;
  const vw = bounds?.w > 0 ? bounds.w : 1280;
  const vh = bounds?.h > 0 ? bounds.h : 720;
  const halfW = size.w / 2;
  const halfH = size.h / 2;
  const overlapsAny = (cx, cy) => {
    const left = cx - halfW;
    const top = cy - halfH;
    const right = cx + halfW;
    const bottom = cy + halfH;
    if (left < 8 || top < 8 || right > vw - 8 || bottom > vh - 8) return true;
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const ox = Number(o?.x ?? o?.left);
      const oy = Number(o?.y ?? o?.top);
      const ow = Number(o?.w ?? o?.width);
      const oh = Number(o?.h ?? o?.height);
      if (![ox, oy, ow, oh].every(Number.isFinite) || !(ow > 0) || !(oh > 0)) continue;
      if (left < ox + ow + 6 && right > ox - 6 && top < oy + oh + 6 && bottom > oy - 6) return true;
    }
    return false;
  };
  const candidates = [
    { x: anchor.x, y: anchor.y - halfH - 22 },
    { x: anchor.x, y: anchor.y + halfH + 22 },
    { x: anchor.x + halfW + 18, y: anchor.y },
    { x: anchor.x - halfW - 18, y: anchor.y },
  ];
  for (const c of candidates) {
    const dx = c.x - anchor.x;
    const dy = c.y - anchor.y;
    if (dx * dx + dy * dy > maxDisplacement * maxDisplacement) continue;
    if (!overlapsAny(c.x, c.y)) return c;
  }
  return null;
}

/**
 * T12: pool-slot priority under load. Pure — decides which pooled node a spawn may use, or
 * whether the incoming word should be dropped instead of evicting something the pilot is
 * reading. Pass order: dead slots, then off-screen, then lower-priority or non-player work,
 * then (never steal fresh player numbers for background noise), then the oldest slot.
 */
export function selectFloatingTextSlot(nodes, { head = 0, priority = 1, playerRelevant = false } = {}) {
  if (!Array.isArray(nodes) || !nodes.length) return { index: -1, stolen: false };
  const count = nodes.length;
  // Pass 1: first dead slot from the round-robin head.
  for (let k = 0; k < count; k++) {
    const idx = (head + k) % count;
    if (!nodes[idx].alive) return { index: idx, stolen: false };
  }
  const oldestWhere = (pred) => {
    let best = -1;
    let bestAge = -Infinity;
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      if (!n || !n.alive || !pred(n)) continue;
      const age = Number(n.age) || 0;
      if (age > bestAge) { bestAge = age; best = i; }
    }
    return best;
  };
  // Pass 2: oldest live slot already off screen — nobody is reading it.
  const off = oldestWhere((n) => n.offScreen === true);
  if (off >= 0) return { index: off, stolen: true };
  // Pass 3: oldest live slot of strictly lower priority, or non-player work when the incoming
  // word is player-relevant.
  const lower = oldestWhere((n) => (Number(n.priority) || 1) < priority || (playerRelevant && !n.playerRelevant));
  if (lower >= 0) return { index: lower, stolen: true };
  // Pass 4: background noise never evicts fresh player numbers.
  if (!playerRelevant) {
    const allFreshPlayer = nodes.every((n) => n && n.alive && n.playerRelevant
      && (Number(n.age) || 0) < (Number(n.life) || 0.95) * 0.65);
    if (allFreshPlayer) return { index: -1, stolen: false };
  }
  // Pass 5: oldest live slot.
  const oldest = oldestWhere(() => true);
  return oldest >= 0 ? { index: oldest, stolen: true } : { index: -1, stolen: false };
}

/**
 * Player-relevance of one floating word: the pilot's own hits (taken or dealt), pickups,
 * credits, bounty, salvage rights, weak-point hits, and every control/world receipt.
 */
export function floatingTextPlayerRelevant(cls, opts = {}) {
  if (opts.controlReceipt || opts.worldReceipt) return true;
  if (opts.playerHit === true || opts.playerCaused === true) return true;
  if (opts.weakPoint === true) return true;
  const c = typeof cls === 'string' ? cls : '';
  return /credit|pickup|bounty|salvage|weak|player|earn|loot/.test(c);
}

export function createFloatingText(ctx, shared = null) {
  const { state, helpers, bus } = ctx;
  const projectionMemo = shared || createScreenProjectionMemo();
  const ledger = ctx.floatLedger || floatLedger;
  const avoid = ctx.avoidRects || createAvoidRects(typeof document !== 'undefined' ? document : null,
    { exclude: (el) => !!(el.closest && el.closest('#sf-floattext, #sf-floorpads')) });
  const unsubscribers = [];
  const on = (event, listener, options = undefined) => {
    if (!bus || typeof bus.on !== 'function') return null;
    const unsubscribe = bus.on(event, listener, options);
    if (typeof unsubscribe === 'function') unsubscribers.push(unsubscribe);
    return unsubscribe;
  };
  // Lean presentation (track D, step D3): far floor-pad dots draw on the HUD's marker canvas,
  // pad cards and floating words write their transform only when they moved half a pixel, and
  // pad words come from the quantised format cache.
  const floorPadDots = { count: 0, dots: [], shop: null };
  const shop = { id: null, x: 0, y: 0, price: 0 };
  let roundAt = state.simTime || 0, shopUntil = null, bossAlive = false;
  on('run:waveStarted', () => {
    roundAt = state.simTime || 0;
    shopUntil = null;
    shop.id = null;
    bossAlive = false;
  });
  on('swarm:bossHp', p => { bossAlive = !!p?.alive; });
  on('swarm:bossDown', () => { bossAlive = false; });
  on('swarm:floorPadBought', () => { shopUntil = 0; });
  injectStyle();
  const layer = document.createElement('div');
  layer.id = 'sf-floattext';
  // Pure presentation: numbers and pips are visuals over the world; the screen-reader channels
  // for the same facts are alerts.js and the receipt lane (the damageIndicators contract).
  // Optional call: headless test stubs mount a minimal DOM without setAttribute.
  layer.setAttribute?.('aria-hidden', 'true');
  const root = document.getElementById('hud') || document.getElementById('ui-root') || document.body;
  root.appendChild(layer);

  // pooled nodes — each carries a mark span (the shared drawn-shape svg, revealed by class) and
  // a label span (the words/numerals), so text writes never touch the mark subtree.
  const nodes = [];
  for (let i = 0; i < POOL; i++) {
    const el = document.createElement('div');
    el.className = 'sf-ft';
    el.style.display = 'none';
    const mark = document.createElement('span');
    mark.className = 'sf-ft-mark';
    mark.innerHTML = FT_MARK_SVG;
    const label = document.createElement('span');
    label.className = 'sf-ft-text';
    el.appendChild(mark);
    el.appendChild(label);
    layer.appendChild(el);
    nodes.push({ el, mark, label, alive: false, age: 0, life: 1, x: 0, y: 0, vy: 0, vx: 0, oy: 0,
      targetId: null, entity: null, wx: 0, wz: 0, damage: 0, damageClass: null,
      entry: null, w: 0, h: 0, sizePending: false, offScreen: false, priority: 1, playerRelevant: false });
  }
  let head = 0;
  let activeCount = 0;

  // Layout supplies every live word's untransformed box in one batch. This also tracks a
  // climbing damage total, merged pickup or font change without measuring during HUD writes.
  const WordObserver = document.defaultView?.ResizeObserver;
  const observedWords = new Map();
  const wordObserver = typeof WordObserver === 'function' ? new WordObserver((entries) => {
    for (const item of entries) {
      const n = observedWords.get(item.target);
      if (!n) continue;
      const box = item.borderBoxSize?.[0] ?? item.borderBoxSize;
      n.w = Math.round(box?.inlineSize ?? item.contentRect.width);
      n.h = Math.round(box?.blockSize ?? item.contentRect.height);
      n.sizePending = false;
    }
  }) : null;

  // A01-04 — Foundry floor pad labels. A pad is a lit till: its name+price rides a small
  // persistent world-anchored div above the body, readable at any zoom because it is
  // screen-space like the floats. The sim owns the truth — the label text and the denial
  // flash deadline live on entity.data.swarmFloorPad, so this layer is a pure read of the
  // entity bag each frame (no event bookkeeping, no sim writes).
  const padLayer = document.createElement('div');
  padLayer.id = 'sf-floorpads';
  padLayer.setAttribute?.('aria-hidden', 'true');
  // The pad tags sit UNDER the HUD panels (first child of #hud, z 0) so a till tag drifting behind
  // the round panel or the radar never covers it; the floats keep the layer above.
  if (root && typeof root.insertBefore === 'function' && root.firstChild) root.insertBefore(padLayer, root.firstChild);
  else layer.appendChild(padLayer);
  const PAD_TAG_REACH = 115;  // world units: expand a shop card only when flying close to the pad
  const PAD_NOTE_REACH = 50;  // ambient flavor labels, tighter
  let lastPlayerDamageAt = -Infinity;
  const padNodes = new Map();   // entityId -> { el, lastText, denied }
  const _padWorld = { x: 0, y: 0, z: 0 };
  const _padScreen = { x: 0, y: 0, onScreen: false };
  const damageObstacles = [];
  const pilotBox = { x: 0, y: 0, w: 104, h: 80 };
  const visiblePads = [];
  // Collected pad entities, reused across frames — the expanded-pad pick needs the whole set
  // before any node update can run, so the single entity walk parks them here first.
  const padScratch = [];
  const padObstacles = [];
  const padLabelRects = [];
  const padBounds = { w: 0, h: 0 };
  const padBox = { x: 0, y: 0, w: 0, h: 0 };
  // The pad tags' own panel list, read through the HUD geometry cache (resolved once, refreshed on
  // resize and HUD layout invalidation) instead of a selector + rect sweep every frame.
  const padPanelRects = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
    ? createSelectorRects(document,
      '.orr-hud-cluster, .orr-cluster, .sf-leftcontext, .sf-rightdock, .sf-sj__col, .sf-sj__bossbar, #alerts, #sf-visor-utility-row, .sf-crun',
      { exclude: (el) => el.style?.display === 'none' })
    : null;
  const collectPadHudObstacles = () => {
    padObstacles.length = 0;
    for (const rect of avoid.get()) padObstacles.push(rect);
    if (padPanelRects) {
      for (const r of padPanelRects.get()) {
        if (r.w > 4 && r.h > 4) padObstacles.push(r);
      }
    }
  };
  const pointInsideObstacles = (px, py, pad = 10) => {
    for (let i = 0; i < padObstacles.length; i++) {
      const o = padObstacles[i];
      const ox = Number(o?.x ?? o?.left);
      const oy = Number(o?.y ?? o?.top);
      const ow = Number(o?.w ?? o?.width);
      const oh = Number(o?.h ?? o?.height);
      if (![ox, oy, ow, oh].every(Number.isFinite) || !(ow > 0) || !(oh > 0)) continue;
      if (px >= ox - pad && px <= ox + ow + pad && py >= oy - pad && py <= oy + oh + pad) return true;
    }
    return false;
  };
  // The pad layer's box and the phone-deck flag move only on a viewport or deck change; reading
  // them inside the frame pass forced one layout per frame whenever a pad tag was on screen
  // (PERF-REG-01: get clientWidth was the profile's #2 leaf). The values are marked stale on
  // resize/attribute flip and read once, on the first frame a tag is actually on screen.
  const padStatics = { w: 0, phoneDeck: false, stale: true };
  const refreshPadStatics = () => {
    padStatics.w = padLayer.clientWidth || layer.clientWidth || 0;
    const viewport = document.defaultView;
    padBounds.w = padStatics.w || viewport?.innerWidth || 1280;
    padBounds.h = padLayer.clientHeight || viewport?.innerHeight || 720;
    padStatics.phoneDeck = document.documentElement?.getAttribute?.('data-sf-mobile-flight') === '1';
    padStatics.stale = false;
  };
  const markPadStaticsStale = () => { padStatics.stale = true; };
  const padStaticsWin = document.defaultView;
  padStaticsWin?.addEventListener?.('resize', markPadStaticsStale);
  const padStaticsObserver = typeof MutationObserver !== 'undefined' && document.documentElement
    ? new MutationObserver(markPadStaticsStale) : null;
  padStaticsObserver?.observe?.(document.documentElement, { attributes: true, attributeFilter: ['data-sf-mobile-flight'] });

  // HUD-2 item 15: the dock prompt's presence is tracked from the same events that raise and
  // clear it (alerts.js), not looked up in the document every frame.
  let dockPromptInRange = false;
  on('dock:range', (p) => { dockPromptInRange = !!(p && p.inRange); });
  on('dock:committed', () => { dockPromptInRange = false; });
  on('dock:docked', () => { dockPromptInRange = false; });

  function pushPadDot(node) {
    let dot = floorPadDots.dots[floorPadDots.count];
    if (!dot) dot = floorPadDots.dots[floorPadDots.count] = { x: 0, y: 0, denied: false };
    dot.x = node.x;
    dot.y = node.y;
    dot.denied = !!node.denied;
    floorPadDots.count += 1;
  }
  // Lean card/label placement: the rounded transform the DOM path wrote, now only on a 0.5 px move.
  function placePadNode(node, x, y) {
    if (node.transform && !labelMoved(node, x, y)) return;
    node._lwx = x;
    node._lwy = y;
    const transform = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0) translate(-50%,-50%)`;
    if (node.transform !== transform) { node.transform = transform; node.el.style.transform = transform; }
  }

  // The pads themselves: an entity's pad record arrives with the entity, so the set is re-found
  // only when the world's membership moves (the index's classifiable version: every membership
  // change but bare projectile churn, so a fight's gunfire never re-walks; without an index, the
  // list length), with a once-a-second re-walk for a record that lands on a body already in the
  // world. Every overlay pass used to walk the whole entity map to find the few pads (none in
  // most flight).
  const padEntities = [];
  const chipEntities = [];
  let padMembership = NaN;
  let padPassesSinceWalk = Infinity;
  const PAD_REWALK_PASSES = 30;
  function refreshPadEntities() {
    const index = entityIndexObject(state);
    const membership = index && Number.isFinite(index.classifiableVersion) ? index.classifiableVersion
      : index && Number.isFinite(index.version) ? index.version
        : -1 - (Array.isArray(state.entityList) ? state.entityList.length : (state.entities.size || 0));
    padPassesSinceWalk += 1;
    if (membership === padMembership && padPassesSinceWalk < PAD_REWALK_PASSES) return;
    padMembership = membership;
    padPassesSinceWalk = 0;
    padEntities.length = 0;
    chipEntities.length = 0;
    for (const e of state.entities.values()) {
      if (e && e.data && e.data.swarmFloorPad) padEntities.push(e);
      else if (e?.type === 'pickup' && e.data?.entitlementId != null) chipEntities.push(e);
    }
  }

  function syncPadLabels() {
    padLabelRects.length = 0;
    floorPadDots.count = 0;
    floorPadDots.shop = null;
    // The loading shell covers the HUD: the pad pass under it only restyles elements nobody sees.
    if (loadingShellVisible(document)) return;
    if (!helpers.worldToScreen || typeof state.entities?.values !== 'function') return;
    refreshPadEntities();
    syncChipLabel();
    // No pad in the world and none on the glass: nothing to place, judge or retire.
    if (!padEntities.length && !padNodes.size) return;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    visiblePads.length = 0;
    const player = state.playerId != null ? state.entities.get(state.playerId) : null;
    const selectedPad = padEntities.length ? nearestSwarmFloorPad(state) : null;
    const inArena = state.run?.ruleset === 'swarm' || state.run?.kind === 'survival';
    // Read once, and only when a priced pad is in reach (it gates nothing else).
    let underFire = null;
    const dockPromptLive = dockPromptInRange;

    // The selected till owns the card, including under fire. Only bystanders go quiet.
    let expandedPadId = null;
    let bestExpandDistSq = Infinity;
    let bestExpandPriority = -1;
    padScratch.length = 0;
    for (const e of padEntities) {
      const rec = e && e.data && e.data.swarmFloorPad;
      if (!rec || e.alive === false || !e.pos) continue;
      // The node pass below needs the same pads: park them while this walk also judges
      // expansion eligibility.
      padScratch.push(e);
      const priced = rec.kind != null || Number.isFinite(rec.price);
      if (!priced) continue;
      const armed = Number.isFinite(rec.armedUntil) && rec.armedUntil > now;
      const denied = Number.isFinite(rec.refusedUntil) && rec.refusedUntil > now;
      const selected = e === selectedPad;
      let d2 = 0;
      if (player && player.pos) {
        const dx = e.pos.x - player.pos.x;
        const dz = e.pos.z - player.pos.z;
        d2 = dx * dx + dz * dz;
      }
      const prevNode = padNodes.get(e.id);
      const reach = PAD_TAG_REACH * (prevNode?.near ? 1.15 : 1);
      const inRange = d2 <= reach * reach || selected;
      if (!inRange && !armed && !denied) continue;
      if (underFire === null) underFire = isPlayerUnderFire(state, now, lastPlayerDamageAt);
      if (!selected && !armed && !denied && (underFire || dockPromptLive)) continue;
      const prio = selected ? 3 : denied ? 2 : armed ? 1 : 0;
      if (prio > bestExpandPriority || (prio === bestExpandPriority && d2 < bestExpandDistSq)) {
        bestExpandPriority = prio;
        bestExpandDistSq = d2;
        expandedPadId = e.id;
      }
    }

    const run = state.run;
    const guide = run?.ruleset === 'swarm' && run.phase === 'active' && player?.pos
      && now - roundAt >= 20 && !bossAlive && !liveTeachVerb.mechanic && !teachLaneRect.width && (shopUntil == null || now < shopUntil);
    let bestShop = Infinity;
    for (const e of padScratch) {
      const rec = e && e.data && e.data.swarmFloorPad;
      if (!rec || e.alive === false || !e.pos) continue;
      // An ambient flavor label ("COFFEE HATCH", "ANSEL'S SILL", "CUSTOMS QUEUE"…) is Adventure
      // world texture: the room is the fight, so the arena never builds the node at all. Refusing
      // it here — before creation — keeps the words out of the tree instead of painting them and
      // hiding them with a class (SWARM-LEAK-01, 20_THE_FIRST_HOUR rule 3).
      const priced = rec.kind != null || Number.isFinite(rec.price);
      if (inArena && !priced) {
        const stale = padNodes.get(e.id);
        if (stale) {
          stale.el.parentNode && stale.el.parentNode.removeChild(stale.el);
          if (observedWords.delete(stale.el)) wordObserver.unobserve(stale.el);
          padNodes.delete(e.id);
        }
        continue;
      }
      let node = padNodes.get(e.id);
      if (!node) {
        const el = document.createElement('div');
        el.className = 'sf-fp';
        padLayer.appendChild(el);
        node = { el, lastText: '', denied: null, w: 0, h: 0, seat: { x: 0, y: 0, w: 0, h: 0 } };
        padNodes.set(e.id, node);
        if (wordObserver) {
          observedWords.set(el, node);
          wordObserver.observe(el, { box: 'border-box' });
        }
      }
      node.seen = true;
      const formatted = formatFloorPadLabelCached(rec);
      const selected = e === selectedPad;
      const compact = selected && underFire;
      const title = formatted.title || (typeof rec.label === 'string' ? rec.label : '');
      const text = compact && rec.kind === 'repair' && rec.stock > 0 ? `REPAIR RACK · ${rec.price}` : title;
      const armed = Number.isFinite(rec.armedUntil) && rec.armedUntil > now;
      const denied = Number.isFinite(rec.refusedUntil) && rec.refusedUntil > now;
      const fit = compact ? '' : (rec.kind === 'wall_gun' || rec.kind === 'crate') && typeof rec.fitPreview === 'string'
        ? rec.fitPreview
        : formatted.sub;
      const hint = armed ? (compact ? 'Fly over it.' : 'Cross pad to buy') : !selected ? ''
        : getPromptDevice() === 'touch' ? 'Tap Select'
        : compact ? `${promptLabel('dock')} — ready it` : `${promptLabel('dock')} Select`;
      if (node.lastText !== text || node.lastFit !== fit || node.lastHint !== hint) {
        node.lastText = text;
        node.lastFit = fit;
        node.lastHint = hint;
        node.el.textContent = [text, fit, hint].filter(Boolean).join('\n');
        if (fit || hint) node.el.setAttribute?.('data-fit-preview', '1');
        else node.el.removeAttribute?.('data-fit-preview');
        if (!wordObserver) {
          const lines = node.el.textContent.split('\n');
          node.w = 20 + 8 * Math.max(...lines.map(line => line.length));
          node.h = 10 + 16 * lines.length;
        }
      }
      readPresentedWorldPosition(state, e, _padWorld);
      const s = projectionMemo.project(_padWorld, _padScreen, e);
      // A mirrored point or failed projection is not a bearing to a shop.
      if (!s || s.behind || (s.onScreen === false && s.x === 0 && s.y === 0)) {
        if (node.el.style.display !== 'none') node.el.style.display = 'none';
        if (node.termsVisible) node.el.removeAttribute?.('data-floor-quote');
        node.termsVisible = false;
        continue;
      }
      let near = false;
      if (priced) {
        near = e.id === expandedPadId;
      } else {
        const reach = PAD_NOTE_REACH * (node.near ? 1.2 : 1);
        near = true;
        if (player && player.pos) {
          const dx = e.pos.x - player.pos.x, dz = e.pos.z - player.pos.z;
          near = dx * dx + dz * dz <= reach * reach;
        }
      }
      node.near = near;
      const far = !near && priced;
      const ambient = !priced;
      if (node.far !== far || node.denied !== denied || node.ambient !== ambient) {
        node.far = far; node.denied = denied; node.ambient = ambient;
        node.el.className = 'sf-fp' + (ambient ? ' sf-fp--ambient' : '') + (denied ? ' sf-fp--deny' : '') + (far ? ' sf-fp--far' : '');
      }
      const quiet = !near && !priced;
      const onScreen = s.onScreen !== false;
      if (guide && !onScreen && (shopUntil == null || shop.id === e.id)
          && rec.price > 0 && rec.price <= run.credits && rec.stock !== 0 && swarmFloorPadCanBuy(run, rec)) {
        const distance = rec.kind === 'repair' && player.hull < .4 * player.hullMax ? -1
          : (e.pos.x - player.pos.x) ** 2 + (e.pos.z - player.pos.z) ** 2;
        if (distance < bestShop && Number.isFinite(s.x) && Number.isFinite(s.y)) {
          bestShop = distance;
          shop.x = s.x; shop.y = s.y; shop.id = e.id; shop.price = rec.price;
          floorPadDots.shop = shop;
        }
      }
      const show = !quiet && Number.isFinite(s.x) && Number.isFinite(s.y)
        && (onScreen || (far && (s.x !== 0 || s.y !== 0)));
      const termsVisible = selected && near && show && onScreen;
      if (node.termsVisible !== termsVisible) {
        node.termsVisible = termsVisible;
        if (termsVisible) node.el.setAttribute?.('data-floor-quote', String(e.id));
        else node.el.removeAttribute?.('data-floor-quote');
      }
      // Lean: a far pad's dot is canvas paint, so its element stays out of the layout entirely.
      const nextDisplay = show && !far ? 'block' : 'none';
      if (node.el.style.display !== nextDisplay) node.el.style.display = nextDisplay;
      if (show) {
        node.x = s.x;
        node.y = s.y;
        node.onScreen = onScreen;
        node.priced = priced;
        visiblePads.push(node);
      }
    }
    if (floorPadDots.shop) shopUntil ??= now + 8;
    else if (shopUntil != null) shopUntil = 0;
    for (const [id, node] of padNodes) {
      if (node.seen) { node.seen = false; continue; }
      node.el.parentNode && node.el.parentNode.removeChild(node.el);
      if (observedWords.delete(node.el)) wordObserver.unobserve(node.el);
      padNodes.delete(id);
    }
    if (!visiblePads.length) return;

    // Observer boxes are delivered after layout. Never measure during placement.
    if (padStatics.stale) refreshPadStatics();
    const padW = padStatics.w;
    collectPadHudObstacles();
    if (selectedPad && player?.pos) {
      readPresentedWorldPosition(state, player, _padWorld);
      const pilot = projectionMemo.project(_padWorld, _padScreen, player);
      padObstacles.push({ x: pilot.x - 16, y: pilot.y - 16, w: 32, h: 32 });
    }
    const phoneDeck = padStatics.phoneDeck;

    for (const node of visiblePads) {
      if (node.far) {
        // Far pads render only as tiny world dots — hide if the dot itself falls inside a HUD panel.
        if (!node.onScreen || pointInsideObstacles(node.x, node.y, 12)) {
          if (node.el.style.display !== 'none') node.el.style.display = 'none';
          continue;
        }
        pushPadDot(node);
        continue;
      }

      if (wordObserver && !node.w) {
        node.el.style.opacity = node.op = '0';
        continue;
      }
      // Expanded priced shop card: strictly anchor near its pad (<= 72 px displacement) and NEVER
      // float beside the gauges or under headlines. If no clean seat exists near the pad, hide it.
      if (node.priced && node.w > 0 && node.h > 0) {
        const seat = node.onScreen
          ? seatPadCardNearAnchor({ x: node.x, y: node.y }, { w: node.w, h: node.h }, padObstacles, padBounds, 72)
          : null;
        if (!seat) {
          if (node.el.style.display !== 'none') node.el.style.display = 'none';
          if (node.termsVisible) {
            node.termsVisible = false;
            node.el.removeAttribute?.('data-floor-quote');
          }
          continue;
        }
        node.seat.x = seat.x - node.w / 2;
        node.seat.y = seat.y - node.h / 2;
        node.seat.w = node.w;
        node.seat.h = node.h;
        padObstacles.push(node.seat);
        padLabelRects.push(node.seat);
        placePadNode(node, seat.x, seat.y);
        if (node.op !== '') { node.op = ''; node.el.style.opacity = ''; }
        continue;
      }

      const half = node.w / 2 + 6;
      let px = padW > half * 2 ? Math.min(Math.max(node.x, half), padW - half) : node.x;
      let py = Math.max(node.y - 26, 16);
      let fade = 1;
      if (node.w > 0 && node.h > 0) {
        padBox.x = px - node.w / 2;
        padBox.y = py - node.h / 2;
        padBox.w = node.w;
        padBox.h = node.h;
        const seat = seatOutOfRects(padBox, padObstacles, padBounds);
        px = seat.x + node.w / 2;
        py = seat.y + node.h / 2;
        fade = seat.fade;
        node.seat.x = seat.x;
        node.seat.y = seat.y;
        node.seat.w = node.w;
        node.seat.h = node.h;
        padObstacles.push(node.seat);
        if (phoneDeck ? fade === 1 : fade > 0) padLabelRects.push(node.seat);
      }
      placePadNode(node, px, py);
      const opacity = fade < 1 ? (phoneDeck ? '0' : String(fade)) : '';
      if (node.op !== opacity) { node.op = opacity; node.el.style.opacity = opacity; }
    }
  }

  function retire(n) {
    if (!n || !n.alive) return;
    // A subsequent word can reuse the very same element and size before the next paint.
    // Starting a new observation then still delivers an initial box for that life.
    if (observedWords.delete(n.el)) wordObserver.unobserve(n.el);
    n.alive = false;
    if (n.entry) { ledger.release(n.entry); n.entry = null; }
    if (activeCount > 0) activeCount--;
    n.el.style.display = 'none';
    setText(n.label, '');
    n._sfHudTransform = '';
    n._sfOpacity = '';
    n.stemGeometry = '';
  }

  function spawn(text, cls, wx, wz, targetId, opts) {
    opts = opts || {};
    // Damage numbers honor their toggle; control receipts (hit pips, counters) are feedback the
    // control itself owes the pilot and answer to their own keys.
    if (!opts.controlReceipt && !opts.worldReceipt && (!state.settings || state.settings.gameplay?.damageNumbers === false)) return;
    if (opts.controlReceipt === 'pip' && state.settings?.gameplay?.hitPips === false) return;
    // G16-04: pip marks and control receipts are flat marks; every other word goes through the
    // shared ledger — identical words merge, four at most, lowest priority gives way.
    let entry = null;
    const isPip = /sf-ft--(?:pip|credit-light)/.test(cls);
    if (!opts.controlReceipt && !isPip) {
      let sx = 0, sy = 0;
      if (helpers.worldToScreen && !opts.damage) {
        _ftWorld.x = wx; _ftWorld.y = opts.y || 0; _ftWorld.z = wz;
        const p = shared?.active ? shared.project(_ftWorld, _ftScreen) : helpers.worldToScreen(_ftWorld, _ftScreen);
        if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) { sx = p.x; sy = p.y; }
      }
      // An Adventure world receipt ("+1 Salvage Electronics") is the same receipt as a pickup
      // float, just with a leader line: a second pickup while the first card still reads folds
      // into it ("+2 Salvage Electronics"). It gets a longer window and a wider radius than a
      // combat word, because a swing or a pass can scoop a pair seconds apart.
      const adm = ledger.admit({ text, x: sx, y: sy, priority: floatPriority(cls, { earned: opts.worldReceipt }),
        mergeable: !opts.damage,
        mergeWindowS: opts.worldReceipt ? 6 : undefined,
        mergeRadiusPx: opts.worldReceipt ? 340 : undefined });
      if (adm.action === 'dropped') return;
      if (adm.action === 'merged') {
        const merged = adm.entry.node;
        // The merged card hangs off the freshest body it counts, not the first one's stale spot.
        if (merged && opts.worldReceipt) {
          merged.wx = wx; merged.wy = opts.y || 0; merged.wz = wz;
          merged.life = Math.max(merged.life, opts.life || 0);
          merged.age = 0;
        }
        return merged || undefined;
      }
      entry = adm.entry;
    }
    // T12: the pool steal is priority-aware — background noise dies before it evicts a number
    // the pilot is reading, and player-relevant words always find a home.
    const priority = floatPriority(cls, { earned: opts.worldReceipt });
    const playerRelevant = floatingTextPlayerRelevant(cls, opts);
    const pick = selectFloatingTextSlot(nodes, { head, priority, playerRelevant });
    if (pick.index < 0) {
      if (entry) { ledger.release(entry); }
      return undefined;
    }
    let n = nodes[pick.index];
    head = (pick.index + 1) % POOL;
    if (n.alive) retire(n);
    activeCount++;
    n.alive = true; n.age = 0; n.life = opts.life || 0.95;
    n.entry = entry; n.w = 0; n.h = 0; n.sizePending = !isPip;
    if (entry) {
      entry.node = n;
      entry.refresh = (t) => { setText(n.label, t); n.age = 0; if (!wordObserver) n.sizePending = true; };
      entry.evict = () => { entry.node = null; n.entry = null; retire(n); };
    }
    n.priority = priority;
    n.playerRelevant = playerRelevant;
    n.offScreen = false;
    n.targetId = targetId != null ? targetId : null;
    n.entity = targetId != null ? state.entities.get(targetId) : null;
    n.generation = opts.generation ?? n.entity?.occupantGeneration;
    n.wy = opts.y || 0;
    n.damage = opts.damage || 0;
    n.damageClass = opts.damageClass || null;
    n.chipValue = opts.chipValue === true;
    n.scrap = opts.scrap || 0;
    n.awardUnit = opts.awardUnit;
    n.worldReceipt = opts.worldReceipt === true;
    n.light = opts.controlReceipt === 'credit';
    n.calm = opts.calm === true;
    n.credit = false;
    n.wx = wx; n.wz = wz;
    n.vy = -(opts.vy != null ? opts.vy : 48);      // px/s rise
    n.vx = isPip || n.chipValue || n.scrap || n.light || opts.controlReceipt === 'hitmark' ? 0 : (Math.random() - 0.5) * 26;
    n.oy = opts.oy || 0;                            // birth offset — a callout can open clear of the hit number
    // Control receipts are flat marks — the rise animation belongs to damage numbers.
    n.el.className = 'sf-ft ' + cls + (n.worldReceipt ? ' sf-ft--world-receipt' : '');
    setText(n.label, text);
    n.el.style.display = 'block';
    n.el.style.opacity = n.worldReceipt || n.light || (wordObserver && !isPip) ? '0' : '1';
    if (wordObserver && !isPip) {
      observedWords.set(n.el, n);
      wordObserver.observe(n.el, { box: 'border-box' });
    }
    n.el.style.transform = 'translate3d(0,0,0) translate(-50%,-50%)';
    n._sfHudTransform = 'translate3d(0,0,0) translate(-50%,-50%)';
    n._sfOpacity = n.el.style.opacity;
    // The element sits at the origin again: the half-pixel gate must not hold a previous life's seat.
    n._lwx = NaN; n._lwy = NaN; n._lws = NaN;
    n.x = 0; n.y = 0;
    return n;
  }

  // ---- event hooks ----------------------------------------------------------------------------
  function dmgColor(p) {
    if (p.isPlayer) return 'sf-ft--player';
    if (p.brokeShield || p.kind === 'shield') return 'sf-ft--shield';
    return 'sf-ft--hull';
  }
  // FB-019: the hit pip is a control receipt, not a damage number — it paints a three-state
  // layer mark (ring = shield, diamond = armor, solid square = hull; the damageIndicators
  // geometry, ~10px, drawn via the pooled node's shared svg) at the impact for 120 ms, gated
  // by the same 40 ms per-target gap the layer voice uses so eye and ear agree. It answers its
  // own gameplay.hitPips key and stays lit when damage numbers are off. flashReduce holds the
  // mark longer at lower brightness instead of flashing it.
  const pipBook = new Map();
  const hitMarkBook = Object.create(null);
  on('combat:damage', (p) => {
    if (!p) return;
    const amount = Number.isFinite(p?.applied) ? p.applied : Number(p?.amount) || 0;
    const playerCaused = p.attackerId === state.playerId
      || (p.provenance && p.provenance.actorId === state.playerId);
    const onPlayer = p.targetId === state.playerId || p.isPlayer === true;
    if (onPlayer && amount > 0 && Number.isFinite(state.simTime)) {
      lastPlayerDamageAt = state.simTime;
    }
    const occupant = p.targetId != null ? state.entities.get(p.targetId) : null;
    const generation = p.targetGeneration ?? occupant?.occupantGeneration;
    const e = generation === occupant?.occupantGeneration ? occupant : null;
    const impact = p.pos || p.hitPoint || e?.pos;
    if (!impact) return;
    const { x: wx, z: wz, y = 0 } = impact;
    if (playerCaused && !onPlayer && p.targetId != null) {
      const layerWord = damageLayer(p) || (p.brokeShield ? 'shield' : null);
      let life = pipBook.get(p.targetId);
      if (!life || life.generation !== generation) {
        life = { generation, layers: Object.create(null) };
        pipBook.set(p.targetId, life);
      }
      if (layerWord && admitLayerVoice(life.layers, 'pip', layerWord, (state.simTime || 0) * 1000)) {
        if (wx != null) {
          const calm = state.settings?.accessibility?.flashReduce === true;
          // The shape rides the class (sf-ft--pip-shield/armor/hull reveals the matching drawn
          // mark); the pip itself carries no words.
          spawn('', `sf-ft--pip sf-ft--pip-${layerWord}${calm ? ' sf-ft--pip-calm' : ''}`,
            wx, wz, null,
            { life: calm ? 0.18 : 0.12, vy: 0, y, controlReceipt: 'pip' });
        }
      }
    }
    // fh2-refvid-07 §A7 hit marker: a confirmed player hit flashes at the AIM point (the
    // lead-mirrored aim the guns use), beside the impact pip above — same event, same 40 ms
    // admission, no new gameplay information. A settled-set pistol answers to hitPips too.
    if (playerCaused && !onPlayer && amount > 0 && state.settings?.gameplay?.hitPips !== false
      && admitLayerVoice(hitMarkBook, 'aim', 'hit', (state.simTime || 0) * 1000)) {
      const lead = state.player?.aimLead;
      if (Number.isFinite(lead?.aimX) && Number.isFinite(lead?.aimZ)) {
        const calm = state.settings?.accessibility?.flashReduce === true;
        spawn('', 'sf-ft--hitmark sf-ft--critical' + (calm ? ' sf-ft--pip-calm' : ''),
          lead.aimX, lead.aimZ, null, { life: calm ? 0.3 : 0.18, vy: 0, y: lead.aimY, controlReceipt: 'hitmark' });
      }
    }
    if (amount <= 0 || state.settings?.gameplay?.damageNumbers === false) return;
    const playerHit = p.targetId === state.playerId;
    if (state.run?.ruleset === 'swarm' && !playerHit && p.attackerId !== state.playerId
      && p.provenance?.actorId !== state.playerId) return;
    if (wx == null) return;
    const cls = playerHit ? 'sf-ft--player' : dmgColor(p);
    // Shotgun pellets and rapid hits share one burst total per hull/layer. The initial hit
    // appears immediately; aggregation never delays damage acknowledgement. A hit folds into
    // the live number while it is still young (age <= 0.45 of its 0.72 s life), so steady fire
    // reads as one climbing total instead of a stack of four labels. The fold restarts the
    // label's age, which restarts its pop and keeps the one total alive while the fire lasts;
    // a hit after a 0.45 s lull starts the next number.
    for (const n of nodes) {
      if (!n.alive || n.damageClass !== cls || n.age > 0.45 || !n.damage) continue;
      // Without a generation, match the same object or a hit near the swept hull's
      // final position. The label stays at the previous impact as the hull moves.
      if (p.targetId == null || n.targetId !== p.targetId || n.generation !== generation) continue;
      if (generation == null && !(e && n.entity === e)) {
        if (e || !n.entity || n.entity.alive !== false) continue;
        const last = n.entity.pos;
        if (Math.abs(wx - (last?.x ?? n.wx)) + Math.abs(wz - (last?.z ?? n.wz)) > 2 * (n.entity.radius || 40) + 40) continue;
      }
      n.damage += amount;
      setText(n.label, Math.round(n.damage));
      n.el.className = 'sf-ft ' + cls + (n.damage >= 25 ? ' sf-ft--big' : '');
      if (!wordObserver) n.sizePending = true;
      n.age = 0;
      // A new hit advances the burst total. Motion alone never moves an impact.
      n.wx = wx; n.wy = y; n.wz = wz;
      if (n.entry) ledger.touch?.(n.entry);
      return;
    }
    const big = amount >= 25 || p.killing;
    spawn(String(Math.round(amount)), cls + (big ? ' sf-ft--big' : ''), wx, wz, p.targetId,
      { life: big ? 0.95 : 0.72, vy: big ? 58 : 42, damage: amount, damageClass: cls, generation, y,
        playerHit, playerCaused });
  }, { presentation: true });
  // Light enemies have no hull to hang a number on: the battle system sends a few totals, a few times a second.
  on('light:hurt', (p) => {
    for (const g of p?.groups || []) {
      const amount = Math.round(g.amount);
      if (!(amount > 0)) continue;
      // At most a handful on the glass: past that a total grows the nearest number already up.
      let live = 0, near = null, nearD2 = Infinity;
      for (const n of nodes) {
        if (!n.alive || n.damageClass !== 'sf-ft--light') continue;
        live++;
        const d2 = (n.wx - g.x) ** 2 + (n.wz - g.z) ** 2;
        if (d2 < nearD2) { nearD2 = d2; near = n; }
      }
      if (live >= LIGHT_NUMBERS_ON_SCREEN) {
        near.damage += amount;
        setText(near.label, Math.round(near.damage));
        near.el.className = 'sf-ft sf-ft--hull' + (near.damage >= 100 ? ' sf-ft--big' : '');
        if (!wordObserver) near.sizePending = true;
        // It keeps its place and its life, so steady fire opens fresh totals instead of one that
        // hops about and climbs for ever.
        continue;
      }
      const big = amount >= 100;
      spawn(String(amount), 'sf-ft--hull' + (big ? ' sf-ft--big' : ''), g.x, g.z, null,
        { life: 0.72, vy: 42, damage: amount, damageClass: 'sf-ft--light', playerCaused: true });
    }
  }, { presentation: true });
  // Weak-point hit (BP-02): a player shot landed in the target's exposed subsystem arc. Callout at the
  // captured hit point so the bonus reads as skill even after the victim moves.
  // The callout rises faster than the damage numbers (42-58 px/s) so the two never stack on the
  // same hull — the skill read climbs clear of the arithmetic.
  on('combat:weakPointHit', (p) => {
    const spec = weakPointFloatingTextSpec(p);
    if (!spec) return;
    // Accent the existing callout; combat:damage remains the sole damage-number receipt.
    // The -16 px birth offset plus the faster rise keep the skill read clear of the number.
    spawn(spec.text, spec.cls, p.pos.x, p.pos.z, null, { y: p.pos.y, life: 1.0, vy: 66, vx: 18, oy: -16 });
  });
  // Direct-to-cargo mining never fires pickup:collected, so this is the only on-screen yield
  // receipt — always name the commodity (bare "+1" is opaque; cargo hold is the real ledger).
  on('mining:yield', (p) => {
    const reported = miningYieldReportedAmount(p);
    if (!p || !p.pos || !(reported > 0)) return;
    if (p.minerId != null && p.minerId !== state.playerId) return;
    const def = CMDTY_BY_ID.get(p.commodityId);
    const name = def ? def.name : (p.commodityId || 'Ore');
    const cat = def ? def.category : '';
    const cls = (cat === 'raw ore' || cat === 'crystal') ? 'sf-ft--ore'
      : cat === 'exotic' ? 'sf-ft--exotic'
      : 'sf-ft--pickup';
    const rich = p.richCore ? ' sf-ft--big' : '';
    spawn('+' + reported + ' ' + name, cls + rich, p.pos.x, p.pos.z, null, {
      y: p.pos.y,
      life: p.richCore ? 1.35 : 1.05,
      vy: p.richCore ? 48 : 40,
    });
  });
  on('loot:drop', (p) => { if (p && p.pos && p.credits > 0) spawn('+' + p.credits + ' cr', 'sf-ft--credits', p.pos.x, p.pos.z, null, { y: p.pos.y, life: 1.4, vy: 36 }); });
  // Combat ore a full hold refused pays credits (combat.arcadeLoot): show the payout where it landed.
  on('loot:overflowConverted', (p) => {
    if (p && p.pos && p.credits > 0) spawn('+' + p.credits + ' cr', 'sf-ft--credits', p.pos.x, p.pos.z, null, { y: p.pos.y, life: 1.2, vy: 38 });
  });
  // A rated trick mints its claim chit at the contact site — mark the mint so the payout reads
  // where it happened, not only when the chit is later scooped.
  on('loot:drop', (p) => {
    if (!p || !p.pos || !Array.isArray(p.items)) return;
    const rights = salvageRightsItemsOf(p.items).reduce((n, it) => n + (Number(it.salvageRights) || 0), 0);
    if (rights > 0) spawn(salvageRightsGainText(rights, state), 'sf-ft--rights', p.pos.x, p.pos.z, null, { y: p.pos.y, life: 1.4, vy: 36 });
  });
  // Dash feedback is pure world VFX (violet afterburner burst in render/vfx.js) — no floating
  // "DASH" label; word-pop combat juice reads as arcade-corny for a thruster impulse.

  // ---- bounty / kill credits ----------------------------------------------------------------
  on('entity:killed', (p) => {
    if (!p || !p.pos || !p.bountyCr || p.killerId !== state.playerId) return;
    // The impact HUD owns the body-local bounty pop; this is the ledger toast.
    const label = (p.victimClass === 'capital' || p.victimClass === 'large') ? 'Capital Destroyed' : 'Enemy Destroyed';
    bus.emit('toast', { text: label + ' · +' + p.bountyCr + ' CR', kind: 'credits', ttl: 3.5 });
  }, { presentation: true });

  // ---- scrap chip value + confirmed collect credit (fh2-refvid-07 §A7) ------------------------
  // A single label follows the chip under the sight, or the closest homing
  // chip. This reuses the pad census instead of searching the world each frame.
  let chipLabel = null, awardLabel = null;
  function syncChipLabel() {
    if (!chipEntities.length && !chipLabel) return;
    const sight = state.input?.aimWorld;
    const ship = state.entities?.get(state.playerId)?.pos;
    let selected = null, best = Infinity, value = 0;
    for (const e of chipEntities) {
      if (!e.pos || e.alive === false || state.entities.get(e.id) !== e) continue;
      const amount = scrapChipValue(state, e);
      if (!amount) continue;
      const dx = e.pos.x - sight?.x, dz = e.pos.z - sight?.z;
      const dist = dx * dx + dz * dz;
      const radius = Math.max(1, e.radius || 0);
      let score;
      if (dist <= radius * radius) score = -1 / (1 + dist);
      else if (ship && e.data.combatLoot && state.simTime >= e.data.homeAt) {
        score = (e.pos.x - ship.x) ** 2 + (e.pos.z - ship.z) ** 2;
      } else continue;
      if (score < best) { best = score; selected = e; value = amount; }
    }
    if (chipLabel?.alive && chipLabel.chipValue) {
      if (selected && chipLabel.entity === selected && chipLabel.generation === selected.occupantGeneration) { chipLabel.age = 0; return; }
      retire(chipLabel);
    }
    chipLabel = selected && spawn(value + ' Scrap', 'sf-ft--credits sf-ft--chip-value',
      selected.pos.x, selected.pos.z, selected.id, { controlReceipt: 'chip', chipValue: true, oy: -18, vy: 0 });
  }
  function showAward(amount, unit, combat = true) {
    const player = state.entities?.get?.(state.playerId);
    if (!player?.pos || player.alive === false || !(amount > 0)) return;
    if (awardLabel?.alive && awardLabel.awardUnit === unit && awardLabel.entity === player
        && awardLabel.generation === player.occupantGeneration && awardLabel.age <= (combat ? .38 : .15)) {
      awardLabel.scrap += amount;
      setText(awardLabel.label, '+' + awardLabel.scrap + ' ' + unit);
      awardLabel.age = 0;
      if (!wordObserver) awardLabel.sizePending = true;
      return;
    }
    if (combat && awardLabel?.alive && awardLabel.awardUnit) retire(awardLabel);
    readPresentedWorldPosition(state, player, _ftWorld);
    awardLabel = spawn('+' + amount + ' ' + unit, 'sf-ft--credits', _ftWorld.x, _ftWorld.z, player.id,
      { y: _ftWorld.y, controlReceipt: 'scrap', scrap: amount, awardUnit: unit, life: .73, oy: -36, vy: 22 });
    if (awardLabel) awardLabel.credit = true;
  }
  on('run:awarded', p => {
    if (scrapAwardText(p)) showAward(Math.floor(p.credits), 'Scrap', false);
  });
  on('presentation:rewardLanded', p => {
    if (p?.playerId !== state.playerId) return;
    // The level meter already shows XP. Use one line at the intake, even
    // for a chain kill. A cohort with no cash can still visibly pay XP.
    if (p.credits >= 1) showAward(Math.floor(p.credits), p.wallet === 'run' ? 'Scrap' : 'cr');
    else if (p.xp >= 1) showAward(Math.floor(p.xp), 'XP');
  });

  // The light where credits were picked up. It is its own flat mark, not part of the '+N cr' word: the
  // word can merge into a neighbour, lose its seat or be switched off, and the pickup still landed
  // here. It costs one pooled mark with no blur, so it is the same at every graphics quality.
  // Reduced flash holds it dim and even for longer; the envelope lives in update().
  const CREDIT_SEAT_WU = 12;
  function lightCreditSeat(x, y = 0, z) {
    const calm = state.settings?.accessibility?.flashReduce === true;
    // Chips landing on one spot share one light, so a scooped pile never stacks into a glare.
    for (const n of nodes) {
      if (!n.alive || !n.light || Math.hypot(n.wx - x, n.wy - y, n.wz - z) > CREDIT_SEAT_WU) continue;
      n.wx = x; n.wy = y; n.wz = z; n.age = 0;
      return;
    }
    spawn('', 'sf-ft--credit-light', x, z, null,
      { y, life: calm ? 0.6 : 0.34, vy: 0, calm, controlReceipt: 'credit' });
  }

  // ---- pickup collected (ore / cargo / module) ----------------------------------------------
  on('pickup:collected', (p) => {
    if (!p || p.collectorId !== state.playerId) return;
    // A run scrap chip's collect line is the confirmed award above ('+N Scrap'); the generic
    // '+N cr' receipt would double it and claim credit a settled chip never confirmed.
    if (isCreditChipPickup(p) && (state.run?.ruleset === 'swarm' || state.run?.kind === 'survival')) return;
    const spec = pickupFloatingTextSpec(p);
    if (!spec || !p.pos) return;
    if (!Number.isFinite(p.pos.x) || !Number.isFinite(p.pos.z)) return;
    const worldReceipt = isAdventureFlight(state)
      && document.documentElement?.dataset?.sfMobileFlight !== '1';
    const credit = spec.cls === 'sf-ft--credits';
    if (credit) lightCreditSeat(p.pos.x, p.pos.y, p.pos.z);
    const word = spawn(spec.text, spec.cls, p.pos.x, p.pos.z, null, {
      y: p.pos.y, worldReceipt, life: worldReceipt ? 2.2 : 1.2, vy: 38, oy: credit && !worldReceipt ? -18 : 0,
    });
    if (word && credit) word.credit = true;
  });

  // ---- faction rep changes ------------------------------------------------------------------
  on('faction:repChanged', (p) => {
    if (!p || !p.delta) return;
    // Standing a charged collision just moved reads on the law card's receipt, not as its own toast.
    if (lawStandingFoldFor(bus).take(state.simTime, p)) return;
    const kind = p.delta > 0 ? 'good' : 'danger';
    bus.emit('toast', { text: factionRepToastText(state, p), kind, ttl: 3.5 });
  });

  // ---- comms log (was emit-only: rescue acks, survey/rumor lines, cargo barks) -----------------
  const commsLogUnsubscribe = bindCommsLogToasts(bus);
  if (typeof commsLogUnsubscribe === 'function') unsubscribers.push(commsLogUnsubscribe);

  // ---- economy events (market alerts) -------------------------------------------------------
  on('economy:eventStarted', (p) => {
    if (!p) return;
    if (!shouldToastMarketAlert(state)) return;
    const cmdty = CMDTY_BY_ID.get(p.commodityId);
    const station = STATION_BY_ID.get(p.stationId);
    const cmdtyName = cmdty ? cmdty.name : (p.commodityId || 'Unknown');
    const stationName = station ? station.name : (p.stationId || 'Unknown');
    const typeLabel = p.type ? p.type.toUpperCase() : 'EVENT';
    const kind = (p.type === 'shortage' || p.type === 'blockade' || p.type === 'piracy') ? 'warn' : 'info';
    bus.emit('toast', { text: 'MARKET ALERT: ' + cmdtyName + ' ' + typeLabel + ' at ' + stationName, kind, ttl: 5 });
  });

  // No receipt when a market event ends: the payload carries only an id, so the line could not say
  // which commodity or station it meant. The start alert above is the one that names them.

  // Session boundary (SF-283): pooled floats live when a save loads or a new run starts were
  // minted by the pre-save session — retire them rather than letting them finish their drift
  // over the restored scene at stale world anchors.
  for (const name of ['save:loaded', 'game:new', 'game:newGame']) {
    on(name, () => {
      projectionMemo.invalidate();
      lastPlayerDamageAt = -Infinity;
      padMembership = NaN;
      chipEntities.length = 0;
      pipBook.clear();
      delete hitMarkBook['aim:hit'];
      for (const n of nodes) retire(n);
    });
  }

  // Spawn-pop: numbers arrive on the system's snap spring (ORRERY §3.5 — stiffness 420, damping
  // 38, mass 1), computed closed-form from the spring's step response so the per-frame transform
  // stays the single owner of motion: the numeral lands at 1.3, overshoots just under its rest
  // size once, and settles — one snap, never a bare ease. Driven here (not via a CSS keyframe)
  // because the per-frame transform update already owns the element's transform — folding the
  // scale in keeps a single source of truth and never fights the position transform. A folded
  // hit resets n.age, so the one climbing total punches again from the spring's landing.
  const SNAP_W = Math.sqrt(420);            // natural frequency ≈ 20.494
  const SNAP_ZETA = 38 / (2 * SNAP_W);      // ≈ 0.927 — the preset's one-overshoot damping
  const SNAP_WD = SNAP_W * Math.sqrt(1 - SNAP_ZETA * SNAP_ZETA);
  const SNAP_DECAY = SNAP_ZETA * SNAP_W;
  const SNAP_RATIO = SNAP_DECAY / SNAP_WD;
  function popScale(age) {
    if (age <= 0) return 1.3;
    const t = Math.min(age, 1.2);
    return 1 + 0.3 * Math.exp(-SNAP_DECAY * t)
      * (Math.cos(SNAP_WD * t) + SNAP_RATIO * Math.sin(SNAP_WD * t));
  }

  // Reduced motion on a JS-owned motion path cannot be cut by a CSS guard, so the surface reads
  // the switches itself — the same pattern chartScreen.js and uiRoot.js use. All three are honoured:
  // settings.video.motionReduce (the runtime contract accessibility.js resolves and keeps in sync
  // with the html.sf-reduce-motion class), the class itself for paths that set it directly (the
  // kit lab's ?motion=reduce). The OS flag is never read here: the Motion setting decides.
  function motionReduced() {
    if (state.settings?.video?.motionReduce) return true;
    const el = typeof document !== 'undefined' ? document.documentElement : null;
    if (el && typeof el.matches === 'function' && el.matches('html.sf-reduce-motion')) return true;
    return false;
  }

  // Reserve the presented hull once per damage pass. Hit pips stay at impact.
  function withPilotClearance(obstacles) {
    const player = state.entities.get(state.playerId);
    if (!player?.pos || player.alive === false) return obstacles;
    readPresentedWorldPosition(state, player, _padWorld);
    const pilot = projectionMemo.project(_padWorld, _padScreen, player);
    if (!pilot?.onScreen || pilot.behind) return obstacles;
    pilotBox.x = pilot.x - pilotBox.w / 2;
    pilotBox.y = pilot.y - pilotBox.h / 2;
    damageObstacles.length = 0;
    for (const rect of obstacles) damageObstacles.push(rect);
    damageObstacles.push(pilotBox);
    return damageObstacles;
  }

  function update(dt) {
    if (!shared) projectionMemo.begin(helpers?.worldToScreen, state);
    // Pad labels are persistent furniture — they keep reading while the transient pool is
    // empty, so this pass is never gated on activeCount.
    syncPadLabels();
    if (activeCount <= 0) return;
    if (!helpers.worldToScreen) return;
    // Viewport for the edge-overshoot fade — the same measures worldToScreen maps NDC against.
    const { width: vw, height: vh } = projectionMemo;
    const obstacles = avoid.get();
    let damageRects = null;
    const reduced = motionReduced();
    for (let i = 0; i < POOL; i++) {
      const n = nodes[i];
      if (!n.alive) continue;
      n.age += dt;
      if (n.age >= n.life) { retire(n); continue; }
      // follow the entity if it still exists, else stay at the world point. A dead or
      // recycled entity must not carry the float — entities.get confirms it is still the
      // live occupant for its id, and a stripped pos falls back to the recorded anchor.
      const live = !n.damage && n.entity?.pos && n.entity.alive !== false
        && n.entity.occupantGeneration === n.generation && state.entities.get(n.targetId) === n.entity;
      if (n.chipValue && !live) { retire(n); continue; }
      if (live) {
        readPresentedWorldPosition(state, n.entity, _ftWorld);
        n.wx = _ftWorld.x; n.wy = _ftWorld.y; n.wz = _ftWorld.z;
      } else {
        _ftWorld.x = n.wx; _ftWorld.y = n.wy; _ftWorld.z = n.wz;
      }
      const s = projectionMemo.project(_ftWorld, _ftScreen, live ? n.entity : null);
      n.offScreen = !s || s.onScreen === false;
      if (!s) { n.el.style.opacity = n._sfOpacity = '0'; continue; }
      const t = n.age / n.life;
      // Reduced motion: a fold rewinds age on every hit, so a damage total holds still instead of creeping and snapping back.
      // A credit pickup's word holds at its seat too, just above its light.
      const still = reduced && (n.damage > 0 || (n.credit && !n.worldReceipt));
      const rise = n.worldReceipt ? -45 : n.vy * n.age + n.oy;
      const riseY = still ? n.oy : rise;
      const drift = n.worldReceipt || still ? 0 : n.vx * n.age;
      const sc = n.worldReceipt || n.chipValue || n.calm || reduced ? 1 : popScale(n.age);
      // G16-04: a word never sits in the Swarm centre column or over a HUD corner panel — slide it to
      // the nearest clear seat, or dim it to 35% when there is none.
      // Hosts without ResizeObserver reserve a conservative text box.
      if (!wordObserver && n.sizePending) {
        n.w = 12 + 9 * n.label.textContent.length;
        n.h = 22;
        n.sizePending = false;
      }
      const side = n.worldReceipt && s.x + n.w + 28 > vw ? -1 : 1;
      const across = n.worldReceipt ? side * (n.w / 2 + 22)
        : n.scrap ? (s.x > vw / 2 ? -32 : 32) : drift;
      let px = s.x + across, py = s.y + riseY, seatFade = 1;
      if (n.entry) { n.entry.x = px; n.entry.y = py; }
      if (n.w > 0 && n.h > 0) {
        // The crowd's totals keep out of the pilot's way in every mode; in Swarm every number does.
        const light = n.damageClass === 'sf-ft--light';
        let rects = obstacles, w = n.w, h = n.h;
        if (light || (n.damage && state.run?.ruleset === 'swarm')) {
          damageRects ??= withPilotClearance(obstacles);
          rects = damageRects;
          w *= sc; h *= sc;
        }
        const seat = seatOutOfRects({ x: px - w / 2, y: py - h / 2, w, h }, rects, { w: vw, h: vh });
        px = seat.x + w / 2; py = seat.y + h / 2; seatFade = seat.fade;
        // A total with no clear seat is left out rather than printed dim over the ship.
        if (light && seat.fade < 1) seatFade = 0;
      }
      // Written only after a half-pixel move or a visible scale step; the string is built then.
      const qs = Math.round(sc * 200) / 200;
      if (!n._sfHudTransform || labelMoved(n, px, py) || qs !== n._lws) {
        n._lwx = px; n._lwy = py; n._lws = qs;
        const nextTransform = `translate3d(${Math.round(px * 10) / 10}px,${Math.round(py * 10) / 10}px,0) translate(-50%,-50%) scale(${qs})`;
        if (n._sfHudTransform !== nextTransform) {
          n._sfHudTransform = nextTransform;
          n.el.style.transform = nextTransform;
        }
      }
      if (n.worldReceipt && n.w > 0 && n.h > 0 && s.onScreen) {
        const left = px - n.w / 2;
        const top = py - n.h / 2;
        const x = Math.max(3, Math.min(n.w - 3, s.x - left));
        const y = Math.max(3, Math.min(n.h - 3, s.y - top));
        const dx = s.x - left - x;
        const dy = s.y - top - y;
        const length = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx).toFixed(3);
        const visible = length <= 120 && seatFade === 1;
        const geometry = `${Math.round(x)}/${Math.round(y)}/${Math.round(length)}/${angle}/${visible}`;
        if (n.stemGeometry !== geometry) {
          n.stemGeometry = geometry;
          n.mark.style.setProperty('--stem-x', `${Math.round(x)}px`);
          n.mark.style.setProperty('--stem-y', `${Math.round(y)}px`);
          n.mark.style.setProperty('--stem-length', `${Math.round(length)}px`);
          n.mark.style.setProperty('--stem-angle', `${angle}rad`);
          n.mark.style.setProperty('--stem-visibility', visible ? 'visible' : 'hidden');
        }
      }
      // Edge-overshoot fade (was a binary onScreen gate): a float straddling the frustum edge
      // strobed between its fade value and 0 every frame as onScreen flipped. It now dims over
      // ~12% of the viewport past each edge. A failed projection — non-finite coords or the
      // {0,0} sentinel — still paints nothing.
      let nextOpacity = '0';
      const ex = s.x + drift;
      const ey = s.y + riseY;
      if (n.worldReceipt) {
        if (s.onScreen && Number.isFinite(s.x) && Number.isFinite(s.y) && seatFade === 1) {
          const enter = reduced ? 1 : Math.min(1, n.age / 0.12);
          nextOpacity = String(enter * Math.min(1, (n.life - n.age) / 0.32));
        }
      } else if (Number.isFinite(ex) && Number.isFinite(ey)
        && (s.onScreen !== false || s.x !== 0 || s.y !== 0)) {
        const overX = Math.max(0, Math.abs(ex - vw * 0.5) - vw * 0.5) / (vw * 0.12);
        const overY = Math.max(0, Math.abs(ey - vh * 0.5) - vh * 0.5) / (vh * 0.12);
        const over = Math.max(overX, overY);
        const glow = n.calm ? 0.5 * Math.min(1, (1 - t) / 0.3) : 1 - t * t;
        nextOpacity = String(over >= 1 ? 0 : glow * (1 - over) * seatFade);
      }
      if (n.sizePending || s.behind) nextOpacity = '0';
      // Lean: opacity to the hundredth a pixel can show, so a fading word is not a new string a frame.
      if (nextOpacity !== '0') nextOpacity = String(Math.round(Number(nextOpacity) * 100) / 100);
      if (n._sfOpacity !== nextOpacity) {
        n._sfOpacity = nextOpacity;
        n.el.style.opacity = nextOpacity;
      }
    }
  }

  return {
    update,
    getFloorPadLabelRects: () => padLabelRects,
    /** Lean: far floor-pad dots for the marker canvas ({ count, dots }). */
    floorPadDots,
    _activeCount() { return activeCount; },
    destroy() {
      for (const unsubscribe of unsubscribers.splice(0)) {
        try { unsubscribe(); } catch (_) { /* bus teardown is best effort */ }
      }
      for (const n of nodes) retire(n);
      wordObserver?.disconnect();
      padStaticsObserver?.disconnect?.();
      padStaticsWin?.removeEventListener?.('resize', markPadStaticsStale);
      for (const node of padNodes.values()) {
        node.el.parentNode && node.el.parentNode.removeChild(node.el);
      }
      padNodes.clear();
      if (padLayer.parentNode) padLayer.parentNode.removeChild(padLayer);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
    },
  };
}

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = STYLE_ID;
  // ORRERY lease (design/frontend/ORRERY.md §3): transient combat text speaks in the system's
  // voices only — numerals in the Archivo tabular face (--dp-face-numeral, never mono), colours
  // from the --dp-* root. The temperature grammar: cool ice = the shield reading (data in
  // motion), phosphor = the plain reading, warm lamp = money you earned and the skill callout,
  // danger red = damage taken (threat only). Legibility over the world is the one sanctioned
  // black keyline (--dp-text-legible), never a coloured glow.
  s.textContent = `
  /* Layering (ARCHITECTURE §1.2 via src/ui/AGENTS.md): floats are world-anchored transients, so
     they live in the z11–14 band with the lock diamond, lead pip and damage markers — never above
     the prompt deck (z20) or a decision ladder. */
  #sf-floattext { position:absolute; inset:0; pointer-events:none; z-index:14; overflow:hidden; }
  .sf-ft { position:absolute; left:0; top:0; transform:translate3d(0,0,0) translate(-50%,-50%);
    font-family:var(--dp-face-numeral, var(--dp-face-read, "Archivo", sans-serif));
    font-weight:620; font-variant-numeric:tabular-nums lining-nums;
    font-size:16px; letter-spacing:.01em; white-space:nowrap; will-change:transform,opacity;
    text-shadow:0 0 6px rgb(0 0 0 / .92), var(--dp-text-legible, 0 1px 0 rgb(0 0 0 / .5)); }
  .sf-ft--hull { color:var(--dp-phos, #dfeeff); }
  /* FB-019 hit pips — control receipts, not damage numbers. One drawn mark per layer at the
     impact: ring for shield work, diamond outline for armor bite, solid square for hull — the
     damageIndicators geometry, ~10px. Flat marks, no rise. The layer trio rides the same tokens
     damageIndicators resolves (--dp-ice / --dp-lamp / --dp-danger), so eye and ear agree. */
  .sf-ft--pip { position:absolute; left:0; top:0; line-height:1;
    pointer-events:none; text-shadow:0 0 6px rgb(0 0 0 / .85); will-change:transform,opacity; }
  .sf-ft--pip-shield { color:var(--dp-ice, var(--sf-shield, #39d0ff)); }
  .sf-ft--pip-armor { color:var(--dp-lamp, var(--sf-warn, #ffb35c)); }
  .sf-ft--pip-hull { color:var(--dp-danger, var(--sf-danger, #ff5c5c)); }
  .sf-ft--pip-calm { opacity:.6; }
  /* The shared drawn-shape svg every pooled node carries; the spawn class reveals one shape. */
  .sf-ft-mark { display:none; vertical-align:middle; }
  .sf-ft-mark > svg { display:block; width:100%; height:100%; }
  .sf-ft-shape { display:none; }
  .sf-ft--pip .sf-ft-mark { display:inline-block; width:10px; height:10px; }
  .sf-ft--pip-armor .sf-ft-mark { width:11px; height:11px; }
  .sf-ft--pip-shield .sf-ft-shape-shield,
  .sf-ft--pip-armor .sf-ft-shape-armor,
  .sf-ft--pip-hull .sf-ft-shape-hull { display:block; }
  /* Weak-point callout: the indicator's critical alert ring leads the CRIT word. */
  .sf-ft--critical .sf-ft-mark { display:inline-block; width:13px; height:13px; margin-right:5px; }
  .sf-ft--critical .sf-ft-shape-crit { display:block; }
  .sf-ft--shield { color:var(--dp-ice, #8fcbff); font-size:14px; }
  .sf-ft--player { color:var(--dp-danger, #ff5038); font-size:18px; }
  .sf-ft--big { font-size:24px; }
  .sf-ft--weak { color:var(--dp-lamp, #f2b950); font-size:13px; font-weight:800; letter-spacing:.08em;
    text-shadow:0 0 6px rgb(0 0 0 / .92), var(--dp-text-legible, 0 1px 0 rgb(0 0 0 / .5)); }
  .sf-ft--critical { color:var(--dp-lamp-hot, #ffd98c); font-size:15px; font-weight:900;
    text-shadow:0 0 6px rgb(0 0 0 / .92), var(--dp-text-legible, 0 1px 0 rgb(0 0 0 / .5)); }
  /* Mundane yields read warm bone-dim — the etched family at rest (ORRERY §3.3: rest light is warm
     bone, the cold note is for data in motion). The pick ladder: ore=bone-dim, pickup=ink,
     exotic=phos, credits/bounty=lamp. */
  .sf-ft--ore { color:var(--dp-ink-dim, #b7b4a6); }
  .sf-ft--credits { color:var(--dp-lamp, #f2b950); font-size:15px; }
  .sf-ft--credit-light { color:var(--dp-lamp-hot, #ffd98c); line-height:0; }
  .sf-ft--credit-light .sf-ft-mark { display:block; width:26px; height:26px; }
  .sf-ft--credit-light .sf-ft-shape-credit { display:block; }
  .sf-ft--chip-value { font-size:13px; opacity:.92; }
  .sf-ft--hitmark { color:#fff3d6; }
  .sf-ft--hitmark .sf-ft-mark { width:20px; height:20px; margin-right:0; }
  .sf-ft--exotic { color:var(--dp-phos, #dfeeff); font-size:15px; font-weight:700; }
  .sf-ft--module { color:var(--dp-ink-dim, #b7b4a6); font-size:15px; }
  .sf-ft--rights { color:var(--dp-lamp, #f2b950); font-size:14px; letter-spacing:.05em; }
  .sf-ft--pickup { color:var(--dp-ink, #e8e2d4); font-size:14px; }
  /* A01-04 floor pads — a till's price tag rides its lit body, constant screen size so the pad
     reads from anywhere in the room. Lamp warm (a place you spend) at rest, danger red for the
     sim-timed refusal flash. Same keyline law as the floats; never above the prompt deck. */
  #sf-floorpads { position:absolute; inset:0; pointer-events:none; overflow:hidden; z-index:0; }
  .sf-fp { position:absolute; left:0; top:0; transform:translate3d(0,0,0) translate(-50%,-50%);
    box-sizing:border-box; padding:3px 9px 4px; border-radius:3px;
    font-family:var(--dp-face-read, "Archivo", sans-serif);
    font-weight:700; font-variant-numeric:tabular-nums lining-nums;
    font-size:13px; line-height:1.15; letter-spacing:.07em; white-space:nowrap; will-change:transform;
    color:var(--dp-lamp, #f2b950);
    background:rgb(8 10 14 / .78); border:1px solid rgb(242 185 80 / .42);
    box-shadow:0 0 0 1px rgb(0 0 0 / .45), 0 2px 8px rgb(0 0 0 / .5);
    text-shadow:var(--dp-text-legible, 0 1px 0 rgb(0 0 0 / .5)); }
  .sf-fp[data-fit-preview] { text-align:center; white-space:pre; }
  /* A priced till out of reach: a small lit dot, no words. */
  .sf-fp--far { width:8px; height:8px; padding:0; border-radius:50%; font-size:0; line-height:0;
    overflow:hidden; background:var(--dp-lamp, #f2b950); border-color:rgb(0 0 0 / .55); opacity:.85; }
  .sf-fp--deny { color:var(--dp-danger, var(--sf-danger, #ff5c5c)); border-color:rgb(255 92 92 / .6); }
  `;
  document.head.appendChild(s);
}
