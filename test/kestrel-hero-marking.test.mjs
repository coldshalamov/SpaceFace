import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The Hitch (internal id kestrel) wears DIE LAUGHING: a hand-cut stencil in warm-ivory lacquer on the
// aft port armour course (design/graphics-sprints/TOP_FIVE_MATERIAL_TRUTH_PLAN.md §1). The Forge
// rebuild once dropped it; this pins both the recipe and the shipped body so it cannot vanish again.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function glbJson(path) {
  const b = readFileSync(new URL(`../${path}`, import.meta.url));
  return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
}

test('the Kestrel recipe stamps DIE LAUGHING through the stencil kit', () => {
  const recipe = read('tools/blender/forge/ships/kestrel.py');
  assert.match(recipe, /import stencil/, 'kestrel.py must use the stencil kit');
  assert.match(recipe, /stencil\.stamp\(/, 'kestrel.py must stamp the hero marking');
  assert.match(recipe, /'DIE'/);
  assert.match(recipe, /'LAUGHING'/);
  assert.match(recipe, /'Sponson'/, 'the marking sits on the port sponson armour course');
  assert.match(recipe, /angle=math\.pi/, 'the marking is turned to read upright at the spawn heading (nose screen-left under the chase camera)');
  assert.doesNotMatch(recipe, /NameBoard/, 'the blank ivory plaque is replaced by the stencil');
});

test('the stencil kit draws every letter DIE LAUGHING needs', () => {
  const kit = read('tools/blender/forge/stencil.py');
  for (const ch of new Set('DIELAUGHING')) {
    assert.match(kit, new RegExp(`^    '${ch}': \\(`, 'm'), `stencil glyph ${ch} missing`);
  }
});

test('the shipped LOD0 body carries the lettering on the aft port armour course', () => {
  const bytes = readFileSync(new URL('../assets/ships/parts/wholeships/kestrel.glb', import.meta.url));
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  const binStart = 20 + bytes.readUInt32LE(12) + 8;
  const node = json.nodes.find((n) => n.name === 'LOD0_Hull');
  assert.ok(node && node.mesh !== undefined, 'LOD0_Hull must ship in the Hitch');
  const prims = json.meshes[node.mesh].primitives;
  // ASSET-COOK-2 folds the ivory stencil into the hull's vertex-coloured surface. Pin the
  // actual thin lettering film in the authored aft-port window, not the old material node.
  const film = [];
  for (const p of prims) {
    const a = json.accessors[p.attributes.POSITION];
    if (!a || a.componentType !== 5126 || a.type !== 'VEC3') continue;
    const bufferView = json.bufferViews[a.bufferView];
    const stride = bufferView.byteStride || 12;
    const view = new DataView(bytes.buffer, bytes.byteOffset + binStart + (bufferView.byteOffset || 0) + (a.byteOffset || 0), (a.count - 1) * stride + 12);
    for (let i = 0; i < a.count; i += 1) {
      const x = view.getFloat32(i * stride, true);
      const y = view.getFloat32(i * stride + 4, true);
      const z = view.getFloat32(i * stride + 8, true);
      if (x >= -7.45 && x <= -3.75 && z >= -5.75 && z <= -3.35 && y >= 0.70 && y <= 0.74) film.push([x, y, z]);
    }
  }
  // 11 letters of islands + overspray: hundreds of vertices; a blank plaque is a dozen.
  assert.ok(film.length >= 900 && film.length <= 1300, `marking vertices ${film.length} out of the stencil band`);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const v of film) for (let i = 0; i < 3; i += 1) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
  assert.ok(min[0] >= -7.45 && max[0] <= -3.75, `marking x ${min[0]}..${max[0]} off the course`);
  assert.ok(min[2] >= -5.75 && max[2] <= -3.35, `marking z ${min[2]}..${max[2]} off the course`);
  assert.ok(max[1] - min[1] < 0.1, 'the marking is a thin lacquer film, not a raised plaque');
});
