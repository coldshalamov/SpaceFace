// The story of stages 1 to 4 of the staged Foundry: the two walls, the train behind them and the one in the crane.
// Every beat once, in order, in front of the pilot, and none of it again in a run that is picked up later.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_BILLET, FOUNDRY_CRANE } from '../src/data/foundryArenaPlan.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_HOT_CRANE, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { buildFoundryBillet } from '../src/render/foundryBillet.js';
import { CameraDirectorMode, createCameraDirector } from '../src/render/cameraDirector.js';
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

test('a load that burns through hulls is white-hot all over, in the programs the plain one has', () => {
  const plain = buildFoundryBillet(FOUNDRY_BILLET);
  const load = buildFoundryBillet({ ...FOUNDRY_BILLET, data: { burnsThrough: FOUNDRY_HOT_CRANE.spentBy } });
  const materials = (body) => new Set(body.children.map((part) => part.material));
  assert.deepEqual(materials(load), materials(plain), 'nothing new to compile');
  const [block, clamps] = load.children;
  assert.deepEqual(Object.keys(block.geometry.attributes).sort(), Object.keys(plain.children[1].geometry.attributes).sort());
  assert.deepEqual(Object.keys(clamps.geometry.attributes).sort(), Object.keys(plain.children[0].geometry.attributes).sort());
  const box = new THREE.Box3().setFromObject(load), size = box.getSize(new THREE.Vector3());
  const r = FOUNDRY_BILLET.radius;
  assert.ok(Math.abs(size.x - 1.56 * r) < 3 && Math.abs(size.z - 1.72 * r) < 3, 'the size of the body it is');
  // How much of what the pilot sees from above gives light, and what light.
  const lit = (body) => {
    let area = 0, white = 0;
    for (const { geometry, material } of body.children.filter((part) => part.material.isMeshBasicMaterial)) {
      const { index, attributes: { position, color } } = geometry;
      for (let i = 0; i < index.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)));
        const up = b.clone().sub(a).cross(c.clone().sub(a)).y / 2;
        if (up <= 0.01) continue;
        const glow = [0, 1, 2].map((k) => ['r', 'g', 'b'].map((ch, n) => color.getComponent(index.getX(i + k), n) * material.color[ch]));
        if (Math.max(...glow.map(([red]) => red)) < 0.5) continue;
        area += up;
        if (glow.some(([red, green, blue]) => red > 1.5 && green > 0.7 * red && blue > 0.2 * red)) white += up;
      }
    }
    const whole = 1.56 * 1.72 * r * r;
    return { area: area / whole, white: white / whole };
  };
  assert.ok(lit(plain).area < 0.3 && lit(plain).white === 0, JSON.stringify(lit(plain)));
  assert.ok(lit(load).area > 0.75 && lit(load).white > 0.3, JSON.stringify(lit(load)));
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
  const roof = () => mesh(set, ROOF).position.z;
  set.craneLoad({ entityId: 9, x, z, dropX: x, dropZ: z, departAt: 10, arriveAt: 10, whiteHot: true });
  draw(set, 10.5, [load]);
  assert.equal(roof(), 0);
  set.warnCrane({ entityId: 9, x, z, radius: 40, releaseAt: 13 });
  draw(set, 11.6, [load]);
  assert.ok(roof() > 80, 'open well before it falls');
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
  const boxes = (set) => mesh(set, 'Foundry bridge crane').instanceMatrix.array;
  assert.notDeepEqual([...boxes(plain)], [...boxes(staged)], 'only the staged house has a roof that comes off');
  assert.equal(plain.craneStory, null);
  staged.applyStaticSectorVisibility(null, null);
  assert.equal(mesh(staged, HOT).visible, true, 'the covered draw takes the hot load\'s buffers');
  staged.applyStaticSectorVisibility(new THREE.PerspectiveCamera(), new THREE.Vector3(0, 0, 0));
  assert.equal(mesh(staged, HOT).visible, false);
  staged.setInnerWalls(null);
  for (const name of [CAB_LAMP, MARK, 'Foundry crane cab']) assert.equal(mesh(staged, name).visible, false, 'the next run has no level');
});
