// Everything thrown reads alike: a rock carries the thrown ship's tail for as long as the throw counts,
// then it snaps off once, and every wall bank draws on the wall (FX-THROW-READS-TAIL, FX-WALL-BANK-SEEN-AND-HEARD).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createThrownBodyTails, stepThrownBodyTails, THROWN_TAIL_CAP, wasThrown } from '../src/render/thrownBodyTails.js';
import { blowStrength, wallBankPlan } from '../src/render/vfx/crushRead.js';
import { onMachineCrushed, onWallBank } from '../src/audio/handlers/world.js';
import { AUDIO_RECIPE_BY_ID } from '../src/audio/audioSystem.js';
import { vfx } from '../src/render/vfx.js';
import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { collisionConsequences, stampThrownCarry } from '../src/systems/collisionConsequences.js';

const body = (id, type = 'asteroid', over = {}) => ({ id, type, alive: true, radius: 8, occupantGeneration: 1,
  pos: { x: id, z: 0 }, vel: { x: 200, z: 0 }, carry: { expiresTick: 240 }, ...over });
// The page's shape: live throws by id (simReadModel.js projectThrownBodies).
const world = (...bodies) => ({ tick: 10, entities: new Map(bodies.map((b) => [b.id, b])),
  thrownCarryBodies: new Map(bodies.filter((b) => b.carry)
    .map((b) => [b.id, { life: b.occupantGeneration, until: b.carry.expiresTick }])) });

test('a throw in the simulation reaches the page, and the hit that ends it is still known as yours', () => {
  const rock = body(7);
  delete rock.carry;
  const sim = { tick: 1, simTime: 0, mode: 'flight', playerId: 1, entities: new Map([[7, rock]]) };
  stampThrownCarry(sim, rock);
  const differ = createDomainDiffer();
  const page = { tick: 1, entities: new Map([[7, { ...rock, carry: undefined }]]), thrownCarryBodies: {} };
  const publish = () => {
    for (const update of structuredClone(differ.diff(sim, ++sim.tick).updates)) {
      if (update.segs[0] !== 'thrownCarryBodies') continue;
      const holder = new Map([[update.segs[0], page.thrownCarryBodies]]);
      applyDomainPathUpdate(holder, update, new Set());
      page.thrownCarryBodies = holder.get('thrownCarryBodies');
    }
    page.tick = sim.tick;
  };
  const book = createThrownBodyTails();
  publish();
  stepThrownBodyTails(page, book, 1 / 60, false);
  page.entities.get(7).pos.x += 60;
  stepThrownBodyTails(page, book, 1 / 60, false);
  assert.deepEqual(book.live.map((row) => row.body.id), [7]);
  delete rock.carry;
  sim.thrownCarryBodies.delete(rock);
  publish();
  assert.ok(!page.thrownCarryBodies?.size, 'the list empties');
  assert.ok(wasThrown(page, book, 7), 'the reply that ended the throw also carries its hit');
  stepThrownBodyTails(page, book, 1 / 60, false);
  assert.equal(book.ended.length, 1);
  assert.equal(wasThrown(page, book, 7), false);
});

