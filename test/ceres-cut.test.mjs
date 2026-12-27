import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { MeshBasicMaterial, Scene, Vector3, Group } from 'three';
import { CUT_SECTOR, openCeresCut, createCeresCut, placeCeresCut, prepareCeresCut, disposeCeresCut } from '../src/render/ceresCut.js';
import { setBackdropSuppressed } from '../src/render/backdropSuppression.js';
import { mountSectorUnderlay, disposeSectorUnderlay } from '../src/render/sectorUnderlay.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';

const packed = readFileSync(new URL('../assets/background/ceres-cut.bin', import.meta.url));
const raw = gunzipSync(packed);
const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const entry = { x: -10621, z: 7090 };

test('Shaft 06 occupies one bounded opaque mesh below the arrival lane with no second map allocation', () => {
  assert.equal(prepareCeresCut('sector_helios_prime'), null);
  assert.throws(() => openCeresCut(buffer.slice(0, -2)), /Invalid/);
  const geo = openCeresCut(buffer), a = geo.attributes;
  assert.equal(geo.groups.length, 0);
  assert.equal(a.position.data, a.color.data);
  assert.equal(a.uv.data, a.color.data);
  assert.ok(a.uv.normalized && a.color.normalized);
  assert.ok(packed.length < 128 * 1024 && geo.index.count / 3 < 5200);
  const point = new Vector3();
  let maxHeight = -Infinity, minHeight = Infinity;
  for (let i = 0; i < a.position.count; ++i) {
    point.fromBufferAttribute(a.position, i);
    assert.ok(geo.boundingSphere.containsPoint(point));
    maxHeight = Math.max(maxHeight, point.y);
    minHeight = Math.min(minHeight, point.y);
  }
  for (const index of geo.index.array) assert.ok(index < a.position.count);
  const paint = new MeshBasicMaterial({ vertexColors: true });
  const cut = createCeresCut(geo, paint, entry), mesh = cut.mesh;
  assert.ok(maxHeight * mesh.scale.y < -200 && minHeight * mesh.scale.y < -500);
  assert.equal(paint.transparent, false);
  assert.equal(mesh.matrixAutoUpdate, false);
  assert.deepEqual(mesh.position.toArray(), [0, 0, 0]);
  placeCeresCut(cut, { x: -10883, z: 7260 });
  assert.deepEqual(point.setFromMatrixPosition(mesh.matrix).toArray(), [262, 0, -170]);
  const owner = new Scene();
  owner.add(mesh);
  let releases = 0;
  geo.addEventListener('dispose', () => releases++);
  paint.addEventListener('dispose', () => releases++);
  disposeCeresCut(cut);
  disposeCeresCut(cut);
  assert.equal(releases, 2);
  assert.equal(owner.children.length, 0);
});

test('a mine delivered inside a closed room stays hidden until the next open flight', async t => {
  const bg = Object.assign(Object.create(SpaceBackground.prototype), {
    state: {}, _sectorId: CUT_SECTOR, group: new Group(),
  });
  const scene = new Scene(), owner = {};
  const previousDocument = globalThis.document;
  t.mock.method(globalThis, 'fetch', async () => new Response(packed));
  const mount = () => mountSectorUnderlay(scene, CUT_SECTOR, bg.state,
    (root, mesh) => root.add(mesh), config => new MeshBasicMaterial(config));
  setBackdropSuppressed(owner, true);
  try {
    bg.syncBackdropVisibility();
    globalThis.document ??= { baseURI: 'https://spaceface.invalid/' };
    const retired = mount();
    disposeSectorUnderlay(retired);
    bg._underlay = mount();
    await prepareCeresCut(CUT_SECTOR);
    assert.equal(globalThis.fetch.mock.calls.length, 1, 'one fetch shared with a retired visit');
    assert.equal(retired.cut, null);
    assert.equal(scene.children.length, 1);
    const mesh = bg._underlay.cut.mesh;
    assert.equal(mesh.visible, false, 'hidden even before the next update');
    bg.syncBackdropVisibility();
    assert.equal(mesh.visible, false);
    setBackdropSuppressed(owner, false);
    bg.state.run = { kind: 'survival' };
    bg.syncBackdropVisibility();
    assert.equal(mesh.visible, false);
    bg.state.run = null;
    bg.syncBackdropVisibility();
    assert.equal(mesh.visible, true);
  } finally {
    setBackdropSuppressed(owner, false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    disposeSectorUnderlay(bg._underlay);
    assert.equal(scene.children.length, 0);
  }
});
