// fh2-feel-verbs-verb-stills: a verb stage stages the moment a verb leaves behind and never moves a simulated body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyStage, STAGES, nearestBodies } from '../scripts/engine/world-stills/stages.mjs';

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); }
  return o;
}

function world() {
  const mk = (id, type, team, x, z, extra = {}) => ({ id, type, team, alive: true, radius: 10, mass: 400, hull: 100,
    pos: deepFreeze({ x, z }), vel: deepFreeze({ x: 1, z: 0 }), rot: 0, data: {}, ...extra });
  const list = [mk(1, 'ship', 0, 0, 0), mk(2, 'ship', 1, 60, 20), mk(3, 'drone', 1, 90, -30), mk(4, 'asteroid', 0, -50, 40), mk(5, 'asteroid', 0, 120, 120)];
  const sim = { tick: 700, simTime: 11.6, rng: deepFreeze({ s: 7 }) };
  deepFreeze(sim);
  return { ...sim, playerId: 1, entities: new Map(list.map((e) => [e.id, e])), entityList: list,
    player: { telekinesis: { phase: 'idle', boxes: [], aimUntil: 0, lastCast: null }, targetId: null }, sim };
}

function ctxFor(state) {
  const spawned = [];
  const requests = [];
  return { state, spawned, requests,
    spawn: (spec) => { const e = { id: 100 + spawned.length, alive: true, ...spec }; spawned.push(e); return e; },
    timeEffects: { set: (source, req) => requests.push([source, req]) },
    consts: { scale: 0.03, timeSource: 'player:bullet-time', weaponId: 'wpn_autocannon_m' } };
}

test('every stage runs over a frozen simulation slice without writing it', () => {
  for (const name of Object.keys(STAGES)) {
    const state = world();
    const ctx = ctxFor(state);
    assert.doesNotThrow(() => applyStage(name, ctx), name); // frozen pos/vel/tick/simTime/rng throw on write in strict mode
    assert.equal(state.tick, 700); assert.equal(state.simTime, 11.6);
    for (const e of state.entityList) { assert.deepEqual(e.pos.x === undefined, false); assert.equal(e.hull, 100); }
  }
});

test('slowtime puts the player aiming with one box over the three nearest bodies, a Tab target, and the slow request', () => {
  const state = world(); const ctx = ctxFor(state);
  applyStage('slowtime', ctx);
  const tk = state.player.telekinesis;
  assert.equal(tk.phase, 'aim');
  assert.equal(tk.boxes.length, 1);
  const b = tk.boxes[0];
  for (const id of [2, 3, 4]) { const e = state.entities.get(id); assert.ok(e.pos.x > b.x0 && e.pos.x < b.x1 && e.pos.z > b.z0 && e.pos.z < b.z1, `body ${id} inside the box`); }
  assert.equal(state.player.targetId, 2);
  assert.deepEqual(ctx.requests[0], ['player:bullet-time', { scale: 0.03, easeMs: 0, releaseEaseMs: 0 }]);
});

test('tumble marks the nearest enemy and names combat:tumbled for it', () => {
  const state = world();
  const out = applyStage('tumble', ctxFor(state));
  assert.equal(state.entities.get(2).presentation.tumble.mode, 'tumbling');
  assert.equal(out.events[0][0], 'combat:tumbled');
  assert.equal(out.events[0][1].victimId, 2);
});

test('herobeat names a collision consequence then a hero beat at the nearest hull; shatter names a crystal burst', () => {
  const hb = applyStage('herobeat', ctxFor(world()));
  assert.deepEqual(hb.events.map((e) => e[0]), ['combat:collisionConsequence', 'hero:beat']);
  assert.deepEqual(hb.events[1][1].pos, { x: 60, z: 20 });
  const sh = applyStage('shatter', ctxFor(world()));
  assert.equal(sh.events[0][0], 'asteroid:destroyed');
  assert.equal(sh.events[0][1].material, 'crystal');
  assert.equal(sh.events[0][1].id, 4);
});

test('bolts spawn 400 player and 60 enemy projectiles through the entity feed', () => {
  const ctx = ctxFor(world());
  applyStage('bolts', ctx);
  assert.equal(ctx.spawned.length, 460);
  assert.equal(ctx.spawned.filter((e) => e.team === 0).length, 400);
  assert.equal(ctx.spawned.filter((e) => e.team === 1).length, 60);
  assert.ok(ctx.spawned.every((e) => e.type === 'projectile' && e.data.weaponId === 'wpn_autocannon_m'));
});

test('an unknown stage throws and nearestBodies orders by distance', () => {
  assert.throws(() => applyStage('nope', ctxFor(world())), /unknown still stage/);
  assert.deepEqual(nearestBodies(world(), ['ship', 'drone'], 5, { enemy: true }).map((e) => e.id), [2, 3]);
});
