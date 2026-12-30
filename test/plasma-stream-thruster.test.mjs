import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  smoothstep,
  BOOST_EXHAUST,
  PLAYER_PLASMA_STREAM_RECIPE,
} from '../src/render/thruster/recipes/plasmaStreamRecipe.js';
import { createPathSampler } from '../src/render/thruster/systems/pathSampler.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { entityPhaseOffset } from '../src/render/thruster/systems/continuousPlume.js';
import {
  PlasmaRibbonPlume,
  JET_LENGTH_WU,
  RIBBON_ACROSS,
} from '../src/render/thruster/ribbon/plasmaRibbons.js';
import { DriveForge } from '../src/render/thruster/ribbon/driveForge.js';
import {
  ContrailTrail,
  STRAND_COUNT,
  TRAIL_SECONDS,
  MIN_STEP_WU,
} from '../src/render/thruster/ribbon/contrailTrail.js';
import {
  IDLE_FLOOR,
  BOOST_GROW_S,
  RATES,
  SPEED_SHARE,
  createDriveEnvelope,
  integrateDriveEnvelope,
  resolveDriveTarget,
  resolvePlumeShape,
  sampleDashFlare,
} from '../src/render/thruster/ribbon/driveEnvelope.js';

const THRUST = { drive: 1, throttle: 1, boost: 0, speed: 160, speedDrive: 0.6 };
const BURN = { drive: 1, emitFloor: 0.08, boost: 0, dash: 0 };
const COLD = { drive: 0, emitFloor: 0.08, boost: 0, dash: 0 };

function runFrames(stream, sockets, drive, frames, owner, stepX = 2.0) {
  for (let i = 0; i < frames; i++) {
    if (sockets) sockets[0].x = i * stepX;
    stream.update(1 / 60, sockets, drive, { reducedMotion: false }, owner);
  }
}

function close(a, b, eps = 1e-4) {
  return Math.abs(a - b) <= eps;
}

test('the live plasma and all four wakes share one recoverable fissure atlas, private to the pilot', () => {
  const stream = new PlasmaStreamSystem(THREE);
  const atlas = stream._ribbons.material.uniforms.uFissures.value;
  assert.ok(atlas.isDataTexture && atlas.generateMipmaps);
  assert.equal(atlas.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(atlas.wrapS, THREE.RepeatWrapping);
  assert.equal(atlas.image.data.byteLength, 384 * 96 * 4);
  assert.equal(stream._trails.length, 4);
  for (const trail of stream._trails) assert.equal(trail.material.uniforms.uFissures.value.id, atlas.id);
  assert.equal(stream.contextLossResources().filter(resource => resource === atlas).length, 1);
  let disposed = 0;
  atlas.addEventListener('dispose', () => disposed++);
  stream.reset();
  assert.equal(disposed, 0);
  stream.dispose();
  assert.equal(disposed, 1, 'each wake only borrows the texture');

  const other = new PlasmaRibbonPlume(THREE);
  assert.equal(other.material.uniforms.uFissures, undefined);
  assert.doesNotMatch(other.material.fragmentShader, /uFissures/);
  other.dispose();
});

test('opening warmup leaves no floating exhaust collar beside the parked bell', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 1, radius: 14 };
  const ports = [{ x: 0, y: 0, z: 0, ax: 0, az: 1 }];
  const warm = { drive: 1, throttle: 1, speed: 0.45, speedDrive: 0.45, boost: 0.4 };
  for (let i = 0; i < 8; i++) {
    ports[0].x -= 0.75;
    stream.update(1 / 60, ports, warm, null, owner);
  }
  assert.equal(stream._forge.mesh.position.x, -6);
  assert.equal(stream._forge.mesh.count, 1);
  stream.reset();
  ports[0].x = 0;
  stream.presentIdleBells({ entity: owner, plume: { poses: ports, count: 1 } });
  assert.equal(stream.group.visible, true);
  assert.equal(stream._throat.count, 1);
  assert.equal(stream._throat.position.x, 0);
  assert.equal(stream._forge.mesh.visible, false);
  assert.equal(stream._forge.mesh.count, 0);
  for (let i = 0; i < 8; i++) stream.update(1 / 60, ports, THRUST, null, owner);
  assert.equal(stream._forge.mesh.count, 1);
  assert.equal(stream._forge.mesh.position.x, 0);
});

test('translating a fitted drive moves its anchors without uploading unchanged local bell poses', t => {
  const stream = new PlasmaStreamSystem(THREE);
  const parent = new THREE.Group();
  stream.attach(parent);
  t.after(() => stream.dispose());
  const owner = { id: 1, radius: 14 };
  const ports = [-2, 2].map(z => ({ x: 0, y: 0, z, ax: 1, az: 0 }));
  for (let i = 0; i < 8; i++) stream.update(1 / 60, ports, THRUST, null, owner);
  const bells = [stream._throat, stream._forge.mesh];
  const versions = () => bells.map(m => m.instanceMatrix.version);
  const initial = versions();
  parent.position.set(20, 3, 0);
  parent.rotation.y = Math.PI / 2;
  for (const port of ports) port.x += 4;
  stream.update(1 / 60, ports, { ...THRUST, boost: 1 }, null, owner);
  parent.updateMatrixWorld(true);
  assert.deepEqual(versions(), initial);
  for (const mesh of bells) {
    assert.equal(mesh.count, 2);
    const position = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
    assert.ok(position.distanceTo(new THREE.Vector3(18, 3, -4)) < 1e-6);
  }
  stream.update(1 / 60, ports.slice(0, 1), THRUST, null, owner);
  assert.deepEqual(versions(), initial, 'hiding the second bell needs no pose change');
  ports[1].az = 0.5;
  ports[1].z += 1;
  stream.update(1 / 60, ports, THRUST, null, owner);
  for (const [i, mesh] of bells.entries()) {
    assert.equal(mesh.count, 2);
    assert.equal(mesh.instanceMatrix.version, initial[i] + 1);
    assert.equal(mesh.instanceMatrix.array[16 + 14], 5, 'the returning bell uses its new local seat');
  }
});

