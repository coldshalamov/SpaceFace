import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLIGHT_PASSAGES, PASSAGE_BEAM, PASSAGE_ENTRY, PASSAGE_EXIT, passagePoint } from '../src/data/flightPassages.js';
import { VAULT_BY_SECTOR, WRECK_VAULTS } from '../src/data/wreckVaults.js';
import { sectorGlobalOrigin, sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { buildAuthoredPlaceProp, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { createPassageView, lowPassageEye, passageApproach, seatWreckEye } from '../src/render/flightPassageView.js';
import { buildHoldGeometry, CAVITY_DEPTH, FRAME_PITCH, LIGHT_ROWS, PLATE_DEPTH, RAIL_ROWS, TRIM } from '../src/render/wreckHoldKit.js';
import { passageBarSpec } from '../src/world/flightPassageLayout.js';
import { createGameState } from '../src/core/gameState.js';
import { createChaseCamera } from '../src/render/camera.js';
import { evaluateShadeRegions } from '../src/render/nocturne/shadeRegions.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';
import { cameraRoofAt } from '../src/render/cameraClearanceGuard.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

function entranceFrame(site, zoom = 144, quiet = false, chase = false, custom = false) {
  const at = (x,z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  const ship = { id:1, type:'ship', alive:true, isPlayer:true, team:0, radius:10, maxSpeed:153,
    pos:at(0, PASSAGE_ENTRY - 38), vel:{ x:0, z:0 }, rot:site.rot + Math.PI/2, flags:{}, data:{} };
  const state = {
    mode:'flight', run:{kind:'adventure'}, playerId:ship.id, player:{},
    world:{currentSectorId:site.sectorId}, entities:new Map([[ship.id,ship]]),
    camera:{zoom, tilt:60}, settings:{video:{fov:50, motionReduce:quiet}},
    render:{}, input:{}, tick:0, simTime:0,
  };
  if (chase) {
    state.camera.zoomView = 'racing';
    state.settings.gameplay = { steeringView:'racing', steeringViewChosen:true, racingRigCustom:custom };
  }
  const rig = createChaseCamera(state, { innerWidth:1440, innerHeight:900 });
  rig.snapToPlayer();
  beginWorldFrame({ presentedS:0, jumped:true });
  for (let tick = 1; tick <= 90; tick++) {
    state.tick = tick;
    state.simTime = tick / 60;
    const history = { count:1, ticks:[{ tick, simTime:state.simTime, rate:1 }] };
    rig.follow(beginWorldFrame({ wallDt:1/60, presentedS:state.simTime, history }), 1, ship.pos);
  }
  rig.obj.updateMatrixWorld(true);
  const project = (x,z,y=0) => {
    const pt = at(x,z);
    const v = new THREE.Vector3(pt.x, y, pt.z).project(rig.obj);
    return Math.max(Math.abs(v.x), Math.abs(v.y));
  };
  return { player:project(0,PASSAGE_ENTRY - 38), bend:project(...site.flank[0]),
    ...(chase && site.crest ? { hoops:site.crest.map(([z,y]) => project(0,z,y)) } : {}),
    ...(site.freightLift ? { tub:project(site.load[1], site.load[2]),
      crane:Math.max(...[-1,1].map(side => project(side * PASSAGE_BEAM.halfWidth, 0, chase ? -PASSAGE_BEAM.minDepth : 20))) } : {}),
    obstruction:project(0,site.spans[0][2]), distance:state.camera.displayedZoom };
}

test('Chase shows the first green hoop and the blue dive together on the default approach', t => {
  t.after(resetWorldFrame);
  for (const site of FLIGHT_PASSAGES.filter(s => s.crest)) {
    const frame = entranceFrame(site, 144, false, true);
    assert.ok(frame.player < .6 && frame.obstruction < .95, site.name);
    assert.ok(frame.hoops.every(h => h < .94), site.name + ' at ' + frame.hoops);
    const custom = entranceFrame(site, 144, false, true, true);
    const quiet = entranceFrame(site, 144, true, true);
    assert.ok(Math.abs(quiet.player - custom.player) < .001);
    assert.ok(Math.abs(frame.player - custom.player) > .01);
  }
});

test('overhead arrival shows the first bend and the blocked line before the pilot has to choose', t => {
  t.after(resetWorldFrame);
  const obscured = [];
  for (const site of FLIGHT_PASSAGES) {
    const frame = entranceFrame(site);
    if (!(frame.player < .64 && frame.bend < .95 && frame.obstruction < .95)) {
      obscured.push([site.name, ...Object.values(frame).map(n => Math.round(n * 100) / 100)]);
    }
  }
  assert.deepEqual(obscured, [], JSON.stringify(obscured));
  assert.ok(entranceFrame(FLIGHT_PASSAGES[0], 78).distance < 95);
  assert.ok(entranceFrame(FLIGHT_PASSAGES[0], 144, true).distance <= 150);
});

test('Freight Lift lights wrap the arm down to the dive limit and follow the two bodies across views', t => {
  t.after(resetWorldFrame);
  const site = FLIGHT_PASSAGES[0], overhead = entranceFrame(site);
  assert.ok(overhead.tub < .9 && overhead.crane < .96);
  assert.ok(entranceFrame(site, 144, false, true).crane < .96);
  const state = createGameState(47), scene = new THREE.Scene(), view = createPassageView(scene, state);
  t.after(() => view.dispose());
  state.mode = 'flight';
  state.world.currentSectorId = site.sectorId;
  state.playerId = 7;
  state.entities.set(7, { alive:true, pos:sectorLocalToGlobalForSector(site.entry, site.sectorId) });
  view.frame();
  const [batch] = scene.children, m = new THREE.Matrix4(), c = new THREE.Color();
  const wraps = [], tips = [];
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, m);
    const [x,y,z] = m.elements.slice(12);
    if (y > 0 && Math.abs(x) === PASSAGE_BEAM.halfWidth && !z) wraps.push(i);
    // Both halves meet at the lowest point of each arrow on each face.
    const end = -.5 * Math.sign(m.elements[1]);
    if (Math.abs(y + m.elements[1] * end + PASSAGE_BEAM.minDepth) > .001) continue;
    assert.equal(Math.abs(x + m.elements[0] * end), PASSAGE_BEAM.halfWidth);
    tips.push(Math.sign(z));
  }
  assert.deepEqual(tips.sort(), [-1,-1,-1,-1,1,1,1,1]);
  const colours = () => wraps.map(i => { batch.getColorAt(i, c); return c.getHex(); });
  const blue = 0x53ccff, mint = 0x84ffde;
  assert.deepEqual(colours(), [blue,blue]);
  const marks = { beams:0, turns:0, hoops:0 };
  state.passageLampView = { id:site.id, dir:1, ...marks, load:{ ...marks } };
  view.frame();
  assert.ok(wraps.every(i => batch.instanceColor.array[3*i+2] > 1));
  Object.assign(state.settings.gameplay, { steeringView:'racing', steeringViewChosen:true });
  state.passageLampView.beams++;
  view.frame();
  assert.equal(colours().filter(hex => hex === mint).length, 1);
  state.passageLampView.load.beams++;
  view.frame();
  assert.deepEqual(colours(), [mint,mint]);
  state.passageLampView = null;
  view.frame();
  assert.deepEqual(colours(), [blue,blue]);
});

test('every solid resolves to a packaged placement or a measured procedural mesh, including both types of keel', () => {
  const built = new Set();
  for (const site of [...FLIGHT_PASSAGES, ...WRECK_VAULTS]) {
    for (const [i, [key, x,, span,, low = x === 0]] of site.bars.entries()) {
      const prop = { type:'fx', id:100 + i, alive:true, ...passageBarSpec(site, i) };
      assert.equal(!!prop.data.passageKeel, low, site.name);
      if (low) assert.ok(prop.radius >= span / 2, key + ' needs projectile coverage to both tips');
      const file = resolvePlaceFileForEntity(prop);
      const family = key + low + !!site.walls;
      if (file && built.has(family)) continue;
      const root = buildAuthoredPlaceProp(prop);
      assert.ok(root, prop.data.placeId + ' missing visual factory admission');
      built.add(family);
      if (low) {
        assert.equal(root.userData.cameraPassage(0, -43), true, key);
        assert.equal(root.userData.cameraPassage(0, -3), false, key);
      } else if (site.walls) {
        const admit = pilot => root.userData.cameraPassage(0,-54,0,0,0,0,pilot);
        assert.equal(admit(null), false);
        assert.equal(admit({vaultId:'another'}), false);
        assert.equal(admit({vaultId:site.id}), true);
      } else assert.equal(root.userData.cameraPassage, undefined);
      if (file) {
        assert.ok(file.endsWith(prop.data.placeId + '.glb'), file);
      } else {
        // The baffle's corner handles project beyond the solid slab.
        const body = key === 'baffle' ? root.getObjectByName('nb_slab') : root;
        const width = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3()).x;
        assert.ok(Math.abs(width - span) < span * 0.035, key + ' drew ' + width + ' instead of ' + span);
      }
    }
  }
});

