// The first hour of the haul in Adventure, from the first broken raider to the claim that eats dead ships. Every step
// is the live game's own event: contacts, F, the dock, the board, the stake, the crate, the Winch, the save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { heliosRun, reloaded } from './helpers/heliosHaulRun.mjs';

const sold = h => h.heard['economy:grantCredits'].filter(p => p.reason === 'haul:sold').map(p => p.amount);
const spoken = (h, id) => h.heard['comms:popup'].filter(p => p.id === id).map(p => p.text);
const alerts = (h, key) => h.heard.alert.filter(p => p.key === key).map(p => p.text);

test('break raiders, sell them, buy the rock, tow the Winch in, feed it, leave and come back', { timeout: 280_000 }, async t => {
  let h = await heliosRun(t, { credits: 200 });
  h.dock();
  assert.equal(h.offer(), undefined, 'nobody offers a rock to a pilot who has brought nothing home');
  h.undock();

  // Three raiders on one crate, home, sold.
  const freight = h.crate(170, -80);
  h.raid(freight, 3);
  h.dock();
  assert.deepEqual(sold(h), [576]);
  assert.equal(spoken(h, 'haul_sale').length, 1);
  assert.ok(h.state.player.credits >= 776, 'and the raiders’ own bounties beside it');
  assert.ok(h.offer(), 'what it paid buys the rock, and the board shows it on the same visit');
  assert.equal(spoken(h, 'claim_offer').length, 0, 'one voice at a dock');
  assert.equal(h.system('missions').acceptMission(h.offer().id), true);
  h.undock();
  h.rope(freight);
  assert.ok(!h.state.player.tether?.active, 'the Rope is free again');

  // Up to the rock: six hundred, a claim, a crate.
  const rock = h.claimRock();
  h.fly({ x: rock.pos.x - 260, z: rock.pos.z });
  h.step(130);
  assert.deepEqual(h.heard['economy:chargeCredits'].filter(p => p.reason === 'claim:stake').map(p => p.amount), [600]);
  let site = h.site();
  assert.deepEqual(site.machines.map(m => m.defId), ['sm_massline_core', 'sm_extractor', 'sm_cargo_port']);
  assert.equal(h.gifts().length, 1);
  assert.equal(alerts(h, 'claim-staked').length, 1);

  // Let go of too far out it stays a crate. By the rock it is a Winch.
  let gift = h.gifts()[0];
  h.fly({ x: gift.pos.x - 90, z: gift.pos.z });
  h.rope(gift);
  assert.equal(h.state.player.tether.targetId, gift.id);
  h.rope(gift);
  assert.equal(h.gifts().length, 1, 'too far from the rock');
  h.step(40);
  const body = h.state.entities.get(site.asteroidId);
  h.fly({ x: body.pos.x - body.radius - 190, z: body.pos.z });
  h.put(gift, { x: body.pos.x - body.radius - 100, z: body.pos.z });
  h.step(2);
  h.rope(gift);
  assert.equal(h.state.player.tether.targetId, gift.id);
  h.rope(gift);
  assert.equal(h.gifts().length, 0);
  assert.equal(site.machines.filter(m => m.defId === 'sm_winch').length, 1);
  assert.equal(site.pendingKit, undefined);
  assert.deepEqual(alerts(h, 'claim-winch'), ['Winch is up. Bring it something dead.']);
  h.step(70);

  // The next dead ship, dragged there and let go, is the claim's.
  const hook = h.state.entityList.find(e => e.alive !== false && e.data?.yardWinch?.siteId === site.id);
  h.fly(h.at(-900, -900));
  const core = h.crate(120, -60);
  h.raid(core, 1);
  const wreck = h.state.entities.get(h.state.haul.ships[0].id);
  const by = d => ({ x: hook.pos.x + Math.cos(hook.rot) * d, z: hook.pos.z + Math.sin(hook.rot) * d });
  h.put(h.pilot(), by(200));
  h.put(core, by(90));
  h.step(20);
  assert.equal(h.heard['yard:winchTook'].length, 0, 'not while he holds it');
  h.rope(core);
  for (let i = 0; i < 1500 && !h.heard['yard:winchTook'].length; i++) h.step();
  assert.equal(h.heard['yard:winchTook'].length, 1, 'the Winch takes it');
  assert.ok(h.state.entities.get(wreck.id) !== wreck, 'and it is gone from the sky');

  // Leave, save, come back.
  h = await reloaded(t, h);
  site = h.site();
  assert.ok(site, 'the claim is still there');
  assert.equal(site.machines.filter(m => m.defId === 'sm_winch').length, 1);
  assert.equal(h.gifts().length, 0);
  assert.ok(h.state.entityList.some(e => e.alive !== false && e.data?.yardWinch?.siteId === site.id), 'with its hook out');
  assert.ok(h.job(), 'and the job still waits for its first load');

  // The first load flies itself home and closes the job.
  const freightSales = [];
  h.bus.on('cargo:delivered', sale => freightSales.push(sale));
  for (let i = 0; i < 240 && h.job(); i++) h.step(60);
  assert.equal(h.job(), undefined);
  const load = h.heard['site:courierDelivered'].find(p => p.siteId === site.id);
  assert.equal(load.stationId, 'station_helios');
  // A mixed pod has no single goodId. Check the named goods actually delivered
  // to this buyer on the same sale, including the quantity and money banked.
  const delivered = freightSales.filter(sale => sale.stationId === load.stationId
    && sale.commodityId && sale.receiptId === load.receipt.id + ':' + sale.commodityId);
  assert.ok(delivered.length, 'the buyer receives named goods on this receipt');
  assert.equal(delivered.reduce((n, sale) => n + sale.qty, 0), load.units);
  assert.equal(load.goodId, delivered.length === 1 && !load.receipt.returned ? delivered[0].commodityId : null);
  assert.ok(load.creditedCr > 0);
  assert.equal(load.creditedCr, load.receipt.credited);
});
