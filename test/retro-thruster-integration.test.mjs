import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  attachRetroMounts,
  sharedRetroHardwareMaterial,
  sharedRetroIdleHotMaterial,
} from '../src/render/thruster/retroMounts.js';
import { instancePoolIdentity } from '../src/render/materialBatchKey.js';
import { createSurfaceResolver } from '../src/render/materials/registry.js';
import { SURFACE_STRIDE, writeSurface } from '../src/render/instanceLayer/instanceAppearance.js';
import { fitServicePlates } from '../src/render/ships/servicePlates.js';
import { intactPlateFinish } from '../src/render/ships/hullBreach.js';
import {
  collectAuthoredInstancePoolRoots,
  releaseOwnerInstances,
  syncAuthoredInstancePools,
  syncHostileRetroIdleHotPool,
  visitAuthoredInstancePoolOwnerSlots,
} from '../src/render/partsLibrary.js';
import { retroProfileFor, retroWorldScale } from '../src/render/thruster/retroProfiles.js';
import { PlayerRetroJets, retroEnvelopeForDemand } from '../src/render/thruster/systems/playerRetroVolume.js';
import { vfx } from '../src/render/vfx.js';

function mountedHull(defId, rot = 0) {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  root.add(hull);
  root.position.set(100, 0, 200);
  root.rotation.y = -rot;
  hull.scale.setScalar(14);
  const assembly = attachRetroMounts(hull, { data: { defId } }, { dark: '#1b2836', accent: '#748fa7' });
  root.updateWorldMatrix(true, true);
  return { root, hull, assembly };
}

test('untextured retro metal and service plates share a draw layout but keep their own finishes', () => {
  const { root, hull } = mountedHull('ship_kestrel');
  fitServicePlates(root, hull, { isPlayer: true, data: { defId: 'ship_kestrel' }, hull: 100, hullMax: 100 }, []);
  const shell = hull.getObjectByName('Retro_Opaque_Port');
  const plate = hull.getObjectByName('ServicePlates_ship_kestrel');
  const steel = intactPlateFinish(plate.material).source;
  const resolve = createSurfaceResolver();
  assert.equal(shell.material.map, null);
  assert.equal(resolve(shell.material, shell.geometry).key, resolve(steel, plate.geometry).key);
  const rows = new Float32Array(2 * SURFACE_STRIDE);
  writeSurface(rows, 0, { leaf: shell, source: shell.material, actor: { root } });
  writeSurface(rows, 1, { leaf: plate, source: steel, actor: { root } });
  assert.deepEqual([rows[3], rows[7], rows[SURFACE_STRIDE + 3], rows[SURFACE_STRIDE + 7]],
    [0.48, 0.34, 0.45, 0.42].map(Math.fround));
});

test('poolable retro metal is shared without sharing a ship’s heated hardware', () => {
  const record = {
    url: 'parts/hulls/shared-retro-test.glb',
    assetId: 'shared-retro-test',
    bounds: { size: [2, 1, 1] },
    primitives: [{ geometry: new THREE.BoxGeometry(2, 0.5, 0.7), matrix: new THREE.Matrix4(), tags: {} }],
  };
  const mount = () => attachRetroMounts(new THREE.Group(), { data: { defId: 'ship_wasp' } }, {}, null, record);
  const first = mount();
  const second = mount();
  const eligible = [];
  first.traverse((node) => { if (sharedRetroHardwareMaterial(node)) eligible.push(node); });
  assert.equal(eligible.length, 2, 'one merged opaque mesh per side pools as shared hardware');
  for (const part of eligible) {
    const other = second.getObjectByName(part.name);
    const shared = sharedRetroHardwareMaterial(part);
    assert.equal(shared, sharedRetroHardwareMaterial(other));
    assert.equal(shared, sharedRetroHardwareMaterial(part.clone(false)), 'the template clone keeps the pool identity');
    assert.equal(part.material.color.getHex(), shared.color.getHex());
    assert.equal(part.material.roughness, shared.roughness);
    assert.equal(part.material.metalness, shared.metalness);
    assert.equal(part.geometry, other.geometry);
  }
  for (const name of ['Retro_Opaque_Port', 'Retro_Opaque_Starboard']) {
    const mesh = first.getObjectByName(name);
    const colours = mesh.geometry.getAttribute('color');
    assert.ok(colours && colours.count === mesh.geometry.getAttribute('position').count, name);
    const seen = new Set();
    for (let i = 0; i < colours.count; i += 1) {
      seen.add([colours.getX(i), colours.getY(i), colours.getZ(i)].map((v) => v.toFixed(3)).join(','));
    }
    assert.equal(seen.size, 3, `${name}: shell, body and trim greys survive the merge`);
  }
  for (const name of ['Retro_Throat_Port', 'Retro_Iris_Port']) {
    const one = first.getObjectByName(name);
    const two = second.getObjectByName(name);
    assert.equal(sharedRetroHardwareMaterial(one), null);
    assert.notEqual(one.material, two.material);
  }
});

