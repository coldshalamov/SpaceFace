import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { physics } from '../src/core/physics.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

const MASS_ID = 2;
const RAIL_ID = 3;
const SECOND_ID = 4;

// No physics owner, spatial hash or entity index in this state: the observer takes
// its legacy geometric fallback for the contact normal.
function fixture(vel) {
  const mass = {
    id: MASS_ID, type: 'asteroid', alive: true,
    pos: { x: 0, z: 0 }, vel: { ...vel }, radius: 4, mass: 20,
    occupantGeneration: 1, data: {},
  };
  const rail = {
    id: RAIL_ID, type: 'station', alive: true,
    pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, mass: 100,
    occupantGeneration: 1, data: {},
  };
  const second = {
    id: SECOND_ID, type: 'station', alive: true,
    pos: { x: 100, z: 100 }, vel: { x: 0, z: 0 }, radius: 6, mass: 100,
    occupantGeneration: 1, data: {},
  };
  const state = {
    mode: 'flight',
    tick: 0,
    simTime: 0,
    playerId: 1,
    player: { tether: { active: true, targetId: MASS_ID } },
    entities: new Map([[mass.id, mass], [rail.id, rail], [second.id, second]]),
    entityList: [mass, rail, second],
  };
  const bus = createBus();
  const events = [];
  bus.on('tether:whipImpact', (payload) => events.push(payload));
  const observer = Object.create(masslineImpacts);
  observer.init({ state, bus });
  const step = () => {
    state.tick += 1;
    state.simTime = state.tick / 60;
    observer.update(1 / 60, state);
    bus.flush();
  };
  return { events, mass, rail, second, step, state, observer, bus };
}

test('legacy fallback: oblique rail strike rates momentum on the normal speed only', () => {
  const f = fixture({ x: 30, z: 120 });

  f.step();
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].targetId, MASS_ID);
  assert.equal(f.events[0].victimId, RAIL_ID);
  assert.equal(f.events[0].rating, 'glance');
  assert.equal(f.events[0].momentum, 600);
  assert.deepEqual(f.events[0].vel, { x: 30, z: 120 });

  f.step();
  assert.equal(f.events.length, 1, 'repeated contact emits no duplicate');

  f.rail.pos = { x: 100, z: 0 };
  f.second.pos = { x: 0, z: 10 };
  f.step();
  assert.equal(f.events.length, 2);
  assert.equal(f.events[1].victimId, SECOND_ID);
  assert.equal(f.events[1].momentum, 2400);
});

test('legacy fallback: tangent-only slide at the rail produces no impact', () => {
  const f = fixture({ x: 0, z: 120 });

  f.step();
  assert.equal(f.events.length, 0);
});

async function nativeBank(t, inward) {
  const { events, mass, rail, second, state, observer, bus } = fixture({ x: inward, z: 110 });
  observer.destroy();
  mass.pos.z = inward > 6 ? -6 : 0;
  rail.pos = { x: inward > 6 ? 105 : 104.01, z: 0 };
  rail.radius = 100;
  second.type = 'asteroid';
  second.mass = 7;
  second.pos = { x: -5, z: 30 };
  for (const body of state.entityList) {
    body.collides = true;
    body.physicsBody = { schemaVersion: 1, dynamic: body !== rail, mass: body.mass,
      radius: body.radius, inertiaY: body.mass * body.radius ** 2, shape: 'ball', material: 'rock', ccd: true };
  }
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  t.after(() => owner.dispose());
  const producer = Object.assign(Object.create(physics), { bus, _sg02: owner,
    _pairMaterialScratch: {}, _sg02ImpactOptionsScratch: {} });
  const registry = { get: name => name === 'physics' ? producer : null };
  const line = Object.create(tetherGameplay);
  line.init({ state, bus, registry, helpers: {} });
  state.run = { ruleset: 'swarm', pilot: { nodes: ['gunner_bounce'] } };
  observer.init({ state, bus, registry });
  observer.update(1 / 60, state);
  state.player.tether.active = false;
  bus.emit('tether:releaseRated', { targetId: mass.id, deliberate: true });
  assert.equal(mass.carry.bounce, 1);
  owner.syncFromEntities(state.entityList);
  let bank = null;
  const contacts = [];
  bus.on('physics:impact', hit => contacts.push(hit.preSolveClosingSpeed));
  for (let tick = 1; tick <= (inward > 6 ? 22 : 5); tick++) {
    state.tick = tick;
    state.simTime = tick / 60;
    owner.step(1 / 60, tick);
    producer._emitSg02ContactImpacts(state);
    observer.update(1 / 60, state);
    if (!bank && events.length) bank = { ...mass.vel };
  }
  return { mass, rail, second, events, bank, contacts };
}

test('the native throw banks off a rail, carries its tangent and hits a second body exactly once', async t => {
  const { mass, rail, second, events, bank } = await nativeBank(t, 36);
  assert.deepEqual(events.map(e => e.victimId), [rail.id, second.id]);
  assert.equal(mass.carry.bounce, 0);
  assert.equal(events[0].rating, 'glance');
  assert.ok(bank.x < 0 && bank.z > 100, 'the rail reflects inward motion and preserves speed down the face');
  assert.ok(events[0].vel.x > 30 && events[0].vel.z > 100, 'the impact reports the incoming velocity');
  assert.ok(events[1].momentum > events[0].momentum * 2, 'only the second target takes the full slam');
  assert.ok(second.vel.z > 20, 'the second body really moved');
});

test('a fast slide with a tiny normal impulse keeps the bank for the next real hit', async t => {
  const { mass, events, contacts } = await nativeBank(t, 3);
  assert.ok(contacts.some(closing => closing > 0 && closing < 6), 'the rail was physically touched');
  assert.equal(mass.carry.bounce, 1);
  assert.ok(mass.vel.z > 100);
  assert.deepEqual(events, []);
});
