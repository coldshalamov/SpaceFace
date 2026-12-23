import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { opticCellBodyMaterial, opticCellGeometry } from '../src/render/opticCellPresentation.js';
import { makeFoundryBodyLightMaterial } from '../src/render/arenaSets/foundryStoredLightMaterial.js';
import { flightProgramFactory, useStockProgram } from '../src/render/programTable.js';

// A WebGL2 stand-in recording the target storage and actual driver scissor.
function createContext({ extensions = [] } = {}) {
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
    getExtension: name => extensions.includes(name) ? {} : null,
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
    shaderSource(_shader, source) {
      if (source.includes('sfPrismFilterRoughness')) counts.prismSource = source;
    },
    enable(cap) { if (cap === constant('SCISSOR_TEST')) counts.scissored = true; },
    disable(cap) { if (cap === constant('SCISSOR_TEST')) counts.scissored = false; },
    scissor(...rect) { counts.rect = rect; },
    blitFramebuffer(...args) { (counts.blits ||= []).push({ rect: args.slice(0, 4), to: args.slice(4, 8), scissored: counts.scissored }); },
    generateMipmap() { counts.mipmaps = (counts.mipmaps || 0) + 1; },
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

test('Foundry refraction bounds every live instance and restores the main target before drawing it', () => {
  const { canvas, context, counts } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const recipes = flightProgramFactory.declaredPrograms().filter(p => p.flightSurface === 'prism');
  assert.equal(recipes.length, 1, 'both optic hooks must stay in one physical family');
  renderer.compileFlightPrograms(recipes);
  assert.match(counts.prismSource, /applyIorToRoughness\( sfPrismFilterRoughness, ior \)/);
  const scene = new THREE.Scene();
  const world = new THREE.WebGLRenderTarget(1280, 720);
  renderer.setRenderTarget(world);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 150);
  camera.position.z = 60;
  const material = makeFoundryBodyLightMaterial(opticCellBodyMaterial('diamond'), { uniforms: {} });
  const prisms = new THREE.InstancedMesh(opticCellGeometry('diamond'), material, 3);
  prisms.frustumCulled = false;
  prisms.position.set(2, 3, 0);
  prisms.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-9, 6, 0));
  prisms.setMatrixAt(1, new THREE.Matrix4().makeTranslation(12, 10, 0));
  prisms.setMatrixAt(2, new THREE.Matrix4().makeTranslation(0, 0, 60));
  prisms.count = 2; // Inactive capacity must not expand the pass.
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const draws = [];
  hull.onBeforeRender = () => {
    const target = renderer.getRenderTarget();
    draws.push({ world: target === world, enabled: counts.scissored, rect: counts.rect,
      width: target.width, height: target.height, samples: target.samples });
    if (counts.scissored) assert.deepEqual(counts.rect, target.scissor.toArray());
  };
  scene.add(prisms, hull);
  function draw() {
    draws.length = 0;
    renderer.render(scene, camera);
    assert.deepEqual(draws.map(d => d.world), [false, true]);
    assert.equal(draws[1].enabled, world.scissorTest);
    return draws[0];
  }
  assert.equal(draw().enabled, false, 'first compile has not yet established a bounded filter');
  assert.match(counts.prismSource, /applyIorToRoughness\( sfPrismFilterRoughness, ior \)/);
  assert.match(counts.prismSource, /n, v, material.roughness, material.diffuseContribution/,
    'the lit view BRDF still gets the geometric roughness');
  const replay = draw();
  assert.ok(replay.enabled);
  assert.equal(replay.width, 1280);
  assert.equal(replay.height, 720);
  assert.ok(replay.samples >= 4);
  const [x, y, width, height] = replay.rect;
  assert.ok(width < 640 && height < 360);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < prisms.count; i++) {
    prisms.getMatrixAt(i, matrix);
    const center = new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(prisms.matrixWorld);
    for (const sign of [-1, 1]) {
      const p = center.clone().addScalar(sign * (1.55 + material.thickness)).project(camera);
      const px = (p.x + 1) * 640, py = (p.y + 1) * 360;
      assert.ok(px > x + 12 && px < x + width - 12 && py > y + 12 && py < y + height - 12,
        'both projected exits have room for filtering in bottom-left target pixels');
    }
  }
  prisms.count = 3;
  assert.equal(draw().enabled, false, 'an exit crossing the eye plane keeps the complete target');
  prisms.count = 2;
  const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial({ transmission: 0.5 }));
  scene.add(other);
  assert.equal(draw().enabled, false, 'unbounded glass must be able to sample anywhere');
  scene.remove(other);
  world.scissor.set(10, 18, 500, 240);
  world.scissorTest = true;
  renderer.setRenderTarget(world);
  assert.equal(draw().enabled, true);
  assert.deepEqual(draws[1].rect, world.scissor.toArray());
  const recordDraw = hull.onBeforeRender;
  hull.onBeforeRender = () => { throw new Error('interrupted opaque draw'); };
  assert.throws(() => renderer.render(scene, camera), /interrupted opaque draw/);
  assert.equal(renderer.getRenderTarget(), world);
  assert.deepEqual(counts.rect, world.scissor.toArray());
  assert.equal(counts.scissored, true);
  hull.onBeforeRender = recordDraw;
  useStockProgram(material);
  assert.equal(draw().enabled, false, 'changing the program invalidates the old bounds immediately');
  assert.equal(draw().enabled, false, 'the ordinary stock refraction filter requires the complete target');
});

