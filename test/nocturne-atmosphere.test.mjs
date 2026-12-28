import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LOOK_HEADLIGHT } from '../src/data/lookMoods.js';
import {
  beerLambertTransmittance,
  createNocturneAtmosphere,
  createAtmosphereCompositeUniforms,
  NOCTURNE_MEDIA_CAP,
  NOCTURNE_SCATTER_LIGHT_CAP,
} from '../src/render/nocturne/atmosphere.js';

function rendererFixture(supported = true) {
  let target = null, scissorTest = false;
  const viewport = new THREE.Vector4(0, 0, 640, 360);
  const scissor = viewport.clone();
  const color = new THREE.Color(0x031019);
  let alpha = 0.4;
  const draws = [];
  return {
    draws, autoClear: true, capabilities: { isWebGL2: supported },
    getContext: () => ({ getExtension: () => supported ? {} : null }),
    getRenderTarget: () => target, setRenderTarget(t) { target = t; },
    getViewport: (v) => v.copy(viewport), setViewport(a, b, c, d) { if (a?.isVector4) viewport.copy(a); else viewport.set(a, b, c, d); },
    getScissor: (v) => v.copy(scissor), setScissor: (v) => scissor.copy(v),
    getScissorTest: () => scissorTest, setScissorTest: (v) => { scissorTest = v; },
    getClearAlpha: () => alpha, getClearColor: (v) => v.copy(color),
    setClearColor(c, a) { color.copy(c); alpha = a; },
    initRenderTarget() {}, compile() {},
    render(scene) {
      const u = scene.children[0].material.uniforms;
      draws.push({ target, history: u.uHistory.value, media: u.uMediumCount.value,
        lights: u.uLightCount.value, shadow: u.uShadowLight.value,
        shadowEncoding: u.uShadowEncoding.value,
        lightIds: u.uLightShape.value.slice(0, u.uLightCount.value).map(v => v.w),
        scales: [u.uDepthScale.value.x, u.uDepthScale.value.y],
        material: scene.children[0].material });
    },
  };
}

function setup(options) {
  const renderer = rendererFixture();
  const pass = createNocturneAtmosphere(renderer, 640, 360, options);
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 2000);
  camera.position.set(0, 50, 100); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const depth = new THREE.DepthTexture(640, 360);
  const medium = { id: 'yard', center: new THREE.Vector3(), radii: new THREE.Vector3(100, 50, 100),
    density: 0.003, color: new THREE.Color(0.8, 0.7, 0.6), anisotropy: 0.3 };
  const light = new THREE.SpotLight(0xffa040, 8000, 200, 0.5, 0.2, 2);
  light.position.set(20, 30, 0); light.target.position.set(0, 0, 0);
  pass.setMedia([medium]); pass.setLights([light]);
  return { renderer, pass, camera, depth, medium, light };
}

test('the local bow trace uses the actual lamp projection and yields to the depth map or clear space', t => {
  const { renderer, pass, camera, depth, light, medium } = setup({ quality:'integrated' });
  const map = new THREE.WebGLRenderTarget(256,256);
  const field = new THREE.Data3DTexture(new Uint8Array(4),1,1,1);
  t.after(() => { pass.dispose(); depth.dispose(); field.dispose(); map.dispose(); });
  medium.texture = field;
  medium.gain = new THREE.Vector4(1,1,1,1);
  light.distance = LOOK_HEADLIGHT.range;
  pass.render(depth,camera);
  const u = renderer.draws.at(-1).material.uniforms;
  const lamp = u.uProjectedLamp.value;
  const expected = light.position.clone().project(camera).multiplyScalar(.5).addScalar(.5);
  assert.ok(expected.distanceTo(new THREE.Vector3(lamp.x,lamp.y,lamp.z)) < 1e-6);
  assert.ok(lamp.w>0);
  light.castShadow = true;
  light.shadow.map = map;
  pass.render(depth,camera);
  assert.equal(u.uShadowLight.value,0);
  assert.equal(lamp.w,0);
  light.castShadow = false;
  medium.texture = null;
  pass.render(depth,camera);
  assert.equal(lamp.w,0);
  assert.equal(renderer.draws.length,3, 'one existing scattering pass per picture');
});

