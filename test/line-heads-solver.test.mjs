// The Line's behaviour heads against the real physics solver and the real damage router. A head
// that only writes entity.vel passes a unit test and does nothing in the game, so these ask where
// the bodies went and what the shields lost.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { createDamageRouter } from '../src/combat/damage.js';
import { lineHeads } from '../src/systems/lineHeads.js';
import { DT, makeCraft } from './helpers/contactRecovery.mjs';

const enemy = { team: 1, factionId: 'faction_reach' };
const PIRATE = { ai: { archetype: 'pirate', spawnContext: 'ambush' } };

function craft(id, pose, extra = {}) {
  return { ...makeCraft(id, pose), team: 0, hull: 100, hullMax: 100, shield: 0, shieldMax: 100, ...extra,
    data: { defId: 'ship_kestrel', ...extra.data } };
}

function world(headId, bodies, { derived = {} } = {}) {
  const pilot = craft(1, { x: 0, z: 0, isPlayer: true, ...bodies.pilot }, { data: { lineHeadId: headId, derived: { lineHead: derived } } });
  const list = [pilot, ...bodies.others];
  const state = {
    mode: 'flight', simTime: 10, tick: 600, playerId: 1, rng: () => 0.5,
    entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    player: { tether: { active: false, targetId: null } }, combat: { trace: [], entities: {} }, input: {}, factions: {},
  };
  const bus = createBus();
  const catalog = createCombatCatalog();
  const kernel = { catalog, routeDamage: createDamageRouter({ state, bus, catalog, helpers: {} }, { schedule() {} }) };
  const heads = Object.create(lineHeads);
  heads.init({ state, bus, helpers: {}, registry: { get: (name) => (name === 'combat' ? { kernel } : null) } });
  return { state, bus, heads, list, pilot };
}

function latch(w, target) {
  w.state.player.tether = { active: true, targetId: target.id };
  w.bus.emit('tether:latched', { sourceId: 1, targetId: target.id });
}

async function solve(w, ticks) {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  try {
    for (let i = 0; i < ticks; i++) {
      w.state.tick++;
      w.state.simTime += DT;
      w.heads.update(DT, w.state);
      owner.syncFromEntities(w.list);
      owner.step(DT);
    }
  } finally { owner.dispose(); }
}

for (const [headId, moves] of [['head_barb', true], ['head_standard', false]]) {
  test(`${headId}: a light ship 300 out ${moves ? 'is hauled in to the tow length' : 'stays where it is'}`, async () => {
    const prey = craft(2, { x: 300, z: 0 }, enemy);
    const w = world(headId, { others: [prey] });
    latch(w, prey);
    await solve(w, 300);
    if (moves) assert.ok(prey.pos.x > 60 && prey.pos.x < 135, `trails at the tow length, not ${prey.pos.x}`);
    else assert.ok(Math.abs(prey.pos.x - 300) < 1, `${prey.pos.x}`);
    assert.ok(Math.abs(w.pilot.pos.x) < 1, 'the pilot is not dragged by his own hook');
  });
}

test('head_barb: a near ship is not pushed away, a swinging one keeps its swing, a heavy one shrugs it off', async () => {
  const near = craft(2, { x: 60, z: 0 }, enemy);
  let w = world('head_barb', { others: [near] });
  w.state.player.tether = { active: true, targetId: 2 };
  await solve(w, 60);
  assert.ok(Math.abs(near.pos.x - 60) < 1, `${near.pos.x}`);

  const swinging = craft(2, { x: 200, z: 0, vz: 60 }, enemy);
  w = world('head_barb', { others: [swinging] });
  w.state.player.tether = { active: true, targetId: 2 };
  await solve(w, 20);
  assert.ok(swinging.vel.z > 50, `the haul is along the Line only: ${swinging.vel.z}`);
  assert.ok(swinging.vel.x < -20);

  const heavy = craft(2, { x: 300, z: 0 }, enemy);
  heavy.mass = heavy.physicsBody.mass = 200;
  w = world('head_barb', { others: [heavy] });
  latch(w, heavy);
  await solve(w, 60);
  assert.ok(Math.abs(heavy.pos.x - 300) < 1);
});

test('head_barb: a Storied hook scatters the enemy wing once and leaves friends alone', async () => {
  const prey = craft(2, { x: 200, z: 0 }, { ...enemy, data: PIRATE });
  const wing = craft(3, { x: 200, z: 100 }, { ...enemy, data: PIRATE });
  const friend = craft(4, { x: 200, z: -100 }, { factionId: 'faction_reach' });
  const w = world('head_barb', { others: [prey, wing, friend] }, { derived: { panicWingmen: true } });
  latch(w, prey);
  await solve(w, 60);
  assert.ok(wing.pos.z > 110, `the wing scatters: ${wing.pos.z}`);
  assert.ok(Math.hypot(wing.vel.x, wing.vel.z) < 40, 'one kick, not one a step');
  assert.ok(Math.abs(friend.pos.z + 100) < 1, `${friend.pos.z}`);
});

