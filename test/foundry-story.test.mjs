// The story of stages 1 to 4 of the staged Foundry: the two walls, the train behind them and the one in the crane.
// Every beat once, in order, in front of the pilot, and none of it again in a run that is picked up later.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_BILLET, FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_HOT_CRANE, FOUNDRY_WALLS, foundryLevelOf, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { buildFoundryBillet } from '../src/render/foundryBillet.js';
import { FOUNDRY_KILN_LINES } from '../src/data/foundryKilnLines.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { survivalAnnounce } from '../src/systems/survivalAnnounce.js';
import { bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';
import { CameraDirectorMode, createCameraDirector } from '../src/render/cameraDirector.js';
import { OVERHEAD_TILT_DEG } from '../src/data/cameraFraming.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';
import { rendererFoundrySet } from '../src/render/rendererFoundrySet.js';

const FUEL = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find((wall) => wall.id === 'west_freight');
const DT = 1 / 60;

/** The real renderer's handlers and the real camera director, with a pilot at (x, z). */
function lens(x, z, change = {}) {
  const pilot = { id: 1, alive: true, type: 'ship', radius: 9, pos: { x, z }, vel: { x: 0, z: 0 } };
  const director = createCameraDirector();
  director.syncFollow(x, z, 200);
  const asked = [];
  const cameraCtrl = { requestLook(look) { asked.push(look); return director.requestLook(look); } };
  const state = { mode: 'flight', playerId: 1, simTime: 0, tick: 0, run: {}, entities: new Map([[1, pilot]]), ui: { screenStack: [], docked: false },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 }, player: { targetId: null, tether: { active: false } },
    camera: { zoom: 200, tilt: 60 }, input: {}, settings: { video: { fov: 50 } }, render: { cameraCtrl }, ...change };
  const owner = { ...rendererFoundrySet, state, _foundrySet: null, _foundryWalls: { walls: {}, changes: [] } };
  const view = { followX: x, followZ: z, followZoom: 200, fov: 50, aspect: 16 / 9, tiltDeg: 60 };
  return { owner, asked, step: () => ({ ...director.step(DT, state, pilot, view) }) };
}
const wall = ({ id, x, z }, extra = {}) => ({ wallId: id, from: 'live', to: 'open', how: 'dart', pos: { x, z }, hitZ: z, t: 1, ...extra });

test('each wall is looked at as it goes, from about 300, in and out without a jump', () => {
  for (const [place, how, x, near, holdsFor] of [[FUEL, 'dart', -440, [-590, -540], 1.2], [DOOR, 'billet', -950, [-1080, -1020], 2.5]]) {
    const { owner, asked, step } = lens(x, 795);
    owner._onFoundryWall(wall(place, { how }));
    assert.equal(asked.length, 1);
    const frames = Array.from({ length: 60 * 5 }, step);
    const looking = frames.filter((f) => f.mode === CameraDirectorMode.LOOK);
    const held = looking.filter((f) => f.zoom > 285);
    assert.ok(held.length * DT > holdsFor - 0.4, `${place.id} held ${(held.length * DT).toFixed(2)} s`);
    for (const f of held) assert.ok(f.zoom < 320, `${place.id} from ${f.zoom.toFixed(0)}`);
    const { focusX, focusZ } = held.at(-1);
    assert.ok(focusX > near[0] && focusX < near[1] && Math.abs(focusZ - 795) < 15, `${place.id} at ${focusX.toFixed(0)}, ${focusZ.toFixed(0)}`);
    const steps = frames.slice(1).map((f, i) => Math.abs(f.zoom - frames[i].zoom));
    assert.ok(Math.max(...steps) < 9, `eased: at most ${Math.max(...steps).toFixed(1)} a frame`);
    assert.equal(frames.at(-1).zoom, 200, 'and his own view again');
    assert.equal(frames.at(-1).focusX, x);
  }
});

