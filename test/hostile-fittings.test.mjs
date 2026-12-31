import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { spawn47aScenarioCast } from '../src/data/scenarios/47aLiveScene.js';
import { createBus } from '../src/core/eventBus.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { snapshotDoctrineTell } from '../src/runtime/requiredCombatOutcomes.js';
import { buildComposedShip, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createReadyPackagedBodyCache } from '../src/render/readyPackagedBodies.js';
import { captureReadyWreck, createVisualFactory, hulkExemplarSpecsForShips, wreckPackagedFile } from '../src/render/visualFactory.js';
import { victimVisualFor } from '../src/systems/aftermathWrecks.js';
import { gunSteelMaterial } from '../src/render/fittedGuns.js';

function assemble(id, overrides = {}) {
  const entity = { ...makeSwarmStockVisualSpec(id), id: 7, alive: true, ...overrides };
  const options = { requiredWholeShip: true };
  const { file, assetId } = wholeShipVisualForEntity(entity, options);
  // Keep the released Wasp's length and dorsal station for the Dart sightlines.
  const dart = id === 'detonator_dart';
  const matrix = dart ? new THREE.Matrix4().makeTranslation(.09, 1.12, 0) : new THREE.Matrix4();
  const record = { slot: 'hull', url: 'assets/ships/release/parts/' + file, assetId,
    markers: [{ name: 'SOCKET_Utility_Dorsal', matrix, tags: { socket: true }, userData: {} }],
    bounds: { size: [dart ? 21.62 : 2, 1, 1], center: [0, 0, 0] }, metadata: { integratedHardpoints: true },
    primitives: [{ key: 'LOD0_Hull', name: 'LOD0_Hull', tags: { lod: 'lod0' },
      matrix: new THREE.Matrix4(), material: new THREE.MeshStandardMaterial(), geometry: new THREE.BoxGeometry() }] };
  const scene = new THREE.Scene(), owner = new THREE.Group();
  scene.add(owner);
  const { root } = buildComposedShip(entity, new Map([['hull', [record]]]), scene, owner, options);
  return { entity, root, carriage: root.getObjectByName('AttackCarriage_' + id) };
}

test('the opening scavengers carry three distinct tools before and after they break cover', () => {
  let id = 10;
  const cast = spawn47aScenarioCast({ state: { playerId: 1 }, liveColdStartSafe: true,
    spawn: spec => ({ ...structuredClone(spec), id: id++ }) });
  const spans = [];
  for (const actor of [cast.interceptor, cast.harasser, cast.thief]) {
    const name = 'AttackCarriage_' + actor.data.assetRef;
    assert.equal(actor.team, 0);
    const cold = assemble('reaver_pirate', actor).root;
    const hot = assemble('reaver_pirate', { ...actor, team: 1 }).root;
    const plate = cold.getObjectByName(name);
    assert.ok(plate, name);
    const intact = plate.geometry;
    assert.equal(intact, hot.getObjectByName(name).geometry);
    assert.equal(cold.userData.hull.userData.setAttackStroke, undefined);
    const bounds = new THREE.Box3().setFromBufferAttribute(intact.attributes.position);
    spans.push(bounds);
    cold.userData.updateDamageState({ ...actor, hull: 1, hullMax: 100 }, 1);
    assert.ok(plate.geometry.index.count < intact.index.count);
    assert.equal(hot.getObjectByName(name).geometry, intact);
    assert.ok(!assemble('reaver_pirate', { ...actor, team: 0, isPlayer: true }).root.getObjectByName(name));
  }
  const [knives, rail, jaws] = spans;
  assert.ok(knives.min.x < rail.min.x && rail.min.x < jaws.min.x);
  assert.ok(knives.max.x < rail.max.x && rail.max.x < jaws.max.x);
  assert.ok(knives.max.z > jaws.max.z && jaws.max.z > rail.max.z);
});

