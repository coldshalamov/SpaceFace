// The staged Foundry's two breaks as drawn (src/render/arenaSets/foundryOpenings.js): the fuel wall blown out and
// the freight door dropped, from the simulation's own events, through the hall the game builds.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y, foundryBreachId, planFoundryHall, setFoundryHallWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet, foundryProceduralMeshes } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_DOOR_FALL_S, FOUNDRY_DOOR_HOLD_S, FOUNDRY_OPENING_S } from '../src/render/arenaSets/foundryOpenings.js';
import { foundryOpeningPieces } from '../src/render/arenaSets/foundryOpeningRows.js';
import { eventPass } from './fixtures/foundryEventPass.mjs';
import { glowAt, glowTriangles } from './fixtures/foundryGlow.mjs';

const LEVEL = { through: 14 };
const STEEL = 'Foundry opening steel', LIGHT = 'Foundry opening light';
const FUEL = FOUNDRY_WALLS.find(wall => wall.id === 'fuel_wall');
const DOOR = FOUNDRY_WALLS.find(wall => wall.id === 'west_freight');
const PIECES = foundryOpeningPieces();
const TRAIN = { alive: true, type: 'container', pos: { x: FOUNDRY_TRAIN.berth.x, z: 800 }, data: { trainLead: true, trainFacing: 1 } };
/** Under the keel of every ship: nothing in flight can seem to pass through it. */
const LOW = FOUNDRY_FLOOR_TOP_Y + 12;

const states = round => foundryWallStates(LEVEL, round);
const fuel = (extra = {}) => ({ t: 10, wallId: 'fuel_wall', to: 'open', how: 'dart', hitX: -616, hitZ: 790, ...extra });
const door = (extra = {}) => ({ t: 10, wallId: 'west_freight', to: 'open', how: 'billet', hitX: -1126, hitZ: 812, ...extra });
const strap = (z, left, t) => ({ t, wallId: 'west_freight', left, hitX: -1126, hitZ: z });
const mesh = (set, name) => set.root.children.find(child => child.name === name);

function mount(t, round, options = { stagedWalls: true }) {
  const set = createFoundrySet(new THREE.Scene(), options);
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  const pools = [];
  set.openings?.bindLight({ addDriven(pool) { const held = { ...pool, level: 0 }; pools.push(held); return held; } });
  if (round) set.setInnerWalls(states(round));
  return { set, pools };
}
function draw({ set }, simTime, train = TRAIN, options = {}) {
  set.openings.begin();
  if (train) set.openings.observe(train);
  set.frame(0.016, null, { simTime, ...options });
}
/** What the graphics card is given for one piece, box by box. */
function boxes(set, piece) {
  const batch = mesh(set, STEEL), at = new THREE.Matrix4();
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  return piece.boxes.map((_, i) => {
    batch.getMatrixAt(piece.first + i, at);
    return unit.clone().applyMatrix4(at);
  });
}
const shown = (set, piece) => boxes(set, piece)[0].min.y > -1000;
const bounds = (set, pieces) => pieces.flatMap(p => boxes(set, p)).reduce((all, b) => all.union(b), new THREE.Box3());
const steel = set => [...mesh(set, STEEL).instanceMatrix.array];
/** The light on the deck at (x, z), read out of the triangles that lie over it. */
const lightAt = (set, x, z) => glowAt(glowTriangles(mesh(set, LIGHT)), x, z);

test('a run without the level mounts neither, and one kept into such a run draws neither', (t) => {
  const plain = mount(t, 0, {});
  assert.ok(!mesh(plain.set, STEEL) && !mesh(plain.set, LIGHT));
  const run = mount(t, 3);
  run.set.changeInnerWall(fuel());
  draw(run, 10.1);
  assert.ok(mesh(run.set, STEEL).visible && mesh(run.set, LIGHT).visible);
  run.set.setInnerWalls(null);
  draw(run, 10.2);
  assert.ok(!mesh(run.set, STEEL).visible && !mesh(run.set, LIGHT).visible);
  assert.ok(run.pools.every(pool => pool.level === 0));
});