test('a baked wreck only ranks its projector until another volume needs the live fixtures', t => {
  const { renderer, pass, camera, depth, light, medium } = setup({ quality:'balanced' });
  const field = new THREE.Data3DTexture(new Uint8Array(4),1,1,1);
  const flash = new THREE.PointLight(0xff5522,2000,90);
  t.after(() => { pass.dispose(); depth.dispose(); field.dispose(); flash.dispose(); light.dispose(); });
  const wreck = { ...medium, texture:field, gain:new THREE.Vector4(1,1,1,1) };
  light.distance = LOOK_HEADLIGHT.range;
  light.target.position.set(2,-70,16);
  let reads = 0;
  const read = flash.getWorldPosition.bind(flash);
  flash.getWorldPosition = out => { reads++; return read(out); };
  pass.setMedia([wreck]);
  pass.setLights([light,flash]);
  pass.render(depth,camera);
  flash.position.x += 37;
  pass.render(depth,camera);
  const shot = renderer.draws.at(-1);
  assert.equal(reads,0);
  assert.deepEqual(shot.lightIds,[light.id]);
  assert.ok(shot.history>0, 'an unused light cannot reset dust accumulation');
  const direction = shot.material.uniforms.uLightDirection.value[0];
  const aim = light.target.position.clone().sub(light.position).normalize();
  assert.ok(aim.distanceTo(new THREE.Vector3(direction.x,direction.y,direction.z))<1e-6);
  pass.setMedia([wreck,medium]);
  pass.render(depth,camera);
  assert.ok(reads>0);
  assert.deepEqual(renderer.draws.at(-1).lightIds,[light.id,flash.id]);
});

test('resized atmosphere uses target pixels and leaves the parent view intact at fractional display scale', () => {
  const { renderer, pass, camera, depth } = setup();
  const parent = new THREE.WebGLRenderTarget(1001, 601);
  parent.viewport.set(10, 20, 960, 540);
  parent.scissorTest = true;
  renderer.setRenderTarget(parent);
  renderer.getPixelRatio = () => 1.25;
  // These are canvas state setters. The native target bind already selects
  // the viewport, scissor and test flag in physical pixels.
  renderer.setViewport = renderer.setScissor = renderer.setScissorTest =
    () => assert.fail('a private pass changed the canvas rectangle');
  const draw = renderer.render;
  renderer.render = function (scene) {
    const target = renderer.getRenderTarget();
    assert.notEqual(target, parent);
    assert.deepEqual(target.viewport.toArray(), [0, 0, target.width, target.height]);
    assert.equal(target.scissorTest, false);
    draw.call(this, scene);
  };
  for (const [w, h] of [[1001, 601], [1280, 720]]) {
    pass.setSize(w, h);
    pass.render(depth, camera);
    assert.equal(renderer.getRenderTarget(), parent);
    assert.deepEqual(parent.viewport.toArray(), [10, 20, 960, 540]);
  }
  assert.equal(renderer.draws.length, 2);
  pass.dispose();
  parent.dispose();
  depth.dispose();
});