test('a float picture is copied behind the crystal, so every solid object is drawn once', () => {
  const { canvas, context, counts } = createContext({ extensions: ['EXT_color_buffer_float'] });
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const world = new THREE.WebGLRenderTarget(1280, 720, { type: THREE.HalfFloatType });
  renderer.setRenderTarget(world);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 150);
  camera.position.z = 60;
  const material = makeFoundryBodyLightMaterial(opticCellBodyMaterial('diamond'), { uniforms: {} });
  const prisms = new THREE.InstancedMesh(opticCellGeometry('diamond'), material, 1);
  prisms.frustumCulled = false;
  prisms.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-9, 6, 0));
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const order = [];
  hull.onBeforeRender = () => { assert.equal(renderer.getRenderTarget(), world); order.push('hull'); };
  prisms.onBeforeRender = () => { assert.equal(renderer.getRenderTarget(), world); order.push('prism'); };
  scene.add(prisms, hull);
  function draw() {
    order.length = 0; counts.blits = []; counts.mipmaps = 0;
    renderer.render(scene, camera);
  }
  draw();
  draw();
  assert.deepEqual(order, ['hull', 'prism']);
  assert.equal(counts.blits.length, 1);
  const [{ rect, to, scissored }] = counts.blits;
  assert.deepEqual(rect, to, 'the copy keeps every pixel where it was drawn');
  assert.equal(scissored, false);
  assert.ok(rect[2] - rect[0] < 640 && rect[3] - rect[1] < 640, 'only the patch the crystal can bend is copied');
  assert.equal(counts.mipmaps, 1);
  assert.equal(counts.multisampleStorage, 0, 'no second multisampled picture is kept');
  assert.equal(renderer.sfTransmissionTargetStats().live, 1);
  assert.equal(renderer.getRenderTarget(), world);

  const twoSided = new THREE.Mesh(new THREE.BoxGeometry(),
    new THREE.MeshPhysicalMaterial({ transmission: 0.5, side: THREE.DoubleSide }));
  scene.add(twoSided);
  hull.onBeforeRender = () => { order.push(renderer.getRenderTarget() === world ? 'hull' : 'replay'); };
  prisms.onBeforeRender = () => {};
  draw();
  assert.deepEqual(order, ['replay', 'hull'], 'glass that sees its own back still draws the room for itself');
});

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
