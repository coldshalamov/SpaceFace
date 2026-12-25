// Choir and Archive require plain records. Older boards accept any non-array object.
// A Map or class instance can accept writes but won't round-trip as a record.
export function ledgerObject(value) {
  if (!isObj(value)) return {};
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null ? value : {};
}

export function ledgerNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export const ledgerCount = (v, d = 0) => Math.max(0, Math.floor(ledgerNumber(v, d)));
export const ledgerString = (v, d = null) => typeof v === 'string' && v ? v : d;

export function keepKeys(row, keys) {
  for (const key in row) if (!keys.has(key) && Object.hasOwn(row, key)) delete row[key];
  return row;
}

export function capRows(rows, max) {
  if (rows.length > max) {
    rows.copyWithin(0, rows.length - max);
    rows.length = max;
  }
  return rows;
}

// Oldest stamp first, with insertion order breaking ties. A shrine the
// pilgrim still occupies must keep its edge latch even above the cap.
export function capKeyed(obj, max, stampKey = 'at', exempt = null) {
  const keys = Object.keys(obj);
  const overflow = keys.length - max;
  if (overflow <= 0) return obj;
  const rank = k => {
    const v = obj[k];
    return ledgerNumber(v && typeof v === 'object' ? v[stampKey] : v);
  };
  const candidates = exempt ? keys.filter(k => !exempt(obj[k])) : keys;
  candidates.sort((a, b) => rank(a) - rank(b));
  for (let i = 0; i < overflow && i < candidates.length; i++) delete obj[candidates[i]];
  return obj;
}

export const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const intOr = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n | 0 : d;
};
export const str = (v, d = '') => ledgerString(v, d);

export function hasKeys(obj) {
  if (isObj(obj)) for (const k in obj) return true;
  return false;
}

export function dropMalformed(rows, valid) {
  return rows.length && rows.some(row => !valid(row)) ? rows.filter(valid) : rows;
}

// Live collections take a snapshot before callbacks can edit the book.
export function ledgerRows(rows, valid, normalize, now) {
  if (!rows.length) return rows;
  const kept = rows.filter(valid);
  if (normalize) for (const row of kept) normalize(row, now);
  return kept;
}

export function normalizeRecords(obj, normalize, now) {
  let n = 0;
  for (const key in obj) {
    if (!Object.hasOwn(obj, key)) continue;
    const rec = obj[key];
    if (!isObj(rec)) { delete obj[key]; continue; }
    if (normalize) normalize(rec, key, now);
    n++;
  }
  return n;
}

// These books evict in key order, unlike capKeyed's timestamp ranking.
const PAID_STAMPS_CAP = 96;
export function boundKeyedLedger(obj, cap = PAID_STAMPS_CAP, maxEvictions = Infinity) {
  if (!hasKeys(obj)) return;
  const keys = Object.keys(obj);
  const excess = Math.min(keys.length - cap, maxEvictions);
  for (let i = 0; i < excess; i++) delete obj[keys[i]];
}

// Commit the stamp before any event can re-enter the board.
export function markPaid(book, key, maxEvictions) {
  if (!isObj(book.paid)) book.paid = {};
  if (book.paid[key] != null) return false;
  book.paid[key] = ledgerNumber(this.state && this.state.simTime);
  boundKeyedLedger(book.paid, PAID_STAMPS_CAP, maxEvictions);
  return true;
}

const isClosed = row => row && row.state !== 'open';

// Retain every open row and the newest closed rows, in place and in order.
export function trimClosed(rows, keep, closed = isClosed) {
  if (rows.length <= keep) return;
  let excess = -keep;
  for (const row of rows) if (closed(row)) excess++;
  if (excess <= 0) return;
  let write = 0;
  for (const row of rows) {
    if (excess > 0 && closed(row)) excess--;
    else rows[write++] = row;
  }
  rows.length = write;
}

export function grantCredits(state, amount, reason) {
  const n = Math.round(ledgerNumber(amount));
  if (Number.isSafeInteger(n) && n > 0) this.bus.emit('economy:grantCredits', { amount: n, reason });
}

export function chargeCredits(state, amount, reason) {
  const n = Math.round(ledgerNumber(amount));
  if (Number.isSafeInteger(n) && n > 0) this.bus.emit('economy:chargeCredits', { amount: n, reason });
}

export function repFor(factionId) {
  return function (state, delta, reason) {
    const d = ledgerNumber(delta);
    if (d !== 0) this.bus.emit('faction:repDelta', { factionId, delta: d, reason });
  };
}

export function logFrom(defaultSpeaker) {
  return function (state, text, speaker = defaultSpeaker) {
    if (typeof text === 'string' && text) this.bus.emit('comms:log', { text, speaker });
  };
}

export function playerHandled(state, e) {
  const d = e && e.data;
  if (d && (d.lastThrowerId === state.playerId
      || d.thrownBy === state.playerId || d.thrownBy === 'player')) return true;
  const line = state.player?.tether;
  if (line && line.active !== false && line.targetId === e.id) return true;
  const tether = state.entities.get(state.playerId)?.tether;
  return !!tether && tether.active !== false && tether.targetId === e.id;
}
