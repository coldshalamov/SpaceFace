import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { confine } from '../src/features/tare/rock.js';
import { rooms } from '../src/features/tare/rooms.js';
import { keepShadowSlots } from '../src/render/opening/well/stage.js';
import { followDrawer } from '../src/render/opening/well/camera.js';
import { works } from '../src/render/opening/well/works.js';
import { fallingIron } from '../src/render/opening/well/fallingIron.js';
import { sill } from '../src/render/opening/well/sill.js';
import { roomLamp } from '../src/render/opening/well/carriers.js';
import { stone } from '../src/render/opening/well/galleries.js';
import { prisonRopes } from '../src/render/opening/well/ropes.js';

test('Well has two hundred recessed drawers and the molten bed goes dark with the Hearth', () => {
  const root = new T.Group();
  const steel = new T.MeshStandardMaterial();
  const k = {
    rock: steel, wall: steel, trim: steel, hatch: steel, white: new T.MeshBasicMaterial(),
    stencil: new T.Texture(), sinter: new T.Texture(),
  };
  const gate = { broken: false };
  const site = { rooms: rooms.filter(room => ['well', 'haulway'].includes(room.id)), doors: [null, null, gate] };
  const update = stone(root, k, site);
  assert.equal(root.getObjectByName('Tare well').userData.drawers, 200);
  const lamps = Array.from({ length: 200 }, (_, i) => roomLamp(i)).filter(Boolean);
  assert.equal(lamps.length, 67);
  assert.equal(new Set(lamps.map(lamp => lamp.g)).size, lamps.length);
  const vault = root.getObjectByProperty('name', 'Tare well').children.find(m => m.geometry?.name === 'Well crown');
  vault.geometry.computeBoundingBox();
  assert.ok(vault.geometry.boundingBox.min.y > 130 * Math.sin(34 * Math.PI / 180) + 12);
  const fire = root.getObjectByProperty('isPointLight', true);
  update(site, 1);
  assert.ok(fire.intensity > 0);
  const plug = root.children.flatMap(m => m.children).find(m => m.geometry?.type === 'DodecahedronGeometry');
  assert.equal(plug.visible, false);
  site.method = 'bury';
  site.out = 1;
  update(site, 1.1);
  const dropping = plug.position.y;
  update(site, 1.6);
  assert.ok(plug.visible && plug.position.y < dropping);
  site.method = 'drain';
  update(site, 1.7);
  assert.ok(!plug.visible);
  site.method = 'boil';
  update(site, 1.05);
  assert.ok(fire.intensity > 50000);
  const haulway = root.getObjectByName('Tare haulway');
  assert.equal(haulway.visible, false);
  gate.broken = true;
  site.out = 2;
  update(site, 4);
  assert.equal(fire.intensity, 0);
  assert.equal(haulway.visible, true);
  assert.equal(root.getObjectByProperty('isSpotLight', true).intensity, 0);
  root.updateMatrixWorld();
  const ids = new Set();
  root.traverse(m => {
    const g = m.geometry;
    if (m.material?.map?.isDataTexture && g?.attributes.uv) {
      const uv = g.attributes.uv;
      for (let i=0; i<uv.count; i++) assert.ok(uv.getY(i) >= 0 && uv.getY(i) <= 1);
    }
    if (g?.attributes.color) assert.ok(g.attributes.color.array.every(Number.isFinite));
    for (const part of m.userData.tareParts ?? []) {
      ids.add(part.id);
      if ('slot' in part) assert.ok(part.slot >= 0 && part.slot < m.count);
      else assert.ok(part.first >= 0 && part.count > 0 &&
        part.first + part.count <= (g.index?.count ?? g.attributes.position.count));
    }
    if (m.isInstancedMesh) assert.ok(m.instanceMatrix.array.every(Number.isFinite));
  });
  for (let i = -5; i < 8; i++) assert.ok(ids.has('gallery/0/landing/' + i));
  for (let i = 0; i < 200; i++) assert.ok(ids.has('cell/' + i + '/frame'));
  for (let i = 0; i < 11; i++) assert.ok(ids.has('hearth/grate/' + i));
});

