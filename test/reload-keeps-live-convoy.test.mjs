import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { createAdventureFirstHour } from '../src/testing/bots/adventureRoute.js';
import { BotInputBridge } from '../src/testing/bots/harness.js';
import { createBotWorldSnapshot, createPilotBot } from '../src/testing/bots/pilotBot.js';

test('Continue keeps a working sweep tug alive with its saved hull until a real kill', async (t) => {
  // Follow adv-sector-traffic through the spill so the outgoing sweep still owns a tug ID.
  const seed = 73311;
  const host = await bootSimHost({ seed });
  t.after(() => host.dispose());
  await host.enterFlight();
  const { state, registry } = host;
  const route = createAdventureFirstHour(host);
  const pilot = createPilotBot({ seed, persona: 'ghost:ordinary' });
  const bridge = new BotInputBridge({ state, getSystem: name => registry.get(name) });
  for (let tick = 0; tick < 450; tick++) {
    const snapshot = createBotWorldSnapshot(state);
    const intent = route.controls(snapshot) ?? pilot.decide(snapshot);
    if (intent?.verbPress) bridge.pressOneShot(intent.verbPress);
    bridge.apply(intent);
    await host.step(1);
    bridge.drainActionReceipts();
  }
  route.dispose();

  const tug = state.entityList.find(e => e.alive && e.data?.plantsSweepSquad);
  assert.ok(tug?.data.worldRecordId, 'the spill dispatched a durable tug');
  const { worldRecordId } = tug.data;
  const hull = tug.hull;
  const envelope = registry.get('save').serialize('convoy');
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

  registry.get('combat').kill(restored, state.playerId);
  assert.equal(restored.alive, false);
  assert.equal(record().alive, false);
  assert.equal(record().outcome, 'destroyed');
});