test('the fuel wall goes where it stood, away from the pilot, whichever side was hit', (t) => {
  const run = mount(t, 3);
  draw(run, 9.9);
  assert.ok(!mesh(run.set, STEEL).visible, 'nothing lies about before the break');
  run.set.changeInnerWall(fuel());
  draw(run, 10);
  const plates = PIECES.fuel.slice(0, 8);
  const first = bounds(run.set, plates);
  assert.ok(first.min.x > FUEL.x - 26 && first.max.x < FUEL.x + 30, `stands in the wall: ${first.min.x} to ${first.max.x}`);
  assert.ok(first.min.z < FUEL.z - 250 && first.max.z > FUEL.z + 250 && first.max.y > 38, 'and fills it');
  draw(run, 10 + FOUNDRY_OPENING_S);
  const last = bounds(run.set, PIECES.fuel);
  assert.ok(last.max.x < FUEL.x && last.min.x < FUEL.x - 280, 'all of it lies on the far side');
  const other = mount(t, 3);
  other.set.changeInnerWall(fuel({ hitX: -664, hitZ: 520 }));
  draw(other, 10 + FOUNDRY_OPENING_S);
  assert.deepEqual(steel(other.set), steel(run.set));
});

test('one orange light for a quarter of a second, at the blow', (t) => {
  const run = mount(t, 3);
  const [fire] = run.pools;
  run.set.changeInnerWall(fuel());
  draw(run, 10);
  assert.equal(fire.level, 1);
  assert.equal(fire.z, 790);
  assert.ok(lightAt(run.set, FUEL.x - 8.5, 790.3) > 1.8, 'the heart of the fire');
  draw(run, 10.27);
  assert.ok(fire.level > 0);
  draw(run, 10.3);
  assert.equal(fire.level, 0);
  // Flashes turned down keep the event and lose most of the light.
  const calm = mount(t, 3);
  calm.set.changeInnerWall(fuel());
  draw(calm, 10, TRAIN, { flashReduce: true });
  assert.ok(calm.pools[0].level > 0 && calm.pools[0].level <= 0.4);
});

test('the fire is flames, not a ruled line: its light rises and falls across the deck without a step', (t) => {
  const run = mount(t, 3);
  run.set.changeInnerWall(fuel());
  // Beside the blow, where the plates have flown clear and the deck lies bare.
  for (const age of [0.03, 0.1, 0.17, 0.22]) {
    draw(run, 10 + age);
    let last = null, most = 0;
    for (let x = FUEL.x + 60; x > FUEL.x - 180; x--) {
      const now = lightAt(run.set, x + 0.3, 790 + 38.2);
      if (last !== null) assert.ok(Math.abs(now - last) < 0.1, `at ${age}, x ${x}: ${last} to ${now}`);
      last = now;
      most = Math.max(most, now);
    }
    assert.ok(most > 0.5, `lit at ${age}: ${most}`);
  }
});

test('the picture is the time since the break: held, jumped to or stepped to, it is the same', (t) => {
  for (const [round, event] of [[3, fuel], [4, door]]) {
    const stepped = mount(t, round), jumped = mount(t, round);
    for (const run of [stepped, jumped]) run.set.changeInnerWall(event());
    for (const age of [0, 0.05, 0.11, 0.2, 0.31]) draw(stepped, 10 + age);
    draw(jumped, 10.31);
    assert.deepEqual(steel(stepped.set), steel(jumped.set));
    // A pause or a hitstop: the same time again and again.
    const before = steel(stepped.set), level = stepped.pools.map(pool => pool.level);
    for (let i = 0; i < 5; i++) draw(stepped, 10.31);
    assert.deepEqual(steel(stepped.set), before);
    assert.deepEqual(stepped.pools.map(pool => pool.level), level);
    // And once it lies still nothing is written again.
    draw(stepped, 10 + FOUNDRY_OPENING_S);
    assert.ok(stepped.set.openings.still);
    const { version } = mesh(stepped.set, STEEL).instanceMatrix, lit = mesh(stepped.set, LIGHT).geometry.attributes.color.version;
    for (let i = 1; i < 30; i++) draw(stepped, 12 + i);
    assert.equal(mesh(stepped.set, STEEL).instanceMatrix.version, version);
    assert.equal(mesh(stepped.set, LIGHT).geometry.attributes.color.version, lit);
  }
});

