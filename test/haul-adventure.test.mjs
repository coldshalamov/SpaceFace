// The haul in Adventure: the same body, seats, knocks, let-go and burst as in Swarm, with none of its words.
import assert from 'node:assert/strict';
import test from 'node:test';
import { adventure } from './helpers/adventureHaul.mjs';
import { haulMaySeat, haulOwnBody, readHaulStamp, stampHaulWreck } from '../src/combat/haulState.js';
import { ensurePhysicsBodySpec } from '../src/core/physicsAuthority.js';

const zs = [0, 34, 68];

test('a roped rock breaks a raider, its wreck joins, three aboard say nothing, and letting go throws all of it', async t => {
  const h = await adventure(t);
  const core = h.rock(170, -80), raiders = zs.map(z => h.raider(170, z));
  h.gather(core, raiders);
  assert.deepEqual(h.heard('haul:grew').map(p => [p.count, p.word]), [[1, ''], [2, ''], [3, '']]);
  assert.ok(h.heard('entity:killed').filter(p => raiders.some(r => r.id === p.id)).every(p => p.killerId === h.pilot.id));
  assert.ok(h.aboard().every(w => w.physicsBody === false && w.data.markerId), 'and each is a wreck the world remembers');
  h.rope(core);
  for (let i = 0; i < 200 && !h.heard('haul:burst').length; i++) h.step();
  assert.deepEqual(h.heard('haul:burst').map(p => [p.count, p.word]), [[3, '']]);
  assert.equal(h.heard('run:awardRequested').length, 0);
  assert.equal(h.state.haulFlying, null);
});

test('a trader is nobody\'s ammunition', async t => {
  const h = await adventure(t);
  const core = h.crate(170, -80, { x: 0, z: 120 }), trader = h.raider(170, 0, 'mule_trader');
  trader.team = h.pilot.team;
  delete trader.data.encounter;
  trader.data.ai = { ...trader.data.ai, forcePlayerTarget: false, huntPlayer: false };
  h.rope(core);
  h.step(80);
  assert.equal(h.heard('haul:grew').length, 0);
  assert.notEqual(trader.alive, false);
});

test('a mission\'s wreck, a cargo wreck, the shipbreakers\' and your own lost ship never stick', async t => {
  const h = await adventure(t);
  const wreck = data => {
    const body = h.sim.spawn({ type: 'wreck', pos: { x: h.pilot.pos.x + 300, z: h.pilot.pos.z }, vel: { x: 0, z: 0 }, radius: 10, mass: 16,
      hull: 1, hullMax: 1, physicsBody: { shape: 'capsule', mass: 16 }, data });
    ensurePhysicsBodySpec(body);
    stampHaulWreck(h.state, body, { mass: 16, victimId: 999 });
    return haulMaySeat(h.state, body, 0);
  };
  assert.equal(wreck({}), true);
  for (const data of [{ missionPinned: true }, { cargoManifest: { id: 'm' } }, { playerWreck: true }, { salvageSourceKey: 'k' }, { physicalCustodyOnly: true }]) {
    assert.equal(wreck(data), false, Object.keys(data)[0]);
  }
});

test('docking and leaving the sector put it down with no burst', async t => {
  for (const event of ['dock:docked', 'sector:enter']) {
    const h = await adventure(t);
    const core = h.crate(170, -80), mass = core.mass;
    h.gather(core, [h.raider(170, 0)]);
    const [wreck] = h.aboard();
    h.bus.emit(event, { sectorId: 'sector_helios_prime' });
    assert.equal(h.state.haul.coreId, null);
    assert.equal(h.heard('haul:burst').length, 0);
    assert.equal(core.mass, mass);
    assert.ok(wreck.physicsBody, 'its wreck has a body again');
  }
});

test('a save in the middle of a haul, on the Rope or in the air, writes down loose bodies with their own weight', async t => {
  for (const flying of [false, true]) {
    const h = await adventure(t);
    const core = h.rock(170, -80), was = { mass: core.mass, body: core.physicsBody.mass };
    h.gather(core, zs.map(z => h.raider(170, z)));
    const wrecks = h.aboard(), stamps = wrecks.map(w => readHaulStamp(w).mass);
    if (flying) h.rope(core);
    assert.equal(!!h.state.haulFlying, flying);
    const own = haulOwnBody(h.state, core);
    assert.ok(core.physicsBody.collisionProxyManifest.id.startsWith('haul:'));
    assert.deepEqual([own.mass, own.physicsBody.mass], [was.mass, was.body]);
    assert.ok(!String(own.physicsBody.collisionProxyManifest?.id).startsWith('haul:'), 'the carrier keeps no trace of a haul');
    for (const w of wrecks) assert.ok(haulOwnBody(h.state, w).physicsBody.mass > 0);
    const saved = JSON.parse(JSON.stringify(h.registry.get('aftermathWrecks').serialize()));
    const rows = Object.values(saved.bySector).flat();
    for (const [i, w] of wrecks.entries()) {
      const row = rows.find(m => m.markerId === w.data.markerId);
      assert.equal(row.victimMass, w.mass);
      assert.equal(row.haulMass, stamps[i], 'and may stick again after the load');
      assert.ok(Math.hypot(row.pos.x - w.pos.x, row.pos.z - w.pos.z) < 1e-6);
    }
  }
});