test('cached Wasp nozzles share the opaque/throat/iris cross-ship pool keys with independent gimbals', () => {
  const geometry = new THREE.BoxGeometry(1.72, 0.2, 0.75).translate(0, 0, 0.055);
  const skin = {
    bounds: { size: [1.72, 0.2, 0.75] },
    primitives: [{ geometry, matrix: new THREE.Matrix4() }],
  };
  const cacheable = { ...skin, url: 'parts/hulls/paired-wasp-retro-test.glb' };
  function mount(record) {
    const hull = new THREE.Group();
    hull.position.set(300, 4, -125);
    hull.rotation.y = 0.72;
    hull.scale.setScalar(12);
    attachRetroMounts(hull, { data: { defId: 'ship_wasp' } }, {}, null, record);
    hull.getObjectByName('Retro_Thruster_Port').rotation.set(0, 0.19, -0.08);
    hull.getObjectByName('Retro_Thruster_Starboard').rotation.set(0, -0.26, 0.12);
    hull.updateMatrixWorld(true);
    return hull;
  }
  const cached = mount(cacheable);
  const warm = mount(cacheable);
  const separate = mount(skin);
  const keys = new Set();
  const oldKeys = new Set();
  const actual = new THREE.Vector3();
  const expected = new THREE.Vector3();
  for (const side of ['Port', 'Starboard']) {
    for (const part of ['Opaque', 'Throat', 'Iris']) {
      const name = `Retro_${part}_${side}`;
      const mesh = cached.getObjectByName(name);
      const reference = separate.getObjectByName(name);
      const material = sharedRetroHardwareMaterial(mesh) || sharedRetroIdleHotMaterial(mesh);
      assert.ok(material, name);
      assert.equal(mesh.geometry, warm.getObjectByName(name).geometry, `${name} retains the warm payload`);
      assert.deepEqual(mesh.geometry.index.array, reference.geometry.index.array, name);
      keys.add(instancePoolIdentity(mesh.geometry, material));
      oldKeys.add(instancePoolIdentity(reference.geometry, material));
      for (const attribute of ['position', 'normal']) {
        const selected = mesh.geometry.getAttribute(attribute);
        const original = reference.geometry.getAttribute(attribute);
        assert.equal(selected.count, original.count, name);
        for (let i = 0; i < selected.count; i++) {
          actual.fromBufferAttribute(selected, i);
          expected.fromBufferAttribute(original, i);
          if (attribute === 'position') {
            actual.applyMatrix4(mesh.matrixWorld);
            expected.applyMatrix4(reference.matrixWorld);
          } else {
            actual.transformDirection(mesh.matrixWorld);
            expected.transformDirection(reference.matrixWorld);
          }
          assert.ok(actual.distanceTo(expected) < 1e-6, `${name} ${attribute} ${i}`);
        }
      }
    }
  }
  assert.equal(oldKeys.size, 6);
  assert.equal(keys.size, 4);
  assert.notEqual(cached.getObjectByName('Retro_Opaque_Port').geometry,
    cached.getObjectByName('Retro_Opaque_Starboard').geometry);
  geometry.dispose();
});

