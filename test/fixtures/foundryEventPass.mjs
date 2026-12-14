import assert from 'node:assert/strict';
import { createFoundryEventLight, FOUNDRY_EVENT_TEXEL_WU } from '../../src/render/arenaSets/foundryEventLight.js';

// Read the actual quad submission. Headless tests sample its inputs at a
// requested hall coordinate without requiring a GPU or a texture readback.
export function eventPass() {
  let target = null, uniforms;
  const renderer = {
    autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget(next) { target = next; },
    renderQuadPass(quad) {
      assert.equal(target.texture, field.texture);
      assert.equal(target.depthBuffer, false);
      uniforms = quad.material.uniforms;
      assert.equal(uniforms.splats.value.length, Math.max(1, uniforms.count.value) * 8);
    },
  };
  const field = createFoundryEventLight(renderer);
  field.sample = (x, z) => {
    assert.equal(target, null);
    assert.equal(renderer.autoClear, true);
    const { splats, count, grid, solids } = uniforms;
    const lights = splats.value, rgb = [0, 0, 0];
    const blocked = (px, pz) => {
      if (!solids.value) return false;
      const { data, width, height } = solids.value.image;
      const i = Math.floor((px - grid.value.x) * grid.value.z);
      const j = Math.floor((pz - grid.value.y) * grid.value.w);
      return i >= 0 && j >= 0 && i < width && j < height && data[(j * width + i) * 2] > 0;
    };
    for (let i = 0; i < count.value * 8; i += 8) {
      const dx = x - lights[i], dz = z - lights[i + 1];
      const q = (dx * dx + dz * dz) * lights[i + 2] ** 2;
      if (q >= 1) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (FOUNDRY_EVENT_TEXEL_WU * 0.75)));
      let shadow = false;
      for (let k = 1; k <= steps; k++) {
        if (blocked(lights[i] + dx * k / steps, lights[i + 1] + dz * k / steps)) { shadow = true; break; }
      }
      if (!shadow) for (let c = 0; c < 3; c++) rgb[c] += lights[i + 4 + c] * (1 - q) ** 2;
    }
    return rgb;
  };
  return field;
}
