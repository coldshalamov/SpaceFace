// Editable deep-field art and projection contracts. No renderer, simulation or ambient RNG.
// Celestial composition remains in sectorVisualProfiles.js / deepFieldStructureRecipes.js.
export const DEEP_FIELD_VOID_SIZE = 32;
// A single resident painting for four bearings. The front and aft retain
// the original 1672 x 941 framing so overhead play stays undisturbed. The
// side views share a block-aligned bottom strip, one 836 x 304 cell each.
export const HELIOS_ORBIT = Object.freeze({
  width: 1672, height: 1248, originalHeight: 941, frontHeight: 528, sideHeight: 304,
});
export const DEEP_FIELD_FINISHES = Object.freeze({
  core: Object.freeze({ roughness: 0.92, metalness: 0.04, normalStrength: 0.66 }),
  belt: Object.freeze({ roughness: 0.87, metalness: 0.12, normalStrength: 0.82 }),
  fringe: Object.freeze({ roughness: 0.97, metalness: 0.025, normalStrength: 0.74 }),
  anomaly: Object.freeze({ roughness: 0.72, metalness: 0.08, normalStrength: 0.56 }),
});

// A body is the intersection of asymmetric fracture planes, not a flattened sphere.
// [nx, ny, nz, distance] planes need not have unit normals: distance uses the same scale.
// The second body is a sheared splinter, with thickness in every orientation. Both share
// topology at runtime so an instance can select a silhouette without another draw call.
export const DEBRIS_FRACTURE_PLANES = Object.freeze([
  Object.freeze([
    [1, 0, 0, 0.83], [-1, 0, 0, 0.95], [0, 1, 0, 0.77], [0, -1, 0, 0.85],
    [0, 0, 1, 1.03], [0, 0, -1, 0.88], [0.78, 0.65, 0.35, 0.94],
    [-0.60, 0.36, -0.78, 1.02], [0.23, -0.83, 0.69, 0.97],
    [-0.72, -0.48, 0.44, 0.96],
  ].map(Object.freeze)),
  Object.freeze([
    [1, 0, 0, 1.23], [-1, 0, 0, 1.08], [0.30, 1, 0, 0.60],
    [-0.18, -1, 0, 0.70], [0, 0.18, 1, 0.72], [0, -0.12, -1, 0.83],
    [0.80, 0.25, 0.52, 1.02], [-0.65, 0.55, -0.32, 0.92],
    [0.58, -0.55, -0.46, 1.03], [-0.72, -0.25, 0.54, 1.02],
  ].map(Object.freeze)),
]);

/** Project a direction onto a bounded, closed fractured solid. Reuses caller scratch. */
export function projectDebrisVertex(x, y, z, variant = 0, out = [0, 0, 0]) {
  const length = Math.hypot(x, y, z);
  if (!Number.isFinite(length) || length < 1e-12) {
    out[0] = out[1] = out[2] = 0;
    return out;
  }
  x /= length; y /= length; z /= length;
  const planes = DEBRIS_FRACTURE_PLANES[variant === 1 ? 1 : 0];
  let radius = 1.52;
  for (const p of planes) {
    const alignment = p[0] * x + p[1] * y + p[2] * z;
    if (alignment > 1e-9) radius = Math.min(radius, p[3] / alignment);
  }
  // Small coherent bevel, not displacement noise. Large planes still own the form.
  radius *= 0.98 + 0.02 * Math.pow(Math.abs(x * y * z) * 5.196152423, 0.5);
  out[0] = x * radius; out[1] = y * radius; out[2] = z * radius;
  return out;
}

/** Exact RGBA8 mip-chain storage, excluding driver/target metadata. */
export function rgbaMipBytes(size) {
  let side = Math.max(1, Math.floor(Number.isFinite(size) ? size : 1));
  let bytes = 0;
  do { bytes += side * side * 4; side = Math.floor(side / 2); } while (side > 0);
  return bytes;
}

// Three vertices cover the viewport; there is no world-space edge or far-plane intersection.
// Rays use camera rotation only, avoiding cancellation of large translated world positions.
export const DEEP_FIELD_VERTEX = /* glsl */`
  uniform mat4 uSkyProjectionInverse;
  uniform mat4 uSkyCameraWorld;
  varying vec3 vSkyRay;
  varying vec2 vSkyUv;
  void main() {
    vec4 viewRay = uSkyProjectionInverse * vec4(position.xy, 1.0, 1.0);
    vSkyRay = mat3(uSkyCameraWorld) * viewRay.xyz;
    vSkyUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }
`;

