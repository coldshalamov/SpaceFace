// Menu scenes (title attract, station berth, killcam) obey the Render resolution like the world does.
//
// The drawing buffer is the display. A stage scene draws into the lower-left (content) rect of the
// canvas exactly as before (same programs, tone mapping and sRGB output as a full-canvas draw), the
// rect is copied into a framebuffer texture, and one FidelityFX CAS pass reconstructs it over the
// whole canvas, the same upscaler bloom uses for the world. Below the 4x CAS limit or at native
// resolution the caller draws straight into the canvas.
import * as THREE from 'three';
import { createCasMaterial, casSupportsScaling, drawCas } from './cas.js';
import { FullscreenPass } from './post/fullscreenPass.js';

const _buffer = new THREE.Vector2();
const _size = new THREE.Vector2();
const _viewport = new THREE.Vector4();
const _origin = new THREE.Vector2(0, 0);
const upscalers = new WeakMap();

function createUpscaler() {
  const material = createCasMaterial();
  return { material, pass: new FullscreenPass(material), frame: null };
}

/** The stage's content size inside the buffer, or null when it should draw straight into the canvas. */
export function stageContentRect(renderer, scale) {
  if (!(scale > 0 && scale < 0.999)) return null;
  renderer.getDrawingBufferSize(_buffer);
  const width = Math.max(1, Math.round(_buffer.x * scale));
  const height = Math.max(1, Math.round(_buffer.y * scale));
  return casSupportsScaling(width, height, _buffer.x, _buffer.y) ? { width, height } : null;
}

/** Draws `scene` at `rect` size and CAS-reconstructs it to the whole canvas. Caller owns clear/shadow state. */
export function drawStageUpscaled(renderer, scene, camera, rect) {
  let up = upscalers.get(renderer);
  if (!up) { up = createUpscaler(); upscalers.set(renderer, up); }
  if (!up.frame || up.frame.image.width !== rect.width || up.frame.image.height !== rect.height) {
    up.frame?.dispose();
    up.frame = new THREE.FramebufferTexture(rect.width, rect.height);
    // The canvas is alpha:false (an RGB back buffer): copying it into the RGBA8 default is an illegal
    // copyTexSubImage2D (INVALID_OPERATION, texture stays zero, CAS paints black). Match the buffer.
    up.frame.format = THREE.RGBFormat;
    up.frame.internalFormat = 'RGB8';
    up.frame.minFilter = THREE.NearestFilter;
    up.frame.magFilter = THREE.NearestFilter;
  }
  renderer.getSize(_size);
  renderer.getViewport(_viewport);
  const previousViewport = _viewport.clone();
  const ratio = renderer.getPixelRatio() || 1;
  renderer.setRenderTarget(null);
  try {
    renderer.setViewport(0, 0, rect.width / ratio, rect.height / ratio);
    renderer.render(scene, camera);
    renderer.copyFramebufferToTexture(up.frame, _origin);
    renderer.setViewport(0, 0, _size.x, _size.y);
    renderer.getDrawingBufferSize(_buffer);
    return drawCas(renderer, up.pass, up.material, up.frame, rect.width, rect.height, _buffer.x, _buffer.y, null);
  } finally {
    renderer.setViewport(previousViewport);
  }
}
