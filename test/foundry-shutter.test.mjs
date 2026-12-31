// The Weighbridge's shutter as it is drawn, against the simulation's word for when it is solid, and the dead enemy door
// in the same room.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, FOUNDRY_WEIGHBRIDGE_SHUTTER, foundryDoorsFrom, planFoundryHall, setFoundryHallWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_SHUTTER_FALL_S, FOUNDRY_SHUTTER_LIFT_S, foundryDeadDoorBack } from '../src/data/foundryShutter.js';
import { FOUNDRY_STAGES, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_DEAD_DOOR } from '../src/render/arenaSets/foundryShutter.js';
import { FOUNDRY_LEVEL_PLAN } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { rendererFoundrySet } from '../src/render/rendererFoundrySet.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { DT, bootFoundrySwarm, steer } from './helpers/foundryHallRuntime.mjs';

const ID = FOUNDRY_WEIGHBRIDGE_SHUTTER;
const STEEL = 'Foundry shutter', LAMPS = 'Foundry shutter lamps';
const X = -1524, Z = 800, HALF = 90;
const BREAK = foundryWallStates({ through: 14 }, 4, 1, true);
const DOOR_ROW = FOUNDRY_LEVEL_PLAN.doors.indexOf(FOUNDRY_DEAD_DOOR);

const mesh = (set, name) => set.root.children.find((child) => child.name === name);
const pilotAt = (x, z, radius = 12) => ({ id: 1, isPlayer: true, type: 'ship', alive: true, radius, pos: { x, z } });

function mount(t, states = BREAK, options = { stagedWalls: true }) {
  const set = createFoundrySet(new THREE.Scene(), options);
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  if (states) set.setInnerWalls(states);
  return set;
}
const draw = (set, simTime, bodies = []) => { set.installBanks(bodies, 4); set.frame(DT, null, { simTime }); };
const move = (set, to, t) => set.changeInnerWall({ t, wallId: ID, to, how: 'stage' });

/** Every box of a batch as its eight corners, hall-local. */
function corners(set, name) {
  const batch = mesh(set, name), at = new THREE.Matrix4(), out = [];
  if (!batch?.visible) return out;
  for (let i = 0; i < batch.count; i++) {
    batch.getMatrixAt(i, at);
    out.push([-0.5, 0.5].flatMap((x) => [-0.5, 0.5].flatMap((y) => [-0.5, 0.5].map((z) => new THREE.Vector3(x, y, z).applyMatrix4(at)))));
  }
  return out;
}
const leaves = (set) => corners(set, STEEL).filter((box) => box[0].x < -1490);
/** How much of the doorway's length has steel somewhere over it, 0 to 1. */
function covered(set) {
  let over = 0;
  const spans = leaves(set).map((box) => [Math.min(...box.map((p) => p.z)), Math.max(...box.map((p) => p.z))]);
  for (let z = Z - HALF + 1; z < Z + HALF; z++) if (spans.some(([from, to]) => z >= from && z <= to)) over++;
  return over / (2 * HALF - 1);
}
/** The colours of the lamps that are on the leaves and of those in the sill. */
function lampsAre(set) {
  const batch = mesh(set, LAMPS), c = new THREE.Color(), at = new THREE.Matrix4();
  const out = { leaf: new Set(), sill: new Set() };
  for (let i = 0; i < batch.count; i++) {
    batch.getColorAt(i, c);
    out[i < batch.count - 4 ? 'leaf' : 'sill'].add(Math.max(c.r, c.g, c.b) < 0.1 ? 'out' : c.r > c.b ? 'red' : 'blue');
  }
  batch.getMatrixAt(batch.count - 1, at);
  assert.ok(at.elements[13] < FOUNDRY_FLOOR_TOP_Y + 2, 'the last four lie in the sill');
  return `${[...out.leaf]} ${[...out.sill]}`;
}

test('its lamps keep their colour and leave the pilot\'s pointer the brightest blue in the doorway', (t) => {
  const set = mount(t), batch = mesh(set, LAMPS), lens = batch.geometry.attributes.color, c = new THREE.Color();
  const middle = Math.max(...lens.array);
  const lamp = () => { batch.getColorAt(batch.count - 1, c); return [c.r, c.g, c.b].map((v) => v * middle); };
  draw(set, 1);
  const [, green, blue] = lamp();
  // The pointer in the game's own picture is about 0.4, 0.8, 0.85 as linear light, and the hall blooms from 1.1.
  assert.ok(blue > 0.6 && green < 0.5, `blue sill: ${lamp()}`);
  assert.ok(0.2126 * lamp()[0] + 0.7152 * green + 0.0722 * blue < 0.45, 'darker than the pointer');
  set.setInnerWalls({ ...BREAK, [ID]: 'sleeping' });
  const [red, g, b] = lamp();
  assert.ok(red > 1 && red < 2 && g < 0.1 && b < 0.1, `red leaves: ${lamp()}`);
});

