import test from 'node:test';
import assert from 'node:assert/strict';
import { SOLSTICE as C } from '../src/data/solstice.js';
import { distanceXZ, prismFocalGoal } from '../src/characters/solsticeRules.js';
import { lantern } from './helpers/solsticeEncounter.mjs';

test('streaming in and watching Solstice for 30 seconds earns no bloom, crystals or wisp', async t => {
  const { sim, state, bus, system, core, hail, crystals } = await lantern(t);
  let blooms = 0;
  bus.on('solstice:bloom', () => blooms++);
  for (const [i, prism] of system._prisms.entries()) {
    assert.ok(Math.abs(distanceXZ(prism.pos, core.pos) - C.orbitRadius) < 0.1);
    assert.ok(distanceXZ(prism.pos, prismFocalGoal(i, 0, core.pos)) > C.focalTolerance);
  }
  sim.runTicks(30 * 60);
  assert.equal(state.solstice.met, false);
  assert.equal(state.solstice.bloomed, false);
  assert.equal(core.data.solsticePose.bloomProgress, 0);
  hail();
  sim.runTicks(3 * 60);
  hail();
  assert.equal(state.solstice.met, true);
  assert.equal(blooms, 0);
  assert.equal(crystals().length, 0);
  assert.equal(state.solstice.wispActive, false);
  assert.ok(!state.entityList.some(e => e.data?.solsticePart === 'wisp'));
});

test('three successive Massline tows and one continuous hold pay exactly one Supernova Bloom', async t => {
  const { sim, state, bus, system, core, hail, tow, crystals } = await lantern(t);
  const pose = core.data.solsticePose;
  let blooms = 0;
  bus.on('solstice:bloom', () => blooms++);
  hail();
  assert.equal(pose.phase, 'awake');
  for (let i = 0; i < 3; i++) {
    assert.equal(pose.bloomProgress, 0);
    tow(i);
    assert.equal(blooms, 0);
  }
  for (let i = 0; i < 600 && !pose.bloomProgress; i++) sim.step();
  assert.ok(pose.bloomProgress > 0 && pose.bloomProgress < 1);
  assert.deepEqual(pose.prismResonance, [true, true, true]);
  assert.equal(crystals().length, 0);
  const remaining = (1 - pose.bloomProgress) * C.bloomHoldTime;
  sim.runTicks(Math.floor(remaining * 60) - 1);
  assert.equal(blooms, 0, 'all three nodes must stay in tune for the full hold');
  sim.runTicks(3);
  assert.equal(blooms, 1);
  assert.equal(pose.phase, 'resonance');
  assert.equal(pose.bloomProgress, 1);
  assert.deepEqual(pose.prismResonance, [false, false, false]);
  assert.equal(crystals().length, 3);
  for (const { data } of crystals()) {
    assert.equal(data.kind, 'ore');
    assert.equal(data.commodityId, 'cmdty_crystal_lumin');
    assert.equal(data.amount, 2);
  }
  sim.runTicks(5 * 60);
  assert.equal(blooms, 1);
  assert.equal(state.solstice.bloomsCount, 1);
  assert.equal(crystals().length, 3);
  hail();
  assert.equal(state.solstice.wispActive, true);
  assert.ok(system._wispRef?.alive);
});
