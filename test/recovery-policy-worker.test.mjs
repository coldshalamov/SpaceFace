import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { DOMAIN_COLD_TICKS, DOMAIN_ENUM_TICKS } from '../src/sim/runtime/simReadModel.js';
import { laneCommandSink, installSimCommandSink, uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { gameOverScreen } from '../src/ui/screens/gameOver.js';
import { fakeDom } from './helpers/fake-dom.mjs';

test('progressed Adventure fixture: recovery with no cargo claim ends the trip policy across save/restore', async () => {
  const oldDocument = globalThis.document;
  const stepHook = { fn: null };
  const host = createSimHost({ onStep: (state) => stepHook.fn?.(state) }), main = createGameState(4242), bus = createBus();
  let lane, lean, serial = 0;
  const posts = [];
  const asWorker = async (fn) => {
    const sink = laneCommandSink(); uninstallSimCommandSink();
    try { return await fn(); } finally { if (sink) installSimCommandSink(sink); }
  };
  let receive;
  // The lean worker answers each clock command with ring records plus one durable message.
  const runCommands = async () => {
    for (let guard = 0; guard < 50; guard++) {
      const message = posts.shift();
      if (!message) return;
      if (message.kind !== 'clockCommand') continue;
      const reply = await asWorker(() => host.tick({ ...structuredClone(message), kind: 'tick' }));
      reply.commandSequence = Number.isSafeInteger(message.commandSequence) ? message.commandSequence : 0;
      lean.publish(reply, { deliver: (m) => receive(structuredClone(m)) });
      pumpLane(lane);
    }
  };
  const drain = async () => { pumpLane(lane); await runCommands(); pumpLane(lane); await runCommands(); };
  const tick = async () => {
    await drain();
    const reply = await asWorker(() => host.tick({ kind: 'tick', tick: ++serial, steps: 0, commands: [] }));
    reply.commandSequence = 0;
    lean.publish(reply, { deliver: (m) => receive(structuredClone(m)) });
    await drain();
  };
  const awaitMirror = async (condition, message) => {
    for (let i = 0; i < DOMAIN_COLD_TICKS + DOMAIN_ENUM_TICKS && !condition(); i++) await tick();
    assert.ok(condition(), message);
  };
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
    lane = createSimLaneRuntime({ state: main, bus, registry: {}, helpers: {}, flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
      channelFactory: () => ({ onMessage(fn) { receive = fn; }, terminate() {}, post(message) { posts.push(message); } }),
    });
    const init = posts.shift();
    lean = createLeanWorkerHarness({ init, host: host.host });
    stepHook.fn = lean.onStep;
    const ready = await asWorker(() => host.init({ ...structuredClone(init), profile: 'production', seed: 4242, scenarioContract }));
    receive(structuredClone({ kind: 'ready', seq: init.seq, ...ready, leanTransport: lean.ready }));
    await lane.readyPromise;
    const { state, runtime, registry } = host.host;
    state.mode = 'flight';
    registry.get('world').enterSector('sector_helios_prime');
    const player = runtime.spawn({ ...makeShipEntitySpec('ship_kestrel'), isPlayer: true });
    state.playerId = player.id;
    // Explicit progressed fixture: a paid policy from an earlier legal manifest, one remaining ore.
    // Half of one rounds down to zero, so this wreck has no payable cargo claim.
    state.player.credits = 5000;
    state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
    state.player.activeShipIndex = 0;
    state.player.insurance = { rate: 0.6, deductibleCr: 500, insuredModules: false, lastStationId: 'station_helios' };
    state.player.cargo.items = { cmdty_ore_iron: 1 };
    state.player.cargoPolicy = { coverFrac: 0.7, coverCr: 1000, premiumCr: 100 };
    registry.get('combat').kill(player, null, { origin: { kind: 'environmental' }, result: { dominantLayer: 'hull' } });
    assert.equal(state.combat.lastPlayerDefeat.recovery.cargoPayoutCr, 0);
    // The policy and defeat arrive on separate turns. The report supplies the authoritative
    // operation id even when the wreck has already left the render roster.
    await awaitMirror(() => main.player.cargoPolicy && main.combat?.lastPlayerDefeat?.recoveryOperationId,
      'the live policy and the worker-issued recovery action reach Game Over');
    globalThis.document = fakeDom();
    const screen = Object.create(gameOverScreen);
    const manager = { top: () => 'gameOver', popScreen() {}, closeAll() {} };
    const ctx = { state: main, bus, screenManager: manager, telemetry: { getSessionStats: () => ({ deathLog: [] }) } };
    screen.mount(document._make('div'), ctx);
    screen.onShow(ctx);
    screen._retryButton.click();
    await drain();
    assert.equal(player.alive, true, 'production recovery restores the player');
    assert.equal(state.player.cargo.items.cmdty_ore_iron, 1);
    assert.equal(state.player.credits, 4500, 'the recovery charge applies once');
    assert.equal(state.player.cargoPolicy, undefined, 'recovery ends the trip policy even without a payout');
    await awaitMirror(() => main.player.cargoPolicy === undefined, 'main read model observes the ended policy');
    const save = registry.get('save');
    const saved = await asWorker(() => structuredClone(save.serialize('quick')));
    state.player.cargoPolicy = { coverFrac: 0.5, coverCr: 123, premiumCr: 10 };
    await awaitMirror(() => main.player.cargoPolicy?.coverCr === 123, 'a later trip policy is visible before restore');
    await asWorker(() => save.loadEnvelope(saved, 'quick'));
    assert.equal(state.player.cargoPolicy, undefined, 'the ended policy stays ended after restore');
    await awaitMirror(() => main.player.cargoPolicy === undefined, 'restore removes the later policy from the read model');
    assert.equal(state.player.credits, 4500);
  } finally { lane?.close(); host.shutdown(); globalThis.document = oldDocument; }
});
