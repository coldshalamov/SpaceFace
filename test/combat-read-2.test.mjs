import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { spawnImpactStructuralBeats } from '../src/render/combat/causalStructuralBurst.js';
import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import { createInstancedSpriteBuckets } from '../src/render/combat/instancedSpritePool.js';
import { HullScorchPool } from '../src/render/weapons/contactMarks.js';
import { createFloorMarksSystem, FLOOR_MARK_KIND, FLOOR_MARK_SCORCH_FILL } from '../src/render/floorMarks.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';

function makeFlightState(entities, extra = {}) {
  const map = new Map(entities.map((e) => [e.id, e]));
  return {
    mode: 'flight',
    playerId: 1,
    simTime: 2.0,
    entities: map,
    entityList: entities,
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      shipLike: entities.filter((e) => e.type === 'ship'),
    },
    combat: { entities: {}, tumble: {} },
    settings: {
      video: { particleQuality: 'high', engineTrails: true, motionReduce: false, flashReduce: false, bloom: true },
      accessibility: { flashReduce: false, reducedMotion: false },
    },
    render: { scene: new THREE.Scene() },
    content: {},
    ...extra,
  };
}

test('COMBAT-READ-2 Item 1: live Line crackle stays strictly inside span and tight to the core', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const target = { id: 2, type: 'asteroid', alive: true, pos: { x: 220, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 60 };
  const state = makeFlightState([player, target], {
    player: {
      tether: {
        active: true,
        sourceId: 1,
        targetId: 2,
        phase: 'loaded',
        load: 0.85,
        strain: 0,
        reeling: true,
        reelStrength: 0.7,
        restLength: 210,
      },
    },
  });
  const bus = createBus();
  const sys = Object.create(vfx);
  sys.init({ state, bus, helpers: {} });
  // Headless Node omits window/Image so install flipbook buckets explicitly to exercise flipWisp.
  const stubTex = new THREE.Texture();
  sys._spriteBatches = createInstancedSpriteBuckets(
    state.render.scene, 16, stubTex, stubTex, stubTex, stubTex,
    { fire: stubTex, smoke: stubTex, ring: stubTex, spark: stubTex, wisp: stubTex },
  );
  try {
    sys._updateTetherCable(1 / 60);
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 2000);
    cam.position.set(110, 144, 83);
    cam.lookAt(110, 0, 0);
    cam.updateMatrixWorld(true);
    state.render.camera = cam;
    sys._integrateSprites(1 / 60);

    const bucket = sys._spriteBatches.flip.wisp;
    assert.equal(bucket.mesh.count, 1, 'live Line publishes one flipWisp instance');
    const lenWritten = bucket.scale.array[0];
    const widthWritten = bucket.scale.array[1];
    assert.ok(lenWritten > 100 && lenWritten < 220,
      `flipWisp length (${lenWritten.toFixed(1)}) stays strictly inside the 220 WU chord and never blankets target/player`);
    assert.ok(widthWritten > 3 && widthWritten <= 12,
      `flipWisp width (${widthWritten.toFixed(1)}) hugs the cable tightly instead of painting a 46-WU translucent sheet`);
    assert.ok(sys._tetherCable.anchorCore.scale.x < 10,
      `anchorCore scale (${sys._tetherCable.anchorCore.scale.x.toFixed(2)}) stays a crisp welding bite, not a giant disc`);
    assert.ok(sys._tetherCable.glow.material.uniforms.uOpacity.value < 0.65,
      'cable sheath opacity stays tight around the white-hot core');
  } finally {
    sys.destroy?.();
  }
});

