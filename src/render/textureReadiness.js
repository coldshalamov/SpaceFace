// Draw-ready textures: is every map this material samples decoded and on the GPU?
//
// The owner's report (2026-11-30 ~20:15): "some objects being a sort of reflective gold and
// then blip in the textures onto it." A material whose map exists but whose pixels are not
// there yet draws as its raw color factor; on a metal/PBR factor that reads as gold. Nothing
// in the gate measured it, so the residency lane that already gates geometry and programs
// gained the same verdict for maps.
//
// Three's own upload gate is the contract this mirrors (WebGLTextures.setTexture2D /
// uploadTexture):
//   * a compressed texture uploads from its mip chain (image is only a {width,height} stub);
//   * a plain texture needs a source image that is not still decoding;
//   * a texture with version 0 is never uploaded at all;
//   * the GPU copy is proven by the per-renderer properties record: __webglTexture exists and
//     __version matches the texture's version (the same proof startupGpuResidency stamps).
//
// Render-target, depth, video and external textures are excluded: they are not uploads three
// performs through this path, and gating them would hide effects that are already correct.
import { currentResidencyContextGeneration } from './residencyManager.js';

/** Slots three samples through the ordinary PBR/unlit material path. */
export const TEXTURE_DRAW_SLOTS = Object.freeze([
  'map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap',
  'alphaMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap',
  'sheenColorMap', 'sheenRoughnessMap', 'specularMap', 'specularColorMap',
  'specularIntensityMap', 'transmissionMap', 'thicknessMap', 'lightMap', 'displacementMap',
]);

function excluded(texture) {
  // A DataTexture's pixels are typed-array bytes already in memory: there is no image element to
  // decode and no transcode stage, so it can never be the "gold flash" this guard exists for.
  // Dynamic data textures (the player thruster ribbons' path/centre tables) bump their version
  // every update, so a drawn copy can only be proven inside the very draw — the stored
  // `__version` is stale by construction and the guard refused those correct ribbons on every
  // frame of an Adventure capture (2352 refusals) before failing open.
  return texture.isRenderTargetTexture === true || texture.isDepthTexture === true
    || texture.isVideoTexture === true || texture.isExternalTexture === true
    || texture.isFramebufferTexture === true || texture.isDataArrayTexture === true
    || texture.isCompressedArrayTexture === true || texture.isDataTexture === true
    || texture.isData3DTexture === true
    // A canvas texture is drawn by the app (a holo plate, a generated decal) and re-versions
    // whenever its canvas is painted. Its first draw uploads it in the same frame with content
    // the app just produced; gating it would hide a live readout and re-refuse every repaint.
    || texture.isCanvasTexture === true;
}

/**
 * Why this texture cannot be sampled on the next presented draw, or null when it can.
 * 'no-image' / 'decoding' / 'transcoding' are pixels that do not exist yet; 'not-uploaded'
 * means the pixels exist but this renderer has no GPU copy (three would upload them inside
 * the draw — an on-glass upload the gate counts as lateness).
 */
export function textureReadinessFault(texture, renderer) {
  if (!texture || texture.isTexture !== true) return null;
  if (excluded(texture)) return null;
  // A proven GPU copy is the answer before the CPU mirror is consulted: package textures
  // deliberately drop their mipmaps/source.data after upload, and three then binds the live
  // WebGLTexture without reading bytes. Treating that resident state as "transcoding" would
  // refuse every already-drawn hull in the fleet.
  if (texture.version > 0) {
    let record = null;
    try {
      record = renderer && renderer.properties && typeof renderer.properties.get === 'function'
        ? renderer.properties.get(texture) : null;
    } catch (_) { record = null; }
    if (record && record.__webglTexture && record.__version === texture.version) return null;
  }
  if (texture.isCompressedTexture === true) {
    const mipmaps = texture.mipmaps;
    if (!Array.isArray(mipmaps) || mipmaps.length === 0) return 'transcoding';
  } else {
    const image = texture.image;
    if (!image) return 'no-image';
    if (image.complete === false) return 'decoding';
  }
  return 'not-uploaded';
}