test('every warning lamp in the deck sits in a steel seat, under a cage that leaves its middle clear', (t) => {
  const set = mount(t);
  draw(set, 1);
  const box = (points) => new THREE.Box3().setFromPoints(points);
  const lens = [...corners(set, LAMPS), ...corners(set, 'Foundry crane cab lamp')].map(box).filter((b) => b.max.y < FOUNDRY_FLOOR_TOP_Y + 4);
  assert.equal(lens.length, 10, 'four in the sill and six along the runway');
  const steel = corners(set, 'Foundry inner walls').map(box).filter((b) => b.max.y < FOUNDRY_FLOOR_TOP_Y + 4);
  for (const lamp of lens) {
    const { x, z } = lamp.getCenter(new THREE.Vector3());
    assert.ok(steel.some((b) => b.min.x < lamp.min.x - 2 && b.max.x > lamp.max.x + 2 && b.min.z < lamp.min.z - 2 && b.max.z > lamp.max.z + 2 && b.max.y < lamp.min.y), `no seat at ${x}, ${z}`);
    const cage = steel.filter((b) => b.max.y > lamp.max.y && b.intersectsBox(lamp.clone().expandByScalar(1)));
    assert.equal(cage.length, 2, `cage at ${x}, ${z}`);
    for (const b of cage) assert.ok(Math.max(b.min.x - x, x - b.max.x, b.min.z - z, z - b.max.z) > 4, 'the tube shows between the bars');
  }
});

test('up, nothing of it is in the doorway; down, it closes it from wall to wall over the sill\'s lamps', (t) => {
  const set = mount(t);
  draw(set, 1);
  assert.equal(set.shutter.up, 1);
  for (const box of leaves(set)) for (const p of box) {
    assert.ok(Math.abs(p.z - Z) > HALF - 0.01, `steel at ${p.z.toFixed(1)}`);
    assert.ok(Math.abs(p.z - Z) < HALF + 70, 'they stand on the wall and not over the floor of either room');
    assert.ok(Math.abs(p.x - X) < 27);
  }
  assert.equal(lampsAre(set), 'out blue');
  set.setInnerWalls({ ...BREAK, [ID]: 'sleeping' });
  assert.equal(set.shutter.up, 0, 'a run picked up with it down shows it down');
  assert.equal(covered(set), 1);
  assert.equal(lampsAre(set), 'red red');
  // The sill's lamps are inside the leaves' own steel.
  const sill = corners(set, LAMPS).slice(-4).flat();
  const cores = leaves(set).filter((box) => box[7].z - box[0].z > 80 && box[7].x - box[0].x > 40).map((box) => new THREE.Box3().setFromPoints(box));
  assert.equal(cores.length, 2);
  for (const p of sill) assert.ok(cores.some((core) => p.x > core.min.x && p.x < core.max.x && p.z > core.min.z && p.z < core.max.z && p.y < core.max.y));
});