test('a resumed save finds the same steel on the deck, and no fire', (t) => {
  const live = mount(t, 3);
  live.set.changeInnerWall(fuel());
  draw(live, 10.4);
  live.set.changeInnerWall(door({ t: 20 }));
  for (const age of [0, 0.3, 0.5, FOUNDRY_OPENING_S]) draw(live, 20 + age);
  const resumed = mount(t);
  resumed.set.setInnerWalls({ ...states(3), fuel_wall: 'open', west_freight: 'open' });
  draw(resumed, 500);
  assert.deepEqual(steel(resumed.set), steel(live.set));
  assert.equal(resumed.pools[0].level, 0);
  // A wall the stage takes away itself makes no show either.
  const staged = mount(t, 3);
  staged.set.changeInnerWall(fuel({ how: 'stage' }));
  draw(staged, 10);
  assert.equal(staged.pools[0].level, 0);
  assert.ok(staged.set.openings.still);
});

test('what stays lies flat, off the rail, clear of the hall and of itself, and thirty later breaks move none of it', (t) => {
  const run = mount(t);
  const open = { ...states(3), fuel_wall: 'open', west_freight: 'open' };
  run.set.setInnerWalls(open);
  draw(run, 50);
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  setFoundryHallWalls(hall, open);
  const solids = [...hall.solids, ...hall.innerWalls].filter(solid => solid.local && Math.abs(solid.local.x + 900) < 500 && Math.abs(solid.local.z - 750) < 500);
  assert.ok(solids.length > 4, `${solids.length} solids stand about it`);
  const all = [...PIECES.fuel, ...PIECES.leaves, ...PIECES.straps.flat()];
  for (const [i, piece] of all.entries()) {
    const box = bounds(run.set, [piece]);
    const name = `piece ${i} at (${piece.to.x}, ${piece.to.z})`;
    assert.ok(box.max.y <= LOW, `${name} stands up to ${box.max.y}`);
    assert.ok(box.min.y >= FOUNDRY_FLOOR_TOP_Y - 0.6, `${name} is sunk to ${box.min.y}`);
    assert.ok(box.max.z <= 764.5 || box.min.z >= 835.5, `${name} lies on the rail: ${box.min.z} to ${box.max.z}`);
    for (const { id, local, halfX, halfZ } of solids) {
      assert.ok(box.max.x <= local.x - halfX || box.min.x >= local.x + halfX || box.max.z <= local.z - halfZ || box.min.z >= local.z + halfZ,
        `${name} lies in ${id}`);
    }
  }
  // Footprints: turned rectangles, two by two. Shards and straps may lean on a plate's edge, the big steel may not.
  const big = [...PIECES.fuel.slice(0, 8), ...PIECES.leaves].map(({ boxes: [box, second], to }) => {
    const x0 = second.x < box.x - 20 ? -67 : box.x - box.w / 2, x1 = box.x + box.w / 2, half = box.d / 2;
    const cos = Math.cos(to.yaw), sin = Math.sin(to.yaw);
    return { cos, sin, at: [[x0, -half], [x1, -half], [x1, half], [x0, half]].map(([x, z]) => [to.x + x * cos + z * sin, to.z - x * sin + z * cos]) };
  });
  const apart = (a, b) => [[a.cos, -a.sin], [a.sin, a.cos], [b.cos, -b.sin], [b.sin, b.cos]].some(([x, z]) => {
    const on = piece => piece.at.map(p => p[0] * x + p[1] * z);
    return Math.max(...on(a)) <= Math.min(...on(b)) || Math.max(...on(b)) <= Math.min(...on(a));
  });
  for (let i = 0; i < big.length; i++) for (let j = 0; j < i; j++) assert.ok(apart(big[i], big[j]), `${i} lies on ${j}`);

  // Later rounds break the hall's cover, two loose lengths of it at a time, through the frame's own body list.
  const before = steel(run.set);
  const cover = hall.solids.filter(solid => solid.breach);
  assert.ok(cover.length > 2);
  const bodies = [TRAIN, ...cover.flatMap(({ id }) => [-1, 1].map(side => ({ alive: true, type: 'wreck', rot: 0.4,
    pos: { x: -780, z: 640 }, data: { roomSolidId: foundryBreachId(id, side), foundryHallPiece: true } })))];
  for (let i = 0; i < 30; i++) {
    run.set.installBanks(bodies.slice(0, 1 + 2 * (1 + i % cover.length)), 5);
    run.set.frame(0.016, null, { simTime: 60 + i });
  }
  assert.deepEqual(steel(run.set), before);
  assert.ok(mesh(run.set, STEEL).visible);
  assert.ok(lightAt(run.set, -900.5, 800.5) > 1, 'the lamp is found in the same list');
});