test('a slow wall slide retracts the burn without drawing a new sideways rod', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 1, radius: 14 };
  const ports = [{ x: 0, y: 0, z: 0, ax: 1, az: 0 }];
  runFrames(stream, ports, THRUST, 40, owner);
  assert.ok(stream._contrail.liveSampleCount() > 2);
  for (const speed of [8, 48]) {
    const input = { drive: 0, throttle: 0, speed };
    for (let i = 0; i < 72; i++) {
      ports[0].z += speed / 60;
      stream.update(1 / 60, ports, input, null, owner);
    }
    assert.equal(stream._contrail.mesh.visible, speed === 48);
    assert.equal(stream._ribbons.mesh.visible, false);
    assert.ok(stream._contrail.samplePositions().every(p => p.drive === 0));
  }
});

test('a fitted burn splits at its own bells and swaps signatures without new draws or geometry', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 10, hull: 100, hullMax: 100, radius: 16 };
  const bells = [-3, 3].map(z => ({ x: 0, y: 0, z, ax: 1, az: 0, bellRadiusWU: 1 }));
  const { mesh, material, geometry } = stream._ribbons;
  const { uPressure, uPressureColor } = material.uniforms;
  const sample = (engine, boost, reducedMotion = false) => {
    for (let i = 0; i < 36; i++) {
      for (const bell of bells) bell.x += 2;
      stream.update(1 / 60, bells, { ...THRUST, boost }, { reducedMotion }, owner, i / 60, engine);
    }
    assert.equal(mesh.count, 2);
    assert.equal(mesh.geometry, geometry);
    assert.equal(mesh.material, material);
    return uPressure.value.x;
  };
  assert.equal(sample('engine_ion_small', 0), 0);
  const signatures = new Set();
  for (const id of Object.keys(BOOST_EXHAUST)) {
    assert.ok(sample(id, 1) > 0.97, id);
    const { spread, twist, cells, edge } = BOOST_EXHAUST[id];
    assert.deepEqual(uPressure.value.toArray().slice(1), [spread, twist, cells]);
    assert.equal(uPressureColor.value.getHexString(), edge.slice(1));
    signatures.add([spread, twist, cells].join('/'));
  }
  assert.equal(signatures.size, Object.keys(BOOST_EXHAUST).length);
  assert.ok(sample('engine_vector', 1, true) < 0.7);
  assert.ok(sample('engine_vector', 0) < 0.02, 'releasing Shift leaves a normal live jet');
});

test('a fitted bell keeps its stator and local burn mark across idle, boost, disable and repair', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 9, data: { defId: 'ship_kestrel' }, hull: 23, hullMax: 100, radius: 14 };
  const ports = [{ x: 0, y: 0, z: 0, ax: 1, az: 0, bellRadiusWU: 1.2 }];
  const row = { entity: owner, plume: { poses: ports, count: 1 } };
  const u = stream._throat.material.uniforms;
  stream.presentIdleBells(row);
  assert.equal(u.uStator.value.x, 4);
  assert.deepEqual(u.uBellLoss.value.toArray(), [2 / 3, 0]);
  runFrames(stream, ports, { ...THRUST, boost: 1 }, 16, owner);
  assert.deepEqual(u.uBellLoss.value.toArray(), [2 / 3, 0]);
  stream.reset();
  row.drive = { driveSubsystem: { destroyed: true } };
  stream.presentIdleBells(row);
  assert.equal(u.uBellLoss.value.y, 1);
  row.drive.driveSubsystem = null;
  owner.hull = 100;
  owner.data.defId = 'ship_wasp';
  stream.presentIdleBells(row);
  assert.equal(u.uStator.value.x, 3);
  assert.deepEqual(u.uBellLoss.value.toArray(), [0, 0]);
});

test('discharge channels stay seated on canted engine axes through a camera switch, boost and release', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 'fitted', radius: 14 };
  const camera = new THREE.PerspectiveCamera();
  stream.setCamera(camera);
  const bells = [-1, 1].map(side => ({ x: 15, y: 2, z: side * 2.25, ax: 1, ay: 0.1, az: side * 0.17 }));
  const check = (cameraY, input) => {
    camera.position.set(-24, cameraY, 12);
    camera.lookAt(0, 0, 0);
    for (let frame = 0; frame < 10; frame++) {
      for (const bell of bells) bell.x += 2;
      stream.update(1 / 60, bells, input, null, owner, 0, 'engine_industrial');
    }
    const plate = stream._throat;
    assert.equal(plate.count, bells.length);
    for (const [i, bell] of bells.entries()) {
      const pose = new THREE.Matrix4();
      plate.getMatrixAt(i, pose);
      const center = new THREE.Vector3().setFromMatrixPosition(pose).add(plate.position);
      assert.ok(center.distanceTo(bell) < 1e-5, 'instance origin is the socket');
      const aft = new THREE.Vector3(-bell.ax, -bell.ay, -bell.az).normalize();
      assert.ok(new THREE.Vector3(0, 0, 1).transformDirection(pose).dot(aft) > 0.99999);
      assert.ok(close(pose.getMaxScaleOnAxis(), stream.recipe.throat.radiusWU), 'the hardware never inflates');
      if (input.drive) {
        const seam = stream._trails[i].material.uniforms.uSeamColor.value;
        assert.ok(seam.r > seam.b, 'the fitted amber drive hands amber light to its own trail');
      }
    }
  };
  check(5, THRUST);
  check(150, { ...THRUST, boost: 1 });
  check(30, { ...COLD, speed: 60 });
});

