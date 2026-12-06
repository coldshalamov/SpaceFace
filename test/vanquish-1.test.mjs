import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { PhasedExplosionLifecycle, EXPLOSION_SCHEDULES, explosionScheduleFor } from '../src/render/combat/phasedExplosions.js';
import { spawnCollisionTearOff } from '../src/systems/hullFracture.js';
import { resolveKillMassVoice } from '../src/audio/audioSystem.js';
import { RECIPES } from '../src/data/audioRecipes.js';

function seededRng(values) {
  let index = 0;
  return () => values[index++ % values.length];
}

test('VANQUISH-1 pooled kill explosions reuse resident entries and heavy is longer than medium', () => {
  const pool = new PhasedExplosionLifecycle({ capacity: 2 });
  const resident = pool.entries.slice();
  const first = pool.entries[0];
  const emitted = [];

  const entry = pool.start({
    x: 10, z: 20, radius: 14, classId: 'heavy', cause: 'kinetic',
    direction: { x: 1, z: 0 }, targetVelocity: { x: 44, z: 9 },
  });
  assert.equal(entry, first, 'the first kill uses the preallocated resident entry');
  assert.equal(pool.entries.length, 2, 'starting a kill does not grow the pool');
  assert.deepEqual(pool.entries, resident, 'no entry object is replaced or allocated at kill time');

  pool.update(0.01, (phase, liveEntry) => emitted.push([phase, liveEntry]));
  assert.equal(emitted.length, 1, 'the ignition beat emits once');
  assert.equal(emitted[0][1], first, 'the emitted entry is the same pooled object');
  assert.equal(pool.entries.length, 2, 'the update path does not allocate replacement entries');

  pool.update(10, () => {});
  assert.equal(first.active, false, 'the entry retires in place');
  const second = pool.start({ x: 1, z: 2, radius: 8, classId: 'small' });
  assert.equal(second, first, 'the next kill reuses the retired object instead of allocating');

  assert.ok(EXPLOSION_SCHEDULES.heavy.duration > EXPLOSION_SCHEDULES.ordinary.duration,
    'heavy deaths are explicitly longer than medium deaths');
  assert.ok(EXPLOSION_SCHEDULES.capital.duration > EXPLOSION_SCHEDULES.heavy.duration,
    'capital/boss deaths are longer still');
  assert.ok(explosionScheduleFor('heavy', 'terrain_collision').duration
    > explosionScheduleFor('ordinary', 'terrain_collision').duration,
    'the causal collision read also scales up for heavies');
});

test('VANQUISH-1 rupture slabs keep victim momentum and spin as large hot wreckage', () => {
  let nextId = 0;
  const victim = {
    id: 'wreck-1', type: 'wreck', pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, angVel: 2,
    radius: 18, mass: 120, physicsBody: { mass: 120 }, data: {},
  };
  const state = {
    entities: new Map([[victim.id, victim]]),
    rng: seededRng([0.2, 0.7, 0.4, 0.9, 0.3, 0.6, 0.8, 0.1]),
    world: { currentSectorId: 'test-sector' },
    tick: 60,
    simTime: 1,
  };
  const helpers = {
    spawnEntity(spec) {
      spec.id = `piece-${++nextId}`;
      return spec;
    },
  };
  const pieces = spawnCollisionTearOff({ state, helpers, bus: { emit() {} } }, {
    victimId: victim.id,
    pos: victim.pos,
    vel: victim.vel,
    angVel: victim.angVel,
    normal: { x: 1, z: 0 },
    closingSpeed: 40,
    count: 2,
    mass: victim.mass,
    radius: victim.radius,
    dyingHullRupture: true,
    killedAt: 1,
  });

  assert.equal(pieces.length, 2, 'a heavy rupture sheds physical pieces');
  const victimSpeed = Math.hypot(victim.vel.x, victim.vel.z);
  for (const piece of pieces) {
    const speed = Math.hypot(piece.vel.x, piece.vel.z);
    const along = (piece.vel.x * victim.vel.x + piece.vel.z * victim.vel.z) / victimSpeed;
    assert.ok(along > victimSpeed * 0.65,
      `piece remains travelling with the victim (along ${along.toFixed(2)} of ${victimSpeed})`);
    assert.ok(Math.sign(piece.angVel) === Math.sign(victim.angVel),
      'piece spin keeps the victim spin direction');
    assert.ok(Math.abs(piece.angVel) >= Math.abs(victim.angVel),
      'the tear adds tumble instead of cancelling it');
    assert.ok(piece.radius >= victim.radius * 0.3,
      'rupture debris is a large hull slab, not shrapnel');
    assert.equal(piece.data.killedAt, 1, 'the slab is hot fresh wreckage for ember/smoke presentation');
  }
});

test('VANQUISH-1 class-distinct kill voices carry thump plus crackle', () => {
  const light = resolveKillMassVoice({ mass: 16, killedByPlayer: true });
  const medium = resolveKillMassVoice({ mass: 60, killedByPlayer: true });
  const heavy = resolveKillMassVoice({ mass: 180, killedByPlayer: true });
  const capital = resolveKillMassVoice({ victimClass: 'capital', mass: 400, killedByPlayer: true });

  assert.equal(light.band, 'light');
  assert.equal(medium.band, 'medium');
  assert.equal(heavy.band, 'heavy');
  assert.equal(capital.band, 'capital');
  assert.notEqual(light.recipeId, medium.recipeId, 'light and medium deaths are distinct voices');
  assert.notEqual(medium.recipeId, heavy.recipeId, 'medium and heavy deaths are distinct voices');

  const byId = new Map(RECIPES.map((recipe) => [recipe.id, recipe]));
  for (const recipeId of [light.recipeId, medium.recipeId, heavy.recipeId, capital.recipeId]) {
    const recipe = byId.get(recipeId);
    assert.ok(recipe, `${recipeId} exists`);
    assert.ok(recipe.layers.includes('sfx_kill_crackle'), `${recipeId} includes the crackle layer`);
    assert.ok(recipe.layers.some((layer) => layer.includes('sine') || layer.includes('noise')),
      `${recipeId} keeps a low thump body under the crackle`);
  }
});

test('VANQUISH-1 kill feedback contains no camera-shake admission', () => {
  // del-feel-zombie: feel no longer listens to entity:killed at all — every kill branch was a
  // refused camera channel (trauma computed then voided, killFov refused, killCam refusing). The
  // one kill voice left is the DESTROYED float over the wreck, and only for the player's kills.
  const source = readFileSync(new URL('../src/render/feel.js', import.meta.url), 'utf8');
  assert.equal(source.includes("bus.on('entity:killed'"), false,
    'feel owns no entity:killed listener — a kill, capital or thrown-heavy, asks the camera for nothing');
  const floats = readFileSync(new URL('../src/ui/floatingText.js', import.meta.url), 'utf8');
  assert.ok(floats.includes("'DESTROYED'"),
    'the world-anchored DESTROYED float (player kills only) is the one kill voice');
});
