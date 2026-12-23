// W2-B O43 — the Dump Chute never grows the save one receipt per pod.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { economy } from '../src/systems/economy.js';
import { cargo } from '../src/systems/cargo.js';
import { POD_INTAKE_LAW } from '../src/economy/freightCausality.js';

const SEED = 4242;
const STATION = 'station_ceres';
const ORE = 'cmdty_ore_iron';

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
  return { sim, state, bus, econ };
}

// -- O43c: Dump Chute journal ------------------------------------------------------------

function intake(h, i, qty = 1) {
  const p = { intakeId: `w2b-pod-${i}`, stationId: STATION, commodityId: ORE, qty };
  h.bus.emit('cargo:podIntake', p);
  return p;
}

test('500 dumps keep the committed-intent journal and the save bounded', (t) => {
  const h = boot(t);
  const saveSize = () => JSON.stringify(h.econ.serialize()).length;
  for (let i = 0; i < 200; i++) assert.equal(intake(h, i).result?.ok, true);
  const at200 = saveSize();
  for (let i = 200; i < 500; i++) assert.equal(intake(h, i).result?.ok, true);
  const journal = h.state.economy.committedIntents || {};
  assert.equal(Object.keys(journal).filter((k) => k.startsWith('pod-intake:')).length, 0,
    'no per-pod rows in the unbounded journal');
  assert.ok(Object.keys(journal).length < 8, 'the journal is not growing with dumps');
  assert.ok(h.state.economy.podIntakeReceipts.length <= POD_INTAKE_LAW.maxAccepted);
  const at500 = saveSize();
  assert.ok(at500 <= at200 + 64, `save size is flat after the ring fills (${at200} -> ${at500})`);
});

test('duplicate pod intakes are still rejected, before and after a reload', (t) => {
  const h = boot(t);
  const credits0 = h.state.player.credits;
  const first = intake(h, 1, 3);
  assert.equal(first.result.ok, true);
  const paid = h.state.player.credits - credits0;
  assert.ok(paid > 0);

  const replay = intake(h, 1, 3);
  assert.equal(replay.result.ok, true);
  assert.equal(replay.result.duplicate, true);
  assert.equal(h.state.player.credits, credits0 + paid, 'a replay pays nothing');

  const conflict = intake(h, 1, 4);
  assert.equal(conflict.result.ok, false);
  assert.equal(conflict.result.reason, 'receipt_conflict');

  const saved = JSON.parse(JSON.stringify(h.econ.serialize()));
  const cold = boot(t);
  cold.state.player.credits = credits0 + paid;
  cold.econ.deserialize(saved);
  const again = intake(cold, 1, 3);
  assert.equal(again.result.duplicate, true, 'the receipt ring survives the save');
  assert.equal(cold.state.player.credits, credits0 + paid);
});

test('an old save with one journal row per dumped pod sheds them on load', (t) => {
  const h = boot(t);
  intake(h, 1);
  const saved = JSON.parse(JSON.stringify(h.econ.serialize()));
  saved.committedIntents = { 'other:keep': { receipt: { id: 1 } } };
  for (let i = 0; i < 300; i++) saved.committedIntents[`pod-intake:legacy-${i}`] = { receipt: { i }, result: { ok: true } };
  const cold = boot(t);
  cold.econ.deserialize(saved);
  assert.deepEqual(Object.keys(cold.state.economy.committedIntents), ['other:keep']);
  assert.ok(cold.state.economy.podIntakeReceipts.length <= POD_INTAKE_LAW.maxAccepted);
});
