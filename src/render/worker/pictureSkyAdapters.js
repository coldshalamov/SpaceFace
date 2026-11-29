import { Texture } from 'three';
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';
import { loadPictureImageTexture } from './pictureImageTexture.js';

export function createPictureSkyAdapters(signal) {
  return {
    createCanvas: (width, height) => new OffscreenCanvas(width, height),
    textureLoader: {
      load(url, onLoad, _onProgress, onError) {
        // The sky builds atlas views synchronously. Keep the original Source object so
        // those views see the pixels arriving on it once the bitmap is decoded.
        const texture = new Texture();
        texture.flipY = false;
        const request = new AbortController();
        const decodeSignal = request.signal;
        const abort = () => request.abort();
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
        let imageTexture;
        function release() {
          texture.removeEventListener('dispose', release);
          request.abort();
          imageTexture?.dispose();
        }
        texture.addEventListener('dispose', release);
        const imageUrl = /^\/?assets\//.test(url) ? runtimeAssetUrl(url.replace(/^\//, ''), import.meta.url) : url;
        loadPictureImageTexture(imageUrl, decodeSignal).then(decoded => {
          if (decodeSignal.aborted) {
            decoded.dispose();
            return;
          }
          imageTexture = decoded;
          texture.image = decoded.image;
          texture.needsUpdate = true;
          onLoad?.(texture);
        }, error => {
          if (!decodeSignal.aborted) onError?.(error);
        }).finally(() => signal.removeEventListener('abort', abort));
        return texture;
      },
    },
  };
}