test('the light batch follows rebasing, leaves ordinary flight alone and never leaks into Swarm', () => {
  const state = createGameState(73311);
  const scene = new THREE.Scene();
  state.mode = 'flight';
  const pilot = { id:993, alive:true };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  const view = createPassageView(scene, state);
  let batch;
  for (const site of FLIGHT_PASSAGES) {
    const id = state.world.currentSectorId = site.sectorId;
    const at = (x, z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), id);
    pilot.pos = at(0, PASSAGE_ENTRY);
    const sector = sectorGlobalOrigin(id);
    state.world.frameOrigin = { x:sector.x-222, z:sector.z+42 };
    assert.equal(passageApproach(state, pilot), 1);
    view.frame();
    batch ??= scene.children[0];
    assert.deepEqual(scene.children.map(n => n.uuid), [batch.uuid]);
    assert.ok(batch.visible && batch.isInstancedMesh && batch.count >= 32 && batch.count <= batch.instanceMatrix.count);
    assert.deepEqual(batch.position.toArray(), [site.center[0]+222, 0, site.center[1]-42]);
    assert.ok(batch.material.vertexColors && batch.geometry.getAttribute('color'));
    assert.ok(batch.geometry.index.count / 3 * batch.count < 16000);
    const colours = [];
    const color = new THREE.Color();
    for (let i = 0; i < batch.count; i++) {
      batch.getColorAt(i, color);
      colours.push(color.getHex());
    }
    assert.equal(colours.filter(c => c === 0xff6276).length, site.bank ? 4 : 0);
    assert.equal(colours.includes(0x9dff72), false, 'high lights leave overhead combat clear');
    if (site.crest) {
      state.settings.gameplay.steeringView = 'racing';
      state.settings.gameplay.steeringViewChosen = true;
      view.frame();
      assert.equal(batch.count, colours.length + 8 * site.crest.length);
      assert.ok(batch.geometry.index.count / 3 * batch.count < 16000);
      const m = new THREE.Matrix4();
      for (const [index, [z, y, r]] of site.crest.entries()) {
        for (let i = 0; i < 8; i++) {
          const slot = colours.length + index * 8 + i;
          batch.getMatrixAt(slot, m);
          batch.getColorAt(slot, color);
          assert.equal(color.getHex(), 0x9dff72);
          assert.equal(m.elements[14], z);
          assert.ok(Math.abs(Math.hypot(m.elements[12], m.elements[13] - y) - r) < 0.001);
        }
      }
      state.settings.gameplay.steeringView = 'overhead';
      view.frame();
      assert.equal(batch.count, colours.length);
    }
    const vault = VAULT_BY_SECTOR[id];
    assert.equal(colours.filter(c => c === 0xce94ff).length, vault ? 2 : 0);
    if (vault) {
      if (vault.vents) {
        const m = new THREE.Matrix4(), trails = [[], []];
        colours.forEach((color, i) => {
          if (color !== 0x98ffde) return;
          batch.getMatrixAt(i, m);
          const local = m.elements[12] - vault.offset;
          if (m.elements[14] < 100) trails[Number(local > 0)].push([local, m.elements[13], m.elements[14]]);
        });
        assert.deepEqual(trails.map(t => t.length), [4, 4]);
        for (const [i, [x, y, z]] of trails[0].entries()) {
          assert.deepEqual(trails[1][i], [-x, y, z], 'centre the rising lights on the opening');
          if (i) assert.ok(y > trails[0][i-1][1] && z > trails[0][i-1][2]);
        }
      }
      pilot.pos = at(vault.offset, PASSAGE_ENTRY);
      assert.equal(passageApproach(state, pilot), 1);
      pilot.pos = at(vault.offset * 2, 0);
      view.frame();
      assert.ok(batch.visible, vault.name + ' is approached from its outer side');
    }
    pilot.pos = at(0, 1380);
    view.frame();
    assert.equal(passageApproach(state, pilot), 0);
    assert.equal(batch.visible, false);
  }
  state.run = { kind:'survival', phase:'active' };
  pilot.pos = sectorLocalToGlobalForSector(FLIGHT_PASSAGES.at(-1).entry, state.world.currentSectorId);
  view.frame();
  assert.equal(batch.visible, false);
  assert.equal(passageApproach(state, pilot), 0);
  view.dispose();
  view.dispose();
  assert.equal(scene.children.length, 0);
});

