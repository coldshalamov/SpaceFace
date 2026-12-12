// watchlist.js — PQ-183.01 "the watch list". Player-pinned readings rendered as thin lines in the
// HUD receipts channel (watchlistHud.js), never a second HUD and never a toast: pins are continuous
// state, and the attention pass (design/HUD_FLIGHT_ATTENTION.md) routes continuous state to an
// instrument.
//
// Placement follows the screenMemory precedent: `state.ui.watchlist` is UI-owned player state,
// outside the simSnapshot allow-list, so pins cannot drift the 47a replay goldens. Save persistence
// is one additive field (`data.uiWatchlist`) in saveSystem beside uiScreenMemory.
//
// Pin grammar: ONE pin per entity ref. The dossier apron (entityLinks.js) is the only pin affordance —
// every mention is already a door, so the door is where you hang the watch.
//
// Pure and DOM-free: no imports beyond data catalogs, no timers, no sim writes.

import { COMMODITY_BY_ID } from '../data/commodities.js';
import { aceById } from '../data/namedAces.js';
import { marketQuoteValue } from './marketDriverPresenter.js';
import { findContractRecord } from './entityResolver.js';
import { WATCHLIST_MAX, cleanPin, pinKindForRef } from '../save/watchlist.js';
export { WATCHLIST_SCHEMA_VERSION, WATCHLIST_MAX, WATCH_KIND_FOR_TYPE, WATCH_KINDS, pinKindForRef, normalizeWatchlist } from '../save/watchlist.js';

const KIND_WORD = Object.freeze({
  price: 'Price',
  rival: 'Rival',
  deadline: 'Due',
  standing: 'Standing',
});

function finite(value, fallback = 0) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

/** Live pin array. Lazily creates state.ui.watchlist — the same lazy-root pattern screenMemory uses. */
export function watchlistPins(state) {
  if (!state) return [];
  if (!state.ui || typeof state.ui !== 'object') state.ui = {};
  if (!Array.isArray(state.ui.watchlist)) state.ui.watchlist = [];
  return state.ui.watchlist;
}

export function isWatched(state, ref) {
  return watchlistPins(state).some((pin) => pin.ref === ref);
}

/**
 * Toggle one ref. Returns { pinned, reason } — 'full' when the cap is already reached, 'unpinnable'
 * for a ref the watch list does not track. Mutates only state.ui.watchlist; callers emit the
 * receipt and watch:changed.
 */
export function toggleWatchPin(state, ref, { label = '', stationId = null, target = null, direction = null } = {}) {
  const kind = pinKindForRef(ref);
  if (!kind) return { pinned: false, reason: 'unpinnable' };
  const pins = watchlistPins(state);
  const index = pins.findIndex((pin) => pin.ref === ref);
  if (index >= 0) {
    pins.splice(index, 1);
    return { pinned: false, reason: 'removed' };
  }
  if (pins.length >= WATCHLIST_MAX) return { pinned: false, reason: 'full' };
  const pin = cleanPin({
    ref,
    kind,
    label,
    stationId: kind === 'price' ? stationId : null,
    target,
    direction,
    createdAt: finite(state && state.simTime),
  });
  if (!pin) return { pinned: false, reason: 'unpinnable' };
  if (kind === 'price' && pin.stationId) {
    pin.priceAt = marketPriceAt(state, pin.stationId, pin.ref) || null;
  }
  pins.push(pin);
  return { pinned: true, reason: 'added', pin };
}

// ── live readings ────────────────────────────────────────────────────────────────────────────

function marketPriceAt(state, stationId, ref) {
  const commodityId = ref.slice(ref.indexOf(':') + 1);
  const def = COMMODITY_BY_ID.get(commodityId);
  const entry = state && state.economy && state.economy.markets
    && stationId && state.economy.markets[stationId]
    && state.economy.markets[stationId][commodityId];
  if (!entry && !def) return null;
  return marketQuoteValue(entry || null, def || null, 'buy');
}

function fmtClock(secondsLeft) {
  const s = Math.max(0, Math.round(secondsLeft));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
}

/**
 * One watch line's live reading: { kind, label, detail, tone }.
 * tone follows the grammar roles — 'you' a gain, 'foe' a problem, 'calm' neutral.
 * detail is a WORD or short reading, never a second sentence.
 */
