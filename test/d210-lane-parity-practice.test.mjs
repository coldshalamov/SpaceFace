import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { CERES_REFERENCE_ACCEPTANCE_ENTRY } from '../src/data/sectorActivityPockets.js';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));

for (const laneName of ['main', 'worker']) {
  test(`${laneName}: Crucible practice launch boots seed 39039 and the Hornet through the public request`, { timeout: 60000 }, async t => {
    // Each page has one staging module; isolate it between lane fixtures just as a reload does.
    const sandbox = await import(`../src/ui/sandbox/sandboxSetup.js?d210=${laneName}`);
    const preset = sandbox.SCENARIO_PRESETS.find(row => row.id === 'sling_practice');
    let state, bus, registry, helpers, close, boot, probe;
    const cameraZooms = [];
    if (laneName === 'main') {
      const simHost = await createSimTestHost({ seed: 4242, boot: null, initExtra: { scenarioContract } });
      state = simHost.state;
      bus = simHost.bus;
      registry = simHost.registry;
      helpers = simHost.host.sim.helpers;
      close = async () => simHost.dispose();
      let bootSeq = 0;
      boot = async opts => {
        const id = 'd210-main-newgame-' + (++bootSeq);
        const reply = await simHost.send(0, { kind: 'mode', mode: 'loading' },
          { kind: 'rpc', id, op: 'newGameBoot', args: { opts } });
        const ack = reply.rpcAcks?.find(row => row.id === id);
        assert.ok(ack?.ok && ack.result?.ok, 'main-lane new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
        return ack.result;
      };
      probe = async () => ({ seed: state.meta.seed });
    } else {
      // The lean transport: the sim host runs in this realm and the harness supplies the worker side
      // of the ring/durable wire, exactly as test/r2-d214-gamepad-lane.test.mjs does.
      const simHost = createSimHost({ onStep: s => leanH?.onStep(s) });
      let leanH = null;
      state = createGameState(4242);
      bus = createBus();
      // ships has no page-side facade: setup must run against its native owner.
      registry = { get: () => undefined };
      helpers = {};
      let deliver;
      const lane = createSimLaneRuntime({
        state, bus, registry, helpers: { scenarioContract },
        flags: { lane: 'worker', warnings: [], sab: false },
        channelFactory: () => ({
          onMessage(fn) { deliver = fn; },
          onError() {},
          terminate() {},
          post(message) {
            if (message.kind === 'shutdown') return;
            const msg = structuredClone(message);
            const isInit = msg.kind === 'init';
            if (isInit) { leanH = createLeanWorkerHarness({ init: msg, host: simHost.host }); }
            const op = isInit ? simHost.init(msg) : simHost.tick({ ...msg, kind: 'tick' });
            Promise.resolve(op).then(reply => {
              if (isInit) deliver({ kind: 'ready', seq: msg.seq, ...structuredClone(reply), leanTransport: leanH.ready });
              else {
                reply.commandSequence = Number.isSafeInteger(msg.commandSequence) ? msg.commandSequence : 0;
                leanH.publish(reply, { deliver: m => deliver(structuredClone(m)) });
              }
              pumpLane(lane);
            }, error => deliver({ kind: 'error', seq: msg.seq, message: String(error) }));
          },
        }),
      });
      close = async () => { lane.close(); simHost.shutdown(); };
      await lane.readyPromise;
      boot = async opts => {
        laneSetMode(state, bus, 'loading');
        const ack = await laneRpc('newGameBoot', { opts });
        assert.equal(ack.ok, true, JSON.stringify(ack));
        return ack.result;
      };
      probe = async () => {
        const ack = await laneRpc('probeState');
        assert.equal(ack.ok, true);
        return ack.result;
      };
    }
    try {
      state.render ||= {};
      state.render.cameraCtrl = { setZoom: zoom => cameraZooms.push(zoom), snapToPlayer() {} };
      sandbox.installSandboxGameStartedHook(bus, { state, bus, registry, helpers });
      let opts;
      bus.on('game:new', payload => { opts = payload; });
      sandbox.requestSandboxGame(bus, sandbox.buildSandboxLaunchConfig(preset.config));
      assert.equal(opts.seed, 39039, 'the button emits the fixed practice seed');
      assert.equal((await boot(opts)).ok, true);
      const bootSeed = state.meta.seed;
      const bootHull = state.player.ownedShips[state.player.activeShipIndex]?.defId;
      const native = await probe();
      t.diagnostic(`native seed=${native.seed}; page seed=${state.meta.seed}; page hull=${state.player.ownedShips[state.player.activeShipIndex]?.defId}`);
      await t.test('the fixed seed reaches authority and the page mirror', () => {
        assert.equal(native.seed, 39039, 'the authoritative boot uses the practice seed');
        assert.equal(bootSeed, 39039, 'the boot acknowledgement already carries the fixed seed');
        assert.equal(state.meta.seed, 39039, 'the page mirror receives the actual run seed');
      });
      await t.test('the room has the Hornet, one anchor and two inert targets', () => {
        const active = state.player.ownedShips[state.player.activeShipIndex];
        assert.equal(bootHull, 'ship_hornet', 'the boot acknowledgement already carries the practice hull');
        assert.equal(active.defId, 'ship_hornet', 'the native ships owner supplies the practice Hornet before loading completes');
        assert.equal(state.entities.get(state.playerId).data.defId, 'ship_hornet');
        assert.equal(state.entityList.filter(entity => entity.alive !== false && entity.data?.sandboxMasslineAnchor).length, 1);
        assert.equal(state.entityList.filter(entity => entity.alive !== false && entity.data?.ai == null
          && entity.type === 'ship' && entity.team === 2 && entity.id !== state.playerId).length, 2);
      });
      assert.equal(sandbox.hasPendingSandboxLaunch(), false, 'scene preparation consumes the staged request');
      assert.deepEqual(cameraZooms, [120], 'the camera stays page-owned and is applied exactly once');
      bus.emit('game:started', {});
      assert.deepEqual(cameraZooms, [120], 'the later lifecycle receipt does not replay setup');

      const ceres = sandbox.SCENARIO_PRESETS.find(row => row.id === 'ceres_reference_pocket');
      assert.ok(ceres, 'the curated Ceres reference card is a public Sandbox preset');
      let preparedReceipt = null;
      const offPrepared = bus.on('game:scenePrepared', payload => { preparedReceipt = payload; });
      try {
        sandbox.requestSandboxGame(bus, sandbox.buildSandboxLaunchConfig(ceres.config));
        assert.equal(opts.seed, 47, 'the public Ceres card keeps its fixed seed');
        if (laneName === 'worker') {
          assert.equal(opts.sandboxSetup?.scenarioId, 'ceres_reference_pocket',
            'worker boot receives the selected public preset for canonical setup');
          assert.equal(opts.sandboxSetup?.shipId, 'ship_hornet');
          assert.deepEqual(opts.sandboxSetup?.physicsLoadout, 'physics_toolkit');
        }
        assert.equal((await boot(opts)).ok, true);
        const active = state.player.ownedShips[state.player.activeShipIndex];
        assert.equal(active?.defId, 'ship_hornet', 'the selected preset provisions its intended hull');
        assert.equal(state.entities.get(state.playerId)?.data?.defId, 'ship_hornet',
          'the live player entity uses the worker-owned hull');
        assert.equal(state.world.currentSectorId, CERES_REFERENCE_ACCEPTANCE_ENTRY.sectorId);
        for (const itemId of CERES_REFERENCE_ACCEPTANCE_ENTRY.itemIds) {
          assert.ok(active.fittings.includes(itemId), `the named toolkit fits ${itemId}`);
        }
        assert.equal(state.player.credits, 5000,
          'the isolated preset grants its hull/loadout without changing the fresh campaign wallet');
        assert.equal(sandbox.hasPendingSandboxLaunch(), false,
          'the prepared receipt consumes the pending public Sandbox request');
        assert.equal(Boolean(preparedReceipt?.sandboxSetupApplied), laneName === 'worker',
          'only the worker boot advertises that it applied this simulation setup');
      } finally {
        offPrepared?.();
      }
    } finally { await close(); }
  });
}
