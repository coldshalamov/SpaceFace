// Job 01b: a Swarm hand holding only ranked picks bounces rank-many times through the one
// bounce rule and announces every bounce as projectile:bounced; the two old single-use
// duplicates (Ricochet, Heavy Slugs) never reach a Swarm hand but stay in Adventure.
import assert from 'node:assert/strict';
import test from 'node:test';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { collectAttackModifiers } from '../src/combat/adventureAttackReaders.js';
import { WEAPONS } from '../src/data/weapons.js';
import { getPilotCard, isPilotCardEligible, eligiblePilotCards } from '../src/data/pilotTree.js';
import { SWARM_RANK_BOUNCE_ID } from '../src/data/swarmRanks.js';
import { weapons } from '../src/systems/weapons.js';

const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
const pilot = (nodes) => ({ points: {}, nodes, banked: 1, offer: null, level: 5 });
const ship = (id, x, team) => ({ id, type: 'ship', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, team, data: {} });

test('Swarm never deals the duplicate Ricochet or Heavy Slugs; Adventure still does', () => {
  for (const id of ['gunner_ricochet', 'bruiser_heavy_slugs']) {
    const card = getPilotCard(id);
    assert.ok(card, `${id} still exists for Adventure`);
    assert.equal(isPilotCardEligible({ ...card, minLevel: 0 }, pilot([]), 'swarm'), false, `${id} not in a Swarm hand`);
    assert.ok(!eligiblePilotCards(pilot([]), 'swarm').some((c) => c.id === id));
  }
});

test('two Bounce ranks bounce twice, and each bounce announces itself with the surface normal', () => {
  const run = { kind: 'survival', phase: 'wave', ruleset: 'swarm', modifiers: [], pilot: pilot([SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID]) };
  const mods = collectAttackModifiers({ run, playerId: 1 }, { id: 1, data: { fittings: [] } }, gun);
  const { spec } = compileAttackSpec({ weapon: gun, modifiers: mods });
  assert.equal(spec.trajectory.bounces, 2);

  const owner = ship('player', 0, 'player');
  const targets = [ship('h1', 40, 'brood'), ship('h2', -60, 'brood'), ship('h3', 60, 'brood')];
  const entities = new Map([owner, ...targets].map((e) => [e.id, e]));
  const state = { tick: 5, simTime: 0, playerId: 'player', entities, entityList: [...entities.values()], entityIndex: null, combat: { entities: {} } };
  const events = [];
  const host = {
    state,
    helpers: { getEntity: (id) => entities.get(id) || null, spawnEntity: () => null, routeCombatDamage: () => true },
    bus: { emit: (name, e) => { if (name === 'projectile:bounced') events.push(e); } },
    _attackLive: new WeakMap(),
    _attackQueryScratch: [],
  };
  const runtime = createLineage({ lineageId: 7, spec, createdTick: 5, sourceEntityId: 'player' });
  const projectile = {
    id: 'b1', type: 'projectile', alive: true, pos: { x: 36, z: 0 }, vel: { x: 300, z: 0 }, radius: 2, rot: 0,
    ownerId: 'player', team: 'player',
    data: { hullRicochet: true, weaponId: gun.id, maxDistance: 420, damagePacket: { channels: { kinetic: 14 }, statuses: [] } },
  };
  entities.set(projectile.id, projectile);
  state.entityList.push(projectile);
  host._attackLive.set(projectile, { projectileId: projectile.id, projectileGeneration: null, spec, runtime });
  const hit = (targetId, x) => weapons._onAttackHit.call(host, {
    targetId, projectileId: projectile.id, ownerId: 'player', pos: { x, z: 0 },
    normal: { x: -Math.sign(projectile.vel.x), z: 0 }, approach: { x: Math.sign(projectile.vel.x), z: 0 },
    projectileVelocity: { x: projectile.vel.x, z: projectile.vel.z },
    damagePacket: { channels: { kinetic: 14 }, statuses: [], hit: {} },
  });
  hit('h1', 38);
  hit('h2', -58);
  assert.equal(events.length, 2, 'rank-many bounces, each announced');
  assert.equal(events[0].nx, -1);
  assert.equal(events[0].ny, 0);
  assert.equal(events[0].weaponId, gun.id);
  assert.ok(events[0].outX < 0 && events[1].outX > 0, 'each bank publishes its own returning leg');
  assert.equal(Math.abs(events[1].outZ), 0);
  assert.deepEqual(events.map((e) => e.rank), [1, 2]);
  hit('h3', 58);
  assert.equal(events.length, 2, 'budget spent: no third announcement');
});