test('only intact hostile wrecks keep the critical steel frame, with no windup, lamps or replacement corners', t => {
  const cache = createReadyPackagedBodyCache({ residency: { retain: () => true, releaseOwner() {} } });
  t.after(() => cache.clear());
  const factory = createVisualFactory({ readyPackagedBodies: cache });
  let next = 10;
  for (const id of ['wasp_swarmer', 'corsair_raider', 'bruiser_brawler', 'load_tug',
    'reaver_pirate', 'lancer_sniper', 'detonator_dart']) {
    const { root, carriage, entity } = assemble(id);
    const [whole, ...parts] = hulkExemplarSpecsForShips([entity]);
    const visual = victimVisualFor(entity.data, entity.team);
    root.userData.updateDamageState({ ...entity, hull: 1, hullMax: 100 }, 1);
    const name = 'WreckCarriage_' + id;
    const draw = (spec, data, radius = entity.radius) => {
      const file = wreckPackagedFile(spec);
      const body = new THREE.Group();
      body.position.set(2,3,4);
      body.scale.setScalar(2);
      body.updateMatrix();
      body.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      assert.ok(captureReadyWreck(cache, file, spec, body, { assetId: file, residency: { key: file } }, cache.generation));
      const wreck = { ...spec, radius, id: next++, data: { ...spec.data, killedAt: 1, hulkVisual: visual, ...data } };
      assert.equal(wreckPackagedFile(wreck), file);
      const dead = factory.build(wreck);
      dead.updateMatrixWorld(true);
      assert.equal(dead.userData.hull.userData.setAttackStroke, undefined);
      assert.equal(dead.getObjectByName('Detonator Dart fuse'), undefined);
      return dead.getObjectsByProperty('name', name);
    };
    const frames = draw(whole);
    if (id === 'detonator_dart') { assert.equal(frames.length, 0); continue; }
    assert.equal(frames.length, 1, id);
    const [frame] = frames;
    assert.equal(frame.geometry.uuid, carriage.geometry.uuid);
    assert.equal(frame.material.uuid, carriage.material.uuid);
    assert.equal(frame.material.emissive.getHex(), 0);
    assert.ok(frame.getWorldPosition(new THREE.Vector3()).length() < 1e-6);
    assert.ok(Math.abs(frame.matrixWorld.elements[0] - entity.radius * .001) < 1e-6);
    assert.equal(draw(whole, { hulkVisual: { ...visual, team: 0 } }).length, 0, 'same cached body, friendly owner');
    for (const part of parts) assert.equal(draw(part).length, 0, 'never fit a complete frame onto a half');
    if (!parts.length) {
      const [remainder] = draw(whole, { fracturePiece: 'remainder', fractureVisual: visual,
        fractureVictimRadius: entity.radius }, entity.radius / 2);
      assert.ok(Math.abs(remainder.matrixWorld.elements[0] - frame.matrixWorld.elements[0]) < 1e-6);
    }
  }
});

test('stock hostiles keep their different hardware and the Dart retains its live fuse', () => {
  const shared = assemble('wasp_swarmer').carriage.material;
  assert.notEqual(shared.uuid, gunSteelMaterial.uuid);
  for (const map of [shared.map, shared.normalMap]) {
    assert.ok(map.isDataTexture && map.generateMipmaps);
    assert.equal(map.minFilter, THREE.LinearMipmapLinearFilter);
    assert.ok(map.image.data.byteLength <= 128 * 1024);
  }
  for (const id of ['wasp_swarmer', 'detonator_dart', 'corsair_raider', 'bruiser_brawler',
    'load_tug', 'reaver_pirate', 'lancer_sniper']) {
    const { root, carriage } = assemble(id);
    assert.ok(carriage?.isMesh, id);
    assert.equal(carriage.parent, root.userData.hull);
    assert.ok(carriage.geometry.index.count <= 125 * 3);
    assert.equal(carriage.material.uuid, shared.uuid);
    const { position, normal, color, uv } = carriage.geometry.attributes;
    assert.equal(position.count, uv.count);
    assert.ok(normal.normalized && uv.normalized);
    const bytes = [position, normal, color, uv].reduce((sum, attr) => sum + attr.array.byteLength, 0);
    assert.ok(bytes <= position.count * 36, 'keep the old three-float-vector budget including UVs');
    const a = new THREE.Vector2(), b = new THREE.Vector2(), c = new THREE.Vector2();
    const indices = carriage.geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      a.fromBufferAttribute(uv, indices[i]);
      b.fromBufferAttribute(uv, indices[i+1]);
      c.fromBufferAttribute(uv, indices[i+2]);
      assert.ok(Math.abs(b.sub(a).cross(c.sub(a))) > 1e-5, id + ' needs a stable normal-map basis');
    }
    if (id === 'detonator_dart') assert.ok(root.getObjectByName('Detonator Dart fuse'));
  }
  assert.equal(assemble('wasp_swarmer', { team: 0 }).carriage, undefined);
  assert.equal(assemble('wasp_swarmer', { isPlayer: true }).carriage, undefined);
});