test('a canonical Wasp retro pair survives peer retirement and releases exact nozzle lives', async () => {
  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry(1.72, 0.2, 0.7);
  const record = {
    url: 'parts/hulls/paired-wasp-pool-test.glb',
    bounds: { size: [1.72, 0.2, 0.7] },
    primitives: [{ geometry, matrix: new THREE.Matrix4() }],
  };
  function addWasp() {
    const owner = new THREE.Group();
    scene.add(owner);
    attachRetroMounts(owner, { data: { defId: 'ship_wasp' } }, {}, null, record);
    const nozzles = ['Port', 'Starboard'].map(side => owner.getObjectByName(`Retro_Throat_${side}`));
    owner.userData.retroIdleHotItems = nozzles.map(object => ({
      object, idleMat: sharedRetroIdleHotMaterial(object), privateMat: object.material,
    }));
    assert.equal(syncHostileRetroIdleHotPool(scene, owner, true), true);
    return { owner, nozzles };
  }
  function submitted(owner) {
    scene.updateMatrixWorld(true);
    syncAuthoredInstancePools(scene);
    const draws = new Map();
    visitAuthoredInstancePoolOwnerSlots(scene, owner, (mesh, source, index, visible, _eligible, chunk) => {
      if (visible) draws.set(source, { mesh, slot: chunk.slots.get(index) });
    });
    return draws;
  }
  const previousWindow = globalThis.window;
  globalThis.window = { SF: { state: { render: { liveSectorGpuAdmission: true } } } };
  try {
    for (const departingIndex of [0, 1]) {
      const first = addWasp();
      const before = submitted(first.owner);
      assert.deepEqual([...before.keys()], first.nozzles);
      assert.equal(before.get(first.nozzles[0]).mesh, before.get(first.nozzles[1]).mesh);
      assert.equal(collectAuthoredInstancePoolRoots(scene).length, 1);

      const peer = addWasp();
      assert.deepEqual([...submitted(peer.owner).keys()], peer.nozzles);
      peer.owner.removeFromParent();
      await releaseOwnerInstances(peer.owner);
      assert.deepEqual(submitted(first.owner), before, 'retiring the peer preserves both original draw slots');

      const departing = first.nozzles[departingIndex];
      const remaining = first.nozzles[1 - departingIndex];
      departing.removeFromParent();
      before.get(departing).slot.releaseRegistration.release();
      assert.equal(remaining.isMesh, true, 'one remaining leaf returns to its direct draw');
      assert.equal(submitted(first.owner).size, 0);
      assert.equal(collectAuthoredInstancePoolRoots(scene).length, 0);

      first.owner.removeFromParent();
      await releaseOwnerInstances(first.owner);
      assert.equal(submitted(first.owner).size, 0);
      assert.equal(collectAuthoredInstancePoolRoots(scene).length, 0);
    }
    const last = addWasp();
    assert.equal(submitted(last.owner).size, 2);
    last.owner.removeFromParent();
    await releaseOwnerInstances(last.owner);
    assert.equal(submitted(last.owner).size, 0);
    assert.equal(collectAuthoredInstancePoolRoots(scene).length, 0);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    geometry.dispose();
  }
});

