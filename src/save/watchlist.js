// The save reader needs pin validation without the market screen or dossier.
import { parseEntityRef, entityLabel } from '../data/entityRefs.js';

export const WATCHLIST_SCHEMA_VERSION = 1;
// The receipts lane is two lines of attention; the watch list is a pinned stack ABOVE it. Eight is
// the cap that keeps the column a glance, not a wall — a ninth pin is refused with a reason, not
// silently dropped.
export const WATCHLIST_MAX = 8;

/** Entity type -> watch kind. These four are the leaf's named pins; everything else is unpinnable. */
export const WATCH_KIND_FOR_TYPE = Object.freeze({
  commodity: 'price',
  captain: 'rival',
  contract: 'deadline',
  faction: 'standing',
});
export const WATCH_KINDS = Object.freeze(['price', 'rival', 'deadline', 'standing']);

/** `"commodity:cmdty_x"` -> 'price', or null for an entity class the watch list does not track. */
export function pinKindForRef(ref) {
  const parsed = parseEntityRef(ref);
  return parsed ? WATCH_KIND_FOR_TYPE[parsed.type] || null : null;
}

export function cleanPin(row) {
  if (!row || typeof row !== 'object') return null;
  const ref = String(row.ref || '').trim();
  const kind = pinKindForRef(ref);
  if (!kind || kind !== row.kind) return null;
  const label = String(row.label || entityLabel(ref) || '').trim();
  if (!label) return null;
  const pin = {
    ref,
    kind,
    label: label.slice(0, 80),
    // Price pins remember the market they were taken from; every other kind ignores it.
    stationId: kind === 'price' ? String(row.stationId || '').slice(0, 80) || null : null,
    priceAt: row.priceAt == null ? null : (Number.isFinite(Number(row.priceAt)) ? Number(row.priceAt) : null),
    createdAt: Number.isFinite(Number(row.createdAt)) ? Math.max(0, Number(row.createdAt)) : 0,
  };
  // FB-050: an optional alert arm — 'tell me when this crosses N'. direction 'below' fires when
  // the quote drops to target or under; anything else fires at-or-above. Persisted with the pin.
  const target = Number(row.target);
  if (kind === 'price' && Number.isFinite(target) && target > 0) {
    pin.target = Math.round(target);
    pin.direction = row.direction === 'below' ? 'below' : 'above';
    pin.alertFired = row.alertFired === true;
  }
  return pin;
}

/** Save-file and hand-edited input -> clean pin list. Dedupes on ref; first writer wins. */
export function normalizeWatchlist(value) {
  const rows = Array.isArray(value) ? value : (value && Array.isArray(value.pins) ? value.pins : []);
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const pin = cleanPin(row);
    if (!pin || seen.has(pin.ref)) continue;
    seen.add(pin.ref);
    out.push(pin);
    if (out.length >= WATCHLIST_MAX) break;
  }
  return out;
}