test('a destroyed drive misses beats even at full hull, while reduced flash keeps a steady damaged glow', () => {
  const owner = { id: 71, hull: 100, hullMax: 100 };
  const crest = (2.5 * Math.PI - entityPhaseOffset(owner.id) * 6.283) / 13;
  function sample(time, reducedFlash, destroyed) {
    const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
    stream.attach(new THREE.Scene());
    try {
      const sockets = [{ x: 0, y: 0, z: 3, ax: 1, ay: 0, az: 0 }];
      runFrames(stream, sockets, THRUST, 12, owner);
      stream.update(1 / 60, sockets, THRUST, { reducedFlash }, owner, time, null, { destroyed });
      return stream._plumeShape.radiance;
    } finally {
      stream.dispose();
    }
  }
  const trough = crest + Math.PI / 13;
  assert.ok(sample(crest, false, true) < sample(trough, false, true));
  assert.ok(sample(trough, false, true) < sample(trough, false, false));
  assert.ok(close(sample(crest, true, true), sample(trough, true, true)));
});

test('rebasing the live plasma stream preserves retained contrail fold phases', () => {
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(new THREE.Scene());
  const sockets = [{ x: 0, y: 0, z: 3, ax: 1, ay: 0, az: 0 }];
  runFrames(stream, sockets, THRUST, 12, { id: 'rebase-phase' });
  const trail = stream._trails[0];
  const values = () => {
    const phase = trail.material.uniforms.uPatternPhase.value;
    return trail.samplePositions().map((p) => [
      Math.sin(p.x * 0.037 + p.y * 0.021 + p.z * 0.053 + phase.x),
      Math.sin(p.x * 0.061 + p.y * 0.033 + p.z * 0.047 + phase.y),
    ]);
  };
  assert.match(trail.material.vertexShader, /uPatternPhase\.x/);
  assert.match(trail.material.vertexShader, /uPatternPhase\.y/);
  const before = values();
  assert.ok(before.length > 1);
  for (const [dx, dz] of [[-1024, 512], [256, -2048], [768, 1536]]) {
    stream.reproject(dx, dz);
    const after = values();
    assert.equal(after.length, before.length);
    for (let i = 0; i < before.length; i++) {
      assert.ok(close(after[i][0], before[i][0]) && close(after[i][1], before[i][1]),
        `sample ${i} changed fold phase after rebase`);
    }
  }
  stream.dispose();
});

test('smoothstep is monotonic on unit interval', () => {
  let prev = -1;
  for (let i = 0; i <= 20; i++) {
    const v = smoothstep(0, 1, i / 20);
    assert.ok(v >= prev - 1e-9);
    prev = v;
  }
});

test('path sampler retains equal-spacing history', () => {
  const sampler = createPathSampler(20);
  const owner = { id: 1 };
  for (let i = 0; i < 40; i++) {
    sampler.follow(i * 2.0, 0, 0, 1 / 60, owner, 2.0, 200, 1 / 30);
  }
  const xs = new Float32Array(20);
  const zs = new Float32Array(20);
  const ss = new Float32Array(20);
  const n = sampler.sampleInto(xs, zs, ss, 20);
  assert.ok(n >= 4, `expected history samples, got ${n}`);
  assert.equal(ss[0], 0, 'live head age is 0');
  assert.ok(ss[n - 1] >= 0.9, 'oldest sample near age 1');
});

test('the exhaust is swept ribbon sheets, not points, sprites or a density field', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  assert.ok(stream.group);

  let points = 0;
  let sprites = 0;
  stream.group.traverse((o) => {
    if (o.isPoints) points += 1;
    if (o.isSprite) sprites += 1;
  });
  assert.equal(points, 0, 'point-sprite beads are banned (B4)');
  assert.equal(sprites, 0, 'sprite cards are banned (B2)');

  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  runFrames(stream, sockets, THRUST, 60, { id: 'player' });

  const info = stream.inspect();
  assert.equal(info.medium, 'ribbon-sheets');
  assert.equal(info.construction, 'swept-ribbon-sheets');
  assert.equal(info.ribbon.grazing, true, 'grazing-angle brightening is mandatory');
  assert.equal(info.ribbon.visible, true, 'the jet draws under thrust');
  assert.ok(info.active, 'stream should be active under thrust');
  stream.dispose();
});

test('the live plume and immutable history are separate objects', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  runFrames(stream, sockets, THRUST, 60, { id: 'split' });

  const info = stream.inspect();
  assert.equal(info.ribbon.element, 'plume');
  assert.equal(info.contrail.element, 'contrail');
  assert.notEqual(info.ribbon.construction, info.contrail.construction);
  assert.equal(info.contrail.construction, 'immutable-worldline-sheets');
  assert.equal(info.contrail.retention, 'time-only');
  assert.equal(info.contrail.sampleCenters, 'immutable-world-space');
  assert.equal(info.contrail.advectsAft, false);
  stream.dispose();
});