export function resolveWatchPin(state, pin) {
  const base = { ref: pin.ref, kind: pin.kind, label: pin.label, detail: '', tone: 'calm' };
  if (!state) return base;

  if (pin.kind === 'price') {
    // A pin taken docked watches that market; a pin taken in flight watches the base listing —
    // honest, and it starts moving the moment the docked market feed exists again.
    const price = pin.stationId
      ? marketPriceAt(state, pin.stationId, pin.ref)
      : Math.round(Number(COMMODITY_BY_ID.get(pin.ref.slice(pin.ref.indexOf(':') + 1))?.basePrice) || 0);
    if (!price) return { ...base, detail: 'no market feed' };
    const pinnedAt = Number(pin.priceAt);
    let delta = '';
    if (Number.isFinite(pinnedAt) && pinnedAt > 0 && price !== pinnedAt) {
      delta = price > pinnedAt ? ' ▲' : ' ▼';
    }
    return { ...base, detail: `${Math.round(price)} cr${delta}`, tone: delta === ' ▲' ? 'you' : delta ? 'foe' : 'calm' };
  }

  if (pin.kind === 'rival') {
    const id = pin.ref.slice(pin.ref.indexOf(':') + 1);
    const ace = aceById(id);
    const mem = state.aceMemory && state.aceMemory[id];
    if (!ace) return { ...base, detail: 'off the books' };
    if (mem && mem.defeated === true) return { ...base, detail: 'defeated', tone: 'calm' };
    if (mem && mem.status) return { ...base, detail: String(mem.status).replace(/_/g, ' '), tone: 'foe' };
    if (mem && Number(mem.kills) > 0) return { ...base, detail: `downed you ×${Number(mem.kills)}`, tone: 'foe' };
    if (mem && Number(mem.defeats) > 0) return { ...base, detail: `downed ×${Number(mem.defeats)}`, tone: 'you' };
    return { ...base, detail: 'no contact yet' };
  }

  if (pin.kind === 'deadline') {
    const rec = findContractRecord(state, pin.ref.slice(pin.ref.indexOf(':') + 1));
    if (!rec) return { ...base, detail: 'off the board' };
    if (!Number.isFinite(Number(rec.deadline_s))) return { ...base, detail: 'open contract' };
    const left = Number(rec.deadline_s) - finite(state.simTime);
    if (left <= 0) return { ...base, detail: 'expired', tone: 'foe' };
    return { ...base, detail: `${fmtClock(left)} left`, tone: left < 120 ? 'foe' : 'calm' };
  }

  if (pin.kind === 'standing') {
    const id = pin.ref.slice(pin.ref.indexOf(':') + 1);
    const rec = state.factions && state.factions[id];
    if (!rec) return { ...base, detail: 'no record' };
    const rep = Number(rec.rep) || 0;
    const word = String(rec.tier || (rep >= 0 ? 'Neutral' : 'Poor'));
    return { ...base, detail: word, tone: rec.aggro || rep < -30 ? 'foe' : rep > 30 ? 'you' : 'calm' };
  }

  return base;
}

/** The rendered list: resolved pins, capped at the watch max, in pin order. */
/** A search view. It does not rewrite pins or the active route. */
export function filterWatchPins(pins, query) {
  const list = Array.isArray(pins) ? pins : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list.slice();
  return list.filter((pin) => String(pin.label || pin.ref || '').toLowerCase().includes(q));
}

/**
 * Navigation is a separate act from tracking. Rumored or unknown access is refused.
 * Filtering is not this function and must not be passed a query.
 */
export function engageKnownDestination(nav, destination) {
  if (!nav || typeof nav !== 'object') return { ok: false, reason: 'no_nav' };
  const access = destination && destination.access;
  if (!destination || destination.known === false || access === 'rumored' || access === 'unknown') {
    return { ok: false, reason: 'unknown', route: nav.route || null };
  }
  nav.route = { ref: destination.ref, label: destination.label || destination.ref };
  return { ok: true, route: nav.route };
}

export function resolveWatchlist(state) {
  return watchlistPins(state).slice(0, WATCHLIST_MAX).map((pin) => resolveWatchPin(state, pin));
}

/**
 * FB-050 — price-target alerts. Evaluated on dock and sector entry (the moments market memory
 * refreshes), never per frame. A pin only has an opinion about a station the pilot has actually
 * seen — marketMemory is the visited gate, so an unvisited market can never announce a price.
 * One announcement per crossing; the pin re-arms when the quote crosses back. Returns the fired
 * pins so the HUD layer can speak them; mutates only state.ui.watchlist alert bookkeeping.
 */
export function checkWatchlistAlerts(state) {
  const pins = watchlistPins(state);
  const memory = state && state.player && state.player.marketMemory;
  const fired = [];
  for (const pin of pins) {
    if (pin.kind !== 'price' || pin.target == null || !pin.stationId) continue;
    const commodityId = pin.ref.slice(pin.ref.indexOf(':') + 1);
    const mem = memory && memory[pin.stationId] && memory[pin.stationId][commodityId];
    if (!mem) continue; // never seen this market quote — the pin stays silent
    const price = marketPriceAt(state, pin.stationId, pin.ref);
    if (!Number.isFinite(price) || price <= 0) continue;
    const crossed = pin.direction === 'below' ? price <= pin.target : price >= pin.target;
    if (crossed && !pin.alertFired) {
      pin.alertFired = true;
      fired.push({ pin, price: Math.round(price), target: pin.target, direction: pin.direction });
    } else if (!crossed && pin.alertFired) {
      pin.alertFired = false; // crossed back — the alert arms again for the next approach
    }
  }
  return fired;
}

export function watchKindWord(kind) {
  return KIND_WORD[kind] || 'Watch';
}
