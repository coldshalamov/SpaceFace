import { runBootInitializers } from '../core/bootSystemInit.js';
import { getSystemEventModeScope } from '../sim/schedule.js';

/** Dependents release their scene/GPU references before the owner providing them. */
export const TEARDOWN_DEPENDENCIES = Object.freeze([
  Object.freeze(['vfx', 'render']),
  Object.freeze(['shipbreakingYardBrowser', 'render']),
  Object.freeze(['salvageTender', 'render']),
]);

function uniqueSystemsInOrder(systems) {
  const seen = new Set();
  const unique = [];
  for (const system of systems || []) {
    if (!system || seen.has(system)) continue;
    seen.add(system);
    unique.push(system);
  }
  return unique;
}

/**
 * Stable dependency ordering for shutdown. Every dependency edge is dependent → owner, so a
 * depth-first walk visits all dependents before their owner while preserving the existing registry
 * order for unrelated systems. Cycles are ignored at the back-edge; the declared contract remains
 * deterministic and a malformed future edge cannot make shutdown recurse forever.
 */
export function orderSystemsForTeardown(systems, dependencies = TEARDOWN_DEPENDENCIES) {
  const unique = uniqueSystemsInOrder(systems);
  const byName = new Map();
  for (const system of unique) {
    if (typeof system.name === 'string' && system.name && !byName.has(system.name)) {
      byName.set(system.name, system);
    }
  }

  const dependentsByOwner = new Map();
  for (const edge of dependencies || []) {
    if (!Array.isArray(edge) || edge.length < 2) continue;
    const dependent = byName.get(edge[0]);
    const owner = byName.get(edge[1]);
    if (!dependent || !owner || dependent === owner) continue;
    const dependents = dependentsByOwner.get(owner) || [];
    if (!dependents.includes(dependent)) dependents.push(dependent);
    dependentsByOwner.set(owner, dependents);
  }

  const visiting = new Set();
  const visited = new Set();
  const ordered = [];
  const visit = (system) => {
    if (visited.has(system) || visiting.has(system)) return;
    visiting.add(system);
    for (const dependent of dependentsByOwner.get(system) || []) visit(dependent);
    visiting.delete(system);
    visited.add(system);
    ordered.push(system);
  };
  for (const system of unique) visit(system);
  return ordered;
}

const TRACKED_BUS_METHODS = ['on', 'once', 'observe'];

/**
 * Record every subscription installed through `bus` while tracking is installed, so the
 * owner can retire each one exactly once even if a system destroy hook throws before its
 * own unsubscribe runs. The returned unsubscribe handed to the subscriber delegates to the
 * recorded subscription and marks it retired, so owner and subscriber never retire twice.
 * Returns null for a missing bus or a bus whose methods refuse replacement (frozen/sealed):
 * callers then keep the legacy rely-on-destroy behavior instead of failing construction.
 */
export function beginBusSubscriptionTracking(bus, records = []) {
  if (!bus || (typeof bus !== 'object' && typeof bus !== 'function')) return null;
  const originals = new Map();
  try {
    for (const name of TRACKED_BUS_METHODS) {
      const original = bus[name];
      if (typeof original !== 'function') continue;
      originals.set(name, original);
      bus[name] = function trackedBusSubscribe(...args) {
        const unsubscribe = original.apply(bus, args);
        if (typeof unsubscribe !== 'function') return unsubscribe;
        const record = { unsubscribe, retired: false };
        records.push(record);
        return () => {
          if (record.retired) return;
          record.retired = true;
          unsubscribe();
        };
      };
    }
  } catch (_) {
    for (const [name, original] of originals) {
      try { bus[name] = original; } catch (_) { /* best-effort restore */ }
    }
    return null;
  }
  if (originals.size === 0) return null;
  return {
    restore() {
      for (const [name, original] of originals) {
        try { if (bus[name] !== original) bus[name] = original; } catch (_) { /* best-effort restore */ }
      }
      originals.clear();
    },
    retireAll() {
      for (const record of records) {
        if (record.retired) continue;
        record.retired = true;
        try {
          record.unsubscribe();
        } catch (error) {
          console.error('[registry] subscription retire failed', error);
        }
      }
    },
  };
}

/** Run every unique system destroy hook in the declared dependency order. */
export function destroySystems(systems, dependencies = TEARDOWN_DEPENDENCIES) {
  for (const system of orderSystemsForTeardown(systems, dependencies)) {
    if (!system || typeof system.destroy !== 'function') continue;
    try {
      system.destroy();
    } catch (error) {
      // One broken subsystem must not strand every later owner. The shutdown caller has no useful
      // recovery path here; retain the deterministic attempt order and continue.
      console.error('[registry] destroy ' + (system.name || 'unnamed system'), error);
    }
  }
}

