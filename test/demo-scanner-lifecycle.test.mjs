import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { scanner } from '../src/systems/scanner.js';
import { admitNpcCounterplayBark, barkDirector } from '../src/systems/barkDirector.js';

// The scanner pulse cooldown is an absolute simTime deadline held on the system instance,
// never serialized. New Game and loading an older save both restart the clock below that
// deadline, so without a lifecycle reset one late-run pulse disables scanning for the
// whole next run. The reset under test is the real New Game boot through the public
// host launch route, not a hand-called hook.

function boot(systems = [scanner]) {
  const sim = createSimulation({ seed: 9021, systems });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.input.actions = state.input.actions || {};
  state.world.currentSectorId = 'sector_test_signals';
  state.world.activeSector = { id: 'sector_test_signals', pois: [] };
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100, data: {},
  });
  state.playerId = player.id;
  const pulses = [];
  bus.on('scan:pulse', (p) => pulses.push(p));
  return { sim, state, bus, player, pulses };
}

function pulse(t) {
  t.state.input.actions.scanPulse = true;
  t.sim.runTicks(1);
}

async function bootNewGame(host, seed, id) {
  const reply = await host.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', id, op: 'newGameBoot', args: { opts: { seed } } });
  const ack = reply.rpcAcks?.find(row => row.id === id);
  assert.ok(ack?.ok && ack.result?.ok, 'new-game boot refused: ' + JSON.stringify(ack)?.slice(0, 300));
  await host.send(0, { kind: 'mode', mode: 'flight' });
}

test('a New Game boot clears scanner cooldown/state and bark receipt cache', async () => {
  const host = await createSimTestHost({ seed: 9021 });
  try {
    const { state, bus } = host;
    const pulses = [];
    bus.on('scan:pulse', (p) => pulses.push(p));
    // The production input owner rewrites state.input.actions every tick (it
    // publishes before the scanner reads), so a hand-set flag never reaches the
    // scanner — and actions does not exist until input first publishes. Pulse
    // through the public lane input route instead: a KeyC tap (the scanPulse
    // binding) queued as lane dom-event descriptors, then one stepped tick.
    const hostPulse = async () => {
      host.injectInput({ type: 'keydown', code: 'KeyC', pressed: true });
      host.injectInput({ type: 'keyup', code: 'KeyC', pressed: false });
      await host.step(1);
    };

    // A pulse at a late-run clock holds the scanner for 8 s of sim time.
    state.simTime = 3600;
    await hostPulse();
    assert.equal(pulses.length, 1);
    await hostPulse();
    assert.equal(pulses.length, 1, 'immediate re-pulse is inside the cooldown');
    state.simTime = 3607;
    await hostPulse();
    assert.equal(pulses.length, 1, 'still locked 7 s after the pulse');
    state.simTime = 3609;
    await hostPulse();
    assert.equal(pulses.length, 2, 'cooldown expired: pulse is allowed again');

    // Seed the run-local state a New Game must not inherit — including ephemeral
    // absolute-simTime latches on the barkDirector instance itself.
    state.signalInvestigation.completed['sig_old'] = { id: 'sig_old', outcome: 'investigated' };
    state.signalInvestigation.receipts.push({ id: 'sig_old', outcome: 'investigated', completedAt: 3590 });
    state.barkDirector.entities['1'] = {
      entityId: '1', factionId: 'faction_reach', lastSituation: 'warn',
      lastSpokenAt: 3590, said: { warn: true }, history: [{ situation: 'warn' }],
    };
    const bark = host.registry.get('barkDirector');
    bark._npcCounterplayAt = 3600;
    bark._bodyNearMisses.set(999, { until: 9999 });

    // The public New Game boot restarts the clock and runs the fresh-run reset pass.
    await bootNewGame(host, 9021, 'demo-scanner-new-game');

    assert.deepEqual(state.signalInvestigation.receipts, []);
    assert.deepEqual(state.signalInvestigation.completed, {});
    assert.equal(Object.keys(state.barkDirector.entities).length, 0,
      'New Game must clear per-entity bark records');
    assert.equal(bark._bodyNearMisses.size, 0, 'old near-miss tracks must not survive New Game');
    assert.ok(
      admitNpcCounterplayBark(bark, { actorId: 'npc_1', role: 'specialist' }, state.simTime),
      'counterplay cadence latch must not carry the old run\'s timestamp into a fresh clock',
    );

    // The old late-run deadline must not follow the fresh clock: scanning works at t≈0.
    await hostPulse();
    assert.equal(pulses.length, 3, 'scan works immediately after New Game reset');
  } finally { host.dispose(); }
});

test('deserialize drops the transient pulse cooldown but keeps saved signal state', () => {
  const t = boot([scanner]);
  const { state } = t;
  const instance = t.sim.registry.get('scanner');

  state.simTime = 3600;
  pulse(t);
  assert.equal(t.pulses.length, 1);

  // Persisted signal work rides the serialized sidecar.
  state.signalInvestigation.completed['sig_keep'] = { id: 'sig_keep', outcome: 'investigated' };
  state.signalInvestigation.receipts.push({ id: 'sig_keep', outcome: 'investigated', completedAt: 3590 });
  const saved = instance.serialize();

  // Loading an older save restores a lower clock; the old deadline is meaningless there.
  state.simTime = 100;
  state.signalInvestigation = null;
  instance.deserialize(saved);

  pulse(t);
  assert.equal(t.pulses.length, 2, 'scan is not locked out after loading an earlier save');
  assert.ok(state.signalInvestigation.completed['sig_keep'], 'completed signals survive the load');
  assert.equal(state.signalInvestigation.receipts.length, 1);
  assert.equal(state.signalInvestigation.receipts[0].id, 'sig_keep');
});

test('destroy unsubscribes the ghost-swarm listener; a replacement owns it alone', () => {
  const t = boot([scanner]);
  const { state, bus } = t;
  const first = t.sim.registry.get('scanner');
  const ghostCount = () => state.entityList.filter(
    (e) => e.data && (e.data.isGhost || e.data.ghost),
  ).length;

  first.destroy();
  bus.emit('sensorGhost:swarm', { pos: { x: 0, z: 0 }, count: 2, encounterId: 'demo' });
  assert.equal(ghostCount(), 0, 'a destroyed scanner must not answer swarm events');

  // A replacement on the same bus is the single listener — exactly the asked count spawns.
  const second = Object.assign({}, scanner);
  second.init({ state, bus, helpers: t.sim.helpers, registry: t.sim.registry });
  bus.emit('sensorGhost:swarm', { pos: { x: 0, z: 0 }, count: 2, encounterId: 'demo' });
  assert.equal(ghostCount(), 2, 'one live listener spawns exactly the requested ghosts');
});
