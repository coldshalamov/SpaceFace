// The two ways this code base freezes an authored tree. No imports, so any layer
// (simulation included) can use it.

// Freezes each object before its children and leaves an already-frozen object,
// and whatever hangs under it, as it is.
export function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

// Walks into already-frozen objects too, so children under a frozen parent get
// frozen. Use for trees assembled from partly frozen pieces.
export function freezeAll(value) {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) freezeAll(child);
  return Object.freeze(value);
}
