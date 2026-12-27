import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { vfx } from '../src/render/vfx.js';
// The GPU headlight spots are gone: headlights are logical sources on the shared pool. This stub keeps the harness shape.
class HeadlightPool { constructor() { this.slots = []; } dispose() {} }
import { WeaponLightPool } from '../src/render/weapons/weaponLights.js';
import { createFlightOverheadPresentation } from '../src/render/flightOverheadPresentation.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { nocturneForScene, eventPriorityClass } from '../src/render/nocturne/bridge.js';
import { registerMaterialOwner, unregisterMaterialOwner } from '../src/render/vfx/materialDirector.js';

function harness() {
  const scene = new THREE.Scene();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 8,
    hull: 100, hullMax: 100, vel: { x: 0, z: 0 }, data: {}, flags: {} };
  const state = { mode: 'flight', simTime: 0, playerId: 1,
    entities: new Map([[1, player]]), entityList: [player],
    settings: { video: {}, accessibility: {} }, render: { scene } };
  const renderer = { shadowMap: { enabled: false, needsUpdate: false }, toneMappingExposure: 1 };
  const bus = createBus();
  const headlights = new HeadlightPool(scene);
  const runtime = new NocturneRuntime({ scene, renderer, state, headlights, bus });
  const camera = new THREE.PerspectiveCamera(60, 1.6, 1, 2000);
  camera.position.set(0, 120, 180); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const system = Object.create(vfx);
  Object.assign(system, { _scene: scene, state, _admissionSerial: 0,
    _spawnLocalXZ: { x: 0, z: 0 }, _spawnAdmissionPriority: 0.8 });
  return { scene, state, renderer, bus, headlights, runtime, camera, system };
}
function census(scene) {
  const counts = { points: 0, spots: 0, shadowSpots: 0 };
  scene.traverse(o => {
    if (o.isPointLight) counts.points++;
    if (o.isSpotLight) { counts.spots++; if (o.castShadow) counts.shadowSpots++; }
  });
  return counts;
}

test('real VFX, weapon and engine adapters share the dynamic pool two GPU points plus the constant player cone', () => {
  const h = harness();
  const expected = { points: 2, spots: 1, shadowSpots: 1 };
  assert.deepEqual(census(h.scene), expected);
  const weapons = new WeaponLightPool(h.scene);
  const overhead = createFlightOverheadPresentation(h.scene);
  assert.equal(h.system.activeEffectLights(), 0);
  assert.ok(weapons.size > 2, 'logical weapon capacity is independent of old two-light residency');
  assert.deepEqual(census(h.scene), expected);
  assert.equal(h.system._flashLight({ x: 8, z: 0 }, 0xff6010, 4, 8, 140, 0.9), true);
  h.system._decayEventLights(1 / 60);
  const weapon = weapons.spawn({ x: -10, y: 7, z: 0, color: '#51baff', intensity: 4,
    distance: 160, life: 0.18, priority: 0.9 });
  assert.ok(weapon?.registered, 'a weapon flash is a logical request on the shared pool');
  h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.some(light => light.intensity > 0), 'same-frame effects light real surfaces');
  assert.deepEqual(census(h.scene), expected);
  h.system.releaseAllEffectLights(); weapons.clear(); h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
  overhead.dispose(); weapons.dispose(); h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
  assert.equal(nocturneForScene(h.scene), null);
  assert.deepEqual(census(h.scene), { points: 0, spots: 0, shadowSpots: 0 });
});

