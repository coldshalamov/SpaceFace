// Give the floor fixture a controlled wallet, a kill and two crossings.
// The real tills, clock, ledger and purse decide what the observer sees.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import { floorRoom } from './helpers/swarm-floor.mjs';
import { armSalePad, saleResult, watchSaleReceipts } from './helpers/swarmRound24.mjs';

function cross(t, secondAt, repeatRack = false) {
  const h = floorRoom(t), { state, bus, pilot } = h;
  const wave = 24;
  state.run.wave = wave;
  const plan = planWave({ wave, seed: state.run.seed, arenaId: state.run.arenaId, ruleset: 'swarm' });
  assert.equal(plan.completionRules.kind, 'duration');
  assert.equal(plan.swarm.durationTicks, 90 * 60);
  const twist = Object.create(swarmCourseTwists);
  twist.init({ state, bus });
  t.after(() => twist.destroy());
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  const row = watchSaleReceipts(h);
  h.fund(1000);
  const victim = h.spawn({ type: 'ship', team: 3, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 },
    mass: 30, radius: 10, hull: 40, hullMax: 40,
    data: { lootTableId: 'wasp_swarmer', runWave: wave, runCohort: 'survival' } });
  victim.alive = false;
  bus.emit('entity:killed', { id: victim.id, targetHostileToPlayer: true, killerId: pilot.id, cause: 'player_gun' });
  function buy(id, at, price) {
    h.step(at);
    const pad = h.pad(id), before = state.run.credits;
    Object.assign(pilot.pos, pad.pos);
    h.contact(pad);
    assert.equal(state.run.credits, before, 'crossing alone cannot buy');
    assert.ok(armSalePad(h, pad));
    h.contact(pad);
    assert.equal(before - state.run.credits, price);
  }
  assert.equal(armSalePad(h, h.pad('foundry-tap-west')), false, 'no remote purchase');
  if (repeatRack) {
    pilot.hull = 50;
    buy('foundry-repair-rack', 3, 100);
  } else buy('foundry-tap-west', 3, 450);
  pilot.hull = 50;
  buy('foundry-repair-rack', secondAt, 100);
  h.step(90);
  const admitted = plan.schedule.reduce((n, e) => n + e.count, 0);
  bus.emit('run:waveCleared', { wave, runWave: wave, completionKind: 'duration', admitted, starved: false,
    durationTicks: plan.swarm.durationTicks, killed: 1, left: admitted - 1 });
  bus.flush();
  return { ...row, alive: true, phase: 'cleanup' };
}

test('two real discounted sales pay a tenth of the partial timed clear', t => {
  const row = cross(t, 89);
  assert.equal(row.saleStops, 2);
  assert.equal(row.credited, 1);
  assert.equal(row.clearPay, Math.round(1200 / row.clear.admitted));
  assert.deepEqual(row.bonuses, [{ wave: 24, line: 'Bought low under fire.', credits: Math.round(row.clearPay / 10) }]);
  assert.equal(saleResult(row), null);
  const [first, second] = row.bought, [bonus] = row.bonuses;
  for (const change of [
    { bought: [first, first] }, { bought: [first, { ...second, price: 0 }] },
    { bought: [first, { ...second, atS: 90 }] }, { saleStops: 1 }, { saleSeconds: null },
    { clear: { ...row.clear, durationTicks: 1 } }, { clear: { ...row.clear, completionKind: 'cohort' } },
    { clear: { ...row.clear, starved: true } },
    { credited: 0 }, { bonuses: [] }, { bonuses: [bonus, bonus] }, { bonuses: [{ ...bonus, credits: 120 }] },
    { bonuses: [{ ...bonus, wave: 23 }] }, { alive: false }, { phase: 'active' },
  ]) assert.ok(saleResult({ ...row, ...change }), JSON.stringify(change));
});

test('two real debits at one rack are still one stop', t => {
  const row = cross(t, 40, true);
  assert.equal(row.saleStops, 1);
  assert.equal(row.bought.length, 2);
  assert.deepEqual(row.bonuses, []);
  assert.equal(saleResult(row), 'fewer than two paid pads');
});

test('a crossing right at the bell misses even if the floor has yet to restore its prices', t => {
  const row = cross(t, 90);
  assert.equal(row.saleStops, 1);
  assert.equal(row.bought.length, 1);
  assert.deepEqual(row.bonuses, []);
  assert.equal(saleResult(row), 'fewer than two paid pads');
});
