// Hot contact sparks only: swept, tapered folds aligned with motion in the XZ play plane.
// Solid chips belong to the lit debris pools. A stable launch phase prevents moving sparks from
// re-rolling their shape every frame (the old position hash turned whole bursts into glitter).
import * as THREE from 'three';

export const SHARD_FRAG = /* glsl */`
  precision mediump float;
  uniform float uTrailScroll;
  uniform float uTrailTime;

  varying vec2 vShardUv;
  varying vec3 vShardColor;
  varying float vShardAlpha;
  varying float vShardSeed;

  void main() {
    float along = vShardUv.x;
    float side = vShardUv.y * 2.0 - 1.0;

    // Continuous heat moving along a folded sliver, without a scrolling noise mask or white
    // pixels appearing/disappearing across its surface. The crease carries the hottest material.
    float flow = 0.88 + 0.12 * sin(along * 7.0 - uTrailTime * 9.0 + vShardSeed * 6.28);
    float crease = pow(max(0.0, 1.0 - abs(side)), 3.0);
    float edge = 1.0 - smoothstep(0.72, 1.0, abs(side));
    float envelope = smoothstep(vShardSeed * 0.18, 0.42, along)
      * (1.0 - smoothstep(0.92, 1.0, along));
    float intensity = flow * (0.22 + crease * 0.78) * edge * envelope * vShardAlpha;
    if (intensity < 0.006) discard;

    // Heat, not opacity: the core whitens and its radiance exceeds 1.0 so selective bloom catches
    // the hot front (B8). Cooling shrinks reach and heat with the age envelope in aAlpha.
    float hotTip = crease * smoothstep(0.65, 0.88, along) * pow(vShardAlpha, 3.0);
    vec3 hot = mix(vShardColor, vec3(1.0, 0.91, 0.72), hotTip * 0.45);
    // Slow transported heat rides each streak's stable seed; fwidth flattens it at grazing pixels.
    float heatWave = sin(along * 2.7 - uTrailTime * 2.2 + vShardSeed * 6.28);
    float heatFilter = clamp(fwidth(along) * 14.0, 0.0, 0.85);
    float heat = mix(0.5 + 0.5 * heatWave, 0.5, heatFilter);
    float radiance = (0.65 + hotTip * 2.4) * (0.80 + 0.75 * heat);
    // Additive already multiplies by alpha; intensity in RGB paid coverage twice.
    gl_FragColor = vec4(hot * radiance, intensity);
  }
`;

export function createShardGeometry() {
  const geometry = new THREE.BufferGeometry();
  // Four stations, each with two lips and a raised crease. Width grows toward the hot head
  // and closes at both ends; the silhouette is a sliver, never a luminous rectangular card.
  const positions = [], uvs = [], indices = [];
  const stations = [0, 0.36, 0.82, 1];
  const widths = [0, 0.20, 0.5, 0];
  for (let i = 0; i < stations.length; i++) {
    for (let j = 0; j < 3; j++) {
      positions.push(stations[i] - 0.5, (j - 1) * widths[i], j === 1 ? widths[i] * 0.36 : 0);
      uvs.push(stations[i], j * 0.5);
    }
    if (i === 0) continue;
    for (let j = 0; j < 2; j++) {
      const a = (i - 1) * 3 + j, b = i * 3 + j;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}
