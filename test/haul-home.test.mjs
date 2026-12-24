// Docking with dead ships on the Rope: the station buys them, says one line, and they never come back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { adventure, HELIOS } from './helpers/adventureHaul.mjs';
import { haulSale, haulSaleLine } from '../src/data/haul.js';
import { onboarding } from '../src/systems/onboarding.js';
import { bulkHaulPayoutForChunk } from '../src/systems/mining.js';

const raid = (h, n) => h.gather(h.crate(170, -80), Array.from({ length: n }, (_, i) => h.raider(170, i * 34)));
const paid = h => h.heard('economy:grantCredits').filter(p => p.reason === 'haul:sold').map(p => p.amount);
const said = h => h.log('comms:popup').filter(p => p.id === 'haul_sale').map(p => [p.sender, p.text]);

test('the price: what they weighed alive, a cap for the very big, less for a Wanted pilot', () => {
  assert.deepEqual(haulSale([16, 16, 16], false), { count: 3, mass: 48, credits: 576 });
  assert.equal(haulSale([16, 16, 16], true).credits, 346);
  assert.deepEqual(haulSale([260], false), { count: 1, mass: 200, credits: 2400 });
  assert.deepEqual([1, 3, 5, 9].map(count => haulSaleLine({ count, wanted: false })),
    ["One hull. It'll melt.", '3 hulls on one Rope. Fine.', '5 hulls. Mind my floodlight.', '9 hulls. Get the big crane.']);
  assert.equal(haulSaleLine({ count: 9, wanted: true }), 'No names. Sixty on the hundred.');
});

test('three Wasps on a crate: 576 once, one line, the crate stays on the Rope and the ships are gone for good', async t => {
  const h = await adventure(t, { credits: 100 });
  h.log('comms:popup');
  raid(h, 3);
  const wrecks = h.aboard(), markers = wrecks.map(w => w.data.markerId), crate = h.state.entities.get(h.state.haul.coreId);
  assert.equal(h.registry.get('haul').willSell(), true);
  h.dock();
  assert.deepEqual(paid(h), [576]);
  assert.equal(h.state.player.credits, 676);
  assert.deepEqual(h.heard('haul:sold').map(({ tick, ...p }) => p), [{ count: 3, mass: 48, credits: 576, stationId: 'station_helios', wanted: false }]);
  assert.deepEqual(said(h), [['HELIOS DOCKMASTER', '3 hulls on one Rope. Fine.']]);
  assert.equal(h.state.player.tether.targetId, crate.id);
  assert.equal(h.state.haul.coreId, null);
  assert.equal(crate.mass, 10);
  assert.ok(wrecks.every(w => h.state.entities.get(w.id) !== w));
  assert.equal(h.registry.get('haul').willSell(), false);
  h.dock();
  assert.deepEqual(paid(h), [576]);
  h.undock();
  h.step(5);
  h.bus.emit('sector:exit', { sectorId: HELIOS });
  h.bus.emit('sector:enter', { sectorId: HELIOS });
  h.step(5);
  assert.ok(!h.state.entityList.some(e => e.alive !== false && markers.includes(e.data?.markerId)), 'none comes back');
});

test('a dead ship by itself on the Rope sells, and the Rope is free', async t => {
  const h = await adventure(t);
  h.log('comms:popup');
  raid(h, 1);
  const [wreck] = h.aboard(), crate = h.state.entities.get(h.state.haul.coreId);
  h.rope(crate);
  for (let i = 0; i < 200 && !h.heard('haul:burst').length; i++) h.step();
  // Nothing else in reach of the pointer: the crate, and the tail the Wasp lost.
  for (const e of h.state.entityList) if (e !== wreck && (e === crate || e.type === 'wreck')) e.alive = false;
  h.step(5);
  h.rope(wreck);
  assert.equal(h.state.player.tether.targetId, wreck.id);
  h.dock('station_ceres');
  h.step();
  assert.deepEqual(paid(h), [192]);
  assert.deepEqual(said(h), [['SCRAP DESK', "One hull. It'll melt."]]);
  assert.ok(!h.state.player.tether.active);
});

test('Wanted, a mission\'s wreck, and Swarm', async t => {
  const wanted = await adventure(t);
  raid(wanted, 3);
  wanted.state.player.heat = 1;
  wanted.dock();
  assert.deepEqual(paid(wanted), [346]);

  const mission = await adventure(t);
  raid(mission, 1);
  const [wreck] = mission.aboard();
  wreck.data.missionId = 'm1';
  mission.dock();
  assert.deepEqual(paid(mission), []);
  assert.equal(mission.state.entities.get(wreck.id), wreck);
  assert.ok(wreck.physicsBody, 'and it is put down, whole');

  const swarm = await adventure(t, { run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 } });
  raid(swarm, 1);
  swarm.dock();
  assert.deepEqual(paid(swarm), []);
});

test('a chunk of ore with two dead ships on it: the refinery buys the chunk and the dock the ships', async t => {
  const h = await adventure(t);
  h.sim.spawn({ type: 'station', pos: { x: h.pilot.pos.x - 900, z: h.pilot.pos.z }, radius: 60, hull: 1e6, hullMax: 1e6,
    data: { stationId: 'station_ceres', stationTypeId: 'refinery' } });
  h.step();
  const chunk = h.rock(170, -80);
  Object.assign(chunk.data, { isChunk: true, bulkMassU: 30, commodityId: 'cmdty_ore_iron' });
  h.gather(chunk, [h.raider(170, 0), h.raider(170, 34)]);
  const own = bulkHaulPayoutForChunk(chunk).credits;
  h.dock('station_ceres');
  assert.deepEqual(h.heard('economy:grantCredits').map(p => [p.reason, p.amount]), [['mining:bulk_haul', own], ['haul:sold', 384]]);
});

test('the first haul that pays for it points at the Veil Step, once, and onboarding does not say it again', async t => {
  const h = await adventure(t, { credits: 5000, before: [onboarding] });
  h.log('comms:popup');
  raid(h, 3);
  h.dock();
  assert.deepEqual(said(h), [['HELIOS DOCKMASTER', "3 hulls on one Rope. Fine. Veil Step's on the rack. 4,200 cr."]]);
  assert.equal(h.state.player.hints.fitOfferDefId, 'mod_veil_step');
  h.undock();
  const crate = h.state.entities.get(h.state.player.tether.targetId);
  h.gather(crate, [h.raider(170, 0)]);
  h.dock();
  assert.equal(said(h)[1][1], "One hull. It'll melt.");
});