const sideBearing = /* glsl */`
  vec2 heliosBearing(vec3 sky) {
    return vec2(sign(sky.x) * sky.z, sky.y + .105) / (1.0 + abs(sky.x)) * vec2(1.06, 3.18);
  }
`;

// Eclipse the dots and their flare quads at the vertex. The outline is
// taken from the moon in the 1536 x 512 starboard panel. No screen mask.
export const HELIOS_OCCULTATION = /* glsl */`
  uniform float uEclipse;
  ${sideBearing}
  float backgroundStar(vec3 viewPoint) {
    if (uEclipse <= 0.0) return 1.0;
    vec3 sky = normalize(viewPoint) * mat3(viewMatrix);
    if (sky.x < .69) return 1.0;
    vec2 cell = heliosBearing(sky) + .5;
    vec2 p = (cell * vec2(1536.0, 512.0) - vec2(474.0, 250.0)) / vec2(201.0, 197.0);
    return 1.0 - uEclipse * (1.0 - smoothstep(.99, 1.085, dot(p, p)));
  }
`;

// Both sky projections use the same residency blend. Once the sector plate
// covers the background, none of the procedural layers can contribute.
export const SKY_BASE_GLSL = /* glsl */`
  // x identifies the resident image. y moves continuously from the
  // overhead composition to the chase projection. Top to bottom in Helios
  // are the sunward rail, the cold yard, then both side bearings.
  uniform vec2 uOrbitView;
  ${sideBearing}
  vec2 heliosAxisUv(vec2 uv) {
    return vec2(uv.x, 1.0 - (1.0 - uv.y) * ${(HELIOS_ORBIT.originalHeight / HELIOS_ORBIT.height).toFixed(8)});
  }
  vec3 skyFront(vec2 uv) {
    vec3 image = texture2D(uSkyBase, uOrbitView.x > 0.0 ? heliosAxisUv(uv) : uv).rgb;
    if (uOrbitView.x <= 0.0) return image;
    return mix(vec3(0.00056,0.00105,0.00335), image, smoothstep(0.445,0.501,uv.y));
  }
  vec3 composeSkyBase(vec2 screenUv, vec3 ray) {
    if (uSkyBaseStrength <= 0.0) return sampleProceduralSky();
    vec2 baseUv = (screenUv - 0.5) * uSkyBaseScale + 0.5 + uSkyBaseOffset;
    vec3 base;
    if (uOrbitView.x != 0.0 && uOrbitView.y > 0.0) {
      // One landmark along the approach to each sector. The sign selects
      // the local bearing (+Z in Helios, +X in Sedna). Rotation and travel
      // expose the surrounding dust. Never a second sun or a clamped edge.
      bool vigil = uOrbitView.x < 0.0;
      vec3 sky = normalize(vigil ? vec3(-ray.z, ray.y, ray.x) : ray);
      float facing = dot(sky.yz, vec2(-0.36, 0.933));
      vec2 tangent = vec2(-sky.x, dot(sky.yz, vec2(0.933, 0.36)));
      vec2 plate = tangent * vec2(0.388, 0.69) / max(0.00001, facing) + 0.5 + uSkyBaseOffset;
      vec2 skirt = smoothstep(vec2(0.405), vec2(0.50), abs(plate - 0.5));
      float show = step(0.00001, facing) * (1.0 - max(skirt.x, skirt.y));
      vec3 night = vec3(0.0008, 0.0018, 0.0045);
      if (show < 1.0) {
        if (vigil) {
          vec2 dust = vec2(0.33 * sky.x + 0.13 * sky.y, 0.14 * sky.y - 0.052 * sky.z);
          night += texture2D(uSkyBase, vec2(0.36,0.38) + dust * vec2(0.94,0.83)).rgb * 0.95;
        } else {
          // An offset stereographic projection keeps the far wreck still
          // through a full turn. Its flanks recede into unlit dust and
          // the border fades out before any mip can sample the other plate.
          float rear = dot(sky.xz, vec2(0.4,-0.916515));
          vec2 p = vec2(dot(sky.xz, vec2(0.916515,0.4)), sky.y) / max(0.1,1.0+rear);
          vec2 uv = vec2(0.5,0.212) + p * vec2(0.749,1.331);
          vec2 weight = 1.0 - smoothstep(vec2(0.375,0.163), vec2(0.496,0.209), abs(uv - vec2(0.5,0.212)));
          if (weight.x * weight.y > 0.0) night += texture2D(uSkyBase, heliosAxisUv(uv)).rgb * (0.91 * weight.x * weight.y);
          // Between the two ports the pilot sees a moon in eclipse to
          // starboard and the old yard's ribs to port. A stereographic
          // bearing keeps the moon round as it sweeps past the canopy.
          vec2 side = heliosBearing(sky);
          vec2 fade = 1.0 - smoothstep(vec2(.325, .381), vec2(.493), abs(side));
          float visibility = fade.x * fade.y;
          if (visibility > 0.0) {
            vec2 cell = (side + .5) * vec2(.5, ${(HELIOS_ORBIT.sideHeight / HELIOS_ORBIT.height).toFixed(8)});
            if (sky.x < 0.0) cell.x += .5;
            night += texture2D(uSkyBase, cell).rgb * (visibility * (sky.x > 0.0 ? 1.3 : .86));
          }
        }
      }
      base = show > 0.0 ? mix(night, skyFront(plate), show) : night;
      if (uOrbitView.y < 1.0) base = mix(skyFront(baseUv), base, uOrbitView.y);
    } else base = skyFront(baseUv);
    if (uSkyBaseStrength >= 1.0) return base;
    return mix(sampleProceduralSky(), base, uSkyBaseStrength);
  }
`;

