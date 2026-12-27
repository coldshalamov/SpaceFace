import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SECTOR_PALETTE_CLASSES } from '../src/data/sectors.js';
import { DEEP_FIELD_VERTEX, DEEP_FIELD_FRAGMENT } from '../src/render/deepFieldDesign.js';
import {
  createFracturedDebrisGeometry, decorateDebrisMaterial, installDebrisVariantAttribute,
  resolveDebrisFinish, installDeepFieldPresentation,
} from '../src/render/deepFieldPresentation.js';
import * as parallax from '../src/render/parallaxLayers.js';

function fixtureState() {
  return {
    settings: { video: { particleQuality: 'medium', motionReduce: false } },
    render: { sectorPalette: SECTOR_PALETTE_CLASSES.core },
    world: { frameOrigin: { x: 0, z: 0 } },
    camera: { focus: new THREE.Vector3(8191, 0, -3200), zoom: 144 },
  };
}

test('two debris paints share one fracture-normal program family', () => {
  const a = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  const b = new THREE.MeshStandardMaterial({ color: 0xaa9988 });
  a.customProgramCacheKey = () => `MeshStandardMaterial|${a.uuid}`;
  b.customProgramCacheKey = () => `MeshStandardMaterial|${b.uuid}`;
  decorateDebrisMaterial(a, true);
  decorateDebrisMaterial(b, true);
  assert.equal(a.customProgramCacheKey(), b.customProgramCacheKey());
  assert.match(a.customProgramCacheKey(), /deep-field-fracture-normal-v1/);
  assert.equal(a.customProgramCacheKey().includes(a.uuid), false);
});

test('both closed silhouettes fit one original-size geometry with finite independent normals', () => {
  const geo = createFracturedDebrisGeometry();
  assert.equal(geo.getAttribute('position').count, 240);
  for (const name of ['position', 'normal', 'aDeepFieldPositionB', 'aDeepFieldNormalB']) {
    const attr = geo.getAttribute(name);
    assert.equal(attr.count, 240);
    assert.ok(attr.array.every(Number.isFinite), name);
  }
  for (const name of ['normal', 'aDeepFieldNormalB']) {
    const n = geo.getAttribute(name);
    for (let i = 0; i < n.count; i++) {
      assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-5);
    }
  }
  installDebrisVariantAttribute(geo, 1400);
  const a = geo.getAttribute('aDeepFieldVariant');
  assert.equal(a.count, 1400);
  assert.equal(a.usage, THREE.StaticDrawUsage);
  assert.deepEqual(Array.from(a.array.slice(0, 8)), [0, 1, 0, 1, 0, 1, 0, 1]);
  geo.dispose();
});

test('the three fine debris bands keep the apparent area of both solids at a quarter of the triangles', () => {
  const stack = parallax.init(new THREE.Scene(), fixtureState());
  try {
    const [rock, ...grains] = stack.groups.map(g => g.children[0].geometry);
    const area = attr => {
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      let sum = 0;
      for (let i = 0; i < attr.count; i += 3) {
        a.fromBufferAttribute(attr, i);
        b.fromBufferAttribute(attr, i+1);
        c.fromBufferAttribute(attr, i+2);
        assert.ok(Math.max(a.length(), b.length(), c.length()) <= 1.53);
        const normal = b.sub(a).cross(c.sub(a));
        assert.ok(normal.dot(a) > 0, 'the outside faces the light');
        sum += normal.length() * 0.5;
      }
      return sum;
    };
    for (const attr of ['position', 'aDeepFieldPositionB']) {
      const full = area(rock.attributes[attr]);
      for (const grain of grains) {
        assert.equal(grain.attributes[attr].count, 60);
        assert.ok(Math.abs(area(grain.attributes[attr]) / full - 1) < 0.013);
      }
    }
  } finally { parallax.dispose(); }
});