test('it falls with its weight and seats hard, and goes up quicker than it falls', (t) => {
  assert.ok(FOUNDRY_SHUTTER_FALL_S < 0.5, 'inside the time to stop that foundrySafeRoom.js leaves a pilot');
  assert.ok(FOUNDRY_SHUTTER_LIFT_S < FOUNDRY_SHUTTER_FALL_S);
  const set = mount(t);
  draw(set, 9);
  move(set, 'sleeping', 10);
  const path = (from, seconds, n) => Array.from({ length: n + 1 }, (_, i) => { draw(set, from + seconds * i / n); return set.shutter.up; });
  draw(set, 9.99);
  assert.equal(set.shutter.up, 1, 'the picture has not reached that tick');
  const fall = path(10, FOUNDRY_SHUTTER_FALL_S, 10);
  assert.equal(fall[0], 1);
  assert.equal(fall.at(-1), 0);
  const steps = fall.slice(1).map((up, i) => fall[i] - up);
  assert.ok(steps.every((step, i) => step > 0 && (i === 0 || step > steps[i - 1])), `faster and faster: ${steps.map((s) => s.toFixed(3))}`);
  const rest = path(10.31, 1, 20);
  assert.ok(rest.every((up) => up === 0), 'and it does not bounce');
  // Dust and sparks on the frame it lands, once, and none for a picture that comes to it late.
  const thrown = (from, ...times) => {
    const other = mount(t), here = { x: 0, z: 0 }, n = [];
    const pool = { spawnSpark() { n[n.length - 1]++; }, spawnEmber() { n[n.length - 1]++; }, spawnPuff() { n[n.length - 1]++; }, hasPuffFamily: () => true };
    other.shutter.change(ID, 'sleeping', from);
    for (const time of times) { n.push(0); other.shutter.frame(time, here, here, pool); }
    return n;
  };
  const [falling, landing, after] = thrown(10, 10.2, 10.31, 10.4);
  assert.ok(falling === 0 && landing > 20 && after === 0, `${falling} ${landing} ${after}`);
  assert.deepEqual(thrown(10, 14), [0]);
  const { version } = mesh(set, STEEL).instanceMatrix;
  draw(set, 12);
  assert.equal(mesh(set, STEEL).instanceMatrix.version, version, 'nothing is uploaded while it stands still');
  move(set, 'open', 20);
  const lift = path(20, FOUNDRY_SHUTTER_LIFT_S, 10);
  assert.deepEqual([lift[0], lift.at(-1)], [0, 1]);
  assert.ok(lift[5] > 0.7, 'most of it at once');
  assert.equal(lampsAre(set), 'out blue');
  // The lamps never say open while it is not.
  move(set, 'sleeping', 30);
  draw(set, 30.01);
  assert.equal(lampsAre(set), 'red red');
  draw(set, 31);
  move(set, 'open', 40);
  draw(set, 40.1);
  assert.equal(lampsAre(set), 'red red');
});

test('told to turn back in the middle it goes on from where it is, and a jump in time ends any move', (t) => {
  const set = mount(t);
  draw(set, 9);
  move(set, 'sleeping', 10);
  draw(set, 10.2);
  const half = set.shutter.up;
  assert.ok(half > 0.2 && half < 0.9);
  move(set, 'open', 10.2);
  draw(set, 10.2);
  assert.ok(Math.abs(set.shutter.up - half) < 1e-6);
  draw(set, 10.25);
  assert.ok(set.shutter.up > half);
  draw(set, 60);
  assert.equal(set.shutter.up, 1);
  move(set, 'sleeping', 61);
  draw(set, NaN);
  assert.equal(set.shutter.up, 0);
});

test('at any speed and frame rate the pilot never touches a shutter drawn open, nor flies through one drawn shut', (t) => {
  const set = mount(t);
  let clock = 0;
  for (const hz of [30, 60, 144]) for (const speed of [40, 250, 700, 1400]) for (const jolt of [false, true]) {
    const label = `${hz} Hz, ${speed}${jolt ? ' from a standstill' : ''}`;
    // Down: it is let go no nearer to him than 40 and half a second of his speed. A jolt comes after that.
    const at = clock += 100;
    draw(set, at - 1, [pilotAt(-1200, Z)]);
    draw(set, at - 0.001, [pilotAt(-1488 + 12 + 40 + (jolt ? 0 : speed / 2), Z)]);
    move(set, 'sleeping', at);
    let gap = 40 + (jolt ? 0 : speed / 2), last = 1;
    for (let i = 1; i <= hz * 3 && gap > 0; i++) {
      gap = Math.max(0, gap - speed / hz);
      draw(set, at + i / hz, [pilotAt(X + 24 + 12 + gap, Z)]);
      assert.ok(set.shutter.up <= last + 1e-9, `${label}: it only falls`);
      last = set.shutter.up;
      if (gap <= 1) assert.equal(set.shutter.up, 0, `${label}: he is at the steel`);
    }
    // Up: he asks for it from 150 off its face, or sits against it when it goes.
    const then = clock += 100;
    gap = jolt ? 0.5 : 138;
    draw(set, then - 0.001, [pilotAt(X + 36 + gap, Z)]);
    move(set, 'open', then);
    for (let i = 1; i <= hz * 5 && gap > -60; i++) {
      gap -= speed / hz;
      draw(set, then + i / hz, [pilotAt(X + 36 + gap, Z)]);
      if (gap < -6) assert.equal(set.shutter.up, 1, `${label}: he is ${-gap} into the doorway`);
    }
  }
  // Sitting against it he still sees it go up.
  clock += 100;
  move(set, 'sleeping', clock);
  draw(set, clock + 1, [pilotAt(X + 36, Z)]);
  move(set, 'open', clock + 2);
  draw(set, clock + 2.03, [pilotAt(X + 36, Z)]);
  assert.ok(set.shutter.up > 0 && set.shutter.up < 0.6, `${set.shutter.up}`);
});