test('the paired mouths are physical hull parts, separated and mounted on every profile family', () => {
  const ids = ['ship_kestrel', 'ship_pelican', 'ship_mule', 'ship_wasp', 'ship_warden', 'ship_leviathan'];
  const spans = new Set();
  for (const id of ids) {
    const { hull, assembly } = mountedHull(id);
    const portPivot = hull.getObjectByName('Retro_Thruster_Port');
    const stbdPivot = hull.getObjectByName('Retro_Thruster_Starboard');
    const port = hull.getObjectByName('SOCKET_Retro_Port');
    const starboard = hull.getObjectByName('SOCKET_Retro_Starboard');
    // Each side is one articulating pack: pivot owns its meshes and its emitter socket.
    assert.equal(assembly?.children.length, 2, `${id}: two pack pivots`);
    assert.ok(portPivot && stbdPivot, `${id}: both pack pivots`);
    assert.equal(port.parent, portPivot, `${id}: port socket rides its pivot`);
    assert.equal(starboard.parent, stbdPivot, `${id}: starboard socket rides its pivot`);
    assert.equal(portPivot.children.filter((c) => c.isMesh).length, 3, `${id}: port pack is opaque+throat+iris`);
    assert.ok(port && starboard, `${id}: both physical mouth sockets`);
    assert.ok(portPivot.position.x > 0 && stbdPivot.position.x > 0, `${id}: bow-mounted`);
    assert.ok(portPivot.position.z < 0 && stbdPivot.position.z > 0, `${id}: separated sides`);
    assert.ok(port.userData.forward[0] > 0.9 && port.userData.forward[2] < 0);
    assert.ok(starboard.userData.forward[2] > 0);
    assert.equal(attachRetroMounts(hull, { data: { defId: id } }), null, 'no duplicate on rebuild');
    spans.add(Math.round(stbdPivot.position.z * 100));
  }
  assert.ok(spans.size >= 3, 'engine families use distinct hardware spacing');
});

test('mounted retro exhaust follows presented yaw and world position, including a 90 degree turn', () => {
  const { root } = mountedHull('ship_kestrel');
  const ctx = {
    _socketWorldPos: new THREE.Vector3(),
    _socketWorldQuat: new THREE.Quaternion(),
    _socketWorldScale: new THREE.Vector3(),
    _socketForward: new THREE.Vector3(),
    _entityLocalXZ: { x: 0, z: 0 },
    _spawnLocalXZ: { x: 0, z: 0 },
    _frameMembrane: null,
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
  };
  const port = root.getObjectByName('SOCKET_Retro_Port');
  const sock = {};
  for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
    root.rotation.y = -yaw;
    root.position.x += 7;
    root.position.z -= 3;
    root.updateWorldMatrix(true, true);
    assert.equal(vfx._writeRetroSocketPose.call(ctx, port, sock), true);
    const actual = port.getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(sock.x - actual.x) < 1e-5);
    assert.ok(Math.abs(sock.z - actual.z) < 1e-5);
    assert.ok(Math.abs(sock.y - actual.y) < 1e-5);
    const exhaustYaw = yaw - 0.349;
    assert.ok(Math.abs(-sock.ax - Math.cos(exhaustYaw)) < 1e-5, `yaw ${yaw}: exhaust X`);
    assert.ok(Math.abs(-sock.az - Math.sin(exhaustYaw)) < 1e-5, `yaw ${yaw}: exhaust Z`);
  }
});

test('the emitter rides its articulating mount — gimbaling the pack moves the jet with it', () => {
  const { root, hull } = mountedHull('ship_kestrel');
  const ctx = {
    _socketWorldPos: new THREE.Vector3(),
    _socketWorldQuat: new THREE.Quaternion(),
    _socketWorldScale: new THREE.Vector3(),
    _socketForward: new THREE.Vector3(),
    _entityLocalXZ: { x: 0, z: 0 },
    _spawnLocalXZ: { x: 0, z: 0 },
    _frameMembrane: null,
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
  };
  const pivot = hull.getObjectByName('Retro_Thruster_Port');
  const socket = hull.getObjectByName('SOCKET_Retro_Port');
  const sock = {};
  vfx._writeRetroSocketPose.call(ctx, socket, sock);
  const rest = { x: sock.x, z: sock.z, ax: sock.ax, az: sock.az };
  // The pack gimbals on its pivot (micro-motion writes rotation.y/z); the socket and every
  // hardware mesh are its children, so the plume origin and axis must swing with the part.
  pivot.rotation.y += 0.07;
  pivot.rotation.z -= 0.04;
  root.updateWorldMatrix(true, true);
  vfx._writeRetroSocketPose.call(ctx, socket, sock);
  assert.ok(Math.hypot(sock.x - rest.x, sock.z - rest.z) > 1e-6, 'socket world pose followed the pivot');
  assert.ok(Math.hypot(sock.ax - rest.ax, sock.az - rest.az) > 1e-3, 'jet axis followed the gimbal');
  const fwd = new THREE.Vector3(...socket.userData.forward).applyQuaternion(socket.getWorldQuaternion(new THREE.Quaternion()));
  // ax is opposite exhaust: exhaust = -a = world forward of the socket.
  assert.ok(Math.abs(-sock.ax - fwd.x) < 1e-5 && Math.abs(-sock.az - fwd.z) < 1e-5, 'exhaust is the socket forward');
});

