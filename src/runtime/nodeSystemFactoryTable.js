// Synchronous fixtures supply the full bank to the same table the worker uses.
import { createSystemFactoryTable } from './workerSystemFactoryTable.js';

// <generated:system-bindings>
// Generated from src/sim/schedule.js by scripts/generate-system-bindings.mjs.
import * as flight from './flightSystems.js';
import * as swarm from './swarmSystems.js';
import { plantsRuntime } from '../systems/plants/plantsRuntime.js';

export function getNodeSystemFactoryTable(options = {}) {
  return createSystemFactoryTable({ ...options, ...flight, ...swarm,
    plants: plantsRuntime,
  });
}
// </generated:system-bindings>

export { getNodeSystemFactoryTable as createNodeProductionSystemLookup };
