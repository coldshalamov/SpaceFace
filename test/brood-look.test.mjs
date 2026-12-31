// What the Brood look like, with main's numbers: silhouette, shell shades, blades and the wind-up tell.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { broodHullGeometry, broodLook } from '../src/render/broodShapes.js';
import { BROOD_FAMILIES } from '../src/data/broodKinds.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { swarmBroodCharacterFor } from '../src/data/swarmCharacter.js';
import { lightBody, drawRows } from './helpers/lightRows.mjs';

const WINDUP = 1, COLD = 4096;
const near = (a, b, why, eps = 1e-5) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a} not ${b}`);
// Every corner of a hull as [x, y, z, shade], with its family's stretch taken off.
function corners(name, stretch) {
  const geometry = broodHullGeometry(name), p = geometry.getAttribute('position'), c = geometry.getAttribute('color');
  const base = (swarmBroodCharacterFor(name.split(':')[1])?.drawScale || 1) / 2.4;
  return Array.from({ length: p.count }, (_, i) =>
    [p.getX(i) / base / stretch[0], p.getY(i) / base / stretch[1], p.getZ(i) / base / stretch[2], c.getX(i)]);
}
const has = (list, want) => assert.ok(list.some((v) => v.every((n, k) => Math.abs(n - want[k]) < 1e-5)), `no corner ${want}`);

test('every brood family gets its own cut within the shared 18-face budget', () => {
  const plans = new Set();
  for (const { id } of BROOD_FAMILIES) {
    const g = broodHullGeometry('brood:' + id);
    const { position, plateOpen, plateFold } = g.attributes;
    assert.equal(position.count, 54, id);
    g.computeBoundingBox();
    const { x, z } = g.boundingBox.getSize(new THREE.Vector3());
    // Ignore overall size and stretch. Look at the distinct plan-view
    // corners so that new paint or different triangle order cannot pass.
    const outline = new Set();
    for (let i = 0; i < position.count; i++) {
      outline.add([position.getX(i) / x, position.getZ(i) / z].map(v => v.toFixed(3)).join(','));
    }
    const key = [...outline].sort().join('/');
    assert.ok(!plans.has(key), id);
    plans.add(key);
    for (const pose of [plateOpen, plateFold]) {
      const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      const delta = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 3) {
        points.forEach((p, j) => p.fromBufferAttribute(position, i + j)
          .add(delta.fromBufferAttribute(pose, i + j)));
        assert.ok(new THREE.Triangle(...points).getArea() > 1e-6, id);
      }
    }
    g.dispose();
  }
});

test('spitters have broad acid-sac shoulders, unlike the drifting seed', () => {
  has(corners('brood:spitter', [0.93, 1.35, 1.24]), [-1.1, 0.1, 2.3, 0.95]);
  has(corners('brood:spore_drift', [0.9, 1.25, 0.9]), [-1.1, 0.1, 2.3, 0.95]);
});

test('a dark brow, bright shoulders, a quiet trailing shell, and the blades low and forward', () => {
  const dart = corners('brood:mite', [1, 1, 1]);
  for (const want of [[3.1, 0, 0, 0.82], [0.7, 1.15, 0, 0.14], [0.2, 0.2, 1.15, 0.12],
    [1.3, 0.55, 0, 1.55], [-0.7, 1.05, 0, 0.34], [-1.1, 0.1, 2.3, 0.95],
    [-0.2, 0.6, 0, 0.74], [-2.0, 0.3, 0, 0.22], [-1.9, 0, 1.05, 0.14]]) has(dart, want);
  for (const side of [-1, 1]) {
    has(dart, [2.52, 0.22, side * 0.10, 4.1]);
    has(dart, [0.95, 0.94, side * 0.13, 2.3]);
    has(dart, [0.94, 0.28, side * 0.77, 3.2]);
  }
});

test('spitter and charger light up over strain paint, heat and frost, then recover, and a held tell stays put', t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  const tells = [['spitter', [0.38, 1.55, 0.29]], ['charger', [1.65, 0.59, 0.06]], ['formation_drone', [1.65, 0.59, 0.06]]];
  const paint = (name) => Array.from(swarm.batches.bodies[LIGHT_SKIN[name]].colors.subarray(0, 3));
  const same = (name, want) => paint(name).forEach((v, c) => near(v, want[c], `${name} channel ${c}`));
  for (const [family, heat] of tells) {
    const names = Object.keys(LIGHT_SKIN).filter((name) => name === `brood:${family}` || name.startsWith(`brood:${family}:`));
    for (const name of names) {
      const strain = broodLook(name).rgb;
      const lit = strain.map((v, c) => v * 0.64 + heat[c]);
      const row = (phase) => lightBody({ skin: LIGHT_SKIN[name], phase, hull: 1, burn: 1, flags: COLD, cold: 1 });
      drawRows(swarm, [row(WINDUP)], 1);
      same(name, lit);
      const batch = swarm.batches.bodies[LIGHT_SKIN[name]];
      assert.ok(batch.shield[2] >= 2, 'the shader is told to keep frost and burn off the tell');
      const color = batch.mesh.instanceColor;
      color.onUploadCallback();
      const version = color.version;
      drawRows(swarm, [row(WINDUP)], 1.5);
      assert.equal(color.version, version, 'a continuing tell is not uploaded again');
      drawRows(swarm, [row(0)], 2);
      same(name, strain);
      assert.ok(batch.shield[2] < 1);
    }
  }
  drawRows(swarm, [lightBody({ skin: LIGHT_SKIN['brood:mite'], phase: WINDUP })]);
  same('brood:mite', broodLook('brood:mite').rgb);
});

test('the shader takes frost and burn off a body that is winding up', t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  drawRows(swarm, [lightBody({ skin: LIGHT_SKIN['brood:spitter'] })]);
  const material = swarm.batches.bodies[LIGHT_SKIN['brood:spitter']].mesh.material;
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('vLife.w * 0.65 * (1.0 - lightTell)'));
  assert.ok(shader.fragmentShader.includes('0.5 * vLife.z * (1.0 - lightTell)'));
  assert.ok(shader.fragmentShader.includes('outgoingLight += (1.0 - lightTell - lightWreck) * sfPlateBounce('));
});