test('normalized existing event priorities retain their gameplay meaning', () => {
  assert.equal(eventPriorityClass(0.9), 3);
  assert.equal(eventPriorityClass(0.5), 2);
  assert.equal(eventPriorityClass(0.1), 1);
  const h = harness();
  h.system._flashLight({ x: 0, z: 0 }, 0xffffff, 4, 8, 140, 0.9);
  const slot = h.system.effectSources()[0];
  assert.equal(slot.priority, 3);
  assert.ok(slot.importance >= 1.9);
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('Nocturne shadow admission starts from settings and follows later toggle changes', () => {
  const scene = new THREE.Scene();
  const renderer = { shadowMap: { enabled: false } };
  const state = { settings: { video: { nocturne: true, nocturneShadows: false } } };
  const headlights = new HeadlightPool(scene);
  const runtime = new NocturneRuntime({ scene, renderer, state, headlights });
  assert.equal(runtime.shadowConfigured, true, 'the constant player cone is shadow-capable');
  assert.equal(runtime.shadowsEnabled, false, 'default-off settings do not request a depth pass');
  assert.equal(runtime._directorOptions.shadowEnabled, false);

  state.settings.video.nocturneShadows = true;
  runtime.setEnabled(true);
  assert.equal(runtime.shadowsEnabled, true, 'the local-shadow option can be enabled live');
  assert.equal(runtime._directorOptions.shadowEnabled, true);

  state.settings.video.nocturne = false;
  runtime.setEnabled(false);
  assert.equal(runtime.shadowsEnabled, false, 'disabling Nocturne disables its shadow contribution');
  assert.equal(runtime._directorOptions.enabled, false);
  runtime.dispose();
  headlights.dispose();
});

test('material contact stays secondary while a gyre payload uses the normalized major-event priority', () => {
  const h = harness();
  const materialRoot = new THREE.Group(); h.scene.add(materialRoot);
  const contact = { active: true, x: 10, y: 8, z: 0, r: 1, g: 0.3, b: 0.1, intensity: 4, range: 100 };
  const materialOwner = { renderer: materialRoot, live: 1, contactLight: contact };
  registerMaterialOwner(materialOwner);
  h.system._syncMaterialContactLight();
  const secondary = h.system.effectSources().find(s => s.effectRole === 'living-material-contact');
  assert.equal(secondary.admissionPriority, 0.24);
  assert.equal(secondary.priority, 1);
  assert.equal(secondary.importance, 1.24);
  h.system._gyreSnareFx = { payloadLight: { ...contact, color: '#ffa366' } };
  h.system._updateGyrePayloadLight();
  const major = h.system.effectSources().find(s => s.effectRole === 'gyre-payload');
  assert.equal(major.admissionPriority, 0.9);
  assert.equal(major.priority, 3);
  assert.equal(major.importance, 1.9);
  assert.deepEqual(census(h.scene), { points: 2, spots: 1, shadowSpots: 1 });
  unregisterMaterialOwner(materialOwner); materialRoot.removeFromParent();
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('VFX teardown retires logical sources before reinitialization in the same renderer', () => {
  const h = harness();
  const beforeEvents = h.runtime.registry.size;
  h.system._flashLight({ x: 0, z: 0 }, 0xffffff, 4, 8, 140, 0.9);
  const oldSource = h.system.effectSources()[0];
  h.system.destroy();
  assert.equal(oldSource.registered, false);
  assert.equal(h.runtime.registry.size, beforeEvents);
  const next = Object.create(vfx);
  Object.assign(next, { _scene: h.scene, state: h.state, _admissionSerial: 0 });
  assert.equal(next.activeEffectLights(), 0);
  h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
  next.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('retiring an old bridge generation cannot dispose its replacement', () => {
  const h = harness();
  const old = h.runtime.createLight('fixture:reused', 'point', { priority: 3 });
  old.dispose();
  const replacement = h.runtime.createLight('fixture:reused', 'point', { priority: 3 });
  assert.notEqual(replacement, old);
  replacement.position.set(10, 8, 0); replacement.intensity = 8000;
  old.dispose();
  assert.equal(h.runtime.registry.get('fixture:reused'), replacement._nocturneSource);
  h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.some(light => light.intensity > 0));
  replacement.dispose();
  assert.equal(h.runtime.registry.get('fixture:reused'), null);
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('manual lighting controls apply to an immediate flush and respect the saved preference', () => {
  const h = harness();
  const effect = h.runtime.createLight('fixture:toggle', 'point', { priority: 3 });
  effect.position.set(10, 8, 0); effect.intensity = 8000;
  h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.some(light => light.intensity > 0));
  const settings = JSON.stringify(h.state.settings);
  h.runtime.setEnabled(false); h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
  h.runtime.setEnabled(true); h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.some(light => light.intensity > 0));
  assert.equal(JSON.stringify(h.state.settings), settings, 'render-only A/B does not write player preferences');
  h.state.settings.video.nocturne = false;
  h.runtime.setEnabled(false); h.runtime.setEnabled(true); h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
  assert.equal(effect.intensity, 8000, 'logical emitter remains authored while contribution is disabled');
  assert.deepEqual(census(h.scene), { points: 2, spots: 1, shadowSpots: 1 });
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('actual save, game and sector boundaries clear transient light without removing GPU residency', () => {
  const h = harness();
  const effect = h.runtime.createLight('fixture:boundary-event', 'point', { priority: 3 });
  effect.position.set(10, 8, 0); effect.intensity = 8000; effect.distance = 140;
  for (const event of ['save:restoring', 'game:new', 'game:exitToMenu', 'sector:exit']) {
    effect.intensity = 8000;
    h.runtime.flush(h.camera);
    assert.ok(h.runtime.pointLights.some(light => light.intensity > 0));
    h.bus.emit(event, {});
    assert.equal(effect.intensity, 0, event);
    assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
    assert.deepEqual(census(h.scene), { points: 2, spots: 1, shadowSpots: 1 });
  }
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('exiting to menu retires VFX CPU envelopes before the next light update', () => {
  const h = harness();
  h.system.bus = h.bus;
  h.system._subs = [];
  h.system._subscribe();
  assert.equal(h.system._flashLight({ x: 8, z: 0 }, 0xff6010, 4, 2, 140, 0.9), true);
  h.system._decayEventLights(1 / 60);
  const slot = h.system.effectSources()[0];
  assert.ok(slot?.intensity > 0);
  h.runtime.flush(h.camera);
  assert.ok(h.runtime.pointLights.some(light => light.intensity > 0));

  h.state.mode = 'menu';
  h.bus.emit('game:exitToMenu', {});
  assert.equal(slot.registered, false);
  assert.equal(slot.gain, 0);
  assert.equal(h.system.activeEffectLights(), 0);
  assert.equal(h.system._decayEventLights(1 / 60), false);
  h.runtime.flush(h.camera);
  assert.equal(h.runtime.registry.get(slot.id), null);
  assert.ok(h.runtime.pointLights.every(light => light.intensity === 0));
  assert.deepEqual(census(h.scene), { points: 2, spots: 1, shadowSpots: 1 });
  h.system.destroy(); h.runtime.dispose(); h.headlights.dispose();
});

test('retained runtime handles release old world references and dispose only once', () => {
  for (const disposeGpu of [true, false]) {
    const h = harness();
    const root = new THREE.Group(); h.scene.add(root);
    const meshes = new Map([[1, root]]);
    const membrane = { toLocal(source, out) { out.x = source.x; out.z = source.z; return out; } };
    h.runtime.prepare(1 / 60, h.camera, membrane, meshes);
    assert.ok(h.runtime.headlights._chosen.includes(h.state.entities.get(1)));
    h.runtime.clear();
    assert.ok(h.runtime.headlights._chosen.every(entity => entity === null), 'boundary clears candidate ownership');
    h.runtime.prepare(1 / 60, h.camera, membrane, meshes);
    assert.equal(h.runtime._options.meshes, meshes);
    assert.ok(h.runtime.headlights._chosen.includes(h.state.entities.get(1)));

    let pointDisposals = 0, mapDisposals = 0;
    for (const light of h.runtime.pointLights) light.dispose = () => pointDisposals++;
    h.runtime.dispose({ disposeGpu });
    h.runtime.dispose({ disposeGpu: true });
    assert.equal(pointDisposals, disposeGpu ? 2 : 0, 'a later dispose cannot enter a retired GPU generation');
    assert.equal(mapDisposals, 0, 'the local cone allocates no shadow map before its first enabled depth pass');
    // 4ef57a32f2 ("Flight renders through the post graph...") deleted the old
    // this.bloom field outright (attachPost now takes the post graph); 'graph'
    // below is its successor reference.
    for (const key of ['scene', 'state', 'renderer', 'gpu', 'graph', 'shadowLight', 'atmosphere']) {
      assert.equal(h.runtime[key], null, `retired ${key} reference`);
    }
    assert.equal(h.runtime._options.meshes, null);
    assert.equal(h.runtime._options.camera, null);
    assert.equal(h.runtime._directorOptions.renderer, null);
    assert.equal(h.runtime._lightInputs.length, 0);
    assert.equal(h.runtime.pointLights.length, 0);
    assert.equal(h.runtime.headlights.rows.length, 0);
    assert.equal(h.runtime.headlights._chosen.length, 0);
    assert.equal(h.runtime.headlights.registry, null);
    assert.equal(h.runtime.registry.size, 0);
    assert.equal(nocturneForScene(h.scene), null);
    assert.equal(h.runtime.getDiagnostics().enabled, false);
    let retiredBoundaryCalls = 0;
    h.runtime.clear = () => retiredBoundaryCalls++;
    h.bus.emit('game:exitToMenu', {});
    assert.equal(retiredBoundaryCalls, 0, 'old runtime no longer subscribes');
    h.system.destroy(); h.headlights.dispose({ disposeGpu }); root.removeFromParent();
  }
});

test('live prepare advances once and VFX publishes through the zero-time flush', () => {
  const h = harness();
  h.state.tick = 1;
  h.system.init({ state: h.state, bus: h.bus, helpers: {} });
  const steps = [];
  const update = h.runtime.director.update.bind(h.runtime.director);
  h.runtime.director.update = (dt, ...args) => { steps.push(dt); return update(dt, ...args); };
  h.system._flashLight({ x: 1, z: 0 }, 0xffffff, 4, 8, 140, 0.95);
  const [source] = h.system.effectSources();
  h.runtime.prepare(1 / 60, h.camera, null, new Map());
  h.system.update(1 / 60);
  h.runtime.flush(h.camera);
  assert.deepEqual(steps, [1 / 60, 0]);
  assert.equal(source.age, 1 / 60);
  assert.ok(h.runtime.pointLights.some(l => l.intensity > 0));
  h.bus.emit('save:restoring', {});
  h.runtime.flush(h.camera);
  assert.equal(source.registered, false);
  assert.equal(h.system.activeEffectLights(), 0);
  h.system.destroy(); h.runtime.dispose();
});

test('bow reflectors fit the player skin once, stay on the projector and yield to an authored socket', () => {
  const { runtime, scene, camera } = harness();
  const root = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(16, 6, 32), new THREE.MeshStandardMaterial());
  root.userData.hull = hull;
  root.add(hull); scene.add(root);
  root.position.set(95, 7, -180); root.rotation.y = .83;
  const membrane = { toLocal(p, q) { return Object.assign(q, p); } };
  const meshes = new Map([[1, root]]);
  const { lantern, playerHeadlight } = runtime;
  const before = census(scene);
  try {
    runtime.prepare(.25, camera, membrane, meshes);
    assert.ok(lantern.visible && lantern.parent === scene);
    assert.deepEqual(census(scene), before);
    const seat = root.worldToLocal(lantern.position.clone());
    assert.ok(seat.x > 8 && seat.x < 9, 'wings are twice as wide as the body is long');
    assert.ok(lantern.position.distanceTo(playerHeadlight.position) < 1e-8);
    const lens = lantern.geometry.attributes.color;
    const peak = Math.max(...lens.array);
    const housing = lens.array[0];
    camera.position.copy(playerHeadlight.target.position);
    runtime.prepare(.25, camera, membrane, meshes);
    assert.ok(Math.max(...lens.array) > peak * 1.5, 'light catches the camera looking into the cups');
    assert.equal(lens.array[0], housing);
    hull.raycast = () => assert.fail('refitted a live socket');
    root.rotation.set(.38, -1.61, -.09);
    root.position.set(-36, 13, 429);
    runtime.prepare(.1, camera, membrane, meshes);
    assert.ok(root.localToWorld(seat).distanceTo(lantern.position) < 1e-8);
    assert.ok(lantern.position.distanceTo(playerHeadlight.position) < 1e-8);
    assert.ok(playerHeadlight.target.position.y < playerHeadlight.position.y);
    runtime.prepare(.1, camera, membrane, meshes, false);
    assert.equal(lantern.visible, false);
    const socket = new THREE.Group();
    socket.name = 'HOOK_HEADLIGHT'; socket.position.x = 11;
    const carrier = new THREE.Group();
    carrier.position.z = 1.5; carrier.rotation.z = .18;
    hull.add(carrier); carrier.add(socket); root.userData.__socketCache = new Map();
    scene.updateMatrixWorld(true);
    carrier.matrixAutoUpdate = socket.matrixAutoUpdate = false;
    runtime.prepare(.1, camera, membrane, meshes);
    assert.equal(lantern.visible, false);
    assert.ok(socket.getWorldPosition(seat).distanceTo(playerHeadlight.position) < 1e-8);
    root.position.set(82, 6, -762); hull.rotation.set(.7, 0, -.46, 'ZYX');
    runtime.prepare(.016, camera, membrane, meshes);
    scene.updateMatrixWorld(true);
    assert.ok(socket.getWorldPosition(seat).distanceTo(playerHeadlight.position) < 1e-8);
    const axis = new THREE.Vector3(1, 0, 0).transformDirection(socket.matrixWorld);
    assert.ok(axis.dot(playerHeadlight.target.position.clone().sub(playerHeadlight.position).normalize()) > .99999);
    runtime.clear();
    assert.equal(playerHeadlight.intensity, 0);
  } finally {
    runtime.dispose();
    hull.geometry.dispose(); hull.material.dispose();
  }
  assert.ok(!lantern.parent);
});

test('the dipped projector rides the scaled hull through a bank, climb and centre gun refit', () => {
  const { runtime, scene, state, camera } = harness();
  const { lantern, playerHeadlight: light, headlights: { look } } = runtime;
  const root = new THREE.Group(), hull = new THREE.Group();
  const skin = new THREE.Mesh(new THREE.BoxGeometry(1.6, .6, 1), new THREE.MeshStandardMaterial());
  scene.add(root); root.add(hull); root.userData.hull = hull;
  hull.add(skin); hull.scale.setScalar(10);
  state.camera = { zoomView: 'racing' };
  const meshes = new Map([[1, root]]), membrane = { toLocal: (p, out) => Object.assign(out, p) };
  const draw = () => runtime.prepare(.1, camera, membrane, meshes);
  const dip = look.aimHeight - look.height;
  try {
    root.rotation.y = .77; hull.rotation.set(.68, 0, .54, 'ZYX');
    draw();
    const seat = hull.worldToLocal(lantern.position.clone());
    assert.ok(seat.x > .8 && seat.x < .85 && seat.y > 0 && Math.abs(seat.z) < 1e-8);
    const barrel = new THREE.Group();
    barrel.userData.pylonFit = 0;
    const steel = new THREE.Mesh(skin.geometry, skin.material);
    steel.position.set(.85, .042, 0); steel.scale.set(.2, .1, .2);
    barrel.add(steel); hull.add(barrel);
    root.userData.fittedGuns = [{ tip: [1.01, .042, 0], width: .2 }];
    draw();
    hull.worldToLocal(seat.copy(lantern.position));
    assert.ok(seat.y < 0 && seat.x > .8 && seat.x < .85, 'the lamp clears the gun and stays on the skin');
    skin.raycast = () => assert.fail('repeated the fit for a pose change');
    for (const pitch of [.54, -.54, 0]) {
      root.position.set(-120, 12, -888); root.rotation.y += .6;
      hull.position.set(.4, pitch, -.1);
      hull.rotation.set(-.68, 0, pitch, 'ZYX');
      draw();
      assert.ok(hull.localToWorld(seat.clone()).distanceTo(light.position) < 1e-8);
      assert.ok(lantern.position.distanceTo(light.position) < 1e-8);
      const nose = new THREE.Vector3(1, 0, 0).transformDirection(hull.matrixWorld);
      assert.ok(nose.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(lantern.quaternion)) > .99999);
      const beam = light.target.position.clone().sub(light.position);
      assert.ok(Math.abs(beam.y - (look.aimDistance * Math.sin(pitch) + dip * Math.cos(pitch))) < 1e-8);
      assert.ok(beam.angleTo(nose) < look.angle * (1 - look.penumbra), 'the flight path stays in the bright cone');
    }
    state.camera.zoomView = 'overhead'; hull.rotation.z = .54;
    draw();
    assert.ok(Math.abs(light.target.position.y - light.position.y - dip) < 1e-8);
  } finally {
    runtime.dispose(); skin.geometry.dispose(); skin.material.dispose();
  }
});

test('a solar pass cannot cancel the bow projector and the laptop profile can skip all live maps', () => {
  const { runtime, scene, renderer, state, camera } = harness();
  const video = state.settings.video;
  const membrane = { toLocal(p,q) { return Object.assign(q,p); } };
  video.nocturneQuality='integrated';
  video.nocturneShadows=true;
  const lamp=runtime.playerHeadlight;
  try {
    runtime.prepare(.1,camera,membrane,new Map());
    assert.ok(lamp.intensity>0);
    renderer.shadowMap.needsUpdate=false;
    runtime.flush(camera);
    assert.equal(lamp.shadow.needsUpdate,true);
    assert.equal(renderer.shadowMap.needsUpdate,true);
    lamp.shadow.needsUpdate=renderer.shadowMap.needsUpdate=false;
    runtime.prepare(.016,camera,membrane,new Map());
    runtime.flush(camera);
    assert.equal(lamp.shadow.needsUpdate,false,'reuse the first depth image');
    assert.equal(renderer.shadowMap.needsUpdate,false);
    video.nocturneShadows=false;
    runtime.prepare(.23,camera,membrane,new Map());
    runtime.flush(camera);
    assert.equal(lamp.shadow.intensity,0);
    assert.equal(lamp.shadow.needsUpdate,false);
    assert.equal(renderer.shadowMap.needsUpdate,false);
    assert.equal(runtime.getDiagnostics().projectorUpdates,1);
    assert.equal(lamp.parent,scene);
  } finally {
    runtime.dispose();
  }
});

test('suspended metal only enters a wreck passage or an active hazard and follows the live burn', () => {
  const { runtime, scene, camera, state } = harness();
  const membrane = { toLocal(p, q) { q.x=p.x-4096; q.z=p.z+8192; } };
  const present = () => runtime.prepare(.016,camera,membrane,new Map());
  const dust = runtime.fragments;
  try {
    present();
    assert.ok(!dust.mesh);
    const zone = { id:'hazard_ashfall_burn', type:'radiation', center:{ x:4118,z:-8152 }, radius:840,
      intensity:.8, intensityScale:1 };
    state.world = { currentSectorId:'sector_ashfall_reach', activeSector:{ hazards:[zone] } };
    present();
    const mesh = dust.mesh;
    assert.ok(mesh?.visible && mesh.parent.parent===scene && mesh.material.isMeshBasicMaterial);
    assert.deepEqual(mesh.position.toArray(),[22,0,40]);
    const full = mesh.geometry.drawRange.count;
    assert.ok(full > 0 && full <= 4*3*320);
    zone.center.x += 3;
    zone.intensityScale=.15;
    present();
    assert.ok(dust.mesh === mesh && mesh.position.x===25);
    assert.ok(mesh.geometry.drawRange.count < full && mesh.geometry.drawRange.count > 0);
    state.world.currentSectorId = 'sector_sedna_dark';
    present();
    assert.ok(!mesh.parent && dust.mesh.material.isMeshStandardMaterial && dust.mesh.receiveShadow);
    state.settings.video.nocturneAtmosphere = false;
    present();
    assert.ok(!dust.mesh.visible);
    const volume = { center:new THREE.Vector3(110,8,90) };
    const content = { wreck:{ volume }, media:[volume] };
    dust.update(state,content,camera,membrane,true,true);
    assert.ok(dust.mesh.visible && dust.mesh.receiveShadow);
    assert.deepEqual(dust.mesh.position.toArray(),[110,8,90]);
    const batch=dust.mesh;
    content.media.length=0;
    state.world.currentSectorId='sector_ceres_belt';
    dust.update(state,content,camera,membrane,true,false);
    assert.equal(batch.visible,false);
    runtime.clear();
    assert.ok(!batch.parent && !dust.mesh);
  } finally { runtime.dispose(); }
});
