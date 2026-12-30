import { buildFoundryLightBakeSpec, hashFoundryLightBakeSpec } from './foundryLightBake.js';
import { siteUrl } from '../../core/runtimeAssetUrl.js';

// One light-bake system: the shipped bake (scripts/bake-foundry-light.mjs, gated by its --check and
// test/foundry-light-bake-shipped.test.mjs) is the only source of the hall's light. There is no
// runtime bake, worker or local cache; a missing file is a visible load error, a stale one is used and reported.
export const FOUNDRY_LIGHT_BAKE_URL = siteUrl('/assets/background/foundry-light-bake.bin');
export const FOUNDRY_LIGHT_BAKE_MANIFEST_URL = siteUrl('/assets/background/foundry-light-bake.json');
let inFlight = null;
let cached = null;

function isPackedTexture(bytes, width, height) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0
    && bytes instanceof Uint8Array && bytes.byteLength === width * height * 4
    && bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.byteLength;
}

export function isBakeResult(result, key, spec) {
  if (!result || result.key !== key) return false;
  const { minX, maxX, minZ, maxZ } = spec;
  if (result.minX !== minX || result.maxX !== maxX || result.minZ !== minZ || result.maxZ !== maxZ) return false;
  const texel = spec.texelWu ?? 5;
  const directionTexel = spec.directionTexelWu ?? 20;
  return result.width === Math.ceil((maxX - minX) / texel)
    && result.height === Math.ceil((maxZ - minZ) / texel)
    && result.directionWidth === Math.ceil((maxX - minX) / directionTexel)
    && result.directionHeight === Math.ceil((maxZ - minZ) / directionTexel)
    && isPackedTexture(result.layers, result.width, result.height)
    && isPackedTexture(result.direction, result.directionWidth, result.directionHeight);
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function copyRange(bytes, offset, length) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0
    || offset + length > bytes.byteLength) return null;
  return bytes.slice(offset, offset + length); // own buffer, offset zero: what isPackedTexture asks for
}

/**
 * Turn the shipped manifest and its gzip payload into a bake result, or null when the pair does
 * not describe the current hall. The key is checked before the payload is touched.
 */
export async function decodeShippedFoundryLightBake(manifest, packed, key, spec) {
  if (!manifest || manifest.key !== key || manifest.encoding !== 'gzip') return null;
  const raw = await gunzip(packed);
  const result = {
    key: manifest.key,
    minX: manifest.minX, minZ: manifest.minZ, maxX: manifest.maxX, maxZ: manifest.maxZ,
    width: manifest.width, height: manifest.height,
    layers: copyRange(raw, manifest.layersOffset, manifest.layersBytes),
    directionWidth: manifest.directionWidth, directionHeight: manifest.directionHeight,
    direction: copyRange(raw, manifest.directionOffset, manifest.directionBytes),
    shipped: true,
  };
  return isBakeResult(result, key, spec) ? result : null;
}

async function fetchShippedBake(key, spec) {
  if (typeof fetch !== 'function' || typeof DecompressionStream !== 'function') {
    throw new Error('Foundry light bake cannot load: fetch or gzip decoding is unavailable');
  }
  const manifestResponse = await fetch(FOUNDRY_LIGHT_BAKE_MANIFEST_URL);
  if (!manifestResponse.ok) throw new Error(`Foundry light bake manifest failed to load (${manifestResponse.status})`);
  const manifest = await manifestResponse.json();
  if (manifest?.key !== key) {
    // Pools baked for a slightly different hall still light it like a night shift. Without any bake the deck falls
    // back to the open-space rig: flat tan plate, pale walls, and a white disc under every ship.
    console.error(`Foundry light bake is stale (shipped ${manifest?.key}, hall ${key}); run npm run bake:foundry-light`);
  }
  const response = await fetch(FOUNDRY_LIGHT_BAKE_URL);
  if (!response.ok) throw new Error(`Foundry light bake data failed to load (${response.status})`);
  const bake = await decodeShippedFoundryLightBake(manifest, new Uint8Array(await response.arrayBuffer()), manifest?.key, spec);
  if (!bake) throw new Error('Foundry light bake data does not match its manifest');
  return bake;
}

/**
 * Load the shipped hall bake. Resolves the shipped bake or rejects with a visible
 * error; nothing bakes at runtime. Loads coalesce and a failure allows a retry. Treat retained
 * texture bytes as read-only.
 */
export function loadFoundryLightBake() {
  if (cached) return Promise.resolve(cached);
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const spec = buildFoundryLightBakeSpec();
    return await fetchShippedBake(hashFoundryLightBakeSpec(spec), spec);
  })().then(bake => {
    cached = bake;
    inFlight = null;
    return bake;
  }, error => {
    inFlight = null;
    throw error;
  });
  return inFlight;
}
