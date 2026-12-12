// fh2-bends-miss: a boxed body lost to a bullet midway through a drag loses only its own
// grip. Survivors keep their live positions and velocities, throw through the ordinary
// command route, and ordinary time resumes; losing the last grip releases slow time at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { SpatialHash } from '../src/core/spatialHash.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { TELEKINESIS_SCALE } from '../src/data/telekinesis.js';
import { createCombatKernel } from '../src/combat/kernel.js';

const DT = 1 / 60;
function ship(id, x, z, mass = 16, radius = 12) {
  return { id, occupantGeneration: id, type: 'ship', alive: true, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    rot: 0, angVel: 0, radius, mass, hull: 100, team: 1, data: {},
    physicsBody: { schemaVersion: 1, dynamic: true, mass, radius, inertiaY: 40, shape: 'ball', useMeasuredSkin: false, material: 'ship', ccd: true } };
}
function bootCold() {
  const state = createGameState(17);
  const player = ship(1, 0, 0, 100, 10); player.team = 0;
  const all = [player, ship(2, 100, 100), ship(3, 130, 100), ship(4, 160, 100)];
  state.playerId = 1; state.mode = 'flight'; state.tick = 1; state.simTime = 1;
  state.run = { ...(state.run || {}), ruleset: SWARM_RULESET, pilot: { nodes: ['conjurer_cold_grip'], points: {}, level: 5 } };
  state.entities = new Map(all.map((e) => [e.id, e])); state.entityList = all;
  state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
  state.spatialHash = new SpatialHash(32); state.spatialHash.rebuild(all); primeCoreRows(state);
  state.input = { telekinesisEdges: [] };
  const bus = createBus(); const events = [];
  for (const name of ['bulletTime:start', 'bulletTime:end', 'telekinesis:cast', 'telekinesis:end']) bus.on(name, (p) => events.push([name, p]));
  const effects = createTimeEffects(state);
  const system = Object.create(telekinesis);
  system.init({ state, bus, helpers: {}, registry: null, timeEffects: effects });
  const kernel = createCombatKernel({ state, bus, helpers: {} });
  system.registry = { get: (id) => (id === 'combat' ? { kernel } : null) };
  const step = (...edges) => { state.input.telekinesisEdges = edges; state.tick++; state.simTime += DT; system.update(DT, state); };
  const tk = () => state.player.telekinesis;
  const byId = (id) => all.find((e) => e.id === id);
  return { state, system, effects, events, step, tk, byId, all };
}
const R = (pressed, x, z) => ({ kind: 'right', pressed, x, z });
const L = (pressed, x, z) => ({ kind: 'left', pressed, x, z });
const sorted = (ids) => [...ids].sort((a, b) => a - b);

test('centre ship lost mid-drag: only its grip goes, survivors keep pose and velocity and throw', () => {
  const h = bootCold();
  h.byId(2).vel = { x: 30, z: 6 };
  h.byId(3).vel = { x: -12, z: 20 };
  h.byId(4).vel = { x: 8, z: -14 };
  h.step(R(true, 0, 0));
  assert.equal(h.state.timeScale, TELEKINESIS_SCALE, 'aim slowed time');
  h.step(R(true, 80, 80)); h.step(R(false, 190, 150)); // one box over all three ships
  assert.deepEqual(sorted(h.tk().coldHeld), [2, 3, 4], 'all three gripped');
  // Drain the grip counter-impulses so the throw's own commands read clean.
  for (const e of h.all) consumePhysicsCommand(e);
  const before = new Map([2, 4].map((id) => [id, { pos: { ...h.byId(id).pos }, vel: { ...h.byId(id).vel } }]));

  // A bullet takes the centre ship midway through the drag.
  const centre = h.byId(3);
  centre.alive = false; centre.dead = true; centre.hull = 0;
  h.step();

  assert.deepEqual(sorted(h.tk().coldHeld), [2, 4], 'only the lost grip was removed');
  assert.equal(h.tk().phase, 'aim', 'survivors still held: the cast stays open');
  assert.equal(h.state.timeScale, TELEKINESIS_SCALE, 'still slowed while grips survive');
  for (const id of [2, 4]) {
    assert.deepEqual(h.byId(id).pos, before.get(id).pos, `survivor ${id} kept its position`);
    assert.deepEqual(h.byId(id).vel, before.get(id).vel, `survivor ${id} kept its velocity`);
  }

  h.step(L(true, 0, 0)); h.step(L(false, 100, 0));
  assert.equal(h.tk().phase, 'idle', 'the throw ended the cast');
  assert.equal(h.state.timeScale, 1, 'ordinary time resumes after the throw');
  assert.deepEqual(sorted(h.tk().lastCast.ids), [2, 4], 'the two survivors were thrown, not the lost centre');
  assert.equal(h.tk().coldHeld, undefined, 'grips released with the cast');
  for (const id of [2, 4]) {
    const cmd = consumePhysicsCommand(h.byId(id));
    assert.equal(cmd?.impulses?.length, 1, `survivor ${id} took the throw through the command route`);
    assert.deepEqual(h.byId(id).vel, before.get(id).vel, `survivor ${id} velocity was not restored or rewritten`);
  }
  assert.equal(consumePhysicsCommand(centre)?.impulses?.length ?? 0, 0, 'the lost ship took no throw impulse');
  assert.ok(h.events.some(([n]) => n === 'bulletTime:end'), 'slow time was released');
});

test('losing the last grip releases slow time at once and spends no charge', () => {
  const h = bootCold();
  h.byId(2).vel = { x: 24, z: 0 };
  h.step(R(true, 0, 0));
  h.step(R(true, 90, 90)); h.step(R(false, 115, 115)); // box catches ship 2 alone
  assert.deepEqual(h.tk().coldHeld, [2], 'one grip held');
  assert.equal(h.state.timeScale, TELEKINESIS_SCALE);

  const only = h.byId(2);
  only.alive = false; only.dead = true; only.hull = 0;
  h.step();

  assert.equal(h.tk().phase, 'idle', 'the cast ended with the last grip');
  assert.equal(h.state.timeScale, 1, 'ordinary time resumes without waiting out the aim window');
  assert.equal(h.tk().coldHeld, undefined, 'the lost grip list was released');
  assert.equal(h.tk().boxes.length, 0, 'no boxes left lit');
  assert.equal(h.tk().readyAt, 0, 'no charge spent on a cast that threw nothing');
  assert.ok(h.events.some(([n]) => n === 'bulletTime:end'), 'slow time was released');
});

test('a gripped body removed from the world loses its grip the same way', () => {
  const h = bootCold();
  h.step(R(true, 0, 0));
  h.step(R(true, 90, 90)); h.step(R(false, 115, 115));
  assert.deepEqual(h.tk().coldHeld, [2]);
  h.state.entities.delete(2);
  h.step();
  assert.equal(h.tk().phase, 'idle', 'a gone body ends the last-grip cast');
  assert.equal(h.state.timeScale, 1, 'ordinary time resumes');
});

test('a replacement in the same slot does not inherit the previous grip or consume the cast', () => {
  const h = bootCold();
  h.step(R(true, 90, 90)); h.step(R(false, 115, 115));
  assert.deepEqual(h.tk().coldHeld, [2]);
  const original = h.byId(2);
  const replacement = { ...original, data: {}, pos: { x: 400, z: 400 } };
  h.state.entities.set(2, replacement);
  h.step();
  assert.equal(h.tk().phase, 'idle');
  assert.equal(h.state.timeScale, 1);
  assert.equal(h.tk().coldHeld, undefined);
});