test('the escape keeps the same nine light and shadow slots across the hall cut', () => {
  const scene = new T.Scene(), well = new T.Group(), hall = new T.Group(), actors = new T.Group();
  scene.add(well,hall,actors,new T.PointLight());
  actors.add(new T.SpotLight(),new T.SpotLight(),new T.PointLight());
  for (const room of [well,hall]) room.add(new T.DirectionalLight(),new T.HemisphereLight(),new T.PointLight());
  const key = new T.DirectionalLight(), thrower = new T.SpotLight();
  key.castShadow = thrower.castShadow = true;
  well.add(key,thrower);
  hall.visible = false;
  const update = keepShadowSlots(scene);
  function slots() {
    update();
    const lights = [];
    scene.traverseVisible(o => { if (o.isLight) lights.push(o.type + o.castShadow); });
    return lights.sort();
  }
  const first = slots();
  assert.equal(first.length,9);
  well.visible = false;
  hall.visible = true;
  assert.deepEqual(slots(),first);
  assert.equal(key.intensity + thrower.intensity,0);
});

test('an intervening wall bank fades over 200 ms and returns clear of the sightline', () => {
  const root = new T.Group(), trim = new T.MeshStandardMaterial();
  const batch = works(root, { trim, lamps: [], feet: [] });
  for (const z of [-170,-460]) {
    batch.origin(0,0,z,0,true);
    batch.beam(0xffffff,0,0,0,24,60,6);
  }
  const update = batch.finish(true);
  const camera = new T.PerspectiveCamera();
  camera.position.set(0,55,-135);
  camera.updateMatrixWorld();
  const site = { pilot: { pos: { x:0, z:-180 } } };
  const panel = root.children.find(m => m.material.alphaHash);
  const color = panel.geometry.attributes.color;
  update(site,1,camera);
  update(site,1.1,camera);
  assert.ok(Math.abs(color.getW(0)-.5) < .001);
  update(site,1.21,camera);
  assert.equal(color.getW(0),0);
  assert.equal(color.getW(color.count-1),1);
  site.pilot.pos.x = 70;
  update(site,1.42,camera);
  assert.equal(color.getW(0),1);
});

test('six guard stays draw lit wire without an arrow strip and recoil on release', () => {
  const root = new T.Group(), camera = new T.PerspectiveCamera();
  const guards = Array.from({ length: 6 }, (_, i) => ({
    tied: true, pos: { x: 210, z: i }, eye: { x: 420, z: i },
  }));
  const site = { pilot: { pos: { x: 0, z: 0 } }, state: { settings: {} }, guards, lines: [] };
  const draw = prisonRopes(root, site);
  draw(1, camera);
  const [strip, wire] = root.children;
  assert.equal(strip.visible, false);
  assert.ok(wire.material.isMeshStandardMaterial);
  assert.ok(wire.count > 0 && wire.count <= wire.instanceMatrix.count);
  const mid = () => wire.instanceMatrix.array[32 * 16 + 13];
  assert.ok(mid() < -10);
  draw(1.5, camera);
  assert.ok(mid() > 1);
  for (const g of guards) g.tied = false;
  draw(2, camera);
  draw(2.15, camera);
  assert.ok(wire.visible && wire.instanceMatrix.array.every(Number.isFinite));
  draw(2.6, camera);
  assert.ok(root.children.every(m => !m.visible));
});

