import * as THREE from 'three';

/** Decode the same authored color image when the scene has no document image element. */
export async function loadPictureImageTexture(url, signal, {
  colorSpace = THREE.SRGBColorSpace,
  colorSpaceConversion = 'default',
} = {}) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Picture texture could not load (${response.status})`);
  const bitmap = await createImageBitmap(await response.blob(), {
    imageOrientation: 'flipY', premultiplyAlpha: 'none',
    colorSpaceConversion,
  });
  if (signal?.aborted) {
    bitmap.close();
    signal.throwIfAborted();
  }
  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = colorSpace;
  texture.flipY = false;
  texture.addEventListener('dispose', function closeBitmap() {
    bitmap.close();
    texture.removeEventListener('dispose', closeBitmap);
  });
  texture.needsUpdate = true;
  return texture;
}