test('sheets are wide enough to carry a crease, not one-normal wire strips', () => {
  assert.ok(RIBBON_ACROSS >= 3, `sheets need interior vertices, got ${RIBBON_ACROSS}`);

  const plume = new PlasmaRibbonPlume(THREE, {});
  const sides = plume.geometry.attributes.aSide.array;
  const unique = new Set(Array.from(sides.slice(0, RIBBON_ACROSS)));
  assert.equal(unique.size, RIBBON_ACROSS, 'each vertex across the sheet has a distinct offset');
  assert.ok(Math.min(...unique) < -0.9 && Math.max(...unique) > 0.9);
  assert.ok(plume.material.uniforms.uCurve.value > 0, 'cross-section is curled, not flat');
  plume.dispose();
});

test('flat pilot torches keep both edges and a centred spine at both detail levels', t => {
  const jet = new PlasmaRibbonPlume(THREE, { pilot: true, maxNozzles: 4 });
  t.after(() => jet.dispose());
  const { geometry, stations, ribbons } = jet;
  assert.equal(geometry.attributes.position.count, 3 * stations * ribbons);
  assert.equal(geometry.drawRange.count, 12 * (stations - 1) * ribbons);
  assert.ok(geometry.index.count > geometry.drawRange.count);
  for (const v of geometry.index.array) assert.ok(v < geometry.attributes.position.count);
  assert.deepEqual(Array.from(geometry.attributes.aSide.array.slice(0, 3)), [-1, 0, 1]);
});

test('small overhead jets reuse the fitted sheet vertices and restore full folds on a frozen camera cut', t => {
  const plume = new PlasmaRibbonPlume(THREE, { maxNozzles: 4 });
  t.after(() => plume.dispose());
  const bells = [-2, 2].map(z => ({ x: 0, y: 0, z, aftX: -1, aftY: 0, aftZ: 0 }));
  const shape = { drive: 0.4, jetLength: 10, centerData: new Float32Array(plume.stations * 4),
    centerCount: plume.stations / bells.length, perBellSpine: true };
  plume.update(0.1, bells[0], shape, bells, bells.length);
  const { geometry, mesh } = plume;
  const index = geometry.index;
  const poses = mesh.instanceMatrix.array.slice();
  const renderer = { getCurrentViewport: v => v.set(0, 0, 1280, 720) };
  const camera = new THREE.PerspectiveCamera(50, 16 / 9);
  function submit(height, back = 0) {
    camera.position.set(-back, height, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    mesh.onBeforeRender(renderer, null, camera);
    return geometry.drawRange.count / 3 * mesh.count;
  }
  const full = submit(20, 60);
  assert.equal(full, bells.length * plume.ribbons * (plume.across - 1) * (plume.stations - 1) * 2);
  const compact = submit(200);
  assert.ok(compact > 0 && compact <= full / 4, 'tiny jets keep all sheets at a fraction of the triangles');
  const { start, count } = geometry.drawRange;
  const { aSide, aStation, aRibbon } = geometry.attributes;
  const ends = new Set();
  for (const v of index.array.subarray(start, start + count)) {
    if (aSide.getX(v) === 0) ends.add(aRibbon.getX(v) * plume.stations + aStation.getX(v));
  }
  for (let r = 0; r < plume.ribbons; r++) {
    assert.ok(ends.has(r * plume.stations) && ends.has((r + 1) * plume.stations - 1),
      'each crease runs from the original bell to its own full-length tip');
  }
  assert.equal(submit(100), compact, 'minor zoom breathing does not toggle detail');
  assert.equal(submit(60), full, 'close overhead framing restores the profile');
  assert.equal(submit(200), compact);
  assert.equal(submit(20, 200), full, 'down the nozzle is always full resolution');
  assert.deepEqual(mesh.instanceMatrix.array, poses);
  assert.equal(plume.material.uniforms.uCenters.value, shape.centerData);
  assert.equal(plume.material.uniforms.uTime.value, 0.1);
  for (const mode of ['boost', 'dash']) {
    plume.update(0, bells[0], { ...shape, [mode]: 1 }, bells, bells.length);
    assert.equal(submit(200), full, mode);
  }
  assert.equal(geometry.index, index);
  assert.equal(index.version, 0, 'no index upload on a camera or power change');
});

test('the jet is nozzle-local and about two hull lengths, never a dragged tail', () => {
  const plume = new PlasmaRibbonPlume(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0, aftX: -1, aftZ: 0 };
  for (let i = 0; i < 600; i++) {
    nozzle.x += 3;
    plume.update(1 / 60, nozzle, { drive: 1, boost: 0, dash: 0, jetLength: JET_LENGTH_WU });
  }
  const info = plume.inspect();
  assert.ok(info.jetLength <= 8 * 3, `jet must stay short, got ${info.jetLength} WU`);
  assert.equal(info.animated, 'travelling-wave');
  plume.dispose();
});

test('gas flows through the live jet: its form is not a still image', () => {
  const plume = new PlasmaRibbonPlume(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0, aftX: -1, aftZ: 0 };
  const env = { drive: 1, boost: 0, dash: 0, jetLength: JET_LENGTH_WU };

  plume.update(1 / 60, nozzle, env);
  const t0 = plume.material.uniforms.uTime.value;
  const f0 = plume.material.uniforms.uFlicker.value;
  for (let i = 0; i < 30; i++) plume.update(1 / 60, nozzle, env);
  const t1 = plume.material.uniforms.uTime.value;

  assert.ok(t1 > t0, 'the live jet advances in time');
  assert.ok(plume.material.uniforms.uFlowRate.value > 0);
  assert.ok(plume.material.uniforms.uAxialFreq.value > 0);
  assert.notEqual(plume.material.uniforms.uFlicker.value, f0);
  plume.dispose();
});

test('throttle moves live-jet length and never its opacity', () => {
  const base = { jetLength: 17, throatRadius: 1.32, spread: 2.6, radiance: 0.85, opacity: 0.055 };
  const idle = resolvePlumeShape({ spool: IDLE_FLOOR, boost: 0, dash: 0 }, base, {});
  const half = resolvePlumeShape({ spool: 0.5, boost: 0, dash: 0 }, base, {});
  const full = resolvePlumeShape({ spool: 1, boost: 0, dash: 0 }, base, {});

  assert.ok(idle.jetLength < half.jetLength && half.jetLength < full.jetLength);
  assert.ok(idle.jetLength > 0);
  assert.ok(idle.jetLength < full.jetLength * 0.25);
  assert.equal(idle.opacity, full.opacity, 'opacity must not be an animation channel');
});

test('every contrail center sample is an exact position the emitting nozzle occupied', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0 };
  const visited = [];

  let rot = 0;
  for (let i = 0; i < 90; i++) {
    rot += (1 / 60) * 1.2;
    nozzle.x += Math.cos(rot) * 2.0;
    nozzle.z += Math.sin(rot) * 2.0;
    visited.push({ x: nozzle.x, y: nozzle.y, z: nozzle.z });
    trail.update(1 / 60, nozzle, BURN);
  }

  const samples = trail.samplePositions();
  assert.ok(samples.length >= 8, `expected path history, got ${samples.length}`);
  for (const s of samples) {
    let best = Infinity;
    for (const v of visited) {
      best = Math.min(best, Math.hypot(s.x - v.x, s.y - v.y, s.z - v.z));
    }
    assert.ok(best < 1e-3, `contrail center is off the flown path by ${best} WU`);
  }
  assert.ok(trail.inspect().spanWU > 20, 'the recorded history has real extent');
  trail.dispose();
});