test('the Dart fuse seats through the dorsal socket and stays open between the closing lobes', () => {
  const { root, carriage } = assemble('detonator_dart');
  const lens = root.getObjectByName('Detonator Dart fuse');
  const fixture = lens.parent, hull = root.userData.hull;
  const [skirt] = fixture.children;
  assert.equal(fixture.children.length, 2);
  assert.ok(skirt.geometry.index.count + lens.geometry.index.count <= 3 * 150);
  // A local copy lets the sightline probe include just the glass, strap
  // and moving armour, independent of the stand-in box hull in assemble().
  const model = fixture.clone();
  const [shell, glass] = model.children;
  model.updateMatrixWorld(true);
  const foot = new THREE.Box3().setFromObject(shell), aperture = new THREE.Box3().setFromObject(glass);
  assert.ok(foot.min.y < .08 && foot.max.y > .089);
  assert.ok(aperture.max.z - aperture.min.z > .12 && aperture.max.y - aperture.min.y > .07);
  const armour = new THREE.Mesh(carriage.geometry, carriage.material);
  const ray = new THREE.Raycaster();
  for (const [stroke, health] of [[0, 100], [.5, 50], [1, 100], [1, 7]]) {
    hull.userData.setAttackStroke(stroke);
    root.userData.updateDamageState({ hull: health, hullMax: 100 }, 1);
    armour.geometry = carriage.geometry;
    armour.matrixWorld.copy(carriage.matrix);
    for (const eye of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, .2, 0).normalize()]) {
      for (const z of [-.043, .043]) {
        ray.set(new THREE.Vector3(.027, .168, z).add(eye), eye.clone().negate());
        assert.equal(ray.intersectObjects([shell, glass, armour], false)[0]?.object, glass);
      }
    }
  }
});

test('matching hostiles share one carriage draw at every damage tier', t => {
  const scene = new THREE.Scene(), crowd = createCrowdDraw(scene);
  t.after(() => crowd.dispose());
  const ships = [1, 2, 3].map((id) => {
    const made = assemble('wasp_swarmer');
    scene.add(made.root);
    crowd.bind(made.root, null, id, id, 'ship');
    return made;
  });
  for (const hull of [100, 50, 20, 7]) {
    for (const { entity, root } of ships) root.userData.updateDamageState({ ...entity, hull, hullMax: 100 }, 1);
    scene.updateMatrixWorld(true);
    crowd.sync(ships.map(made => made.root));
    assert.ok(ships.every(made => crowd.shares(made.carriage)), 'hull ' + hull);
    const drawn = scene.children.filter(o => o.isInstancedMesh && o.visible && o.geometry.index.count === ships[0].carriage.geometry.index.count);
    assert.deepEqual(drawn.map(o => o.count), [3], 'hull ' + hull);
  }
});

test('a Wasp winds back on the attack clock, closes on capture and sheds only its own corners', () => {
  const { entity, root, carriage } = assemble('wasp_swarmer');
  const wingman = assemble('wasp_swarmer').carriage;
  assert.equal(carriage.geometry, wingman.geometry);
  const tracker = createShipMicroMotionTracker(), bus = createBus();
  tracker.bindEvents(bus);
  function show(time, options) {
    tracker.updateCraftMicroMotion(entity, root, time, 1 / 60, { playerId: 1, ...options });
  }
  show(1);
  bus.emit('ai:telegraph', snapshotDoctrineTell({ playerId: 1, entities: new Map([[7, entity]]) },
    { entityId: 7, targetId: 1, durationTicks: 60, kind: 'engine_flare', phase: 'engine_flare' }));
  show(1.5);
  assert.ok(carriage.position.x < -.1);
  assert.equal(wingman.position.x, 0);
  show(1.52, { tetherActive: true, tetherTargetId: 7 });
  assert.equal(carriage.position.length(), 0);
  let count = wingman.geometry.index.count;
  for (const hull of [50, 20, 7]) {
    root.userData.updateDamageState({ ...entity, hull, hullMax: 100 }, 2);
    assert.deepEqual(carriage.geometry.index.array,
      wingman.geometry.index.array.subarray(0, carriage.geometry.index.count));
    assert.ok(carriage.geometry.attributes.uv === wingman.geometry.attributes.uv);
    assert.ok(carriage.geometry.index.count < count);
    count = carriage.geometry.index.count;
  }
  assert.ok(count > wingman.geometry.index.count / 2);
});

