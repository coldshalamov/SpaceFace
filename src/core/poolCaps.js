// Caps for live simulation bodies. Render pools are registered by their owners.
export const POOL_CAPS = Object.freeze({
  bolts: Object.freeze({ name: 'bolts', cap: 420, maxAgeSec: null, evict: 'oldest' }),
  wrecks: Object.freeze({ name: 'wrecks', cap: 8, maxAgeSec: null, evict: 'farthest-oldest' }),
});

// Registrations belong to a simulation, so shutting it down releases its owners.
const pools = new WeakMap();
export function registerPool(name, owner, state) {
  if (!POOL_CAPS[name] || !state || typeof owner.count !== 'function' || typeof owner.evictOldest !== 'function') {
    throw new TypeError('Invalid pool registration: ' + name);
  }
  let registered = pools.get(state);
  if (!registered) pools.set(state, registered = new Map());
  registered.set(name, owner);
  return owner;
}

export function checkPoolCaps(state) {
  const result = {};
  for (const [name, owner] of pools.get(state) || []) {
    const count = owner.count();
    result[name] = { count, cap: POOL_CAPS[name].cap, over: Math.max(0, count - POOL_CAPS[name].cap) };
  }
  return result;
}
