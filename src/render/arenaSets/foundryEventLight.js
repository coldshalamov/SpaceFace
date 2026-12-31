import * as THREE from 'three';
import { drawFullscreen, fullscreenTriangle } from '../post/fullscreenPass.js';
import { clampNumber } from '../../core/math.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../../data/foundryHall.js';

export const FOUNDRY_EVENT_WIDTH = 96;
export const FOUNDRY_EVENT_HEIGHT = 78;
export const FOUNDRY_EVENT_TEXEL_WU = 8;
export const FOUNDRY_EVENT_SPAN_X = FOUNDRY_EVENT_WIDTH * FOUNDRY_EVENT_TEXEL_WU;
export const FOUNDRY_EVENT_SPAN_Z = FOUNDRY_EVENT_HEIGHT * FOUNDRY_EVENT_TEXEL_WU;
export const FOUNDRY_EVENT_CAP = 48;

const channel = (hex, shift) => ((hex >> shift) & 255) / 255;

export function foundryGroundEventSpec(kind, severity, { distance = 100, intensityScale = 1, groundSize = null } = {}) {
  const eventKind = typeof kind === 'string' ? kind.toLowerCase() : '';
  const eventSeverity = typeof severity === 'string' ? severity.toLowerCase() : '';
  let spec = null;
  let radius = clampNumber(distance * 0.5, 16, 110);
  if (eventKind === 'explosion') {
    const smallKill = groundSize === 'small-kill';
    const large = groundSize === 'large-kill'
      || (!smallKill && (eventSeverity.includes('capital') || distance >= 180));
    spec = {
      colorHex: eventSeverity === 'burst' ? 0xff8832 : 0xffd2a0,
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
    radius = clampNumber(distance * 0.4, 16, 56);
  } else if (eventKind === 'pilot_feed') {
    // Spill from the two cold battery rails. A tight pool on the steel
    // keeps the pilot separate from the stationary amber heat fixtures.
    spec = { colorHex: 0x30bfff, intensity: 1.65, ttl: Infinity, emitterY: 1.35 };
    radius = 38;
  } else if (eventKind === 'player_key') {
    spec = { colorHex: 0xffd9a0, intensity: 0.5, ttl: Infinity };
    radius = 44;
  } else if (eventKind === 'slag') {
    // Slag landing: a hot orange splash that lingers a little.
    spec = { colorHex: 0xff7a2a, intensity: 0.9, ttl: 0.4 };
    radius = clampNumber(distance * 0.5, 24, 70);
  } else if (eventKind === 'slagspit') {
    // A furnace mouth spitting a gob of slag across the deck: orange, half a second.
    spec = { colorHex: 0xff7a2a, intensity: 0.7, ttl: 0.5 };
    radius = clampNumber(distance * 0.5, 30, 80);
  } else if (eventKind === 'machine_warning') {
    // A machine about to cycle: an amber work-light pooled over its footprint. `distance` is the footprint's
    // reach; the pool lasts the machine's warning phase (the set feeds its level, ttl is only the cap).
    spec = { colorHex: 0xffa13b, intensity: 1.1, ttl: Infinity };
    radius = clampNumber(distance, 40, 110);
  } else if (eventKind === 'collision' && eventSeverity === 'crush') {
    spec = { colorHex: 0xffb070, intensity: 1.4, ttl: 0.2 };
    radius = 80;
  } else if (eventKind === 'haul_weld') {
    // A wreck slamming onto the haul: white, and gone in four frames.
    spec = { colorHex: 0xffffff, intensity: 0.9, ttl: 0.06 };
    radius = 44;
  } else if (eventKind === 'tether' && eventSeverity === 'release') {
    // Only the cut illuminates a bay. Maintaining a swing is quiet.
    spec = { colorHex: 0x259fff, intensity: 1.95, ttl: 0.31 };
    radius = clampNumber(distance * 0.53, 26, 105);
  } else if (eventKind === 'haul_burst') {
    // The thrown haul going off: blue-white over the deck and every hull near it.
    spec = { colorHex: 0x9fd2ff, intensity: 1.8, ttl: 0.35 };
    radius = 110;
  }
  if (!spec) return null;
  return {
    ...spec,
    radius,
    intensity: spec.intensity * clampNumber(intensityScale, 0, 1),
  };
}

// Rasterize the small camera window once. Deck, walls and hulls keep sampling
// the same linearly filtered RGBA16F map. The rect names the outside
// corner, so the centre of texel zero is half a texel inside it.
const eventFragment = /* glsl */`
  uniform vec4 splats[${FOUNDRY_EVENT_CAP * 2}];
  uniform int count;
  uniform vec4 rect, grid;
  uniform sampler2D solids;

  bool blocked(vec2 p) {
    ivec2 cell = ivec2(floor((p - grid.xy) * grid.zw));
    return all(greaterThanEqual(cell, ivec2(0))) && all(lessThan(cell, textureSize(solids, 0)))
      && texelFetch(solids, cell, 0).r > 0.5;
  }

  void main() {
    const float texel = ${FOUNDRY_EVENT_TEXEL_WU.toFixed(1)};
    vec2 at = rect.xy + gl_FragCoord.xy * texel;
    vec3 light = vec3(0.0);
    for (int i = 0; i < count; ++i) {
      vec4 pool = splats[2*i];
      vec2 delta = at - pool.xy;
      vec2 d = delta * pool.z;
      float q = dot(d, d);
      if (q >= 1.0) continue;
      // Same 3/4-texel march as segmentBlocked, including the end cell.
      int steps = max(1, int(ceil(length(delta) / (texel * 0.75))));
      bool shadow = false;
      if (grid.z > 0.0) {
        for (int k = 1; k <= steps; ++k) {
          if (blocked(pool.xy + delta * (float(k) / float(steps)))) { shadow = true; break; }
        }
      }
      if (!shadow) light += splats[2*i+1].rgb * ((1.0 - q) * (1.0 - q));
    }
    gl_FragColor = vec4(min(light, vec3(65504.0)), 1.0);
  }
`;

export function createFoundryEventLight(renderer) {
  const width = FOUNDRY_EVENT_WIDTH;
  const height = FOUNDRY_EVENT_HEIGHT;
  const texel = FOUNDRY_EVENT_TEXEL_WU;
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  const texture = target.texture;
  texture.name = 'Foundry event light splats';
  const rect = new THREE.Vector4(0, 0, 1 / FOUNDRY_EVENT_SPAN_X, 1 / FOUNDRY_EVENT_SPAN_Z);
  const splats = new Float32Array(FOUNDRY_EVENT_CAP * 8);
  const spans = Array.from({ length: FOUNDRY_EVENT_CAP + 1 }, (_, n) => splats.subarray(0, Math.max(1, n) * 8));
  const uniforms = {
    splats: { value: spans[0] }, count: { value: 0 }, rect: { value: rect },
    solids: { value: null }, grid: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  const quad = new THREE.Mesh(fullscreenTriangle(false), new THREE.ShaderMaterial({
    name: 'Foundry event light', uniforms, depthTest: false, depthWrite: false,
    blending: THREE.NoBlending, toneMapped: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: eventFragment,
  }));
  quad.frustumCulled = false;
  const passCamera = new THREE.Camera();
  quad.matrixWorldAutoUpdate = passCamera.matrixWorldAutoUpdate = false;

  function draw(n) {
    uniforms.count.value = n;
    uniforms.splats.value = spans[n];
    if (!renderer?.setRenderTarget) return;
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace?.() ?? 0;
    const level = renderer.getActiveMipmapLevel?.() ?? 0;
    try {
      renderer.setRenderTarget(target);
      drawFullscreen(renderer, quad, passCamera);
    } finally {
      renderer.setRenderTarget(previous, face, level);
    }
  }
  const seen = new WeakMap();
  const frameSplats = [];
  const point = new THREE.Vector3();
  let lit = false;
  // Active sources can still be alive behind steel or outside the camera.
  // Clear the target once when the last drawable pool disappears.
  function present(count) {
    const active = Math.min(frameSplats.length, FOUNDRY_EVENT_CAP);
    const uploaded = count > 0 || lit;
    if (uploaded) draw(count);
    lit = count > 0;
    return { active, uploaded, centerX, centerZ };
  }
  let occupancy = null;
  // Furnace mouths and the hearth: hall-space sources that never age out. Their strength follows one live gain.
  let sustained = [];
  let sustainedGain = 1;
  // Machine work-lights: one pooled glow per machine, level 0..1 set by the set each frame from the machine's clock.
  let warnings = [];
  // Pools the set places and raises itself, as wide as it asks for: a wall going up, a train's lamp in a doorway.
  const driven = [];
  // One-shot hall-space pulses (a furnace spitting slag): they age out like any event splat.
  const pulses = [];
  // The pooled point is the hot throat. Project just the downstream gas
  // onto the existing small light field. Keep separate pools behind the
  // twin drives, even if a burst takes both of the live point lights.
  const exhaust = Array.from({ length: 3 }, () => ({
    x: 0, z: 0, age: 0, ttl: Infinity, radius: 0, intensity: 0, r: 0, g: 0, b: 0,
  }));
  const axis = new THREE.Vector3(), aim = new THREE.Vector3(), turn = new THREE.Quaternion();
  let centerX = NaN;
  let centerZ = NaN;

  function hallPoint(matrix, x, z) {
    point.set(x, 0, z);
    if (matrix) point.applyMatrix4(matrix);
    return point;
  }

  function reflectJet(source, worldToHall) {
    const jet = source.jet;
    const spine = jet.spine;
    if (!jet.on || !spine?.live || !source.enabled || !source.gain || source.intensity <= 0) return;
    const { centerData, centerCount, jetLength } = spine;
    if (!centerData || centerCount < 2 || !(jetLength > 0 && jet.bells > 0)) return;
    const count = Math.min(jet.bells, exhaust.length);
    // Sample the flown curve, including pitch and bank. The cold end of
    // a long boost trails away without lighting the whole flight path.
    const station = Math.min(0.47, 27 / jetLength) * (centerCount - 1);
    const offset = Math.floor(station);
    const f = station - offset;
    const power = source.intensity * source.gain * Math.min(1, jetLength / 17)
      * (0.44 + 0.34 * spine.boost) / count;
    for (let i = 0; i < count; i++) {
      const k = 4 * (offset + (spine.perBellSpine ? i * centerCount : 0));
      point.fromArray(centerData, k).lerp(aim.fromArray(centerData, k + 4), f);
      if (i && !spine.perBellSpine) {
        // At ignition the ribbon instances share a spine, rotated about
        // the first mouth to match each fitted nozzle's own direction.
        const main = jet.nozzles[0];
        const bell = jet.nozzles[i];
        axis.set(main.aftX, main.aftY, main.aftZ);
        aim.set(bell.aftX, bell.aftY, bell.aftZ);
        point.sub(main).applyQuaternion(turn.setFromUnitVectors(axis, aim)).add(bell);
      }
      if (worldToHall) point.applyMatrix4(worldToHall);
      const height = point.y - FOUNDRY_FLOOR_TOP_Y;
      if (!(height > 0 && height < source.range)) continue;
      const cut = 1 - (height / source.range) ** 4;
      const pool = exhaust[i];
      pool.x = point.x;
      pool.z = point.z;
      pool.radius = Math.min(36, 14 + height * 0.62);
      pool.intensity = power * cut * cut / Math.max(324, height * height);
      pool.r = source.color.r;
      pool.g = source.color.g;
      pool.b = source.color.b;
      frameSplats.push(pool);
    }
  }

  /** Admit the levelled pools near the camera. */
  function raise(glows, camAt) {
    for (const glow of glows) {
      if (!(glow.level > 0)) continue;
      if (camAt && (Math.abs(glow.x - camAt.x) > FOUNDRY_EVENT_SPAN_X * 0.5 + glow.radius
        || Math.abs(glow.z - camAt.z) > FOUNDRY_EVENT_SPAN_Z * 0.5 + glow.radius)) continue;
      glow.intensity = glow.base * glow.level;
      frameSplats.push(glow);
    }
  }

  function update(dt, registry, camera, worldToHall) {
    frameSplats.length = 0;
    const sources = registry?.sources;
    if (sources) {
      let jetSeen = false;
      for (let i = 0; i < sources.length; i++) {
        const source = sources[i];
        if (source?.jet && !jetSeen && source.effectRole === 'player-plume') {
          reflectJet(source, worldToHall);
          jetSeen = true;
        }
        const spec = source?.ground;
        // Any source that carries a ground spec is worth a splat: the light pool already decided what to seat.
        if (!spec || source.intensity <= 0) continue;
        let splat = seen.get(spec);
        if (!splat) {
          splat = {
            x: 0, z: 0, age: 0,
            ttl: Math.max(0.02, spec.ttl),
            radius: clampNumber(spec.radius, 16, 110),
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
        if (spec.emitterY != null) {
          // The feeds are fixed to the ship. Open the pool and lose
          // intensity as it climbs, until even the rim misses the steel.
          const height = (source.position.y ?? spec.emitterY) - FOUNDRY_FLOOR_TOP_Y;
          const range = source.range || Infinity;
          if (!(height > 0 && height < range)) continue;
          const spread = Math.max(.75, height / (spec.emitterY - FOUNDRY_FLOOR_TOP_Y));
          const reach = 1 - THREE.MathUtils.smoothstep(height, range * .65, range);
          splat.radius = Math.min(64, spec.radius * spread);
          splat.intensity = spec.intensity * reach / (spread * spread);
        }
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
    // Cover the plate in view. On arrival the lens is 466 WU behind
    // the pilot, outside the 312 WU half-window. At the chase horizon
    // limit the projection so the near floor stays inside the map.
    let camAt = null;
    if (camera?.position) {
      const eye = camera.position;
      const view = camera.isPerspectiveCamera && camera.matrixWorld?.elements;
      if (view && eye.y > FOUNDRY_FLOOR_TOP_Y) {
        const along = (eye.y - FOUNDRY_FLOOR_TOP_Y) / Math.max(.55, view[9]);
        camAt = hallPoint(worldToHall, eye.x - view[8] * along, eye.z - view[10] * along);
      } else camAt = hallPoint(worldToHall, eye.x, eye.z);
    }
    if (sustained.length > 0) {
      for (const fixed of sustained) {
        // Only the window around the camera is drawn, so far furnaces spend nothing.
        if (camAt && (Math.abs(fixed.x - camAt.x) > FOUNDRY_EVENT_SPAN_X * 0.5 + fixed.radius
          || Math.abs(fixed.z - camAt.z) > FOUNDRY_EVENT_SPAN_Z * 0.5 + fixed.radius)) continue;
        fixed.intensity = fixed.base * sustainedGain;
        frameSplats.push(fixed);
      }
    }
    raise(warnings, camAt);
    raise(driven, camAt);
    if (frameSplats.length === 0) return present(0);
    if (frameSplats.length > FOUNDRY_EVENT_CAP) {
      // Rank the live sources, but spend a slot only after visibility checks.
      frameSplats.sort((a, b) => b.intensity * (1 - b.age / b.ttl) - a.intensity * (1 - a.age / a.ttl));
    }

    // Every splat has already crossed into hall space.
    const cameraAt = camAt || frameSplats[0];
    const nextCenterX = Math.round(cameraAt.x / texel) * texel;
    const nextCenterZ = Math.round(cameraAt.z / texel) * texel;
    if (nextCenterX !== centerX || nextCenterZ !== centerZ) {
      centerX = nextCenterX;
      centerZ = nextCenterZ;
    }
    // Place a sample exactly on each snapped centre. The writer and
    // linear-filtered readers must agree even on an eight-unit grid.
    const minX = centerX - (FOUNDRY_EVENT_SPAN_X + texel) * 0.5;
    const minZ = centerZ - (FOUNDRY_EVENT_SPAN_Z + texel) * 0.5;
    rect.set(minX, minZ, 1 / FOUNDRY_EVENT_SPAN_X, 1 / FOUNDRY_EVENT_SPAN_Z);

    let count = 0;
    for (const splat of frameSplats) {
      const radius = splat.radius;
      if (splat.x + radius <= minX || splat.z + radius <= minZ
          || splat.x - radius >= minX + FOUNDRY_EVENT_SPAN_X
          || splat.z - radius >= minZ + FOUNDRY_EVENT_SPAN_Z) continue;
      const strength = splat.intensity * Math.max(0, 1 - splat.age / splat.ttl);
      if (strength <= 0 || occupancy?.solidAt(splat.x, splat.z)) continue;
      const base = count++ * 8;
      splats[base] = splat.x;
      splats[base + 1] = splat.z;
      splats[base + 2] = 1 / radius;
      splats[base + 4] = splat.r * strength;
      splats[base + 5] = splat.g * strength;
      splats[base + 6] = splat.b * strength;
      if (count === FOUNDRY_EVENT_CAP) break;
    }
    return present(count);
  }

  return {
    texture,
    rect,
    update,
    // Link this pass alongside the hall before its first visible frame.
    warm() { draw(0); lit = false; },
    setOccupancy(next) {
      occupancy = next;
      uniforms.solids.value = next?.texture ?? null;
      if (next) uniforms.grid.value.set(next.minX, next.minZ, 1 / next.cellX, 1 / next.cellZ);
      else uniforms.grid.value.set(0, 0, 0, 0);
    },
    /** Persistent hall-space sources: [{ x, z, radius, colorHex, intensity }]. They never age out. */
    setSustained(list) {
      sustained = list.map(item => ({
        x: item.x, z: item.z, age: 0, ttl: Infinity,
        radius: clampNumber(item.radius, 16, 110), base: Math.max(0, item.intensity), intensity: Math.max(0, item.intensity),
        r: channel(item.colorHex, 16), g: channel(item.colorHex, 8), b: channel(item.colorHex, 0),
      }));
    },
    /** A one-shot hall-space splat from a deck event spec: `pulse(x, z, foundryGroundEventSpec('slagSpit', ...))`. */
    pulse(x, z, spec) {
      if (!spec || pulses.length >= 12) return;
      pulses.push({
        x, z, age: 0, ttl: Math.max(0.02, spec.ttl), radius: clampNumber(spec.radius, 16, 110), intensity: Math.max(0, spec.intensity),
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
    setMachineWarning(index, level) { if (warnings[index]) warnings[index].level = clampNumber(level, 0, 1); },
    /** One pool the caller moves (`x`, `z`) and raises (`level`, 0 to dark it) on the record this returns. */
    addDriven({ x, z, radius, colorHex, intensity }) {
      const glow = { x, z, age: 0, ttl: Infinity, level: 0, radius, base: intensity, intensity: 0,
        r: channel(colorHex, 16), g: channel(colorHex, 8), b: channel(colorHex, 0) };
      driven.push(glow);
      return glow;
    },
    /** The live flare: the set feeds its dial (flicker and hearth swell) here once per frame. */
    setSustainedGain(gain) { sustainedGain = Math.max(0, gain); },
    get activeCount() { return Math.min(frameSplats.length, FOUNDRY_EVENT_CAP); },
    dispose() { target.dispose(); quad.geometry.dispose(); quad.material.dispose(); },
  };
}