test('two catches share one Rope surface and releasing both clears the strip', () => {
  const root = new T.Group();
  const site = { pilot: { pos: { x: 0, z: -230 } }, state: { settings: {} }, guards: [],
    lines: [-30, 30].map(x => ({ b: { pos: { x, z: -285 } }, runtime: { restLength: 70 }, pull: .9 })) };
  const draw = prisonRopes(root, site);
  const camera = new T.PerspectiveCamera();
  camera.position.y = 230;
  camera.updateMatrixWorld();
  draw(2, camera);
  assert.equal(root.children.length, 1);
  const rope = root.children[0];
  assert.ok(rope.geometry.drawRange.count > 0);
  assert.ok(rope.geometry.attributes.position.array.every(Number.isFinite));
  const u = rope.material.uniforms;
  assert.ok(u.uRopeColor.value[0].b > u.uRopeColor.value[0].r);
  const first = rope.geometry.attributes.position.array.slice();
  draw(2.03, camera);
  assert.ok(first.some((v, i) => v !== rope.geometry.attributes.position.array[i]));
  let calls = 0;
  draw.highlight({ render() { calls++; } }, camera);
  assert.equal(calls, 1);
  for (const line of site.lines) line.pull = 0;
  draw(2.5, camera);
  assert.ok(u.uRopeColor.value[0].b < u.uRopeColor.value[0].r);
  draw.highlight({ render() { calls++; } }, camera);
  assert.equal(calls, 1);
  site.lines.length = 0;
  draw(3, camera);
  assert.equal(rope.visible, false);
  assert.equal(rope.geometry.drawRange.count, 0);
});

test('off-centre pointer rays meet the flight plane through the reveal, chase and pullback', () => {
  const camera = new T.PerspectiveCamera(50, 16 / 9, 2, 780);
  const site = { beat: { id: 'well' }, fist: {}, lines: [],
    pilot: { pos: new T.Vector3(0, 0, -143), vel: new T.Vector3(7, 0, -40) } };
  const chase = followDrawer(camera, site);
  for (const t of [0, 1, 4, 7]) {
    if (t === 7) site.fist.start = 6;
    chase.follow(.25, t);
    if (!t) {
      const sky = chase.aim(40, 50, 1280, 720);
      assert.ok(Math.abs(Math.hypot(sky.x - camera.position.x, sky.z - camera.position.z) - camera.far) < .01);
    }
    for (const [x, y] of [[40, t < 2 ? 275 : 50], [1100, 680], [640, 360]]) {
      const hit = chase.aim(x, y, 1280, 720);
      const p = new T.Vector3(hit.x, 0, hit.z).project(camera);
      assert.ok(Math.abs(640 * (p.x + 1) - x) < .01);
      assert.ok(Math.abs(360 * (1 - p.y) - y) < .01);
    }
  }
});

test('the machine stays inside the middle 60 percent through a wall reversal and pullback', () => {
  for (const aspect of [16/9, 9/16]) {
    const camera = new T.PerspectiveCamera(50, aspect, 2, 780);
    const pilot = { pos: new T.Vector3(0, 0, -143), vel: new T.Vector3() };
    const site = { beat: { id: 'well' }, fist: {}, lines: [], pilot, well: {} };
    const chase = followDrawer(camera, site);
    site.well.southClosed = true;
    site.fist.start = 2;
    pilot.pos.z = -172;
    for (let i=0; i<300; i++) {
      chase.follow(1/60, 2+i/60);
      const ray = camera.getWorldDirection(new T.Vector3());
      assert.ok(-ray.y <= Math.sin(50*Math.PI/180) + 1e-6);
    }
    for (const [x,z] of [[-185,-325], [135,-219], [0,-170], [20,-482]]) {
      pilot.pos.set(x, 0, z);
      for (const v of [350, -350]) {
        pilot.vel.set(v, 0, -v);
        chase.follow(1/60, 4);
        const p = pilot.pos.clone().project(camera);
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < .6 && p.z < 1);
      }
    }
  }
});

test('the recall shot frames the machine and the mouth before the cable lands', () => {
  const camera = new T.PerspectiveCamera(50,16/9,2,780);
  const pilot = { pos:new T.Vector3(0,0,-478), vel:new T.Vector3() };
  const site = { pilot, beat:{id:'well'}, recall:{at:4}, fist:{}, lines:[] };
  const chase = followDrawer(camera,site);
  for (let i=0;i<30;i++) chase.follow(1/60,4+i/60);
  for (const point of [pilot.pos.clone(),new T.Vector3(70,-10,-300)]) {
    point.project(camera);
    assert.ok(Math.abs(point.x)<1 && Math.abs(point.y)<1 && point.z<1);
  }
});

