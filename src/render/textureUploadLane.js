// TEXTURE-LATE-1: start a decoded asset's map uploads the moment the asset exists.
//
// The owner's report (2026-11-30 ~20:15): an object drawn as "a sort of reflective gold" and
// then the textures blip onto it. The draw-ready guard stops that by refusing a draw whose
// material maps are not on the GPU — but a refusal that waits for its own upload is a stall,
// and an authored body held back at admission never gets drawn at all, so the refusal can
// never trigger its upload. The fix is order of work, the same one a shipped streamer uses:
// the maps of a decoded asset are queued for upload immediately, a few per frame, so the body's
// admission check only has to confirm what is already there.
//
// This module is the seam between the loaders (`assetLoader.js` knows when a blueprint exists)
// and the residency manager (which owns the time-sliced upload lane and its telemetry).
import { collectMaterialTextures, textureReadinessFault } from './residencyManager.js';

function pushMaterials(source, materials) {
  if (!source) return;
  if (Array.isArray(source.primitives)) {
    for (let i = 0; i < source.primitives.length; i++) {
      const material = source.primitives[i] && source.primitives[i].material;
      if (material) materials.push(material);
    }
    return;
  }
  if (source.isMaterial === true) {
    materials.push(source);
    return;
  }
  if (source.isObject3D === true || typeof source.traverse === 'function') {
    source.traverse((node) => {
      const material = node && node.material;
      if (!material) return;
      if (Array.isArray(material)) materials.push(...material);
      else materials.push(material);
    });
  }
}

/**
 * Every texture one blueprint / authored root / material samples, once each.
 * Blueprints (`{ primitives: [{ material }] }`) are the decoded-asset shape the loaders hand
 * back; an Object3D is accepted so a built root can be pre-warmed the same way.
 */
export function collectSourceTextures(source) {
  const materials = [];
  pushMaterials(source, materials);
  const textures = [];
  const seen = new Set();
  for (let i = 0; i < materials.length; i++) {
    const material = materials[i];
    const slots = collectMaterialTextures(material, []);
    for (let s = 0; s < slots.length; s++) {
      const texture = slots[s];
      if (!texture || seen.has(texture)) continue;
      seen.add(texture);
      textures.push(texture);
    }
  }
  return textures;
}

/**
 * Textures of this source whose pixels exist but which this renderer has not uploaded yet —
 * exactly the maps that would make a first draw show the raw material factor. A map still
 * decoding is not queued here: the loaders resolve only after the pixels exist, and a genuinely
 * late one reaches the on-demand lane through the draw guard.
 *
 * 'transcoding' is included: a canonical texture-bank handle released its CPU mipmaps after
 * another context uploaded it, and the residency pass refills them from the package manifest
 * before this renderer's first draw. Leaving those to the draw guard meant the guard refused
 * for its whole deadline and then failed open — 206 bodies in one reference capture.
 */
export function collectTexturesAwaitingUpload(renderer, source) {
  const textures = collectSourceTextures(source);
  const pending = [];
  for (let i = 0; i < textures.length; i++) {
    const texture = textures[i];
    const reason = textureReadinessFault(texture, renderer);
    if (reason !== 'not-uploaded' && reason !== 'transcoding') continue;
    pending.push(texture);
  }
  return pending;
}

/**
 * Queue this decoded asset's maps on the renderer's proactive upload lane.
 * Returns how many maps were newly queued. A renderer without the residency manager (a bare
 * test renderer, or a load before the render owner exists) is a no-op: the draw guard still
 * owns the on-demand path.
 */
export function preuploadAuthoredTextures(renderer, source) {
  const manager = renderer && renderer.__sfResidencyManager;
  if (!manager || typeof manager.preuploadTextures !== 'function') return 0;
  // 'report' is the probe's before capture: the census that produced the owner's gold flash,
  // with the whole lane that now prevents it switched off (no refusal, no upload request, no
  // pre-warm), so the two captures differ only by this packet's fix.
  if (renderer.__sfTextureAdmission === 'report') return 0;
  const pending = collectTexturesAwaitingUpload(renderer, source);
  if (!pending.length) return 0;
  return manager.preuploadTextures(pending) | 0;
}