/**
 * First unready map on one material, as { slot, texture, reason }, or null when every map the
 * material samples is ready. `map` is checked first so a missing base color is named as such.
 *
 * The slot list is minted once per material version: the engine bumps needsUpdate whenever it
 * changes a map (that is also what its program cache key requires), so the identity of the
 * sampled slots cannot change without a new list.
 */
export function materialTextureFault(material, renderer) {
  const slots = materialTextureRoster(material).firstSlots;
  for (let i = 0; i < slots.length; i++) {
    const entry = slots[i];
    const reason = textureReadinessFault(entry.texture, renderer);
    if (reason) return { slot: entry.slot, texture: entry.texture, reason };
  }
  return null;
}

const slotLists = new WeakMap();
const EMPTY_SLOTS = Object.freeze([]);
const EMPTY_ROSTER = Object.freeze({ slots: EMPTY_SLOTS, firstSlots: EMPTY_SLOTS });

/** The non-null { slot, texture } samples of one material, cached by its version. */
export function materialTextureSlots(material) {
  return materialTextureRoster(material).slots;
}

function materialTextureRoster(material) {
  if (!material || material.isMaterial !== true) return EMPTY_ROSTER;
  const cached = slotLists.get(material);
  if (cached && cached.version === material.version) return cached;
  const slots = [];
  for (let i = 0; i < TEXTURE_DRAW_SLOTS.length; i++) {
    const slot = TEXTURE_DRAW_SLOTS[i];
    const texture = material[slot];
    if (texture && texture.isTexture === true) slots.push({ slot, texture });
  }
  const uniforms = material.uniforms;
  if (uniforms && typeof uniforms === 'object') {
    for (const key in uniforms) {
      const value = uniforms[key] && uniforms[key].value;
      if (value && value.isTexture === true) slots.push({ slot: `uniform:${key}`, texture: value });
    }
  }
  // GPU readiness belongs to the texture. Keep the first slot for diagnostics when a
  // packed ORM texture (or a shader uniform alias) supplies several slots on this material.
  let firstSlots = slots;
  if (slots.length > 1) {
    const seen = new Set();
    const unique = slots.filter(({ texture }) => {
      if (seen.has(texture)) return false;
      seen.add(texture);
      return true;
    });
    if (unique.length !== slots.length) firstSlots = unique;
  }
  const roster = { version: material.version, slots, firstSlots };
  slotLists.set(material, roster);
  return roster;
}

/** Every texture one material samples (slots + uniforms), appended to `out` without duplicates. */
export function collectMaterialTextures(material, out) {
  const slots = materialTextureRoster(material).firstSlots;
  for (let i = 0; i < slots.length; i++) {
    const texture = slots[i].texture;
    if (!out.includes(texture)) out.push(texture);
  }
  return out;
}

/**
 * First unready map anywhere under one scene subtree, as
 * { object, material, slot, texture, reason }, or null when every drawable's maps are ready.
 * Used by the authored commit: the stock look stays on screen until the authored body can be
 * sampled with its real pixels. Walks iteratively like Object3D.traverse (no recursion).
 */
export function rootTextureFault(root, renderer) {
  if (!root) return null;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    const materials = node && node.material
      ? (Array.isArray(node.material) ? node.material : [node.material])
      : null;
    if (materials) {
      for (let i = 0; i < materials.length; i++) {
        const fault = materialTextureFault(materials[i], renderer);
        if (fault) return { object: node, material: materials[i], ...fault };
      }
    }
    const children = node && node.children;
    if (children) for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return null;
}

/**
 * Cache key for a material's ready verdict. A material's maps only change through
 * needsUpdate (version bump) or a new context; either invalidates the proof.
 */
export function textureProofKey(material) {
  return `${material.version | 0}:${currentResidencyContextGeneration()}`;
}
