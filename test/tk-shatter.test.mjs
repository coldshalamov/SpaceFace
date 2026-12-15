// TK shatter (fh2-feel-verbs-tk-shatter): a body a Strong Mind 3 throw leaves cryo-locked
// bursts into six shards when its contact impact passes hull minus 20, replacing the seam
// split (no wreck:split, shards on the shared 32-piece cap at 15 percent contact damage).
// Driven through the real telekinesis casts (the freeze is TK's own), the real combat
// kernel status/damage owners, and the real collisionConsequences contact path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { SWARM_RANK_MIND_ID } from '../src/data/swarmRanks.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { CRYO_LOCK_STATUS_ID } from '../src/combat/cryoLock.js';
import { createCombatKernel } from '../src/combat/kernel.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { core } from '../src/core/coreSystem.js';
import {
  PHYSICAL_BREAKUP_LAW,
  peekPendingSlam,
  livePiecesFit,
  reserveFracture,
} from '../src/systems/hullFracture.js';
import {
  SHATTER_DAMAGE_FRAC,
  SHATTER_HULL_MARGIN,
  SHATTER_SHARD_COUNT,
  shatterFrozen,
} from '../src/combat/emergentPrimitives.js';

const DT = 1 / 60;

function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, hullMax: 100, shield: 0, team: id === 1 ? 0 : 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}