/** A real run in the Weighbridge, with the real renderer's handlers and hall listening to it. */
async function room(t) {
  const game = await bootFoundrySwarm({ startWave: 4, request: { foundryStages: 4 } });
  t.after(() => game.runtime.dispose());
  const { runtime, state, bus, player } = game;
  const hall = activeFoundryHall(state), level = runtime.getSystem('survivalArena').foundryLevel;
  const set = mount(t, null);
  set.anchorHall(hall.at);
  const owner = { ...rendererFoundrySet, state, _foundrySet: set, _foundryWalls: null };
  owner._onFoundryHallBuilt({ at: hall.at, walls: hall.walls });
  bus.on('foundry:wall', (p) => owner._onFoundryWall(p));
  const cues = [];
  bus.on('audio:cue', (p) => { if (p.id === 'sfx_dock_clunk' && Math.abs(p.position?.x - hall.at.x - X) < 60) cues.push({ t: state.simTime, up: null, rate: p.rate }); });
  const solid = () => level.wallState(ID) !== 'open';
  const put = (x, z, vx = 0) => {
    Object.assign(player.pos, { x: hall.at.x + x, z: hall.at.z + z });
    Object.assign(player.vel, { x: vx, z: 0 });
    if (player.prevPos) Object.assign(player.prevPos, player.pos);
    (player.flags ??= {}).noInterp = true;
    runtime.getSystem('physics').seatRelocatedPlayerBody?.();
  };
  const gap = () => player.pos.x - hall.at.x - X - 24 - player.radius;
  const step = (n, each) => {
    for (let i = 0; i < n; i++) {
      player.hull = player.hullMax;
      runtime.step(DT);
      set.installBanks(state.entityList, 4);
      set.frame(DT, null, { simTime: state.simTime });
      for (const cue of cues) cue.up ??= set.shutter.up;
      if (each?.() === true) return true;
    }
    return false;
  };
  steer(state, player, 1, 0);
  step(2);
  Object.assign(state.input, { moveX: 0, moveZ: 0, turnIntent: 0 });
  level.openWall('west_freight', 'test');
  put(0, -900);
  step(60 * 14, () => { for (const e of state.entityList) if (e.type === 'ship' && e !== player && e.data?.runCohort === 'survival') e.alive = false; });
  return { ...game, set, level, solid, put, gap, step, cues };
}

test('in the real room: a pilot who charges it as it falls hits a shut one, it is heard as it seats, and he flies out through a clear one', async (t) => {
  const h = await room(t);
  const { state, set, player } = h;
  h.put(-1180, Z, -300);
  assert.ok(h.step(120, () => h.solid()), 'it comes down behind him');
  const at = state.simTime;
  assert.ok(set.shutter.up > 0.9, 'and is seen to');
  // The hardest he can come at it: thrown.
  Object.assign(player.vel, { x: -1200, z: 0 });
  let nearest = Infinity, touched = 0;
  h.step(60, () => {
    nearest = Math.min(nearest, h.gap());
    if (h.solid() && h.gap() <= 1) { touched++; assert.equal(set.shutter.up, 0, `at the steel ${(state.simTime - at).toFixed(3)} s after`); }
  });
  assert.ok(touched > 0, `he got to ${nearest}`);
  const landed = h.cues.filter((cue) => cue.rate === 0.75);
  assert.equal(landed.length, 1);
  assert.ok(Math.abs(landed[0].t - at - FOUNDRY_SHUTTER_FALL_S) < 2 * DT, 'one clunk, when it seats');
  assert.equal(landed[0].up, 0);
  // Out, as fast as it is ever asked for.
  h.put(-1230, Z);
  h.step(60 * 6, () => state.run.phase === 'draft');
  for (let i = 0; i < 40 && state.run.pilot?.offer; i++) { h.bus.emit('run:pilotCardRequested', { index: 0 }); h.step(1); }
  assert.equal(h.solid(), true);
  h.put(-1260, Z, -900);
  let inside = 0;
  h.step(60, () => {
    if (h.gap() > -6 || player.pos.x - activeFoundryHall(state).at.x < X - 36) return;
    inside++;
    assert.equal(h.solid(), false);
    assert.equal(set.shutter.up, 1, `${-h.gap()} into the doorway`);
  });
  assert.ok(inside > 0, 'he went through it');
});

