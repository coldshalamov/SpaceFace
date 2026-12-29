// Shared caps for simulation and render pools, registered by their owners.
export const POOL_CAPS = Object.freeze({
  // Sized for a fight of 500 light enemies and 20 ships. A record is 128 bytes, so room is cheap; only
  // live records are drawn or cost a frame.
  particles: Object.freeze({ name: 'particles', cap: 2400, maxAgeSec: null, evict: 'least-important-oldest', families: Object.freeze({ shard: 800, streak: 240, puff: 320, spark: 520, ember: 520 }) }),
  debris: Object.freeze({ name: 'debris', cap: 900, maxAgeSec: 20, evict: 'oldest' }),
  decals: Object.freeze({ name: 'decals', cap: 120, maxAgeSec: 60, evict: 'oldest-nonhero' }),
  bolts: Object.freeze({ name: 'bolts', cap: 400, maxAgeSec: null, evict: 'untargeted-first', fadeSec: 0.15, busyFraction: 0.8 }),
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

export function unregisterPool(name, owner, state) {
  const registered = pools.get(state);
  if (registered && registered.get(name) === owner) registered.delete(name);
}

export function checkPoolCaps(state) {
  const result = {};
  for (const [name, owner] of pools.get(state) || []) {
    const count = owner.count();
    result[name] = { count, cap: POOL_CAPS[name].cap, over: Math.max(0, count - POOL_CAPS[name].cap) };
  }
  return result;
}