test('spool heats the pack hardware and reset cools it — the part carries its own heat sink', () => {
  const jets = new PlayerRetroJets(THREE);
  jets.attach(new THREE.Scene());
  jets.configure('engine_ion_small', 14);
  const iris = { emissiveIntensity: 0.12 };
  const heat = { emissiveIntensity: 0.04 };
  const sock = {
    x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0,
    retroIris: { material: iris, idle: 0.12, lit: 3.4, heatMaterial: heat, heatIdle: 0.04, heatLit: 0.6 },
  };
  const env = { drive: 1, boost: 0, lengthWU: 3, exitRadiusWU: 1.2, spread: 0.5, radiance: 1.1, opacity: 0.1 };
  jets.update(1 / 60, [sock], env);
  assert.ok(iris.emissiveIntensity > 1, 'iris lit at full brake');
  assert.ok(heat.emissiveIntensity > 0.2, 'throat heat rises with spool');
  jets.reset();
  assert.equal(iris.emissiveIntensity, 0.12, 'reset cools the iris');
  assert.equal(heat.emissiveIntensity, 0.04, 'reset cools the throat');
  jets.dispose();
});

test('a released jet withers instead of snapping — coherence dies and the tail frays', () => {
  const jets = new PlayerRetroJets(THREE);
  jets.attach(new THREE.Scene());
  jets.configure('engine_ion_small', 14);
  const sock = { x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 };
  const env = (drive) => ({ drive, boost: 0, lengthWU: 3, exitRadiusWU: 1.2, spread: 0.5, radiance: 1.1, opacity: 0.1 });
  jets.update(1 / 60, [sock], env(1));
  const held = jets._plumes[0].material.uniforms;
  const heldCoherence = held.uCoherence.value;
  const heldWobble = held.uWobble.value;
  const heldLength = jets._shape.jetLength;
  jets.update(1 / 60, [sock], env(0.05));
  const fading = jets._plumes[0].material.uniforms;
  assert.ok(fading.uCoherence.value < heldCoherence * 0.4, 'the column breaks up as it dies');
  // Slice 1 (thruster lifecycle): the old x1.22 "tail drift" lengthened the jet as it died and froze
  // it near 64% of its held length before it was hidden. A dying jet frays and cools; it never grows.
  assert.ok(jets._shape.jetLength <= heldLength, 'a dying jet never lengthens');
  assert.ok(fading.uWobble.value > heldWobble, 'fraying grows while it fades');
  jets.dispose();
});