test('each strap goes on its own, the one that was hit, and the last wait for the door', (t) => {
  const run = mount(t, 4);
  const gone = () => PIECES.straps.map(([half]) => shown(run.set, half));
  draw(run, 9);
  assert.deepEqual(gone(), [false, false, false]);
  run.set.snapDoorStrap(strap(862, 2, 10));
  draw(run, 10);
  assert.deepEqual(gone(), [false, false, true]);
  assert.ok(PIECES.leaves.every(leaf => !shown(run.set, leaf)), 'the door still stands');
  run.set.snapDoorStrap(strap(740, 1, 12));
  draw(run, 12);
  assert.deepEqual(gone(), [true, false, true]);
  run.set.changeInnerWall(door({ t: 14, how: 'strap' }));
  draw(run, 14);
  assert.deepEqual(gone(), [true, true, true]);
  assert.ok(PIECES.leaves.every(leaf => shown(run.set, leaf)));
});

test('the door hangs, falls toward the pilot and lands once; then the lamp floods in', (t) => {
  const run = mount(t, 4);
  run.set.changeInnerWall(door());
  const top = age => { draw(run, 10 + age); return bounds(run.set, PIECES.leaves); };
  const start = top(0);
  assert.ok(start.max.y > 40 && start.min.x > DOOR.x - 26 && start.max.x < DOOR.x + 34, 'it starts as the door that stood there');
  assert.ok(top(FOUNDRY_DOOR_HOLD_S).max.y > 40, 'held');
  // One thick leaf from above while it hangs, not two skins with the lit deck between them.
  for (const leaf of PIECES.leaves) {
    draw(run, 10);
    assert.ok(boxes(run.set, leaf).some(b => b.max.y > 40 && b.max.x - b.min.x > 40 && b.max.z - b.min.z > 80));
  }
  const shut = lightAt(run.set, -885, 827);
  const half = top(FOUNDRY_DOOR_HOLD_S + FOUNDRY_DOOR_FALL_S / 2);
  assert.ok(half.max.y > 15, 'slow to start');
  const stamp = FOUNDRY_DOOR_HOLD_S + FOUNDRY_DOOR_FALL_S;
  assert.ok(top(stamp).max.y < LOW, 'and flat on the deck at the stamp');
  assert.ok(top(stamp).max.x > DOOR.x + 24 + 60, 'on the pilot\'s side');
  draw(run, 10 + stamp + 0.07);
  const flood = lightAt(run.set, -885, 827);
  draw(run, 10 + FOUNDRY_OPENING_S);
  const rest = lightAt(run.set, -885, 827);
  assert.ok(shut < rest / 2 && flood > rest * 1.2 && rest > 0.9, `${shut}, ${flood}, ${rest}`);
  // Long shadows: beside the beam, behind each leaf, the deck is dark while the middle is lit.
  for (const leaf of PIECES.leaves) assert.ok(lightAt(run.set, -1000, leaf.to.z) < rest * 0.5, `no shadow behind the leaf at ${leaf.to.z}`);
});

