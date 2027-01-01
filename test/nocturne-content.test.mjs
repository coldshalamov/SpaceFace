import assert from 'node:assert/strict';
import test from 'node:test';
import { BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, ShaderLib, SphereGeometry, Vector3, Texture } from 'three';
import { NocturneHeadlightSources } from '../src/render/nocturne/headlightSources.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';
import { NocturneContent, resolveNocturneArchetype, validateNocturneLightMetadata, validateNocturneMediumMetadata } from '../src/render/nocturne/content.js';
import { NocturneProbes, installNocturneProbeShader, sampleNocturneDiffuseProbe } from '../src/render/nocturne/probes.js';
import { readFile } from 'node:fs/promises';
import { evaluateShadeRegions } from '../src/render/nocturne/shadeRegions.js';
import { WRECK_LIGHT_LAYOUTS } from '../src/render/nocturne/wreckLightLayout.js';
import { decodeWreckLighting, mountWreckLighting } from '../src/render/nocturne/wreckLightField.js';
import { NOCTURNE_COMPOSITIONS } from '../src/data/nocturneLighting.js';

const membrane = { toLocal(position, out) { out.x = position.x - 1000; out.z = position.z - 2000; return out; } };
function rig() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1.5, 1, 2000);
  camera.position.set(0, 180, 180); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 1000, z: 2000 }, data: {}, hull: 100, hullMax: 100 };
  const state = { playerId: 1, entities: new Map([[1, player]]), entityList: [player], simTime: 1 };
  const meshes = new Map();
  const registry = new NocturneRegistry();
  const content = new NocturneContent(registry);
  function add(entity, names = ['SOCKET_Light_Gantry', 'SOCKET_Light_Furnace', 'SOCKET_Light_Work']) {
    const root = new Group();
    root.position.set(entity.pos.x - 1000, 0, entity.pos.z - 2000);
    for (let i = 0; i < names.length; i++) { const node = new Group(); node.name = names[i]; node.position.set(i * 15 - 15, 20, i * 8); root.add(node); }
    scene.add(root); meshes.set(entity.id, root); state.entities.set(entity.id, entity); state.entityList.push(entity);
    return root;
  }
  function update(dt = 0.25) { content.update(state, dt, membrane, { meshes, camera }); registry.tick(dt); }
  return { scene, camera, player, state, meshes, registry, content, add, update };
}
const station = (id = 2, x = 1040) => ({ id, type: 'station', alive: true, pos: { x, z: 2000 }, radius: 70, hull: 100, hullMax: 100, data: { archetypeGlb: 'place_station_foundry' } });

test('actual model sockets bind real sources and track animated, scaled parents without sim writes', () => {
  const r = rig(); const entity = station();
  Object.freeze(entity.data); Object.freeze(entity.pos); Object.freeze(entity);
  const root = r.add(entity);
  root.scale.setScalar(2); root.rotation.y = Math.PI / 2;
  r.update();
  const source = r.registry.get('nocturne:entity:2:gantry');
  assert.ok(source?.enabled);
  const socket = root.getObjectByName('SOCKET_Light_Gantry');
  const expected = socket.getWorldPosition(new Vector3());
  assert.ok(source.position.distanceTo(expected) < 1e-9);
  socket.position.x += 9;
  r.update(0.016);
  assert.ok(source.position.distanceTo(socket.getWorldPosition(expected)) < 1e-9);
  assert.equal(entity.data.archetypeGlb, 'place_station_foundry');
  assert.equal(r.content.media.length, 1);
  assert.equal(r.content.compositionId, 'industrial');
  r.content.dispose();
});

test('emitter pose resolves one world transform per socket update', () => {
  const r = rig(); const root = r.add(station());
  root.rotation.y = .6; root.scale.set(1.3, .8, 1.7); r.update();
  const source = r.registry.get('nocturne:entity:2:gantry');
  const initialPosition = source.position.clone(), initialTarget = source.target.clone();
  const socket = root.getObjectByName('SOCKET_Light_Gantry');
  const update = socket.updateWorldMatrix; let calls = 0;
  socket.updateWorldMatrix = function (...args) { calls++; return update.apply(this, args); };
  r.update(.016);
  assert.equal(calls, 1, 'localToWorld owns its world-matrix update');
  const expected = socket.getWorldPosition(new Vector3());
  assert.ok(source.position.distanceTo(expected) < 1e-9);
  assert.ok(source.position.distanceTo(initialPosition) < 1e-9);
  assert.ok(source.target.distanceTo(initialTarget) < 1e-9);
  const stubPosition = new Vector3(3, 4, 5); let stubUpdates = 0;
  const stub = { position: stubPosition, updateWorldMatrix() { stubUpdates++; } };
  const stubSource = { type: 'point', position: new Vector3(), target: new Vector3() };
  r.content._pose({ root: null }, { socket: stub, source: stubSource, definition: {} }, membrane);
  assert.equal(stubUpdates, 1); assert.deepEqual(stubSource.position.toArray(), [3, 4, 5]);
  for (const useSocket of [true, false]) {
    // A real Object3D may override localToWorld without updating its matrix.
    const custom = new Group(); let customUpdates = 0; let currentOffset = 0;
    custom.updateWorldMatrix = () => { customUpdates++; currentOffset = 23; };
    custom.localToWorld = point => { point.x += currentOffset; return point; };
    const customSource = { type: 'point', position: new Vector3(), target: new Vector3() };
    r.content._pose({ root: useSocket ? null : custom },
      { socket: useSocket ? custom : null, source: customSource, definition: {} }, membrane);
    assert.equal(customUpdates, 1); assert.equal(customSource.position.x, 23);
  }
  r.content.dispose();
});

