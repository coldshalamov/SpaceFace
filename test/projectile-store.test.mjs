import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { flyProjectiles, flyBatch, quantizedYaw } from '../src/core/projectileFlight.js';
import { preloadLaneCore } from '../src/core/crowdCore/loader.js';

const fixture = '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';
const fr = Math.fround;
function bolts() {
  let seed = 12345;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 200 }, (_, i) => ({ id: i, type: 'projectile', alive: true,
    pos: { x: fr((rng() - .5) * 3000), z: fr((rng() - .5) * 3000) },
    vel: { x: fr((rng() - .5) * 700), z: fr((rng() - .5) * 700) },
    rot: (rng() - .5) * 6, data: { kind: i % 5 ? 'bullet' : 'missile' } }));
}
const context = () => ({ steps: 1, substeps: 6, h: fr(fr(1 / 60) / 6), ox: 0, oz: 0,
  consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1 });

test('lowest free slot is deterministic over 10,000 allocation and release cycles', () => {
  const store = new ProjectileStore(), live = [];
  for (let i = 0; i < 10000; i++) {
    if (live.length && i % 3 === 0) { const n = (i * 17) % live.length; store.free(live.splice(n, 1)[0]); }
    const expected = Array.from({ length: live.length + 1 }, (_, n) => n).find(n => !live.includes(n));
    const slot = store.alloc({}); assert.equal(slot, expected); live.push(slot);
    if (live.length > 64) store.free(live.shift());
  }
});

test('200 bolts reproduce the recorded old flight after 60 ticks, including a core loading mid-flight', async () => {
  const list = bolts(), ctx = context();
  for (let tick = 0; tick < 60; tick++) {
    if (tick === 30) assert.ok(await preloadLaneCore());
    flyProjectiles(list, ctx);
  }
  const actual = Buffer.from(new Float64Array(list.flatMap(e => [e.pos.x, e.pos.z])).buffer).toString('base64');
  assert.equal(actual, fixture);
  const firstSlot = list[0]._slot;
  list.shift().alive = false;
  flyProjectiles(list, ctx);
  const replacement = bolts()[0]; list.push(replacement);
  flyProjectiles(list, ctx);
  assert.equal(replacement._slot, firstSlot);
});

test('live flight applies impulses, bounce continuations, steering and displaced poses', () => {
  const [bolt, missile] = bolts(); missile.data.kind = 'missile';
  const list = [bolt, missile], ctx = context();
  flyProjectiles(list, ctx);
  bolt.pos.x += 10; bolt.pos.z -= 5;
  missile.vel.x = 42; missile.vel.z = -19;
  ctx.consumeCommand = e => e === bolt ? { impulses: [{ x: 4, z: -8 }] } : null;
  ctx.massOf = () => 2;
  ctx.consumeContinuation = e => e === bolt ? { velocity: { x: 7, z: 9 }, yaw: .8 } : null;
  const x = Float64Array.of(fr(bolt.pos.x), fr(missile.pos.x));
  const z = Float64Array.of(fr(bolt.pos.z), fr(missile.pos.z));
  const vx = Float64Array.of(7, 42), vz = Float64Array.of(9, -19);
  flyBatch(x, z, vx, vz, 2, ctx.steps, ctx.substeps, ctx.h);
  flyProjectiles(list, ctx);
  assert.deepEqual(list.map(e => [e.pos.x, e.pos.z, e.vel.x, e.vel.z]), [[x[0], z[0], 7, 9], [x[1], z[1], 42, -19]]);
  assert.equal(bolt.rot, quantizedYaw(.8));
  ctx.consumeContinuation = () => null;
  const prior = bolt.vel.x;
  flyProjectiles(list, ctx);
  assert.equal(bolt.vel.x, fr(prior + 2));
});
