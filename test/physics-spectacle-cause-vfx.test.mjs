import { EVENT_LIGHT_GAIN } from '../src/render/vfxColorLightDirector.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import {
  EXPLOSION_CAUSE_SCHEDULES,
  explosionScheduleFor,
} from '../src/render/combat/phasedExplosions.js';
import { vfx } from '../src/render/vfx.js';
import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';

const source = readFileSync(new URL('../src/render/vfx.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function entry(cause, overrides = {}) {
  return {
    cause,
    classId: 'ordinary',
    serial: 73,
    x: 2,
    z: -4,
    radius: 10,
    dirX: 1,
    dirZ: 0,
    hasNormal: cause === 'terrain_collision' || cause === 'ship_collision',
    normalX: 0,
    normalZ: 1,
    targetVelocityX: 7,
    targetVelocityZ: -3,
    ...overrides,
  };
}

// Capture the structural rupture sheets separately from the late weld splinters.
// Their records carry phase, angle, speed and inherited target velocity.
function captureCause(cause, { overrides = {} } = {}) {
  const rupture = new ExplosionRupture(new THREE.Scene());
  try {
    const resident = entry(cause, overrides);
    for (const event of explosionScheduleFor(resident.classId, cause).events) {
      rupture.emitPhase(event.phase, resident, { video: {}, accessibility: {} });
    }
    return rupture.records.filter((record) => record.alive).map((record) => ({ ...record }));
  } finally {
    rupture.dispose();
  }
}

const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

function productionImpact(overrides = {}) {
  return {
    consequenceKernelVersion: 1,
    backend: 'rapier-dynamic',
    tick: 20,
    aId: 1,
    bId: 2,
    dp: 220,
    impulse: 220,
    pos: { x: 2, z: 0 },
    normal: { x: 1, z: 0 },
    ...overrides,
  };
}

function structuralSignature(records) {
  return records.map((record) =>
    `${record.phase}:${record.angle.toFixed(3)}:${record.speed.toFixed(2)}`);
}

// Live lean-pool records are the slots whose death clock still lies ahead, up to the family's
// high-water mark; the GPU pool's own liveCount() diagnostics use exactly this rule.
function liveLeanPriorities(system, familyId) {
  const pool = system._leanEffects;
  const family = pool && pool.families[familyId];
  if (!family) return [];
  const priorities = [];
  for (let slot = 0; slot < family.highWater; slot++) {
    if (family.death[slot] > pool.clock) priorities.push(family.priority[slot]);
  }
  return priorities;
}

test('non-generic cause profiles replay deterministically and remain structurally distinct without color', () => {
  assert.deepEqual(captureCause('generic'), captureCause(undefined),
    'explicit generic and legacy receipt omission retain identical accepted rendering');
  const causes = ['kinetic', 'explosive', 'terrain_collision', 'ship_collision'];
  const signatures = [];
  for (const cause of causes) {
    const first = captureCause(cause);
    assert.deepEqual(captureCause(cause), first, `${cause} must replay from immutable receipt truth`);
    signatures.push(structuralSignature(first).join('|'));
  }
  assert.equal(new Set(signatures).size, causes.length,
    'shape, axis, count, and timing distinguish causes even if all colors are removed');
  const kinetic = captureCause('kinetic').filter((record) => record.phase === 'kinetic-tear');
  assert.ok(kinetic.length >= 2);
  assert.ok(kinetic.every((record) => Math.abs(wrapAngle(record.angle)) < 0.8),
    'kinetic breakup remains a narrow axial tear');

  const ship = captureCause('ship_collision');
  assert.ok(ship.some((record) => Math.abs(wrapAngle(record.angle - Math.PI / 2)) < 0.5));
  assert.ok(ship.some((record) => Math.abs(wrapAngle(record.angle - Math.PI / 2)) > 2.5),
    'ship collision remains bilateral (lobes on both tangent halves)');

  const terrain = captureCause('terrain_collision').filter((record) => record.phase === 'terrain-spall');
  assert.ok(terrain.length >= 2
    && terrain.every((record) => Math.abs(wrapAngle(record.angle - Math.PI / 2)) < 0.8),
    'terrain profile retains tangent spall orthogonal to its contact normal');
});

test('cause fragments inherit target velocity and breakup axes rotate with receipt truth', () => {
  const base = captureCause('kinetic');
  assert.ok(base.length > 0 && base.every((record) => record.vx === 7 && record.vz === -3),
    'target velocity is inherited verbatim by every rupture lobe');
  const rotated = captureCause('kinetic', {
    overrides: { dirX: 0, dirZ: 1, targetVelocityX: 3, targetVelocityZ: 7 },
  });
  assert.equal(rotated.length, base.length);
  for (let i = 0; i < base.length; i++) {
    assert.ok(Math.abs(wrapAngle(rotated[i].angle - base[i].angle) - Math.PI / 2) < 1e-9,
      'rotating the receipt direction rotates every lobe axis by the same quarter turn');
    assert.equal(rotated[i].vx, 3);
    assert.equal(rotated[i].vz, 7);
  }

  const terrain = captureCause('terrain_collision', {
    overrides: { normalX: 1, normalZ: 0, targetVelocityX: 20, targetVelocityZ: 0 },
  });
  assert.ok(terrain.length > 0
    && terrain.every((record) => Math.abs(wrapAngle(record.angle - Math.PI)) < 0.8),
    'unoriented terrain normal chooses the half-space opposing incoming target velocity');
});

test('terrain collision contact geometry is normal-sign invariant for tangent and zero velocity', () => {
  const cases = [
    {
      label: 'tangent target velocity uses causal direction',
      overrides: {
        targetVelocityX: 0,
        targetVelocityZ: 12,
        dirX: -1,
        dirZ: 0,
        hasDirection: true,
      },
    },
    {
      label: 'zero velocity and tangent direction use the canonical normal axis',
      overrides: {
        targetVelocityX: 0,
        targetVelocityZ: 0,
        dirX: 0,
        dirZ: 1,
        hasDirection: true,
      },
    },
  ];
  for (const reduced of [false, true]) {
    for (const scenario of cases) {
      const positive = captureCause('terrain_collision', {
        reduced,
        overrides: { ...scenario.overrides, normalX: 1, normalZ: 0 },
      });
      const negative = captureCause('terrain_collision', {
        reduced,
        overrides: { ...scenario.overrides, normalX: -1, normalZ: 0 },
      });
      assert.deepEqual(negative, positive,
        `${scenario.label} (${reduced ? 'reduced' : 'normal'})`);
      assert.ok(positive.length > 0,
        `${scenario.label} retains direction-locked structure`);
    }
  }
});

test('reduced settings retain direction-locked structure with lower travel and opacity', () => {
  // On the rupture substrate reduced motion/flash scales the published motion and alpha
  // (ExplosionRupture._publish) instead of deleting lobes or lights.
  const publish = (settings) => {
    const rupture = new ExplosionRupture(new THREE.Scene());
    try {
      const resident = entry('kinetic');
      for (const event of explosionScheduleFor(resident.classId, 'kinetic').events) {
        rupture.emitPhase(event.phase, resident, settings);
      }
      rupture.update(0.05, settings);
      return {
        count: rupture.mesh.geometry.instanceCount,
        motionScale: rupture.attributes[2].getW(0),
        alpha: rupture.attributes[4].getX(0),
      };
    } finally {
      rupture.dispose();
    }
  };
  const normal = publish({ video: {}, accessibility: {} });
  const reduced = publish({ video: { motionReduce: true }, accessibility: { flashReduce: true } });
  assert.ok(reduced.count > 0 && reduced.count === normal.count,
    'reduced settings retain the full direction-locked lobe count');
  assert.ok(reduced.motionScale < normal.motionScale, 'reduced travel is scaled down');
  assert.ok(reduced.alpha < normal.alpha, 'reduced flash opacity is scaled down');
});

function collisionHarness() {
  const calls = [];
  const entities = new Map([
    [1, { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } }],
    [2, { id: 2, type: 'asteroid', alive: true, pos: { x: 4, z: 0 } }],
  ]);
  const harness = Object.create(vfx);
  harness._scene = true;
  // This fixture records the unavailable-renderer fallback; native pooled contacts are
  // exercised in combat-contact-vfx.test.mjs. No structural mount exists in this harness.
  harness._admitAndSpawnArcadeStructural = () => false;
  harness._initArcadeStructural = () => {};
  harness._burst = 1;
  harness._t = 0;
  harness.state = {
    tick: 20,
    playerId: 1,
    entities,
    settings: { video: { motionReduce: false }, accessibility: { flashReduce: false } },
  };
  harness._c0 = new THREE.Color();
  harness._c1 = new THREE.Color();
  harness._spawnSprite = (...args) => calls.push({ type: 'sprite', args });
  harness._spawnProjectileTrailStreak = (...args) => calls.push({ type: 'streak', args });
  harness._spawnParticle = (...args) => calls.push({ type: 'particle', args });
  harness._flashLight = (...args) => calls.push({ type: 'light', args });
  harness._queueExplosion = (...args) => calls.push({ type: 'explosion', args });
  harness._fireKillBeat = (...args) => calls.push({ type: 'explosion', args });
  harness._emitJuiceCue = () => {};
  return { harness, calls };
}

