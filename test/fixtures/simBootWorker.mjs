// Extra observations collected inside the production worker. Only detached
// values go back to the test. No second boot, command or step implementation.
import { registerHooks } from 'node:module';
import { plantOrder } from '../../scripts/lib/plantOrder.mjs';
import assert from 'node:assert/strict';

const files = new Set(plantOrder.map(([file]) => file));
const loaded = [];
registerHooks({
  load(url, context, next) {
    const file = /\/systems\/plants\/(.+)\.js$/.exec(url)?.[1];
    if (files.has(file)) loaded.push(file);
    return next(url, context);
  },
});
const { serveSimTestWorker } = await import('../../src/testing/simTestHost.js');
const { plantLifecycle } = await import('../../src/runtime/plantRuntime.js');

let starts = 0;
const initPlants = plantLifecycle.init;
plantLifecycle.init = function (ctx) {
  starts++;
  assert.equal(ctx.state.tick, 0);
  initPlants.call(this, ctx);
  assert.equal(new Set(this._boundPlants).size, this._boundPlants.length);
};

function collectionSize(value) {
  if (value instanceof Map || value instanceof Set) return value.size;
  if (Array.isArray(value)) return value.length;
  return null;
}

// Plumbing back-references, never owned collections: the game state and ctx
// (seeded in `seen`, below), the bus (counted directly), helpers and registry.
const PLUMBING_KEYS = new Set(['state', 'ctx', 'bus', 'helpers', 'registry']);

function isPlainObject(value) {
  if (!value || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function plainKeyCount(value) {
  try { return Object.keys(value).length; } catch { return 0; }
}

// Records one owner's collections into `footprint`. The caller has already put
// `owner` in the footprint-wide `seen` set; every object recorded or walked
// here is added to that same set, so a collection reachable under two names
// (system aliases, shared caches, sys.state back-references) is counted once,
// under its first path — never double-counted under a second prefix. Plain
// object values are counted by their keys and walked ONE level deep: Map/Set/
// Array children are recorded under dotted paths, plain-dict children are
// counted by keys, and nothing is walked deeper than that.
function recordCollections(footprint, prefix, owner, seen) {
  if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return;
  let keys;
  try { keys = Object.keys(owner); } catch { return; }
  for (const key of keys) {
    if (PLUMBING_KEYS.has(key)) continue;
    let value;
    try { value = owner[key]; } catch { continue; }
    if (!value || typeof value !== 'object') continue;
    if (seen.has(value)) continue;
    const size = collectionSize(value);
    if (size !== null) {
      footprint[`${prefix}:${key}`] = size;
      seen.add(value);
      continue;
    }
    if (!isPlainObject(value)) continue;
    seen.add(value);
    footprint[`${prefix}:${key}`] = plainKeyCount(value);
    let childKeys;
    try { childKeys = Object.keys(value); } catch { continue; }
    for (const childKey of childKeys) {
      if (PLUMBING_KEYS.has(childKey)) continue;
      let child;
      try { child = value[childKey]; } catch { continue; }
      if (!child || typeof child !== 'object') continue;
      if (seen.has(child)) continue;
      const childSize = collectionSize(child);
      if (childSize !== null) {
        footprint[`${prefix}:${key}.${childKey}`] = childSize;
        seen.add(child);
      } else if (isPlainObject(child)) {
        footprint[`${prefix}:${key}.${childKey}`] = plainKeyCount(child);
        seen.add(child);
      }
    }
  }
}

// Footprint = bus listeners (per event + total), state.entities size (as part
// of the state collections), every top-level Map/Set/Array size on state and
// on each registered system, plus one level into plain-object values on those
// owners (see recordCollections). One `seen` set spans the whole footprint,
// seeded with rt.state so sys.state/ctx back-references never re-enter it.
function footprint(rt) {
  const fp = {};
  let total = 0;
  const listeners = rt.bus && rt.bus._listeners;
  if (listeners instanceof Map) {
    for (const [event, set] of listeners) {
      const n = set ? set.size : 0;
      total += n;
      if (n > 0) fp[`bus:${event}`] = n;
    }
  }
  fp['bus:total'] = total;
  const seen = new Set([rt.state]);
  recordCollections(fp, 'state', rt.state, seen);
  for (const name of rt.debugSystemNames()) {
    let system;
    try { system = rt.getSystem(name); } catch { continue; }
    if (!system || (typeof system !== 'object' && typeof system !== 'function')) continue;
    if (seen.has(system)) continue; // alias names share one object; count it once
    seen.add(system);
    recordCollections(fp, `sys:${name}`, system, seen);
  }
  return fp;
}

await serveSimTestWorker(rt => {
  const plants = rt.getSystem('plants');
  return {
    starts,
    loaded,
    capitalBoss: typeof rt.getHelpers().capitalScreen === 'function'
      && rt.getSystem('capitalBossEncounters').serialize()?.version === 1,
    subscriptions: [...plants._eventHub.keys()].sort(),
    bound: plants._boundPlants.map(p => ({ name: p.name, modes: p.modes, updates: typeof p.update === 'function' })),
    flight: plants._plantsByDoor.flight.map(p => p.name),
    swarm: plants._plantsByDoor.swarm.map(p => p.name),
    footprint: footprint(rt),
  };
});

// Check the prepare boundary before the next directive can start a world.
const post = self.postMessage;
self.postMessage = (message, transfer) => {
  if (message.kind === 'prepared') {
    assert.equal(starts, 0);
    assert.deepEqual(loaded, [], 'no standalone plant in the static worker graph');
    assert.equal(typeof globalThis.localStorage, 'undefined');
  }
  post(message, transfer);
};