test('COMBAT-READ-2 Item 2: tumbling ships lift above y=0, emit spin smear + sparks + 3D debris, flash on Wasp recovery, and settle cleanly', () => {
  // 2a: Presentation vertical loft in shipMicroMotion
  const tracker = createShipMicroMotionTracker();
  const hull = new THREE.Group();
  const mesh = new THREE.Group();
  mesh.add(hull);
  mesh.userData = { hull };
  const wasp = {
    id: 2,
    type: 'ship',
    alive: true,
    pos: { x: 40, z: 0 },
    vel: { x: 70, z: 15 },
    rot: 0,
    pitch: Math.PI * 0.5,
    bank: 0.25,
    angVel: 4.2,
    radius: 10,
    mass: 16,
    maxSpeed: 105,
    flags: { docked: false },
    presentation: {
      tumble: {
        mode: 'tumbling',
        recovering: false,
        visualSpinRate: 4.2,
        settlePhase: 0,
      },
    },
  };
  for (let i = 0; i < 15; i++) {
    tracker.updateCraftMicroMotion(wasp, mesh, 1.0 + i / 60, 1 / 60, { playerId: 1 });
  }
  const loftDuringFlip = hull.position.y;
  assert.ok(loftDuringFlip > 2.0 && loftDuringFlip <= 9.6,
    `tumbling hull lifts visibly above y=0 (${loftDuringFlip.toFixed(2)} WU)`);

  // Settles cleanly back to 0 when recovery completes
  wasp.presentation.tumble.mode = 'idle';
  wasp.presentation.tumble.recovering = false;
  wasp.pitch = 0;
  wasp.vel.x = 0; wasp.vel.z = 0;
  for (let i = 0; i < 60; i++) {
    tracker.updateCraftMicroMotion(wasp, mesh, 2.0 + i / 60, 1 / 60, { playerId: 1 });
  }
  assert.ok(Math.abs(hull.position.y) < 0.08,
    `hull loft settles cleanly back to flight plane (${hull.position.y.toFixed(3)} WU)`);

  // Reduced motion keeps hull.position.y at 0
  wasp.presentation.tumble.mode = 'tumbling';
  wasp.pitch = Math.PI * 0.5;
  tracker.updateCraftMicroMotion(wasp, mesh, 3.5, 1 / 60, { playerId: 1, motionReduce: true });
  assert.equal(hull.position.y, 0, 'reducedMotion suppresses tumble vertical loft');

  // 2b: VFX spin smear, centrifugal sparks, 3D spinning shards, Wasp recovery flash, and settle beat
  const enemy = {
    id: 5,
    type: 'ship',
    alive: true,
    pos: { x: 60, z: -20 },
    vel: { x: 85, z: 25 },
    rot: 0.4,
    pitch: 1.2,
    bank: 0.2,
    angVel: 4.6,
    radius: 8, // Wasp scale (hullScale < 1.2)
    maxSpeed: 105,
    flags: { docked: false },
  };
  const state = makeFlightState([enemy], {
    combat: {
      entities: {
        5: {
          statuses: {
            status_tumbling: {
              id: 'status_tumbling',
              attackerId: 1,
              data: { cause: 'collision', startedAt: 1.5, until: 4.5, spin: 4.6, flipSpin: 4.6, dirX: 1, dirZ: 0 },
            },
          },
        },
      },
      tumble: {},
    },
  });
  const bus = createBus();
  const sys = Object.create(vfx);
  sys.init({ state, bus, helpers: {} });
  let particles = 0;
  let sprites = 0;
  const origPart = sys._spawnParticle;
  const origSprite = sys._spawnSprite;
  sys._spawnParticle = function (...args) { particles++; return origPart.apply(this, args); };
  sys._spawnSprite = function (...args) { sprites++; return origSprite.apply(this, args); };
  try {
    updateShipPitchPresentation(state, 1 / 60, state.simTime);
    assert.equal(enemy.presentation.tumble.spinRibbon, 0, 'spinRibbon stays 0');
    assert.equal(enemy.presentation.tumble.hullBlur, 0, 'hullBlur stays 0');
    sys._updateTumbleBodyLanguageVfx(0.2);
    assert.ok(sys._leanEffects.liveCount('streak') >= 2,
      `tumbling ship emits motion wake + tangential spin smear/spark streak (got ${sys._leanEffects.liveCount('streak')})`);
    assert.ok(particles >= 2, `tumbling ship sheds centrifugal sparks off the spin (got ${particles})`);
    assert.ok(sys._arcadeStructural && sys._arcadeStructural.shards.live >= 1,
      'tumbling ship sheds lit 3D spinning metallic debris shards');

    // Recovery phase on Wasp (radius 8, hullScale < 1.2) now gets cold-gas nozzle flashes
    sprites = 0;
    enemy.presentation.tumble.mode = 'recover';
    enemy.presentation.tumble.recovering = true;
    enemy.presentation.tumble.rcsThrash = 0.85;
    enemy.presentation.tumble.pulseIntensity = 0.85;
    sys._updateTumbleBodyLanguageVfx(0.2);
    assert.ok(sprites >= 2, `Wasp-class recovery emits crisp opposing RCS flashes (got ${sprites})`);

    // Settle confirmation beat on massline:recovered
    sprites = 0;
    const streaksBefore = sys._leanEffects.liveCount('streak');
    sys._onTumbleRecovered({ victimId: enemy.id });
    assert.ok(sprites >= 1, 'massline:recovered emits stern relight flash');
    assert.ok(sys._leanEffects.liveCount('streak') > streaksBefore, 'massline:recovered emits aft drive relight streak');
  } finally {
    sys.destroy?.();
  }
});