test('both surviving Wasp heels have two recessed shutters below a broad yellow return', () => {
  const { carriage, entity, root } = assemble('wasp_swarmer');
  const { map, normalMap } = carriage.material;
  const ray = new THREE.Raycaster();
  const mesh = new THREE.Mesh(carriage.geometry, carriage.material);
  for (const hull of [100, 7]) {
    root.userData.updateDamageState({ ...entity, hull, hullMax: 100 }, 2);
    mesh.geometry = carriage.geometry;
    for (const side of [-1, 1]) {
      let slots = 0, bright = 0, relief = 0, dark = false;
      for (let y = 14; y < 72; y++) {
        ray.set(new THREE.Vector3(-1000, y, side * 286), new THREE.Vector3(1, 0, 0));
        const [hit] = ray.intersectObject(mesh, false);
        const { x, y: v } = hit.uv;
        const i = (Math.floor(v * map.image.height) * map.image.width + Math.floor(x * map.image.width)) * 4;
        const ink = map.image.data[i] / 128;
        if (ink < .25 && !dark) slots++;
        dark = ink < .25;
        if (ink >= .95) bright++;
        if (Math.abs(normalMap.image.data[i + 1] - 128) > 15) relief++;
      }
      assert.equal(slots, 2);
      assert.ok(bright > 24 && relief > 8);
    }
  }
});

test('the Wasp keeps two yellow bars per wing astern and the Reaver sheds a single pale port patch', () => {
  const wasp = assemble('wasp_swarmer');
  const reaver = assemble('reaver_pirate');
  assert.equal(wasp.carriage.material, reaver.carriage.material);
  const aft = ({ carriage }, side, matches) => {
    const { index, drawRange, attributes: { normal, position, color } } = carriage.geometry;
    const hits = new Set();
    for (let i = 0, end = Math.min(drawRange.count, index.count); i < end; i++) {
      const v = index.getX(i);
      if (normal.getX(v) > -.5 || position.getZ(v) * side <= 0) continue;
      if (matches(color.getX(v), color.getY(v), color.getZ(v))) hits.add(v);
    }
    return hits.size;
  };
  const gold = (r, g, b) => r > .2 && g > .35 * r && b < .05 * r;
  const bone = (r, g, b) => r > .1 && g > .75 * r && b > .55 * r && b < r;
  for (const side of [-1, 1]) assert.equal(aft(wasp, side, gold), 8);
  assert.equal(aft(reaver, -1, bone), 4);
  assert.equal(aft(reaver, 1, bone), 0);
  reaver.root.userData.updateDamageState({ ...reaver.entity, hull: 50, hullMax: 100 }, 2);
  assert.equal(aft(reaver, -1, bone), 0);
});

test('the inner attack plates keep their colour on both raked heels through windup and damage', () => {
  const ray = new THREE.Raycaster();
  // Probe the rear land below the bevel, in thousandths of the hull radius.
  // Looking only at the top paint missed the old all-grey returns.
  for (const [id, span, y, paint] of [
    ['load_tug', 275, 45, 0xffb521],
    ['bruiser_brawler', 267, 90, 0xab2429],
    ['lancer_sniper', 131, 88, 0xdfffe9],
    ['corsair_raider', 267, 60, 0xdd1633],
    ['detonator_dart', 190, 60, 0xff4724],
  ]) {
    const { root, carriage } = assemble(id);
    const hue = new THREE.Vector3(...new THREE.Color(paint).toArray()).normalize();
    for (const [stroke, hull] of [[0, 100], [1, 50], [1, 7]]) {
      root.userData.hull.userData.setAttackStroke(stroke);
      root.userData.updateDamageState({ hull, hullMax: 100 }, 1);
      carriage.updateWorldMatrix(true, false);
      for (const side of [-1, 1]) {
        const label = `${id} at ${hull}% hull on side ${side}`;
        ray.ray.origin.set(-1100, y, side * span).applyMatrix4(carriage.matrixWorld);
        ray.ray.direction.set(1, 0, 0).transformDirection(carriage.matrixWorld);
        const [hit] = ray.intersectObject(carriage, false);
        assert.ok(hit?.face.normal.x < 0 && hit.face.normal.y > .1, label);
        const color = new THREE.Vector3().fromBufferAttribute(carriage.geometry.attributes.color, hit.face.a);
        assert.ok(color.normalize().dot(hue) > .99999, label);
      }
    }
  }
});
