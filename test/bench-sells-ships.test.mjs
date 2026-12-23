import assert from 'node:assert/strict';
import test from 'node:test';
import { benchStop } from './helpers/bench-stop.mjs';

test('Bench charges once for each patch, store and ship, carrying fitted guns into round 11', t => {
  const { state, bus, yard, draft, pick, offers, tick } = benchStop(t);
  const buyOnce = row => {
    assert.ok(row?.available, row?.unavailableReason || 'missing offer');
    const before = state.run.credits;
    pick(row.id);
    assert.equal(draft.preparationReceipt()?.outcome, 'accepted', draft.lastNotice());
    pick(row.id);
    assert.equal(state.run.credits, before - row.price);
  };
  const patch = offers().find(o => o.service === 'hull_patch');
  buyOnce(patch);
  assert.equal(state.entities.get(state.playerId).hull, 50 + patch._patchRestored);
  const bomb = offers().find(o => o.service === 'payload' && o.available);
  buyOnce(bomb);
  assert.ok(state.bombs.rack.cells.some(c => c?.id === bomb.payloadId && c.count > 0));
  const charge = offers().find(o => o.service === 'callin');
  buyOnce(charge);
  assert.equal(offers().find(o => o.id === charge.id)._callinHeld, 1);
  buyOnce(offers().find(o => o.service === 'ordnance'));
  assert.ok(state.player.cargo.items.cmdty_impulse_charge > 0);
  const ship = offers().find(o => o.kind === 'hull' && o.available && o.price > 0);
  buyOnce(ship);
  bus.emit('run:refitCloseRequested', {});
  assert.deepEqual(offers(), []);
  tick();
  assert.equal(state.run.phase, 'wave_intro');
  assert.equal(state.run.wave, 11);
  assert.equal(yard.ownedShip().defId, ship.defId);
  assert.ok(yard.ownedShip().fittings.includes('wpn_autocannon_s'));
});

test('a refused ship or gun answers, leaving the next fit live', t => {
  const { state, bus, yard, draft, pick, offers } = benchStop(t, 10, 0);
  const refused = [];
  bus.on('run:draftPickRejected', p => refused.push(p.offerId));
  const ship = offers().find(o => o.kind === 'hull' && o.price > 0);
  pick(ship.id);
  pick('cat_wpn_autocannon_s');
  assert.deepEqual(refused, [ship.id, 'cat_wpn_autocannon_s']);
  assert.equal(state.run.credits, 0);
  assert.ok(draft.refitStrip({ slotIndex: 0 }));
  const spare = draft.refitRows()[0].spares[0];
  assert.ok(draft.refitFit({ slotIndex: 0, instanceId: spare.instanceId }));
  assert.equal(yard.ownedShip().fittings[0], spare.defId);
});

test('a refused grant refunds the exact price and leaves the ship and inventory untouched', t => {
  const { state, yard, pick, offers, draft } = benchStop(t);
  const ship = offers().find(o => o.kind === 'hull' && o.available && o.price > 0);
  const before = structuredClone([state.run.credits, state.player.ownedShips, state.player.moduleInventory]);
  const grant = yard.buyShip;
  yard.buyShip = () => false;
  try { pick(ship.id); } finally { yard.buyShip = grant; }
  assert.deepEqual([state.run.credits, state.player.ownedShips, state.player.moduleInventory], before);
  assert.equal(draft.preparationReceipt().charged, false);
  assert.match(draft.lastNotice(), /refunded/);
  pick(ship.id);
  assert.equal(state.run.credits, before[0] - ship.price);
});