function captureCollisionRungs(normal, reduced = false) {
  const low = collisionHarness();
  low.harness.state.settings.video.motionReduce = reduced;
  low.harness.state.settings.accessibility.flashReduce = reduced;
  low.harness._onPhysicsImpact({
    backend: 'rapier-dynamic', consequenceKernelVersion: 1, tick: 40,
    aId: 1, bId: 2, dp: 240, impulse: 240, pos: { x: 2, z: 0 }, normal,
  });

  const medium = collisionHarness();
  medium.harness.state.settings.video.motionReduce = reduced;
  medium.harness.state.settings.accessibility.flashReduce = reduced;
  medium.harness._onCollisionConsequence({
    tick: 41, targetId: 1, otherId: 2, pos: { x: 2, z: 0 }, normal,
    control: 'tumble', impactDamage: 6, deltaV: 18, surface: 'terrain',
  });
  medium.harness._onCollisionDebris({
    tick: 41, targetId: 1, otherId: 2, pos: { x: 2, z: 0 }, normal,
    count: 8, surface: 'terrain',
  });
  return { low: low.calls, medium: medium.calls };
}

test('unoriented SG-02 contact normals are sign-invariant and bilateral in normal and reduced modes', () => {
  for (const reduced of [false, true]) {
    const positive = captureCollisionRungs({ x: 1, z: 0 }, reduced);
    const negative = captureCollisionRungs({ x: -1, z: 0 }, reduced);
    assert.deepEqual(negative, positive,
      `normal sign cannot reverse ${reduced ? 'reduced' : 'normal'} contact presentation`);

    const lowAxes = positive.low.filter((call) => call.type === 'streak')
      .map((call) => [call.args[10], call.args[11]]);
    assert.ok(lowAxes.some(([, z]) => z > 0.9) && lowAxes.some(([, z]) => z < -0.9),
      'low contact retains both tangent halves');
    const mediumAxes = positive.medium.filter((call) => call.type === 'streak')
      .map((call) => [call.args[10], call.args[11]]);
    assert.ok(mediumAxes.some(([x]) => x > 0.9) && mediumAxes.some(([x]) => x < -0.9),
      'medium compression retains both contact-axis halves');
  }
});

