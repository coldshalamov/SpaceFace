// The light of the staged Foundry's inner walls, held to what a player sees: it dies away on every side, a ship's
// shadow lies whole on the freight line, and a door that is about to fall leaks more light and not less.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_TRAIN, FOUNDRY_WALLS, foundryWallStates } from '../src/data/foundryStages.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { FOUNDRY_DOOR_HOLD_S, WORKS_HEADLAMP_X } from '../src/render/arenaSets/foundryOpenings.js';
import { createFloorMarksSystem } from '../src/render/floorMarks.js';
import { render } from '../src/render/renderer.js';
import { glowAt, glowTotal, glowTriangles } from './fixtures/foundryGlow.mjs';

const LEVEL = { through: 14 };
const SPILL = 'Foundry inner wall spill', OPENING = 'Foundry opening light';
const wall = id => FOUNDRY_WALLS.find(each => each.id === id);
const DOOR = wall('west_freight');
const TRAIN = { alive: true, type: 'container', pos: { x: FOUNDRY_TRAIN.berth.x, z: 800 }, data: { trainLead: true, trainFacing: 1 } };

function mount(t, round) {
  const set = createFoundrySet(new THREE.Scene(), { stagedWalls: true });
  t.after(() => set.dispose());
  set.anchorHall({ x: 0, z: 0 });
  set.setInnerWalls(foundryWallStates(LEVEL, round));
  return set;
}
function draw(set, simTime, options = {}) {
  set.openings.begin();
  set.openings.observe(TRAIN);
  set.frame(0.016, null, { simTime, ...options });
}
const mesh = (set, name) => set.root.children.find(child => child.name === name);

test('the light a live wall throws on the deck has no edge: it dies away to nothing on every side', (t) => {
  for (const [id, round] of [['fuel_wall', 3], ['west_freight', 4]]) {
    const set = mount(t, round), { x: middle, z, half } = wall(id);
    if (id === 'west_freight') for (const [i, hitZ] of [738, 800].entries()) set.snapDoorStrap({ t: i + 1, left: 2 - i, hitX: -1120, hitZ });
    draw(set, 5);
    const lit = glowTriangles(mesh(set, SPILL)).filter(corners => corners.every(([x]) => Math.abs(x - middle) < 140));
    let peak = 0;
    // Lines along the wall and lines away from it, sampled every unit, past the end of the light both ways.
    const lines = [];
    for (let away = 4; away <= 120; away += 4) for (const side of [-1, 1]) {
      lines.push(Array.from({ length: 2 * half + 80 }, (_, i) => glowAt(lit, middle + side * (24 + away) + 0.13, z - half - 40 + i + 0.29)));
    }
    for (let along = z - half - 30; along < z + half + 30; along += 9.7) for (const side of [-1, 1]) {
      lines.push(Array.from({ length: 110 }, (_, i) => glowAt(lit, middle + side * (26 + i) + 0.13, along)));
    }
    for (const line of lines) peak = Math.max(peak, ...line);
    assert.ok(peak > 0.2, `${id} is lit: ${peak}`);
    for (const line of lines) for (let i = 1; i < line.length; i++) {
      assert.ok(Math.abs(line[i] - line[i - 1]) < peak * 0.12, `${id}: a hard edge, ${line[i - 1].toFixed(3)} to ${line[i].toFixed(3)} (peak ${peak.toFixed(2)})`);
    }
  }
});

test('what the door leaks as it hangs and falls has no edge on the deck either', (t) => {
  const set = mount(t, 4);
  set.changeInnerWall({ t: 10, wallId: 'west_freight', to: 'open', how: 'billet', hitX: -1126, hitZ: 812 });
  for (const age of [0, 0.08, FOUNDRY_DOOR_HOLD_S, 0.25]) {
    draw(set, 10 + age);
    const lit = glowTriangles(mesh(set, OPENING));
    // Clear of the rails, where the crack throws its own thin blade of light.
    const lines = [];
    for (let away = 4; away <= 140; away += 4) for (const side of [-1, 1]) {
      lines.push(Array.from({ length: 170 }, (_, i) => glowAt(lit, DOOR.x + 24.13 + away, DOOR.z + side * (18.3 + i))));
    }
    for (let along = 28; along < 180; along += 9.7) for (const side of [-1, 1]) {
      lines.push(Array.from({ length: 150 }, (_, i) => glowAt(lit, DOOR.x + 26.13 + i, DOOR.z + side * along)));
    }
    const peak = Math.max(...lines.flat());
    assert.ok(peak > 1, `lit at ${age}: ${peak}`);
    for (const line of lines) {
      assert.ok(Math.min(line[0], line.at(-1)) < peak * 0.05, 'it ends inside the lines');
      for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i] - line[i - 1]) < peak * 0.12, `a hard edge at ${age}: ${line[i - 1]} to ${line[i]}`);
    }
  }
  // And the leaves uncover no line where the foot of the door stood.
  for (const age of [0.35, 0.42, 0.48, 0.5]) {
    draw(set, 10 + age);
    const lit = glowTriangles(mesh(set, OPENING));
    for (const z of [-24, -8.3, 8.3, 24]) {
      const line = Array.from({ length: 130 }, (_, i) => glowAt(lit, DOOR.x - 36 + i + 0.13, DOOR.z + z));
      const peak = Math.max(...line);
      for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i] - line[i - 1]) < peak * 0.12, `a line at the door's foot at ${age}: ${line[i - 1]} to ${line[i]}`);
    }
  }
});