test('installed engine changes retro heat, axial flow and scale while staying two jets', () => {
  const jets = new PlayerRetroJets(THREE);
  jets.attach(new THREE.Scene());
  jets.configure('engine_ion_small', 14);
  const ion = jets._plumes[0].material.uniforms;
  const ionColor = ion.uMidColor.value.getHexString();
  const ionFlow = ion.uFlowRate.value;
  const ionWidth = retroEnvelopeForDemand(1, null, 0, jets.variant, jets.visualScale).exitRadiusWU;
  jets.configure('engine_industrial', 22);
  const industrial = jets._plumes[0].material.uniforms;
  assert.notEqual(industrial.uMidColor.value.getHexString(), ionColor);
  assert.notEqual(industrial.uFlowRate.value, ionFlow);
  assert.ok(retroEnvelopeForDemand(1, null, 0, jets.variant, jets.visualScale).exitRadiusWU > ionWidth);
  assert.equal(jets.maxNozzles, 2);
  assert.equal(jets.variant, retroProfileFor('engine_industrial'));
  assert.ok(retroWorldScale(45) < 4.5);
  jets.dispose();
});

test('the high-speed brake has one subtle camera bite per engagement and respects reduced motion', () => {
  const calls = [];
  const volume = {
    spool: 0, bite: 0,
    update(_dt, sockets) { return { live: sockets.length }; },
    reset() { this.spool = 0; this.bite = 0; },
  };
  const ctx = {
    _energy: { retroVolume: volume },
    _rcsPoseScratch: {},
    _retroSockets: [{}, {}],
    _retroSocketView: [],
    _retroHeldSockets: [{}, {}],
    _retroHeldCount: 0,
    _retroParams: {},
    _spawnLocalXZ: {},
    _productionRcsFirings: [],
    _presentedRowFor: vfx._presentedRowFor,
    _rcsSocketObjects: () => null,
    _writeRetroSocketPose: () => false,
    _rcsScaleFor: () => ({ main: 50, reverse: 50, strafe: 40, yaw: 2 }),
    _toLocalXZ(x, z, out) { out.x = x; out.z = z; return out; },
    state: {
      input: { moveZ: -1 },
      render: { cameraCtrl: {
        pushZoom: (...args) => calls.push(['zoom', ...args]),
        impactKick: (...args) => calls.push(['kick', ...args]),
      } },
    },
  };
  const player = { pos: { x: 0, z: 0 }, vel: { x: 60, z: 0 }, rot: 0, radius: 14 };
  const brake = { reverse: 50, lateral: 0, yaw: 0, pilotBrake: true };
  const release = { ...brake, reverse: 0, pilotBrake: false };
  for (let i = 0; i < 20; i++) vfx._updateRetroVolume.call(ctx, player, brake, 1 / 60, {});
  // 146fc8382c0 (2026-12-07, R10 camera shake removal) deleted the impactKick call this test used
  // to expect. The brake's one camera beat today is the pushZoom tightening below; the kick mock
  // stays so a camera-shake tug creeping back fails here instead of passing silently.
  assert.deepEqual(calls.map((entry) => entry[0]), ['zoom'],
    'one pushZoom tightening per engagement (impactKick deleted in 146fc8382c0)');
  assert.ok(calls[0][1] < 0 && Math.abs(calls[0][1]) < 0.02, 'brief, restrained tightening');
  assert.equal(calls[0][2], 0.32, 'the tightening eases in and out over 0.32 s');
  vfx._updateRetroVolume.call(ctx, player, release, 1 / 60, {});
  vfx._updateRetroVolume.call(ctx, player, brake, 1 / 60, {});
  assert.equal(calls.length, 2, 'a new press may bite once again');
  vfx._updateRetroVolume.call(ctx, player, release, 1 / 60, {});
  vfx._updateRetroVolume.call(ctx, player, brake, 1 / 60, { reducedMotion: true });
  assert.equal(calls.length, 2, 'reduced motion keeps the force and jets without camera motion');
});