test('collision rungs keep low contact, real medium consequence, and catastrophic kill ownership separate', () => {
  const { harness, calls } = collisionHarness();
  const impact = productionImpact();
  assert.equal(harness._onPhysicsImpact(impact), true);
  const lowCount = calls.length;
  assert.ok(lowCount > 0);
  assert.equal(harness._onPhysicsImpact(impact), false, 'pair cooldown rate-limits resting contacts');
  assert.equal(calls.length, lowCount);
  assert.equal(harness._onPhysicsImpact({ ...impact, backend: 'other', tick: 21 }), false,
    'unknown backends cannot enter the production impact presentation route');
  assert.equal(calls.some((call) => call.type === 'explosion'), false);
  harness._resetCollisionPresentation();
  assert.equal(harness._onPhysicsImpact({ ...impact, tick: 21 }), true,
    'sector/save boundary reset clears only presentation cooldown state');

  assert.equal(harness._onCollisionConsequence({
    tick: 22, targetId: 1, otherId: 2, pos: impact.pos, normal: impact.normal,
    control: 'none', impactDamage: 0, deltaV: 8, surface: 'terrain',
  }), false, 'magnitude alone cannot fabricate a medium consequence');
  assert.equal(harness._onCollisionDebris({
    tick: 22, targetId: 1, otherId: 2, pos: impact.pos, normal: impact.normal,
    count: 8, surface: 'terrain',
  }), false, 'debris requires the matching admitted consequence receipt');

  assert.equal(harness._onCollisionConsequence({
    tick: 23, targetId: 1, otherId: 2, pos: impact.pos, normal: impact.normal,
    control: 'tumble', impactDamage: 0, deltaV: 18, surface: 'terrain',
  }), true);
  assert.equal(harness._onCollisionDebris({
    tick: 23, targetId: 1, otherId: 2, pos: impact.pos, normal: impact.normal,
    count: 8, surface: 'terrain',
  }), true);
  assert.equal(calls.some((call) => call.type === 'explosion'), false,
    'low and medium receipts never queue catastrophic breakup');

  harness._onKilled({ presentation: { cause: 'terrain_collision' } });
  assert.equal(calls.filter((call) => call.type === 'explosion').length, 1,
    'catastrophic breakup enters only through collision-caused entity:killed.presentation');

  const reduced = collisionHarness();
  reduced.harness.state.settings.video.motionReduce = true;
  reduced.harness.state.settings.accessibility.flashReduce = true;
  assert.equal(reduced.harness._onCollisionConsequence({
    tick: 30, targetId: 1, otherId: 2, pos: impact.pos, normal: impact.normal,
    control: 'stagger', impactDamage: 0, deltaV: 12, surface: 'terrain',
  }), true);
  const reducedStreak = reduced.calls.find((call) => call.type === 'streak');
  assert.ok(reducedStreak && Number.isFinite(reducedStreak.args[10]) && Number.isFinite(reducedStreak.args[11]),
    'reduced medium collision retains its explicit contact axis');
  // FB-077: reduced keeps a held low-peak cue — allowed, but never more light sites than normal.
  const normalLightCount = calls.filter((call) => call.type === 'light').length;
  assert.ok(reduced.calls.filter((call) => call.type === 'light').length <= normalLightCount,
    'reduced adds no light sites beyond the normal-mode plan');
});