test('a ship\'s shadow lies over the rails and sleepers of the freight line, not cut by them, and under the lamp\'s light', (t) => {
  const set = mount(t, 4);
  const marks = createFloorMarksSystem(new THREE.Scene(), { footprintBaker: null });
  t.after(() => marks.dispose());
  const state = { run: { arenaId: FOUNDRY_ARENA_ID }, render: {} };
  render._syncFloorMarks.call({ _floorMarks: marks, _foundrySet: set, state }, 0);
  const plane = marks.shadowMesh.material.uniforms.uShadowY.value;
  const steel = mesh(set, 'Foundry machinery and trusses'), at = new THREE.Matrix4();
  let line = 0;
  for (let i = 0; i < steel.count; i++) {
    steel.getMatrixAt(i, at);
    const [w, h, , , , , , , , , , , , y, z] = [0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 13, 14].map(k => at.elements[k]);
    const top = y + Math.abs(h) / 2;
    // What lies on the deck between the tapes: two long rails and the sleepers under them.
    if (Math.abs(z - 800) > 14 || top > FOUNDRY_FLOOR_TOP_Y + 4 || top < FOUNDRY_FLOOR_TOP_Y || !(Math.abs(w) > 1000 || Math.abs(w) === 8)) continue;
    line++;
    assert.ok(plane > top, `the shadow plane at ${plane} is under steel that ends at ${top}`);
  }
  assert.ok(line > 20, `${line} rails and sleepers found`);
  const { position } = mesh(set, OPENING).geometry.attributes;
  let sheet = Infinity;
  for (let v = 0; v < position.count; v++) sheet = Math.min(sheet, position.getY(v));
  assert.ok(plane < sheet, `and over the light at ${sheet}`);
});

test('a strap that holds is not washed out by the crack under it: the light on the door\'s top lies under the bands', (t) => {
  const set = mount(t, 4), steel = mesh(set, 'Foundry inner walls'), at = new THREE.Matrix4();
  draw(set, 5);
  // The bands across the door: 15 wide along it and longer than it is thick.
  let band = Infinity;
  for (let i = 0; i < steel.count; i++) {
    steel.getMatrixAt(i, at);
    const [w, h, d, x, y, z] = [0, 5, 10, 12, 13, 14].map(k => at.elements[k]);
    if (Math.abs(x - DOOR.x) < 1 && Math.abs(z - DOOR.z) < 1 && Math.abs(d - 15) < 0.1 && w > 48) band = Math.min(band, y + h / 2);
  }
  assert.ok(Number.isFinite(band), 'the middle strap holds');
  const over = glowTriangles(mesh(set, SPILL)).flat().filter(([x, y, z]) => Math.abs(x - DOOR.x) < 24.1 && Math.abs(z - DOOR.z) < 14 && y > band - 6);
  assert.ok(over.length > 0, 'the crack lights the steel beside it');
  for (const [, y] of over) assert.ok(y < band - 1, `light at ${y} over a strap that ends at ${band}`);
});