test('the train says it is coming with its lamp: two slow blinks once the door is flat, then full until it goes', (t) => {
  const leaves = 12, stamp = 10 + FOUNDRY_DOOR_HOLD_S + FOUNDRY_DOOR_FALL_S;
  const at = (run, time, options) => { draw(run, time, TRAIN, options); return lightAt(run.set, -885, 827); };
  const rested = (() => { const run = mount(t); run.set.setInnerWalls({ ...states(4), west_freight: 'open' }); return at(run, 5); })();
  const told = (extra = {}) => {
    const run = mount(t, 4);
    run.set.changeInnerWall(door());
    run.set.trainTold({ phase: 'warned', t: 10, departAt: leaves, ...extra });
    return run;
  };
  const run = told(), seen = [];
  for (let time = stamp + 0.5; time < leaves; time += 1 / 60) seen.push(at(run, time) / rested);
  const peaks = seen.filter((v, i) => i && i < seen.length - 1 && v > seen[i - 1] && v > seen[i + 1] + 1e-6);
  assert.equal(peaks.length, 2, `two blinks, at ${peaks.map(v => v.toFixed(2))}`);
  assert.ok(Math.max(...seen) > 1.6 && seen.at(-1) > 1.6, 'and it burns full as it leaves');
  // It holds its brakes for a pilot on the rail: the lamp stays up until it really goes.
  assert.ok(at(run, leaves + 1) / rested > 1.6);
  run.set.trainTold({ phase: 'running', t: leaves + 1 });
  assert.ok(Math.abs(at(run, leaves + 2.5) / rested - 1.35) < 0.02, 'brighter than at rest while it runs');
  run.set.trainTold({ phase: 'standing', t: leaves + 9 });
  assert.ok(Math.abs(at(run, leaves + 11) / rested - 1) < 0.02);
  assert.ok(run.set.openings.still, 'and then nothing is drawn again');
  // The picture is the sim time and nothing else, and reduced flashing gets one slow rise.
  const late = told();
  assert.ok(Math.abs(at(late, 11.1) - at(told(), 11.1)) < 1e-6);
  const calm = told(), dull = [];
  for (let time = stamp + 0.5; time < leaves; time += 1 / 60) dull.push(at(calm, time, { flashReduce: true }) / rested);
  assert.ok(Math.max(...dull) < 1.4 && dull.every((v, i) => !i || v >= dull[i - 1] - 1e-6), 'never a blink');
  // A run that begins with the train already out has no flare in it.
  const resumed = mount(t);
  resumed.set.setInnerWalls({ ...states(4), west_freight: 'open' });
  resumed.set.trainTold({ phase: 'standing', t: 5 });
  assert.equal(at(resumed, 5.1), rested);
});

test('the lamplight goes with the train: ahead of it on the rail, and none left at the door it came through', (t) => {
  const run = mount(t, 4);
  run.set.changeInnerWall(door());
  run.set.trainTold({ phase: 'warned', t: 10 });
  run.set.trainTold({ phase: 'running', t: 12 });
  const lampGlow = run.pools.at(-1);
  for (let x = FOUNDRY_TRAIN.berth.x, time = 12; x <= 120; x += 35, time += 0.25) {
    draw(run, time, { ...TRAIN, pos: { x, z: 800 } });
    assert.ok(lightAt(run.set, x + 160, 820) > 0.5, `lit ahead of it at ${x}`);
    assert.ok(lampGlow.x > x && lampGlow.x < x + 120);
    for (const behind of [-1140, -1100, -1040, -880, -640, -400, -200]) {
      if (behind < x - 40) assert.equal(lightAt(run.set, behind, 800), 0, `dark at ${behind} with the train at ${x}`);
    }
  }
  draw(run, 30, null);
  assert.equal(mesh(run.set, LIGHT).visible, false, 'no train, no light');
});

test('the strip of lamplight says where to go next, and only while that is so', (t) => {
  const strip = (fuelWall, freight, train) => {
    const run = mount(t);
    run.set.setInnerWalls({ ...states(3), fuel_wall: fuelWall, west_freight: freight });
    draw(run, 50, train);
    return lightAt(run.set, -880.5, 800.5);
  };
  const { fuel_wall: wall, west_freight: shut } = states(3);
  assert.equal(strip(wall, shut, TRAIN), 0, 'not before the wall is out');
  assert.ok(strip('open', shut, TRAIN) > 1, 'on a run resumed after it');
  assert.equal(strip('open', shut, null), 0, 'no light without the train that carries the lamp');
  assert.equal(strip('open', shut, { ...TRAIN, pos: { x: 120, z: 800 } }), 0, 'nor when it has left');
});