function boot(nodes = []) {
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10);
  const victim = ship(2, 100, 100);
  const bystander = ship(4, 600, 600);
  const all = [player, victim, bystander];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.world.currentSectorId = 'sector-test';
  state.run = { ruleset: SWARM_RULESET, pilot: { nodes, points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.nextEntityId = 1000; // helper spawns must never reuse the TK ships' hand ids
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(all); primeCoreRows(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus();
  const helpers = {};
  Object.create(core).init({ state, bus, helpers });
  const kernel = createCombatKernel({ state, bus, helpers });
  const packets = [];
  const realRouteDamage = kernel.routeDamage.bind(kernel);
  const wrappedKernel = {
    routeDamage: (request) => { packets.push(request); return realRouteDamage(request); },
    repairHulls: kernel.repairHulls ? kernel.repairHulls.bind(kernel) : undefined,
    statuses: kernel.statuses,
    catalog: kernel.catalog,
  };
  const tk = Object.create(telekinesis);
  tk.init({ state, bus, helpers, registry: null, timeEffects: createTimeEffects(state) });
  tk.registry = { get: (id) => (id === 'combat' ? { kernel: wrappedKernel } : null) };
  const consequences = Object.create(collisionConsequences);
  consequences.init({
    state, bus, helpers,
    registry: { get: (id) => (id === 'combat' ? { kernel: wrappedKernel } : null) },
  });
  const shattered = [];
  const splits = [];
  bus.on('combat:shattered', (p) => shattered.push(p));
  bus.on('wreck:split', (p) => splits.push(p));
  const step = (...edges) => {
    state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT;
    tk.update(DT, state); kernel.prePhysics(DT);
  };
  const statusOf = (entityId, statusId) => state.combat?.entities?.[String(entityId)]?.statuses?.[statusId];
  const shardsOf = (victimId) => state.entityList.filter(
    (e) => e && e.type === 'wreck' && e.data && e.data.fracturePiece === 'shatter' && e.data.shatterOf === victimId,
  );
  const cleanup = () => { try { consequences.destroy(); } catch (_) {} tk.destroy?.(); bus.clear(); };
  return { state, bus, helpers, kernel, packets, tk, consequences, victim, player, step, statusOf, shardsOf, shattered, splits, cleanup };
}

const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const repeat = (id, n) => Array.from({ length: n }, () => id);

function boxAndThrow(h) {
  h.step(R(true, 0, 0));
  h.step(R(true, 80, 80)); h.step(R(false, 150, 150)); // box catches the victim at (100,100)
  h.step(); h.step();
  h.step(L(true, 0, 0)); h.step(L(false, 100, 0)); // throw
  h.step(); h.step();
}

function slamIntoAsteroid(h, closingSpeed) {
  const asteroid = h.helpers.spawnEntity({
    type: 'asteroid', pos: { x: 500, z: 500 }, vel: { x: 0, z: 0 }, angVel: 0,
    radius: 24, mass: 500, hull: 99999, hullMax: 99999, collides: true, data: {},
    physicsBody: { schemaVersion: 1, dynamic: false, mass: 500, radius: 24, shape: 'ball', material: 'rock' },
  });
  const tick = h.state.tick;
  const payload = {
    pos: { x: h.victim.pos.x + 5, z: h.victim.pos.z }, normal: { x: 1, z: 0 },
    preSolveClosingSpeed: closingSpeed, tick, kind: 'contact',
    aId: h.victim.id, bId: asteroid.id,
  };
  const cause = { actorId: h.state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: tick };
  h.consequences._resolveContact(h.victim, asteroid, payload, 4000, tick, cause, false);
  return asteroid;
}

test('pure plan: threshold is strict hull minus 20, six shards at 15 percent', () => {
  const body = { hull: 100, pos: { x: 10, z: 20 }, vel: { x: 30, z: 0 }, radius: 12 };
  assert.equal(shatterFrozen(body, 100 - SHATTER_HULL_MARGIN), null, 'exactly at the margin does not shatter');
  assert.equal(shatterFrozen(body, 0), null);
  const plan = shatterFrozen(body, 101);
  assert.ok(plan, 'past the margin shatters');
  assert.equal(plan.count, SHATTER_SHARD_COUNT);
  assert.equal(plan.shards.length, 6);
  assert.ok(Math.abs(plan.damagePerShard - 101 * SHATTER_DAMAGE_FRAC) < 1e-9);
  for (const shard of plan.shards) {
    const d = Math.hypot(shard.pos.x - 10, shard.pos.z - 20);
    assert.ok(Math.abs(d - plan.ringRadius) < 1e-9, 'every shard sits on the one ring');
    assert.ok(d >= body.radius, 'ring at or beyond the victim radius');
  }
  const angles = plan.shards.map((s) => s.angle);
  for (let i = 1; i < angles.length; i++) {
    assert.ok(Math.abs((angles[i] - angles[i - 1]) - Math.PI / 3) < 1e-9, '60-degree steps');
  }
});

test('a frozen throw into rock past the margin bursts six shards and names no seam split', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  try {
    boxAndThrow(h);
    assert.ok(h.statusOf(2, CRYO_LOCK_STATUS_ID), 'the TK throw left the victim frozen (live producer)');
    const vx = h.victim.pos.x; const vz = h.victim.pos.z;
    slamIntoAsteroid(h, 50); // terrain crumple ~230 against hull 100
    assert.equal(h.victim.alive, false, 'the frozen hull dies by the shatter');
    const shards = h.shardsOf(2);
    assert.equal(shards.length, 6, 'six cryo shards');
    for (const shard of shards) {
      assert.equal(shard.data.frozenShard, true);
      assert.ok(Math.abs(shard.data.shatterContactDamage - 230 * 0.15) < 1.5,
        `shard stamps 15 percent of the impact (${shard.data.shatterContactDamage})`);
      const d = Math.hypot(shard.pos.x - vx, shard.pos.z - vz);
      assert.ok(d >= 12 && d < 24, `shard on the ring at the victim radius (${d.toFixed(1)})`);
      assert.equal(shard.collides, true);
      assert.ok(shard.physicsBody, 'shard is a real physics body');
    }
    assert.equal(h.shattered.length, 1, 'combat:shattered emitted once');
    assert.equal(h.shattered[0].count, 6);
    assert.deepEqual(h.shattered[0].pos, { x: vx, z: vz });
    assert.equal(h.splits.length, 0, 'no wreck:split for a shatter kill');
    assert.equal(h.victim.data.physicalBreakup, true, 'breakup consumed: the seam lane refuses this kill');
    assert.equal(peekPendingSlam(h.state, 2, h.state.tick), null, 'the slam note is dropped, no fracture armed');
    const seamPieces = h.state.entityList.filter(
      (e) => e.data && (e.data.fracturePiece === 'seam' || e.data.fracturePiece === 'remainder'),
    );
    assert.equal(seamPieces.length, 0, 'no seam-split pieces beside the shards');
  } finally { h.cleanup(); }
});

test('near-lethal but sub-lethal impact still shatters the frozen hull (dies by shatter)', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  try {
    boxAndThrow(h);
    assert.ok(h.statusOf(2, CRYO_LOCK_STATUS_ID), 'frozen by the throw');
    slamIntoAsteroid(h, 43); // ~97 damage: past hull-20 (80), short of hull (100)
    assert.equal(h.victim.alive, false, 'the shatter, not the raw damage, kills it');
    assert.equal(h.shardsOf(2).length, 6);
    const stamp = h.shardsOf(2)[0].data.shatterContactDamage;
    assert.ok(Math.abs(stamp - 97.2 * 0.15) < 1.5, `15 percent of the ~97 impact (${stamp})`);
    assert.equal(h.shattered.length, 1);
  } finally { h.cleanup(); }
});

