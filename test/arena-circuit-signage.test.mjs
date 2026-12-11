// Kiln's circuit reads as one blood sport on three floors (fh2-look-world-arena-circuit-signage): every gate
// of a room carries the room's number, so the progression is something a pilot can read at the perimeter.
// Presentation only. The rows are read off the real level data and off the live gate mount, fed the way the
// stage feeds the kit: gate descriptors, no level.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { FOUNDRY_GATEHOUSE } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SPACE_LEVEL_ARENA_IDS, spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import {
  buildFoundryStencilGeometry, foundryStencilRows, STENCIL_CELL, stencilCellUv,
} from '../src/render/arenaSets/foundryStencils.js';
import { FOUNDRY_LEVEL_PLAN } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import {
  buildCircuitSignageGeometry, circuitArenaForGates, circuitRoomNumber, circuitSignageRows,
  mountPerimeterGatesAndBuoys,
} from '../src/render/arenaSets/spaceArenaKit.js';

const SIGNAGE = 'space-arena-circuit-signage';
/** The progression a pilot can see: the Foundry hall opens the circuit, the open-space rooms follow. */
const EXPECTED_ROOM = Object.freeze({ [FOUNDRY_ARENA_ID]: 1, lagrange_crucible: 2, cryo_drift: 3 });
const clearance = (row, mark) => Math.hypot(row.x - mark.x, row.z - mark.z) - mark.radius;

test('the circuit numbers its rooms in fighting order', () => {
  for (const [arenaId, room] of Object.entries(EXPECTED_ROOM)) assert.equal(circuitRoomNumber(arenaId), room, arenaId);
  assert.equal(circuitRoomNumber('some_other_arena'), 0, 'a room off the circuit is numberless');
});

for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
  test(`${arenaId}: every gate carries this room's number, low on a pillar, and nothing lands on a landmark`, () => {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    const room = EXPECTED_ROOM[arenaId];
    const rows = circuitSignageRows(level);
    assert.deepEqual(circuitSignageRows(level), rows, 'the same rows every build');

    assert.equal(rows.length, level.gates.length, 'one number per gate, and nothing else painted');
    assert.deepEqual(rows.map(row => row.gateId).sort(), level.gates.map(gate => gate.id).sort());
    for (const row of rows) {
      assert.equal(row.kind, 'numeral');
      assert.equal(row.cell, room, `${row.gateId} is stencilled with room ${room}`);
      assert.ok(row.wall && row.y - row.size / 2 >= 0 && row.y + row.size / 2 < 75, 'upright, on the pillar the play camera reaches');
    }
    for (const mark of level.landmarks) {
      for (const row of rows) assert.ok(clearance(row, mark) > 0, `the number for ${row.gateId} stays off the landmark ${mark.id}`);
    }
  });

  test(`${arenaId}: a landmark that reached a gate would take no number`, () => {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    const [gate] = level.gates;
    const swallowed = { ...level, landmarks: [...level.landmarks, { id: 'test:on-the-gate', x: gate.pos.x, z: gate.pos.z, radius: 400 }] };
    const rows = circuitSignageRows(swallowed);
    assert.ok(rows.every(row => clearance(row, swallowed.landmarks.at(-1)) > 0), 'no row inside the landmark');
    assert.equal(rows.length, level.gates.length - 1, 'only the swallowed gate goes bare');
  });
}

test('the live gate mount numbers every Lagrange and Cryo round: one merged mesh, on the pillars the kit really raises', () => {
  for (const arenaId of SPACE_LEVEL_ARENA_IDS) {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    assert.equal(circuitArenaForGates(level.gates), arenaId, 'the room is known from its gate descriptors alone');

    const owned = [];
    // The stage's context with no authored loader: the composed frame stands in for the ring. `own` hands the
    // resource back, as the stage's does.
    const own = value => { owned.push(value); return value; };
    const perimeter = mountPerimeterGatesAndBuoys({ root: new THREE.Group(), own }, {
      gates: level.gates, halfX: level.halfX, halfZ: level.halfZ,
    });
    const mesh = perimeter.group.children.find(child => child.name === SIGNAGE);
    assert.ok(mesh?.isMesh, 'one merged signage mesh per arena');
    assert.ok(owned.includes(mesh.geometry) && owned.includes(mesh.material), 'its geometry and material are owned by the stage, so they leave with it');
    assert.ok(mesh.material.map?.isTexture && mesh.material.vertexColors, 'reads the stencil atlas, tinted per vertex');

    const rows = circuitSignageRows(level);
    const geometry = mesh.geometry;
    const normal = geometry.getAttribute('normal');
    assert.equal(normal.count, rows.length * 4, 'every row drawn once');
    for (let vertex = 0; vertex < normal.count; vertex++) {
      assert.equal(normal.getX(vertex), 0);
      assert.equal(normal.getY(vertex), 0);
      assert.equal(normal.getZ(vertex), -1, 'upright, facing the chase camera');
    }

    // Every number is painted a hair off the -z face of a pillar the frame batch actually mounted, below its top.
    const frames = perimeter.group.children.find(child => child.name === 'space-arena-gate-frames');
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const pillars = [];
    for (let i = 0; i < frames.count; i++) {
      frames.getMatrixAt(i, matrix);
      scale.setFromMatrixScale(matrix);
      if (scale.y === 150) pillars.push({ at: new THREE.Vector3().setFromMatrixPosition(matrix), halfDepth: scale.z / 2 });
    }
    // The instance batch keeps single-precision matrices, so the pillar's place is known to a thousandth of a WU.
    for (const row of rows) {
      assert.ok(pillars.some(p => Math.abs(p.at.x - row.x) < 1e-3 && Math.abs(p.at.z - (row.z + 1.5 + p.halfDepth)) < 1e-3),
        `the number for ${row.gateId} hangs on a mounted pillar's camera-facing face`);
    }
  }
});