test('a thrown rock or wreck tells its wall bank once, and nothing else does', () => {
  const told = [];
  const host = Object.assign(Object.create(collisionConsequences),
    { _wallBanks: new WeakMap(), bus: { emit: (type, p) => told.push([type, p]) } });
  const wall = { id: 90, physicsBody: { dynamic: false } };
  const hit = (speed = 200) => ({ aId: 1, bId: 90, pos: { x: 5, z: 6 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: speed });
  const wreck = body(1, 'wreck', { mass: 80 });
  host._tellLoadBank(wreck, wall, hit(), 100);
  host._tellLoadBank(wreck, wall, hit(), 101);
  host._tellLoadBank(body(1, 'wreck', { carry: undefined }), wall, hit(), 100);
  host._tellLoadBank(body(1), { id: 91, physicsBody: { dynamic: true } }, hit(), 100);
  host._tellLoadBank(body(1), wall, hit(20), 100);
  host._tellLoadBank(body(1, 'ship'), wall, hit(), 100);
  assert.equal(told.length, 1);
  assert.equal(told[0][0], 'combat:wallBank');
  assert.equal(told[0][1].mass, 80);
  assert.equal(told[0][1].normal.x, -1, 'away from the wall');
});

test('a thrown rock wears the tail until the throw stops counting, then puffs once', () => {
  const rock = body(1);
  const state = world(rock, body(2, 'ship'), body(3, 'asteroid', { carry: undefined }));
  const book = createThrownBodyTails();
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.equal(book.live.length, 0, 'nothing flown yet, nothing behind it');
  rock.pos.x += 30;
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.deepEqual(book.live.map((row) => row.body.id), [1], 'ships keep their own plan; no live carry, no tail');
  assert.equal(book.live[0].plan.length, 22, 'and never longer than the way it has come');
  assert.equal(book.live[0].plan.color, '#d8fbff');
  assert.ok(book.live[0].plan.axisX > 0.99);
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.equal(book.live.length, 0, 'streaks go out at the plan\'s beat, not once a picture');
  state.tick = 240;
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.deepEqual(book.ended.map((row) => row.body.id), [1]);
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.equal(book.ended.length, 0);
  assert.equal(book.rows.size, 0);
});

test('a bank turns the throw and the tail starts again at the wall instead of lying through it', () => {
  const rock = body(1);
  const book = createThrownBodyTails();
  const state = world(rock);
  stepThrownBodyTails(state, book, 1 / 60, false);
  rock.pos.x += 90;
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.equal(book.live.length, 1);
  rock.vel.x = -200;
  stepThrownBodyTails(state, book, 0.2, false);
  assert.equal(book.live.length, 0);
  rock.pos.x -= 20;
  stepThrownBodyTails(state, book, 0.2, false);
  assert.equal(book.live[0].plan.length, 12);
  assert.ok(book.live[0].plan.axisX < 0);
});

test('a rock that breaks leaves its end to the break, and a crowd keeps the nearest tails', () => {
  const rock = body(1);
  const state = world(rock);
  const book = createThrownBodyTails();
  stepThrownBodyTails(state, book, 1 / 60, false);
  rock.alive = false;
  stepThrownBodyTails(state, book, 1 / 60, false);
  assert.equal(book.ended.length, 0);
  const crowd = Array.from({ length: THROWN_TAIL_CAP + 6 }, (_, i) => body(100 - i));
  stepThrownBodyTails(world(...crowd), book, 1 / 60, false, 0, 0);
  assert.equal(book.rows.size, THROWN_TAIL_CAP);
  assert.ok(![...book.rows.keys()].some((b) => b.id > 100 - 6), 'the farthest six go without');
});

test('the size of a bank follows the energy of the blow, and it rings the plate', () => {
  assert.ok(blowStrength(16, 150) < 0.2 && blowStrength(400, 350) > 0.9);
  const light = wallBankPlan(16, 150);
  const heavy = wallBankPlan(400, 350);
  assert.ok(heavy.sparks > light.sparks && heavy.streakLength > light.streakLength * 2);
  assert.ok(wallBankPlan(400, 350, true).glare < heavy.glare);
  const played = [];
  const host = { play: (id, opts) => played.push([id, opts]) };
  onWallBank(host, { pos: { x: 1, z: 2 }, mass: 400, speed: 350 });
  onWallBank(host, { pos: { x: 1, z: 2 }, mass: 16, speed: 150 });
  assert.equal(onMachineCrushed(host, { toyId: 'foundry_press_1', bounceSpeed: 90 }), null, 'one voice for one hit');
  assert.ok(AUDIO_RECIPE_BY_ID[played[0][0]]);
  assert.ok(played[0][1].gain > played[1][1].gain && played[0][1].rate < played[1][1].rate);
});

test('bank sparks run both ways along the wall from the contact point', () => {
  const cones = [];
  const streaks = [];
  const owner = Object.assign(Object.create(vfx), { _scene: {}, state: { tick: 4 }, _isReduced: () => false,
    _tableVfxCulled: () => false, _spawnSprite() {},
    _impactParticleCone: (x, z, base) => cones.push([x, z, base]),
    _spawnProjectileTrailStreak: (...args) => streaks.push(args) });
  assert.equal(owner._drawWallBank({ x: 50, z: -20 }, { x: 1, z: 0 }, 40, 260, 7), true);
  assert.deepEqual(cones.map((c) => c.slice(0, 2)), [[50, -20], [50, -20]]);
  assert.ok(Math.sin(cones[0][2]) * Math.sin(cones[1][2]) < 0, 'one each way');
  assert.ok(cones.every((c) => Math.cos(c[2]) > 0), 'and off the plate, never into it');
  assert.ok(streaks.every((s) => s[0] >= 50 && Math.abs(s[8]) < 1e-6));
});

test('every sound handler the audio system calls by name is there to call', async () => {
  const code = readFileSync(new URL('../src/audio/audioSystem.js', import.meta.url), 'utf8');
  const tables = {};
  for (const [, name, file] of code.matchAll(/import \{ (\w+Handlers) \} from '(\.\/handlers\/\w+\.js)'/g)) {
    tables[name] = (await import(new URL(`../src/audio/${file}`, import.meta.url)))[name];
  }
  assert.ok(Object.keys(tables).length >= 6);
  const missing = [...code.matchAll(/\b(\w+Handlers)\.(\w+)\(/g)]
    .filter(([, table, name]) => tables[table] && typeof tables[table][name] !== 'function').map(([call]) => call);
  assert.deepEqual(missing, []);
});
