// Arsenal needle (fh2-arsenal-needle): penetration stays on the actual flight line.
// A piercing shot re-hits a hull only after a proven exit and re-entry — residence
// inside the hull neither re-applies payload nor spends pierce — and a real bulkhead
// (sealed pod / structure) stops the shot even with pierce left.
//
// Run: node --test test/arsenal-needle.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createLineage } from '../src/combat/attackLineage.js';
import { tryPierce } from '../src/combat/attackPropagation.js';
import { resolveLiveAttackHit } from '../src/combat/attackHit.js';

function pierceRuntime(pierces = 2) {
  const compiled = compileAttackSpec({ weaponId: 'wpn_autocannon_s', modifiers: [['mod_piercing_core', pierces]] });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.issues));
  const runtime = createLineage({ spec: compiled.spec, createdTick: 0, sourceEntityId: 'player' });
  assert.equal(runtime.remaining.pierces, pierces);
  return runtime;
}

// Target hull centred at x=0 radius 20; projectile radius 1 (reach 21). Each contact
// carries the tick's flight segment prev -> pos.
const geo = (prevX, x, tick, extra = {}) => ({
  targetId: 'hull', tick, targetPos: { x: 0, z: 0 }, targetRadius: 20,
  projectilePrevPos: { x: prevX, z: 0 }, projectilePos: { x, z: 0 }, projectileRadius: 1, ...extra,
});

test('residence inside a pierced hull neither re-hits nor spends pierce', () => {
  const runtime = pierceRuntime(2);
  const entry = tryPierce(runtime, geo(-30, -15, 10));
  assert.deepEqual([entry.ok, entry.continue, entry.applyPayload, entry.reason], [true, true, true, 'pierce']);
  assert.equal(runtime.remaining.pierces, 1);

  // Still inside the hull (past the cooldown window): no second payload, no spend.
  const residence = tryPierce(runtime, geo(-10, -5, 40));
  assert.deepEqual([residence.ok, residence.continue, residence.applyPayload, residence.reason],
    [false, true, false, 'inside_hull']);
  assert.equal(runtime.remaining.pierces, 1, 'residence spends no pierce');
});

test('a proven exit and re-entry is a new crossing, even inside the cooldown', () => {
  const runtime = pierceRuntime(2);
  tryPierce(runtime, geo(-30, -15, 10));
  // Exited the far side, turned, and re-entered at tick 12 — well inside the 18-tick
  // same-target cooldown — ordered re-entry hits again.
  const reentry = tryPierce(runtime, geo(30, 10, 12));
  assert.deepEqual([reentry.ok, reentry.continue, reentry.applyPayload, reentry.reason],
    [true, true, true, 'pierce']);
  assert.equal(runtime.remaining.pierces, 0, 're-entry spends the next pierce');
});

test('a bulkhead stops the shot with pierce left and spends none', () => {
  const runtime = pierceRuntime(2);
  const hit = tryPierce(runtime, geo(-30, -15, 10, { bulkhead: true }));
  assert.deepEqual([hit.ok, hit.continue, hit.applyPayload, hit.reason], [true, false, true, 'bulkhead']);
  assert.equal(runtime.remaining.pierces, 2, 'the bulkhead consumed the round, not the pierce');
  assert.equal(runtime.insideTargets.has('hull'), false, 'a stopped shot leaves no inside mark');
});

test('a geometry-less contact while inside-marked is residence, never a superseding entry', () => {
  const runtime = pierceRuntime(2);
  tryPierce(runtime, geo(-30, -15, 10));
  const bareInCooldown = tryPierce(runtime, { targetId: 'hull', tick: 11 });
  assert.deepEqual([bareInCooldown.ok, bareInCooldown.continue, bareInCooldown.applyPayload, bareInCooldown.reason],
    [false, true, false, 'inside_hull']);
  assert.equal(runtime.remaining.pierces, 1, 'unproven entry spends no pierce');
  const bareLate = tryPierce(runtime, { targetId: 'hull', tick: 60 });
  assert.equal(bareLate.reason, 'inside_hull', 'even past cooldown, residence holds without exit proof');
  assert.equal(runtime.remaining.pierces, 1);
});

test('an exit-shaped segment clears the mark so the next entry supersedes the cooldown', () => {
  const runtime = pierceRuntime(2);
  tryPierce(runtime, geo(-30, -15, 10));
  const exit = tryPierce(runtime, geo(15, 30, 11));
  assert.equal(exit.reason, 'inside_hull');
  assert.equal(runtime.insideTargets.has('hull'), false);
  const reentry = tryPierce(runtime, geo(30, 10, 12));
  assert.equal(reentry.reason, 'pierce', 're-entry after a proven exit hits inside the cooldown window');
  assert.equal(runtime.remaining.pierces, 0);
});

test('geometry-less contacts keep the plain same-target cooldown semantics', () => {
  const runtime = pierceRuntime(1);
  const first = tryPierce(runtime, { targetId: 'hull', tick: 10 });
  assert.equal(first.reason, 'pierce');
  const rehit = tryPierce(runtime, { targetId: 'hull', tick: 11 });
  assert.equal(rehit.reason, 'same_target_cooldown');
  assert.equal(rehit.applyPayload, false);
  assert.equal(runtime.remaining.pierces, 0);
});

test('live wiring: a sealed pod stops a piercing shot, a hull does not', () => {
  const compiled = compileAttackSpec({ weaponId: 'wpn_autocannon_s', modifiers: [['mod_piercing_core', 2]] });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.issues));
  const runtime = createLineage({ spec: compiled.spec, createdTick: 0, sourceEntityId: 'player' });
  const projectile = { id: 99, pos: { x: -15, z: 0 }, prevPos: { x: -30, z: 0 }, radius: 1, ownerId: 'player' };
  const base = { spec: compiled.spec, runtime, projectile, payload: {}, tick: 10 };

  const pod = resolveLiveAttackHit({ ...base, target: { id: 'pod', type: 'cargo_pod', pos: { x: 0, z: 0 }, radius: 20 } });
  assert.equal(pod.pierce?.reason, 'bulkhead');
  assert.equal(pod.consume, true, 'the shot stops at the sealed pod');
  assert.equal(runtime.remaining.pierces, 2, 'no pierce spent on the bulkhead');

  const hull = resolveLiveAttackHit({ ...base, target: { id: 'hull', type: 'ship', pos: { x: 0, z: 0 }, radius: 20 } });
  assert.equal(hull.pierce?.reason, 'pierce');
  assert.equal(hull.consume, false, 'the shot continues through the hull');
  assert.equal(runtime.remaining.pierces, 1);
});

test('boundary equality counts as inside; one unit past it the crossing is an entry', () => {
  const runtime = pierceRuntime(3);
  tryPierce(runtime, geo(-30, -15, 10));
  // Segment starting exactly at the reach (20 + 1): touching counts as inside.
  const edge = tryPierce(runtime, geo(21, 15, 30));
  assert.equal(edge.reason, 'inside_hull');
  const clear = tryPierce(runtime, geo(22, 15, 31));
  assert.equal(clear.reason, 'pierce', 'starting one unit past the boundary the re-entry counts');
});
