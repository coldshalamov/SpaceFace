import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createBus } from '../src/core/eventBus.js';
import { canonicalStringify, hashCanonicalText, snapshotSimState } from '../src/core/simSnapshot.js';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { rememberedSwarmPilot } from '../src/data/swarmDoorRound.js';
import { rememberSwarmDoorPick, requestCrucibleRun, swarmPlaySetup } from '../src/ui/crucibleLaunch.js';

async function play(pilotId) {
  rememberSwarmDoorPick({ pilotId });
  rememberSwarmDoorPick({ hullId: 'ship_hornet', gunDefId: 'wpn_pulse_laser_s' });
  assert.equal(rememberedSwarmPilot().id, pilotId);
  const setup = swarmPlaySetup({ seed: 73311, arenaId: 'helios_core' });
  const bus = createBus();
  let opts;
  bus.on('game:new', request => { opts = structuredClone(request); });
  assert.ok(requestCrucibleRun(bus, setup, 'swarm'));
  assert.doesNotMatch(JSON.stringify(opts), /"pilotId"|"portrait"|"quip"/);
  const lane = createSimHost();
  try {
    const init = await lane.init({ profile: 'production', seed: 4242,
      scenarioContract: JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url))) });
    const ring = createSimCommandRing();
    pushLaneCommand(ring, { kind: 'mode', mode: 'loading' });
    pushLaneCommand(ring, { kind: 'rpc', id: 'launch', op: 'newGameBoot', args: { opts } });
    const reply = await lane.tick({ tick: 1, steps: 1, ackEnd: init.initRebuild?.end ?? 0, commands: structuredClone(ring.drain()) });
    assert.ok(reply.rpcAcks.find(a => a.id === 'launch')?.ok);
    assert.equal(lane.host.state.run.ruleset, 'swarm');
    return hashCanonicalText(canonicalStringify(snapshotSimState(lane.host.state)));
  } finally { lane.shutdown(); }
}

test('two pilots at the same seed fly the same simulation', async () => {
  const old = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
  try { assert.equal(await play('rook'), await play('mira')); }
  finally { if (old === undefined) delete globalThis.localStorage; else globalThis.localStorage = old; }
});
