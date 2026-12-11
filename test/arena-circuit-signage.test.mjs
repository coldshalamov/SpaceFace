// Kiln's circuit reads as one blood sport on three floors (fh2-look-world-arena-circuit-signage): every gate
// of a room carries the room's number flat on its threshold sill, top toward screen-up, so the progression is
// something a pilot can read at the perimeter from any approach; one gate per room carries the crews' tag
// beside its number on the same sill. Presentation only. The rows are read off the real level data and off
// the live gate mount, fed the way the stage feeds the kit: gate descriptors, no level.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { FOUNDRY_GATEHOUSE } from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SPACE_LEVEL_ARENA_IDS, spaceLevelFor } from '../src/data/swarmSpaceLevels.js';
import {
  buildFoundryStencilGeometry, foundryStencilRows, MAX_SMILEY_TAGS, STENCIL_CELL, stencilCellUv,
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
  test(`${arenaId}: every gate carries this room's number flat on its sill, one crew tag beside a number, and nothing lands on a landmark`, () => {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    const room = EXPECTED_ROOM[arenaId];
    const rows = circuitSignageRows(level);
    assert.deepEqual(circuitSignageRows(level), rows, 'the same rows every build');

    const numerals = rows.filter(row => row.kind === 'numeral');
    const tags = rows.filter(row => row.kind === 'tag');
    assert.equal(numerals.length, level.gates.length, 'one number per gate');
    assert.deepEqual(numerals.map(row => row.gateId).sort(), level.gates.map(gate => gate.id).sort());
    for (const row of numerals) {
      assert.equal(row.cell, room, `${row.gateId} is stencilled with room ${room}`);
      assert.ok(row.flat && !row.wall, `${row.gateId} lies flat: an upright -z quad reads at only one gate in four`);
      assert.equal(row.ux, 0, 'its top points along +z');
      assert.equal(row.uz, 1, 'screen-up under the chase camera, whichever way the gate faces');
      assert.ok(row.y < 0, 'below the flight plane, on the sill the hull crosses');
      const gate = level.gates.find(g => g.id === row.gateId);
      const along = (row.x - gate.pos.x) * gate.dir.x + (row.z - gate.pos.z) * gate.dir.z;
      const across = (row.x - gate.pos.x) * -gate.dir.z + (row.z - gate.pos.z) * gate.dir.x;
      assert.ok(Math.abs(across) < 1e-9, `${row.gateId}'s number is centred in its gate mouth, on the runway`);
      if (gate.dir.z > 0.5) assert.ok(along >= 85, `${row.gateId} is a far gate: its number sits deep enough that the ring segment between camera and sill never crosses it`);
      else assert.ok(along >= 35 && along <= 60, `${row.gateId}'s number sits at the mouth the pilot crosses`);
    }
    assert.equal(tags.length, 1, 'one crew tag per room');
    assert.ok(tags.length <= MAX_SMILEY_TAGS, 'capped by the shared MAX_SMILEY_TAGS, never a second literal');
    const [tag] = tags;
    assert.equal(tag.cell, STENCIL_CELL.smiley, 'the crews\' X-eyed tag');
    assert.equal(tag.hex, 0xd22f78, 'sprayed magenta, as the hall\'s wall tag');
    assert.ok(tag.flat && tag.ux === 0 && tag.uz === 1, 'flat like the number beside it');
    const tagged = numerals.find(row => row.gateId === tag.gateId);
    const gate = level.gates.find(g => g.id === tag.gateId);
    assert.ok(tagged, 'the tag sits at a numbered gate');
    assert.equal(tag.y, tagged.y, 'on the same sill face as its number');
    const dx = tag.x - tagged.x;
    const dz = tag.z - tagged.z;
    assert.ok(Math.abs(dx * gate.dir.x + dz * gate.dir.z) < 1e-9, 'beside the number across the gate, not up its runway');
    assert.ok(Math.hypot(dx, dz) > (tag.size + tagged.size) / 2, 'beside the number, not over it');
    for (const mark of level.landmarks) {
      for (const row of rows) assert.ok(clearance(row, mark) > 0, `the mark for ${row.gateId} stays off the landmark ${mark.id}`);
    }
  });

  test(`${arenaId}: a landmark that reached a gate would take no number, and the tag moves to a surviving gate`, () => {
    const level = spaceLevelFor(arenaId, { x: 0, z: 0 });
    const [gate] = level.gates;
    const swallowed = { ...level, landmarks: [...level.landmarks, { id: 'test:on-the-gate', x: gate.pos.x, z: gate.pos.z, radius: 400 }] };
    const rows = circuitSignageRows(swallowed);
    assert.ok(rows.every(row => clearance(row, swallowed.landmarks.at(-1)) > 0), 'no row inside the landmark');
    assert.equal(rows.filter(row => row.kind === 'numeral').length, level.gates.length - 1, 'only the swallowed gate goes bare');
    const tags = rows.filter(row => row.kind === 'tag');
    assert.equal(tags.length, 1, 'the room still carries its one tag');
    assert.notEqual(tags[0].gateId, gate.id, 'the tag moves off the swallowed gate');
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
      assert.equal(normal.getY(vertex), 1, 'flat, facing up at the chase camera from any approach');
      assert.equal(normal.getZ(vertex), 0);
    }
    // The winding really faces up, not just the stored normal: cross each row's first triangle.
    const pos = geometry.getAttribute('position');
    const idx = geometry.index.array;
    const tri = k => new THREE.Vector3().fromBufferAttribute(pos, idx[k]);
    for (let t = 0; t < idx.length; t += 3) {
      const a = tri(t); const b = tri(t + 1); const c = tri(t + 2);
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      assert.ok(n.y > 0, 'wound so the face points up');
    }

    // Every mark sits a hair above the top face of the threshold sill the kit actually mounted for its
    // gate, centred on that sill, and the tag's glyph stays on the sill it shares with its number.
    const sills = perimeter.group.children.find(child => child.name === 'space-arena-gate-thresholds');
    assert.ok(sills?.isInstancedMesh, 'the sill batch the signage is painted on');
    assert.equal(sills.count, level.gates.length, 'one sill per gate');
    const matrix = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    const plates = [];
    for (let i = 0; i < sills.count; i++) {
      sills.getMatrixAt(i, matrix);
      scale.setFromMatrixScale(matrix);
      plates.push({
        at: new THREE.Vector3().setFromMatrixPosition(matrix), topY: matrix.elements[13] + scale.y / 2,
        halfWidth: scale.x / 2, halfDepth: scale.z / 2,
      });
    }
    const frameOf = (gate, x, z) => ({
      along: (x - gate.pos.x) * gate.dir.x + (z - gate.pos.z) * gate.dir.z,
      across: (x - gate.pos.x) * -gate.dir.z + (z - gate.pos.z) * gate.dir.x,
    });
    const plateByGate = new Map();
    for (const gate of level.gates) {
      let plate = null;
      let plateAlong = Infinity;
      for (const p of plates) {
        const c = frameOf(gate, p.at.x, p.at.z);
        if (Math.abs(c.across) < 1e-3 && c.along > 0 && c.along < plateAlong) { plate = p; plateAlong = c.along; }
      }
      assert.ok(plate, `a sill strip is mounted at ${gate.id}`);
      plateByGate.set(gate.id, plate);
      const c = frameOf(gate, plate.at.x, plate.at.z);
      assert.ok(Math.abs(c.along) > plate.halfDepth - 1, `the sill for ${gate.id} reaches back to the gate plane, into its pillars`);
    }
    for (const row of rows) {
      const plate = plateByGate.get(row.gateId);
      const gate = level.gates.find(g => g.id === row.gateId);
      const centre = frameOf(gate, plate.at.x, plate.at.z);
      const { along, across } = frameOf(gate, row.x, row.z);
      assert.ok(plate, `the mark for ${row.gateId} belongs to a mounted sill`);
      assert.ok(row.y > plate.topY && row.y - plate.topY < 3, `the mark for ${row.gateId} floats a hair above its sill's top face`);
      assert.ok(Math.abs(along - centre.along) + row.size / 2 <= plate.halfDepth + 1e-3,
        `the mark for ${row.gateId} lies wholly along its sill strip`);
      assert.ok(Math.abs(across) + row.size / 2 <= plate.halfWidth + 1e-3,
        `the mark for ${row.gateId} lies wholly across its sill strip`);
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

test('every number is cut from the atlas digits the Foundry stencils already use, and the tag from its smiley cell', () => {
  const rows = SPACE_LEVEL_ARENA_IDS.flatMap(arenaId => circuitSignageRows(spaceLevelFor(arenaId)));
  for (const row of rows) {
    const { u0, u1, v0, v1 } = stencilCellUv(row.cell);
    const inAtlas = u1 > u0 && v1 > v0 && u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1;
    if (row.kind === 'tag') assert.ok(row.cell === STENCIL_CELL.smiley && inAtlas, `cell ${row.cell} is the smiley cell of the 4 x 4 atlas`);
    else assert.ok(row.cell >= 0 && row.cell <= 9 && inAtlas, `cell ${row.cell} is a digit cell of the 4 x 4 atlas`);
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
