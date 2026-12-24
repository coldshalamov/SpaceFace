// Both the Choir and the Archive normalize their bounded save ledgers in place.
// A Map or class instance can accept writes but won't round-trip as a record.
export function ledgerObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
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