test('only the attached local load lights a way out, and the start takes over without another draw', () => {
  const state = createGameState(47), scene = new THREE.Scene();
  const view = createPassageView(scene, state);
  state.mode = 'flight';
  state.playerId = 7;
  const countMint = batch => {
    let n = 0;
    const c = new THREE.Color();
    for (let i = 0; i < batch.count; i++) {
      batch.getColorAt(i, c);
      if (c.getHex() === 0x84ffde) n++;
    }
    return n;
  };
  for (const site of FLIGHT_PASSAGES) {
    const id = state.world.currentSectorId = site.sectorId;
    const pos = sectorLocalToGlobalForSector(passagePoint(site, ...site.towPath[0]), id);
    state.entities.set(7, { id:7, alive:true, pos });
    state.entities.set(11, { id:11, alive:true, data:{ oneOffId:site.id + '_load' } });
    state.player.tether = { active:true, targetId:8 };
    state.passageLampView = null;
    Object.assign(state.settings.gameplay, { steeringView:'racing', steeringViewChosen:true });
    view.frame();
    const [batch] = scene.children, plain = batch.count;
    assert.equal(countMint(batch), 0);
    state.player.tether.targetId = 11;
    view.frame();
    assert.equal(batch.count, plain + 4);
    assert.equal(countMint(batch), 4, site.name);
    assert.ok(batch.count <= batch.instanceMatrix.count, site.name);
    assert.ok(batch.geometry.index.count / 3 * batch.count < 16000, site.name);
    const version = batch.instanceMatrix.version;
    view.frame();
    assert.equal(batch.instanceMatrix.version, version);
    const first = { beams:0, turns:0, hoops:0 };
    state.passageLampView = { id:site.id, dir:-Math.sign(site.load[2]), ...first, load:first };
    view.frame();
    assert.equal(batch.count, plain);
    assert.equal(countMint(batch), 2);
    state.player.tether.active = false;
    state.passageLampView = null;
    view.frame();
    assert.equal(countMint(batch), 0);
  }
  view.dispose();
});

