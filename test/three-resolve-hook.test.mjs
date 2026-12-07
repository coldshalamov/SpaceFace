// INVARIANTS I15: tests load the same three the game ships. The resolve hook
// (scripts/test-kit/resolveThree.mjs, registered by scripts/test-kit/register.mjs) maps bare
// `three` specifiers to the vendored patched r184 build, so a test cannot quietly run the
// unpatched node_modules r186 beside the game's copy, or hold two copies of THREE at once.
// The first check runs in this process and pins that the runner registered the hook; the
// second spawns a child with the hook and checks every rule of the mapping, including module
// identity against a relative ../vendor/three.module.js import and the fallback addons that
// must still bind to the vendor instance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTER_URL = pathToFileURL(join(ROOT, 'scripts', 'test-kit', 'register.mjs')).href;
const VENDOR_THREE_URL = pathToFileURL(join(ROOT, 'vendor', 'three.module.js')).href;
const NODE_MODULES_URL = pathToFileURL(join(ROOT, 'node_modules')) + '/';
const run = promisify(execFile);

// The child asserts with instanceof across the library's own bare-`three` import and the
// vendor instance, which is exactly the two-copies hazard the hook exists to prevent.
const CHILD_SCRIPT = `
const THREE = await import('three');
// cwd-relative spelling: from an -e eval the module sits inside cwd, so '../vendor' would
// escape the repo. This imports the vendored build by path, NOT through the hook, so the
// identity check below still proves both routes share one module record.
const vendor = await import('./vendor/three.module.js');
const { OBB } = await import('three/addons/math/OBB.js');
const BVH = await import('three-mesh-bvh');
const geometry = new THREE.BufferGeometry();
geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
geometry.setIndex([0, 1, 2]);
const bvh = new BVH.MeshBVH(geometry);
const bounds = new THREE.Box3();
bvh.getBoundingBox(bounds);
console.log('RESULT ' + JSON.stringify({
  resolveThree: import.meta.resolve('three'),
  revision: THREE.REVISION,
  sameObject3D: THREE.Object3D === vendor.Object3D,
  resolveVendorGltf: import.meta.resolve('three/addons/loaders/GLTFLoader.js'),
  resolveStockGltf: import.meta.resolve('three/examples/jsm/loaders/GLTFLoader.js'),
  resolveOBB: import.meta.resolve('three/addons/math/OBB.js'),
  obbCenterIsVendorVector3: new OBB().center instanceof THREE.Vector3,
  resolveSrcPrograms: import.meta.resolve('three/src/renderers/webgl/WebGLPrograms.js'),
  bvhTriangleIsVendorTriangle: new BVH.ExtendedTriangle() instanceof THREE.Triangle,
  bvhBoundsNonEmpty: !bounds.isEmpty(),
}));
`;

test('bare three resolves to the vendored build in this run', () => {
  assert.equal(import.meta.resolve('three'), VENDOR_THREE_URL,
    'run with --import ./scripts/test-kit/register.mjs; safe-test.ps1 does this');
});

test('the hook maps every bare three form to the vendored r184 with one module record', async () => {
  let child;
  try {
    child = await run(process.execPath,
      ['--import', REGISTER_URL, '--input-type=module', '-e', CHILD_SCRIPT],
      { cwd: ROOT, timeout: 30_000, windowsHide: true });
  } catch (error) {
    assert.fail(`hook child failed: ${error.stderr || error.message}`);
  }
  const line = child.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  assert.ok(line, `child printed no RESULT line; stdout: ${child.stdout.slice(0, 400)}`);
  const out = JSON.parse(line.slice('RESULT '.length));

  // Rule 1: `three` -> vendor/three.module.js, byte-identical URL to a relative import.
  assert.equal(out.resolveThree, VENDOR_THREE_URL, `got ${out.resolveThree}`);
  assert.equal(out.revision, '184', `vendored build is r184, got r${out.revision}`);
  assert.equal(out.sameObject3D, true, 'bare three and ../vendor/three.module.js must be one module record');

  // Rule 2: vendored addon maps into vendor/addons; a fallback addon stays on node_modules
  // but binds its three classes to the vendor instance.
  assert.equal(out.resolveVendorGltf,
    pathToFileURL(join(ROOT, 'vendor', 'addons', 'loaders', 'GLTFLoader.js')).href,
    `got ${out.resolveVendorGltf}`);
  assert.equal(out.resolveOBB.startsWith(NODE_MODULES_URL + 'three/examples/jsm/'), true,
    `an addon absent from vendor stays on node_modules, got ${out.resolveOBB}`);
  assert.equal(out.obbCenterIsVendorVector3, true, 'the fallback OBB must use the vendor Vector3');

  // Rule 3: explicit stock paths and pristine internals are untouched.
  assert.equal(out.resolveStockGltf.startsWith(NODE_MODULES_URL + 'three/examples/jsm/'), true,
    `three/examples/jsm must stay stock, got ${out.resolveStockGltf}`);
  assert.equal(out.resolveSrcPrograms.startsWith(NODE_MODULES_URL + 'three/src/'), true,
    `three/src must stay on node_modules, got ${out.resolveSrcPrograms}`);

  // Rule 4: the hook reaches the bare-three imports inside node_modules/three-mesh-bvh too.
  assert.equal(out.bvhTriangleIsVendorTriangle, true, 'three-mesh-bvh must see the vendor Triangle');
  assert.equal(out.bvhBoundsNonEmpty, true, 'three-mesh-bvh must build against the vendor Box3');
});