test('no look for a wall that nobody broke, one that is far off, or a hall that is only being drawn again', () => {
  const quiet = (setup, does) => { const at = lens(...setup); does(at.owner); assert.equal(at.asked.length, 0); };
  quiet([-440, 795], (owner) => owner._onFoundryWall(wall(FUEL, { how: 'stage' })));
  quiet([-440, 795], (owner) => owner._onFoundryWall(wall(FUEL, { from: 'sleeping', to: 'live' })));
  quiet([-440, 795], (owner) => owner._onFoundryWall(wall({ id: 'west_middle', x: -1150, z: 0 })));
  quiet([700, 795], (owner) => owner._onFoundryWall(wall(FUEL)));
  quiet([-440, 795, { mode: 'menu' }], (owner) => owner._onFoundryWall(wall(FUEL)));
  quiet([-440, 795, { ui: { screenStack: ['pause'] } }], (owner) => owner._onFoundryWall(wall(FUEL)));
  const { owner, asked } = lens(-440, 795);
  owner._onFoundryWall(wall(FUEL));
  owner._replayFoundryWalls({ setInnerWalls() {}, changeInnerWall() {} });
  assert.equal(asked.length, 1, 'a set built later is told of the wall and asks for nothing');
});

const CAB_LAMP = 'Foundry crane cab lamp', ROOF = 'Foundry crane roof', MARK = 'Foundry near drop mark', HOT = 'Foundry white-hot crane load';
const mesh = (set, name) => set.root.children.find((child) => child.name === name);
function hall(t, round, stagedWalls = true) {
  const set = createFoundrySet(new THREE.Scene(), { stagedWalls });
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  if (round) set.setInnerWalls(foundryWallStates({ through: 14 }, round));
  return set;
}
const draw = (set, simTime, bodies = []) => { set.installBanks(bodies, 4); set.frame(DT, null, { simTime }); };
const lampIs = (set) => {
  const c = new THREE.Color();
  mesh(set, CAB_LAMP).getColorAt(0, c);
  return Math.max(c.r, c.g, c.b) < 0.1 ? 'out' : c.r > c.b ? 'red' : 'blue';
};

test('the crane driver\'s lamp is red until the train is out, blue from then on, and blue in a run picked up after it', (t) => {
  const set = hall(t, 1);
  draw(set, 1);
  assert.equal(lampIs(set), 'red');
  set.trainTold({ phase: 'standing', t: 1 });
  set.trainTold({ phase: 'warned', t: 10 });
  draw(set, 11);
  assert.equal(lampIs(set), 'red', 'not for a train that has only sounded its horn');
  set.trainTold({ phase: 'running', t: 12 });
  const seen = [11.9, 12.1, 12.5, 14].map((time) => { draw(set, time); return lampIs(set); });
  assert.deepEqual(seen, ['red', 'out', 'blue', 'blue']);
  for (const p of [{ phase: 'standing', t: 20 }, { phase: 'warned', t: 30 }, { phase: 'running', t: 32 }]) set.trainTold(p);
  for (const time of [21, 32.1, 40]) { draw(set, time); assert.equal(lampIs(set), 'blue', `still, at ${time}`); }
  const later = hall(t);
  later.setInnerWalls({ ...foundryWallStates({ through: 14 }, 4), west_freight: 'open' });
  draw(later, 0.5);
  assert.equal(lampIs(later), 'blue');
});

