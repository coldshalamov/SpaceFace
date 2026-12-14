import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { MAIN_TO_SIM_BUS_EVENTS, KNOWN_UNFORWARDED_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { addCargo } from '../src/systems/cargo.js';

test('Shipworks Stow hold and Load hold move the same cargo through the worker lane', async () => {
  const type = 'ui:transferParkedCargo';
  assert.ok(MAIN_TO_SIM_BUS_EVENTS.has(type));
  assert.equal(KNOWN_UNFORWARDED_BUS_EVENTS.has(type), false);

  const host = createSimHost(), bus = createBus(), outgoing = [];
  let receive, init;
  const lane = createSimLaneRuntime({
    state: createGameState(4242), bus, registry: {}, helpers: {},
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
  try {
    const lean = createLeanWorkerHarness({ init, host: host.host });
    const ready = await host.init({ ...init, profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8')) });
    receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready }));
    await lane.readyPromise;

    const { state } = host.host;
    state.mode = 'flight';
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
    state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }, { defId: 'ship_pelican', fittings: [] }];
    state.player.activeShipIndex = 0;
    assert.equal(addCargo(state, 'cmdty_ore_iron', 5), 5);

    async function transfer(direction) {
      // Shipworks sends only the hull and direction. The cargo owner selects the lots.
      bus.emit(type, { shipIndex: 1, direction });
      // A reply can queue another clock command before the next button press.
      while (outgoing.length) {
        const message = outgoing.shift();
        const reply = await host.tick({ ...message, kind: 'tick' });
        reply.commandSequence = message.commandSequence;
        lean.publish(reply, { deliver: m => receive(structuredClone(m)) });
        pumpLane(lane);
      }
    }

    await transfer('stow');
    assert.deepEqual(state.player.cargo.items, {});
    assert.deepEqual(state.player.ownedShips[1].cargo.items, { cmdty_ore_iron: 5 });
    await transfer('load');
    assert.deepEqual(state.player.cargo.items, { cmdty_ore_iron: 5 });
    assert.equal(state.player.ownedShips[1].cargo, undefined);
  } finally {
    lane.close();
    host.shutdown();
  }
});
