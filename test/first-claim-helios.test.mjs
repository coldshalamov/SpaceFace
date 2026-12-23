// Nobody's Rock: when Helios offers it, what it costs, and when it costs nothing. The whole route, from the raider to
// the Winch, is test/adventure-haul-chain.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DOCK, heliosRun, reloaded } from './helpers/heliosHaulRun.mjs';

const visit = h => { h.dock(); h.undock(); h.step(); };
const offers = h => h.heard['comms:popup'].filter(p => p.id === 'claim_offer');
const sellHaul = h => h.bus.emit('haul:sold', { count: 1, mass: 16, credits: 192, stationId: DOCK, wanted: false });

test('the offer waits for a haul and six hundred, is told once, and stays when the money is gone', { timeout: 120_000 }, async t => {
  const h = await heliosRun(t, { credits: 5000 });
  visit(h);
  assert.equal(h.offer(), undefined, 'money alone opens nothing');
  h.state.player.credits = 599;
  sellHaul(h);
  visit(h);
  assert.equal(h.offer(), undefined, 'nor does a haul at 599');
  assert.equal(offers(h).length, 0);
  h.state.player.credits = 600;
  visit(h);
  assert.ok(h.offer());
  assert.deepEqual(offers(h).map(p => p.sender), ['HELIOS DOCKMASTER']);
  h.state.player.credits = 100;
  visit(h);
  assert.ok(h.offer(), 'an offer made is not taken back');
  assert.equal(offers(h).length, 1);
});

test('short of the stake nothing is built or charged, and dropping the job costs nothing', { timeout: 120_000 }, async t => {
  const h = await heliosRun(t, { credits: 600 });
  sellHaul(h);
  visit(h);
  const missions = h.system('missions');
  assert.equal(missions.acceptMission(h.offer().id), true);
  h.state.player.credits = 100;
  const rock = h.claimRock();
  h.fly({ x: rock.pos.x - 200, z: rock.pos.z });
  h.step(200);
  assert.equal(h.site(), undefined);
  assert.equal(h.state.player.credits, 100);
  assert.equal(h.heard.alert.filter(p => p.key === 'claim-short').length, 1, 'said once, not every second');
  assert.equal(missions.abandonMission(h.job().id), true);
  assert.equal(h.state.player.credits, 100);
  visit(h);
  assert.ok(h.offer(), 'and it is on the board again');
});

test('the crate waits through a save, is thrown past the rock as a crate, and pays its parts when a Winch stands there', { timeout: 200_000 }, async t => {
  let h = await heliosRun(t, { credits: 700 });
  sellHaul(h);
  visit(h);
  h.system('missions').acceptMission(h.offer().id);
  const rock = h.claimRock();
  h.fly({ x: rock.pos.x - 260, z: rock.pos.z });
  h.step(70);
  assert.equal(h.gifts().length, 1);
  h = await reloaded(t, h);
  assert.equal(h.gifts().length, 1, 'one crate, not none and not two');
  const site = h.site(), [gift] = h.gifts(), body = h.state.entities.get(site.asteroidId);
  const by = body.radius + 100;
  const letGo = speed => {
    h.put(gift, { x: body.pos.x - by, z: body.pos.z }, { x: 0, z: speed });
    h.bus.emit('tether:released', { targetId: gift.id });
  };
  letGo(80);
  assert.equal(h.gifts().length, 1, 'too fast');
  site.machines.push({ ...site.machines[0], id: 'm90', defId: 'sm_solar_sail', col: site.machines[0].col + 1, row: 2 });
  letGo(20);
  assert.equal(h.gifts().length, 0);
  assert.ok(!site.machines.some(m => m.defId === 'sm_winch'));
  assert.equal(site.exportBuffer.cmdty_regocrete, 2);
  assert.equal(site.ledger[0].text, 'No room for the Winch. Its parts are in the yard.');
});