export const DEEP_FIELD_FRAGMENT = /* glsl */`
  precision highp float;
  uniform sampler2D uL0;
  uniform sampler2D uL1;
  uniform sampler2D uL2;
  uniform sampler2D uPaintedSky;
  uniform float uPaintedSkyStrength;
  uniform vec2 uPaintedSkyOffset;
  uniform vec2 uPaintedSkyScale;
  uniform sampler2D uSkyBase;
  uniform float uSkyBaseStrength;
  uniform vec2 uSkyBaseOffset;
  uniform vec2 uSkyBaseScale;
  uniform vec2 uRepeat0, uRepeat1, uRepeat2;
  uniform vec2 uOffset0, uOffset1, uOffset2;
  uniform vec3 uGroupOrigin, uDepths;
  uniform float uPlaneSize, uBiasZ;
  uniform vec3 uTintA, uTintB;
  uniform float uNebulaOpacity;
  varying vec3 vSkyRay;
  varying vec2 vSkyUv;

  vec2 uvAtDepth(float depth, vec2 repeatUv, vec2 offsetUv) {
    // Supported chase views look down. The horizon guard in main keeps the division finite.
    float t = (uGroupOrigin.y + depth - cameraPosition.y) / vSkyRay.y;
    vec3 localPoint = (cameraPosition - uGroupOrigin) + vSkyRay * t;
    vec2 planeUv = vec2(localPoint.x / uPlaneSize + 0.5,
      -(localPoint.z - uBiasZ) / uPlaneSize + 0.5);
    return planeUv * repeatUv + offsetUv;
  }
  vec3 sampleProceduralSky() {
    vec3 color;
    if (vSkyRay.y >= -0.00001) {
      color = texture2D(uL0, vec2(0.5)).rgb;
    } else {
      color = texture2D(uL0, uvAtDepth(uDepths.x, uRepeat0, uOffset0)).rgb;
      // A uniform branch: clear sectors fetch one texture, not three zero-contribution layers.
      // Authored nebula art and wormhole lens resources remain available and unchanged.
      if (uNebulaOpacity > 0.0) {
        vec4 l1 = texture2D(uL1, uvAtDepth(uDepths.y, uRepeat1, uOffset1));
        vec4 l2 = texture2D(uL2, uvAtDepth(uDepths.z, uRepeat2, uOffset2));
        float nebulaAlpha = clamp(l1.a * uNebulaOpacity * 1.35, 0.0, 1.0);
        float wispsAlpha = clamp(l2.a * uNebulaOpacity * 0.55, 0.0, 1.0);
        color = mix(color, l1.rgb * uTintA * 1.15, nebulaAlpha);
        color += l2.rgb * uTintB * wispsAlpha;
      }
    }
    return color;
  }
  ${SKY_BASE_GLSL}
  void main() {
    vec3 color = composeSkyBase(vSkyUv, vSkyRay);
    if (uPaintedSkyStrength > 0.0) {
      vec2 skyUv = (vSkyUv - 0.5) * uPaintedSkyScale + 0.5 + uPaintedSkyOffset;
      color = mix(color, texture2D(uPaintedSky, skyUv).rgb, uPaintedSkyStrength);
    }
    gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