test('a cleared mark shines mint, the next mark brightens and the far threshold takes the winning colour', () => {
  const state = createGameState(47), scene = new THREE.Scene();
  const view = createPassageView(scene, state);
  state.mode = 'flight';
  state.playerId = 7;
  const m = new THREE.Matrix4(), c = new THREE.Color();
  for (const [key, n, tint, lamps] of [['turns', 4, 0xffb453, 2], ['beams', 3, 0x53ccff, 10], ['hoops', 3, 0x9dff72, 8]]) {
    const site = key === 'hoops' ? FLIGHT_PASSAGES.find(s => s.crest) : FLIGHT_PASSAGES[2];
    const id = state.world.currentSectorId = site.sectorId;
    state.entities.set(7, { id:7, alive:true, pos:sectorLocalToGlobalForSector(site.entry,id) });
    Object.assign(state.settings.gameplay, { steeringView:'racing', steeringViewChosen:true });
    view.frame();
    const [batch] = scene.children;
    const base = batch.instanceColor.array.slice();
    function at(tint, levelOnly = false) {
      const positions = [];
      for (let i = 0; i < batch.count; i++) {
        batch.getColorAt(i, c);
        batch.getMatrixAt(i, m);
        if (c.getHex() === tint && (!levelOnly || m.elements[13] === 0)) positions.push(m.elements[14]);
      }
      return positions;
    }
    for (const dir of [-1, 1]) {
      state.passageLampView = { id:site.id, dir, beams:0, turns:0, hoops:0, [key]:1 };
      view.frame();
      const version = batch.instanceColor.version;
      assert.equal(at(0x84ffde).length, lamps);
      assert.ok(at(0x84ffde).every(z => z*dir < 0));
      assert.ok(batch.instanceColor.array.some((x,i) => x > 1 && base[i] <= 1));
      view.frame();
      assert.equal(batch.instanceColor.version, version);
      state.passageLampView[key] = n;
      view.frame();
      assert.equal(at(0x84ffde).length, n * lamps);
      assert.equal(at(tint,true).filter(z => z === (dir > 0 ? PASSAGE_EXIT : PASSAGE_ENTRY)).length, 2);
      state.passageLampView.load = { beams:0, turns:0, hoops:0, [key]:n - 1 };
      view.frame();
      const threshold = dir > 0 ? PASSAGE_ENTRY : PASSAGE_EXIT;
      assert.deepEqual(at(0x84ffde,true), [threshold, threshold]);
      assert.equal(at(0x84ffde).length, 2 + (n - .5) * lamps);
      assert.equal(at(tint,true).filter(z => z === (dir > 0 ? PASSAGE_EXIT : PASSAGE_ENTRY)).length, 0);
      const waiting = batch.instanceColor.version;
      view.frame();
      assert.equal(batch.instanceColor.version, waiting);
      state.passageLampView.load[key]++;
      view.frame();
      assert.equal(at(0x84ffde).length, 2 + n * lamps);
      assert.equal(at(tint,true).filter(z => z === (dir > 0 ? PASSAGE_EXIT : PASSAGE_ENTRY)).length, 2);
      state.passageLampView = null;
      view.frame();
      assert.deepEqual(batch.instanceColor.array, base);
    }
  }
  view.dispose();
});

test('each of the five drum faces and crowns seals independently, even after Continue and a view change', () => {
  const state = createGameState(918), scene = new THREE.Scene();
  const site = FLIGHT_PASSAGES.find(s => s.id === 'passage_phoebe_echo');
  state.mode = 'flight';
  state.world.currentSectorId = site.sectorId;
  state.playerId = 27;
  state.entities.set(27, { id: 27, alive: true, pos: sectorLocalToGlobalForSector(site.entry, site.sectorId) });
  const view = createPassageView(scene, state);
  const drums = site.bars.filter(b => b[0] === 'drum');
  const color = new THREE.Color(), m = new THREE.Matrix4();
  let revision;
  for (const mask of [5, 7, 15, 31, 0]) {
    state.story.flags.passage_phoebe_echo_drums = mask;
    state.settings.gameplay.steeringViewChosen = true;
    state.settings.gameplay.steeringView = mask === 7 ? 'racing' : 'overhead';
    view.frame();
    const batch = scene.children[0], sealed = new Array(5).fill(0);
    assert.equal(scene.children.length, 1);
    for (let i = 0; i < batch.count; i++) {
      batch.getColorAt(i, color);
      if (color.getHex() !== 0x98ffde) continue;
      batch.getMatrixAt(i, m);
      const slot = drums.findIndex(([, x, z, length]) =>
        Math.abs(m.elements[12] - x) <= length * .51 && Math.abs(m.elements[14] - z) <= length * .2);
      assert.ok(slot >= 0);
      sealed[slot]++;
    }
    assert.deepEqual(sealed, drums.map((_, i) => mask & (1 << i) ? 8 : 0));
    assert.ok(!revision || batch.instanceColor.version > revision);
    revision = batch.instanceColor.version;
    view.frame();
    assert.equal(batch.instanceColor.version, revision);
  }
  view.dispose();
});

test('only the fired drum or slag goes dark, including a return during its recharge', () => {
  const state = createGameState(912);
  const scene = new THREE.Scene();
  state.mode = 'flight';
  const pilot = { id: 997, alive: true };
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  const view = createPassageView(scene, state);
  const traps = FLIGHT_PASSAGES.filter(s => s.trap);
  assert.deepEqual(traps.map(site => site.trap.kind).sort(), ['blast', 'drain']);
  for (const site of traps) {
    state.world.currentSectorId = site.sectorId;
    pilot.pos = sectorLocalToGlobalForSector(site.entry, site.sectorId);
    const arc = site.trap.kind === 'drain';
    const tint = arc ? 0x24eaff : 0xff6220;
    const key = site.id + '_trap_' + site.trap.bars[0] + '_ready';
    state.simTime = 110;
    state.story.flags[key] = 117;
    view.frame();
    const batch = scene.children[0];
    const color = new THREE.Color(), m = new THREE.Matrix4();
    function lit() {
      const result = [];
      for (let i = 0; i < batch.count; i++) {
        batch.getColorAt(i, color);
        if (color.getHex() !== tint) continue;
        batch.getMatrixAt(i, m);
        result.push(m.elements[12]);
      }
      return result;
    }
    const each = arc ? 5 : 6;
    assert.equal(lit().length, (site.trap.bars.length - 1) * each);
    const x = site.bars[site.trap.bars[0]][1];
    assert.ok(!lit().includes(x));
    const rev = batch.instanceColor.version;
    state.simTime = 116.99;
    view.frame();
    assert.equal(batch.instanceColor.version, rev, 'no continuous colour upload');
    state.simTime = 117;
    view.frame();
    assert.equal(lit().length, site.trap.bars.length * each);
    assert.ok(lit().includes(x));
    assert.equal(batch.instanceColor.version, rev + 1);
    state.story.flags[key] = 133;
    view.frame();
    assert.equal(batch.instanceColor.version, rev + 2);
    assert.ok(!lit().includes(x));
  }
  view.dispose();
});

