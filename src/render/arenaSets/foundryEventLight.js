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
  } else if (eventKind === 'muzzle') {
    // A gun's flash: short and small, lighting the deck and nearby walls for a few frames.
    spec = { colorHex: 0xffe8c8, intensity: 0.35, ttl: 0.12 };
    radius = clamp(distance * 0.4, 16, 56);
  } else if (eventKind === 'player_key') {
    spec = { colorHex: 0xffd9a0, intensity: 0.5, ttl: Infinity };
    radius = 44;
  } else if (eventKind === 'slag') {
    // Slag landing: a hot orange splash that lingers a little.
    spec = { colorHex: 0xff7a2a, intensity: 0.9, ttl: 0.4 };
    radius = clamp(distance * 0.5, 24, 70);
  } else if (eventKind === 'slagspit') {
    // A furnace mouth spitting a gob of slag across the deck: orange, half a second.
    spec = { colorHex: 0xff7a2a, intensity: 0.7, ttl: 0.5 };
    radius = clamp(distance * 0.5, 30, 80);
  } else if (eventKind === 'machine_warning') {
    // A machine about to cycle: an amber work-light pooled over its footprint. `distance` is the footprint's
    // reach; the pool lasts the machine's warning phase (the set feeds its level, ttl is only the cap).
    spec = { colorHex: 0xffa13b, intensity: 1.1, ttl: Infinity };
    radius = clamp(distance, 40, 110);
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

/** Camera-local splat field for moving and transient Foundry lights. RGB is intensity-weighted linear HDR colour, stored half float. */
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
  let occupancy = null;
  // Furnace mouths and the hearth: hall-space sources that never age out. Their strength follows one live gain.
  let sustained = [];
  let sustainedGain = 1;
  // Machine work-lights: one pooled glow per machine, level 0..1 set by the set each frame from the machine's clock.
  let warnings = [];
  // One-shot hall-space pulses (a furnace spitting slag): they age out like any event splat.
  const pulses = [];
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
        // Any source that carries a ground spec is worth a splat: the light pool already decided what to seat.
        if (!spec || source.intensity <= 0) continue;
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
    for (let i = pulses.length - 1; i >= 0; i--) {
      const pulse = pulses[i];
      pulse.age += Math.max(0, dt || 0);
      if (pulse.age >= pulse.ttl) { pulses.splice(i, 1); continue; }
      frameSplats.push(pulse);
    }
    const camAtForWindow = camera?.position && (sustained.length > 0 || warnings.length > 0)
      ? hallPoint(worldToHall, camera.position.x, camera.position.z) : null;
    const camAt = camAtForWindow;
    if (sustained.length > 0) {
      for (const fixed of sustained) {
        // Only the window around the camera is drawn, so far furnaces spend nothing.
        if (camAt && (Math.abs(fixed.x - camAt.x) > FOUNDRY_EVENT_SPAN_X * 0.5 + fixed.radius
          || Math.abs(fixed.z - camAt.z) > FOUNDRY_EVENT_SPAN_Z * 0.5 + fixed.radius)) continue;
        fixed.intensity = fixed.base * (fixed.steady ? 1 : sustainedGain);
        frameSplats.push(fixed);
      }
    }
    for (const glow of warnings) {
      if (glow.level <= 0) continue;
      if (camAtForWindow && (Math.abs(glow.x - camAtForWindow.x) > FOUNDRY_EVENT_SPAN_X * 0.5 + glow.radius
        || Math.abs(glow.z - camAtForWindow.z) > FOUNDRY_EVENT_SPAN_Z * 0.5 + glow.radius)) continue;
      glow.intensity = glow.base * glow.level;
      frameSplats.push(glow);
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
      // A pool stops at a wall: a source inside a solid lights nothing, and a texel that is solid or has
      // no clear line from the source (checked over the occupancy grid) receives nothing from it.
      if (occupancy && occupancy.solidAt(splat.x, splat.z)) continue;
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
          if (occupancy && occupancy.segmentBlocked(splat.x, splat.z, minX + x * texel, minZ + y * texel, texel * 0.75)) continue;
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
    /** The wall and machine footprints that stop a pool: any object with `solidAt(x, z)` in hall space. */
    setOccupancy(next) { occupancy = next; },
    /** Persistent hall-space sources: [{ x, z, radius, colorHex, intensity, steady? }]. They never age out; `steady` ones ignore the flare dial (floor work pools). */
    setSustained(list) {
      sustained = list.map(item => ({
        x: item.x, z: item.z, age: 0, ttl: Infinity, steady: item.steady === true,
        radius: clamp(item.radius, 16, 110), base: Math.max(0, item.intensity), intensity: Math.max(0, item.intensity),
        r: channel(item.colorHex, 16), g: channel(item.colorHex, 8), b: channel(item.colorHex, 0),
      }));
    },
    /** A one-shot hall-space splat from a deck event spec: `pulse(x, z, foundryGroundEventSpec('slagSpit', ...))`. */
    pulse(x, z, spec) {
      if (!spec || pulses.length >= 12) return;
      pulses.push({
        x, z, age: 0, ttl: Math.max(0.02, spec.ttl), radius: clamp(spec.radius, 16, 110), intensity: Math.max(0, spec.intensity),
        r: channel(spec.colorHex, 16), g: channel(spec.colorHex, 8), b: channel(spec.colorHex, 0),
      });
    },
    /** Machine warning lights: [{ x, z, reach }] in hall space; they stay dark until `setMachineWarning` raises them. */
    setMachineWarnings(list) {
      warnings = list.map(item => {
        const spec = foundryGroundEventSpec('machine_warning', '', { distance: item.reach });
        return {
          x: item.x, z: item.z, age: 0, ttl: Infinity, level: 0, radius: spec.radius, base: spec.intensity, intensity: 0,
          r: channel(spec.colorHex, 16), g: channel(spec.colorHex, 8), b: channel(spec.colorHex, 0),
        };
      });
    },
    /** Raise or drop one machine's work-light (0 = dark, 1 = full amber). */
    setMachineWarning(index, level) { if (warnings[index]) warnings[index].level = clamp(level, 0, 1); },
    /** The live flare: the set feeds its dial (flicker and hearth swell) here once per frame. */
    setSustainedGain(gain) { sustainedGain = Math.max(0, gain); },
    get activeCount() { return lit ? frameSplats.length : 0; },
    dispose() { texture.dispose(); },
  };
}
