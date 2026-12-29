// A lightPacks section from an earlier Blood build: rows without permanent numbers. The battle system owns the
// section now and must refuse such a pack whole. The save still loads, pays nothing and does not echo it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './fixtures/save-capture-scenarios.mjs';

const LIGHT_PACKS = {
  v: 1,
  packs: [{
    id: 'saved:r7_raid', factionId: 'faction_reach', share: 0.02, xp: 3.25,
    cleared: true, left: 24, wave: 3, wait: 0.8,
    rows: [['wasp_swarmer', 1234.56, -789.12, 42.5, -17.25, 0.71, -0.7, 13.3, 10, 0, 0]],
  }],
};

test('a lightPacks section in the older shape loads, and drops on re-save', t => {
  const sim = boot(4242);
  t.after(() => sim.dispose());
  const saver = sim.registry.get('save');
  const creditsBefore = sim.state.player.credits;

  const data = JSON.parse(JSON.stringify(saver.serializeData()));
  assert.equal('lightPacks' in data, false, 'no raid, no section');
  data.lightPacks = structuredClone(LIGHT_PACKS);

  saver._restore(data, 'quick');
  assert.equal(sim.state.player.credits, creditsBefore, 'load preserves pilot credits');
  sim.runTicks(30);
  assert.equal(sim.state.player.credits, creditsBefore, 'post-load ticks stay settled (raid replan pays nothing)');

  const again = JSON.parse(JSON.stringify(saver.serializeData()));
  assert.equal('lightPacks' in again, false, 'the refused pack is not written back');
});

test('malformed lightPacks payloads are ignored like any unknown section', t => {
  const sim = boot(4242);
  t.after(() => sim.dispose());
  const saver = sim.registry.get('save');
  const creditsBefore = sim.state.player.credits;

  for (const bad of [{ v: 2, packs: 'nope' }, 42, 'garbage', { packs: [[null]] }]) {
    const data = JSON.parse(JSON.stringify(saver.serializeData()));
    data.lightPacks = bad;
    saver._restore(data, 'quick');
    assert.equal(sim.state.player.credits, creditsBefore);
    sim.runTicks(5);
  }
});
