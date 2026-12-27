import assert from 'node:assert/strict';
import test from 'node:test';
import { createPickupMotionTracker } from './helpers/pickupMotionHarness.mjs';
import { autoPickupHoming, pickupAttractionLift } from '../src/render/pickupMotionPresentation.js';
import { drawLootWake } from '../src/render/vfx/lootWake.js';

function createMockPickupMesh() {
  const gem = {
    rotation: { x: 0, y: 0, z: 0 },
    position: { x: 0, y: 0, z: 0 },
    scale: {
      setScalar(s) { this.val = s; },
      val: 1,
    },
  };
  return {
    userData: { gem },
    children: [gem],
  };
}

test('a scoop follows both displayed heights once, reaching the pilot by the collection boundary', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const pilot = { id: 9, type: 'ship', radius: 12, pos: { x: 0, y: 40, z: 0 }, prevPos: { x: 0, y: 0, z: 0 } };
  const ore = { id: 10, type: 'pickup', radius: 2.2, data: { kind: 'ore' },
    pos: { x: 40, y: -20, z: 0 }, prevPos: { x: 20, y: -8, z: 0 } };
  const state = { render: { frameRecord: { fallbackAlpha: 0.25 } } };
  tracker.updatePickupMotion(ore, mesh, 1, 0.016, pilot, { reducedMotion: true, reducedFlash: true }, state);
  assert.equal(mesh.userData.gem.position.y, 21, 'displayed XZ gap 25, ore at -11, pilot at +10');
  assert.equal(pickupAttractionLift(ore, pilot, 1, 28.2, 12, 0), -12);
  assert.equal(pickupAttractionLift(ore, pilot, 1, 80, -12, 32), 0);
  assert.equal(pickupAttractionLift(ore, pilot, 1, (80 + 28.2) / 2, 12, -20), -16);
  assert.equal(ore.pos.y, -20);
});

test('physical goods stay whole above the pilot, combat chips wait for their dispersal beat', () => {
  const tracker = createPickupMotionTracker();
  const pilot = { pos: { x: 0, y: -60, z: 0 } };
  const offer = { id: 11, type: 'pickup', pos: { x: 0, y: 20, z: 0 }, radius: 2.2 };
  for (const data of [{ claimedCargo: true }, { kind: 'cargo' }, { requiresLine: true }, { swarmRepair: true },
    { freightCustodyPod: {} }, { pickupEmbargoUntil: 2 }, { kind: 'power_charge' }, { npcMiningSource: {} },
    { combatLoot: true, homeAt: 2 }]) {
    const entity = { ...offer, data };
    const mesh = createMockPickupMesh();
    assert.equal(autoPickupHoming(entity, 1), false);
    tracker.updatePickupMotion(entity, mesh, 1, 0.5, pilot, { reducedMotion: true, reducedFlash: true });
    assert.equal(mesh.userData.gem.position.y, 0);
    assert.equal(mesh.userData.gem.scale.val, 1);
  }
  const chip = { ...offer, data: { combatLoot: true, homeAt: 2 } };
  assert.equal(autoPickupHoming(chip, 2), true);
  assert.equal(pickupAttractionLift(chip, pilot, 2, 0), -80);
});

test('the held pickup and wake stay at the rope end until release or target replacement', () => {
  const tracker = createPickupMotionTracker(), mesh = createMockPickupMesh();
  const pilot = { pos: { x: 0, y: 36, z: 0 }, radius: 12 };
  const ore = { id: 17, occupantGeneration: 4, alive: true, type: 'pickup', radius: 2.2,
    pos: { x: 8, y: -10, z: 0 }, vel: { x: 50, z: 0 }, data: {} };
  const line = { targetId: 17, targetGeneration: 4, active: true };
  const state = { player: { tether: line }, render: { combatLine: { managed: true, tether: null } } };
  const sprites = [];
  const fx = { state, _burst: .5, _spawnSprite(...args) { sprites.push(args); } };
  const sample = (held) => {
    const lift = held ? 0 : 46;
    assert.equal(pickupAttractionLift(ore, pilot, 3, 8, -10, 36, state), lift);
    tracker.updatePickupMotion(ore, mesh, 3, .25, pilot, { reducedMotion: true, reducedFlash: true }, state);
    assert.equal(mesh.userData.gem.position.y, lift);
    if (held) assert.equal(mesh.userData.gem.scale.val, 1);
    sprites.length = 0;
    assert.equal(drawLootWake(fx, ore, pilot, pilot.pos, 3, .016, 400, 1, () => '#ff8800'), true);
    assert.equal(sprites.length, 2);
    assert.equal(sprites[0][2], -10 + lift + 1.2);
    assert.equal(sprites[0][9], held ? '#ff8800' : '#ffffff');
  };
  sample(false);
  state.render.combatLine.tether = line;
  sample(true);
  ore.occupantGeneration++;
  sample(false);
  state.render.combatLine.managed = false;
  state.player.tether = { active: true, targetId: 17 };
  sample(true);
  state.player.tether.active = false;
  sample(false);
});

test('pickup motion: 3D multi-axis tumble and vertical levitation bobbing', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const pickup = { id: 501, pos: { x: 1000, z: 1000 } };

  // Frame 1
  tracker.updatePickupMotion(pickup, mesh, 1.0, 0.016, null);
  const rot1X = mesh.userData.gem.rotation.x;
  const rot1Y = mesh.userData.gem.rotation.y;
  const pos1Y = mesh.userData.gem.position.y;

  // Frame 2
  tracker.updatePickupMotion(pickup, mesh, 1.05, 0.05, null);
  const rot2X = mesh.userData.gem.rotation.x;
  const rot2Y = mesh.userData.gem.rotation.y;
  const pos2Y = mesh.userData.gem.position.y;

  assert.notEqual(rot1X, rot2X, 'tumbles around X');
  assert.notEqual(rot1Y, rot2Y, 'tumbles around Y');
  assert.notEqual(pos1Y, pos2Y, 'bobs vertically in zero-G');
});