test('a refused cryo ring cannot promote a survivable collision to a kill', t => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  t.after(() => h.cleanup());
  boxAndThrow(h);
  for (let i = 0; i < PHYSICAL_BREAKUP_LAW.livePieceCap - 5; i++) {
    h.helpers.spawnEntity({ type: 'wreck', pos: { x: 1000 + i * 10, z: 1000 }, radius: 3, mass: 2,
      hull: 1, hullMax: 1, data: { fracturePiece: 'seam' } });
  }
  slamIntoAsteroid(h, 43);
  const hit = h.packets.find(p => p.targetId === h.victim.id && p.packet?.source?.collisionPresentation);
  assert.ok(hit?.packet.channels.kinetic > 80 && hit.packet.channels.kinetic < 100,
    JSON.stringify(h.packets.map(p => [p.targetId, p.packet?.channels, p.packet?.source?.kind])));
  assert.ok(h.victim.alive && h.victim.hull < 100 && h.victim.hull > 0, String(h.victim.hull));
  assert.equal(h.shardsOf(2).length, 0);
  assert.notEqual(h.victim.data.physicalBreakup, true);
});

test('a frozen body hit below the margin survives untouched by the shatter', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  try {
    boxAndThrow(h);
    assert.ok(h.statusOf(2, CRYO_LOCK_STATUS_ID), 'frozen by the throw');
    const hullBefore = h.victim.hull;
    slamIntoAsteroid(h, 40); // ~57.5 damage, under hull minus 20
    assert.equal(h.victim.alive, true, 'sub-margin hit does not shatter');
    assert.ok(h.victim.hull < hullBefore, 'the ordinary contact damage still lands');
    assert.equal(h.shardsOf(2).length, 0);
    assert.equal(h.shattered.length, 0);
    assert.notEqual(h.victim.data.physicalBreakup, true, 'breakup not consumed by a non-shatter');
  } finally { h.cleanup(); }
});

test('no freeze, no shatter: a Strong Mind 2 throw dies the ordinary way', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 2));
  try {
    boxAndThrow(h);
    assert.equal(h.statusOf(2, CRYO_LOCK_STATUS_ID), undefined, 'rank 2 leaves no cryo lock');
    slamIntoAsteroid(h, 50);
    assert.equal(h.victim.alive, false, 'the lethal rock still kills it');
    assert.equal(h.shardsOf(2).length, 0, 'no shards without the freeze');
    assert.equal(h.shattered.length, 0);
    assert.notEqual(h.victim.data.physicalBreakup, true, 'ordinary death keeps its fracture lane');
    assert.ok(peekPendingSlam(h.state, 2, h.state.tick), 'the pending slam stays armed for the seam split');
  } finally { h.cleanup(); }
});

test('the shared live-piece cap refuses the ring whole and admits it at exactly six slots', () => {
  const fill = (h, n) => {
    for (let i = 0; i < n; i++) {
      h.helpers.spawnEntity({
        type: 'wreck', pos: { x: 1000 + i * 10, z: 1000 }, vel: { x: 0, z: 0 }, radius: 3, mass: 2,
        hull: 1, hullMax: 1, collides: true, data: { fracturePiece: 'seam' },
      });
    }
  };
  for (const [fillCount, shards] of [[PHYSICAL_BREAKUP_LAW.livePieceCap - 5, 0], [PHYSICAL_BREAKUP_LAW.livePieceCap - 6, 6]]) {
    const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
    try {
      boxAndThrow(h);
      assert.ok(h.statusOf(2, CRYO_LOCK_STATUS_ID), 'frozen by the throw');
      fill(h, fillCount);
      slamIntoAsteroid(h, 50);
      assert.equal(h.victim.alive, false, 'the hull still dies at the cap');
      assert.equal(h.shardsOf(2).length, shards,
        `${fillCount} pieces live: ${shards ? 'the ring fits exactly' : 'five slots refuse all six shards'}`);
      assert.equal(h.shattered.length, shards ? 1 : 0);
    } finally { h.cleanup(); }
  }
  assert.equal(PHYSICAL_BREAKUP_LAW.livePieceCap, 32, 'the one cap stays 32');
});

