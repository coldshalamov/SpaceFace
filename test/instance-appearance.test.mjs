import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { displayFixture } from './helpers/displaySample.mjs';
import { render } from '../src/render/renderer.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf, submitAsteroidPose }
  from '../src/render/instanceLayer/instanceLayer.js';
import { createAsteroidMotionTracker } from '../src/render/asteroidMotionPresentation.js';
import { hullHitFlashBook, syncHullHitFlash } from '../src/render/hullHitFlash.js';
import { vfx } from '../src/render/vfx.js';
import { StatusMatterVfx } from '../src/render/vfx/statusMatterVfx.js';
import { createSurfaceMaterial } from '../src/render/materials/registry.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { writeSurface } from '../src/render/instanceLayer/instanceAppearance.js';
import { instanceLampPhase } from '../src/render/lampBus.js';
import { createHitFlashBook, HIT_TONE_HULL } from '../src/render/vfx/bodyHitRead.js';

test('DRAW11 a fully absorbed damage receipt reaches the shield without lighting the hull', t => {
  const target = { id: 731, occupantGeneration: 6, alive: true, type: 'ship', radius: 8,
    hullMax: 100, pos: { x: 1, z: 0 } };
  const cues = [];
  const fx = Object.assign(Object.create(vfx), {
    _scene: new THREE.Scene(), state: { entities: new Map([[target.id, target]]), simTime: 1 },
    _ent: id => id === target.id ? target : null, _isReduced: () => true,
    _shieldColor: () => '#66ccff', _emitJuiceCue: name => cues.push(name),
  });
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const base = leaf.material;
  t.after(() => { leaf.geometry.dispose(); base.dispose(); });
  leaf.userData.presentationOccupantGeneration = target.occupantGeneration;
  fx._onDamage({ targetId: target.id, targetGeneration: target.occupantGeneration,
    pos: { x: 9, z: 0 }, amount: 20, shieldDamage: 20, shieldAbsorbed: true,
    shieldHit: true, armorDamage: 0, hullDamage: 0, armorHit: false, hullHit: false });
  assert.deepEqual(cues, ['combat.damage.shield']);
  assert.equal(syncHullHitFlash(target.id, leaf, 1, true), 0);
  assert.equal(leaf.material, base);
});

test('DRAW11 a direct mine keeps reduced contact contrast and returns its finish on release and ID reuse', t => {
  const gradient = () => ({ addColorStop() {} });
  const canvasCtx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    stroke() {}, arc() {}, fill() {}, createLinearGradient: gradient, createRadialGradient: gradient,
  };
  const priorDocument = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => canvasCtx }) };
  t.after(() => { globalThis.document = priorDocument; });
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  const id = 730, root = createVisualFactory().build({ id, type: 'mine', radius: 6, data: {} });
  scene.add(root);
  t.after(() => crowd.dispose());
  root.userData.presentationOccupantGeneration = 4;
  const leaf = root.getObjectByName('MineArmorRing'), base = leaf.material;
  crowd.bind(root, null, id, 4, 'mine');
  crowd.sync([root]);
  const red = base.emissive.r * base.emissiveIntensity;
  for (const strength of [.25, .75, 1]) hullHitFlashBook.noteHit(id, 12, strength, 4);
  const level = syncHullHitFlash(id, root, 12, true);
  assert.ok(level > 0 && level < 1);
  crowd.sync([root]);
  const privateHit = leaf.material;
  assert.notEqual(privateHit, base);
  assert.equal(leaf.layers.mask, 1);
  assert.ok(Math.abs(privateHit.emissive.r - red - .7 * level) < 1e-6);
  syncHullHitFlash(id, root, 12.06, true);
  crowd.sync([root]);
  assert.equal(leaf.material, privateHit);
  assert.ok(privateHit.emissive.r > red && privateHit.emissive.r < red + .7 * level);
  crowd.release(root);
  assert.equal(leaf.material, base);
  root.userData.presentationOccupantGeneration = 5;
  crowd.bind(root, null, id, 5, 'mine');
  assert.equal(syncHullHitFlash(id, root, 12.07, true), 0);
  crowd.sync([root]);
  assert.equal(leaf.material, base);
  assert.equal(base.emissive.r * base.emissiveIntensity, red);
});

