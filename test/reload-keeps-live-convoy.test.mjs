import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createAdventureFirstHour } from '../src/testing/bots/adventureRoute.js';
import { BotInputBridge } from '../src/testing/bots/harness.js';
import { createBotWorldSnapshot, createPilotBot } from '../src/testing/bots/pilotBot.js';

test('Continue keeps a working sweep tug alive with its saved hull until a real kill', async (t) => {
  // This departure crowds the first seven berths beside the spill.
  const seed = 73311;
  const host = await bootSimHost({ seed });
  t.after(() => host.dispose());
  await host.enterFlight();
  const { state, registry } = host;
  const route = createAdventureFirstHour(host);
  const pilot = createPilotBot({ seed, persona: 'ghost:ordinary' });
  const bridge = new BotInputBridge({ state, getSystem: name => registry.get(name) });
  let spill, dispatch;
  host.bus.on('freight:cargoSpilled', p => { spill = p; });
  host.bus.on('plants:sweepStart', p => { dispatch = p; });
  for (let tick = 0; !spill && tick < 600; tick++) {
    const snapshot = createBotWorldSnapshot(state);
    const intent = route.controls(snapshot) ?? pilot.decide(snapshot);
    if (intent?.verbPress) bridge.pressOneShot(intent.verbPress);
    bridge.apply(intent);
    await host.step(1);
    bridge.drainActionReceipts();
  }
  route.dispose();

  assert.ok(spill, 'the departure spilled freight');
  const tug = state.entities.get(dispatch?.sweeperId);
  assert.ok(tug?.alive && tug.data.plantsSweepSquad, 'the spill dispatched a working tug');
  tug.hull -= 13; // Distinguish the saved hull from a fresh replacement.
  const hull = tug.hull;
  const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('convoy')));
  // Save binds new convoys on detached copies, leaving the running world alone.
  const carrier = envelope.data.entities.persistent.find(e => e.id === tug.id);
  const worldRecordId = carrier?.data.worldRecordId;
  assert.ok(worldRecordId, 'the tug has a durable identity in the save');
  const saved = envelope.data.world.records.byId[worldRecordId];
  assert.equal(saved.kind, 'convoy');
  assert.equal(saved.alive, true);
  assert.equal(saved.hull, hull);

  assert.equal((await host.reload(envelope)).ok, true);
  const record = () => state.world.records.byId[worldRecordId];
  assert.equal(record().alive, true);
  assert.equal(record().outcome, 'active');
  assert.equal(record().hull, hull);
  const ships = state.entityList.filter(e => e.data?.worldRecordId === worldRecordId);
  assert.equal(ships.length, 1);
  const [restored] = ships;
  assert.notEqual(restored, tug);
  assert.equal(restored.alive, true, 'the outgoing sweep must not dismiss the saved tug');
  assert.equal(restored.hull, hull);
  assert.ok(state.traffic.freighters.some(f => f.id === restored.id && f.role === 'tug'),
    'traffic takes over the saved tug when the spill ends');

  registry.get('combat').kill(restored, state.playerId);
  assert.equal(restored.alive, false);
  assert.equal(record().alive, false);
  assert.equal(record().outcome, 'destroyed');
});