test('power loss immediately extinguishes fixtures and probe contribution; repair restores it', () => {
  const r = rig(); const entity = station(); r.add(entity); r.update();
  const before = r.registry.size;
  assert.ok(r.content.probes.count > 0);
  entity.data.powered = false; r.update(0.016);
  assert.ok(r.registry.sources.every((s) => !s.enabled && s.gain === 0));
  assert.equal(r.content.probes.uniforms.sfNocturneProbeCount.value, 0);
  assert.equal(r.content.media.length, 0);
  entity.data.powered = true; entity.hull = 50; r.update(0.016);
  assert.equal(r.registry.size, before);
  assert.ok(r.registry.sources.some((s) => s.gain > 0 && s.gain < 1));
  entity.hull = 100; r.update(0.016);
  assert.ok(r.registry.sources.every((s) => s.gain === 1));
  r.content.dispose();
});

test('a dark mesh or missing named authored socket never invents a light at its origin', () => {
  const r = rig(); const entity = station(); const root = r.add(entity, []);
  root.add(new Mesh(new SphereGeometry(5, 8, 6), new MeshStandardMaterial({ color: 0x555555 })));
  r.update();
  assert.equal(r.registry.size, 0);
  root.userData.nocturne = { lights: [{ id: 'bad', profile: 'sodium', socket: 'DOES_NOT_EXIST' }] };
  r.content.invalidateRoot(root); r.update();
  assert.equal(r.registry.size, 0);
  assert.ok(r.content.diagnostics.missingEmitters > 0);
  r.content.dispose();
});

test('automatic lamp fallback uses visible emissive geometry, not radius-based imaginary bulbs', () => {
  const r = rig(); const entity = station(); const root = r.add(entity, []);
  const colors = [0xffb45e, 0xff702b, 0x75c8ff];
  for (let i = 0; i < 3; i++) {
    const mesh = new Mesh(new SphereGeometry(2, 8, 6), new MeshStandardMaterial({ emissive: colors[i], emissiveIntensity: 2 }));
    mesh.position.set(i * 13, 8, -9); root.add(mesh);
  }
  r.update();
  assert.equal(r.registry.size, 3);
  const x = r.registry.sources.map((s) => s.position.x).sort((a, b) => a - b);
  assert.deepEqual(x, [40, 53, 66]);
  r.content.dispose();
});

test('a fused yard draw lights the gantry-side lens and keeps its local seat through motion', () => {
  const r = rig(), root = r.add(station(), []);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    -9, 0, 0, -7, 0, 0, -8, 3, 0,
     7, 0, 0,  9, 0, 0,  8, 3, 0,
  ], 3));
  geometry.setIndex([3, 4, 5, 0, 1, 2]);
  geometry.computeBoundingSphere();
  const lamps = new Mesh(geometry, new MeshStandardMaterial({ emissive: 0xffb45e }));
  lamps.scale.set(-2, 3, 1);
  root.rotation.y = Math.PI / 2;
  root.add(lamps);
  try {
    r.update();
    assert.equal(r.registry.size, 1);
    const source = r.registry.get('nocturne:entity:2:gantry');
    const expected = () => lamps.localToWorld(new Vector3(8, 1, 0));
    assert.ok(source.position.distanceTo(expected()) < 1e-6);
    lamps.position.y += 5;
    root.rotation.y = 0;
    r.update(.016);
    assert.ok(source.position.distanceTo(expected()) < 1e-6);
    assert.equal(r.registry.sources[0], source);
  } finally {
    r.content.dispose(); geometry.dispose(); lamps.material.dispose();
  }
});

test('47-A emergency lamps separate during streaming, then track the visible hulk lenses', async t => {
  const { light47aOpeningLandmarks } = await import('../src/core/newGameBoot.js');
  const r = rig();
  const carrier = { ...station(), type: 'wreck', radius: 92, data: { scenarioActorId: 'carrier_wreck_bourse' } };
  const spindle = { ...station(3), type: 'payload', radius: 10, data: { scenarioActorId: 'evidence_spindle_47a' } };
  light47aOpeningLandmarks({ carrier, spindle });
  const root = r.add(carrier, []), can = r.add(spindle, []);
  const lens = new SphereGeometry(.2, 6, 4);
  const glass = new MeshStandardMaterial({ emissive: 0xffa538 });
  t.after(() => { r.content.dispose(); lens.dispose(); glass.dispose(); });
  const fore = () => r.registry.get('nocturne:entity:2:warning_fore');
  const aft = () => r.registry.get('nocturne:entity:2:warning_aft');
  const mark = () => r.registry.get('nocturne:entity:3:mark');
  r.meshes.delete(carrier.id);
  carrier.rot = Math.PI / 2;
  r.update();
  assert.ok(fore().position.z > 50 && aft().position.z < -50);
  r.meshes.set(carrier.id, root);
  root.rotation.y = -carrier.rot;
  r.update();
  assert.ok(fore().position.distanceTo(aft().position) > 100);
  assert.equal(mark().color.getHex(), 0xffc27a);
  function bulb(parent, name, x) {
    const node = new Mesh(lens, glass);
    node.name = name; node.position.x = x;
    parent.add(node);
    return node;
  }
  const red = bulb(root, 'LOD0_HOOK_NAV_PORT', 8);
  bulb(root, 'LOD0_Beacon_Amber', -76);
  const low = bulb(root, 'LOD1_HOOK_NAV_PORT', 6);
  low.visible = false;
  bulb(can, 'LOD0_Beacon_Amber', 4);
  root.rotation.y = Math.PI / 2;
  r.update();
  assert.ok(fore().position.distanceTo(red.getWorldPosition(new Vector3())) < 1e-5);
  assert.equal(aft().position.z, 76);
  assert.equal(mark().position.x, 44);
  assert.equal(mark().color.getHex(), 0xffc27a);
  assert.equal(mark().intensity, 260);
  red.visible = false; low.visible = true;
  r.update();
  assert.ok(fore().position.distanceTo(low.getWorldPosition(new Vector3())) < 1e-5);
  assert.equal(r.registry.size, 3);
});