test('the lamp\'s colour is in the picture wherever a pilot flies by the crane, true to its hue and under the pointer', (t) => {
  const set = hall(t, 4), lamp = mesh(set, CAB_LAMP), at = new THREE.Matrix4(), p = new THREE.Vector3(), ndc = new THREE.Vector3();
  draw(set, 1);
  const steel = set.root.children.filter((o) => o.isInstancedMesh && /crane|machinery|inner walls|truss|frames|roof/i.test(o.name) && o !== lamp && o !== mesh(set, MARK));
  assert.ok(steel.length > 4, steel.map((o) => o.name).join());
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000), tilt = OVERHEAD_TILT_DEG * Math.PI / 180, ray = new THREE.Raycaster();
  const unseen = [];
  let views = 0;
  for (const zoom of [SWARM_ZOOM.rest, SWARM_ZOOM.near]) for (let x = 50; x <= 250; x += 20) for (let z = 220; z <= 480; z += 20) {
    camera.position.set(x, zoom * Math.sin(tilt), z - zoom * Math.cos(tilt));
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld(true);
    // As he is there: what is over him has been cut away, and a lamp has gone with its rail.
    set.applyStaticSectorVisibility(camera, new THREE.Vector3(x, 0, z));
    set.root.updateMatrixWorld(true);
    for (const o of steel) o.computeBoundingSphere();
    let seen = 0;
    for (let i = 0; i < lamp.count; i++) {
      lamp.getMatrixAt(i, at);
      if (at.elements[0] < 1) continue;
      p.setFromMatrixPosition(at);
      p.y += at.elements[5] / 2;
      ndc.copy(p).project(camera);
      if (Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) > 0.9 || ndc.z > 1) continue;
      ray.set(camera.position, p.clone().sub(camera.position).normalize());
      ray.far = camera.position.distanceTo(p) - 0.5;
      const hits = [];
      for (const o of steel) if (o.visible) o.raycast(ray, hits);
      if (!hits.length) seen++;
    }
    views++;
    if (!seen) unseen.push([zoom, x, z].join(' '));
  }
  assert.deepEqual(unseen, [], `${unseen.length} of ${views} views have no lamp`);
  // All of them say the same thing. The pointer is about 0.4, 0.8, 0.85 as linear light, and the hall blooms from 1.1.
  const middle = Math.max(...lamp.geometry.attributes.color.array), c = new THREE.Color();
  const lit = () => Array.from({ length: lamp.count }, (_, i) => { lamp.getColorAt(i, c); return c.toArray().map((v) => v * middle); });
  for (const [red, green, blue] of lit()) assert.ok(red > 1 && red < 2 && green < 0.1 && blue < 0.1, `red: ${[red, green, blue]}`);
  set.trainTold({ phase: 'running', t: 2 });
  draw(set, 3);
  for (const [red, green, blue] of lit()) {
    assert.ok(blue > 0.6 && red < 0.2 && green < 0.5 && 0.2126 * red + 0.7152 * green + 0.0722 * blue < 0.45, `blue: ${[red, green, blue]}`);
  }
});

test('a load that burns through hulls glows all over through cracked scale, in the programs the plain one has', () => {
  const plain = buildFoundryBillet(FOUNDRY_BILLET);
  const load = buildFoundryBillet({ ...FOUNDRY_BILLET, data: { burnsThrough: FOUNDRY_HOT_CRANE.spentBy } });
  const [block, clamps] = load.children, vents = plain.children[1];
  assert.equal(load.children.length, 2, 'two draws, as the plain one');
  assert.equal(clamps.material, plain.children[0].material);
  assert.deepEqual(Object.keys(clamps.geometry.attributes).sort(), Object.keys(plain.children[0].geometry.attributes).sort());
  // The same light as the vents, but for the tile of scale over it. The flight program keeps a map in every basic surface.
  for (const key of ['type', 'vertexColors', 'transparent', 'toneMapped', 'fog', 'side', 'blending', 'dithering', 'alphaTest']) {
    assert.equal(block.material[key], vents.material[key], key);
  }
  assert.equal(block.material.customProgramCacheKey(), vents.material.customProgramCacheKey());
  assert.ok(block.geometry.index.count / 3 < 260, 'detail in the picture, not in triangles');
  const box = new THREE.Box3().setFromObject(load), size = box.getSize(new THREE.Vector3());
  const r = FOUNDRY_BILLET.radius;
  assert.ok(Math.abs(size.x - 1.56 * r) < 3 && Math.abs(size.z - 1.72 * r) < 3, 'the size of the body it is');
  // The light it gives, read off its faces as the pilot sees them: tile, vertex and material together.
  const { index, attributes: { position, color, uv } } = block.geometry, { data, width } = block.material.map.image;
  const read = (attribute, axis, i, bary) => bary.reduce((sum, share, k) => sum + attribute.getComponent(index.getX(i + k), axis) * share, 0);
  const texel = new THREE.Color(), faces = new Map();
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)));
    const normal = b.clone().sub(a).cross(c.clone().sub(a)), area = normal.length();
    const name = normal.normalize().toArray().map(Math.round).join();
    if (Math.max(...normal.toArray().map(Math.abs)) < 0.999) continue;
    const face = faces.get(name) ?? faces.set(name, []).get(name);
    for (let n = 0; n < 60; n++) {
      let u = (n * 0.7549) % 1, v = (n * 0.5698) % 1;
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const bary = [1 - u - v, u, v], wrap = (x) => Math.floor((x - Math.floor(x)) * width);
      const q = (wrap(read(uv, 1, i, bary)) * width + wrap(read(uv, 0, i, bary))) * 4;
      texel.setRGB(data[q] / 255, data[q + 1] / 255, data[q + 2] / 255, THREE.SRGBColorSpace);
      const light = ['r', 'g', 'b'].map((ch, k) => texel[ch] * read(color, k, i, bary) * block.material.color[ch]);
      face.push({ light, area });
    }
  }
  assert.equal(faces.size, 5);
  const mean = (list) => list.reduce((sum, { light, area }) => sum + light[0] * area, 0) / list.reduce((sum, { area }) => sum + area, 0);
  const share = (list, test) => list.filter(({ light }) => test(light)).length / list.length;
  const top = faces.get('0,1,0');
  assert.ok(mean(top) > 0.55, `it is a lamp from above: ${mean(top)}`);
  for (const [name, face] of faces) {
    assert.ok(share(face, ([red]) => red < 0.35) > 0.15, `${name} has dark scale`);
    assert.ok(share(face, ([red]) => red > 0.75) > 0.04, `${name} has bright cracks`);
    for (const { light: [red, green, blue] } of face) {
      assert.ok(red < 2.6 && green <= 0.55 * red + 0.01 && blue <= 0.12 * red + 0.01, `${name} stays orange: ${[red, green, blue]}`);
    }
  }
  const brightness = [...faces.values()].map(mean).sort((a, b) => a - b);
  for (let i = 1; i < 5; i++) assert.ok(brightness[i] > 1.04 * brightness[i - 1], `no two faces are alike: ${brightness}`);
  assert.equal(brightness[4], mean(top));
  // The broken edges read one place in the tile, and it has to be a crack.
  const seen = new Map();
  for (let i = 0; i < uv.count; i++) { const key = `${uv.getX(i)},${uv.getY(i)}`; seen.set(key, (seen.get(key) ?? 0) + 1); }
  const [edge, times] = [...seen].sort((a, b) => b[1] - a[1])[0], [x, y] = edge.split(',').map((v) => Math.floor(v * width));
  assert.ok(times > 40 && data[(y * width + x) * 4] > 245, `${times} edge points on ${data[(y * width + x) * 4]}`);
  // Over the pilot's head the block goes and the steel corners stay to say where it hangs.
  load.setClampCutaway(true);
  assert.deepEqual([block.visible, clamps.visible], [false, true]);
  load.setClampCutaway(false);
  assert.equal(block.visible, true);
});

