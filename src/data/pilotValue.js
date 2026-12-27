// Rank inputs are small, acyclic snapshots of card IDs, rank counts and modifier
// records. A republished build must keep its revision even after structured clone.
export function samePilotValue(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!samePilotValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const left = Object.getPrototypeOf(a);
  const right = Object.getPrototypeOf(b);
  if ((left && left !== Object.prototype) || (right && right !== Object.prototype)) return false;
  for (const k in a) {
    if (Object.hasOwn(a, k) && (!Object.hasOwn(b, k) || !samePilotValue(a[k], b[k]))) return false;
  }
  for (const k in b) if (Object.hasOwn(b, k) && !Object.hasOwn(a, k)) return false;
  return true;
}
