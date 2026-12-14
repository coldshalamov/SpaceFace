import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { cargo } from '../src/systems/cargo.js';
import { mining } from '../src/systems/mining.js';
import { salvageActions } from '../src/systems/salvageActions.js';
import { ships } from '../src/systems/ships.js';
import { uniqueWrecks } from '../src/systems/uniqueWrecks.js';

function setup(t, sectorId) {
  const sim = createSimulation({ seed: 4242, systems: [salvageActions, uniqueWrecks, mining, cargo, ships] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sectorId;
  state.player.cargo.capVolume = 400;
  state.player.cargo.capMass = 1e9;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 10, hull: 100, hullMax: 100,
    data: { defId: 'ship_kestrel' },
  });
  state.playerId = player.id;
  return sim;
}

function liveHusk(sim, wreckId) {
  const husk = sim.state.entityList.find((e) => e.alive && e.data?.uniqueWreckId === wreckId);
  assert.ok(husk, 'the bearing still points to a physical wreck');
  assert.equal(husk.data._salvaged, true);
  return husk;
}

for (const [sectorId, wreckId] of [
  ['sector_helios_prime', 'wreck_choir_tender'],
  ['sector_nyx_march', 'wreck_dmc_ironsong'],
]) {
  test(`${wreckId} pays its claimed husk once across sector entry and save restore`, (t) => {
    const sim = setup(t, sectorId);
    const { state, bus } = sim;
    const owner = sim.registry.get('uniqueWrecks');
    const player = state.entities.get(state.playerId);
    const drain = (wreck) => sim.registry.get('mining')._drainWreck(player, wreck, 18, 8);
    bus.emit('game:started', {});
    const bearing = state.player.uniqueWrecks.bearings[wreckId];
    bus.emit('scan:pulse', { pos: { ...bearing.exactPos } });
    assert.equal(bearing.phase, 'fixed');
    drain(state.entityList.find((e) => e.alive && e.data?.uniqueWreckId === wreckId));
    assert.equal(bearing.phase, 'decision');
    bus.emit('uniqueWreck:choose', { wreckId, choiceId: 'claim_hardware' });
    assert.equal(bearing.phase, 'salvaged');
    assert.equal(bearing.outcome, 'claimed');

    bus.emit('sector:enter', { sectorId });
    const husk = liveHusk(sim, wreckId);
    assert.ok(husk.data.salvagePool.cmdty_scrap_metal > 0);
    drain(husk);
    assert.equal(husk.alive, false);
    assert.equal(bearing.huskStripped, true);
    bus.emit('sector:enter', { sectorId });
    assert.deepEqual(liveHusk(sim, wreckId).data.salvagePool, {});

    const restored = setup(t, sectorId);
    restored.registry.get('uniqueWrecks').deserialize(owner.serialize());
    restored.bus.emit('sector:enter', { sectorId });
    assert.equal(restored.state.player.uniqueWrecks.bearings[wreckId].huskStripped, true);
    assert.deepEqual(liveHusk(restored, wreckId).data.salvagePool, {});
  });
}

test('a v14 save with a Choir-Tender bearing loads with its husk unstripped', (t) => {
  const fixture = new URL('./fixtures/saves/machine/v14-primary.json', import.meta.url);
  const envelope = JSON.parse(readFileSync(fixture, 'utf8'));
  const prior = envelope.data.player.uniqueWrecks.bearings.wreck_choir_tender;
  assert.equal(Object.hasOwn(prior, 'huskStripped'), false);
  const runtime = createAuthoritativeRuntime({ profileId: 'production', nodeSafeOnly: true, seed: 4242 });
  t.after(() => runtime.dispose());
  assert.equal(runtime.getSystem('save').loadEnvelope(envelope, 'machine-copy'), true);
  const bearing = runtime.state.player.uniqueWrecks.bearings.wreck_choir_tender;
  assert.equal(bearing.phase, prior.phase);
  assert.equal(bearing.huskStripped, false);
});
