import { createSimHost, createLeanWorkerHarness, pumpLane } from '../../scripts/lib/simWorkerHost.mjs';
import { createSimLaneRuntime } from '../../src/core/simLaneMain.js';
import { createGameState } from '../../src/core/gameState.js';
import { createBus } from '../../src/core/eventBus.js';
import { laneCommandSink, uninstallSimCommandSink, installSimCommandSink } from '../../src/core/simLaneCommands.js';
import scenarioContract from '../../src/data/scenarios/47a.scenario.json' with { type: 'json' };

// The two native Ceres routes drive real player commands and host steps in one
// process. Only the page has a command sink or (for the hail prompt) a document.
export function createCeresNativeLane(onPage = fn => fn()) {
  let deliver, lean, pending = Promise.resolve(), tick = 0;
  const state = createGameState(611), bus = createBus();
  const worker = createSimHost({ onStep: (...args) => lean.onStep(...args) });
  async function asWorker(fn) {
    const sink = laneCommandSink();
    uninstallSimCommandSink();
    try { return await fn(); } finally { if (sink) installSimCommandSink(sink); }
  }
  async function turn(message) {
    const reply = await asWorker(() => worker.tick({ ...message, kind: 'tick' }));
    if (message.commandSequence != null) reply.commandSequence = message.commandSequence;
    onPage(() => {
      lean.publish(reply, { deliver: m => deliver(structuredClone(m)) });
      pumpLane(lane);
    });
  }
  const lane = createSimLaneRuntime({
    state, bus, registry: {}, flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({
      onMessage(fn) { deliver = fn; },
      terminate() { worker.shutdown(); },
      post(message) {
        if (message.kind === 'init') {
          lean = createLeanWorkerHarness({ init: message, host: worker.host, journalOf: () => worker.host.journal });
          asWorker(() => worker.init({ ...structuredClone(message), scenarioContract, seed: 611, viewport: { w: 1000, h: 600 } }))
            .then(reply => onPage(() => deliver(structuredClone({ kind: 'ready', seq: message.seq, ...reply, leanTransport: lean.ready }))))
            .catch(error => deliver({ kind: 'error', seq: message.seq, message: String(error) }));
        } else if (message.kind === 'clockCommand') {
          const command = structuredClone(message);
          pending = pending.then(() => turn(command));
        }
      },
    }),
  });
  async function drain() {
    // Applying a worker event can itself enqueue the next command.
    let current;
    do { current = pending; await current; } while (pending !== current);
  }
  async function step(steps = 1) {
    await drain();
    await turn({ tick: ++tick, steps, commands: [] });
    await drain();
  }
  return { worker, state, bus, lane, drain, step };
}
