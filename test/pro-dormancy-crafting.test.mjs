import assert from 'node:assert/strict';
import test from 'node:test';

import { getSystemActivityScope } from '../src/core/activityScheduler.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { calendarCohortTickMod, CALENDAR_CLOCK_PERIOD_TICKS } from '../src/runtime/authoritativeSystemManifest.js';
import { BLUEPRINT_BY_ID } from '../src/data/blueprints.js';
import { addCargo } from '../src/systems/cargo.js';
import { crafting } from '../src/systems/crafting.js';
import { ships } from '../src/systems/ships.js';

const N = 3600;
const DT = 1 / 60;
const STATION = 'station_helios';
const STATION_SECTOR = 'sector_helios_prime';
const SAVE_TICK = 29 * CALENDAR_CLOCK_PERIOD_TICKS + calendarCohortTickMod('crafting');

function fixture(bpId, saved = null) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.runtime = { profileId: 'production' };
  state.world.currentSectorId = 'sector_ceres_belt';
  const bus = createBus();
  const receipts = [];
  bus.on('craft:complete', payload => receipts.push({ tick: state.tick, ...payload }));
  const inventoryOwner = Object.create(ships);
  inventoryOwner.state = state;
  inventoryOwner.bus = bus;
  const owner = Object.create(crafting);
  owner.init({ state, bus, registry: { get(id) { return id === 'ships' ? inventoryOwner : null; } } });
  const bp = BLUEPRINT_BY_ID.get(bpId);
  assert.equal(owner.buildTime(bp), 20, 'use a real, current timed fabrication recipe');
  if (saved) {
    state.tick = saved.tick;
    state.simTime = saved.simTime;
    state.player = structuredClone(saved.player);
    state.world = structuredClone(saved.world);
    owner.deserialize(saved.crafting);
  } else {
    if (bp.requiresTech) state.player.researchedNodes.push(bp.requiresTech);
    for (const [id, qty] of Object.entries(bp.inputs)) assert.equal(addCargo(state, id, qty), qty);
    assert.equal(owner.build(bpId, STATION), true, 'enqueue through the actual build/input-consumption path');
  }
  const partitions = partitionUpdateSystems([owner], { state, bus });
  return { state, bus, owner, inventoryOwner, partitions, receipts, bpId,
    dueUpdates: saved?.dueUpdates || 0 };
}

function saveReload(run) {
  // This boundary is a real calendar due tick, before either inventory grant.
  // Both clock and owner use their normal restore boundary; no historical state
  // is invented to compensate for the rejected dormant rule.
  const saved = JSON.parse(JSON.stringify({ tick: run.state.tick, simTime: run.state.simTime,
    player: run.state.player, world: run.state.world, crafting: run.owner.serialize(),
    dueUpdates: run.dueUpdates }));
  run.partitions.dispose();
  return fixture(run.bpId, saved);
}

function runRoute(bpId, { dormant = false, saveAt = null } = {}) {
  let run = fixture(bpId);
  for (let tick = 1; tick <= N; tick++) {
    const state = run.state;
    state.tick = tick;
    state.simTime = tick * DT;
    for (const owner of updateQueueForThisStep(run.partitions, state)) {
      const dt = run.partitions.updateDt(owner, DT, state);
      run.dueUpdates++;
      if (!dormant) owner.update(dt, state);
    }
    if (tick === 1800) {
      assert.equal(run.inventoryOwner.grantModule({ defId: 'mod_cargo_net_s', reason: 'route-reward' }), true);
    }
    if (tick === saveAt) run = saveReload(run);
  }
  run.state.world.currentSectorId = STATION_SECTOR;
  run.state.tick = N + 1;
  run.state.simTime = (N + 1) * DT;
  // The rejected elapsed-time candidate is confined to this witness. All actual
  // products are granted by the unchanged rule and the real ships authority.
  run.owner.update(dormant ? (N + 1) * DT : DT, run.state);
  run.partitions.dispose();
  return run;
}

function ownedState(run) {
  return { crafting: run.owner.serialize(),
    // Crafting itself writes these persistent product records. Comparing only
    // empty completed queues would hide the changed item identities/order.
    moduleInventory: structuredClone(run.state.player.moduleInventory) };
}

for (const bpId of ['bp_build_shield_s', 'bp_build_cargopod_m']) {
  test(`crafting ${bpId}: 3600-tick dormancy changes persistent grant identity, including after save`, () => {
  assert.equal(getSystemActivityScope('crafting'), 'global');
    const awake = runRoute(bpId);
    const savedAwake = runRoute(bpId, { saveAt: SAVE_TICK });
    const dormant = runRoute(bpId, { dormant: true });
    const savedDormant = runRoute(bpId, { dormant: true, saveAt: SAVE_TICK });
    const productId = BLUEPRINT_BY_ID.get(bpId).outputs.id;
    const aProduct = awake.state.player.moduleInventory.find(item => item.defId === productId);
    const bProduct = dormant.state.player.moduleInventory.find(item => item.defId === productId);
    assert.ok(awake.dueUpdates >= 120, 'the production calendar actually executes nonempty fabrication work');
    assert.equal(awake.receipts.length, 1);
    assert.equal(dormant.receipts.length, 1);
    assert.ok(awake.receipts[0].tick < 1800, 'fabrication completes before the independent reward');
    assert.equal(dormant.receipts[0].tick, N + 1);
    assert.equal(awake.state.player.moduleInventory.length, 2);
    assert.equal(dormant.state.player.moduleInventory.length, 2);
    assert.ok(aProduct && bProduct);
    assert.notEqual(aProduct.instanceId, bProduct.instanceId,
      'a delayed grant changes its saved item identity, even when the recipe and quantity agree');
    assert.deepEqual(savedAwake.owner.serialize(), awake.owner.serialize());
    assert.deepEqual(ownedState(savedAwake), ownedState(awake), 'ordinary save/reload retains the reference result');
    assert.deepEqual(ownedState(savedDormant), ownedState(dormant),
      'owner serialization while dormant preserves the same rejected wake result');
    const mismatch = `crafting rejected: ${aProduct.instanceId} became ${bProduct.instanceId}; delayed completion reorders the shared inventory authority`;
    if (process.env.SF_DORMANCY_REQUIRE_EQUIVALENCE === '1') {
      assert.deepEqual(ownedState(dormant), ownedState(awake), mismatch);
    } else {
      assert.notDeepEqual(ownedState(dormant), ownedState(awake), mismatch);
    }
  });
}