test('march and composite cover the projected media and neighbouring filter taps', t => {
  const { pass, camera, depth, medium, renderer } = setup({ quality: 'integrated' });
  t.after(() => { pass.dispose(); depth.dispose(); });
  medium.radii.set(6, 4, 8);
  const other = { ...medium, center: new THREE.Vector3(28, -5, -13) };
  pass.setMedia([medium, other]);
  const u = createAtmosphereCompositeUniforms();
  for (const view of [camera, new THREE.OrthographicCamera(-80, 80, 45, -45, 0.1, 500)]) {
    view.position.copy(camera.position);
    view.lookAt(0, 0, 0);
    view.updateMatrixWorld();
    pass.render(depth, view);
    pass.bindComposite(u, depth, view);
    const bounds = u.uNocturneBounds.value;
    const march = renderer.draws.at(-1).material.uniforms.uNocturneBounds.value;
    assert.equal(bounds.equals(march), true);
    assert.ok(bounds.x > 0 && bounds.z < 1 && bounds.y > 0 && bounds.w < 1);
    for (const volume of [medium, other]) {
      for (const dx of [-6, 6]) for (const dy of [-4, 4]) for (const dz of [-8, 8]) {
        const corner = new THREE.Vector3(dx, dy, dz).add(volume.center).project(view);
        const x = corner.x * 0.5 + 0.5, y = corner.y * 0.5 + 0.5;
        assert.ok(bounds.x <= x - u.uNocturneTexel.value.x && bounds.z >= x + u.uNocturneTexel.value.x);
        assert.ok(bounds.y <= y - u.uNocturneTexel.value.y && bounds.w >= y + u.uNocturneTexel.value.y);
      }
    }
  }
  medium.center.copy(camera.position);
  pass.render(depth, camera);
  pass.bindComposite(u, depth, camera);
  assert.deepEqual(u.uNocturneBounds.value.toArray(), [0, 0, 1, 1]);
});

test('Beer-Lambert attenuation composes over adjacent segments and vacuum is exactly clear', () => {
  assert.equal(beerLambertTransmittance(0, 1e9), 1);
  assert.equal(beerLambertTransmittance(0.3, 0), 1);
  assert.equal(beerLambertTransmittance(-1, 100), 1);
  assert.ok(Math.abs(beerLambertTransmittance(0.03, 25) * beerLambertTransmittance(0.03, 35)
    - beerLambertTransmittance(0.03, 60)) < 1e-12);
});

test('vacuum and disabled atmosphere submit no rendering and cannot reuse a stale illuminated history', () => {
  const h = setup();
  h.pass.render(h.depth, h.camera);
  assert.equal(h.pass.active, true);
  h.pass.setMedia([]); h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 1); assert.equal(h.pass.active, false);
  assert.equal(h.pass.getDiagnostics().historyValid, false);
  h.pass.setMedia([h.medium]); h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).history, 0);
  h.pass.setEnabled(false); h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 2); assert.equal(h.pass.active, false);
  const u = createAtmosphereCompositeUniforms(); h.pass.bindComposite(u, h.depth, h.camera);
  assert.equal(u.uNocturneAtmosphere.value, 0);
  h.pass.dispose();
});

test('current-frame work admission agrees with draws across medium and enable transitions', () => {
  const h = setup();
  assert.equal(h.pass.hasRenderWork(h.depth, h.camera), true);
  assert.equal(h.renderer.draws.length, 0, 'checking admission never submits or warms the pass');
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 1);

  h.pass.setMedia([]);
  assert.equal(h.pass.hasRenderWork(h.depth, h.camera), false,
    'a formerly active pass becomes empty in this frame');
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 1);
  assert.equal(h.pass.getDiagnostics().historyValid, false,
    'the empty invocation still retires illuminated history');

  for (const invalid of [{ ...h.medium, enabled: false }, { ...h.medium, density: 0 },
    { ...h.medium, radii: new THREE.Vector3(0, 50, 100) }]) {
    h.pass.setMedia([invalid]);
    assert.equal(h.pass.hasRenderWork(h.depth, h.camera), false);
    h.pass.render(h.depth, h.camera);
    assert.equal(h.renderer.draws.length, 1);
  }
  h.pass.setMedia([h.medium]);
  h.pass.setEnabled(false);
  assert.equal(h.pass.hasRenderWork(h.depth, h.camera), false);
  h.pass.setEnabled(true);
  assert.equal(h.pass.hasRenderWork(null, h.camera), false);
  assert.equal(h.pass.hasRenderWork(h.depth, null), false);
  assert.equal(h.pass.hasRenderWork(h.depth, h.camera), true,
    'the first newly active frame is admitted, without waiting for a previous draw');
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 2);
  h.pass.dispose();
  assert.equal(h.pass.hasRenderWork(h.depth, h.camera), false);
});

