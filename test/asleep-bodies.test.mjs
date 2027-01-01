// Ships outside the picture and calm bodies far away are asleep: the solver does not hold them.
// What the pilot sends their way still has to land.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { takeDirectRuntime } from '../src/testing/bots/harness.js';
import { entityNeedsPhysics } from '../src/world/activityAdmission.js';
import { anvilTrafficYield } from '../src/systems/anvilWork.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { buildWeaponDamagePacket } from '../src/systems/weapons.js';
import { WEAPON_BY_ID } from '../src/data/weapons.js';
import { fnv1a } from '../src/save/checksum.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';

async function flight(t, seed = 73311) {
  const host = await createSimTestHost({ seed });
  t.after(() => host.dispose());
  await host.send(2);
  const rt = takeDirectRuntime(host.lane);
  const step = n => { for (let i = 0; i < n; i++) rt.step(1 / 60); };
  step(120);
  const { state } = host, player = () => state.entities.get(state.playerId);
  const away = e => Math.hypot(e.pos.x - player().pos.x, e.pos.z - player().pos.z);
  return { host, state, rt, step, player, away };
}

test('a shot pushes a ship that was asleep off screen, and a working ship does not wait for one', async (t) => {
  const { state, rt, step, player } = await flight(t);
  const asleep = state.entityList.find(e => e.type === 'ship' && e.alive !== false && e.data?.trafficRole === 'tourist'
    && !entityNeedsPhysics(e));
  assert.ok(asleep, 'a tourist sleeps just outside the picture');

  const worker = state.entityList.find(e => e.type === 'ship' && e.id !== state.playerId && entityNeedsPhysics(e));
  const lane = (from, other) => anvilTrafficYield(
    { entities: new Map([[from.id, from], [other.id, other]]), entityList: [from, other] }, from)?.targetId;
  const coming = { ...worker, id: worker.id, type: 'ship', alive: true, hull: 100, collides: true, data: worker.data,
    pos: { x: asleep.pos.x - 80, z: asleep.pos.z }, vel: { x: 40, z: 0 } };
  assert.equal(lane(coming, asleep), undefined, 'it has no body to hit, and would hold the lane as long as it sleeps');
  assert.equal(lane(coming, { ...asleep, id: asleep.id, pos: asleep.pos, vel: { x: 0, z: 0 }, activity: null }), asleep.id);

  const gun = WEAPON_BY_ID.get('wpn_concussion_cannon_s'), shooter = player();
  const hull = asleep.hull + asleep.shield;
  rt.spawn({ type: 'projectile', team: 0, radius: 1.5, ttl: 2, ownerId: shooter.id, collides: true,
    pos: { x: asleep.pos.x - 120, z: asleep.pos.z }, vel: { x: 900, z: 0 },
    data: { ownerId: shooter.id, weaponId: gun.id, damage: 20, damageType: gun.damageType,
      damagePacket: buildWeaponDamagePacket({ ...gun, defId: gun.id }, gun, 20, gun.damageType) } });
  step(20);
  assert.ok(asleep.hull + asleep.shield < hull, 'it is hit');
  const thrown = gun.impulsePerHit / (asleep.physicsBody?.mass || asleep.mass);
  assert.ok(asleep.vel.x > thrown * 0.8, `and it is thrown at ${asleep.vel.x}`);
});

test('a throw stays solid until it is spent, however far it goes, and so does its mark', async (t) => {
  const { host, state, rt, step, player, away } = await flight(t);
  host.registry.get('world').relocatePlayerInSector({ x: 9000, z: -9000 }, { reason: 'test' });
  step(60);
  const { x, z } = player().pos;
  const crate = dx => rt.spawn({ type: 'payload', team: 0, radius: 8, mass: 40, hull: 900, hullMax: 900, collides: true,
    pos: { x: x + dx, z }, vel: { x: 0, z: 0 }, rot: 0, data: { tetherable: true, durable: true }, physicsBody: { mass: 40, radius: 8, dynamic: true } });
  const load = crate(60), mark = crate(2060);
  step(2);
  stampPlayerThrow(state, load);
  queuePhysicsImpulse(load, { x: 40 * 300, y: 0, z: 0 });
  for (let i = 0; i < 480 && !(mark.vel.x > 5); i++) step(1);
  assert.ok(mark.vel.x > 5, 'a throw still lands 2,000 units out');

  const miss = crate(-60);
  step(2);
  stampPlayerThrow(state, miss);
  queuePhysicsImpulse(miss, { x: -40 * 300, y: 0, z: 0 });
  step(400);
  assert.ok(away(miss) > 1800);
  assert.equal(miss._physicsPartition, 2);
  miss.data.thrownByPlayerUntil = state.simTime - 61;
  for (let i = 0; i < 40 && miss._physicsPartition === 2; i++) step(10);
  assert.notEqual(miss._physicsPartition, 2, 'one that hit nothing lets go a minute later');
});

test('a save that names a window size still loads, and the next one leaves it out', async (t) => {
  const { host, state, step } = await flight(t);
  const save = host.registry.get('save');
  const envelope = JSON.parse(JSON.stringify(save.serialize('window')));
  assert.equal('simWindow' in envelope.data.meta, false);
  envelope.data.meta.simWindow = 2; // as written on 31 December
  envelope.checksum = fnv1a(JSON.stringify(envelope.data));
  assert.equal(save.loadEnvelope(envelope), true);
  state.mode = 'flight';
  assert.equal(await host.registry.get('physics').prepareBackend(state), true);
  step(60);
  assert.equal('simWindow' in state.meta, false);
  assert.equal(JSON.stringify(save.serialize('window')).includes('simWindow'), false);
});