test('a load let go at the near end: the roof slides off it, and its paint, lamps and light are where it lands', (t) => {
  const set = hall(t, 4), pools = [];
  const [warn, ...glows] = (() => {
    set.craneStory.bindLight({ addDriven(pool) { const held = { ...pool, level: 0 }; pools.push(held); return held; } });
    return pools;
  })();
  const x = FOUNDRY_CRANE.x, z = FOUNDRY_HOT_CRANE.nearDropZ;
  const load = { id: 9, type: 'prop', alive: true, pos: { x, z }, data: { propRole: 'billet', burnsThrough: 58, craneHeld: true } };
  // Where it is drawn, by the renderer's own pass over the scene.
  const roof = () => { updatePresentedSceneMatrices(set.root.parent); return mesh(set, ROOF).matrixWorld.elements[14]; };
  set.craneLoad({ entityId: 9, x, z, dropX: x, dropZ: z, departAt: 10, arriveAt: 10, whiteHot: true });
  draw(set, 10.5, [load]);
  assert.equal(roof(), 0);
  set.warnCrane({ entityId: 9, x, z, radius: 40, releaseAt: 13 });
  draw(set, 11.6, [load]);
  assert.ok(roof() > 80, 'open well before it falls');
  set.warnCrane({ entityId: 9, x, z, radius: 40, releaseAt: 13.7 });
  draw(set, 11.7, [load]);
  assert.ok(roof() > 80, 'a second warning finds it open and leaves it');
  assert.equal(mesh(set, 'Foundry billet drop zone').position.z, z);
  assert.deepEqual([warn.z, warn.level > 0.5], [z, true], 'the amber light with it');
  assert.ok(glows[0].level > 0 && Math.abs(glows[0].x - x) < 1);
  load.data.craneHeld = false;
  set.releaseCrane({ entityId: 9, at: 13 });
  draw(set, 13.1, [load]);
  assert.ok(roof() > 80 && warn.level === 0 && glows[0].level === 1);
  load.pos = { x: -300, z: 700 };
  draw(set, 20, [load]);
  assert.deepEqual([glows[0].x, glows[0].z], [-300, 700], 'its light goes where he takes it');
  draw(set, 21, [load]);
  assert.equal(roof(), 0, 'and the house shuts behind it');
  // Spent: the glow goes with it, and what sinks into the deck is the white-hot one.
  set.reclaimBillet({ entityId: 9, x: -300, z: 700 });
  draw(set, 21.1);
  assert.equal(glows[0].level, 0);
  const melt = set.root.children.filter((child) => child.name === 'Foundry billet melt' && child.visible);
  assert.equal(melt.length, 1);
  assert.equal(melt[0].children[0].geometry, mesh(set, HOT).children[0].geometry);
  // The mark is four corners round the load, flat on the deck.
  const at = new THREE.Matrix4(), marks = Array.from({ length: mesh(set, MARK).count }, (_, i) => {
    mesh(set, MARK).getMatrixAt(i, at);
    return new THREE.Vector3().setFromMatrixPosition(at);
  });
  for (const p of marks) assert.ok(Math.hypot(p.x - x, p.z - z) > 40 && Math.hypot(p.x - x, p.z - z) < 90 && Math.abs(p.y - FOUNDRY_FLOOR_TOP_Y) < 1.5);
});

