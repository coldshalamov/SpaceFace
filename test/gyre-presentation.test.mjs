import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { physics } from '../src/core/physics.js';
import { gyreSnare } from '../src/systems/gyreSnare.js';
import { GYRE_SNARE } from '../src/data/gyreSnare.js';
import { GyreSnarePresentation } from '../src/render/forceLanguage/gyreSnarePresentation.js';

function fixture() {
  const scene = new THREE.Scene();
  const view = new GyreSnarePresentation(scene, { toLocal: (x, z, out) => Object.assign(out, { x, z }) });
  const state = { simTime: 0, settings: {}, gyreSnare: {
    phase: 'beaming', nose: { x: 0, z: 0 }, maw: { x: 200, z: 0 }, endRadius: 86,
    corePos: { x: 204, z: 18 }, ballPos: { x: 204, z: 18 }, members: [], balls: [],
  } };
  const step = (frames = 1) => {
    for (let i = 0; i < frames; i++) { state.simTime += 1 / 60; view.update(1 / 60, state); }
  };
  return { scene, view, state, step };
}

test('Gyre pull streak and additive rim cover their join exactly once', () => {
  const { view } = fixture();
  try {
    const { attributes, index } = view._basinGlows[0].geometry;
    const triangle = new THREE.Triangle();
    const coverage = (x, z) => {
      const sample = new THREE.Vector3(x, 0, z);
      let count = 0;
      for (let i = 0; i < index.count; i += 3) {
        triangle.a.fromBufferAttribute(attributes.position, index.getX(i));
        triangle.b.fromBufferAttribute(attributes.position, index.getX(i + 1));
        triangle.c.fromBufferAttribute(attributes.position, index.getX(i + 2));
        if (triangle.containsPoint(sample)) count++;
      }
      return count;
    };
    for (const side of [-1, 1]) {
      assert.equal(coverage(0.8992, side * 0.004), 1, 'no gap near the streak axis');
      assert.equal(coverage(0.89865, side * 0.0215), 1, 'no double light at the flank');
      assert.equal(coverage(0.556, side * 0.083), 1, 'widest filtered tail stays inside the wedge');
    }
  } finally {
    view.dispose();
  }
});

test('Gyre keeps strain at the mouth when motion is disabled and sheds it on release', () => {
  const { view, state, step } = fixture();
  state.settings.video = { motionReduce: true };
  state.gyreSnare.phase = 'holding';
  state.gyreSnare.strain01 = 0.92;
  step(3);
  const uniforms = view._coneMat.uniforms;
  assert.equal(uniforms.uCalm.value, 0);
  assert.equal(uniforms.uStrain.value, 0.92);
  state.gyreSnare.phase = 'beaming';
  state.gyreSnare.strain01 = 0;
  step(25);
  assert.ok(uniforms.uStrain.value < 0.05);
  view.dispose();
});

test('empty Gyre intake stays open and its geometric parcels drain on release', () => {
  const { scene, view, state, step } = fixture();
  try {
    step(30);
    assert.equal(view._beam.visible, true);
    assert.equal(view._spiral.isMesh, true, 'nearby intake matter has a world-oriented surface');
    scene.traverse(object => assert.equal(!!object.isPoints || !!object.isSprite, false));
    const jaw = view._disc.geometry.attributes.position;
    for (let i = 0; i < jaw.count; i++) {
      assert.ok(Math.hypot(jaw.getX(i), jaw.getY(i)) > 0.4, 'the mouth keeps its center clear');
    }
    const clock = view._spiralMat.uniforms.uTime.value;
    step(12);
    assert.ok(view._spiralMat.uniforms.uTime.value > clock, 'empty space does not suspend intake transport');
    const frozen = view._spiralMat.uniforms.uTime.value;
    view.update(2, state);
    assert.equal(view._spiralMat.uniforms.uTime.value, frozen, 'display time cannot advance a paused effect');
    state.gyreSnare.phase = 'off';
    step();
    assert.ok(view._spiralMat.uniforms.uRelease.value >= 0, 'release cuts new parcel supply');
    step(60);
    assert.equal(view._beam.visible, false, 'all intake residue retires');
    const asleep = view.time;
    step(30);
    assert.equal(view.time, asleep, 'retired intake sleeps');
  } finally { view.dispose(); }
  assert.equal(scene.children.length, 0, 'disposal removes every owned scene attachment');
});