test('physics impact admission requires a production receipt and starts a new epoch on tick rollback', () => {
  const invalidReceipts = [
    productionImpact({ consequenceKernelVersion: 0 }),
    productionImpact({ aId: null }),
    productionImpact({ aId: { id: 1 } }),
    productionImpact({ bId: '' }),
    productionImpact({ bId: 1 }),
    productionImpact({ pos: { x: Number.NaN, z: 0 } }),
    productionImpact({ pos: { x: 2, z: Number.POSITIVE_INFINITY } }),
    productionImpact({ impulse: 0 }),
    productionImpact({ impulse: -1 }),
    productionImpact({ impulse: undefined }),
    productionImpact({ impulse: Number.NaN }),
    productionImpact({ tick: -1 }),
    productionImpact({ tick: Number.NaN }),
  ];
  for (const receipt of invalidReceipts) {
    const probe = collisionHarness();
    assert.equal(probe.harness._onPhysicsImpact(receipt), false);
    assert.equal(probe.calls.length, 0, 'invalid impact truth cannot mutate a presentation pool');
  }

  const epoch = collisionHarness();
  assert.equal(epoch.harness._onPhysicsImpact(productionImpact({ tick: 100 })), true);
  const firstEpochCount = epoch.calls.length;
  assert.equal(epoch.harness._onPhysicsImpact(productionImpact({ tick: 101 })), false,
    'same-epoch cooldown still rejects a repeated pair');
  assert.equal(epoch.calls.length, firstEpochCount);
  assert.equal(epoch.harness._onPhysicsImpact(productionImpact({ tick: 2 })), true,
    'simulation tick rollback begins a fresh presentation epoch');
  assert.ok(epoch.calls.length > firstEpochCount);
});