test('a gate collar wraps an empty lane and the two lamps follow opposing tips', t => {
  const r = rig(), root = r.add({ ...station(), type: 'gate', data: {} }, []);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([
    -1, -1, -40, 1, -1, -40, 0, 2, -40,
    -1, -1, 40, 1, -1, 40, 0, 2, 40,
    -1, 40, -1, 1, 40, -1, 0, 40, 2,
    -1, -40, -1, 1, -40, -1, 0, -40, 2,
  ], 3));
  geometry.computeBoundingSphere();
  const material = new MeshStandardMaterial({ emissive: 0x61e5ff });
  const ring = new Mesh(geometry, material);
  root.add(ring);
  const lens = new SphereGeometry(.5, 6, 4);
  lens.computeBoundingSphere();
  t.after(() => { r.content.dispose(); geometry.dispose(); lens.dispose(); material.dispose(); });
  r.update();
  const light = id => r.registry.get('nocturne:entity:2:' + id);
  assert.equal(light('collar').position.z, -40);
  root.remove(ring);
  for (const z of [40, -40]) {
    const tip = new Mesh(lens, material);
    tip.position.set(0, 35, z);
    root.add(tip);
  }
  r.update();
  assert.equal(light('collar').position.z, -40);
  assert.equal(light('return').position.z, 40);
  root.children[0].position.z += 7;
  r.update(.016);
  assert.equal(light('return').position.z, 47);
});

test('station work follows the moving tool while production heat stays off navigation lamps', t => {
  const r = rig(), root = r.add(station(), []);
  const lens = new SphereGeometry(.5, 6, 4);
  lens.computeBoundingSphere();
  t.after(() => { r.content.dispose(); lens.dispose(); for (const mesh of root.children) mesh.material.dispose(); });
  function add(name, emissive, z) {
    const node = new Mesh(lens, new MeshStandardMaterial({ emissive }));
    node.name = name;
    node.position.z = z;
    root.add(node);
    return node;
  }
  add('LOD0_Beacon_Amber', 0xffb45e, 1);
  add('LOD0_HOOK_NAV_PORT', 0xff702b, 2);
  add('LOD0_HOOK_DRIVE_CORE', 0x75c8ff, 3);
  add('LOD0_Lights_Cyan', 0x75c8ff, 4);
  const wrist = add('LOD0_MOTION_ARM1_WRIST_Lights_Cyan', 0x75c8ff, 5);
  add('LOD0_Lights_Warm', 0xffcc88, 6);
  r.update();
  assert.equal(r.registry.get('nocturne:entity:2:process').position.z, 6);
  const work = r.registry.get('nocturne:entity:2:work');
  assert.equal(work.position.z, 5);
  wrist.position.z = -9;
  r.update(.016);
  assert.equal(work.position.z, -9);
});

test('authored publication refreshes emitters beneath a stable boundary', () => {
  const r = rig(); const root = r.add(station(), []);
  const fallback = new Mesh(new SphereGeometry(2), new MeshStandardMaterial());
  const authored = new Mesh(new SphereGeometry(2), new MeshStandardMaterial({ emissive: 0xffb45e, emissiveIntensity: 2 }));
  root.add(fallback); root.userData.__socketCache = new Map();
  try {
    r.update(); assert.equal(r.registry.size, 0);
    root.remove(fallback); root.add(authored); root.userData.__socketCache = new Map();
    r.update(); assert.equal(r.registry.size, 1, 'published emissive geometry is admitted');
    const source = r.registry.sources[0];
    let traversals = 0; const traverse = root.traverse;
    root.traverse = function (...args) { traversals++; return traverse.apply(this, args); };
    r.update(); assert.equal(traversals, 0, 'unchanged boundary does not re-scan its tree');
    assert.equal(r.registry.sources[0], source);
  } finally {
    r.content.dispose(); fallback.geometry.dispose();fallback.material.dispose();
    authored.geometry.dispose();authored.material.dispose();
  }
});

test('removed and same-id rematerialized entities release old handles, never leak source residency', () => {
  const r = rig(); const entity = station(); r.add(entity); r.update();
  const old = r.registry.get('nocturne:entity:2:gantry');
  const replacement = station(); replacement.pos.x += 10;
  r.state.entityList = [r.player]; r.state.entities.delete(entity.id);
  r.add(replacement); r.update();
  assert.equal(old.registered, false);
  assert.equal(r.registry.size, 3);
  assert.notEqual(r.registry.get(old.id), old);
  replacement.alive = false; r.update(0.016);
  assert.equal(r.registry.size, 0);
  r.content.dispose();
});