test('wreck plates take the bow light while the live strips stay lit across all seven holds', () => {
  const state = createGameState(834), scene = new THREE.Scene();
  const pilot = { id: 367, alive: true };
  state.mode = 'flight';
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  const view = createPassageView(scene, state);
  let disposals = 0, plateDisposals = 0, lampDisposals = 0, textureDisposals = 0, stones = 0, stoneDisposals = 0;
  for (const [index, vault] of WRECK_VAULTS.entries()) {
    state.world.currentSectorId = vault.sectorId;
    pilot.pos = sectorLocalToGlobalForSector(passagePoint(vault, 0, 0), vault.sectorId);
    view.frame();
    const batch = scene.children[0], [hold] = batch.children;
    assert.equal(batch.children.length, 1);
    const [plate, lamp, stone] = hold.material;
    assert.equal(lamp, batch.material);
    assert.ok(plate.isMeshStandardMaterial && plate.vertexColors && hold.receiveShadow && hold.castShadow);
    assert.ok(!plate.transparent && !lamp.transparent && lamp.isMeshBasicMaterial);
    const { groups, attributes } = hold.geometry;
    assert.equal(plate.map, plate.bumpMap);
    assert.equal(plate.lightMap.channel, 1);
    assert.equal(textureDisposals, 2 * index);
    for (const texture of [plate.map, plate.lightMap]) {
      texture.addEventListener('dispose', () => textureDisposals++);
    }
    for (const uv of [attributes.uv, attributes.uv1]) {
      assert.equal(uv.count, attributes.position.count);
      assert.ok(uv.array.every(Number.isFinite));
    }
    const bounce = plate.lightMap.image.data;
    const power = (depth, side) => {
      const i = (depth * 2 + side) * 4;
      return bounce[i] + bounce[i+1] + bounce[i+2];
    };
    assert.ok(power(73,0) > power(66,0) && power(66,0) > power(42,0));
    assert.equal(power(73,1), power(42,1), 'the far face does not see the rail');
    for (let j = 0; j < attributes.position.count; j++) if (attributes.position.getY(j) < -84) {
      assert.ok(attributes.uv1.getY(j) * LIGHT_ROWS < RAIL_ROWS, 'the lamps inside the walls do not light the floor');
    }
    // Ice, stone and slag are a third draw, with the field rock's own picture on the plates' shader.
    const rocky = vault.bars.some(([key,,,,, low]) => !low && ['ice', 'stone', 'slag'].includes(key));
    assert.equal(groups.length, rocky ? 3 : 2, vault.name);
    assert.equal(hold.material.length, groups.length);
    assert.ok(groups[0].count > groups[1].count && groups[1].count > 0);
    assert.equal(groups[1].start, groups[0].count);
    assert.equal(groups.at(-1).start + groups.at(-1).count, hold.geometry.index.count);
    if (stone) {
      assert.equal(stone.customProgramCacheKey(), plate.customProgramCacheKey());
      assert.deepEqual(stone.defines, plate.defines);
      assert.equal(stone.lightMap.channel, plate.lightMap.channel);
      stone.addEventListener('dispose', () => stoneDisposals++);
      stones++;
    }
    const normal = new THREE.Vector3();
    for (let j = 0; j < attributes.normal.count; j++) {
      assert.ok(Math.abs(normal.fromBufferAttribute(attributes.normal, j).lengthSq() - 1) < 1e-5, vault.name);
    }
    assert.equal(plateDisposals, index);
    assert.equal(lampDisposals, 0);
    plate.addEventListener('dispose', () => plateDisposals++);
    if (!index) lamp.addEventListener('dispose', () => lampDisposals++);
    // Broken decks, frames, torn plates and bilge cost about what a large ship does. Still one mesh.
    assert.ok(hold.geometry.index.count / 3 < 17000, [vault.name, hold.geometry.index.count / 3]);
    assert.equal(disposals, index);
    const ray = new THREE.Raycaster();
    batch.updateMatrixWorld(true);
    for (const [i, [, x, z,,, low]] of vault.bars.entries()) {
      const row = passageBarSpec(vault, i);
      const origin = new THREE.Vector3(row.pos.x, -54, row.pos.z);
      const offset = new THREE.Vector3(-Math.sin(row.rot), 0, Math.cos(row.rot));
      ray.set(origin.addScaledVector(offset, -52), offset);
      // The paint has no pointer action. Probe its triangles directly.
      const hits = [];
      THREE.Mesh.prototype.raycast.call(hold, ray, hits);
      const near = hits.sort((a,b) => a.distance - b.distance)[0];
      if (low) {
        assert.ok(!near || Math.abs(near.distance - 52) > 20, [vault.name,x,z]);
      } else {
        const wall = row.data.vaultBulkhead;
        assert.ok(near && near.distance <= 52 - wall.hz + PLATE_DEPTH + CAVITY_DEPTH + .01, [vault.name,i,near?.distance,wall.hz]);
      }
    }
    hold.geometry.addEventListener('dispose', () => disposals++);
    view.frame();
    assert.equal(disposals, index);
  }
  view.dispose();
  assert.equal(disposals, WRECK_VAULTS.length);
  assert.equal(plateDisposals, WRECK_VAULTS.length);
  assert.equal(textureDisposals, 2 * WRECK_VAULTS.length);
  assert.equal(lampDisposals, 1);
  assert.ok(stones > 0);
  assert.equal(stoneDisposals, stones);
});

