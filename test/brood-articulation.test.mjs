import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { FLIGHT_CAPABILITY_PROFILES, flightProgramFactory } from '../src/render/programTable.js';
import { LIGHT_SKIN, LIGHT_SKIN_NAMES } from '../src/data/lightSkins.js';
import { createCaptureRenderer } from '../scripts/engine/flight-programs.mjs';
import { vertexSlots } from './helpers/glsl-samplers.mjs';
import { drawRows, lightBody } from './helpers/lightRows.mjs';

const { BufferGeometry, Scene, ShaderLib } = THREE;
const skin = LIGHT_SKIN['brood:charger'];
const charger = (phase = 1, gen = 0) => lightBody({
  slot: 2, x: 3, z: 4, skin, phase, pattern: 1, warn: .6, tx: 60, tz: 4, reach: 10,
}).with(1, gen);

test('armour winds up, sweeps back and follows its occupant across packed rows', t => {
  const swarm = createLightSwarm(new Scene());
  t.after(() => swarm.dispose());
  const rows = [lightBody({ slot: 0, skin }), charger()];
  const original = structuredClone(rows);
  const frame = (list, time, epoch = 1) => drawRows(swarm, list, time, { epoch }, false);
  frame(rows, 1);
  assert.deepEqual(rows, original);
  const batch = swarm.batches.bodies[skin], lane = swarm.batches.marks.lane;
  const pose = batch.mesh.geometry.attributes.platePose;
  assert.equal(batch.mesh.count, 2);
  const open = pose.getX(1);
  const lifted = batch.mesh.instanceMatrix.array[16 + 13];
  assert.ok(Math.abs(lifted - .6) > .01 && Math.abs(lifted - .6) <= .35);
  assert.ok(open > .5 && lane.count === 2, 'outline and filling amber lane');
  const held = pose.version;
  frame(rows, 1);
  assert.equal(pose.version, held);
  frame([charger()], 1);
  assert.equal(pose.getX(0), open);
  assert.equal(batch.mesh.instanceMatrix.array[13], lifted, 'the bob stays with its slot');
  frame([charger(2)], 1.1);
  assert.ok(pose.getX(0) < -.95 && lane.count === 1, 'the remaining dash path stays visible');
  assert.equal(batch.mesh.instanceMatrix.array[12], 3);
  assert.equal(batch.mesh.instanceMatrix.array[14], 4);
  frame([charger(3)], 1.25);
  assert.ok(pose.getX(0) > -.5 && lane.count === 0);
  frame([charger(4, 1)], 1.25);
  assert.equal(pose.getX(0), Math.fround(-.62), 'the next occupant starts in its own pose');
  frame([charger(1, 1)], 1.25, 2);
  assert.equal(pose.getX(0), open, 'reloading at the same tick cannot inherit plate motion');
});

test('lit Brood poses fit sixteen vertex inputs and both reconstruct the moved facets', t => {
  const swarm = createLightSwarm(new Scene());
  t.after(() => swarm.dispose());
  drawRows(swarm, [charger()], 1);
  const { mesh } = swarm.batches.bodies[skin], g = mesh.geometry;
  // The production flight program also binds one UV, colour, a tangent
  // and normal, even on geometry that supplies only a subset of them.
  const slots = new Set([...Object.keys(g.attributes), 'position', 'normal', 'color', 'uv', 'tangent']);
  assert.ok(slots.size + 4 + Number(!!mesh.instanceColor) <= 16, [...slots].join(', '));
  const { position, normal, plateOpen, plateFold, plateNormals } = g.attributes;
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  mesh.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /vec3\(plateNormals\.xy, plateOpen\.w\)/);
  assert.match(shader.vertexShader, /vec3\(plateNormals\.zw, plateFold\.w\)/);
  for (const [i, delta] of [plateOpen, plateFold].entries()) {
    const moved = position.clone();
    for (let v = 0; v < moved.count; v++) moved.setXYZ(v, position.getX(v) + delta.getX(v),
      position.getY(v) + delta.getY(v), position.getZ(v) + delta.getZ(v));
    const target = new BufferGeometry().setAttribute('position', moved).setIndex(g.index);
    target.computeVertexNormals();
    const expected = target.attributes.normal;
    for (let v = 0; v < moved.count; v++) {
      const j = v * 4 + i * 2;
      const error = Math.hypot(normal.getX(v) + plateNormals.array[j] - expected.getX(v),
        normal.getY(v) + plateNormals.array[j + 1] - expected.getY(v),
        normal.getZ(v) + delta.getW(v) - expected.getZ(v));
      assert.ok(error < .00001, 'facet ' + v + ' in pose ' + i + ' drifted by ' + error);
    }
    target.dispose();
  }
});

test('reduced motion holds its tell and the body shader flexes lit shoulders without moving nose or keel', t => {
  const swarm = createLightSwarm(new Scene());
  t.after(() => swarm.dispose());
  drawRows(swarm, [charger()], 1);
  const { mesh } = swarm.batches.bodies[skin], g = mesh.geometry;
  const pose = g.attributes.platePose, version = pose.version;
  drawRows(swarm, [charger()], 1.1);
  assert.equal(pose.version, version);
  assert.equal(mesh.instanceMatrix.array[13], Math.fround(.6), 'no bob under reduced motion');
  assert.equal(pose.getX(0), Math.fround(.65));
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
  mesh.material.onBeforeCompile(shader);
  assert.match(shader.vertexShader, /objectNormal \+= flex\.x \* plateOpenNormal/);
  assert.match(shader.vertexShader, /transformed \+= flex\.x \* plateOpen/);
  assert.equal(swarm.batches.marks.lane.mesh.geometry.attributes.platePose, undefined);
  const pos = g.attributes.position;
  const nose = Math.max(...Array.from({ length: pos.count }, (_, i) => pos.getX(i)));
  const keel = Math.min(...Array.from({ length: pos.count }, (_, i) => pos.getY(i)));
  for (const delta of [g.attributes.plateOpen, g.attributes.plateFold]) {
    assert.ok(delta.array.some(v => v !== 0));
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) === nose || pos.getY(i) === keel) {
        assert.equal(Math.hypot(delta.getX(i), delta.getY(i), delta.getZ(i)), 0);
      }
    }
  }
});

test('phone and desktop flight shaders for both light hulls and plated Brood fit 16 vertex inputs', async t => {
  const swarm = createLightSwarm(new Scene(), { hullBytes: await ensureLightHullBytes() });
  t.after(() => swarm.dispose());
  const skins = [skin, LIGHT_SKIN_NAMES.findIndex(name => name && !name.startsWith('brood:'))];
  drawRows(swarm, skins.map((at, slot) => lightBody({ slot, x: slot * 9, skin: at })), 1);
  for (const id of ['desktop', 'phone']) {
    const { renderer, gl } = createCaptureRenderer(THREE, FLIGHT_CAPABILITY_PROFILES[id], flightProgramFactory);
    const vertex = [];
    const { shaderSource } = gl;
    gl.shaderSource = (shader, source) => { if (/attribute vec\d aShield/.test(source)) vertex.push(source); shaderSource(shader, source); };
    const scene = new Scene();
    scene.add(...skins.map(at => swarm.batches.bodies[at].mesh.clone()));
    renderer.compile(scene, new THREE.PerspectiveCamera());
    assert.equal(vertex.length, 2, 'one hull and one plated Brood: ' + vertex.map(vertexSlots));
    for (const source of vertex) assert.ok(vertexSlots(source) <= 16, `${id}: ${vertexSlots(source)} of 16 vertex inputs`);
  }
});