test('nearby traffic does not switch off the wall beside the pilot at a busy yard', t => {
  const r = rig();
  t.after(() => r.content.dispose());
  const yard = { ...station(2, 1210), radius: 200 };
  r.add(yard);
  for (let i = 3; i < 48; ++i) {
    const ship = { ...station(i, 1030 + i), type: 'ship', data: {}, radius: 6 };
    r.add(ship, ['SOCKET_Engine']);
  }
  r.update();
  assert.equal(r.content.records.size, 32);
  assert.ok(r.registry.get('nocturne:entity:2:gantry'));
  assert.equal(r.content.media.length, 1);
  yard.pos.x += 400;
  r.update();
  assert.equal(r.content.records.has(2), false);
  assert.equal(r.content.media.length, 0);
  // Once the crowd is unbound, even a more distant visible yard gets
  // its lights back. A declared offset-only emitter also stays available.
  for (let i = 3; i < 48; ++i) r.meshes.delete(i);
  const guide = { ...station(50), data: { nocturne: { lights: [{ id: 'guide', profile: 'work_cyan', offset: [0, 3, 0] }] } } };
  r.state.entityList.push(guide);
  r.state.entities.set(guide.id, guide);
  r.update();
  assert.ok(r.registry.get('nocturne:entity:50:guide'));
  assert.ok(r.registry.get('nocturne:entity:2:gantry'));
});

test('source and media capacities stay bounded when the yard is dense', () => {
  const r = rig();
  for (let i = 2; i < 100; i++) r.add(station(i, 1000 + i * 3));
  r.update();
  assert.ok(r.content.records.size <= 32);
  assert.ok(r.registry.size <= 128);
  assert.equal(r.content.media.length, 4);
  assert.equal(r.content.probes.count, 4);
  const before = r.registry.size;
  for (let i = 0; i < 200; i++) r.update(1 / 60);
  assert.equal(r.registry.size, before);
  r.content.dispose(); assert.equal(r.registry.size, 0);
});

test('stationary light shadows invalidate when an ordinary nearby non-emitting caster moves', () => {
  const r = rig(); r.add(station());
  const rock = { id: 20, type: 'asteroid', pos: { x: 1010, z: 2000 }, radius: 10, alive: true, data: {} };
  r.state.entityList.push(rock); r.state.entities.set(20, rock);
  r.update(); const before = r.content.casterEpoch;
  r.update(); assert.equal(r.content.casterEpoch, before);
  rock.pos.x += 2; r.update(); assert.ok(r.content.casterEpoch > before);
  const afterMove = r.content.casterEpoch;
  rock.alive = false; r.update(); assert.ok(r.content.casterEpoch > afterMove);
  r.content.dispose();
});

test('vacuum and combat have no participating medium; derelict smoke requires an active source', () => {
  const r = rig(); r.update(); assert.equal(r.content.media.length, 0);
  r.state.run = { phase: 'active' }; r.update();
  assert.equal(r.content.compositionId, 'combat'); assert.equal(r.content.media.length, 0);
  const wreck = { id: 3, type: 'wreck', alive: true, pos: { x: 1030, z: 2000 }, radius: 40, data: { emergencyLight: true } };
  r.add(wreck, ['SOCKET_Light_Emergency', 'SOCKET_Reactor']); r.update();
  assert.equal(r.content.compositionId, 'derelict'); assert.equal(r.content.media.length, 0);
  wreck.data.reactorActive = true; r.update(); assert.equal(r.content.media.length, 1);
  r.content.dispose();
});

test('classification is explicit for luminous rocks/biology and all explicit opt-outs win', () => {
  assert.equal(resolveNocturneArchetype({ type: 'asteroid', data: {} }), null);
  assert.equal(resolveNocturneArchetype({ type: 'asteroid', data: { oreGlow: true } }), 'ore');
  assert.equal(resolveNocturneArchetype({ type: 'anomaly', data: { luminous: true } }), 'alien');
  assert.equal(resolveNocturneArchetype({ type: 'station', data: { lightFixture: false } }), null);
  assert.equal(resolveNocturneArchetype({ type: 'station', data: { nocturne: { profile: 'missing' } } }), null);
  assert.ok(validateNocturneLightMetadata({ profile: 'reactor', range: Infinity }).length);
  assert.ok(validateNocturneLightMetadata({ profile: 'sodium', offset: [NaN, 0, 0] }).length);
  assert.equal(validateNocturneLightMetadata({ profile: 'sodium', socket: 'SOCKET_Light_Key' }).length, 0);
});

test('probe irradiance has compact spatial support and true normal-dependent colour response', () => {
  const profile = NOCTURNE_COMPOSITIONS.industrial.probe;
  const center = new Vector3(); const radii = new Vector3(10, 10, 10);
  const front = new Vector3().fromArray(profile.direction).normalize();
  const a = sampleNocturneDiffuseProbe(center, front, center, radii, profile, new Color());
  const b = sampleNocturneDiffuseProbe(center, front.clone().negate(), center, radii, profile, new Color());
  assert.ok(a.r > b.r * 2);
  const outside = sampleNocturneDiffuseProbe(new Vector3(11, 0, 0), front, center, radii, profile, new Color());
  assert.equal(outside.r + outside.g + outside.b, 0);
  const shader = { uniforms: {}, fragmentShader: ShaderLib.standard.fragmentShader, vertexShader: ShaderLib.standard.vertexShader };
  assert.equal(installNocturneProbeShader(shader), true);
  const once = shader.fragmentShader;
  assert.equal(installNocturneProbeShader(shader), false);
  assert.equal(shader.fragmentShader, once);
});

