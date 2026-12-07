import * as THREE from 'three';

export const FOUNDRY_EVENT_WIDTH = 96;
export const FOUNDRY_EVENT_HEIGHT = 78;
export const FOUNDRY_EVENT_TEXEL_WU = 8;
export const FOUNDRY_EVENT_SPAN_X = FOUNDRY_EVENT_WIDTH * FOUNDRY_EVENT_TEXEL_WU;
export const FOUNDRY_EVENT_SPAN_Z = FOUNDRY_EVENT_HEIGHT * FOUNDRY_EVENT_TEXEL_WU;
export const FOUNDRY_EVENT_CAP = 48;
const HALF_MAX = 65504;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const channel = (hex, shift) => ((hex >> shift) & 255) / 255;

export function foundryGroundEventSpec(kind, severity, { distance = 100, intensityScale = 1, groundSize = null } = {}) {
  const eventKind = typeof kind === 'string' ? kind.toLowerCase() : '';
  const eventSeverity = typeof severity === 'string' ? severity.toLowerCase() : '';
  let spec = null;
  let radius = clamp(distance * 0.5, 16, 110);
  if (eventKind === 'explosion') {
    const smallKill = groundSize === 'small-kill';
    const large = groundSize === 'large-kill'
      || (!smallKill && (eventSeverity.includes('capital') || distance >= 180));
    spec = {
      colorHex: 0xffd2a0,
      intensity: large ? 1.6 : 1.2,
      ttl: large ? 0.26 : 0.16,
    };
    if (smallKill) radius = 55;
    if (groundSize === 'large-kill') radius = 110;
  } else if (eventKind === 'impact') {
    spec = { colorHex: 0xffd2a0, intensity: 1.2, ttl: 0.16 };
  } else if (eventKind === 'collision' && eventSeverity === 'crush') {
    spec = { colorHex: 0xffb070, intensity: 1.4, ttl: 0.2 };
    radius = 80;
  }
  if (!spec) return null;
  return {
    ...spec,
    radius,
    intensity: spec.intensity * clamp(intensityScale, 0, 1),
  };
}

/** Camera-local splat field for violent Foundry events. RGB is intensity-weighted linear HDR colour, stored half float so nothing clips. */
export function createFoundryEventLight() {
  const width = FOUNDRY_EVENT_WIDTH;
  const height = FOUNDRY_EVENT_HEIGHT;
  const texel = FOUNDRY_EVENT_TEXEL_WU;
  const data = new Uint16Array(width * height * 4);
  const accum = new Float32Array(width * height * 3);
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.name = 'Foundry event light splats';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  const rect = new THREE.Vector4(0, 0, 1 / FOUNDRY_EVENT_SPAN_X, 1 / FOUNDRY_EVENT_SPAN_Z);
  const seen = new WeakMap();
  const frameSplats = [];
  const point = new THREE.Vector3();
  let lit = false;
  let centerX = NaN;
  let centerZ = NaN;

  function hallPoint(matrix, x, z) {
    point.set(x, 0, z);
    if (matrix) point.applyMatrix4(matrix);
    return point;
  }

  function update(dt, registry, camera, worldToHall) {
    frameSplats.length = 0;
    const sources = registry?.sources;
    if (sources) {
      for (let i = 0; i < sources.length; i++) {
        const source = sources[i];
        const spec = source?.ground;
        if (!spec || source.priority < 3 || source.intensity <= 0) continue;
        let splat = seen.get(spec);
        if (!splat) {
          splat = {
            x: 0, z: 0, age: 0,
            ttl: Math.max(0.02, spec.ttl),
            radius: clamp(spec.radius, 16, 110),
            intensity: Math.max(0, spec.intensity),
            r: channel(spec.colorHex, 16),
            g: channel(spec.colorHex, 8),
            b: channel(spec.colorHex, 0),
          };
          seen.set(spec, splat);
        }
        splat.age += Math.max(0, dt || 0);
        // An expired splat stays in `seen` while its light slot still carries the spec; deleting it here
        // would restart the splat at age 0 next frame and strobe the deck until the slot retires.
        if (splat.age >= splat.ttl) continue;
        const at = hallPoint(worldToHall, source.position.x, source.position.z);
        splat.x = at.x;
        splat.z = at.z;
        frameSplats.push(splat);
      }
    }
    if (frameSplats.length > FOUNDRY_EVENT_CAP) {
      frameSplats.sort((a, b) => b.intensity * (1 - b.age / b.ttl) - a.intensity * (1 - a.age / a.ttl));
      frameSplats.length = FOUNDRY_EVENT_CAP;
    }

    if (frameSplats.length === 0) {
      if (!lit) return { active: 0, uploaded: false, centerX, centerZ };
      data.fill(0);
      texture.needsUpdate = true;
      lit = false;
      return { active: 0, uploaded: true, centerX, centerZ };
    }

    const cameraAt = camera?.position
      ? hallPoint(worldToHall, camera.position.x, camera.position.z)
      : hallPoint(worldToHall, frameSplats[0].x, frameSplats[0].z);
    const nextCenterX = Math.round(cameraAt.x / texel) * texel;
    const nextCenterZ = Math.round(cameraAt.z / texel) * texel;
    if (nextCenterX !== centerX || nextCenterZ !== centerZ) {
      centerX = nextCenterX;
      centerZ = nextCenterZ;
    }
    const minX = centerX - FOUNDRY_EVENT_SPAN_X * 0.5;
    const minZ = centerZ - FOUNDRY_EVENT_SPAN_Z * 0.5;
    rect.set(minX, minZ, 1 / FOUNDRY_EVENT_SPAN_X, 1 / FOUNDRY_EVENT_SPAN_Z);

    accum.fill(0);
    for (const splat of frameSplats) {
      const fade = Math.max(0, 1 - splat.age / splat.ttl);
      const strength = splat.intensity * fade;
      if (strength <= 0) continue;
      const cx = (splat.x - minX) / texel;
      const cy = (splat.z - minZ) / texel;
      const radiusPx = Math.max(1, splat.radius / texel);
      const x0 = Math.max(0, Math.floor(cx - radiusPx));
      const x1 = Math.min(width - 1, Math.ceil(cx + radiusPx));
      const y0 = Math.max(0, Math.floor(cy - radiusPx));
      const y1 = Math.min(height - 1, Math.ceil(cy + radiusPx));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x - cx) / radiusPx;
          const dy = (y - cy) / radiusPx;
          const q = dx * dx + dy * dy;
          if (q >= 1) continue;
          const falloff = (1 - q) * (1 - q);
          const offset = (y * width + x) * 3;
          accum[offset] += splat.r * strength * falloff;
          accum[offset + 1] += splat.g * strength * falloff;
          accum[offset + 2] += splat.b * strength * falloff;
        }
      }
    }
    const one = THREE.DataUtils.toHalfFloat(1);
    for (let i = 0, j = 0; i < accum.length; i += 3, j += 4) {
      data[j] = THREE.DataUtils.toHalfFloat(clamp(accum[i], 0, HALF_MAX));
      data[j + 1] = THREE.DataUtils.toHalfFloat(clamp(accum[i + 1], 0, HALF_MAX));
      data[j + 2] = THREE.DataUtils.toHalfFloat(clamp(accum[i + 2], 0, HALF_MAX));
      data[j + 3] = one;
    }
    texture.needsUpdate = true;
    lit = true;
    return { active: frameSplats.length, uploaded: true, centerX, centerZ };
  }

  return {
    texture,
    rect,
    update,
    get activeCount() { return lit ? frameSplats.length : 0; },
    dispose() { texture.dispose(); },
  };
}
