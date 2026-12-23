import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { rateRelease } from '../src/systems/tetherGameplay.js';
import { POD_INTAKE_LAW } from '../src/economy/freightCausality.js';

const SEED = 4242;
const STATION = 'station_ceres';
const ORE = 'cmdty_ore_iron';

// Focused owner/event-boundary tests, without renderer or physics claims. Physical pods are
// created by cargo.jettison and consumed through the real core removeEntity helper.
function boot(t) {
  const sim = createSimulation({ seed: SEED, systems: [economy, cargo] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_ceres_belt';
  state.player.credits = 200000;
  const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, team: 0 });
  state.playerId = player.id;
  sim.spawn({ type: 'station', pos: { x: 100, z: 0 }, data: { stationId: STATION } });
  const econ = sim.registry.get('economy');
  econ.ensureMarket(STATION);
  bus.emit('dock:docked', { stationId: STATION });
  const stock = () => econ.getMarket(STATION)[ORE].stock;
  return { sim, state, bus, econ, stock };
}

function dump(h, qty) {
  addCargo(h.state, ORE, qty);
  const before = new Set(h.state.entities.keys());
  assert.equal(h.sim.registry.get('cargo').jettison(ORE, qty), qty);
  const pods = [...h.state.entities.values()].filter((e) => !before.has(e.id));
  assert.equal(pods.length, 1, 'one actual physical pod leaves the hold');
  return pods[0];
}

test('seed 4242: five physical pod intakes pay the discount, add exact goods and dedupe', (t) => {
  const h = boot(t);
  let expectedCredits = h.state.player.credits;
  const stock0 = h.stock();
  const payloads = [];
  let units = 0;
  for (let i = 0; i < 5; i++) {
    const qty = i + 1;
    const pod = dump(h, qty);
    const unitPrice = h.econ.getMarket(STATION)[ORE].lastSell;
    assert.ok(unitPrice > 0);
    const p = { intakeId: `r480-pod-${i}`, podId: String(pod.id), stationId: STATION, commodityId: ORE, qty };
    h.bus.emit('cargo:podIntake', p);
    assert.equal(p.result?.ok, true);
    expectedCredits += Math.round(unitPrice * qty * POD_INTAKE_LAW.payFrac);
    units += qty;
    assert.equal(h.state.player.credits, expectedCredits);
    assert.equal(h.stock(), stock0 + units);
    assert.equal(h.state.entities.has(pod.id), false, 'physical custody leaves the world');
    payloads.push(p);
    h.bus.emit('cargo:podIntake', { ...p });
    assert.equal(h.state.player.credits, expectedCredits);
    assert.equal(h.stock(), stock0 + units);
  }
  const saved = JSON.parse(JSON.stringify(h.econ.serialize()));
  const cold = boot(t);
  cold.state.player.credits = expectedCredits;
  cold.econ.deserialize(saved);
  for (const p of payloads) cold.bus.emit('cargo:podIntake', { ...p });
  assert.equal(cold.state.player.credits, expectedCredits, 'reload cannot pay accepted pods again');
  assert.equal(cold.stock(), stock0 + units);
});

test('seed 4242: rejected pod intake preserves credits, market stock and the physical pod', (t) => {
  const h = boot(t);
  const pod = dump(h, 2);
  const credits0 = h.state.player.credits;
  const stock0 = h.stock();
  for (const change of [{ qty: 0 }, { stationId: 'missing-station' }, { podId: 'missing-pod' }]) {
    const p = { intakeId: 'r480-rejected', podId: String(pod.id), stationId: STATION, commodityId: ORE, qty: 2, ...change };
    h.bus.emit('cargo:podIntake', p);
    assert.equal(p.result?.ok, false);
    assert.equal(h.state.player.credits, credits0);
    assert.equal(h.stock(), stock0);
    assert.equal(h.state.entities.has(pod.id), true);
  }
});

test('seed 4242: five deliberate release receipts route physical pods into the nearby chute', (t) => {
  const h = boot(t);
  const credits0 = h.state.player.credits;
  const stock0 = h.stock();
  for (let i = 0; i < 5; i++) {
    const pod = dump(h, 1);
    // Exercise the real release-rating payload and receiver boundary. This does not certify
    // tether dynamics or a full browser route; no synthetic cargo:podIntake bridges the gap.
    h.bus.emit('tether:releaseRated', rateRelease(h.state, pod.id, { deliberate: true }));
  }
  h.sim.runTicks(60);
  assert.equal(h.stock(), stock0 + 5, 'deliberate releases must reach the intake owner');
  assert.ok(h.state.player.credits > credits0, 'five slung pods must pay');
});

test('seed 4242: old economy saves restore empty additive defaults without creating value', (t) => {
  const h = boot(t);
  const credits0 = h.state.player.credits;
  const stock0 = h.stock();
  const saved = JSON.parse(JSON.stringify(h.econ.serialize()));
  delete saved.marketPlay;
  h.econ.deserialize(saved);
  assert.deepEqual(h.state.economy.podIntakeReceipts, []);
  assert.deepEqual(h.state.economy.coldChain, {});
  assert.deepEqual(h.state.economy.auditorPenn.byStation, {});
  assert.ok(h.state.player.credits <= credits0);
  assert.equal(h.stock(), stock0);
});