test('a cryo shard striking a hull deals its stamped 15 percent through collision consequences', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  try {
    boxAndThrow(h);
    slamIntoAsteroid(h, 50);
    const shard = h.shardsOf(2)[0];
    assert.ok(shard, 'shatter produced shards');
    const stamp = shard.data.shatterContactDamage;
    const target = h.helpers.spawnEntity({
      type: 'ship', team: 2, pos: { x: 900, z: 900 }, vel: { x: 0, z: 0 }, angVel: 0,
      radius: 12, mass: 16, hull: 1000, hullMax: 1000, shield: 0, collides: true, data: {},
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, shape: 'ball', material: 'ship' },
    });
    const tick = h.state.tick;
    const payload = {
      pos: { x: 905, z: 900 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 60,
      tick, kind: 'contact', aId: target.id, bId: shard.id,
    };
    const cause = { actorId: h.state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: tick };
    h.consequences._resolveContact(target, shard, payload, 4000, tick, cause, false);
    const routed = h.packets.filter((p) => p.targetId === target.id)
      .reduce((sum, p) => sum + Math.max(0, Number(p.packet?.channels?.kinetic) || 0), 0);
    assert.ok(Math.abs(routed - stamp) < 0.75,
      `collision consequences routes the stamped shard damage to the hull (${routed} vs ${stamp})`);
    assert.ok(target.hull < 1000, 'the real kernel applies the shard packet to hull');
  } finally { h.cleanup(); }
});

test('a cryo shard grazing a wreck under the consequence limit deals nothing and does not throw', () => {
  const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
  try {
    boxAndThrow(h);
    slamIntoAsteroid(h, 50);
    const shard = h.shardsOf(2)[0];
    assert.ok(shard, 'shatter produced shards');
    const wreck = h.helpers.spawnEntity({
      type: 'wreck', team: 2, pos: { x: 900, z: 900 }, vel: { x: 0, z: 0 }, angVel: 0,
      radius: 12, mass: 16, hull: 100, hullMax: 100, collides: true, data: {},
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, shape: 'ball', material: 'wreck' },
    });
    const tick = h.state.tick;
    // A shard settling against salvage: momentum under the kernel's consequence limit, so the
    // resolver hands back no receipt for the wreck branch to route through.
    const payload = {
      pos: { x: 905, z: 900 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 0.5,
      tick, kind: 'contact', aId: wreck.id, bId: shard.id,
    };
    const cause = { actorId: h.state.playerId, weaponId: null, tag: 'telekinesis', appliedTick: tick };
    assert.doesNotThrow(() => h.consequences._resolveContact(wreck, shard, payload, 0.5, tick, cause, false));
    assert.equal(h.packets.filter((p) => p.targetId === wreck.id).length, 0, 'no damage routes for a graze under the limit');
    assert.equal(wreck.hull, 100, 'the salvage is untouched');
  } finally { h.cleanup(); }
});

test('the same frozen throw produces the same shards (determinism)', () => {
  const run = () => {
    const h = boot(repeat(SWARM_RANK_MIND_ID, 3));
    try {
      boxAndThrow(h);
      slamIntoAsteroid(h, 50);
      return h.shardsOf(2).map((s) => [
        Number(s.pos.x.toFixed(6)), Number(s.pos.z.toFixed(6)),
        Number(s.vel.x.toFixed(6)), Number(s.vel.z.toFixed(6)),
        Number(s.data.shatterContactDamage.toFixed(6)),
      ]);
    } finally { h.cleanup(); }
  };
  assert.deepEqual(run(), run());
  // And the budget helper itself is one law: claims beyond the cap refuse atomically.
  const h = boot([]);
  try {
    const held = reserveFracture(h.state, SHATTER_SHARD_COUNT);
    assert.ok(held);
    assert.equal(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap - SHATTER_SHARD_COUNT + 1), false);
    held.cancel();
    held.cancel();
    assert.ok(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap));
    assert.equal(livePiecesFit(h.state, PHYSICAL_BREAKUP_LAW.livePieceCap + 1), false);
  } finally { h.cleanup(); }
});
