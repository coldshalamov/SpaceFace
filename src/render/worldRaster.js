// The world raster: the pixel size the 3D scene is drawn at INSIDE the drawing buffer.
//
// The canvas drawing buffer is the display (CSS size x pixel ratio); the scene renders into a smaller
// internal raster (Render resolution 720p / 1080p) and bloom's last pass reconstructs it to the buffer
// with FidelityFX CAS. Anything that sizes screen-space pixels (star points, gas, distortion offsets)
// must read this size, not the drawing buffer, or it grows by display / internal on screen.
// Screen and mouse coordinates are CSS pixels and never come from here.
const sizes = new WeakMap();

export function publishWorldRaster(renderer, width, height) {
  if (!renderer || !(width > 0) || !(height > 0)) return;
  let size = sizes.get(renderer);
  if (!size) { size = { x: 0, y: 0 }; sizes.set(renderer, size); }
  size.x = width;
  size.y = height;
}

/** Writes the world raster into `target` (a Vector2-like); falls back to the drawing buffer before one is published. */
export function readWorldRasterSize(renderer, target) {
  const size = renderer ? sizes.get(renderer) : null;
  if (size) return target.set(size.x, size.y);
  return renderer.getDrawingBufferSize(target);
}