// ---- the dead door --------------------------------------------------------------------------------

const lampLit = (set) => {
  const at = new THREE.Matrix4();
  return [0, 1].every((k) => { mesh(set, 'Foundry blast door lamps').getMatrixAt(DOOR_ROW * 2 + k, at); return at.elements[0] > 1; });
};
const doorLeaf = (set) => { const at = new THREE.Matrix4(); mesh(set, 'Foundry blast door leaves').getMatrixAt(DOOR_ROW * 4, at); return at.elements[14]; };
const plate = (set) => corners(set, STEEL).filter((box) => box[0].x > -1200);
/** The highest steel of the plate over the door. */
const plateTop = (set) => Math.max(...plate(set).flat().map((p) => p.y));
const threshold = (set) => {
  const paint = mesh(set, 'Foundry floor paint'), at = new THREE.Matrix4();
  let n = 0;
  for (let i = 0; i < paint.count; i++) { paint.getMatrixAt(i, at); const e = at.elements; if (e[0] === 10 && e[12] < -1174 && e[12] > -1210 && Math.abs(e[14] - 600) < 61) n++; }
  return n;
};
const arrival = (id) => ({ id, type: 'ship', alive: true, radius: 9, data: { runCohort: 'survival' }, pos: { x: -1200, z: 610 } });
const fly = (set, from, seconds, bodies) => { for (let s = 0; s <= seconds; s += DT) draw(set, from + s, bodies); };

test('the dead door is under a plate with its lamps out, and no ship near it opens it or the one behind it', (t) => {
  assert.equal(FOUNDRY_DEAD_DOOR.id, 'door_pw_s_wing');
  const set = mount(t);
  draw(set, 1, [pilotAt(-1300, 700)]);
  // Seen from above: the plate covers the door's leaves, its striped lintel and its posts.
  const lid = new THREE.Box3().setFromPoints(plate(set).flat());
  assert.ok(lid.min.x < -1183.1 && lid.min.x > -1188 && lid.max.y > 44.8);
  assert.ok(lid.min.z < 534 && lid.max.z > 666);
  assert.equal(threshold(set), 0, 'and no threshold is painted before it');
  const still = doorLeaf(set);
  const other = FOUNDRY_LEVEL_PLAN.doors.findIndex((door) => door.id === 'door_pw_s_main');
  const at = new THREE.Matrix4(), leafOf = (i) => { mesh(set, 'Foundry blast door leaves').getMatrixAt(i * 4, at); return at.elements[14]; };
  const behind = leafOf(other);
  fly(set, 2, 2.5, [pilotAt(-1300, 700), arrival(7)]);
  assert.equal(doorLeaf(set), still);
  assert.equal(leafOf(other), behind);
  assert.equal(lampLit(set), false);
});

test('it is drawn alive exactly when foundryDoorsFrom gives it back', () => {
  let given = 0;
  const tables = FOUNDRY_STAGES.flatMap(({ round, part }) => [false, true].map((cleared) => foundryWallStates({ through: 14 }, round, part, cleared)));
  // And every way the walls round the room can stand.
  for (let bits = 0; bits < 8; bits++) tables.push({ ...tables[0], west_freight: bits & 1 ? 'open' : 'sleeping', fuel_wall: bits & 2 ? 'open' : 'live', west_middle: bits & 4 ? 'open' : 'sleeping' });
  for (const table of tables) for (const shutter of ['open', 'sleeping']) {
    const hall = planFoundryHall({ at: { x: 0, z: 0 } });
    setFoundryHallWalls(hall, { ...table, [ID]: shutter });
    for (const [x, z] of [[0, 260], [-1700, 0], [-1700, 800], [-1300, 800], [-1200, 540], [-1490, 910], [-900, 700], [-1300, 400], [-1300, 1100], [1700, 0]]) {
      const back = foundryDeadDoorBack(hall.walls, x, z);
      const inUse = foundryDoorsFrom(hall, x, z).some((door) => door.id === FOUNDRY_DEAD_DOOR.id);
      assert.equal(back, hall.walls ? inUse : false, `${JSON.stringify(hall.walls)} at ${x}, ${z}`);
      if (back) given++;
    }
  }
  assert.ok(given > 10);
});