test('the contrail retains a volume of curved overlapping energy sheets', () => {
  const trail = new ContrailTrail(THREE, {});
  const u = trail.material.uniforms;

  assert.ok(TRAIL_SECONDS >= 1.0 && TRAIL_SECONDS <= 1.4);
  assert.equal(trail.strands, STRAND_COUNT);
  assert.ok(trail.strands > 1, 'multiple folded sheets occupy the wake volume');
  assert.ok(trail.across >= 3, 'sheets need a curved cross-section for grazing');
  assert.ok(u.uRadiance.value >= 1.0);
  assert.ok(u.uRadiusHead.value >= 1.2);
  assert.ok(u.uWidthHead.value >= 1.2);
  assert.ok(u.uRadiusTail.value > u.uRadiusHead.value, 'the static volume has radial depth');
  assert.ok(u.uOpacity.value >= 0.02, `contrail must be readable, opacity ${u.uOpacity.value}`);
  trail.dispose();
});

test('distance and speed cannot trim young history', () => {
  const near = new ContrailTrail(THREE, {});
  const far = new ContrailTrail(THREE, {});
  const a = { x: 0, y: 0, z: 0 };
  const b = { x: 0, y: 0, z: 0 };

  for (let i = 0; i < 40; i++) {
    a.x += 0.5;
    b.x += 4;
    near.update(1 / 60, a, BURN);
    far.update(1 / 60, b, BURN);
  }

  assert.equal(far.liveSampleCount(), near.liveSampleCount(), 'lifetime, not speed, owns retention');
  assert.ok(far.inspect().visibleSpanWU > 140, 'there is no hidden 104 WU distance guillotine');
  assert.equal(far.inspect().distanceTrim, false);
  far.dispose();
  near.dispose();
});

test('a parked ship thrusting lays down no spatial trail', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 5, y: 0, z: -3 };
  for (let i = 0; i < 600; i++) trail.update(1 / 60, nozzle, BURN);

  const info = trail.inspect();
  assert.ok(info.liveSamples < 2, `holding station must not accumulate a path, got ${info.liveSamples}`);
  assert.equal(info.visible, false);
  assert.ok(info.spanWU < 1e-6);
  trail.dispose();
});

test('sub-step jitter never rewrites or densely resamples the newest fact', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0 };
  const creep = MIN_STEP_WU * 0.1;
  for (let i = 0; i < 300; i++) {
    nozzle.x += creep;
    trail.update(1 / 60, nozzle, BURN);
  }
  const samples = trail.samplePositions();
  assert.ok(samples.length < 60, `distance-spaced sampling, got ${samples.length} samples`);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(Math.abs(samples[i - 1].x - samples[i].x) >= MIN_STEP_WU - 1e-4);
  }
  trail.dispose();
});

test('cutting thrust leaves every young sample fixed in space; age alone removes it', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0 };

  for (let i = 0; i < 30; i++) {
    nozzle.x += 2;
    nozzle.z = Math.sin(i * 0.15) * 4;
    trail.update(1 / 60, nozzle, BURN);
  }
  const before = trail.samplePositions().map((s) => ({ ...s }));
  assert.ok(before.length > 20);

  for (let i = 0; i < 12; i++) {
    nozzle.x += 8;
    nozzle.z -= 5;
    trail.update(1 / 60, nozzle, COLD);
  }

  const after = trail.samplePositions();
  assert.equal(after.length, before.length, 'no young sample may be reeled or distance-trimmed');
  for (let i = 0; i < before.length; i++) {
    assert.ok(close(after[i].x, before[i].x), `sample ${i} moved in x`);
    assert.ok(close(after[i].y, before[i].y), `sample ${i} moved in y`);
    assert.ok(close(after[i].z, before[i].z), `sample ${i} moved in z`);
    assert.ok(close(after[i].age, before[i].age + 0.2, 2e-4), `sample ${i} did not age normally`);
  }
  assert.ok(
    Math.hypot(nozzle.x - after[0].x, nozzle.y - after[0].y, nozzle.z - after[0].z) > 20,
    'the old history must remain behind instead of welding itself to the current nozzle',
  );

  for (let i = 0; i < Math.ceil(TRAIL_SECONDS * 60) + 4; i++) {
    trail.update(1 / 60, nozzle, COLD);
  }
  assert.equal(trail.liveSampleCount(), 0, 'all samples eventually expire on their own clocks');
  assert.equal(trail.mesh.visible, false);
  trail.dispose();
});

