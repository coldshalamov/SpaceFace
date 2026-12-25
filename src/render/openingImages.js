import * as THREE from 'three';
import { prepareStartupGpuResidency } from './residencyManager.js';

// Opaque opening maps only. Transfer ownership without drawImage or readback.
// The canvas remains a valid upload source after context loss and Three applies
// its normal flipY when uploading it. No live texture owns a closed ImageBitmap.
async function loadOpeningRaster(url, signal) {
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function'
      && typeof fetch === 'function' && globalThis.location?.protocol !== 'file:') {
    let bitmap;
    try {
      const canvas = new OffscreenCanvas(1, 1);
      const sink = canvas.getContext('bitmaprenderer');
      if (sink?.transferFromImageBitmap) {
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error('Opening image unavailable: ' + url);
        bitmap = await createImageBitmap(await response.blob(), {
          premultiplyAlpha: 'none', colorSpaceConversion: 'none',
        });
        signal?.throwIfAborted();
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        sink.transferFromImageBitmap(bitmap);
        const texture = new THREE.Texture(canvas);
        texture.name = url;
        return texture;
      }
    } catch {
      // Some WebKit versions expose the methods but reject bitmap options.
      signal?.throwIfAborted();
    } finally {
      bitmap?.close?.();
    }
  }
  return new THREE.TextureLoader().loadAsync(url);
}

// Dispatch all independent transcodes together. The same residency owner used
// by opening admission budgets and stamps each upload, so the later scene
// census can reuse its work. Failed packs never publish a partial library.
export async function decodeOpeningImages(renderer, jobs, configure, options = {}) {
  const { signal, loadTexture, loadCompressedTexture } = options;
  const properties = renderer?.properties;
  const gl = renderer?.getContext?.();
  const active = () => !signal?.aborted && renderer?.properties === properties
    && renderer?.getContext?.() === gl && !gl?.isContextLost?.();
  signal?.throwIfAborted();
  const results = await Promise.allSettled(jobs.map(async ({ url }) => {
    if (loadCompressedTexture) {
      try {
        const texture = await loadCompressedTexture(url + '.ktx2');
        if (texture) return texture;
      } catch { /* The raster ships alongside each compressed map. */ }
      signal?.throwIfAborted();
    }
    return loadTexture ? loadTexture(url) : loadOpeningRaster(url, signal);
  }));
  const textures = results.map(result => result.value);
  try {
    signal?.throwIfAborted();
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    globalThis.performance?.mark?.('sf:boot:content-decoded');
    for (let i = 0; i < textures.length; i++) configure(textures[i], jobs[i]);
    await prepareStartupGpuResidency(renderer, [], {
      textures, includeGeometry: false, isActive: active,
      adoptCurrentTextureUploads: !!properties?.get && typeof gl?.isContextLost === 'function',
    });
    signal?.throwIfAborted();
    if (!active()) throw new Error('Opening image context changed');
    return textures;
  } catch (error) {
    for (const texture of new Set(textures)) texture?.dispose?.();
    throw error;
  }
}