test('packed probe uniforms preserve the shader floats across admission, reuse and clear', () => {
  const probes = new NocturneProbes();
  const shader = { uniforms: {}, fragmentShader: ShaderLib.standard.fragmentShader };
  installNocturneProbeShader(shader);
  const { uniforms } = shader;
  const uniform = (name) => uniforms[`sfNocturneProbe${name}`].value;
  const assertSlot = (name, slot, expected) => {
    const values = uniform(name);
    const offset = slot * expected.length;
    assert.ok(values instanceof Float32Array);
    assert.deepEqual(values.slice(offset, offset + expected.length), Float32Array.from(expected), name);
  };
  const profile = NOCTURNE_COMPOSITIONS.industrial.probe;
  const camera = new PerspectiveCamera();
  camera.position.set(4, 5, 6);
  camera.updateMatrixWorld(true);
  const center = new Vector3(123.456, 7, -456.789);
  const radii = new Vector3(0.5, 2, 3);
  probes.begin(camera);
  assert.equal(probes.write(center, radii, profile, 0.75), true);
  assert.equal(probes.write(center, radii, { intensity: -1, sharpness: 90 }, 1, new Vector3()), true);
  probes.end();
  assert.equal(uniform('Count'), 2);
  assert.ok(uniforms.sfNocturneViewToWorld.value.equals(camera.matrixWorld));
  assertSlot('Center', 0, center.toArray());
  assertSlot('InvRadii', 0, [1, 0.5, 1 / 3]);
  assertSlot('Direction', 0, new Vector3().fromArray(profile.direction).normalize().toArray());
  assertSlot('Color', 0, new Color(profile.color).toArray());
  assertSlot('Ambient', 0, new Color(profile.ambient).toArray());
  assertSlot('Params', 0, [profile.intensity * 0.75, profile.specular * 0.75, profile.sharpness, 1]);
  assertSlot('Direction', 1, [0, 1, 0]);
  assertSlot('Params', 1, [0, 0, 64, 1]);
  const centers = uniform('Center');
  probes.begin(camera);
  assert.equal(probes.write(center.set(10, 20, 30), radii, profile), true);
  probes.end();
  assert.equal(uniform('Count'), 1, 'previous probe slots no longer participate');
  assert.equal(uniform('Center'), centers, 'linked shaders retain the same backing array');
  assertSlot('Center', 0, [10, 20, 30]);
  probes.clear();
  assert.equal(uniform('Count'), 0);
});

test('static reflection binding isolates shared materials and restores/disposes only owned clones', () => {
  const probes = new NocturneProbes(); const root = new Group();
  const material = new MeshStandardMaterial(); const texture = new Texture();
  const mesh = new Mesh(new SphereGeometry(1, 8, 6), material); root.add(mesh);
  let disposed = 0; let textureDisposed = 0; texture.addEventListener('dispose', () => textureDisposed++);
  assert.equal(probes.bindReflection(root, texture, 0.4), true);
  assert.notEqual(mesh.material, material); assert.equal(mesh.material.envMap, texture);
  mesh.material.addEventListener('dispose', () => disposed++);
  assert.equal(material.envMap, null);
  probes.unbindReflection(root);
  assert.equal(mesh.material, material); assert.equal(disposed, 1); assert.equal(textureDisposed, 0);
  probes.dispose();
});


test('invalid medium metadata fails closed and explicit false leaves vacuum optically clear', () => {
  const r = rig(); const root = r.add(station());
  root.userData.nocturne = { medium: { radii: [1, NaN, 1], density: 0.01 } };
  r.update();
  assert.equal(r.content.media.length, 0);
  assert.ok(r.content.diagnostics.invalidDescriptors > 0);
  root.userData.nocturne.medium = false;
  r.content.invalidateRoot(root); r.update();
  assert.equal(r.content.media.length, 0);
  assert.ok(validateNocturneMediumMetadata({ radii: [-1, 1, 1], density: 0.001 }).length);
  r.content.dispose();
});

test('visible LOD replacement retargets sources without keeping hidden emitters alive', () => {
  const r = rig(); const root = r.add(station(), []);
  const lod0 = new Group(), lod1 = new Group();
  const a = new Group(), b = new Group(); a.name = b.name = 'SOCKET_Light_Gantry';
  a.position.set(10, 15, 0); b.position.set(20, 15, 0);
  lod0.add(a); lod1.add(b); root.add(lod0, lod1); lod1.visible = false;
  r.update();
  const old = r.registry.get('nocturne:entity:2:gantry');
  assert.equal(old.position.x, 50);
  lod0.visible = false; lod1.visible = true; r.update(0.016);
  assert.equal(old.enabled, false);
  r.update(0.25);
  const replacement = r.registry.get(old.id);
  assert.equal(old.registered, false); assert.equal(replacement.position.x, 60);
  assert.equal(r.registry.size, 1);
  r.content.dispose();
});


test('native vented reactor state extinguishes its removed core and fauna emits without invented gas', () => {
  const r = rig();
  const wreck = { id: 3, type: 'wreck', alive: true, pos: { x: 1030, z: 2000 }, radius: 40,
    data: { unstableReactor: { vented: false, burst: false, towedClear: false } } };
  r.add(wreck, ['SOCKET_Reactor']); r.update();
  const core = r.registry.get('nocturne:entity:3:core'); assert.ok(core.enabled);
  wreck.data.unstableReactor.vented = true; r.update(0.016);
  assert.equal(core.enabled, false); assert.equal(r.content.media.length, 0);
  const fauna = { id: 4, type: 'fauna', alive: true, pos: { x: 1010, z: 2010 }, radius: 14,
    data: { ecology: { speciesId: 'lantern_cyst', driveState: 'drift', disguised: false } } };
  r.add(fauna, ['SOCKET_Bioluminescence']); r.update();
  assert.ok(r.registry.get('nocturne:entity:4:root').enabled);
  assert.equal(r.content.media.length, 0, 'a glowing animal is not itself a gas cloud');
  fauna.data.ecology.disguised = true; r.update(0.016);
  assert.equal(r.registry.get('nocturne:entity:4:root').enabled, false);
  r.content.dispose();
});