test('steady scenes reuse bounded targets/materials; changed sources and camera cuts reject history', () => {
  const h = setup({ quality: 'integrated' });
  const resources = h.pass.contextLossResources();
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws[0].history, 0);
  h.pass.render(h.depth, h.camera);
  assert.ok(h.renderer.draws[1].history > 0);
  h.light.intensity *= 2;
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws[2].history, 0);
  h.pass.render(h.depth, h.camera);
  h.camera.position.x += 100; h.camera.updateMatrixWorld();
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).history, 0);
  assert.equal(h.pass.getDiagnostics().historyReason, 'camera-cut-or-projection');
  for (let i = 0; i < 60; i++) h.pass.render(h.depth, h.camera);
  assert.deepEqual(h.pass.contextLossResources(), resources);
  const targets = new Set(h.renderer.draws.map((d) => d.target));
  assert.equal(targets.size, 2);
  for (const target of targets) {
    const [scatter, depth] = target.textures;
    assert.equal(scatter.format, THREE.RGBAFormat);
    assert.equal(depth.format, THREE.RGFormat);
    assert.equal(depth.type, THREE.HalfFloatType);
    assert.equal(depth.minFilter, THREE.NearestFilter);
    assert.equal(depth.magFilter, THREE.NearestFilter);
  }
  assert.equal(h.pass.getDiagnostics().estimatedTargetBytes, 2 * 160 * 90 * 12);
  assert.equal(new Set(h.renderer.draws.map((d) => d.material)).size, 1);
  assert.equal(h.pass.getDiagnostics().width, 160);
  assert.equal(h.pass.getDiagnostics().height, 90);
  assert.equal(h.renderer.autoClear, true);
  assert.equal(h.renderer.getRenderTarget(), null);
  h.pass.dispose();
});

test('input caps, disabled sources and source records are respected without writing authored data', () => {
  const h = setup();
  const media = Array.from({ length: 16 }, (_, i) => ({ ...h.medium, id: `medium-${i}` }));
  media[0] = { ...h.medium, radii: new THREE.Vector3(0, 10, 10) };
  const lights = Array.from({ length: 20 }, () => h.light.clone());
  lights[0].intensity = 0;
  const serialized = JSON.stringify(media);
  h.pass.setMedia(media); h.pass.setLights(lights);
  h.pass.render(h.depth, h.camera, new THREE.Vector2(0.7, 0.7));
  assert.equal(h.renderer.draws[0].media, NOCTURNE_MEDIA_CAP);
  assert.equal(h.renderer.draws[0].lights, NOCTURNE_SCATTER_LIGHT_CAP);
  assert.deepEqual(h.renderer.draws[0].scales, [0.7, 0.7]);
  assert.equal(JSON.stringify(media), serialized);
  h.pass.dispose();
});

test('switching post routes at equal sizes rejects history from a different scene depth source', () => {
  const h = setup();
  const graphDepth = new THREE.DepthTexture(640, 360);
  h.pass.render(h.depth, h.camera);
  h.pass.render(h.depth, h.camera);
  assert.ok(h.renderer.draws.at(-1).history > 0);
  h.pass.render(graphDepth, h.camera);
  assert.equal(h.renderer.draws.at(-1).history, 0);
  assert.equal(h.pass.getDiagnostics().historyReason, 'depth-source-changed');
  h.pass.render(graphDepth, h.camera);
  assert.ok(h.renderer.draws.at(-1).history > 0);
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).history, 0);
  h.pass.dispose(); graphDepth.dispose();
});

test('only a ready real spotlight shadow map enables volumetric source occlusion', () => {
  const h = setup();
  h.light.castShadow = true;
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws[0].shadow, -1);
  h.light.shadow.map = new THREE.WebGLRenderTarget(256, 256);
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws[1].shadow, 0);
  assert.equal(h.pass.getDiagnostics().shadowMode, 'one-selected-spot-pcf');
  h.light.shadow.map.depthTexture = new THREE.DepthTexture(256, 256);
  h.light.shadow.map.depthTexture.compareFunction = THREE.LessEqualCompare;
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).shadowEncoding, 2);
  assert.equal(h.pass.getDiagnostics().shadowEncoding, 'native-depth-comparison');
  h.light.intensity = 0; h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).shadow, -1);
  assert.equal(h.renderer.draws.at(-1).lights, 0);
  h.light.shadow.map.dispose(); h.pass.dispose();
});