test('the pack bake is shared per hull record + engine profile, so wave spawns draw resident buffers', () => {
  // A (hull record, engine profile, side) pack is one deterministic bake: the seats raycast the
  // record's shared skin soup and the profile dims are fixed. Sharing the merged geometry is what
  // lets a launch-warm exemplar stamp the buffers once so an in-round spawn pays no
  // mergeGeometries and no first-draw bufferData — the +64 full uploads measured at the
  // round-zero -> wave-1 pack boundary (seed 4242) were these per-compose Retro_* bakes.
  const skin = new THREE.BoxGeometry(1.6, 0.4, 0.7);
  const record = {
    url: 'parts/hulls/wasp.glb',
    assetId: 'wasp-hull',
    bounds: { size: [2, 1, 1] },
    primitives: [{ geometry: skin, matrix: new THREE.Matrix4(), tags: { lod: 'lod0' } }],
  };
  const packMeshes = (hull) => {
    const out = [];
    hull.traverse((o) => { if (o.isMesh && /^Retro_/.test(o.name)) out.push(o); });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  const mount = (defId, rec = record) => {
    const hull = new THREE.Group();
    attachRetroMounts(hull, { data: { defId } }, {}, null, rec);
    return hull;
  };
  const a = packMeshes(mount('ship_wasp'));
  const b = packMeshes(mount('ship_wasp'));
  assert.equal(a.length, 6, 'three pack parts per side');
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].geometry, b[i].geometry,
      `${a[i].name}: every spawn draws the same baked buffers`);
    assert.equal(a[i].geometry.userData.spacefaceSharedAsset, true,
      `${a[i].name}: flagged shared so a retiring hull cannot dispose the cache entry`);
    assert.notEqual(a[i].material, b[i].material,
      `${a[i].name}: materials stay per-ship — iris/throat are driven per socket`);
  }
  // The pivot-local bake must be identical too: same seats, same socket pose.
  const hullA = mount('ship_wasp');
  const hullB = mount('ship_wasp');
  for (const side of ['Port', 'Starboard']) {
    const pivotA = hullA.getObjectByName(`Retro_Thruster_${side}`).position.toArray();
    const pivotB = hullB.getObjectByName(`Retro_Thruster_${side}`).position.toArray();
    assert.deepEqual(pivotA, pivotB, `${side} pivot pose is deterministic`);
    const sockA = hullA.getObjectByName(`SOCKET_Retro_${side}`).position.toArray();
    const sockB = hullB.getObjectByName(`SOCKET_Retro_${side}`).position.toArray();
    assert.deepEqual(sockA, sockB, `${side} socket pose is deterministic`);
  }
  // A different engine profile bakes its own pack instead of reusing the wasp's.
  const other = packMeshes(mount('ship_leviathan'));
  assert.notEqual(other[0].geometry, a[0].geometry, 'engine profiles keep distinct bakes');
  // A different record is a different hull — never shares the bake.
  const record2 = { ...record, url: 'parts/hulls/hornet.glb', assetId: 'hornet-hull', primitives: [...record.primitives] };
  const c = packMeshes(mount('ship_wasp', record2));
  assert.notEqual(c[0].geometry, a[0].geometry, 'the cache is per hull record');
  // A re-decode of the SAME authored file mints a new record object — the bake is still
  // identical, so the stable url identity must hit the same cache entry (evict-and-reload
  // cannot strand resident buffers behind a fresh WeakMap key).
  const recordReload = { ...record, primitives: [...record.primitives] };
  const r = packMeshes(mount('ship_wasp', recordReload));
  assert.equal(r[0].geometry, a[0].geometry, 'a re-decoded record for the same file shares the bake');
  // And hulls without a record keep the per-attach bake: the live-tree skin is per-hull.
  const bare = (hull) => packMeshes(hull);
  const hullX = new THREE.Group();
  hullX.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.4, 0.7), new THREE.MeshBasicMaterial()));
  const hullY = new THREE.Group();
  hullY.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 0.5), new THREE.MeshBasicMaterial()));
  attachRetroMounts(hullX, { data: { defId: 'ship_wasp' } });
  attachRetroMounts(hullY, { data: { defId: 'ship_wasp' } });
  const mx = bare(hullX).filter((m) => m.geometry.userData.spacefaceSharedAsset);
  assert.equal(mx.length, 0, 'unmeasured hulls never enter the shared cache');
  assert.ok(bare(hullY).length >= 6, 'unmeasured hulls still get a full pack');
});