test('the history and forge have no pulse clock, travelling bands or live-nozzle override', () => {
  const trail = new ContrailTrail(THREE, {});
  const forge = new DriveForge(THREE, {});
  const uniforms = trail.material.uniforms;
  const bannedUniforms = [
    'uTime',
    'uRingHz',
    'uRingGain',
    'uLiveNozzlePos',
    'uIsEmitting',
    'uHeadArc',
    'uSpanWU',
    'uDissolveWU',
  ];
  for (const name of bannedUniforms) {
    assert.equal(name in uniforms, false, `${name} reintroduces non-history authority`);
  }
  assert.doesNotMatch(trail.material.vertexShader, /\buTime\b|uRing|vBirth/);
  assert.doesNotMatch(trail.material.fragmentShader, /\buTime\b|uRing|vBirth|fract\s*\(/);

  const nozzle = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 30; i++) {
    nozzle.x += 2;
    trail.update(1 / 60, nozzle, BURN);
    assert.equal(trail.bandFlash(1), 1, 'forge compatibility gain must be perfectly steady');
  }
  assert.equal(trail.inspect().temporalModulation, false);
  assert.equal('uFlash' in forge.material.uniforms, false, 'the forge must be steady');
  assert.doesNotMatch(forge.material.fragmentShader, /uFlash|pulse|fract\s*\(/i);
  assert.equal(forge.inspect().temporalModulation, false);
  forge.dispose();
  trail.dispose();
});

test('emission gaps and teleports start disconnected segments without deleting history', () => {
  const trail = new ContrailTrail(THREE, {});
  const nozzle = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 8; i++) {
    nozzle.x += 2;
    trail.update(1 / 60, nozzle, BURN);
  }
  const originalCount = trail.liveSampleCount();
  const originalSegment = trail.samplePositions()[0].segment;

  for (let i = 0; i < 4; i++) {
    nozzle.x += 2;
    trail.update(1 / 60, nozzle, COLD);
  }
  trail.update(1 / 60, nozzle, BURN);
  let samples = trail.samplePositions();
  assert.equal(samples.length, originalCount + 1);
  assert.notEqual(samples[0].segment, originalSegment, 'restart begins a disconnected burn segment');

  const beforeTeleport = samples.length;
  nozzle.x += 1000;
  trail.update(1 / 60, nozzle, BURN);
  samples = trail.samplePositions();
  assert.equal(samples.length, beforeTeleport + 1, 'teleport does not erase young history');
  assert.notEqual(samples[0].segment, samples[1].segment, 'teleport begins a disconnected segment');
  trail.dispose();
});

test('a full history buffer skips births instead of evicting young facts', () => {
  const trail = new ContrailTrail(THREE, { samples: 4, trailSeconds: 10 });
  const nozzle = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < 20; i++) {
    nozzle.x += 1;
    trail.update(1 / 60, nozzle, BURN);
  }
  const samples = trail.samplePositions();
  assert.equal(samples.length, 4);
  assert.ok(trail.inspect().capacitySkips > 0);
  assert.ok(samples.every((s) => s.age < 1), 'capacity pressure cannot masquerade as expiry');
  trail.dispose();
});

test('cutting thrust puts the live jet out while recorded light fades in place', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  const sockets = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
  const owner = { id: 'cutoff' };
  runFrames(stream, sockets, THRUST, 60, owner, 1.5);
  assert.ok(stream.inspect().contrail.liveSamples > 8, 'trail accumulated under thrust');

  const cutoff = { drive: 0, throttle: 0, boost: 0, speed: 0, speedDrive: 0 };
  for (let i = 0; i < 300; i++) {
    stream.update(1 / 60, sockets, cutoff, { reducedMotion: false }, owner);
  }
  const info = stream.inspect();
  assert.equal(info.contrail.liveSamples, 0, 'all recorded light ages out');
  assert.equal(info.ribbon.visible, false, 'a cold drive draws no live jet');
  assert.equal(info.active, false);
  stream.dispose();
});

test('plasma stream reuses one fallback identity without sockets or owner', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  const fallback = stream._fallbackNozzle;

  for (let i = 0; i < 40; i++) {
    fallback.x = i * 0.75;
    stream.update(1 / 60, null, { ...THRUST, speed: 0 }, { reducedMotion: false });
  }

  const info = stream.inspect();
  assert.strictEqual(stream._fallbackNozzle, fallback);
  assert.strictEqual(stream._owner, fallback);
  assert.equal(info.ribbon.visible, true);
  assert.ok(info.path.historyCount > 8);
  stream.dispose();
});