/**
 * Own the registry's one-way init/destroy lifecycle. A browser registry is built around module
 * singletons, so retrying a partial init or reinitializing after teardown would otherwise stack
 * every event subscription those singletons install. Init failure tears down every system whose
 * init was entered (including the throwing system), then permanently rejects retries.
 *
 * `getDestroyCandidates` is evaluated only when teardown starts. The normal registry supplies the
 * manifest update order plus init order; a partial init supplies only the systems it reached.
 *
 * @param {{systems?: object[], context?: object, getDestroyCandidates?: function, dependencies?: Array, onTeardown?: function}} options
 */
export function createSystemLifecycle({
  systems = [],
  context = null,
  getDestroyCandidates = null,
  dependencies = TEARDOWN_DEPENDENCIES,
  onTeardown = null,
} = {}) {
  const initSystems = Array.isArray(systems) ? systems : [];
  const destroyCandidates = typeof getDestroyCandidates === 'function'
    ? getDestroyCandidates
    : () => initSystems;
  let phase = 'new';
  let initError = null;
  let teardownStarted = false;
  let pendingInit = null;
  let subscriptionTracking = null;

  function lifecycleError(action) {
    const error = new Error(`[registry] cannot ${action}: lifecycle is ${phase}`);
    error.code = 'REGISTRY_LIFECYCLE_CLOSED';
    error.lifecycleState = phase;
    if (initError) error.cause = initError;
    return error;
  }

  function teardown(candidates, finalPhase) {
    if (teardownStarted) return;
    teardownStarted = true;
    phase = 'destroying';
    try {
      destroySystems(candidates, dependencies);
    } finally {
      // A destroy hook that throws before its own unsubscribe must not strand its
      // handler on a bus this owner does not clear. Retire every recorded
      // subscription the hooks left behind, exactly once each, before onTeardown.
      try {
        subscriptionTracking?.retireAll();
      } finally {
        try {
          if (typeof onTeardown === 'function') onTeardown();
        } finally {
          phase = finalPhase;
        }
      }
    }
  }

  function init() {
    // A second call while active (or a reentrant call from an init hook) is a no-op. There is no
    // second subscription pass and the original successful init keeps ownership of the runtime.
    if (phase === 'active' || phase === 'initializing') return;
    if (phase !== 'new') throw lifecycleError('initialize');

    phase = 'initializing';
    const attempted = [];
    // Track subscriptions installed by this init pass (including a hook that subscribes
    // and then throws) so teardown can retire them even when a destroy hook faults.
    subscriptionTracking = beginBusSubscriptionTracking(context && context.bus);
    try {
      const bus = context && context.bus;
      const scopeInit = typeof bus?.withInitModeScope === 'function';
      for (const system of initSystems) {
        if (!system || typeof system.init !== 'function') continue;
        // Record before invoking init: a hook can install listeners and then throw, so its destroy
        // hook is part of the partial-init rollback boundary too.
        attempted.push(system);
        const modes = scopeInit ? getSystemEventModeScope(system.name) : null;
        if (modes) bus.withInitModeScope(modes, () => system.init(context));
        else system.init(context);
      }
      phase = 'active';
    } catch (error) {
      initError = error;
      // Cleanup errors are isolated by destroySystems; preserve and rethrow the original init
      // failure. `teardownStarted` makes a later destroy() unable to invoke any hook twice.
      // Teardown runs while tracking is still installed, so subscriptions a destroy hook
      // installs mid-rollback are recorded and retired by the same pass.
      teardown(attempted, 'failed');
      throw error;
    } finally {
      subscriptionTracking?.restore();
    }
  }

  function initAsync(options = {}) {
    // Duplicate async callers join one pass; synchronous init() remains unchanged for sim tools.
    if (phase === 'initializing' && pendingInit) return pendingInit;
    if (phase === 'active') return Promise.resolve(null);
    if (phase !== 'new') return Promise.reject(lifecycleError('initialize'));
    phase = 'initializing';
    const attempted = [];
    // Only subscriptions made inside a system hook belong to this lifecycle.
    // Loading UI and other owners also use the bus between scheduler checkpoints.
    const records = [];
    const initialize = (system) => {
      const tracker = beginBusSubscriptionTracking(context?.bus, records);
      if (tracker) subscriptionTracking = tracker;
      try { system.init(context); }
      finally { tracker?.restore(); }
    };
    // Assign ownership before any observer/hook can call back into initAsync().
    pendingInit = Promise.resolve().then(() => runBootInitializers(initSystems, context, options, attempted, initialize))
      .then((metrics) => {
        phase = 'active';
        return metrics;
      })
      .catch((error) => {
        initError = error;
        teardown(attempted, 'failed');
        throw error;
      });
    return pendingInit;
  }

  function destroy() {
    if (phase === 'destroyed' || phase === 'failed' || phase === 'destroying') return;
    if (phase === 'initializing') throw lifecycleError('destroy');
    // Preserve the historical ability to destroy a registry whose callers manually initialized
    // selected systems without invoking registry.init(). A fresh registry has no lifecycle-owned
    // init list, so this is the only safe compatibility path for that legacy usage.
    teardown(destroyCandidates(), 'destroyed');
  }

  return { init, initAsync, destroy };
}