test('all of it is mounted with the level and drawn once under the veil, and a run without the level has none of it', (t) => {
  const plain = hall(t, 0, false), staged = hall(t);
  for (const name of [CAB_LAMP, ROOF, MARK, HOT, 'Foundry crane cab']) {
    assert.ok(!mesh(plain, name) && mesh(staged, name), name);
  }
  assert.equal(plain.craneStory, null);
  staged.setInnerWalls(foundryWallStates({ through: 14 }, 1));
  const CRANE = 'Foundry bridge crane', RAIL = 'Foundry staged bridge crane';
  const cranes = () => [mesh(staged, CRANE).visible, mesh(staged, RAIL).visible, mesh(staged, ROOF).visible];
  assert.deepEqual(cranes(), [false, true, true]);
  assert.deepEqual(mesh(staged, CRANE).position, mesh(staged, RAIL).position);
  staged.applyStaticSectorVisibility(null, null);
  assert.equal(mesh(staged, HOT).visible, true, 'the covered draw takes the hot load\'s buffers');
  assert.equal(mesh(staged, CRANE).visible, true, 'and the plain crane\'s, for when the walls come down');
  staged.applyStaticSectorVisibility(new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, 0));
  assert.equal(mesh(staged, HOT).visible, false);
  assert.deepEqual(cranes(), [false, true, true]);
  // The hall outlives its run. The next one may have no level: it draws the crane that a plain hall draws, once.
  staged.setInnerWalls(null);
  assert.deepEqual(cranes(), [true, false, false]);
  const drawn = (set) => set.root.children.filter((child) => child.visible).map((child) => child.name).sort();
  // Seen from the same place, as each of them cuts away what is over the pilot.
  for (const set of [staged, plain]) set.applyStaticSectorVisibility(new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, 0));
  assert.deepEqual(drawn(staged), drawn(plain));
  assert.deepEqual([...mesh(staged, CRANE).instanceMatrix.array], [...mesh(plain, CRANE).instanceMatrix.array]);
  for (const name of [CAB_LAMP, MARK, 'Foundry crane cab']) assert.equal(mesh(staged, name).visible, false, 'the next run has no level');
});