test('a hold far off goes up one wall a frame, and is whole before the pilot can see it', () => {
  const state = createGameState(834), scene = new THREE.Scene(), view = createPassageView(scene, state);
  const pilot = { id: 367, alive: true }, vault = WRECK_VAULTS[0];
  state.mode = 'flight';
  state.playerId = pilot.id;
  state.entities.set(pilot.id, pilot);
  state.world.currentSectorId = vault.sectorId;
  const at = passagePoint(vault, 900, 0);
  pilot.pos = sectorLocalToGlobalForSector(at, vault.sectorId);
  let frames = 0;
  while (!scene.getObjectByName('Wreck lower decks') && frames < 60) { view.frame(); frames++; }
  const whole = scene.getObjectByName('Wreck lower decks');
  assert.ok(whole && frames <= vault.bars.length + 3, String(frames));
  const { geometry } = buildHoldGeometry(vault);
  assert.deepEqual(whole.geometry.attributes.position.array, geometry.attributes.position.array);
  geometry.dispose();
  view.dispose();
});

test('what a pilot sees of a wreck wall is where the hull stops', () => {
  const ray = new THREE.Raycaster(), side = new THREE.MeshBasicMaterial();
  for (const vault of WRECK_VAULTS) {
    for (const i of vault.bars.keys()) {
      const wall = passageBarSpec(vault, i).data.vaultBulkhead;
      if (!wall) continue;
      // One wall on its own, in its own place in the order, turned into its own frame.
      const { geometry } = buildHoldGeometry({ ...vault, bars: vault.bars.map((bar, j) => j === i ? bar : [...bar.slice(0, 5), true]) });
      const [key, x, z,, yaw] = vault.bars[i], label = [vault.name, i, key];
      const rock = key === 'ice' || key === 'stone' || key === 'slag';
      geometry.translate(-vault.offset - x, 0, -z).rotateY(yaw * Math.PI / 180);
      const mesh = new THREE.Mesh(geometry, [side, side, side]);
      const at = geometry.attributes.position;
      for (let n = 0; n < at.count; n++) {
        if (at.getY(n) <= wall.bottom + 2.01) continue;
        const proud = Math.max(Math.abs(at.getX(n)) - wall.hx, Math.abs(at.getZ(n)) - wall.hz);
        assert.ok(proud <= TRIM, [...label, 'stands proud by', proud]);
      }
      for (const dir of [-1, 1]) {
        let framed = -wall.hx, gap = 0;
        for (let u = -wall.hx + .5; u < wall.hx; u += 1) {
          if (rock && Math.abs(u) > wall.hx - PLATE_DEPTH - 1) continue;
          ray.set(new THREE.Vector3(u, -69, dir * (wall.hz + 20)), new THREE.Vector3(0, 0, -dir));
          const [hit] = ray.intersectObject(mesh);
          const depth = hit ? hit.distance - 20 : Infinity;
          assert.ok(depth <= PLATE_DEPTH + CAVITY_DEPTH, [...label, 'opens at', u, depth]);
          if (depth <= .75) { gap = Math.max(gap, u - framed); framed = u; }
        }
        // The narrowest hull is wider than this, so it always meets steel at the collider's own face.
        if (!rock) assert.ok(Math.max(gap, wall.hx - framed) <= FRAME_PITCH * 1.5, [...label, dir, gap, wall.hx - framed]);
      }
      geometry.dispose();
    }
  }
});

test('only enclosed wrecks cut skylight below the deck and the shade follows a rebase', t => {
  const state = createGameState(834), view = createPassageView(new THREE.Scene(), state);
  t.after(() => view.dispose());
  state.mode = 'flight';
  state.playerId = 367;
  const pilot = { id: 367, alive: true };
  state.entities.set(pilot.id, pilot);
  for (const vault of WRECK_VAULTS) {
    state.world.currentSectorId = vault.sectorId;
    pilot.pos = sectorLocalToGlobalForSector(passagePoint(vault, 0, 0), vault.sectorId);
    const at = y => evaluateShadeRegions({ x: 0, y, z: 0 }).broadFloor;
    state.world.frameOrigin = { x: pilot.pos.x, z: pilot.pos.z };
    view.frame();
    assert.equal(at(0), 1);
    if (vault.id === 'vault_io_reach' || vault.id === 'vault_orcus_shadow') {
      assert.ok(at(-52) < .25 && at(-52) < at(-20) && at(-20) < 1);
      state.ui.docked = true;
      view.frame();
      assert.equal(at(-52), 1);
      state.ui.docked = false;
      view.frame();
      assert.ok(at(-52) < .25);
      state.world.frameOrigin.x -= 600;
      view.frame();
      assert.equal(at(-52), 1);
      assert.ok(evaluateShadeRegions({ x: 600, y: -52, z: 0 }).broadFloor < .25);
    } else assert.equal(at(-52), 1);
  }
});

