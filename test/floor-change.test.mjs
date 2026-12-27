import assert from 'node:assert/strict';
import test from 'node:test';
import { floorRoom } from './helpers/swarm-floor.mjs';

function shortByOne(t) {
  const room = floorRoom(t);
  const { state, bus, pad, arm, fund } = room;
  const tap = pad('foundry-tap-east');
  // Old saves may still contain an outstanding physical chip on the Tap.
  state.stunts.rewards.entitlements.old = { credits: 1, settled: false, wave: state.run.wave };
  bus.emit('loot:drop', { source: 'kill_burst', pos: tap.pos,
    items: [{ kind: 'credit_chip', credits: 1, wallet: 'run', entitlementId: 'old' }] });
  const chip = [...state.entities.values()].find(row => row.data?.wallet === 'run' && row.data.credits === 1);
  assert.ok(chip);
  fund(tap.data.swarmFloorPad.price - state.run.credits - 1);
  arm(tap);
  return { ...room, chip, tap, modId: tap.data.swarmFloorPad.modId };
}

for (const first of ['chip', 'tap']) {
  test(`the last piece of Scrap pays for the quoted Tap once when ${first} touches first`, t => {
    const { chip, tap, contact, state, sales, refused, modId } = shortByOne(t);
    for (const item of first === 'chip' ? [chip, tap] : [tap, chip]) contact(item);
    contact(tap);
    assert.equal(sales.length, 1);
    assert.equal(refused.length, 0);
    assert.equal(state.run.credits, 0);
    assert.equal(state.run.modifiers.filter(m => m.offerId === modId).length, 1);
  });
}

test('an uncollected chip pays nothing and later collection cannot revive the crossed intent', t => {
  const { chip, tap, contact, state, step, sales, refused } = shortByOne(t);
  const before = state.run.credits;
  contact(tap);
  step(1 / 60);
  assert.equal(state.run.credits, before);
  assert.equal(refused.at(-1).missing, 1);
  contact(chip);
  contact(tap);
  assert.equal(state.run.credits, before + 1);
  assert.equal(sales.length, 0);
});
