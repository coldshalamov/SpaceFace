// The staged Foundry's inner walls as drawn, against the solid pieces the simulation puts in the hall. What the
// pilot sees and what his ship and his Rope touch have to be the same wall, in every stage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FOUNDRY_WEIGHBRIDGE_SHUTTER, planFoundryHall, setFoundryHallWalls } from '../src/data/foundryHall.js';
import { FOUNDRY_STAGES, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { ensureLoadSession } from '../src/core/loadSession.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { arenaStageRunForEntry } from '../src/render/arenaSets/arenaStageSet.js';
import { render } from '../src/render/renderer.js';
import { rendererFoundrySet } from '../src/render/rendererFoundrySet.js';
import { glowLevel } from './fixtures/foundryGlow.mjs';

const LEVEL = { through: 14 };
const INNER = ['Foundry inner walls', 'Foundry inner wall lights', 'Foundry inner wall spill'];
const SHUT = foundryWallStates(LEVEL, 1);
const DOOR_LIVE = foundryWallStates(LEVEL, 4);

function mount(t, options = {}) {
  const set = createFoundrySet(new THREE.Scene(), options);
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  return set;
}
const mesh = (set, name) => set.root.children.find((child) => child.name === name);
const draw = (set, simTime) => set.frame(0, null, { simTime });

/** The boxes the graphics card is given, read back from the live batch: { x0, x1, y0, y1, z0, z1 }, hall-local. */
function boxes(set, name) {
  const batch = mesh(set, name);
  if (!batch?.visible) return [];
  const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const at = new THREE.Matrix4(), box = new THREE.Box3();
  return Array.from({ length: batch.count }, (_, i) => {
    batch.getMatrixAt(i, at);
    const { min, max } = box.copy(unit).applyMatrix4(at);
    return { x0: min.x, x1: max.x, y0: min.y, y1: max.y, z0: min.z, z1: max.z };
  });
}

/** The light on the deck: how much of it, and where along z it leaves a wall whose middle is x. */
function spill(set) {
  const { color, position } = mesh(set, INNER[2]).geometry.attributes;
  const lit = [];
  for (let i = 0; i < color.count; i++) if (glowLevel(mesh(set, INNER[2]), i) !== 0) lit.push({ x: position.getX(i), z: position.getZ(i) });
  return lit;
}

function solidsFor(states) {
  const hall = planFoundryHall({ at: { x: 0, z: 0 } });
  setFoundryHallWalls(hall, states);
  return hall.innerWalls;
}

/** The shutter's leaves are a batch of their own (foundryShutter.js, foundry-shutter.test.mjs), and so is its neighbour the dead door's plate. */
const shutLeaves = (set, states) => ((states[FOUNDRY_WEIGHBRIDGE_SHUTTER] ?? 'open') === 'open' ? []
  : boxes(set, 'Foundry shutter').filter((b) => b.x1 < -1490));

function compare(set, states, label) {
  const solids = solidsFor(states);
  const steel = [...boxes(set, INNER[0]), ...shutLeaves(set, states)];
  assert.equal(steel.length > 0, solids.length > 0, `${label}: steel is drawn exactly when a wall stands`);
  // Every solid is covered: the body to within 2 of both faces at the height ships fly, the top to within 2 of its top.
  for (const piece of solids) {
    const alongX = piece.halfX > piece.halfZ;
    const half = Math.max(piece.halfX, piece.halfZ) - 2;
    for (let s = -half; s <= half; s += 3) for (const side of [-1, 1]) {
      const x = piece.local.x + (alongX ? s : side * (piece.halfX - 2));
      const z = piece.local.z + (alongX ? side * (piece.halfZ - 2) : s);
      const over = steel.filter((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
      assert.ok(over.some((b) => b.y0 <= 0 && b.y1 >= 0), `${label}: ${piece.id} has no steel at (${x}, ${z})`);
      const inX = piece.local.x + (alongX ? s : side * (piece.halfX - 5));
      const inZ = piece.local.z + (alongX ? side * (piece.halfZ - 5) : s);
      // The gap of light round a gate and between its leaves is as wide as the light in it.
      const top = Math.max(...steel.filter((b) => inX >= b.x0 && inX <= b.x1 && inZ >= b.z0 - 2.6 && inZ <= b.z1 + 2.6).map((b) => b.y1));
      assert.ok(top >= piece.top - 2 && top <= piece.top + 6, `${label}: ${piece.id} ends at ${top}, its solid at ${piece.top}`);
    }
  }
  // Nothing is drawn where nothing stands. A solid wall wears the hall's own ribs (5.5 proud), a gate stays within 3.
  for (const [name, list] of [[INNER[0], steel], [INNER[1], boxes(set, INNER[1])]]) {
    for (const b of list) {
      if (b.y1 < -12) continue; // on the deck, under everything that flies
      const home = solids.some((p) => {
        const gate = p.wallId === FOUNDRY_WEIGHBRIDGE_SHUTTER || FOUNDRY_WALLS.some((wall) => wall.id === p.wallId && wall.stage != null);
        const proud = (gate ? 3 : 5.6);
        // A gate's rows run over both its plates, so they are held to the wall and not to one plate.
        const own = gate ? solids.filter((q) => q.wallId === p.wallId) : [p];
        return b.x0 >= Math.min(...own.map((q) => q.local.x - q.halfX)) - proud && b.x1 <= Math.max(...own.map((q) => q.local.x + q.halfX)) + proud
          && b.z0 >= Math.min(...own.map((q) => q.local.z - q.halfZ)) - proud && b.z1 <= Math.max(...own.map((q) => q.local.z + q.halfZ)) + proud;
      });
      assert.ok(home, `${label}: ${name} draws a box at (${((b.x0 + b.x1) / 2).toFixed(0)}, ${((b.z0 + b.z1) / 2).toFixed(0)}) where nothing solid stands`);
    }
  }
}

test('in every stage, and in the break after it, the drawn inner walls are the solid ones', (t) => {
  const set = mount(t, { stagedWalls: true });
  assert.equal(boxes(set, INNER[0]).length, 0, 'nothing shows before the hall says what stands');
  for (const { number, round, part } of FOUNDRY_STAGES) {
    // As a run resumed here hands it over: whatever earlier stages opened is open from the start.
    for (const cleared of [false, true]) {
      const states = foundryWallStates(LEVEL, round, part, cleared);
      for (const shutter of ['open', 'sleeping']) {
        const table = { ...states, [FOUNDRY_WEIGHBRIDGE_SHUTTER]: shutter };
        set.setInnerWalls(table);
        compare(set, table, `stage ${number}${cleared ? ' won' : ''}, shutter ${shutter}`);
      }
    }
  }
  set.setInnerWalls(foundryWallStates(null, 1));
  compare(set, foundryWallStates(null, 1), 'every wall open');
});

test('a run without the stamp has the same meshes, triangles and draws as ever', (t) => {
  const plain = mount(t);
  const names = plain.root.children.map((child) => child.name);
  for (const name of INNER) assert.ok(!names.includes(name), `${name} is not even mounted`);
  const cost = () => plain.root.children.filter((c) => c.isMesh && c.visible)
    .map((c) => `${c.name}:${c.isInstancedMesh ? c.count : 1}`);
  const before = cost();
  plain.setInnerWalls(null);
  draw(plain, 1);
  assert.deepEqual(plain.root.children.map((child) => child.name), names);
  assert.deepEqual(cost(), before);
  // The same hall object kept into a run without the level hides every one of them.
  plain.setInnerWalls(SHUT);
  assert.ok(INNER.every((name) => mesh(plain, name).visible));
  plain.setInnerWalls(null);
  assert.ok(INNER.every((name) => !mesh(plain, name).visible));
  assert.deepEqual(cost(), before);
});

test('solid, asleep and live are three different forms, and only live gives light', (t) => {
  const set = mount(t, { stagedWalls: true });
  const fuel = FOUNDRY_WALLS.find((wall) => wall.id === 'fuel_wall');
  const near = (b, wall) => Math.abs((b.x0 + b.x1) / 2 - wall.x) < 30 && Math.abs((b.z0 + b.z1) / 2 - wall.z) < wall.half;
  // How much of the middle line of a wall's top is closed by steel within 6 of its top.
  const closed = (wall) => {
    const lids = boxes(set, INNER[0]).filter((b) => near(b, wall) && b.y1 > 38 && b.x0 < wall.x && b.x1 > wall.x);
    let over = 0;
    for (let s = -wall.half + 20; s < wall.half - 20; s++) if (lids.some((b) => wall.z + s > b.z0 && wall.z + s < b.z1)) over++;
    return over / (2 * wall.half - 40);
  };
  const litRows = (wall) => boxes(set, INNER[1]).filter((b) => near(b, wall)).length;
  const solid = FOUNDRY_WALLS.find((wall) => wall.id === 'west_south');
  set.setInnerWalls(SHUT);
  assert.ok(closed(solid) > 0.99, 'a wall that never opens has a whole cap');
  const asleep = closed(fuel);
  assert.ok(asleep > 0.1 && asleep < 0.5, `an asleep gate is a trough with bars across it (${asleep})`);
  assert.equal(litRows(fuel), 0);
  assert.equal(spill(set).length, 0);
  set.setInnerWalls(foundryWallStates(LEVEL, 3));
  assert.equal(closed(fuel), 0, 'its bars are drawn back when it can be broken');
  // The camera shows about 180 units of a wall. Wherever it looks there is light on the wall and in front of it.
  const lights = boxes(set, INNER[1]).filter((b) => near(b, fuel));
  for (let z = fuel.z - fuel.half + 40; z < fuel.z + fuel.half - 40; z += 20) {
    assert.ok(lights.some((b) => b.y1 > 34 && b.z0 < z + 30 && b.z1 > z - 30), `the trough is lit at ${z}`);
    for (const side of [-1, 1]) {
      assert.ok(spill(set).some((p) => (p.x - fuel.x) * side > 24 && Math.abs(p.z - z) < 30), `light lies on the deck at ${z}`);
    }
  }
  // The Maw's own entrance wakes too, but no pilot can break it: lit behind its bars.
  const maw = FOUNDRY_WALLS.find((wall) => wall.id === 'west_middle');
  set.setInnerWalls(foundryWallStates(LEVEL, 5, 2));
  assert.ok(litRows(maw) > 0 && closed(maw) > 0.1);
});

test('a half-done freight door looks half done: every strap goes where it was hit, and lets light out', (t) => {
  const set = mount(t, { stagedWalls: true });
  set.setInnerWalls(DOOR_LIVE);
  // A whole strap crosses the door's top from edge to edge.
  const whole = () => boxes(set, INNER[0]).filter((b) => b.x1 - b.x0 > 50 && b.y0 >= 43.9 && b.z1 - b.z0 < 20
    && Math.abs((b.x0 + b.x1) / 2 + 1150) < 1).map((b) => Math.round((b.z0 + b.z1) / 2 - 800)).sort((a, b) => a - b);
  const slots = () => boxes(set, INNER[1]).filter((b) => b.x1 - b.x0 > 48 && b.x1 - b.x0 < 49 && Math.abs((b.x0 + b.x1) / 2 + 1150) < 1)
    .map((b) => Math.round((b.z0 + b.z1) / 2 - 800)).sort((a, b) => a - b);
  assert.deepEqual(whole(), [-62, 0, 62]);
  assert.deepEqual(slots(), []);
  set.snapDoorStrap({ t: 5, left: 2, hitX: -1120, hitZ: 851 });
  draw(set, 4.99);
  assert.deepEqual(whole(), [-62, 0, 62], 'the picture has not reached that tick');
  draw(set, 5);
  assert.deepEqual(whole(), [-62, 0]);
  assert.deepEqual(slots(), [62]);
  compare(set, DOOR_LIVE, 'two straps');
  // The count is the simulation's. A blow on the same spot takes the nearest one that still holds.
  set.snapDoorStrap({ t: 6, left: 1, hitX: -1120, hitZ: 851 });
  draw(set, 6);
  assert.deepEqual(whole(), [-62]);
  assert.deepEqual(slots(), [0, 62]);
  compare(set, DOOR_LIVE, 'one strap');
  // A stage's change of table, or a break, mends nothing. A new hall does.
  set.changeInnerWall({ t: 7, wallId: 'west_middle', to: 'live' });
  draw(set, 7);
  assert.deepEqual(whole(), [-62]);
  set.setInnerWalls(DOOR_LIVE);
  assert.deepEqual(whole(), [-62, 0, 62]);
});

test('the ingot stack the yard displaces is drawn where its solid went, and goes home with the last wall', (t) => {
  const set = mount(t);
  const at = { x: 0, z: 0 };
  const show = (states) => {
    const hall = planFoundryHall({ at });
    const moved = setFoundryHallWalls(hall, states).added.find((piece) => piece.breach);
    set.installBanks(hall.solids.filter((piece) => piece.breach).map((piece) => ({
      type: 'station', alive: true, pos: piece.pos, data: { foundryHallPiece: 'obstacle', roomToyId: piece.id, roomSolidId: `survival-room-w0-${piece.id}` },
    })), 1);
    set.setInnerWalls(states);
    draw(set, 1);
    return moved;
  };
  const steelOn = ({ x, z }) => boxes(set, 'Foundry machinery and trusses')
    .filter((b) => b.x1 - b.x0 < 70 && b.y0 > -30 && b.x0 < x && b.x1 > x && b.z0 < z && b.z1 > z && b.y1 > 0).length;
  const home = { x: -720, z: 600 };
  show(null);
  const count = boxes(set, 'Foundry machinery and trusses').length;
  const whole = steelOn(home);
  assert.ok(whole > 0);
  const stack = show(SHUT);
  assert.equal(steelOn(home), 0, 'nothing is left where it stood');
  assert.equal(steelOn(stack.local), whole);
  show(null);
  assert.equal(steelOn(home), whole);
  assert.equal(steelOn(stack.local), 0);
  assert.equal(boxes(set, 'Foundry machinery and trusses').length, count);
});

test('the covered draw behind the loading veil takes every buffer, and the first real frame hides them again', (t) => {
  const set = mount(t, { stagedWalls: true });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 2000);
  camera.position.set(0, 200, 200);
  camera.lookAt(0, 0, 260);
  assert.ok(INNER.every((name) => !mesh(set, name).visible));
  set.applyStaticSectorVisibility(null);
  assert.ok(INNER.every((name) => mesh(set, name).visible));
  assert.equal(spill(set).length, 0);
  set.applyStaticSectorVisibility(camera);
  assert.ok(INNER.every((name) => !mesh(set, name).visible));
  set.applyStaticSectorVisibility(null);
  set.setInnerWalls(SHUT);
  compare(set, SHUT, 'told while the veil is down');
});

test('no amber lamp hangs in a gate, and no way-through tape lies before a wall that never opens', (t) => {
  const set = mount(t, { stagedWalls: true });
  const marks = () => {
    const at = (name, half, y, least = 0) => FOUNDRY_WALLS.map((wall) => boxes(set, name).filter((b) => b.y1 > y && b.y1 < 47
      && Math.abs((b.x0 + b.x1) / 2 - wall.x) < half && Math.abs((b.z0 + b.z1) / 2 - wall.z) < wall.half && b.x1 - b.x0 < 12 && b.x1 - b.x0 > least).length);
    return { lamps: at('Foundry work-lamp lenses', 30, 40), tape: at('Foundry floor paint', 52, -30, 9) }; // a bay's corner bracket is 5 wide
  };
  const plain = marks();
  set.setInnerWalls(SHUT);
  const staged = marks();
  FOUNDRY_WALLS.forEach((wall, i) => {
    if (wall.stage != null) assert.equal(staged.lamps[i], 0, `${wall.id} has an amber lamp in its trough`);
    else {
      assert.equal(staged.lamps[i], 3, `${wall.id} is marked solid`);
      assert.equal(staged.tape[i], 0, `${wall.id} has tape in front of it`);
    }
  });
  assert.ok(plain.lamps[1] === 1 && plain.tape[5] > 0, 'the plain hall has both');
  for (const { id } of FOUNDRY_WALLS) set.changeInnerWall({ t: 1, wallId: id, to: 'open' });
  draw(set, 1);
  assert.deepEqual(marks(), plain);
});

test('a wall goes on the tick its state changes, and the last one takes the yard with it', (t) => {
  const set = mount(t, { stagedWalls: true });
  const states = { ...foundryWallStates(LEVEL, 3) };
  set.setInnerWalls(states);
  set.changeInnerWall({ t: 10, wallId: 'fuel_wall', from: 'live', to: 'open' });
  set.changeInnerWall({ t: 12, wallId: 'west_freight', from: 'sleeping', to: 'live' });
  draw(set, 9.99);
  compare(set, states, 'before');
  draw(set, 10);
  states.fuel_wall = 'open';
  compare(set, states, 'on the tick');
  assert.equal(spill(set).length, 0, 'the door behind it is still asleep');
  draw(set, 12.5);
  assert.ok(spill(set).length > 0);
  // The end of the level opens every wall in one tick.
  for (const { id } of FOUNDRY_WALLS) set.changeInnerWall({ t: 20, wallId: id, to: 'open' });
  draw(set, 20);
  assert.ok(INNER.every((name) => !mesh(set, name).visible));
  assert.deepEqual(boxes(set, INNER[0]), []);
});

test('the renderer hands a hall built late, or resumed with walls open, exactly what stands', (t) => {
  const owner = { _foundrySet: null, _foundryWalls: null, ...rendererFoundrySet };
  const at = { x: 0, z: 0 };
  const resumed = foundryWallStates(LEVEL, 4);
  assert.equal(resumed.fuel_wall, 'open');
  owner._onFoundryHallBuilt({ at, walls: resumed });
  owner._onFoundryStrap({ t: 1, left: 2, hitZ: 740, wallId: 'west_freight' });
  owner._onFoundryWall({ t: 2, wallId: 'west_middle', from: 'sleeping', to: 'live' });
  const late = mount(t);
  owner._replayFoundryWalls(late);
  draw(late, 3);
  compare(late, { ...resumed, west_middle: 'live' }, 'built late');
  assert.equal(late.innerWalls.strapsHeld, 2);
  assert.equal(resumed.west_middle, 'sleeping', 'the simulation\'s own table is never written');
  owner._foundrySet = late;
  owner._onFoundryHallBuilt({ at });
  assert.equal(owner._foundryWalls, null);
  assert.ok(INNER.every((name) => !mesh(late, name).visible), 'the next run has no stamp');
});

test('a stamped run mounts its walls with the hall, behind the loading veil, and any other run mounts none', (t) => {
  for (const [telemetry, mounted] of [[{ foundryLevel: LEVEL }, true], [{}, false]]) {
    const run = { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, telemetry };
    const holder = { render: {} };
    ensureLoadSession(null, holder);
    const state = { mode: 'flight', run, entities: new Map(), playerId: 1, render: holder.render, settings: { video: { shadows: false } } };
    const still = () => {};
    const owner = { ...rendererFoundrySet, state, scene: new THREE.Scene(), _admitFoundryHallForFlight: async () => null,
      _markShadowReceiversDirty: still, _ensureKeyLightShadows: still, _syncShadowMapEnabled: still, _updateShadowFollow: still };
    // The entry event names only the arena: the stamp is on the run beside it.
    owner._syncFoundrySet('swarm:arenaEntered', arenaStageRunForEntry('swarm:arenaEntered', FOUNDRY_ARENA_ID, run));
    t.after(() => owner._foundrySet.dispose());
    assert.equal(INNER.every((name) => mesh(owner._foundrySet, name)), mounted);
    assert.equal(INNER.some((name) => mesh(owner._foundrySet, name)), mounted);
  }
  for (const name of ['_onFoundryHallBuilt', '_onFoundryWall', '_onFoundryStrap', '_onFoundryTrain', '_replayFoundryWalls']) {
    assert.equal(render[name], rendererFoundrySet[name], `the real renderer has ${name}`);
  }
});

test('walls told of before or after the stored light lands wear the hall\'s own lit steel', async (t) => {
  const { fetch } = globalThis;
  globalThis.fetch = async (url) => {
    const file = /foundry-light-bake\.(json|bin)$/.exec(url)?.[0];
    return file ? new Response(readFileSync(new URL(`../assets/background/${file}`, import.meta.url))) : new Response('', { status: 404 });
  };
  t.after(() => { globalThis.fetch = fetch; });
  const geometry = new THREE.BoxGeometry(1, 1, 1), material = new THREE.MeshStandardMaterial();
  t.after(() => { geometry.dispose(); material.dispose(); });
  const options = {
    renderer: { initTexture() {} },
    loadPart: async () => ({ primitives: [{ name: 'LOD0_Hull', tags: { lod: 'lod0' }, geometry, material }] }),
    loadDeckTexture: async () => new THREE.Texture(),
  };
  for (const stagedWalls of [true, false]) {
    const set = mount(t, { ...options, stagedWalls });
    const plain = mesh(set, 'Foundry machinery and trusses').material;
    await set.ready;
    const lit = mesh(set, 'Foundry machinery and trusses').material;
    assert.notEqual(lit, plain, 'the light landed');
    set.setInnerWalls(DOOR_LIVE);
    assert.equal(mesh(set, INNER[0]).material, lit);
    assert.equal(mesh(set, INNER[1]).material, mesh(set, 'Foundry work-lamp lenses').material);
    assert.equal(mesh(set, INNER[2]).material.customProgramCacheKey(), mesh(set, 'Foundry billet drop zone').material.customProgramCacheKey());
    draw(set, 1);
    compare(set, DOOR_LIVE, stagedWalls ? 'mounted with the hall' : 'mounted after the light');
  }
});
