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

test('a Choir-Tender bearing saved before huskStripped existed deserializes unstripped', (t) => {
  // 5614a66ba2 refuses saves below the supported window (now v26..v40) as
  // older_version, so the v14 machine fixture can no longer load at all. The
  // behaviour it pinned — an absent huskStripped defaults false in
  // uniqueWrecks normalize (uniqueWrecks.js `huskStripped: phase === 'salvaged'
  // && record.huskStripped === true`) — is checked on the live owner instead.
  const wreckId = 'wreck_choir_tender';
  const sim = setup(t, 'sector_helios_prime');
  const { state, bus } = sim;
  const owner = sim.registry.get('uniqueWrecks');
  const player = state.entities.get(state.playerId);
  bus.emit('game:started', {});
  const bearing = state.player.uniqueWrecks.bearings[wreckId];
  bus.emit('scan:pulse', { pos: { ...bearing.exactPos } });
  sim.registry.get('mining')._drainWreck(player, state.entityList.find((e) => e.alive && e.data?.uniqueWreckId === wreckId), 18, 8);
  bus.emit('uniqueWreck:choose', { wreckId, choiceId: 'claim_hardware' });
  assert.equal(bearing.phase, 'salvaged');
  assert.equal(bearing.outcome, 'claimed');
  assert.equal(bearing.huskStripped, false);

  const blob = JSON.parse(JSON.stringify(owner.serialize()));
  delete blob.bearings[wreckId].huskStripped;
  const restored = setup(t, 'sector_helios_prime');
  restored.registry.get('uniqueWrecks').deserialize(blob);
  const loaded = restored.state.player.uniqueWrecks.bearings[wreckId];
  assert.equal(loaded.phase, 'salvaged');
  assert.equal(loaded.outcome, 'claimed');
  assert.equal(loaded.huskStripped, false);
});
