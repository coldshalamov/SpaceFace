import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';

// A WebGL2 stand-in that only counts the storage three.js asks for.
function createContext() {
  const listeners = new Map();
  const canvas = {
    width: 8, height: 8, style: {},
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type) { listeners.delete(type); },
    setAttribute() {},
  };
  const constants = new Map();
  const names = new Map();
  const constant = (name) => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  const counts = { renderbuffersCreated: 0, renderbuffersDeleted: 0, multisampleStorage: 0 };
  const context = new Proxy({
    canvas,
    drawingBufferWidth: 8,
    drawingBufferHeight: 8,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      switch (names.get(value)) {
        case 'VERSION': return 'WebGL 2.0 stub';
        case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
        default: return 16;
      }
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS')) return 0;
      if (value === constant('ACTIVE_ATTRIBUTES')) return 0;
      return true;
    },
    getUniformLocation: (_program, name) => name,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    isContextLost: () => false,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    createRenderbuffer() { counts.renderbuffersCreated++; return {}; },
    deleteRenderbuffer() { counts.renderbuffersDeleted++; },
    renderbufferStorageMultisample() { counts.multisampleStorage++; },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { canvas, context, counts };
}

test('a transmission target nothing draws into gives its GPU storage back and returns on the next transmissive draw', () => {
  const realNow = performance.now;
  let clock = 1000;
  performance.now = () => clock;
  try {
    const { canvas, context, counts } = createContext();
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 5;
    const glass = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ transmission: 0.6 }));
    glass.frustumCulled = false;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    hull.frustumCulled = false;
    scene.add(glass, hull);

    assert.deepEqual(renderer.sfTransmissionTargetStats().targets, 0, 'no transmissive draw yet: no target');

    renderer.render(scene, camera);
    let stats = renderer.sfTransmissionTargetStats();
    assert.equal(stats.targets, 1);
    assert.equal(stats.live, 1, 'the transmissive draw set the target up');
    const createdForFirstUse = counts.renderbuffersCreated;
    assert.ok(createdForFirstUse > 0 && counts.multisampleStorage > 0, 'the target is a multisampled set');

    // The glass leaves the picture (a warm-up draw, a closed menu).
    glass.visible = false;
    clock += stats.idleMs - 1;
    renderer.render(scene, camera);
    assert.equal(renderer.sfTransmissionTargetStats().live, 1, 'inside the idle window the storage stays');
    assert.equal(counts.renderbuffersDeleted, 0);

    clock += 2;
    renderer.render(scene, camera);
    stats = renderer.sfTransmissionTargetStats();
    assert.equal(stats.live, 0, 'idle past the window: storage released');
    assert.equal(stats.targets, 1, 'the target object stays owned by its camera');
    assert.equal(counts.renderbuffersDeleted, createdForFirstUse, 'every renderbuffer of the set was deleted');

    clock += 60_000;
    renderer.render(scene, camera);
    assert.equal(counts.renderbuffersDeleted, createdForFirstUse, 'a released target is not released twice');

    // The glass comes back: the same target is set up again, on that draw.
    glass.visible = true;
    renderer.render(scene, camera);
    stats = renderer.sfTransmissionTargetStats();
    assert.equal(stats.live, 1);
    assert.equal(stats.targets, 1);
    assert.equal(counts.renderbuffersCreated, createdForFirstUse * 2, 'storage came back with the draw');

    // A target in use every frame is never released, however long the session runs.
    for (let i = 0; i < 5; i++) { clock += 9000; renderer.render(scene, camera); }
    assert.equal(renderer.sfTransmissionTargetStats().live, 1);
    assert.equal(counts.renderbuffersDeleted, createdForFirstUse);
  } finally {
    performance.now = realNow;
  }
});