test('COMBAT-READ-2 Item 3: ship kills emit localized flash, momentum-carrying breakup debris, and a Foundry deck scorch laid by the floor', () => {
  // 3a: Breakup 3D plates & shards carry killed ship velocity downrange
  const spawnedSolids = [];
  const mockFx = {
    spawnBlade: () => true,
    spawnArc: () => true,
    spawnPlate: (s) => { spawnedSolids.push({ kind: 'plate', vx: s.vx, vz: s.vz, drag: s.drag }); return true; },
    spawnShard: (s) => { spawnedSolids.push({ kind: 'shard', vx: s.vx, vz: s.vz, drag: s.drag }); return true; },
  };
  const spec = {};
  spawnImpactStructuralBeats({
    fx: mockFx,
    rec: {
      x: 0, y: 0.4, z: 0,
      nx: 0, ny: 0, nz: 1,
      axisSigned: false,
      severity: 0.88,
      materialId: 'armor',
      radiusWU: 14,
      vx: 140, vy: 0, vz: -30,
      hasVelocity: true,
      serial: 42,
      eventClass: 'breakup',
    },
    spec,
    lx: 0, ly: 0.4, lz: 0,
    priority: 0.9,
    reduced: false,
    forcedColors: false,
    hero: false,
  });
  assert.ok(spawnedSolids.length > 0, 'breakup spawned solid plates/shards');
  const avgVx = spawnedSolids.reduce((a, s) => a + s.vx, 0) / spawnedSolids.length;
  const avgVz = spawnedSolids.reduce((a, s) => a + s.vz, 0) / spawnedSolids.length;
  assert.ok(avgVx > 90, `breakup debris carries ship +X momentum (avgVx=${avgVx.toFixed(1)})`);
  assert.ok(avgVz < -15, `breakup debris carries ship -Z momentum (avgVz=${avgVz.toFixed(1)})`);

  // 3b: Localized elevated kill flash, momentum streaks, and the Foundry deck scorch. Since CX-182
  //     the deck is src/render/floorMarks.js's alone: the scorch is the floor's answer to the sim's
  //     own kill event, and the explosion presenter stamps nothing into HullScorchPool.
  const scene = new THREE.Scene();
  const rupture = new ExplosionRupture(scene);
  const scorches = new HullScorchPool(scene);
  const sprites = [];
  const streaks = [];
  const harness = Object.create(vfx);
  harness._explosionRupture = rupture;
  harness._spawnLocalXZ = { x: 0, z: 0 };
  harness._toLocalXZ = (x, z, out) => { out.x = x; out.z = z; return out; };
  harness._weaponPresenter = { scorches, distortion: null };
  harness.state = {
    settings: { video: {} },
    run: { arenaId: FOUNDRY_ARENA_ID },
  };
  harness.bus = createBus();
  harness._spawnSprite = (...args) => sprites.push(args);
  harness._spawnParticle = () => {};
  harness._spawnProjectileTrailStreak = (...args) => streaks.push(args);
  harness._flashLight = () => {};

  const killEntry = {
    sourceType: 'ship',
    cause: 'kinetic',
    serial: 77,
    classId: 'ordinary',
    x: 40,
    z: -15,
    radius: 12,
    dirX: 1,
    dirZ: 0,
    targetVelocityX: 120,
    targetVelocityZ: -40,
  };
  harness._emitExplosionPhase('ignition', killEntry);
  harness._emitExplosionPhase('rupture', killEntry);

  const flashes = sprites.filter((a) => a[0] === 0);
  assert.ok(flashes.length >= 2, 'ignition + rupture emit localized kill flashes');
  for (const fl of flashes) {
    assert.ok(fl[2] > 0.5, `kill flash renders above hull plane (y=${fl[2]})`);
    assert.ok(fl[5] <= 34 && fl[6] <= 34, `kill flash stays localized on the ship (${fl[5]}..${fl[6]} <= 34 WU)`);
  }
  assert.ok(streaks.length >= 5, `kill rupture emits momentum-carrying spark/shrapnel streaks (${streaks.length})`);
  assert.equal(scorches.live, 0, 'the explosion presenter stamps nothing into HullScorchPool: the deck has one owner (CX-182)');

  // The scorch the player sees is the floor's: laid the moment the sim reports the kill, at the
  // kill, as the ship's blast radius x 0.8, and cold (soot never glows). The floor listens to the
  // same bus from here on, so it hears the kill and none of the explosion's own events.
  const floorMarks = createFloorMarksSystem(scene);
  try {
    floorMarks.bindBus(harness.bus, makeFlightState([]));
    floorMarks.update(0, { active: true, lamps: [] });
    harness.bus.emit('entity:killed', { id: 9, type: 'ship', radius: 12, pos: { x: killEntry.x, z: killEntry.z } });
    let deckScorches = 0;
    for (let i = 0; i < floorMarks.ring.capacity; i++) {
      if (floorMarks.ring.active[i] === 0 || floorMarks.ring.kind[i] !== FLOOR_MARK_KIND.scorch) continue;
      deckScorches += 1;
      assert.ok(Math.abs(floorMarks.ring.worldX[i] - killEntry.x) < 1e-6 && Math.abs(floorMarks.ring.worldZ[i] - killEntry.z) < 1e-6,
        'the deck scorch lies where the ship died');
      assert.ok(Math.abs(floorMarks.ring.sizeX[i] * FLOOR_MARK_SCORCH_FILL - 12 * 1.55 * 0.8 * 2) < 1e-3,
        'a deck scorch spans the blast radius x 0.8 across');
      assert.equal(floorMarks.ring.heat0[i], 0, 'a deck scorch is soot from its first frame and never glows');
    }
    assert.equal(deckScorches, 1, 'a Foundry ship kill lays one scorch on the deck through floorMarks');
  } finally {
    floorMarks.dispose();
  }

  // 3c: Small ship _queueExplosion forwards velocity to PowerFx.bomb and spawns 3D momentum shards
  const bombCalls = [];
  const state = makeFlightState([]);
  const bus = createBus();
  const sys = Object.create(vfx);
  sys.init({ state, bus, helpers: {} });
  sys._ensurePowerFx = () => ({ bomb: (...args) => bombCalls.push(args) });
  try {
    sys._queueExplosion(
      { id: 9, type: 'ship', pos: { x: 10, z: 20 }, vel: { x: 110, z: -25 }, radius: 9, cause: 'kinetic' },
      'small',
    );
    assert.equal(bombCalls.length, 1);
    assert.deepEqual(bombCalls[0][4].velocity, { x: 110, z: -25 }, 'PowerFx.bomb receives killed ship velocity');
    assert.ok(sys._arcadeStructural.shards.live >= 4, 'small ship kill spawns compact lit 3D momentum shards');
  } finally {
    sys.destroy?.();
    rupture.dispose();
    scorches.dispose();
  }
});