test('full throttle grows the plume inside 120 ms and zero throttle goes dark inside a quarter second', () => {
  const env = createDriveEnvelope();
  const input = { throttle: 1, speedNorm: 0, boosting: false, dashFired: false, alive: true };
  const dt = 1 / 120;
  let tTo90 = 0;
  const full = resolveDriveTarget(1, 0);
  for (let i = 0; i < 600; i++) {
    integrateDriveEnvelope(env, input, dt);
    if (env.spool >= full * 0.9) {
      tTo90 = (i + 1) * dt;
      break;
    }
  }
  assert.ok(tTo90 > 0 && tTo90 <= 0.12, `reached 90% at ${tTo90.toFixed(3)}s`);
  input.throttle = 0;
  let tDark = 0;
  for (let i = 0; i < 600; i++) {
    integrateDriveEnvelope(env, input, dt);
    if (env.spool <= 0.02) {
      tDark = (i + 1) * dt;
      break;
    }
  }
  assert.ok(tDark > 0 && tDark <= 0.25, `went dark at ${tDark.toFixed(3)}s`);
  assert.ok(RATES.spoolFallTau > RATES.spoolRiseTau);
});

test('zero throttle is dark and speed contributes only while the throttle is open', () => {
  assert.equal(resolveDriveTarget(0, 0), 0);
  assert.equal(resolveDriveTarget(0, 1), 0, 'coasting does not keep the plume lit');

  const parked = resolveDriveTarget(1, 0);
  const hauling = resolveDriveTarget(1, 1);
  assert.ok(hauling > parked);
  const share = (hauling - parked) / (1 - IDLE_FLOOR);
  assert.ok(Math.abs(share - SPEED_SHARE) < 0.02);
  assert.ok(hauling <= 1.0001);
});

test('ordinary helm yaw keeps the live jet and its history on the yawing nozzle', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  const sock = { x: -14, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
  const owner = { id: 'player', angVel: 2.4 };
  const aftR = 14;

  for (const sign of [1, -1]) {
    stream.reset();
    owner.angVel = 2.4 * sign;
    for (let i = 0; i < 90; i++) {
      const rot = sign * i * (2.4 / 60);
      sock.x = -aftR * Math.cos(rot);
      sock.z = -aftR * Math.sin(rot);
      sock.ax = Math.cos(rot);
      sock.az = Math.sin(rot);
      stream.update(1 / 60, [sock], THRUST, { reducedMotion: false }, owner);

      const jet = stream.inspect().ribbon;
      assert.ok(close(jet.nozzleX, sock.x), `live jet x left the bell at frame ${i} (turn ${sign})`);
      assert.ok(close(jet.nozzleZ, sock.z), `live jet z left the bell at frame ${i} (turn ${sign})`);

      const samples = stream._contrail.samplePositions();
      for (let s = 0; s < samples.length; s++) {
        const r = Math.hypot(samples[s].x, samples[s].z);
        assert.ok(
          Math.abs(r - aftR) < 0.35,
          `helm yaw shoved history off the bell: sample ${s} radius ${r.toFixed(2)} (turn ${sign})`,
        );
      }
    }
  }
  stream.dispose();
});

test('dash is a one-shot supernova with a long cooling tail', () => {
  assert.equal(sampleDashFlare(-1), 0);
  assert.ok(Math.abs(sampleDashFlare(0.05) - 1 / 3) < 1e-9, 'it grows over the push');
  assert.equal(sampleDashFlare(BOOST_GROW_S), 1);
  assert.equal(sampleDashFlare(0.25), 1);
  const mid = sampleDashFlare(0.45);
  const late = sampleDashFlare(0.7);
  assert.ok(mid > late && late > 0);
  assert.equal(sampleDashFlare(1.2), 0);

  const env = createDriveEnvelope();
  const input = { throttle: 1, speedNorm: 0, boosting: false, dashFired: true, alive: true };
  integrateDriveEnvelope(env, input, 1 / 60);
  assert.ok(env.dash > 0);
  input.dashFired = false;
  for (let i = 0; i < 200; i++) integrateDriveEnvelope(env, input, 1 / 60);
  assert.equal(env.dash, 0);
});

test('a boost grows at the bells over the push and cools slower, at any frame rate', () => {
  for (const fps of [30, 60, 144]) {
    const env = createDriveEnvelope();
    const input = { throttle: 1, speedNorm: 0, boosting: true, dashFired: false, alive: true };
    const seen = [];
    for (let i = 0; i < Math.ceil(BOOST_GROW_S * fps); i++) seen.push(integrateDriveEnvelope(env, input, 1 / fps).boost);
    assert.equal(seen.at(-1), 1, `${fps} fps: full by the end of the push`);
    assert.ok(seen[0] <= 1 / fps / BOOST_GROW_S + 1e-9, `${fps} fps: no flash on the first frame`);
    input.boosting = false;
    for (let i = 0; i < Math.floor(BOOST_GROW_S * fps); i++) integrateDriveEnvelope(env, input, 1 / fps);
    assert.ok(env.boost > 0.15, `${fps} fps: still cooling after as long again`);
  }
  // The overpressure flare peaks with it, whatever the frame rate.
  for (const fps of [30, 60, 144]) {
    const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
    stream.attach(new THREE.Scene());
    const sock = [{ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }];
    for (let i = 0; i < fps; i++) stream.update(1 / fps, sock, THRUST, null, { id: 'b' });
    const flare = [];
    for (let i = 0; i < fps * 0.6; i++) {
      stream.update(1 / fps, sock, { ...THRUST, boost: 1 }, null, { id: 'b' });
      flare.push(stream.inspect().ignition);
    }
    const peak = Math.max(...flare), at = (flare.indexOf(peak) + 1) / fps;
    assert.ok(peak > 0.85 && peak <= 1, `${fps} fps: peak ${peak}`);
    assert.ok(Math.abs(at - BOOST_GROW_S) < 0.04, `${fps} fps: peaks at ${at} s`);
    assert.equal(flare.at(-1), 0, 'and settles');
    stream.dispose();
  }
});