test('head_sympathy: a kick to the pilot reaches the held body, and the pair keeps its momentum', async () => {
  const held = craft(2, { x: 150, z: 0 });
  const w = world('head_sympathy', { pilot: { vx: 20 }, others: [held] });
  w.state.player.tether = { active: true, targetId: 2 };
  await solve(w, 120);
  assert.ok(held.pos.x > 155, `the held body moves: ${held.pos.x}`);
  assert.ok(held.vel.x > 5 && w.pilot.vel.x < 16);
  const total = held.vel.x * held.mass + w.pilot.vel.x * w.pilot.mass;
  assert.ok(Math.abs(total / (20 * 24) - 1) < 0.05, `momentum ${total} of ${20 * 24}`);
});

test('head_bell: one ring a throw, off enemy shields only, through the damage router', () => {
  const rock = craft(2, { x: 0, z: 0 }, { type: 'asteroid', shieldMax: 0 });
  const wall = craft(3, { x: 20, z: 0 }, { type: 'asteroid', shieldMax: 0 });
  const foe = craft(4, { x: 100, z: 0 }, { ...enemy, shield: 80, data: PIRATE });
  const ally = craft(5, { x: 0, z: 100 }, { shield: 80, factionId: 'faction_player' });
  const civilian = craft(6, { x: 0, z: -100 }, { shield: 80, team: 2 });
  const far = craft(7, { x: 300, z: 0 }, { ...enemy, shield: 80, data: PIRATE });
  const w = world('head_bell', { others: [rock, wall, foe, ally, civilian, far] });
  w.pilot.shield = 80;
  const damage = [], rings = [];
  w.bus.on('combat:damage', (p) => damage.push([p.targetId, p.attackerId]));
  w.bus.on('lineHead:bellRing', (p) => rings.push(p.bodyId));
  const shields = () => [w.pilot, foe, ally, civilian, far].map((e) => Math.round(e.shield));
  const slam = (speed) => w.bus.emit('physics:impact', { aId: 3, bId: 2, preSolveClosingSpeed: speed });
  const release = () => w.bus.emit('tether:releaseRated', { deliberate: true, sourceId: 1, targetId: 2 });

  slam(60);
  assert.deepEqual(rings, [], 'a rock nobody threw is silent');
  release();
  slam(10);
  assert.deepEqual(rings, [], 'a touch does not ring');
  slam(60);
  slam(60);
  assert.deepEqual(rings, [2], 'the second bounce does nothing');
  assert.deepEqual(shields(), [80, 50, 80, 80, 80]);
  assert.equal(foe.hull, 100);
  assert.deepEqual(damage, [[4, 1]], 'the hit is on the record, with the pilot behind it');

  release();
  w.state.simTime += 5;
  slam(60);
  assert.deepEqual(rings, [2], 'an old throw no longer rings');
  release();
  slam(60);
  assert.deepEqual(shields(), [80, 20, 80, 80, 80], 'a new throw rings again');
});

test('head_seal: latching an enemy sets the patrols on it for a minute, then hands them back', () => {
  const foe = craft(2, { x: 100, z: 0 }, { ...enemy, data: PIRATE });
  const friend = craft(3, { x: 0, z: 100 }, { data: { ai: {} } });
  const patrol = craft(4, { x: 400, z: 0 }, { team: 2, data: { ai: { lawful: true } } });
  const w = world('head_seal', { others: [foe, friend, patrol] });
  const lines = [];
  w.bus.on('comms:log', (p) => lines.push(p.speaker));
  latch(w, friend);
  assert.equal(patrol.data.ai.securityTargetId, undefined, 'no fine on a friend');
  latch(w, foe);
  latch(w, foe);
  assert.equal(patrol.data.ai.securityTargetId, foe.id);
  assert.deepEqual(lines, ['Seal head'], 'posted once');
  w.heads.update(DT, w.state);
  assert.equal(patrol.data.ai.securityTargetId, foe.id);
  w.state.simTime += 61;
  w.heads.update(DT, w.state);
  assert.equal(patrol.data.ai.securityTargetId, null, 'the fine runs out');

  w.bus.emit('tether:whipImpact', { targetId: 9, victimId: foe.id });
  assert.equal(patrol.data.ai.securityTargetId, foe.id, 'a slam posts it too');
  foe.alive = false;
  w.heads.update(DT, w.state);
  assert.equal(patrol.data.ai.securityTargetId, null, 'a dead target frees the patrol');
});
