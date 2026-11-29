// The normal shadow pass visits reachable shadow casters in flag insertion order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { touchSubjectOnExactTarget } from '../src/render/openingGpuAdmission.js';

const VENDOR_URL = new URL('../vendor/three.module.js', import.meta.url);
const SRC = readFileSync(fileURLToPath(VENDOR_URL), 'utf8');
const THREE = await import(VENDOR_URL.href);

test('shadow render() uses the flat candidate path except for VSM', () => {
  // The original recursive path is kept for VSM (receiveShadow-only drawables).
  assert.match(SRC, /this\.type !== VSMShadowMap \)[\s\S]*renderShadowCasters\( scene, camera, shadow\.camera, light, this\.type, exactTargetDrawables \)[\s\S]*renderObject\( scene, camera, shadow\.camera, light, this\.type \)/);
});

// Reference: what the pre-patch renderObject recursion considered "reachable flagged nodes"
// — DFS, prune at visible===false, collect nodes whose castShadow is truthy.
function dfsReachableFlagged(root) {
  const out = [];
  (function walk(o) {
    if (o.visible === false) return;
    if (o.castShadow) out.push(o);
    for (const c of o.children) walk(c);
  })(root);
  return new Set(out);
}

function sameSet(a, b) {
  assert.equal(a.length, b.size);
  for (const o of a) assert.ok(b.has(o));
}

test('registry membership tracks flag writes', () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  scene.add(mesh);
  assert.equal(mesh.castShadow, false);
  assert.equal(THREE.spacefaceShadowCastersIn(scene).length, 0);
  mesh.castShadow = true;
  sameSet(THREE.spacefaceShadowCastersIn(scene), new Set([mesh]));
  mesh.castShadow = false;
  assert.equal(THREE.spacefaceShadowCastersIn(scene).length, 0);
});

test('flat candidate set equals DFS reachability across reparent/hide/flag churn', () => {
  const scene = new THREE.Scene();
  const a = new THREE.Group(); const b = new THREE.Group(); const c = new THREE.Group();
  scene.add(a); a.add(b); b.add(c);
  const meshes = [];
  for (const parent of [scene, a, b, c]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    parent.add(m); meshes.push(m);
  }
  const expected = () => sameSet(THREE.spacefaceShadowCastersIn(scene), dfsReachableFlagged(scene));

  expected(); // no flags yet — empty
  meshes[0].castShadow = true; meshes[3].castShadow = true;
  expected();
  b.visible = false; expected();               // b subtree pruned
  b.visible = true; a.visible = false; expected();
  a.visible = true;
  c.removeFromParent(); expected();            // detached subtree unreachable
  scene.add(c); expected();                    // re-attached subtree resumes
  meshes[3].castShadow = false; expected();
  meshes[1].castShadow = true; meshes[2].castShadow = true; expected();
});

test('copied flags keep membership consistent; foreign-scene casters are skipped', () => {
  const scene = new THREE.Scene();
  const other = new THREE.Scene();
  const src = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  src.castShadow = true; scene.add(src);
  const dst = new THREE.Mesh();
  dst.copy(src); other.add(dst);
  assert.equal(dst.castShadow, true);
  // dst is registered but unreachable from `scene`; src is unreachable from `other` only if moved.
  assert.deepEqual(new Set(THREE.spacefaceShadowCastersIn(other)), new Set([dst]));
  assert.ok(THREE.spacefaceShadowCastersIn(scene).includes(src));
  // Reparenting a flagged mesh mid-flight switches which scene collects it.
  other.add(src);
  assert.ok(!THREE.spacefaceShadowCastersIn(scene).includes(src));
  assert.ok(THREE.spacefaceShadowCastersIn(other).includes(src));
});

test('invisible scene root yields no candidates (renderObject parity)', () => {
  const scene = new THREE.Scene();
  const m = new THREE.Mesh();
  m.castShadow = true; scene.add(m);
  scene.visible = false;
  assert.equal(THREE.spacefaceShadowCastersIn(scene).length, 0);
});

test('nested scenes and groups keep their casters and their flag order on remove and attach', () => {
  const scene = new THREE.Scene();
  const other = new THREE.Scene();
  const nested = new THREE.Scene();
  const group = new THREE.Group();
  const first = new THREE.Mesh();
  const second = new THREE.Mesh();
  const third = new THREE.Mesh();
  first.castShadow = true;
  second.castShadow = true;
  third.castShadow = true;
  group.add(third, first);
  nested.add(group);
  scene.add(second, nested);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), [first, second, third]);

  nested.removeFromParent();
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), [second]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(nested), [first, third]);
  other.attach(nested);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(other), [first, third]);
  first.castShadow = 'enabled';
  assert.deepEqual(THREE.spacefaceShadowCastersIn(group), [first, third]);
  first.castShadow = 0;
  first.castShadow = true;
  assert.deepEqual(THREE.spacefaceShadowCastersIn(other), [third, first]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(nested), [third, first]);
  nested.visible = false;
  assert.deepEqual(THREE.spacefaceShadowCastersIn(other), []);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(group), [third, first]);
});

test('opening geometryless splice puts the caster in the draw scene and restores its parent', () => {
  const scene = new THREE.Scene();
  const wrapper = new THREE.Mesh();
  wrapper.geometry = null;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  leaf.castShadow = true;
  wrapper.add(leaf);
  const observed = [];
  const renderer = {
    autoClear: true,
    getRenderTarget() { return null; },
    setRenderTarget() {},
    render() {
      observed.push(leaf.parent === scene);
      assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), [leaf]);
    },
  };

  touchSubjectOnExactTarget(renderer, null, leaf, {}, scene);
  assert.deepEqual(observed, [true]);
  assert.equal(leaf.parent, wrapper);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(wrapper), [leaf]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), []);
});

test('explicit staging subset keeps its own order and visibility gates', () => {
  const scene = new THREE.Scene();
  const first = new THREE.Mesh();
  const second = new THREE.Mesh();
  const detached = new THREE.Mesh();
  first.castShadow = true;
  second.castShadow = true;
  scene.add(first, second);
  scene.userData.sfShadowCastSubset = new Set([second, detached, first]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), [second, first]);
  first.visible = false;
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene), [second]);
});

test('an exact shadow touch only checks ancestry for selected casters', () => {
  const scene = new THREE.Scene();
  const first = new THREE.Mesh();
  const second = new THREE.Mesh();
  const unrelated = new THREE.Mesh();
  first.castShadow = true;
  unrelated.castShadow = true;
  second.castShadow = true;
  scene.add(first, unrelated, second);
  let unrelatedChecks = 0;
  Object.defineProperty(unrelated, 'visible', { get() { unrelatedChecks++; return true; } });
  const selected = new Set([second, first]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene, selected).map(mesh => mesh.id), [first.id, second.id]);
  scene.userData.sfShadowCastSubset = new Set([unrelated, second, first]);
  assert.deepEqual(THREE.spacefaceShadowCastersIn(scene, selected).map(mesh => mesh.id), [second.id, first.id]);
  assert.equal(unrelatedChecks, 0);
  unrelated.castShadow = false;
});