test('the return grille closes behind the pilot and releases when the fires go out', () => {
  const pilot = { pos: { x: 0, z: -166 }, prevPos: { z: -170 }, radius: 4, mass: 10, vel: { x: 0, z: 20 } };
  const site = { pilot, doors: [], well: { strike() {} } };
  confine(site, pilot);
  assert.equal(pilot.pos.z, -166);
  pilot.pos.z = -190;
  confine(site, pilot);
  pilot.pos.z = -166;
  confine(site, pilot);
  assert.equal(pilot.pos.z, -170);
  assert.ok(pilot.vel.z <= 0);
  site.out = 4;
  pilot.pos.z = -166;
  confine(site, pilot);
  assert.equal(pilot.pos.z, -166);
});

test('the entry curtain parts around the bell and stays pinned at the lintel', () => {
  const root = new T.Group();
  const material = new T.MeshStandardMaterial();
  const part = { geometry: new T.BoxGeometry(), material };
  const site = { pilot: { pos: new T.Vector3(0, 0, -143) } };
  const draw = sill(root, { carriers: { rail: part, hose: part, rack: part },
    wall: material, hatch: material, trim: material }, site);
  draw(0);
  const links = root.getObjectByProperty('frustumCulled', false);
  const pos = i => {
    const matrix = new T.Matrix4();
    links.getMatrixAt(i, matrix);
    return new T.Vector3().setFromMatrixPosition(matrix);
  };
  const top = pos(90), end = pos(104);
  site.pilot.pos.z = -163;
  draw(.5);
  assert.ok(top.distanceTo(pos(90)) < .01);
  assert.ok(pos(104).x > end.x + 4 && pos(104).z < end.z - 5);
  assert.equal(links.count, 195);
});

test('a jamb swings into the room, then a single survivor reaches the handrail', () => {
  const root = new T.Group(), material = new T.MeshStandardMaterial();
  const part = { material, geometry: new T.BoxGeometry() };
  const door = { id: 1, x: 0, y: 0, z: 0, yaw: 0, occupant: {}, failing: 1, at: null };
  const well = { start: 0, yielding: [door], mounts: new Map(), breakage: { pieces: [] } };
  const draw = fallingIron(root, { rock: material, white: material,
    fragments: { grating: part, rail: part, frame: part, pipe: part } },
    { well, state: { entities: new Map() } });
  const position = m => {
    const matrix = new T.Matrix4();
    m.getMatrixAt(0, matrix);
    return new T.Vector3().setFromMatrixPosition(matrix);
  };
  draw(1.45);
  assert.ok(position(root.children[0]).z > 4);
  door.at = door.occupant.out = 1.52;
  draw(1.53);
  const person = root.children.find(m => m.material.vertexColors);
  assert.ok(position(person).z < .1);
  draw(8);
  assert.equal(person.count, 1);
  assert.equal(position(person).z, 3);
});

test('a torn door stays gone through the forty metre detail switch', () => {
  const root = new T.Group();
  const material = new T.MeshStandardMaterial();
  const front = { geometry: new T.BoxGeometry(), material, near: { geometry: new T.BoxGeometry(), material } };
  const k = { lamps: [], feet: [] };
  const w = works(root, k);
  w.fitting('cell/3/door');
  w.cell(front, 0, 0, 0, 1, 1);
  const field = w.finish(true);
  const t = { at: null };
  const site = { state: { entities: new Map() }, well: { yielding: [], breakage: { pieces: [] },
    mounts: new Map([['cell/3', t]]) } };
  const fall = fallingIron(root, k, site);
  const camera = new T.PerspectiveCamera(50, 1, 1, 120);
  const counts = z => {
    camera.position.z = z;
    camera.updateMatrixWorld();
    field(site, 1, camera);
    return root.children.map(m => m.count);
  };
  assert.deepEqual(counts(41), [1, 0]);
  assert.deepEqual(counts(39), [0, 1]);
  site.well.yielding.push(t);
  fall(1);
  assert.deepEqual(counts(39), [0, 0]);
  assert.deepEqual(counts(41), [0, 0]);
});