test('package records share the bake through their own subtree — the +29s wave-uploads path', () => {
  // Whole-ship/package records carry renderPackage, not primitives. Before the fix they fell
  // through to a per-attach bake, so every in-round twin uploaded fresh Retro_* buffers at
  // first draw (the res:GLTFKit_ship_wasp rows measured +29s into the seed-4242 fight). The
  // record's own instantiated subtree is the record-determined soup, so passing it as skinRoot
  // shares the bake across every twin of the same hull record.
  const packageRecord = {
    url: 'parts/wholeships/ashline_dart.glb',
    assetId: 'SF_WHOLESHIP_ASHLINE_DART',
    renderPackage: { assetId: 'pkg-wasp' },
  };
  const bodyGeometry = () => new THREE.BoxGeometry(1.6, 0.4, 0.7);
  const mountPackaged = (extraSibling = null) => {
    const hull = new THREE.Group();
    const skinRoot = new THREE.Group();
    skinRoot.add(new THREE.Mesh(bodyGeometry(), new THREE.MeshBasicMaterial()));
    hull.add(skinRoot);
    if (extraSibling) hull.add(extraSibling);
    attachRetroMounts(hull, { data: { defId: 'ship_wasp' } }, {}, null, packageRecord, skinRoot);
    return hull;
  };
  const packMeshes = (hull) => {
    const out = [];
    hull.traverse((o) => { if (o.isMesh && /^Retro_/.test(o.name)) out.push(o); });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  const hullA = mountPackaged();
  const a = packMeshes(hullA);
  assert.equal(a.length, 6, 'packaged hull still gets the full two-pack hardware');
  const hullB = mountPackaged(
    // Hull B bolts a fat sibling beside the record subtree — a fitted mount. The shared bake
    // must ignore it: seats measure the authored body only.
    new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshBasicMaterial()),
  );
  const b = packMeshes(hullB);
  assert.equal(b.length, a.length);
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].geometry, b[i].geometry,
      `${a[i].name}: twins share the baked buffers — no per-spawn merge or upload`);
    assert.equal(a[i].geometry.userData.spacefaceSharedAsset, true);
  }
  for (const side of ['Port', 'Starboard']) {
    const pivotA = hullA.getObjectByName(`Retro_Thruster_${side}`).position.toArray();
    const pivotB = hullB.getObjectByName(`Retro_Thruster_${side}`).position.toArray();
    assert.deepEqual(pivotA, pivotB, `${side}: the fitted sibling never shifts the shared seat`);
  }
  // A record with no primitives AND no skinRoot still cannot prove its soup is
  // record-determined, so it keeps the per-attach bake.
  const hullC = new THREE.Group();
  hullC.add(new THREE.Mesh(bodyGeometry(), new THREE.MeshBasicMaterial()));
  attachRetroMounts(hullC, { data: { defId: 'ship_wasp' } }, {}, null, packageRecord);
  const c = packMeshes(hullC).filter((m) => m.geometry.userData.spacefaceSharedAsset);
  assert.equal(c.length, 0, 'a record without a measured subtree stays per-attach');
  // Two different package records never share — the cache keys on the authored file identity.
  const record2 = {
    url: 'parts/wholeships/hornet.glb',
    assetId: 'SF_WHOLESHIP_HORNET',
    renderPackage: { assetId: 'pkg-hornet' },
  };
  const hullD = new THREE.Group();
  const skinRoot2 = new THREE.Group();
  skinRoot2.add(new THREE.Mesh(bodyGeometry(), new THREE.MeshBasicMaterial()));
  hullD.add(skinRoot2);
  attachRetroMounts(hullD, { data: { defId: 'ship_wasp' } }, {}, null, record2, skinRoot2);
  const d = packMeshes(hullD);
  assert.notEqual(d[0].geometry, a[0].geometry, 'the cache is per hull record');
});
