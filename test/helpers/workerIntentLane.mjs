import { readFileSync } from 'node:fs';
import { createSimHost } from '../../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../../scripts/test-kit/leanWorkerHarness.mjs';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { createSimLaneRuntime } from '../../src/core/simLaneMain.js';

// Real page forwarder and production worker, with an in-process channel. A turn
// with no commands delivers worker-initiated offers before the page can answer.
export async function workerIntentLane(t) {
  const host = createSimHost();
  const page = { state: createGameState(4242), bus: createBus() };
  const outgoing = [];
  let receive, init;
  const lane = createSimLaneRuntime({
    ...page, registry: {}, helpers: {},
    flags: { lane: 'worker', sab: false, warnings: [] },
    channelFactory: () => ({
      onMessage(fn) { receive = fn; },
      post(message) {
        if (message.kind === 'init') init = message;
        if (message.kind === 'clockCommand') outgoing.push(structuredClone(message));
      },
      terminate() {},
    }),
  });
  t.after(() => { lane.close(); host.shutdown(); });
  const lean = createLeanWorkerHarness({ init, host: host.host });
  const ready = await host.init({ ...init, profile: 'production', seed: 4242,
    scenarioContract: JSON.parse(readFileSync(new URL('../../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
  receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready }));
  await lane.readyPromise;

  async function flush() {
    do {
      const command = outgoing.shift() ?? { steps: 0, commands: [], commandSequence: 0, generation: 0 };
      const reply = await host.tick({ ...command, kind: 'tick' });
      reply.commandSequence = command.commandSequence;
      lean.publish(reply, { deliver: message => receive(structuredClone(message)) });
      pumpLane(lane);
    } while (outgoing.length);
  }
  return { page, worker: host.host, flush };
}
