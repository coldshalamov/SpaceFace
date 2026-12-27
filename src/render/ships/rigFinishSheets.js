import * as THREE from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

// Four unmodified RGBA planes: paint, normal, packed AO/roughness/metal,
// then lamps. No image colour conversion or alpha premultiplication.
// Regenerate with node scripts/bake-rig-finishes.mjs after repainting.
const finishes = new Map([
  ['ship_kestrel', { width: 256, rig: 'Hitch', names: ['Paint', 'Relief', 'Steel', 'Lights'] }],
  ['ship_mule', { width: 512, rig: 'Mule', names: ['Wear', 'Relief', 'Steel', 'Lenses'] }],
  ['ship_hawser', { width: 512, rig: 'Hawser', names: ['Scallops', 'Braids', 'Heat', 'Lenses'] }],
  ['ship_ironback', { width: 512, rig: 'Ironback', names: ['Scars', 'Beads', 'Temper', 'Heat'] }],
  ['ship_drifter', { width: 256, rig: 'Drifter', names: ['Enamel', 'Weld', 'Steel', 'Brake'] }],
]);
const HEIGHT = 256;
const FETCH_LIMIT_MS = 600;

export function rigFinishPath(id) {
  return `assets/textures/rig-finishes/${finishes.get(id).rig.toLowerCase()}-v1.bin`;
}

function makeSheet(spec, planes) {
  const [map, normal, orm, lamps] = planes.map((pixels, index) => {
    const texture = new THREE.DataTexture(pixels, spec.width, HEIGHT);
    texture.name = spec.rig + '_' + spec.names[index];
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    if (index === 0 || index === 3) texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  });
  return { map, normal, orm, lamps };
}

// These are shared like the original generated sheets. One hull leaving
// admission must not cancel a request another instance is waiting for.
async function loadSheet(id, spec) {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), FETCH_LIMIT_MS);
  try {
    const response = await fetch(runtimeAssetUrl(rigFinishPath(id), import.meta.url), { signal: controller.signal });
    if (!response.ok || !response.body) return;
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    const stride = spec.width * HEIGHT * 4;
    if (data.length !== 4 * stride || spec.sheet || controller.signal.aborted) return;
    spec.sheet = makeSheet(spec, spec.names.map((_, i) => data.subarray(i * stride, (i + 1) * stride)));
  } finally {
    clearTimeout(deadline);
  }
}

// Match finalizeBoundShipSteps. Only the Mule carries its rig on NPCs too.
export function prepareRigFinish(entity) {
  const id = entity?.data?.defId;
  const spec = finishes.get(id);
  if (!spec || spec.sheet || (entity.type && entity.type !== 'ship')
      || (id !== 'ship_mule' && !(entity.isPlayer || entity.data.showFittedGuns))
      || typeof document === 'undefined' || typeof DecompressionStream !== 'function'
      || typeof fetch !== 'function' || typeof AbortController !== 'function') return null;
  // A missing page or a platform without streamed fetch keeps the local recipe.
  return spec.request ??= loadSheet(id, spec).catch(() => null);
}

export function rigFinishSheet(id, paint) {
  const spec = finishes.get(id);
  return spec.sheet ??= makeSheet(spec, paint());
}
