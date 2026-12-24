// This worker owns a complete game module graph. Return only the listener
// names and release its heap before the caller starts parsing source files.
import { parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { createSimHost } from './simWorkerHost.mjs';

async function readWorkerSubscriptions() {
  const lane = createSimHost();
  try {
    // Match buildSimInitPayload: bridgeAll captures emits directly. The
    // selective bridge would itself register listeners for outbound receipts.
    await lane.init({
      profile: 'production', seed: 47, bridgeAll: true,
      scenarioContract: JSON.parse(readFileSync(new URL('../../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')),
    });
    const listeners = lane.host.bus._listeners;
    if (!listeners?.size) throw new Error('Production worker bus has no registered listeners');
    // Copy names, not callbacks or their closed-over simulation state.
    return new Map(Array.from(listeners, ([type, handlers]) =>
      [type, Array.from(handlers, fn => fn.name || '(anonymous)').sort()]));
  } finally {
    lane.shutdown();
  }
}

parentPort.postMessage(await readWorkerSubscriptions());