test('when the last strap goes the door leaks more light than before, rising until it falls', (t) => {
  for (const flashReduce of [false, true]) {
    const set = mount(t, 4);
    draw(set, 1);
    set.changeInnerWall({ t: 2, wallId: 'fuel_wall', to: 'open', how: 'dart', hitX: -616, hitZ: 790 });
    set.snapDoorStrap({ t: 5, left: 2, hitX: -1120, hitZ: 740 });
    set.snapDoorStrap({ t: 6, left: 1, hitX: -1120, hitZ: 800 });
    const near = () => [SPILL, OPENING].flatMap(name => glowTriangles(mesh(set, name)))
      .filter(corners => corners.every(([x, , z]) => x > DOOR.x - 30 && x < DOOR.x + 140 && Math.abs(z - DOOR.z) < DOOR.half + 60));
    draw(set, 9);
    const before = glowTotal(near());
    set.changeInnerWall({ t: 10, wallId: 'west_freight', to: 'open', how: 'billet', hitX: -1126, hitZ: 812 });
    let last = before;
    for (const age of [0, 0.04, 0.08, 0.12, FOUNDRY_DOOR_HOLD_S]) {
      draw(set, 10 + age, { flashReduce });
      const lit = near(), now = glowTotal(lit);
      assert.ok(now >= last, `${age} s into the hold: ${last.toFixed(0)} to ${now.toFixed(0)}`);
      last = now;
      // It comes through the crack between the leaves and round both their outer edges, up at the top of the door.
      for (const z of [0, -DOOR.half, DOOR.half]) {
        assert.ok(glowAt(lit, DOOR.x + 6.3, DOOR.z + z + 0.2, 40, 60) > 0.5, `dark at ${z}, ${age} s into the hold`);
      }
    }
    assert.ok(last > before * (flashReduce ? 1.1 : 1.6), `it swells: ${before.toFixed(0)} to ${last.toFixed(0)}`);
    // Swell, fall, flood: the yard stays lit while the leaves go over, and is brightest after they land.
    const yard = age => {
      draw(set, 10 + age, { flashReduce });
      const lit = glowTriangles(mesh(set, OPENING));
      let sum = 0;
      for (let x = DOOR.x + 26; x < DOOR.x + 310; x += 8) for (let z = -110; z < 110; z += 8) sum += glowAt(lit, x + 0.3, DOOR.z + z + 0.3);
      return sum;
    };
    const [hung, falls, lands, flood] = [FOUNDRY_DOOR_HOLD_S, 0.35, 0.48, flashReduce ? 0.8 : 0.55].map(yard);
    assert.ok(falls > hung * 0.95 && lands > hung * 0.95, `dark while it falls: ${hung}, ${falls}, ${lands}`);
    assert.ok(flood > hung * 1.5 && flood > lands, `no flood: ${hung}, ${lands}, ${flood}`);
    // A run resumed with the door down has none of it.
    draw(set, 40);
    assert.ok(glowAt(near(), DOOR.x + 6.3, DOOR.z + 0.2, 40, 60) === 0);
  }
});

test('the lamp lights rusty deck cold, far from the train as well as near it, and shows the deck more than itself', (t) => {
  const set = mount(t, 4);
  set.changeInnerWall({ t: 2, wallId: 'fuel_wall', to: 'open', how: 'dart', hitX: -616, hitZ: 790 });
  set.changeInnerWall({ t: 10, wallId: 'west_freight', to: 'open', how: 'billet', hitX: -1126, hitZ: 812 });
  draw(set, 20);
  const { position, color } = mesh(set, OPENING).geometry.attributes;
  // The hall's red-brown plating, as linear light.
  const deck = [0.025, 0.013, 0.013], lampX = TRAIN.pos.x + WORKS_HEADLAMP_X;
  for (const r of [45, 100, 180, 300]) {
    let v = -1;
    for (let i = 0; i < position.count; i++) if (Math.abs(position.getX(i) - lampX - r) < 0.1 && Math.abs(position.getZ(i) - 800) < 0.1 && color.getW(i) > 1.5) v = i;
    assert.ok(v >= 0, `the beam's middle ray at ${r}`);
    const own = [color.getX(v), color.getY(v), color.getZ(v)];
    const seen = deck.map((c, k) => c * color.getW(v) + own[k]);
    assert.ok(seen[2] > seen[0] * 0.75, `warm light at ${r}: ${seen.map(c => c.toFixed(3))}`);
    if (r >= 100) assert.ok(own[1] < seen[1] * 0.65, `a sheet over the deck at ${r}: ${own[1].toFixed(3)} of ${seen[1].toFixed(3)}`);
  }
});

test('with flashes turned down, the lamp behind the falling door lights the hall less too', (t) => {
  const level = flashReduce => {
    const set = mount(t, 4), pools = [];
    set.openings.bindLight({ addDriven(pool) { const held = { ...pool, level: 0 }; pools.push(held); return held; } });
    set.changeInnerWall({ t: 10, wallId: 'west_freight', to: 'open', how: 'billet', hitX: -1126, hitZ: 812 });
    draw(set, 10 + FOUNDRY_DOOR_HOLD_S, { flashReduce });
    return pools[1].level;
  };
  assert.ok(level(false) > 0.5 && level(true) > 0 && level(true) < level(false) * 0.5, `${level(false)}, ${level(true)}`);
});