test('custom station impacts retain one low cue while ordinary custom collision pairs deduplicate', () => {
  const station = collisionHarness();
  assert.equal(station.harness._onPhysicsImpact(productionImpact({ backend: 'custom' })), true,
    'custom station branch publishes only the versioned physics impact');
  const physicsCueCount = station.calls.length;
  assert.equal(station.harness._onCollision({
    aId: 1,
    bId: 2,
    pos: { x: 2, z: 0 },
    dp: 220,
  }), false, 'ordinary custom collision companion is suppressed by the same pair/tick cooldown');
  assert.equal(station.calls.length, physicsCueCount);

  const legacy = collisionHarness();
  assert.equal(legacy.harness._onCollision({
    aId: 1,
    bId: 2,
    pos: { x: 2, z: 0 },
    dp: 220,
  }), true, 'legacy collision-only callers retain their low contact cue');

  const invalidLegacyReceipts = [
    { aId: null, bId: 2, pos: { x: 2, z: 0 }, dp: 220 },
    { aId: 1, bId: '', pos: { x: 2, z: 0 }, dp: 220 },
    { aId: 1, bId: 1, pos: { x: 2, z: 0 }, dp: 220 },
    { aId: 1, bId: 2, pos: { x: Number.NaN, z: 0 }, dp: 220 },
    { aId: 1, bId: 2, pos: { x: 2, z: Number.NEGATIVE_INFINITY }, dp: 220 },
    { aId: 1, bId: 2, pos: { x: 2, z: 0 }, dp: 0 },
    { aId: 1, bId: 2, pos: { x: 2, z: 0 }, impulse: -1 },
    { aId: 1, bId: 2, pos: { x: 2, z: 0 } },
  ];
  for (const receipt of invalidLegacyReceipts) {
    const invalid = collisionHarness();
    assert.equal(invalid.harness._onCollision(receipt), false,
      'malformed legacy collision truth cannot enter presentation');
    assert.equal(invalid.calls.length, 0,
      'rejected legacy collision cannot mutate a presentation pool');
  }

  const impulseOnly = collisionHarness();
  assert.equal(impulseOnly.harness._onCollision({
    aId: 'ship:1',
    bId: 'rock:2',
    pos: { x: 2, z: 0 },
    impulse: 12,
  }), true, 'positive finite legacy impulse remains a supported momentum source');
});

test('source contract contains no random or rupture/pressure ring fallback in destruction emitter', () => {
  const start = source.indexOf('  _emitExplosionPhase(');
  const end = source.indexOf('  _explode(p, big)', start);
  const body = source.slice(start, end);
  assert.doesNotMatch(body, /Math\.random/);
  for (const phase of ['rupture', 'pressure']) {
    const phaseStart = body.indexOf(`if (phase === '${phase}')`);
    const next = body.indexOf("\n    if (phase === '", phaseStart + 1);
    assert.doesNotMatch(body.slice(phaseStart, next > phaseStart ? next : body.length), /SPR_RING/);
  }
  assert.deepEqual(Object.keys(EXPLOSION_CAUSE_SCHEDULES), [
    'generic', 'kinetic', 'explosive', 'terrain_collision', 'ship_collision',
  ]);
});

function pooledExplosion(t) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const target = { id: 9, type: 'ship', alive: true, pos: { x: 14, z: 2 } };
  const state = {
    playerId: player.id,
    player: { targetId: target.id },
    entities: new Map([[player.id, player], [target.id, target]]),
    entityList: [player, target],
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: false },
    },
    render: { scene: new THREE.Scene() },
    content: {},
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: {} });
  t.after(() => system.destroy());
  return system;
}

test('causal receipt runs through the real pooled VFX substrates with inherited priority', t => {
  const system = pooledExplosion(t);
  assert.equal(system._queueExplosion({
    id: system.state.player.targetId,
    radius: 8,
    admissionPriority: 0.91,
    presentation: {
      cause: 'explosive',
      position: { x: 14, z: 2 },
      direction: { x: 1, z: 0 },
      normal: { x: -1, z: 0 },
      targetVelocity: { x: 6, z: -2 },
      playerCaused: true,
    },
  }, 'ordinary'), true);
  system._explosions.update(0.7, system._explosionEmitter);
  system._explosionRupture.update(.2, system.state.settings);
  assert.ok(system._explosionRupture.mesh.count > 0, 'causal rupture owns the volume instead of generic sprites');
  // Advance the same clock vfx.update drives. Only the longer, hotter edges
  // should still be cooling four tenths of a second after the debris beat.
  system._leanEffects.advance(0.4);
  const streakPriorities = liveLeanPriorities(system, 'streak');
  assert.equal(streakPriorities.length, 2, 'low quality retains the two bright sheared edges');
  assert.ok(streakPriorities.every((priority) => priority === 0.91),
    'every live causal streak inherits the receipt admission priority');
});