test('Ward Nine brownout travels between two crosses, spares the rails and respects reduced flash', t => {
  const state = createGameState(834), scene = new THREE.Scene(), registry = new NocturneRegistry();
  const view = createPassageView(scene, state, { _nocturne: { registry } });
  t.after(() => view.dispose());
  const vault = VAULT_BY_SECTOR.sector_io_reach;
  state.mode = 'flight';
  state.playerId = 367;
  state.world.currentSectorId = vault.sectorId;
  const pos = sectorLocalToGlobalForSector(passagePoint(vault, 0, 0), vault.sectorId);
  state.entities.set(367, { id: 367, alive: true, pos });
  state.world.frameOrigin = { x: pos.x, z: pos.z };
  state.simTime = 0;
  view.frame();
  assert.equal(registry.size, 2);
  const [a,b] = registry.sources;
  const hold = scene.getObjectByName('Wreck lower decks');
  const colors = hold.geometry.attributes.color;
  const initial = colors.array.slice();
  const across = p => p.x * vault.cos + p.z * vault.sin;
  assert.ok(across(a.position) < -130 && across(b.position) > 130);
  state.simTime = 5;
  view.frame();
  assert.ok(a.power < .1 && b.power > .6);
  const changed = colors.array.reduce((n, v, i) => n + Number(v !== initial[i]), 0);
  assert.equal(changed, 2 * 8 * 3);
  for (let i = 0; i < 180; ++i) { state.simTime += 1/60; view.frame(); }
  assert.ok(colors.updateRanges.length <= 2);
  state.settings.video.flashReduce = true;
  view.frame();
  assert.equal(a.power, b.power);
  const x = a.position.x;
  state.world.frameOrigin.x += 750;
  state.simTime = 2.5;
  view.frame();
  assert.equal(a.power, b.power);
  assert.ok(Math.abs(a.position.x - x + 750) < 1e-6);
  state.mode = 'menu';
  view.frame();
  assert.ok(!a.enabled && !b.enabled);
  view.dispose();
  assert.equal(registry.size, 0);
});

test('the low Chase eye stays on the pilot side of every wreck interior, including after rebasing', () => {
  const scene = new THREE.Scene(), state = createGameState(118);
  state.mode = 'flight';
  state.playerId = 71;
  const pilot = { id:71, alive:true };
  state.entities.set(71, pilot);
  const view = createPassageView(scene, state);
  const ray = new THREE.Raycaster(), offset = new THREE.Vector3(), hits = [];
  for (const site of WRECK_VAULTS) {
    state.world.currentSectorId = site.sectorId;
    const origin = state.world.frameOrigin = sectorGlobalOrigin(site.sectorId);
    pilot.pos = sectorLocalToGlobalForSector(passagePoint(site, 0, 0), site.sectorId);
    view.frame();
    scene.updateMatrixWorld(true);
    const hold = scene.getObjectByName('Wreck lower decks');
    const blocked = (pilot, pose) => {
      ray.ray.origin.set(pose.eyeX, pose.eyeY, pose.eyeZ);
      offset.subVectors(pilot, ray.ray.origin);
      ray.far = offset.length();
      ray.ray.direction.copy(offset).normalize();
      hits.length = 0;
      THREE.Mesh.prototype.raycast.call(hold, ray, hits);
      return hits.length > 0;
    };
    let hidden = 0;
    for (const i of site.bars.keys()) {
      const row = passageBarSpec(site,i), wall = row.data.vaultBulkhead;
      if (!wall) continue;
      const u = -Math.sin(row.rot), v = Math.cos(row.rot);
      for (const d of [-1,1]) {
        const p = new THREE.Vector3(row.pos.x-origin.x+u*d*(wall.hz+28), -69, row.pos.z-origin.z+v*d*(wall.hz+28));
        const pose = { eyeX:p.x-u*d*95, eyeZ:p.z-v*d*95, eyeY:-58, lookX:p.x+u*d*21, lookZ:p.z+v*d*21 };
        // Beside a corner this spot can lie in the next wall, where no hull fits.
        if (site.bars.some((_, j) => {
          const other = passageBarSpec(site,j), box = other.data.vaultBulkhead;
          if (!box) return false;
          const dx = p.x + origin.x - other.pos.x, dz = p.z + origin.z - other.pos.z, c = Math.cos(other.rot), s = Math.sin(other.rot);
          return Math.abs(dx*c + dz*s) < box.hx && Math.abs(dz*c - dx*s) < box.hz;
        })) continue;
        if (!blocked(p, pose)) continue;
        hidden++;
        const seat = {};
        assert.equal(seatWreckEye(state,seat,p,origin,pose,1/60,0), null);
        assert.equal(seatWreckEye(state,seat,p,origin,pose,1/60,1), site.id);
        assert.ok(seat.arm < 1);
        assert.equal(blocked(p,pose), false, [site.name,i,d]);
      }
    }
    assert.ok(hidden >= 8, site.name);
  }
  view.dispose();
});

