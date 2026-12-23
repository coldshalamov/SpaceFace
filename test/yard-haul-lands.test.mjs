// A whole haul let go beside a claim's hook lands there: the live game, a powered Winch, F.
import assert from 'node:assert/strict';
import test from 'node:test';
import { promoteAsteroidFieldRock } from '../src/world/asteroidField.js';
import { heliosRun } from './helpers/heliosHaulRun.mjs';

async function yard(t) {
  const h = await heliosRun(t, { credits: 0 });
  const sites = h.system('asteroidSites'), rock = h.claimRock();
  h.fly({ x: rock.pos.x - 200, z: rock.pos.z });
  h.step(30);
  if (!h.state.entities.get(rock.id)) promoteAsteroidFieldRock(h.state, rock.id, sites.ctx.helpers, 'claim');
  const made = sites.commissionFieldAsteroid(rock.id, 'extractor', { prepaid: true, giftKit: 'sm_winch' });
  assert.equal(made.ok, true, made.reason);
  const site = h.site(), [gift] = h.gifts(), body = h.state.entities.get(site.asteroidId);
  h.put(gift, { x: body.pos.x - body.radius - 100, z: body.pos.z });
  h.bus.emit('tether:released', { targetId: gift.id });
  h.step(130);
  const hook = h.state.entityList.find(e => e.alive !== false && e.data?.yardWinch?.siteId === site.id);
  const told = [];
  for (const name of ['haul:burst', 'haul:dropped', 'yard:haulLanded']) h.bus.on(name, p => told.push([name, p.count]));
  /** Break `n` raiders in open space, bring the haul to the hook and let go, past it at `speed`. */
  const drop = (n, speed) => {
    if (h.state.player.tether?.active) h.rope(h.state.entities.get(h.state.player.tether.targetId));
    h.fly(h.at(-900, -900));
    const core = h.crate(120, -60);
    h.raid(core, n);
    const c = Math.cos(hook.rot), s = Math.sin(hook.rot), by = (d, off) => ({ x: hook.pos.x + c * d - s * off, z: hook.pos.z + s * d + c * off });
    h.put(h.pilot(), by(200, 0));
    h.put(core, by(90, -20), { x: -s * speed, z: c * speed });
    h.step();
    h.put(core, core.pos, { x: -s * speed, z: c * speed });
    told.length = 0;
    h.rope(core);
    return core;
  };
  const taken = () => h.heard['yard:winchTook'].length;
  return { h, site, told, drop, taken };
}

test('three ships let go gently beside the hook are all taken, and the crate they hung on stays out', { timeout: 200_000 }, async t => {
  const { h, site, told, drop, taken } = await yard(t);
  const core = drop(3, 60);
  assert.ok(h.heard.alert.some(p => p.key === 'yard-hook' && p.text === 'Release Rope for 12 Scrap Metal'));
  assert.equal(h.heard.alert.filter(p => p.key === 'yard-hook').at(-1).action, 'clear');
  for (let i = 0; i < 480 && !told.some(([name]) => name === 'yard:haulLanded'); i++) h.step();
  assert.deepEqual(told, [['haul:dropped', 3], ['yard:haulLanded', 3]], 'nothing bursts');
  assert.equal(taken(), 3);
  assert.equal(new Set(h.heard['yard:winchTook'].map(p => p.loadId)).size, 3);
  assert.equal(core.alive, true);
  assert.equal(site.ledger.find(row => /^Hook took/.test(row.text)).text, 'Hook took the lot. 12 Scrap Metal.');
  assert.deepEqual(h.heard.alert.filter(p => p.key === 'yard-landed').map(p => p.text), ['Hook took the lot. 12 Scrap Metal.']);
});

test('thrown past at 300, or with raiders on the claim, it stays a throw', { timeout: 200_000 }, async t => {
  const { h, site, told, drop } = await yard(t);
  drop(1, 300);
  assert.ok(h.heard.alert.some(p => p.key === 'yard-hook' && p.text?.startsWith('Slow to 220')));
  h.step(200);
  assert.deepEqual(told.filter(([name]) => name !== 'haul:dropped'), [['haul:burst', 1]]);
  site.yardRaid = { defeated: [] };
  drop(1, 60);
  h.step(200);
  assert.deepEqual(told.filter(([name]) => name !== 'haul:dropped'), [['haul:burst', 1]]);
});