test('a gate the circuit does not know is left bare', () => {
  const gates = [{ id: 'stranger-gate', pos: { x: 0, z: -900 }, dir: { x: 0, z: 1 } }];
  assert.equal(circuitArenaForGates(gates), null);
  assert.equal(circuitArenaForGates([]), null);
  assert.deepEqual(circuitSignageRows({ arenaId: 'some_other_arena', gates }), []);
  assert.deepEqual(circuitSignageRows({ arenaId: 'lagrange_crucible', gates: [] }), [], 'a room with no gates paints nothing');
  const perimeter = mountPerimeterGatesAndBuoys({ root: new THREE.Group(), own: value => value }, { gates, halfX: 1000, halfZ: 1000 });
  assert.equal(perimeter.group.children.some(child => child.name === SIGNAGE), false);
});

test('every number is cut from the atlas digits the Foundry stencils already use', () => {
  const rows = SPACE_LEVEL_ARENA_IDS.flatMap(arenaId => circuitSignageRows(spaceLevelFor(arenaId)));
  for (const row of rows) {
    const { u0, u1, v0, v1 } = stencilCellUv(row.cell);
    assert.ok(row.cell >= 0 && row.cell <= 9 && u1 > u0 && v1 > v0 && u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1, `cell ${row.cell} is a digit cell of the 4 x 4 atlas`);
  }
  const geometry = buildCircuitSignageGeometry(rows);
  assert.equal(geometry.getAttribute('uv').count, geometry.getAttribute('position').count);
});

test(`the Foundry hall numbers its gate 1 beside the crews' tag, on the gatehouse wall, through the same helper`, async () => {
  const { foundryCircuitRows } = await import('../src/render/arenaSets/foundrySet.js');
  const rows = foundryCircuitRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].cell, EXPECTED_ROOM[FOUNDRY_ARENA_ID]);
  assert.equal(rows[0].kind, 'numeral');
  const numeral = rows[0];
  const tag = foundryStencilRows(FOUNDRY_LEVEL_PLAN).find(row => row.wall);
  assert.equal(tag.cell, STENCIL_CELL.smiley, `the hall already carries the crews' tag on this wall`);
  assert.equal(numeral.y, tag.y, 'in line with the tag');
  assert.equal(numeral.z, tag.z, 'on the same wall face');
  assert.ok(Math.abs(numeral.x - tag.x) > (numeral.size + tag.size) / 2, 'beside the tag, not over it');
  const wall = FOUNDRY_GATEHOUSE;
  assert.ok(numeral.x - numeral.size / 2 > wall.x - wall.hx && numeral.x + numeral.size / 2 < wall.x + wall.hx, 'whole, inside the wall');

  // The wall mesh the hall builds carries both quads, each facing the chase camera.
  const geometry = buildFoundryStencilGeometry([...foundryStencilRows(FOUNDRY_LEVEL_PLAN), ...rows].filter(row => row.wall));
  const position = geometry.getAttribute('position');
  const index = geometry.index.array;
  assert.equal(position.count, 8, 'the tag and the number');
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    const e1 = [position.getX(b) - position.getX(a), position.getY(b) - position.getY(a)];
    const e2 = [position.getX(c) - position.getX(a), position.getY(c) - position.getY(a)];
    assert.ok(e1[0] * e2[1] - e1[1] * e2[0] < 0, 'faces -z, toward the chase camera');
  }
});