test('given back, its plate slides into the deck, its lamps burn and it opens for a ship; then it is dead again', (t) => {
  const locked = { ...foundryWallStates({ through: 14 }, 4), [ID]: 'open' };
  assert.notEqual(locked.west_freight, 'open');
  const set = mount(t, locked);
  const inside = pilotAt(-1300, 700);
  draw(set, 1, [inside]);
  assert.equal(lampLit(set), false);
  assert.ok(plateTop(set) > 44);
  move(set, 'sleeping', 2);
  draw(set, 2, [inside]);
  assert.equal(lampLit(set), true);
  draw(set, 2.2, [inside]);
  assert.ok(plateTop(set) > 0 && plateTop(set) < 45, 'it slides');
  draw(set, 3, [inside]);
  assert.ok(plateTop(set) < FOUNDRY_FLOOR_TOP_Y - 1, 'under the deck');
  assert.equal(threshold(set), 12);
  const shut = doorLeaf(set);
  fly(set, 3, 2.5, [inside, arrival(9)]);
  assert.notEqual(doorLeaf(set), shut, 'a ship comes out of it');
  fly(set, 6, 6, [inside, arrival(9)]);
  assert.equal(doorLeaf(set), shut);
  move(set, 'open', 13);
  draw(set, 13, [inside]);
  assert.equal(lampLit(set), false);
  draw(set, 14, [inside]);
  assert.ok(plateTop(set) > 44);
  assert.equal(threshold(set), 0);
});

test('a hall without the level has none of this, and its door there works as ever', (t) => {
  const plain = mount(t, null, {});
  assert.ok(!mesh(plain, STEEL) && !mesh(plain, LAMPS));
  const kept = mount(t);
  kept.setInnerWalls(null);
  assert.ok(!mesh(kept, STEEL).visible && !mesh(kept, LAMPS).visible, 'a hall that had it hides it');
  assert.equal(threshold(kept), threshold(plain));
  const still = doorLeaf(plain);
  for (const set of [plain, kept]) {
    fly(set, 1, 2.5, [pilotAt(-1300, 700), arrival(7)]);
    assert.notEqual(doorLeaf(set), still);
  }
  // Every other mesh of the two halls is the same, row for row, and so is what is drawn from them.
  const eye = new THREE.PerspectiveCamera();
  for (const set of [plain, kept]) set.applyStaticSectorVisibility(eye);
  for (const o of plain.root.children) {
    const twin = mesh(kept, o.name);
    if (!o.isInstancedMesh || !o.instanceMatrix) continue;
    assert.equal(twin.count, o.count, o.name);
    const n = o.count * 16;
    assert.deepEqual(twin.instanceMatrix.array.slice(0, n), o.instanceMatrix.array.slice(0, n), o.name);
  }
});

test('it wears the hall\'s own steel and lamps: nothing new to compile, and its buffers are taken behind the veil', (t) => {
  const set = mount(t, null);
  assert.equal(mesh(set, STEEL).material, mesh(set, 'Foundry opening steel').material);
  assert.equal(mesh(set, LAMPS).material, mesh(set, 'Foundry crane cab lamp').material);
  for (const [name, like] of [[STEEL, 'Foundry opening steel'], [LAMPS, 'Foundry crane cab lamp']]) {
    assert.deepEqual(Object.keys(mesh(set, name).geometry.attributes).sort(), Object.keys(mesh(set, like).geometry.attributes).sort());
    assert.equal(!!mesh(set, name).instanceColor, !!mesh(set, like).instanceColor);
    assert.deepEqual([mesh(set, name).receiveShadow, mesh(set, name).castShadow], [mesh(set, like).receiveShadow, mesh(set, like).castShadow]);
  }
  assert.equal(mesh(set, STEEL).visible, false);
  set.applyStaticSectorVisibility(null);
  assert.ok(mesh(set, STEEL).visible && mesh(set, LAMPS).visible);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 2000);
  camera.position.set(0, 200, 200);
  camera.lookAt(0, 0, 260);
  set.applyStaticSectorVisibility(camera);
  assert.equal(mesh(set, STEEL).visible, false);
  // What it can ever cover is inside the sphere it is culled by.
  set.setInnerWalls(BREAK);
  const { center, radius } = mesh(set, STEEL).boundingSphere;
  move(set, 'sleeping', 1);
  for (let s = 1; s < 1.4; s += 0.02) { draw(set, s); for (const p of [...corners(set, STEEL), ...corners(set, LAMPS)].flat()) assert.ok(p.distanceTo(center) < radius); }
});
