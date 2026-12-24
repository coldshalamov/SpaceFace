import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { updateShipPitchPresentation } from '../src/render/shipPitchPresentation.js';
import { spawnImpactStructuralBeats } from '../src/render/combat/causalStructuralBurst.js';
import { createInstancedSpriteBuckets } from '../src/render/combat/instancedSpritePool.js';
import { createFloorMarksSystem, FLOOR_MARK_KIND, FLOOR_MARK_SCORCH_FILL } from '../src/render/floorMarks.js';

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

test('COMBAT-READ-2 Item 1: a bowed Line has no straight plasma strand between its fittings', () => {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12 };
  const target = { id: 2, type: 'asteroid', alive: true, pos: { x: 220, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 60 };
  const state = makeFlightState([player, target], {
    player: {
      tether: {
        active: true,
        sourceId: 1,
        targetId: 2,
        phase: 'slack',
        load: 0,
        strain: 0,
        reeling: true,
        reelStrength: 0.7,
        restLength: 240,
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
    { fire: stubTex, smoke: stubTex, ring: stubTex, spark: stubTex, wisp: stubTex, motion: stubTex },
  );
  try {
    const cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 2000);
    cam.position.set(110, 144, 83);
    cam.lookAt(110, 0, 0);
    cam.updateMatrixWorld(true);
    state.render.camera = cam;
    sys._updateTetherCable(1 / 60);
    sys._integrateSprites(1 / 60);

    assert.ok(sys._tetherCable.mesh.visible && sys._tetherCable.curveFrame.slackBow !== 0);
    assert.equal(sys._spriteBatches.flip.wisp.mesh.count, 0, 'only the curved ribbon spans the latch');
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
    // A hull vents on the first beat of its tumble and throws hot filings half a turn later, so fly it
    // through a whole turn instead of asking for everything on one frame.
    for (let i = 0; i < 90; i++) {
      state.simTime += 1 / 60;
      enemy.pos.x += enemy.vel.x / 60; enemy.pos.z += enemy.vel.z / 60;
      updateShipPitchPresentation(state, 1 / 60, state.simTime);
      sys._updateTumbleBodyLanguageVfx(1 / 60);
    }
    assert.equal(enemy.presentation.tumble.spinRibbon, 0, 'spinRibbon stays 0');
    assert.equal(enemy.presentation.tumble.hullBlur, 0, 'hullBlur stays 0');
    assert.ok(sprites >= 1, `a tumbling ship vents as it turns (got ${sprites})`);
    assert.ok(particles >= 3, `a tumbling ship sheds sparks off the spin (got ${particles})`);

    // Recovery phase on Wasp (radius 8, hullScale < 1.2) now gets cold-gas nozzle flashes
    sprites = 0;
    enemy.presentation.tumble.mode = 'recover';
    enemy.presentation.tumble.recovering = true;
    enemy.presentation.tumble.rcsThrash = 0.85;
    enemy.presentation.tumble.pulseIntensity = 0.85;
    enemy.presentation.tumble.pulseIndex = 0;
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

  // 3b: The kill the sim reports, through the live listener: the hull is held for a beat, then flashes at
  //     the breach and comes apart in lit shards that carry its speed.
  const ship = { id: 9, type: 'ship', alive: true, pos: { x: 40, z: -15 }, vel: { x: 120, z: -40 }, rot: 0, radius: 12, mass: 16, data: {} };
  const state = makeFlightState([ship]);
  const scene = state.render.scene;
  const bus = createBus();
  const sys = Object.create(vfx);
  sys.init({ state, bus, helpers: {} });
  const flashes = [];
  const spawn = sys._spawnSprite;
  sys._spawnSprite = function (...args) { if (args[0] === 0) flashes.push(args); return spawn.apply(this, args); };
  const floorMarks = createFloorMarksSystem(scene);
  try {
    floorMarks.bindBus(bus, makeFlightState([]));
    floorMarks.update(0, { active: true, lamps: [] });
    bus.emit('entity:killed', { id: 9, killerId: 1, type: 'ship', victimClass: 'ship', radius: 12, mass: 16, pos: { x: 40, z: -15 },
      presentation: { cause: 'gun', position: { x: 40, z: -15 }, direction: { x: 1, z: 0 }, targetVelocity: { x: 120, z: -40 } } });
    ship.alive = false;
    for (let i = 0; i < 20; i++) { state.tick = (state.tick || 0) + 1; state.simTime += 1 / 60; sys.update(1 / 60); }
    assert.equal(flashes.length, 1, 'one kill, one flash');
    const [, x, , z, life, size0, size1, , , , vx] = flashes[0];
    assert.ok(Math.hypot(x - 40, z + 15) < 12, 'the flash is on the ship that broke');
    assert.ok(life <= 0.12 && size0 < size1 && size1 >= 6 && size1 <= 18, `brief, and about the size of the hull (${size1})`);
    assert.ok(vx > 60, 'it goes the way the ship was going');
    assert.ok(sys._arcadeStructural.shards.live >= 4, 'and the hull comes apart in lit shards');
    // The scorch is the floor's: laid the moment the sim reports the kill, at the kill, as the ship's
    // blast radius x 0.8, and cold (soot never glows).
    let deckScorches = 0;
    for (let i = 0; i < floorMarks.ring.capacity; i++) {
      if (floorMarks.ring.active[i] === 0 || floorMarks.ring.kind[i] !== FLOOR_MARK_KIND.scorch) continue;
      deckScorches += 1;
      assert.ok(Math.abs(floorMarks.ring.worldX[i] - 40) < 1e-6 && Math.abs(floorMarks.ring.worldZ[i] + 15) < 1e-6,
        'the deck scorch lies where the ship died');
      assert.ok(Math.abs(floorMarks.ring.sizeX[i] * FLOOR_MARK_SCORCH_FILL - 12 * 1.55 * 0.8 * 2) < 1e-3,
        'a deck scorch spans the blast radius x 0.8 across');
      assert.equal(floorMarks.ring.heat0[i], 0, 'a deck scorch is soot from its first frame and never glows');
    }
    assert.equal(deckScorches, 1, 'a Foundry ship kill lays one scorch on the deck through floorMarks');
  } finally {
    floorMarks.dispose();
    sys.destroy?.();
  }
});
