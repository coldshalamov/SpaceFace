// The story of stages 1 to 4 of the staged Foundry: the two walls, the train behind them and the one in the crane.
// Every beat once, in order, in front of the pilot, and none of it again in a run that is picked up later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOUNDRY_WALLS } from '../src/data/foundryStages.js';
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
