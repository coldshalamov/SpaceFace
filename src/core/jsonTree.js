// Save projections are trees of data. Copy directly without allocating an
// intermediate JSON string. Keep JSON's field order, missing values and numbers.
function copy(value, depth) {
  if (value === null) return null;
  switch (typeof value) {
    case 'boolean':
    case 'string': return value;
    case 'number': return Number.isFinite(value) ? value || 0 : null;
    case 'object': break;
    case 'bigint': throw fallback;
    default: return undefined;
  }
  if (depth > 64 || typeof value.toJSON === 'function') throw fallback;
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = copy(value[i], depth + 1) ?? null;
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) throw fallback;
  const out = {};
  for (const key of Object.keys(value)) {
    if (key === '__proto__') throw fallback;
    const item = copy(value[key], depth + 1);
    if (item !== undefined) out[key] = item;
  }
  return out;
}

const fallback = Symbol();

export function copyJsonTree(value) {
  if (value == null) return value;
  try {
    const tree = copy(value, 0);
    if (tree !== undefined) return tree;
  } catch (error) {
    if (error !== fallback) throw error;
  }
  // Non-data objects, unusual keys and deep graphs use native JSON semantics.
  return JSON.parse(JSON.stringify(value));
}

// Normalizers keep an unreadable optional subtree out of a durable record.
export function copyRecordValue(value) {
  if (value === null || typeof value !== 'object') return value;
  try { return copyJsonTree(value); } catch { return null; }
}

export const jsonClone = (value) => JSON.parse(JSON.stringify(value));
export const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
