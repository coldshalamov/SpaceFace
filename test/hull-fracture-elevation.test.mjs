import assert from 'node:assert/strict';
import test from 'node:test';
import { makeEntity } from '../src/core/entity.js';
import { createBus } from '../src/core/eventBus.js';
import { shatterFrozen } from '../src/combat/emergentPrimitives.js';
import { FRACTURE_PRESENTATION } from '../src/data/hullFractureSeams.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import {
  balanceFracture, consumePendingSlamIfFresh, notePendingSlam, overkillNoteForKill,
  spawnCollisionTearOff, spawnFracturePieces, spawnKillPlates, spawnShatterShards,
} from '../src/systems/hullFracture.js';

// Exercise the actual entity constructor as well as the unexpanded spec. A
// constructor which silently flattens wrecks must not pass the receipt checks.
function fixture(y = 25, vy = -6) {
  const victim = { id: 1, type: 'ship', occupantGeneration: 2, data: {}, mass: 50, radius: 14,
    hull: 1, alive: true, pos: { x: 7, y, z: -4 }, vel: { x: 1, y: vy, z: 3 } };
  const state = { tick: 10, simTime: 1, rng: () => .25, world: { currentSectorId: 'test' },
    entities: new Map([[1, victim]]), entityList: [victim] };
  const bus = createBus(), specs = [], pieces = [];
  function spawnEntity(spec) {
    specs.push(spec);
    const piece = makeEntity({ ...spec, id: pieces.length + 2 });
    pieces.push(piece);
    state.entities.set(piece.id, piece);
    state.entityList.push(piece);
    return piece;
  }
  const helpers = { spawnEntity, routeCombatDamage: packet => packet,
    spawnEntityBatch(rows, settle) { const group = rows.map(spawnEntity); settle(group); return group; } };
  return { victim, state, bus, helpers, specs, pieces };
}

function checkBirth(pieces, y, vy) {
  assert.ok(pieces.length);
  for (const p of pieces) assert.deepEqual([p.pos.y, p.prevPos.y, p.vel.y], [y,y,vy]);
}

test('a slam freezes the struck life and a later split keeps its altitude, momentum and witnesses', () => {
  const ctx = fixture(), { victim, state, bus } = ctx;
  let split, pose, cue;
  bus.on('wreck:split', p => { split = p; });
  bus.on('hull:fractured', p => { pose = p[FRACTURE_PRESENTATION]; });
  bus.on('audio:cue', p => { cue = p; });
  assert.ok(notePendingSlam(state, victim, { closingSpeed: 64, thrown: true, tick: 10 }));
  victim.pos.y = -10;
  victim.vel.y = 4;
  const note = consumePendingSlamIfFresh(state, victim.id, 10);
  const { pieces } = spawnFracturePieces(ctx, note);
  assert.equal(pieces.length, 2);
  checkBirth(pieces, 25, -6);
  assert.deepEqual([pose.victimGeneration, pose.pos.y, pose.vel.y, split.pos.y, cue.position.y], [2,25,-6,25,25]);
});

test('gun overkill changes only height and vertical speed, keeping planar bytes and XZ motion', () => {
  function split(y, vy) {
    const ctx = fixture(y, vy);
    const note = overkillNoteForKill({ victim: ctx.victim,
      blow: { originKind: 'weapon', hullBefore: 1, hullMax: 100, rawBlow: 300 } });
    checkBirth(spawnFracturePieces(ctx, note).pieces, y, vy);
    return [note, ...ctx.specs].map(p => [p.pos, p.vel]);
  }
  const flat = split(0, 0), elevated = split(-17, 9);
  for (const pair of flat) for (const vector of pair) assert.deepEqual(Object.keys(vector), ['x','z']);
  assert.deepEqual(elevated.map(pair => pair.map(({ x,z }) => ({ x,z }))), flat);
});

test('the chip leaves the raised body but a measured zero-height contact stays zero', () => {
  const ctx = fixture(), { victim, bus } = ctx;
  let contact, later;
  bus.on('collision:tearOff', p => { contact = p.pos; });
  ctx.helpers.spawnLedger = { chipsFit: () => 1, chipUnits: 1, charge() {} };
  ctx.helpers.deferEntitySpawnJob = job => { later = job; };
  spawnCollisionTearOff(ctx, { victimId: 1, pos: { x: 5, y: 0, z: 1 }, vel: victim.vel,
    normal: { x: 1, z: 0 }, mass: victim.mass, radius: victim.radius, count: 2 });
  assert.equal(contact.y, 0);
  assert.equal(ctx.pieces.length, 1);
  victim.pos.y = victim.vel.y = 0;
  later();
  assert.equal(ctx.pieces.length, 2);
  checkBirth(ctx.pieces, 25, -6);
});

test('flat shatter patterns and kill plates inherit elevation, planted pieces retain explicit zero', () => {
  const ice = fixture(), { victim } = ice;
  checkBirth(spawnShatterShards(ice, { victim, plan: shatterFrozen(victim, 100) }), 25, -6);
  const plates = fixture(-14, 2);
  checkBirth(spawnKillPlates(plates, { ...plates.victim, victimId: 1 },
    { count: 2, remainder: { mass: 50, radius: 14, physicsBody: { mass: 50 } } }), -14, 2);
  const planted = { pos: { x: 1, y: 0, z: 1 }, vel: { x: 0, y: 0, z: 0 }, radius: 1, mass: 1 };
  balanceFracture(victim, [planted]);
  assert.equal(planted.pos.y, 0);
  assert.equal(planted.vel.y, 0);
});

test('the Swarm Maw dies in one plane with both halves, throw mass and the scrap fountain', t => {
  const ctx = fixture(), { victim, state, bus, pieces } = ctx;
  Object.assign(victim, { mass: 420, radius: 28 });
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', wave: 5, telemetry: {} };
  const owner = createProductionCapitalBossEncounters();
  owner.init(ctx);
  t.after(() => owner.destroy());
  const fight = { mode: 'swarm', fightId: 'swarm:w5:iron_maw', encounterId: 'capital_boss_hulk', bossId: 1 };
  state.capitalBossEncounters.fights[fight.fightId] = fight;
  const swarmBreak = owner.fractureSwarmBoss(victim);
  assert.equal(swarmBreak.halves.length, 2);
  assert.ok(swarmBreak.chunks.length > 0);
  let death;
  bus.on('capitalBoss:mawDeath', p => { death = p; });
  bus.emit('entity:killed', { id: 1, swarmBreak });
  assert.equal(death.pos.y, 25);
  assert.equal(pieces.filter(p => p.data.mawScrap).length, 60);
  checkBirth(pieces, 25, -6);
});