test('sheared welds fly along the moving seam only at the debris beat and never leak from an ion kill', t => {
  const system = pooledExplosion(t);
  const streak = t.mock.method(system._leanEffects, 'spawnStreak');
  const pool = system._explosions;
  function fire(overrides) {
    pool.clear();
    streak.mock.resetCalls();
    const slot = pool.start({
      x: 14, z: 2, radius: 10, classId: 'ordinary', cause: 'kinetic', materialId: 'metal',
      direction: { x: 1, z: 0 }, normal: { x: -1, z: 0 }, targetVelocity: { x: 6, z: -2 },
      ...overrides,
    });
    const at = slot.schedule.events.find(e => e.phase === 'debris').at;
    pool.update(at - .001, system._explosionEmitter);
    assert.equal(streak.mock.callCount(), 0, 'the opening flash carries no debris');
    pool.update(.002, system._explosionEmitter);
    pool.update(.01, system._explosionEmitter);
    const rays = streak.mock.calls.map(({ arguments: a }) => {
      const [, , , vx, vz, life, size, stretch, angle, r, g, b, opacity] = a;
      const dx = vx - 6, dz = vz + 2;
      assert.ok(Math.abs(dx * Math.sin(angle) - dz * Math.cos(angle)) < 1e-4,
        'travel inherits the hull velocity while the edge follows the relative shear');
      assert.ok(size * stretch <= 8 && size * .42 < 1 && life < .55);
      assert.ok(r > g && g > b && r > 1, 'a hot amber edge');
      return { dx, dz, life, opacity };
    });
    return { slot, rays };
  }
  const ion = fire({ ion: true });
  assert.equal(ion.rays.length, 0);
  pool.clear();
  assert.equal(ion.slot.ion, false);
  const kinetic = fire({});
  assert.ok(kinetic.slot === ion.slot, 'the next impact uses the cleared slot');
  assert.equal(kinetic.rays.length, 2);
  assert.ok(kinetic.rays.every(r => r.dx > 45 && Math.abs(r.dz) < .35 * r.dx));
  const collision = fire({ cause: 'ship_collision' }).rays;
  assert.ok(collision[0].dz * collision[1].dz < 0 && collision.every(r => Math.abs(r.dx) < .2 * Math.abs(r.dz)));
  system.state.settings.video.particleQuality = 'high';
  const explosive = fire({ cause: 'explosive' }).rays;
  assert.equal(explosive.length, 4);
  assert.ok(explosive[0].life > explosive[2].life);
  for (const materialId of ['ice', 'rock', 'fuel', 'reactor']) {
    assert.equal(fire({ materialId }).rays.length, 0, materialId);
  }
  assert.equal(fire({ cause: 'generic' }).rays.length, 0);
  assert.equal(fire({ direction: null }).rays.length, 0);
  system.state.settings.video.flashReduce = true;
  assert.ok(fire({}).rays[0].opacity < kinetic.rays[0].opacity);
  system.state.settings.video.motionReduce = true;
  assert.equal(fire({}).rays.length, 0);
});

test('real pooled medium collision applies reduced-flash size, opacity, and light scaling once', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 } };
  const target = { id: 2, type: 'asteroid', alive: true, pos: { x: 4, z: 0 } };
  const state = {
    playerId: player.id,
    entities: new Map([[player.id, player], [target.id, target]]),
    entityList: [player, target],
    settings: {
      video: { particleQuality: 'low', motionReduce: false, engineTrails: true },
      accessibility: { flashReduce: true },
    },
    render: { scene: new THREE.Scene() },
    content: {},
  };
  const system = Object.create(vfx);
  bindNocturneScene(state.render.scene, new DynamicLightPool(state.render.scene));
  system.init({ state, bus: createBus(), helpers: {} });
  assert.equal(system._onCollisionConsequence({
    tick: 20,
    targetId: 1,
    otherId: 2,
    pos: { x: 2, z: 0 },
    normal: { x: 1, z: 0 },
    control: 'tumble',
    impactDamage: 6,
    deltaV: 14,
    surface: 'terrain',
  }), true);

  state.simTime = .2;
  system._combatContactVfx.update(state);
  assert.equal(system._combatContactVfx.batch.count, 6);
  assert.equal(system._spr.filter(sprite => sprite.alive && sprite.kind === flashKind).length, 0);
  const slot = system._combatContactVfx.slots.find(slot => slot.alive);
  // The contact seat width is the contact extent's seat piece (r * .22 in _draw), scaled once by
  // the reduced-flash size profile (.68), not the body radius directly.
  assert.ok(Math.abs(system._combatContactVfx.batch.attributes[2].getX(0) - slot.radius * .22 * .68) < 1e-5);
  const activeLights = system.effectSources();
  assert.equal(activeLights.length, 1);
  assert.ok(Math.abs(activeLights[0].intensity / EVENT_LIGHT_GAIN - 2.6 * Math.sqrt(14/150) * 0.24) < 1e-12);
  system.destroy();
});