test('regional finish survives serialized palettes', () => {
  for (const palette of Object.values(SECTOR_PALETTE_CLASSES)) {
    assert.equal(resolveDebrisFinish(palette), resolveDebrisFinish(JSON.parse(JSON.stringify(palette))));
  }
});

test('normal rotation precedes instance normal transform; shape selection precedes wrap/spin', () => {
  const state = fixtureState();
  const stack = parallax.init(new THREE.Scene(), state, null, state.render.sectorPalette);
  try {
    assert.equal(stack.groups.length, Object.keys(parallax.PARALLAX_BANDS).length,
      'each authored depth band shares the shader contract');
    for (const group of stack.groups) {
      const mesh = group.children[0];
      const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      mesh.material.onBeforeCompile(shader, {});
      assert.ok(shader.vertexShader.includes('objectNormal = mix(objectNormal, aDeepFieldNormalB'));
      const selection = shader.vertexShader.indexOf('transformed = mix(transformed, aDeepFieldPositionB');
      assert.ok(selection < shader.vertexShader.indexOf('sfParallaxBaseCenter'));
      if (group.userData.layer !== 'farDust') {
        const rotation = shader.vertexShader.indexOf('objectNormal = sfRotateParallaxDebris');
        assert.ok(rotation > 0 && rotation < shader.vertexShader.indexOf('#include <defaultnormal_vertex>'));
      }
      assert.equal(mesh.material.transparent, false);
      assert.equal(mesh.material.depthWrite, true);
    }
  } finally { parallax.dispose(); }
});

test('movement, rebase, and regional finish changes upload no instance matrices or shape attributes', () => {
  const state = fixtureState();
  const scene = new THREE.Scene();
  const stack = parallax.init(scene, state, null, state.render.sectorPalette);
  const records = stack.groups.map(g => ({
    mesh: g.children[0], matrix: g.children[0].instanceMatrix.array.slice(),
    matrixVersion: g.children[0].instanceMatrix.version,
    shapeVersion: g.children[0].geometry.getAttribute('aDeepFieldVariant').version,
  }));
  try {
    for (let i = 0; i < 120; i++) {
      state.camera.focus.x += 2;
      if (i === 20) { state.world.frameOrigin.x += 8192; state.camera.focus.x -= 8192; }
      if (i === 30) state.render.sectorPalette = SECTOR_PALETTE_CLASSES.belt;
      parallax.update(1 / 60);
    }
    for (const r of records) {
      assert.deepEqual(r.mesh.instanceMatrix.array, r.matrix);
      assert.equal(r.mesh.instanceMatrix.version, r.matrixVersion);
      assert.equal(r.mesh.geometry.getAttribute('aDeepFieldVariant').version, r.shapeVersion);
    }
    assert.deepEqual(stack.groups.map(g => g.children[0].count),
      Object.values(parallax.PARALLAX_BANDS).map(band => band.count));
  } finally { parallax.dispose(); }
  assert.equal(scene.children.length, 0);
});