test('switching views under the quarry roof never sends the lens outside the chamber to look through its wall', t => {
  t.after(resetWorldFrame);
  const site = WRECK_VAULTS[0];
  const at = (x,z) => sectorLocalToGlobalForSector(passagePoint(site, x, z), site.sectorId);
  // Actual position at the exit turn while hauling the Lapidary hopper.
  const ship = { id:1, type:'ship', isPlayer:true, alive:true, flags:{}, data:{}, radius:14, maxSpeed:153,
    pos:{...at(-20,-115), y:-69}, vel:{x:0,z:0}, rot:site.rot-7*Math.PI/180 };
  const state = {
    mode:'flight', run:{kind:'adventure'}, playerId:1, player:{}, entities:new Map([[1,ship]]),
    world:{currentSectorId:site.sectorId}, render:{}, input:{}, camera:{zoom:144,tilt:60},
    settings:{video:{fov:50},gameplay:{steeringView:'overhead',steeringViewChosen:true}},
  };
  const scene = new THREE.Scene(), view = createPassageView(scene, state);
  t.after(() => view.dispose());
  view.frame();
  scene.updateMatrixWorld(true);
  const decks = scene.getObjectByName('Wreck lower decks');
  const owner = { _meshes:new Map(), _meshesVersion:1 };
  // Use each prop's real camera admission with its measured wall footprint.
  for (const i of site.bars.keys()) {
    const spec = passageBarSpec(site,i), wall = spec.data.vaultBulkhead;
    const prop = buildAuthoredPlaceProp({id:i+10,type:'fx',...spec});
    const root = new THREE.Group();
    root.position.set(spec.pos.x,0,spec.pos.z);
    root.rotation.y = -spec.rot;
    Object.assign(root.userData, {kind:'wreck', authoredAssetState:'authored', cameraPassage:prop.userData.cameraPassage});
    root.add(new THREE.Mesh(new THREE.BoxGeometry(wall ? 2*wall.hx : site.bars[i][3],
      wall ? wall.top*2 : 28, wall ? wall.hz*2 : 24)));
    root.updateMatrixWorld(true);
    owner._meshes.set(i,root);
  }
  const clearance = () => {};
  clearance.roofAt = (x,z,pad) => cameraRoofAt(owner,x,z,pad);
  const cam = createChaseCamera(state,{innerWidth:1280,innerHeight:720});
  cam.snapToPlayer();
  resetWorldFrame();
  beginWorldFrame({presentedS:0,jumped:true});
  let previous, nearest = Infinity;
  for (let tick=1; tick<=225; tick++) {
    state.tick = tick;
    state.simTime = tick/60;
    state.camera.zoomView = state.settings.gameplay.steeringView = tick>45 && tick<=145 ? 'racing' : 'overhead';
    const history = {count:1,ticks:[{tick,simTime:state.simTime,rate:1}]};
    cam.follow(beginWorldFrame({wallDt:1/60,presentedS:state.simTime,history}),1,ship.pos,clearance);
    cam.obj.updateMatrixWorld(true);
    const eye = cam.obj.position, p = new THREE.Vector3().copy(ship.pos);
    const dir = p.clone().sub(eye), hits = [];
    nearest = Math.min(nearest, dir.length());
    const ray = new THREE.Raycaster(eye,dir.normalize(),0,p.distanceTo(eye));
    THREE.Mesh.prototype.raycast.call(decks,ray,hits);
    assert.equal(hits.length,0,'wall across sightline at ' + tick);
    if (previous && tick>45) assert.ok(eye.distanceTo(previous)<30,'camera jump at ' + tick);
    assert.ok(Math.abs(p.project(cam.obj).y)<.64, 'keep the whole ship on screen at ' + tick);
    previous = eye.clone();
  }
  assert.ok(nearest < 50);
  assert.equal(state.camera.viewMix,0);
});

test('the stern eye stays below the beam on a dive without displacing the pilot or raising a lower custom camera', () => {
  const pose = { eyeY:-15, focusY:-50 };
  lowPassageEye(pose, -50, 0, 1);
  lowPassageEye(pose, -50, 1, 0);
  assert.equal(pose.eyeY, -15);
  lowPassageEye(pose, -50, 1, 1);
  assert.deepEqual(pose, { eyeY:-39, focusY:-50 });
  pose.eyeY = -46;
  lowPassageEye(pose, -50, 1, 1);
  assert.equal(pose.eyeY, -46);
});

test('hidden-hull trace follows the presented pose, preserves apparent size and retires on hull and view changes', t => {
  const prev = { document: globalThis.document, Path2D: globalThis.Path2D };
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  });
  const ink = { scale() {}, stroke() {}, fill() {}, save() {}, clip() {}, fillRect() {}, restore() {} };
  globalThis.document = { createElement: () => ({ getContext: () => ink }) };
  const paths = [];
  globalThis.Path2D = class { constructor(d) { paths.push(d); } };
  const scene = new THREE.Scene(), state = createGameState(47), ship = new THREE.Group();
  const site = FLIGHT_PASSAGES[0], id = state.playerId = 55;
  state.world.currentSectorId = site.sectorId;
  state.mode = 'flight';
  state.camera.zoomView = 'overhead';
  const pilot = { radius: 14, data: { defId:'ship_kestrel' }, pos: { x:site.center[0], z:site.center[1], y:-50 } };
  state.entities.set(id, pilot);
  const camera = new THREE.PerspectiveCamera(54, 1.7, 0.1, 10000);
  const view = createPassageView(scene, state, { _meshes:new Map([[id, ship]]) });
  view.frame();
  const echo = () => scene.getObjectByName('Underpass hull echo');
  const initial = echo();
  assert.ok(initial?.visible && paths.length >= 1);
  assert.equal(initial.material.depthFunc, THREE.GreaterDepth);
  assert.equal(initial.material.depthWrite, false);
  const path = paths[0];
  ship.position.set(100, -48, 140);
  ship.rotation.y = -1.12;
  ship.updateMatrixWorld();
  for (const y of [92, 215, 520]) {
    camera.position.set(110, y, 182);
    camera.lookAt(ship.position);
    camera.updateMatrixWorld();
    initial.onBeforeRender(null, scene, camera);
    const local = new THREE.Vector3(22.5, 0, 0);
    const nose = local.clone().multiplyScalar(pilot.radius * 1.84 / 45).applyMatrix4(ship.matrixWorld).project(camera);
    const ghost = local.applyMatrix4(initial.matrixWorld).project(camera);
    assert.ok(Math.hypot(ghost.x - nose.x, ghost.y - nose.y) < 1e-7);
    assert.ok(ghost.z < nose.z, 'the hull cannot obscure its own echo');
  }
  state.camera.zoomView = 'racing';
  view.frame();
  assert.ok(!initial.visible);
  state.camera.zoomView = 'overhead';
  pilot.pos.y = 0;
  view.frame();
  assert.ok(!initial.visible);
  let retired = 0;
  initial.material.map.addEventListener('dispose', () => retired++);
  paths.length = 0;
  pilot.pos.y = -46;
  pilot.data.defId = 'ship_ironback';
  view.frame();
  assert.equal(retired, 1);
  assert.notEqual(paths[0], path);
  assert.ok(echo().visible);
  view.dispose();
  assert.equal(scene.children.length, 0);
});