test('a tumbling drive still sputters between a third and full flare', () => {
  const env = createDriveEnvelope();
  const input = { throttle: 1, speedNorm: 0, boosting: false, dashFired: false, alive: true };
  const flare = (stutter) => { input.stutter = stutter; return integrateDriveEnvelope(env, input, 1 / 60).dash; };
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(flare(1) - 1) < 1e-9);
    assert.ok(Math.abs(flare(1 / 3) - 1 / 3) < 1e-9);
  }
  const cooling = flare(0);
  assert.ok(cooling < 1 / 3 && cooling > 0.2, 'then it cools instead of cutting out');
});

test('the live jet flows back through a turn and re-straightens onto the bell', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  const sock = { x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 };
  const owner = { id: 'lag-integration' };
  const rate = 2.0;
  // Turn for a second while firing: the spine must bend (memory of the old heading).
  for (let i = 0; i < 60; i++) {
    const rot = i * (rate / 60);
    sock.ax = -Math.cos(rot); // ax is opposite exhaust
    sock.az = -Math.sin(rot);
    stream.update(1 / 60, [sock], THRUST, { reducedMotion: false }, owner);
  }
  let info = stream.inspect();
  assert.equal(info.ribbon.lagged, true, 'the plasma stream binds its lag spine');
  assert.ok(info.lag.history.samples > 30, 'heading history is being recorded');
  assert.ok(info.lag.tipBendRad > 0.25,
    `a 2 rad/s sustained turn must bend the jet, got ${info.lag.tipBendRad}`);

  // Hold the new heading: memory ages out and the jet re-straightens onto the bell.
  for (let i = 0; i < 120; i++) {
    stream.update(1 / 60, [sock], THRUST, { reducedMotion: false }, owner);
  }
  info = stream.inspect();
  assert.ok(info.lag.tipBendRad < 0.05,
    `aged-out memory must re-straighten the jet, got ${info.lag.tipBendRad}`);
  stream.dispose();
});

test('the lag spine is opt-in: a plume without a bound spine renders the analytic straight jet', () => {
  const scene = new THREE.Scene();
  const plume = new PlasmaRibbonPlume(THREE, {});
  plume.attach(scene);
  plume.update(1 / 60, { x: 0, y: 0, z: 0, aftX: -1, aftZ: 0 }, {
    drive: 1, spool: 1, jetLength: 17, throatRadius: 1.32,
  });
  assert.equal(plume.material.uniforms.uUseLag.value, 0, 'no centerTex, no lag');
  assert.equal(plume.inspect().lagged, false);
  plume.dispose();
});

test('the lit bell owes its hull light to the plasma stream, not to a dead fleet record', () => {
  const scene = new THREE.Scene();
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(scene);
  assert.equal(stream.eventLightSource(), null, 'cold drive, no light source');
  const sock = { x: 3, y: 0, z: -2, ax: 1, ay: 0, az: 0 };
  runFrames(stream, [sock], THRUST, 30, { id: 'player' });
  const src = stream.eventLightSource();
  assert.ok(src, 'a firing drive publishes its light source');
  assert.ok(close(src.x, sock.x) && close(src.z, sock.z), 'light rides the live nozzle');
  assert.ok(src.drive > 0.5, 'light carries the smoothed envelope, not raw input');
  stream.reset();
  assert.equal(stream.eventLightSource(), null, 'reset kills the light');
  stream.dispose();
});

test('each hot jet follows its own flown arc, coasts faintly and retracts along that arc', t => {
  const stream = new PlasmaStreamSystem(THREE, PLAYER_PLASMA_STREAM_RECIPE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 'twin', radius: 9 };
  const bells = [18, 24].map(() => ({ x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 }));
  let angle = 0;
  function fly(step, drive, profile = 'engine_ion_small') {
    angle += step;
    bells.forEach((bell, i) => {
      const r = 18 + 6 * i;
      bell.x = r * Math.cos(angle);
      bell.z = r * Math.sin(angle);
    });
    stream.update(1 / 60, bells, drive, {}, owner, angle, profile);
  }
  for (let i = 0; i < 90; i++) fly(0.14, THRUST);
  const u = stream._ribbons.material.uniforms;
  const count = u.uCenterCount.value;
  assert.equal(u.uUseLag.value, 2);
  for (let i = 0; i < 2; i++) {
    const info = stream._trails[i].inspect();
    assert.ok(info.pathLengthWU <= info.maxVisibleSpanWU + 3.5, 'no old loop beyond the boundary row');
    for (let j = 0; j < count; j++) {
      const k = (i * count + j) * 4;
      const radius = Math.hypot(u.uCenters.value[k], u.uCenters.value[k + 2]);
      assert.ok(close(radius, 18 + i * 6, 0.08), 'jet stations follow the nozzle turn despite fixed hull aim');
    }
  }
  const trail = stream._contrail;
  const initial = trail.liveSampleCount();
  for (let i = 0; i < 10; i++) fly(0, COLD);
  assert.ok(trail.liveSampleCount() < initial && trail.liveSampleCount() > 1);
  for (let i = 0; i < 16; i++) fly(0, COLD);
  assert.equal(trail.mesh.visible, false);
  for (let i = 0; i < 70; i++) fly(0.02, { ...COLD, speed: 22 }, 'engine_industrial');
  assert.equal(stream._ribbons.mesh.visible, false);
  assert.ok(trail.mesh.visible && trail.samplePositions().every(p => p.drive === 0));
  const tint = trail.material.uniforms.uMidColor.value;
  assert.ok(tint.r > tint.b && tint.equals(stream._trails[1].material.uniforms.uMidColor.value));
});