test('flight submits a static debris prefix containing every wrapped stone in the lens', () => {
  const state = fixtureState();
  const camera = state.camera.obj = new THREE.PerspectiveCamera(50, 16 / 9, 1, 15000);
  const stack = parallax.init(new THREE.Scene(), state);
  const bands = stack.groups.slice(0, 3).map(g => g.children[0]);
  const clocks = bands[1].material.userData.spacefaceParallaxMidDebrisGpuSpin.uniforms;
  const versions = bands.map(mesh => mesh.instanceMatrix.version);
  let inView = 0;
  try {
    for (const [x, z, rebase, height, setback] of [
      [1400, -520, 0, 144, 80], [1400, -520, 0, 25, 65],
      [1400, -520, 8192, 25, 65], [-50500, 74200, -49152, 700, 320],
    ]) {
      state.camera.focus.set(x - rebase, 0, z);
      state.world.frameOrigin.x = rebase;
      camera.position.set(x - rebase, height, z - setback);
      camera.lookAt(state.camera.focus);
      parallax.update(0.01);
      if (height === 144) assert.ok(bands.every(mesh => !mesh.visible && mesh.count === 0));
      for (const mesh of bands) {
        const { tile, factor } = mesh.material.userData.spacefaceParallaxInstanceWrap.uniforms;
        const matrix = new THREE.Matrix4();
        const point = new THREE.Vector3();
        for (let i = 0; i < mesh.instanceMatrix.count; ++i) {
          mesh.getMatrixAt(i, matrix);
          point.setFromMatrixPosition(matrix);
          point.x = parallax.wrapParallaxCoordinate(point.x, x, factor.value, tile.value);
          point.z = parallax.wrapParallaxCoordinate(point.z, z, factor.value, tile.value);
          point.add(state.camera.focus).project(camera);
          if (Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) > 1) continue;
          ++inView;
          assert.ok(mesh.visible && i < mesh.count, 'camera-visible instance must survive trimming');
        }
      }
    }
    assert.ok(inView > 0);
    assert.equal(clocks.primaryTime.value, 0.04);
    assert.equal(clocks.tailTime.value, 0.04);
    assert.deepEqual(bands.map(mesh => mesh.instanceMatrix.version), versions);
  } finally { parallax.dispose(); }
});

test('factory upgrade is idempotent, keeps camera matrix references, and retires replaced geometry', () => {
  class Fixture {
    _resolveTier() { this.bakeSizes = { L0_void: 2048, L1_nebula: 2048, L2_wisps: 2048 }; }
    _buildLayers() {
      this.layerGeometry?.dispose();
      this.layerGeometry = new THREE.PlaneGeometry(4000, 4000);
      this.retired = this.layerGeometry;
      this.retired.addEventListener('dispose', () => { this.disposed = (this.disposed || 0) + 1; });
      this.layerMaterial = new THREE.ShaderMaterial({ uniforms: {} });
      this.layerMesh = new THREE.Mesh(this.layerGeometry, this.layerMaterial);
    }
    _createPlanetBakeMaterial() { return new THREE.ShaderMaterial(); }
    stats() { return { stars: 16000 }; }
  }
  assert.equal(installDeepFieldPresentation(Fixture), true);
  assert.equal(installDeepFieldPresentation(Fixture), false);
  const f = new Fixture(); f.camera = new THREE.PerspectiveCamera();
  f._resolveTier(); f._buildLayers();
  assert.equal(f.bakeSizes.L0_void, 32);
  assert.equal(f.bakeSizes.L1_nebula, 2048);
  assert.equal(f.layerGeometry.getAttribute('position').count, 3);
  assert.equal(f.disposed, 1);
  assert.equal(f.layerMaterial.vertexShader, DEEP_FIELD_VERTEX);
  // 8cb1ba0b63 [FND:FX-48] injects the travel-edge glow into the factory material:
  // exactly the base fragment plus its uniform and edge term, nothing else.
  assert.equal(f.layerMaterial.fragmentShader, DEEP_FIELD_FRAGMENT
    .replace('void main()', 'uniform float uTravelEdge;\nvoid main()')
    .replace('gl_FragColor =', `
        vec2 edge = abs(vSkyUv * 2.0 - 1.0);
        color += vec3(0.18, 0.62, 0.9) * uTravelEdge * smoothstep(0.88, 1.0, max(edge.x, edge.y));
        gl_FragColor =`));
  assert.deepEqual(f.layerMaterial.uniforms.uTravelEdge, { value: 0 });
  assert.equal(f.layerMaterial.uniforms.uSkyCameraWorld.value, f.camera.matrixWorld);
  assert.equal(f.layerMaterial.uniforms.uSkyProjectionInverse.value, f.camera.projectionMatrixInverse);
  assert.equal(f.layerMaterial.depthTest, true);
  assert.equal(f.layerMaterial.depthWrite, false);
  assert.equal(f.stats().stars, 16000);
  assert.equal(f.stats().voidTextureBytes, 5460);
  f.layerGeometry.dispose(); f.layerMaterial.dispose();
});