test('pickup motion: magnetic attractor suction accelerates tumble and creates spiral vortex', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const player = { pos: { x: 100, z: 100 } };
  const pickupFar = { id: 502, pos: { x: 900, z: 900 } };
  const pickupNear = { id: 503, pos: { x: 150, z: 150 } }; // distance ~70.7 WU

  // Far pickup: normal tumble
  tracker.updatePickupMotion(pickupFar, mesh, 1.0, 0.016, player);
  assert.equal(mesh.userData.gem.position.x, 0, 'no vortex when far');

  // Near pickup: magnetic suction vortex activated
  const meshNear = createMockPickupMesh();
  tracker.updatePickupMotion(pickupNear, meshNear, 1.0, 0.016, player);
  assert.ok(meshNear.userData.gem.position.x !== 0 || meshNear.userData.gem.position.z !== 0, 'spiral vortex offset applied');
});

test('pickup motion: final scoop compression scales down into cargo bay', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const player = { pos: { x: 0, z: 0 } };
  const pickupScooped = { id: 504, pos: { x: 5, z: 5 } }; // distance ~7.07 WU

  for (let i = 0; i < 20; i++) {
    tracker.updatePickupMotion(pickupScooped, mesh, 2.0 + i * 0.016, 0.016, player);
  }

  assert.ok(mesh.userData.gem.scale.val < 0.6, `compresses into intake scoop: ${mesh.userData.gem.scale.val}`);
});

test('pickup motion: reduced motion keeps stable non-spinning presentation', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const pickup = { id: 505, pos: { x: 100, z: 100 } };

  tracker.updatePickupMotion(pickup, mesh, 3.0, 0.016, null, { motionReduce: true });
  const rot1 = mesh.userData.gem.rotation.x;

  tracker.updatePickupMotion(pickup, mesh, 3.5, 0.5, null, { motionReduce: true });
  const rot2 = mesh.userData.gem.rotation.x;

  assert.equal(rot1, rot2, 'rotations frozen under motionReduce');
  assert.equal(mesh.userData.gem.position.y, 0, 'vertical bobbing suppressed under motionReduce');
});

// The collectible beacon ring: the take/collide disambiguator. A rock, wreck or tow crate
// answers no light this way — the halo must precess, flash on the transponder beat, compose
// with the drop's own scale, and calm down under reduced motion.
function createMockHalo(baseScale) {
  return {
    rotation: { x: 0, y: 0, z: 0 },
    scale: { setScalar(s) { this.val = s; }, val: 0 },
    material: { opacity: 0 },
    userData: { baseScale },
  };
}

test('renderer reduced-motion setting controls pickup motion and overrides the legacy alias', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  mesh.userData.pickupHalo = createMockHalo(1);
  const pickup = { id: 506, pos: { x: 50, z: 50 } };
  const player = { pos: { x: 0, z: 0 } };
  const update = (time, options) => tracker.updatePickupMotion(pickup, mesh, time, 0.05, player, options);
  update(3, { reducedMotion: false });
  const movingPitch = mesh.userData.gem.rotation.x;
  update(3.05, { reducedMotion: true, motionReduce: false });
  const calmPitch = mesh.userData.gem.rotation.x;
  const calmHalo = mesh.userData.pickupHalo.rotation.x;
  assert.equal(calmPitch, movingPitch);
  assert.deepEqual(mesh.userData.gem.position, { x: 0, y: 0, z: 0 });
  update(3.10, { reducedMotion: true });
  assert.equal(mesh.userData.gem.rotation.x, calmPitch);
  assert.equal(mesh.userData.pickupHalo.rotation.x, calmHalo);
  update(3.15, { reducedMotion: false, motionReduce: true });
  assert.notEqual(mesh.userData.gem.rotation.x, calmPitch);
  // CX-093: no drawn rims or rings on pickups; legacy pickupHalo stays hidden/unposed.
  assert.equal(mesh.userData.pickupHalo.visible, false);
  assert.equal(mesh.userData.pickupHalo.material.opacity, 0);
  assert.ok(mesh.userData.gem.position.x !== 0 || mesh.userData.gem.position.z !== 0);
});

test('CX-093 pickup halo: tracker suppresses any legacy ring/halo so 0 rims/rings draw on pickups', () => {
  const tracker = createPickupMotionTracker();
  const halo = createMockHalo(2.2);
  halo.visible = true;
  halo.material.opacity = 0.8;
  const mesh = createMockPickupMesh();
  mesh.userData.pickupHalo = halo;
  const pickup = { id: 506, pos: { x: 500, z: 500 } };

  tracker.updatePickupMotion(pickup, mesh, 1.0, 0.016, null);
  assert.equal(halo.visible, false, 'legacy halo ring is hidden');
  assert.equal(halo.material.opacity, 0, 'legacy halo opacity stays zero');
});

test('pickup halo: meshes without a ring keep the old pose path', () => {
  const tracker = createPickupMotionTracker();
  const mesh = createMockPickupMesh();
  const pickup = { id: 508, pos: { x: 300, z: 300 } };
  assert.doesNotThrow(() => tracker.updatePickupMotion(pickup, mesh, 1.0, 0.016, null));
});
