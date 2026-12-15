// Synchronous host entry. Keep its full plant bank outside the worker graph.
import { createBoundRuntime } from './createBoundRuntime.js';
import { getNodeSystemFactoryTable } from './nodeSystemFactoryTable.js';

export function createAuthoritativeRuntime(options = {}) {
  if (!Array.isArray(options.systems) && !options.systemLookup && options.nodeSafeOnly === true) {
    return createBoundRuntime({ ...options, systemLookup: getNodeSystemFactoryTable(options.slots) });
  }
  return createBoundRuntime(options);
}

export { bindRuntimeToState } from './bindRuntimeToState.js';