test('one-slot headlight census stays bounded and explicit power-off states extinguish it', () => {
  const r = rig();
  const headlights = new NocturneHeadlightSources(r.registry, { capacity: 1 });
  const npc = { id: 4, type: 'ship', alive: true, pos: { x: 1010, z: 2000 }, data: {} };
  r.state.entities.set(4, npc); r.state.entityList.push(npc);
  headlights.update(r.state, 0.25, membrane, { meshes: r.meshes });
  assert.equal(headlights._chosen.length, 1);
  assert.equal(headlights.rows[0].entity, r.player);
  for (const powerState of ['off', 'offline', 'failed', 'destroyed', 'unpowered']) {
    r.player.data.powerState = powerState;
    headlights.update(r.state, 0.016, membrane, { meshes: r.meshes });
    assert.equal(headlights.rows[0].source.enabled, false);
  }
  headlights.dispose(); r.content.dispose();
});

test('enemy lamps in the Foundry never pool on the plate under the pilot; the pilot keeps their own', () => {
  const r = rig();
  const headlights = new NocturneHeadlightSources(r.registry, { capacity: 2 });
  const npc = { id: 4, type: 'ship', alive: true, pos: { x: 1010, z: 2000 }, data: {} };
  r.state.entities.set(4, npc); r.state.entityList.push(npc);
  const lit = () => headlights.rows.filter(row => row.source.enabled).map(row => row.entity);
  headlights.update(r.state, 0.25, membrane, { meshes: r.meshes });
  assert.deepEqual(lit(), [r.player, npc], 'open space keeps enemy lamps');
  headlights.update(r.state, 0.25, membrane, { meshes: r.meshes, npcLamps: false });
  assert.deepEqual(lit(), [r.player]);
  headlights.dispose(); r.content.dispose();
});

test('headlights rebind a hidden LOD socket to its visible replacement instead of following stale geometry', () => {
  const r = rig(); const root = new Group(); const a = new Group(), b = new Group();
  const sa = new Group(), sb = new Group(); sa.name = sb.name = 'SOCKET_HEADLIGHT';
  sa.position.x = 5; sb.position.x = 12; a.add(sa); b.add(sb); b.visible = false;
  root.add(a, b); r.scene.add(root); r.meshes.set(r.player.id, root);
  const headlights = new NocturneHeadlightSources(r.registry, { capacity: 1 });
  headlights.update(r.state, 0.25, membrane, { meshes: r.meshes });
  assert.equal(headlights.rows[0].source.position.x, 5);
  a.visible = false; b.visible = true;
  headlights.update(r.state, 0.016, membrane, { meshes: r.meshes });
  assert.equal(headlights.rows[0].socket, sb);
  assert.equal(headlights.rows[0].source.position.x, 12);
  b.remove(sb); headlights.update(r.state, 0.016, membrane, { meshes: r.meshes });
  assert.equal(headlights.rows[0].socket, null);
  headlights.dispose(); r.content.dispose();
});

test('headlight remeasures a stable ship boundary after authored content publishes', () => {
  const r = rig(), root = new Group();
  const fallback = new Mesh(new SphereGeometry(2), new MeshStandardMaterial());
  const authored = new Mesh(new SphereGeometry(10), new MeshStandardMaterial());
  root.add(fallback); root.userData.__socketCache = new Map();
  r.scene.add(root); r.meshes.set(r.player.id, root);
  const headlights = new NocturneHeadlightSources(r.registry, { capacity: 1 });
  try {
    headlights.update(r.state, .25, membrane, { meshes: r.meshes });
    const row = headlights.rows[0]; const before = row.source.position.x;
    root.remove(fallback); root.add(authored);
    root.userData.authoredVisualRoot = 'authored-root';
    root.userData.__socketCache = new Map();
    headlights.update(r.state, .016, membrane, { meshes: r.meshes });
    assert.ok(row.source.position.x > before + 5, 'light moves to the published hull nose');
    const traverse = root.traverse; let traversals = 0;
    root.traverse = function (...args) { traversals++; return traverse.apply(this, args); };
    headlights.update(r.state, .016, membrane, { meshes: r.meshes });
    assert.equal(traversals, 0, 'an unchanged boundary does not trigger a tree scan');
    const socket = new Group(); socket.name = 'SOCKET_HEADLIGHT'; socket.position.x = 17;
    root.add(socket); root.userData.__socketCache = new Map();
    headlights.update(r.state, .016, membrane, { meshes: r.meshes });
    assert.equal(row.socket, socket); assert.equal(row.source.position.x, 17);
  } finally {
    headlights.dispose(); r.content.dispose(); fallback.geometry.dispose();fallback.material.dispose();
    authored.geometry.dispose();authored.material.dispose();
  }
});