test('authored and scene maps share a program and apply hull reflection intensity exactly once', t => {
  const scene = new THREE.Scene();
  scene.environment = new THREE.Texture();
  scene.environment.mapping = THREE.CubeUVReflectionMapping;
  t.after(() => scene.environment.dispose());
  const make = envMap => {
    const source = new THREE.MeshStandardMaterial({ envMap, envMapIntensity: 0.4 });
    installIllustratedSurface(source);
    const material = createSurfaceMaterial(source);
    t.after(() => { source.dispose(); material.dispose(); });
    // Three resolves the same PMREM and chooses its program key before the hook runs.
    assert.strictEqual(material.envMap || scene.environment, scene.environment);
    const key = material.customProgramCacheKey();
    const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
    material.onBeforeCompile(shader, {});
    const values = new Float32Array(20);
    const row = { source, leaf: { userData: {} }, actor: { root: { userData: {} } } };
    assert.equal(writeSurface(values, 0, row), true);
    assert.equal(writeSurface(values, 0, row), false);
    const multiplier = values[10];
    source.envMapIntensity = 0.75;
    assert.equal(writeSurface(values, 0, row), !envMap);
    assert.equal(values[10], envMap ? 1 : 0.75);
    return { key, fragment: shader.fragmentShader, multiplier };
  };
  const inherited = make(null), authored = make(scene.environment);
  assert.match(inherited.fragment, /envMapIntensity \* vBodyFinish\.z \* sfLookSceneEnv/);
  assert.equal(authored.fragment, inherited.fragment);
  assert.equal(authored.key, inherited.key);
  assert.equal(authored.multiplier, 1);
  assert.equal(inherited.multiplier, Math.fround(.4));
});