test('a later strong explosion enters the bounded scatter set while the ready shadow source stays pinned', () => {
  const h = setup();
  h.light.castShadow = true; h.light.shadow.map = new THREE.WebGLRenderTarget(256, 256);
  const points = Array.from({ length: 10 }, (_, i) => {
    const light = new THREE.PointLight(0xffffff, 100 + i, 150, 2);
    light.position.set(i, 0, 0); return light;
  });
  h.pass.setLights([h.light, ...points]);
  h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.at(-1).lightIds[0], h.light.id);
  points[9].intensity = 100000;
  h.pass.render(h.depth, h.camera);
  const selected = h.renderer.draws.at(-1).lightIds;
  assert.equal(selected.length, NOCTURNE_SCATTER_LIGHT_CAP);
  assert.equal(selected[0], h.light.id);
  assert.ok(selected.includes(points[9].id), 'stable slot order cannot hide a powerful late-slot event');
  h.light.shadow.map.dispose(); h.pass.dispose();
});

test('lost-context teardown clears references without dispatching stale GPU disposal events', () => {
  const h = setup(); let events = 0;
  for (const resource of h.pass.contextLossResources()) resource.addEventListener('dispose', () => { events++; });
  h.pass.render(h.depth, h.camera);
  h.pass.dispose({ disposeGpu: false });
  assert.equal(events, 0);
  assert.equal(h.pass.active, false);
  assert.equal(h.pass.getDiagnostics().targets, 0);
  assert.equal(h.pass.render(h.depth, h.camera), null);
});

test('quality changes resize history without material variants; disposal is idempotent', () => {
  const h = setup({ quality: 'integrated' });
  const material = h.pass.openingProgramMaterials()[0];
  h.pass.setQuality('high'); h.pass.setSize(1280, 720);
  assert.equal(h.pass.getDiagnostics().width, 640);
  assert.equal(h.pass.getDiagnostics().steps, 28);
  assert.equal(h.pass.openingProgramMaterials()[0], material);
  h.pass.dispose(); h.pass.dispose(); h.pass.rebuild(); h.pass.render(h.depth, h.camera);
  assert.equal(h.renderer.draws.length, 0);
  assert.equal(h.pass.getDiagnostics().targets, 0);
  assert.equal(h.pass.openingProgramMaterials().length, 0);
});

test('unsupported WebGL capabilities fail clear without advertising an unprepared shader', () => {
  const renderer = rendererFixture(false);
  const pass = createNocturneAtmosphere(renderer, 640, 360);
  assert.equal(pass.supported, false);
  assert.equal(pass.getDiagnostics().targets, 0);
  assert.equal(pass.openingProgramMaterials().length, 0);
  assert.equal(pass.render(new THREE.DepthTexture(640, 360), new THREE.PerspectiveCamera()), null);
  pass.dispose();
});

test('context rebuild re-probes float-target support and allocates once available', () => {
  let hasExtension = false;
  const renderer = rendererFixture(true);
  renderer.getContext = () => ({ getExtension: () => hasExtension ? {} : null });
  const pass = createNocturneAtmosphere(renderer, 640, 360, { quality: 'integrated' });
  try {
    assert.equal(pass.supported, false);
    assert.match(pass.getDiagnostics().unsupportedReason, /EXT_color_buffer_float/);
    hasExtension = true;
    pass.rebuild();
    assert.equal(pass.supported, true);
    assert.equal(pass.getDiagnostics().unsupportedReason, null);
    assert.ok(pass.getDiagnostics().targets > 0);
  } finally {
    pass.dispose();
  }
});