test('a named emissive socket is reserved once and its material power controls indirect composition', () => {
  const r = rig();
  const entity = { id: 9, type: 'wreck', alive: true, pos: { x: 1020, z: 2000 }, radius: 40,
    data: { emergencyLight: true, smoke: true } };
  const root = r.add(entity, []);
  const a = new Mesh(new SphereGeometry(1), new MeshStandardMaterial({ emissive: 0xff3349, emissiveIntensity: 1 }));
  const b = new Mesh(new SphereGeometry(1), a.material.clone());
  a.name = 'SOCKET_Light_Emergency'; a.position.x = -10; b.position.x = 15; root.add(a, b);
  r.update();
  const fore = r.registry.get('nocturne:entity:9:warning_fore');
  const aft = r.registry.get('nocturne:entity:9:warning_aft');
  assert.equal(fore.position.x, 10); assert.equal(aft.position.x, 35);
  assert.ok(r.content.probes.count > 0);
  a.material.emissiveIntensity = 0; b.material.emissiveIntensity = 0; r.update(0.016);
  assert.equal(fore.intensity, 0); assert.equal(aft.intensity, 0);
  assert.equal(r.content.probes.count, 0); assert.equal(r.content.media.length, 0);
  const epoch = r.content.casterEpoch; r.content.invalidateRoot(root);
  assert.ok(r.content.casterEpoch > epoch);
  r.content.dispose(); a.geometry.dispose(); b.geometry.dispose(); a.material.dispose(); b.material.dispose();
});

test('authoring descriptors reject malformed identifiers, fractional priorities and unsafe numeric output', () => {
  const valid = { profile: 'sodium', id: 'key', socket: 'SOCKET_Light_Key', intensity: 1000000,
    range: 4000, priority: 4, enabled: false, shadow: true, requiresOcclusion: true };
  assert.deepEqual(validateNocturneLightMetadata(valid), []);
  for (const patch of [{ id: '' }, { id: 1 }, { socket: ' ' }, { intensity: Infinity },
    { intensity: -1 }, { intensity: 1000001 }, { range: 0 }, { range: 4001 },
    { range: NaN }, { priority: 1.5 }, { priority: 5 }, { shadow: 1 }, { enabled: 'false' },
    { requiresOcclusion: 'yes' }, { critical: {} }]) {
    assert.ok(validateNocturneLightMetadata({ ...valid, ...patch }).length > 0, JSON.stringify(patch));
  }
  assert.deepEqual(validateNocturneMediumMetadata(false), []);
  const r = rig(); const root = r.add(station());
  root.userData.nocturne = { lights: [{ profile: 'sodium', id: 'key', socket: 'SOCKET_Light_Gantry', enabled: false }] };
  r.update(); assert.equal(r.registry.get('nocturne:entity:2:key').enabled, false);
  r.content.dispose();
});

test('native fabrication and Sker anchors retain industrial identity even with generic station packages', () => {
  assert.equal(resolveNocturneArchetype({ type: 'station', data: { archetypeGlb: 'place_station_fab' } }), 'industrial');
  assert.equal(resolveNocturneArchetype({ type: 'station', data: { archetypeGlb: 'place_station_blackmarket', stationId: 'station_sker' } }), 'industrial');
  assert.equal(resolveNocturneArchetype({ type: 'station', data: { archetypeGlb: 'place_station_blackmarket', stationId: 'station_smuggler' } }), 'dock');
  assert.equal(resolveNocturneArchetype({ type: 'structure', data: { lightFixture: 'industrial' } }), 'industrial');
});

test('lost-context content disposal restores reflection materials without dispatching GPU disposal', () => {
  for (const disposeGpu of [false, true]) {
    const r = rig(); const root = r.add(station());
    const material = new MeshStandardMaterial(); const geometry = new SphereGeometry(1);
    const mesh = new Mesh(geometry, material); root.add(mesh); r.update();
    const texture = new Texture(); let textureDisposals = 0, cloneDisposals = 0;
    texture.addEventListener('dispose', () => textureDisposals++);
    r.content.probes.bindReflection(root, texture);
    mesh.material.addEventListener('dispose', () => cloneDisposals++);
    r.content.dispose({ disposeGpu });
    assert.equal(mesh.material, material); assert.equal(cloneDisposals, disposeGpu ? 1 : 0);
    assert.equal(textureDisposals, 0); assert.equal(r.content.probes._reflectionBindings.size, 0);
    assert.equal(r.registry.size, 0); assert.equal(r.content.probes.count, 0);
    geometry.dispose(); material.dispose(); texture.dispose();
  }
});

test('a dock station without authored sockets still hangs its approach floodlight on its own hull, never a bulb', () => {
  const r = rig();
  const entity = { ...station(3, 1000), data: { archetypeGlb: 'place_station_trade_hub' } };
  const root = r.add(entity, []);
  root.add(new Mesh(new SphereGeometry(5, 8, 6), new MeshStandardMaterial({ color: 0x555555 })));
  r.update();
  const lamp = r.registry.get('nocturne:entity:3:approach');
  assert.ok(lamp, 'approach floodlight admitted');
  assert.equal(lamp.type, 'spot');
  assert.equal(r.registry.get('nocturne:entity:3:service'), null, 'no invented work bulb');
  // the mast sits out on the hull (0.65 of the radius), not at the origin, and aims past it
  const out = lamp.position.clone().sub(root.position);
  assert.ok(Math.hypot(out.x, out.z) > 20, `mast ${Math.hypot(out.x, out.z)} WU from the centre`);
  assert.ok(lamp.target.distanceTo(lamp.position) > 20);
  r.content.dispose();
});