test('absorbed materials retain distinct opaque silhouettes through the bowling launch', () => {
  const { view, state, step } = fixture();
  try {
    const mirror = state.gyreSnare;
    Object.assign(mirror, { phase: 'holding', coreId: 1, clumpRadius: 22, clumpMass: 400, maxClumpMass: 1600,
      members: ['rock', 'metal', 'crystal', 'volatile'].map((material, i) => ({
        type: 'asteroid', typeId: `ast_${material}`, material, mass: 30, radius: 4,
        nx: Math.cos(i * Math.PI / 2), nz: Math.sin(i * Math.PI / 2),
      })) });
    const savedMirror = structuredClone(mirror);
    step(30);
    assert.deepEqual(mirror, savedMirror, 'drawing never rewrites the authoritative payload ledger');
    const lumps = view._lumps.filter(l => l.used);
    assert.equal(view.payloadLight.active, true, 'the shared light pool receives the real payload anchor');
    assert.ok(view.payloadLight.y > mirror.clumpRadius, 'local light sits outside the solid payload');
    const lightPeak = view.payloadLight.intensity;
    state.settings = { video: { flashReduce: true } };
    step();
    assert.ok(view.payloadLight.intensity < lightPeak, 'payload lighting respects flash reduction');
    state.settings = {};
    assert.equal(lumps.length, 4);
    assert.equal(new Set(lumps.map(l => l.mesh.material.color.getHex())).size, 4);
    assert.equal(new Set(lumps.map(l => l.mesh.geometry.type)).size, 4);
    for (const lump of lumps) {
      assert.equal(lump.mesh.material.transparent, false);
      assert.equal(lump.mesh.material.opacity, 1);
      assert.ok(lump.mesh.position.y > 0, 'even the first meal seats on the camera-visible shoulder');
    }
    const payloadCenter = new THREE.Raycaster(new THREE.Vector3(0, 3, 0), new THREE.Vector3(0, -1, 0));
    const straps = new THREE.Mesh(view._veil.geometry, view._veilMat);
    assert.equal(payloadCenter.intersectObject(straps).length, 0, 'retention cues leave the payload center uncovered');
    const geometries = lumps.map(l => l.mesh.geometry);
    Object.assign(mirror, { phase: 'launching', launchedId: 1, launchDir: { x: 1, z: 0 },
      launchWindup01: 1, launchBurst01: 0.2, thrownTick: 40, ballClumpRadius: 22,
      ballVx: 400, ballVz: 0, ballTtl01: 1, ballTtlLeftS: 8 });
    step(4);
    assert.deepEqual(view._lumps.filter(l => l.used).map(l => l.mesh.geometry), geometries);
    assert.ok(view._bursts.some(b => b.t < 1), 'launch creates a bounded release beat');
    Object.assign(mirror, { phase: 'off', coreId: null, launchedId: null, corePos: null, ballPos: null });
    step();
    assert.equal(view.payloadLight.active, false, 'released/dead payload gives its pooled light back immediately');
  } finally { view.dispose(); }
});

test('reduced motion and flash keep Gyre intake information without ongoing transport', () => {
  const { view, state, step } = fixture();
  try {
    state.settings = { video: { motionReduce: true, flashReduce: true } };
    step(30);
    const clock = view._spiralMat.uniforms.uTime.value;
    step(30);
    assert.equal(view._spiralMat.uniforms.uTime.value, clock);
    assert.equal(view._discMat.uniforms.uCalm.value, 0);
    assert.equal(view._beam.visible, true);
    assert.ok(view._spiralMat.uniforms.uFade.value > 0 && view._spiralMat.uniforms.uFade.value <= 0.55);
  } finally { view.dispose(); }
});