test('only moving members reproject, while flash, frost and shoves reach the drawn slot', t => {
  const { display, publish } = displayFixture();
  const scene = new THREE.Scene(), pool = createAsteroidInstancePool(scene);
  const fx = new StatusMatterVfx(scene), tracker = createAsteroidMotionTracker();
  t.after(() => { tracker.releaseEntityMesh(5); fx.dispose(); pool.dispose(); display.dispose(); });
  const geometry = new THREE.IcosahedronGeometry(1), material = new THREE.MeshStandardMaterial();
  const state = { entities: new Map(), render: { meshes: new Map() }, tick: 0, simTime: 0 };
  const owner = { state, cam: {}, _asteroidInstancePool: pool, _asteroidInstanceSyncOptions: {},
    _entityFrame: { asteroids: [] }, _presentationWorld: { consumeAsteroidDirty: () => false },
    _frameMembrane: { origin: { x: 0, z: 0 } }, _syncWorldPresentationTableMeshes() {} };
  const rocks = [5, 6, 7].map(id => {
    const body = { id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 1,
      pos: { x: 4 * id, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {} };
    const root = new THREE.Group(), leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    root.userData.asteroidInstanceBody = leaf;
    root.userData.presentationOccupantGeneration = 1;
    root.add(leaf); scene.add(root);
    state.entities.set(id, body); state.render.meshes.set(id, root);
    assert.ok(registerAsteroidBaseLeaf(pool, body, root));
    return body;
  });
  const root = state.render.meshes.get(5);
  const sync = () => render._syncAsteroidInstanceSubmission.call(owner);
  const advance = () => {
    state.simTime = ++state.tick / 60;
    publish(rocks, state.simTime);
    beginFrameRecord(state, 1, display, 0, 0);
    for (const [id, mesh] of state.render.meshes) render._rockTablePosition.call(owner, id, mesh);
    return sync();
  };
  assert.equal(advance().matrixEvaluations, 3);
  const batch = pool.variants[0].mesh;
  assert.equal(advance().matrixEvaluations, 0, 'clock changes alone do not reproject the field');
  hullHitFlashBook.noteHit(5, state.simTime, 1, 1);
  syncHullHitFlash(5, root, state.simTime);
  state.combat = { entities: { 5: { statuses: { status_cryo_lock: { stacks: 2, expiresTick: 80 } } } } };
  assert.ok(fx.touchStatus({ entityId: 5, statusId: 'status_cryo_lock' }, state));
  fx.update(state);
  assert.equal(sync().matrixEvaluations, 0);
  assert.ok(batch.instanceColor.getY(0) < 0 && batch.instanceColor.getZ(0) < 0);
  assert.deepEqual(Array.from(batch.instanceColor.array.slice(3, 9)), [1, 1, 1, 1, 1, 1]);
  assert.equal(syncHullHitFlash(5, root, state.simTime + .2), 0);
  delete state.combat.entities[5].statuses.status_cryo_lock;
  fx.update(state);
  rocks[1].pos.x = 25;
  assert.equal(advance().matrixEvaluations, 1);
  assert.deepEqual(Array.from(batch.instanceColor.array.slice(0, 3)), [1, 1, 1]);
  assert.equal(batch.instanceMatrix.array[28], 25);
  const pose = tracker.updateAsteroidMotion(rocks[0], root, state.simTime, 1 / 60, { instancePool: pool });
  submitAsteroidPose(pool, pose.body, pose);
  assert.equal(sync().matrixEvaluations, 1, 'local tumble remains independently live');
  assert.notEqual(batch.instanceMatrix.array[1], 0);
});

test('a shared trim keeps each ship’s lamp timing through edits and reassignment', () => {
  const source = new THREE.MeshStandardMaterial();
  const data = source.userData;
  data.spacefaceSharedAsset = true;
  data.spacefaceLampChannel = 'nav_port';
  const values = new Float32Array(40);
  const rows = [15, 64].map(id => ({ source, leaf: new THREE.Object3D(), actor: { root: new THREE.Group(), id } }));
  const sync = changed => rows.forEach((row, i) => {
    assert.equal(writeSurface(values, i, row), changed);
    const phase = instanceLampPhase(source, data.spacefaceSharedAsset ? row.actor.id : source.uuid);
    assert.equal(values[20 * i + 11], Math.fround(phase ?? data.spacefaceHullLayout.strength));
  });
  sync(true);
  assert.notEqual(values[11], values[31]);
  sync(false);
  rows.reverse();
  sync(true);
  data.spacefaceLampChannel = 'nav_starboard';
  sync(true);
  data.spacefaceSharedAsset = false;
  sync(true);
  delete data.spacefaceLampChannel;
  data.spacefaceHullLayout = { strength: 0.32 };
  sync(true);
  data.spacefaceHullLayout.strength = 0.5;
  sync(true);
});

test('a hit lights the side it landed on: the struck spot rides the wear row and leaves the wear alone', () => {
  const source = new THREE.MeshStandardMaterial();
  source.userData.spacefaceHullWear = { strength: 0.4 };
  const root = new THREE.Object3D();
  const leaf = new THREE.Object3D();
  const row = { source, leaf, actor: { root, id: 3 }, flash: null };
  const values = new Float32Array(20);
  const book = createHitFlashBook(4);
  book.noteHit(3, 1, 1, null, { x: 5, z: -2, r: 7.5, tone: HIT_TONE_HULL });
  const spot = {};
  const rest = book.level(3, 1.01);
  assert.ok(book.strike(3, rest, false, spot) && spot.power > rest * 4, 'the struck plates outshine the rest');
  row.flash = { r: rest, g: 0, b: 0, x: 105, z: 40, reach: spot.r, tone: spot.tone, power: spot.power };
  assert.equal(writeSurface(values, 0, row), true);
  assert.deepEqual([...values.subarray(17, 19)], [105, 40]);
  assert.equal(values[16], Math.fround(0.4));
  const packed = Math.floor(values[19] / 256);
  assert.equal(Math.floor(packed / 4096), HIT_TONE_HULL);
  assert.equal((packed % 4096) / 4, 7.5);
  row.flash = null;
  assert.equal(writeSurface(values, 0, row), true);
  assert.deepEqual([...values.subarray(17)], [0, 0, 0]);
  book.level(3, 1.01, true);
  assert.ok(book.strike(3, 0.03, true, spot) && spot.power === 0.03, 'reduced flash adds nothing on top');
});
