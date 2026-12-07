// ESM resolve hook: bare `three` specifiers in tests resolve to the vendored patched r184 build
// the game ships (INVARIANTS I15), so a test can never quietly load unpatched r186 from
// node_modules beside the game's copy, and a test can never hold two copies of THREE. Registered
// by scripts/test-kit/register.mjs through `node --import`.
//
// Rules (do not widen without the render domain):
// 1. `three` -> vendor/three.module.js. The URL is byte-identical to what a relative
//    `../vendor/three.module.js` import resolves to, so both routes share one module record.
// 2. `three/addons/<p>` -> vendor/addons/<p> when that file exists; otherwise fall through to
//    normal resolution (OBB, mikktspace, RoomEnvironment, GLTFExporter stay on node_modules).
//    A fallback addon's own `import 'three'` passes through this same hook, so there is still
//    exactly one THREE instance. The existence check is on disk, not a list, so an addon added
//    to vendor later is picked up with no edit here.
// 3. `three/examples/jsm/*` (explicit stock path: gltf-glb-body-range compares the vendored
//    loader against stock), `three/src/*`, `three/webgpu`, `three/tsl`, `three/build/*`,
//    `three/package.json`: untouched. Vendor has no src tree and some tests deliberately load
//    pristine internals; `bloom-unready-draw-guard` mixes the vendor patch export with a
//    `three/src` class on purpose.
// 4. Everything else is nextResolve. Applies to every importing file, including
//    node_modules/three-mesh-bvh. Never reads or edits package.json, never changes the vendor
//    files.
import { existsSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolvePath(dirname(fileURLToPath(import.meta.url)), '..', '..');
const vendorThreeHref = pathToFileURL(join(repoRoot, 'vendor', 'three.module.js')).href;
const vendorAddons = join(repoRoot, 'vendor', 'addons');
const ADDONS_PREFIX = 'three/addons/';

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') return { url: vendorThreeHref, shortCircuit: true };
  if (specifier.startsWith(ADDONS_PREFIX)) {
    const rel = specifier.slice(ADDONS_PREFIX.length);
    const candidate = rel ? join(vendorAddons, rel) : '';
    if (candidate && existsSync(candidate)) {
      return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    // Not vendored: the stock addon resolves from node_modules, but its own bare `three`
    // imports come back through this hook, keeping one THREE instance.
    return nextResolve(specifier, context);
  }
  return nextResolve(specifier, context);
}