test('overlapping Gyre throws keep separate tangents and retire only the removed life on ID reuse', async () => {
  const sim = createSimulation({ seed: 4343, bus: createBus(), systems: [gyreSnare, physics] });
  const { state } = sim;
  state.mode = 'flight';
  state.input.actions = {};
  state.settings.video = { motionReduce: true };
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 12, collides: true, hull: 200, hullMax: 200, cap: 100, capMax: 100,
    physicsBody: { radius: 12, mass: 28, inertiaY: 88, dynamic: true, ccd: true },
    data: { combatProfileId: 'combat_profile_standard_ship', derived: { cap: 100 } } });
  state.playerId = player.id;
  const rock = z => sim.spawn({ type: 'asteroid', team: 9, collides: true, radius: 5,
    pos: { x: player.pos.x + GYRE_SNARE.mawDist, z: player.pos.z + z },
    vel: { x: 0, z: 0 }, hull: 200, hullMax: 200,
    physicsBody: { radius: 5, mass: 8, inertiaY: 40, dynamic: true, material: 'debris' }, data: {} });
  const owner = sim.registry.get('physics');
  const view = new GyreSnarePresentation(new THREE.Scene(), {
    toLocal: (x, z, out) => Object.assign(out, { x, z }),
  });
  const track = id => view._tracks.slots.find(t => t.id === id);
  const step = () => { sim.step(); view.update(SIM_DT, state); };
  function snag(body) {
    state.input.actions.gyreSnare = true;
    for (let i = 0; i < 30 && state.gyreSnare?.phase !== 'holding'; i++) step();
    assert.equal(state.gyreSnare.coreId, body.id);
    assert.equal(track(body.id).life, body.occupantGeneration);
    assert.equal(track(body.id).n, 1, 'new life starts without an inherited chord');
    for (let i = 0; i < 12; i++) step();
    assert.ok(track(body.id).n > 1);
  }
  function release(body) {
    const seq = state.gyreSnare.thrownTick;
    const held = track(body.id);
    state.input.actions.gyreSnare = false;
    for (let i = 0; i < 30 && state.gyreSnare.thrownTick === seq; i++) step();
    assert.ok(state.gyreSnare.thrownTick > seq);
    step(); // the physics owner has consumed the first impulse
    const m = state.gyreSnare;
    assert.equal(m.launchedId, body.id);
    assert.equal(view._jaw.exitId, body.id);
    assert.equal(view._jaw.life, body.occupantGeneration);
    assert.equal(track(body.id), held);
    const speed = Math.hypot(m.ballVx, m.ballVz);
    assert.ok(speed > 0);
    assert.ok(Math.abs(view._jaw.ux * m.ballVx + view._jaw.uz * m.ballVz - speed) < 1e-5);
    for (let i = 0; i < 12; i++) step();
    assert.equal(state.gyreSnare.phase, 'off');
  }
  try {
    assert.equal(await owner.prepareBackend(state), true);
    const first = rock(-5);
    snag(first);
    release(first);
    const old = track(first.id);
    const second = rock(5);
    snag(second);
    const x = old.x[0];
    release(second);
    const secondary = state.gyreSnare.balls.find(b => b.id === first.id);
    assert.equal(secondary.occupantGeneration, first.occupantGeneration);
    assert.equal(track(first.id), old);
    assert.notEqual(old.x[0], x);
    assert.equal(old.x[0], secondary.x);
    const survivor = track(second.id);
    assert.ok(old.n > 2 && survivor.n > 2);
    assert.notEqual(old.x, survivor.x);
    const lastX = survivor.x[0];
    const id = first.id, life = first.occupantGeneration;
    sim.helpers.removeEntity(id, { immediate: true });
    step();
    assert.equal(track(id), undefined);
    assert.equal(track(second.id), survivor);
    assert.notEqual(survivor.x[0], lastX);
    assert.ok(survivor.n > 2);
    const heir = rock(0);
    assert.equal(heir.id, id);
    assert.notEqual(heir.occupantGeneration, life);
    snag(heir);
    assert.equal(track(second.id), survivor);
  } finally {
    view.dispose();
    owner._disableSg02DynamicAuthority();
  }
});
