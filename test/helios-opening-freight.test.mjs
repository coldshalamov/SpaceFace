import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createSimCommandRing, pushLaneCommand } from '../src/sim/runtime/simCommandChannel.js';
import { SECTORS } from '../src/data/sectors.js';
import { packagedPropSpec } from '../src/render/visualOverrides.js';

const ROWS = SECTORS.find(s => s.id === 'sector_helios_prime').openingFreight;

test('a real New Game leaves three loose loads beside the seat, each with its own model, a save keeps them, and nothing takes them before the pilot does', async () => {
  const host = createSimHost();
  try {
    const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
    await host.init({ profile: 'production', seed: 3, scenarioContract });
    const { state, registry } = host.host;
    const ring = createSimCommandRing();
    pushLaneCommand(ring, { kind: 'mode', mode: 'loading' });
    pushLaneCommand(ring, { kind: 'rpc', id: 'boot', op: 'newGameBoot', args: { opts: { seed: 3 } } });
    const boot = await host.tick({ tick: 1, steps: 0, commands: ring.drain(), ackEnd: 0 });
    assert.equal(boot.rpcAcks.find(row => row.id === 'boot')?.result?.ok, true);

    const pods = () => [...state.entities.values()].filter(e => e.alive && ROWS.some(r => r.name === e.data?.name));
    assert.equal(pods().length, ROWS.length);
    const cooked = JSON.parse(readFileSync(new URL('../assets/cooked/places/sector_helios_prime.json', import.meta.url))).records;
    const seat = state.entities.get(state.playerId).pos;
    const saved = registry.get('save')._serializeEntities().persistent;
    for (const row of ROWS) {
      const pod = pods().find(e => e.data.name === row.name);
      assert.ok(Math.hypot(pod.pos.x - seat.x, pod.pos.z - seat.z) < 80, `${row.name} is within reach of the seat`);
      assert.ok(existsSync(new URL(`../assets/ships/release/parts/${packagedPropSpec(pod)?.file}`, import.meta.url)), `${row.name} has a shipped model`);
      assert.ok(cooked[`sector-place|dressing:${row.placeId}`], `${row.name} uses a model Helios already loads`);
      const kept = saved.find(e => e.id === pod.id);
      assert.equal(kept?.data.name, row.name, 'a save keeps the load');
      assert.equal(kept.data.packagedPropFile, pod.data.packagedPropFile, 'and what it looks like');
      assert.equal(kept.data.ropeToTake, true, 'and that only the Rope takes it');
    }

    // Seed 3 shoves the ship over the scrap cage, and the Slipway stream runs through the yard.
    pushLaneCommand(ring, { kind: 'mode', mode: 'flight' });
    for (let tick = 2; tick < 74; tick++) await host.tick({ tick, steps: 5, commands: ring.drain(), ackEnd: 0 });
    assert.ok(state.simTime > 5);
    assert.deepEqual(pods().map(e => e.data.name).sort(), ROWS.map(r => r.name).sort(), 'six seconds in, all three still float there');
  } finally { host.shutdown(); }
});
