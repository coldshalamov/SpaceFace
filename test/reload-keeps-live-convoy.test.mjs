import test from 'node:test';
import assert from 'node:assert/strict';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';

test('Continue keeps a working sweep tug alive with its saved hull until a real kill', async (t) => {
  const seed = 73311;
  const host = await bootSimHost({ seed });
  t.after(() => host.dispose());
  await host.enterFlight();
  const { state, registry } = host;
  // Trigger the production spill directly. A pilot flying the departure no longer
  // has to hit a loaded freighter to reach the save/restore boundary.
  const player = state.entities.get(state.playerId);
  const hauler = host.host.sim.spawn({
    type: 'ship', team: 2, pos: { x: player.pos.x + 900, z: player.pos.z + 800 },
    vel: { x: 0, z: 0 }, radius: 20, hull: 100, hullMax: 100,
    data: { trafficRole: 'hauler', cargo: { cmdty_ore_iron: 12 } },
  });
  let spill, dispatch;
  host.bus.on('freight:cargoSpilled', p => { spill = p; });
  host.bus.on('plants:sweepStart', p => { dispatch = p; });
  const pod = registry.get('traffic')._spillHaulerCargoFromViolence(hauler, player);
  assert.ok(spill, 'the departure spilled freight');
  assert.ok(pod?.alive && spill.podIds.includes(pod.id));
  assert.equal(hauler.data.cargo.cmdty_ore_iron + spill.qty, 12);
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