/** The real game with the pilot parked at hall (x, z), and everything the story shows or says, in order. */
async function told(t, startWave, x, z, foundryStages = 4) {
  const { runtime, state, bus, player } = await bootFoundrySwarm({ startWave, request: { foundryStages } });
  t.after(() => runtime.dispose());
  const at = activeFoundryHall(state).at;
  const story = [];
  let from = state.tick;
  const tell = (what) => story.push({ what, s: (state.tick - from) / 60 });
  const view = lens(at.x + x, at.z + z);
  bus.on('foundry:wall', (p) => {
    const before = view.asked.length;
    view.owner._onFoundryWall(p);
    if (view.asked.length > before) tell(`look:${p.wallId}`);
  });
  bus.on('freight:train', (p) => tell(`train:${p.phase}`));
  bus.on('voice:say', (p) => { if (p.id.startsWith('kiln:story:')) tell(p.id.slice(5)); });
  const stay = () => {
    Object.assign(player.pos, { x: at.x + x, z: at.z + z });
    Object.assign(player.vel, { x: 0, z: 0 });
    player.hull = player.hullMax;
  };
  const step = (seconds, each) => { for (let i = 0; i < seconds * 60; i++) { stay(); runtime.step(DT); if (each?.()) return true; } return false; };
  steer(state, player, 1, 0);
  step(0.05);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  return {
    runtime, state, bus, story, step,
    /** His ships are dead and the wall is up, then something breaks it. */
    late() { bus.emit('run:waveProgress', { wave: state.run.wave, remaining: 0, total: 20, completionKind: 'cohort' }); },
    open(wallId) { runtime.getSystem('survivalArena').foundryLevel.openWall(wallId, 'dart', { byPilot: true }); },
    /** What has been told since the last time. */
    take() { from = state.tick; return story.splice(0).map(({ what }) => what); },
  };
}

test('in the real game each beat comes once, in its order, with a haul on the Rope or without', async (t) => {
  const three = await told(t, 3, -300, 795);
  three.step(1);
  assert.deepEqual(three.take(), [], 'nothing until something happens');
  three.late();
  three.step(21);
  assert.deepEqual(three.take(), ['story:fuelStands'], 'one hint, however often the late Darts come');
  // What breaks a wall is mostly a haul, and she has something to say about it all the same.
  three.state.haul = { ...three.state.haul, coreId: 99999 };
  three.open('fuel_wall');
  assert.deepEqual(three.take().sort(), ['look:fuel_wall', 'story:fuelFalls']);
  three.step(1);
  assert.deepEqual(three.take(), []);

  const four = await told(t, 4, -820, 690);
  four.step(1);
  four.late();
  four.step(1);
  assert.deepEqual(four.take(), ['story:doorStands']);
  four.open('west_freight');
  four.step(16);
  const beats = four.story.map(({ what }) => what);
  assert.deepEqual(beats.filter((what) => !what.startsWith('story')), ['look:west_freight', 'train:warned', 'train:running', 'train:standing']);
  assert.deepEqual(beats.filter((what) => what.startsWith('story')), ['story:trainComes']);
  const s = (what) => four.story.find((beat) => beat.what === what).s;
  assert.ok(s('train:warned') < 2.7 && s('train:running') > s('train:warned') + 1.4, 'the lamp and the horn, and then the train');
  assert.equal(s('story:trainComes'), s('train:running'), 'she speaks as it moves');
});

test('a run picked up after a wall tells nothing of it again, and a run without the level tells none of it', async (t) => {
  const four = await told(t, 4, -300, 795);
  four.step(4);
  assert.deepEqual(four.take(), [], 'the fuel wall went in round 3');
  const five = await told(t, 5, -300, 795, 8);
  assert.ok(foundryLevelOf(five.state.run) && activeFoundryHall(five.state).walls.west_freight === 'open', 'the level, past its freight door');
  five.step(12);
  assert.deepEqual(five.take(), []);
  const plain = await told(t, 4, -300, 795, null);
  plain.late();
  plain.bus.emit('freight:train', { phase: 'running', wave: 4, t: plain.state.simTime });
  plain.step(2);
  assert.deepEqual(plain.take().filter((what) => what !== 'train:running'), []);
});

test('which line she says is the run\'s own: the same seed says the same one, and all of them are said by some', () => {
  const speak = (seed) => {
    const state = createGameState(seed), bus = createBus();
    let text = null;
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
    Object.assign(state.run, { phase: 'active', arenaId: 'helios_core', wave: 3 });
    state.run.telemetry = { ...state.run.telemetry, foundryLevel: { through: 4 } };
    survivalAnnounce.init({ state, bus, helpers: {} });
    bus.on('voice:say', (p) => { if (p.id === 'kiln:story:fuelFalls') text = p.text; });
    bus.emit('run:waveStarted', { wave: 3, tick: 0 });
    bus.emit('foundry:wall', wall(FUEL));
    survivalAnnounce.destroy();
    return text;
  };
  assert.deepEqual(new Set(Array.from({ length: 60 }, (_, seed) => speak(seed + 1))), new Set(FOUNDRY_KILN_LINES['story:fuelFalls'].lines));
  assert.equal(speak(7), speak(7));
});