test('Vigil loses daylight in the surviving compartments, changes power on repair and follows a rebase', () => {
  const r = rig();
  const entity = station();
  const statuses = { emergency_relay_clock:'damaged' };
  entity.type='fx';
  entity.data = {
    worldSiteId:'world_site_wreck_cathedral', placeId:'place_landmark_wreck_cathedral',
    worldSitePresentation:{ componentStatuses:statuses },
  };
  const root = r.add(entity, ['hull']);
  const lit = id => r.registry.get('nocturne:entity:2:'+id)?.enabled;
  const gain = x => evaluateShadeRegions({x,y:0,z:-37}).gain;
  try {
    r.update();
    assert.ok(!r.content.wreck, 'a streaming placeholder cannot shadow the ship');
    root.children[0].userData.worldSitePresentationController = {};
    r.update();
    assert.equal(lit('evacuation'),true);
    assert.equal(lit('relay'),false);
    assert.equal(gain(40-155),1);
    assert.equal(gain(40+142),1);
    assert.equal(gain(40-12),0);
    const { center } = r.content.wreck.volume;
    assert.deepEqual(center.toArray(),[40,8,-36]);
    const relay = r.content.wreck.relay;
    const evacuation = r.content.wreck.evacuation;
    assert.equal(relay.lengthSq(),0);
    assert.ok(evacuation.y < 0);
    statuses.emergency_relay_clock='synchronized';
    root.position.x=650;
    r.update();
    assert.equal(lit('evacuation'),false);
    assert.equal(lit('relay'),true);
    assert.equal(r.content.wreck.gain.z,.06);
    assert.equal(relay.x,1);
    assert.ok(evacuation.y > 0 && evacuation.y < 68, 'power advances out from the rupture');
    const litThrough = evacuation.y;
    assert.ok(Math.abs(Math.hypot(relay.y,relay.z)-1)<1.e-6);
    const prev=relay.clone();
    r.update();
    assert.ok(prev.distanceTo(relay)>.001);
    assert.ok(evacuation.y > litThrough);
    r.content.wreck.present(.2,null,true,true);
    assert.deepEqual(relay.toArray(),[1,0,0]);
    assert.ok(evacuation.x < -43 && evacuation.y > 300, 'steady powered route with motion reduced');
    const returning = mountWreckLighting(null,'vigilant',root);
    returning.present(.016,null,false,true);
    assert.ok(returning.evacuation.y>300, 'a return visit never repeats the repair');
    returning.dispose();
    assert.equal(center.x,650);
    assert.equal(gain(40-155),0);
    assert.equal(gain(650-155),1);
  } finally {
    r.content.dispose();
  }
  assert.equal(gain(650-155),0);
  assert.equal(r.content.wreck,null);
});

test('both wrecks ship a bounded volume with independent sources and solid occlusion', async () => {
  for (const spec of Object.values(WRECK_LIGHT_LAYOUTS)) {
    const data = await decodeWreckLighting(await readFile(new URL('..'+spec.path,import.meta.url)),spec);
    const on=[0,0,0,0];
    let dark=0;
    for (let i=0;i<data.length;i+=4) {
      for (let c=0;c<4;c++) if(data[i+c]>32) on[c]++;
      if (data[i+3]<9) dark++;
    }
    assert.ok(on.every(n=>n>500),spec.path+' has active white, sickbay, distress and skylight channels');
    assert.ok(dark>5000,'closed steel blocks the sky');
    assert.ok(data.length<3.2e6);
  }
});

test('Cryo tubes and visiting ships track the current origin, including the frame of a jump', () => {
  const r = rig();
  const root = new Group();
  r.scene.add(root);
  const field = mountWreckLighting(r.content,'infirmary',root,{x:100,z:-100});
  const light = r.registry.get('cryo:tube:1');
  try {
    r.update();
    assert.ok(light.enabled);
    assert.deepEqual(light.position.toArray(),[-30,50,-40]);
    assert.equal(evaluateShadeRegions({x:100,y:0,z:-100}).gain,1);
    root.position.set(155,0,200);
    r.update();
    assert.deepEqual(light.position.toArray(),[125,50,160]);
    assert.ok(light.intensity > 0 && light.intensity < 6140*.86);
    root.removeFromParent();
    r.update();
    assert.equal(light.enabled,false);
    assert.equal(evaluateShadeRegions({x:255,y:0,z:100}).gain,0);
  } finally {
    field.dispose();
    r.content.dispose();
  }
  assert.equal(r.registry.get('cryo:tube:1')==null,true);
});

test('a ship crosses a tube in render space and leaves no shadow behind on departure', t => {
  const r = rig(), room = new Group(), ship = new Group();
  r.scene.add(room,ship);
  r.meshes.set(r.player.id,ship);
  r.player.radius = 14;
  const field = mountWreckLighting(r.content,'infirmary',room);
  t.after(() => { field.dispose(); r.content.dispose(); });
  const { sfTube, sfHull, sfKeel } = field.volume.shade;
  ship.position.set(-209,0,-36);
  r.update();
  assert.deepEqual(sfTube.value.toArray().slice(0,3),[-216.67,38,-60]);
  assert.deepEqual(sfHull.value.toArray(),[-209,-12,-36,1]);
  assert.ok(sfKeel.value.w > sfKeel.value.x);
  room.position.set(320,0,-480);
  ship.position.add(room.position);
  ship.rotation.y = Math.PI/2;
  r.update();
  assert.deepEqual(sfHull.value.toArray(),[-209,-12,-36,1]);
  assert.ok(Math.abs(sfKeel.value.y) > Math.abs(sfKeel.value.x));
  // Leave the fixture row entirely, past the evacuation lamp at x = 19.
  ship.position.x += 595;
  r.update();
  assert.equal(sfHull.value.w,0);
  ship.position.x -= 595;
  ship.visible = false;
  r.update();
  assert.equal(sfHull.value.w,0);
});