test('a thrown piece lands on the move and slides to rest: it never stops and starts again', (t) => {
  const run = mount(t, 3);
  run.set.changeInnerWall(fuel());
  const at = age => { draw(run, 10 + age); return PIECES.fuel.map(piece => boxes(run.set, piece)[0].getCenter(new THREE.Vector3()).x); };
  let last = at(0.1), speed = null;
  for (let age = 0.12; age < FOUNDRY_OPENING_S; age += 0.02) {
    const now = at(age), next = now.map((x, i) => Math.abs(x - last[i]) / 0.02);
    // The plates turn as they fall, so the shards' own middles are the ones to follow.
    if (speed) for (let i = 8; i < next.length; i++) if (age > 0.75) assert.ok(next[i] <= speed[i] + 2, `piece ${i} speeds up again at ${age}: ${speed[i]} to ${next[i]}`);
    last = now;
    speed = next;
  }
  // At landing, all of them are still under way.
  const [a, b] = [at(0.5), at(0.52)];
  assert.ok(a.slice(0, 8).every((x, i) => Math.abs(b[i] - x) > 0.5), 'no plate stalls where it lands');
});

test('sparks and dust fly once for each break, and never for a picture that comes late', (t) => {
  const run = mount(t, 3);
  const shots = [];
  const pool = { hasPuffFamily: () => true };
  for (const kind of ['spawnSpark', 'spawnEmber', 'spawnPuff']) pool[kind] = (...args) => { shots.push([kind, ...args]); };
  const step = (simTime, held = run) => {
    held.set.openings.begin();
    held.set.innerWalls.frame(simTime);
    held.set.openings.frame(simTime, { x: 0, z: 0 }, { x: 100, z: -50 }, pool);
    return shots.splice(0);
  };
  run.set.changeInnerWall(fuel());
  const blast = step(10);
  assert.ok(blast.length > 30 && blast.length < 80);
  assert.deepEqual(new Set(blast.map(([kind]) => kind)), new Set(['spawnSpark', 'spawnEmber', 'spawnPuff']));
  assert.ok(blast.every(([, ...args]) => args.every(Number.isFinite)));
  assert.ok(new Set(blast.map(([, x, , z]) => `${x},${z}`)).size === blast.length, 'none on top of another');
  assert.ok(blast.every(([, x, , z]) => Math.abs(x - 100 - FUEL.x) < 60 && Math.abs(z + 50 - 790) < 100), 'in the picture\'s own frame');
  assert.equal(step(10).length + step(10.1).length + step(11).length, 0);
  run.set.changeInnerWall(door({ t: 20 }));
  assert.ok(step(20).length > 20, 'the straps');
  assert.equal(step(20.2).length, 0);
  assert.ok(step(20.49).length > 20, 'the stamp');
  const late = mount(t, 3);
  late.set.changeInnerWall(fuel());
  assert.equal(step(10.6, late).length, 0);
});

test('the fire and the lamp light the real field under the hall, and leave it dark again', (t) => {
  const field = eventPass();
  t.after(() => field.dispose());
  field.warm();
  const run = mount(t, 3);
  run.set.openings.bindLight(field);
  const x = FUEL.x - 26;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 2000);
  camera.position.set(x, 300, 700);
  camera.lookAt(x, 0, 790);
  camera.updateMatrixWorld();
  const seen = simTime => { draw(run, simTime); field.update(1 / 60, { sources: [] }, camera, new THREE.Matrix4()); return field.sample(x, 790); };
  assert.equal(seen(9)[0], 0);
  run.set.changeInnerWall(fuel());
  const [r, , b] = seen(10);
  assert.ok(r > 1 && r > 3 * b, `${r}, ${b}`);
  seen(10.3);
  assert.equal(field.activeCount, 0);
});

test('together they stay small, and are counted with the hall', () => {
  const counted = foundryProceduralMeshes().filter(({ name }) => name === STEEL || name === LIGHT);
  assert.equal(counted.length, 2);
  assert.ok(PIECES.rows.length <= 170, `${PIECES.rows.length} boxes`);
});
