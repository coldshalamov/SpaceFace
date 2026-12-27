// One shadow map, one convention for depth comparison on the receiver
// and in the air in front of it. The renderer owns the real texture.
import * as THREE from 'three';
import { finite } from '../../core/math.js';

export function emptyComparisonMap() {
  const emptyShadowTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  emptyShadowTexture.compareFunction = THREE.LessEqualCompare;
  emptyShadowTexture.minFilter = THREE.NearestFilter;
  emptyShadowTexture.magFilter = THREE.NearestFilter;
  emptyShadowTexture.needsUpdate = true;
  return emptyShadowTexture;
}

export function bindProjectorShadow(uniforms, light, emptyTexture, emptyShadowTexture) {
  const nativeDepth = light.shadow.map.depthTexture;
  const comparison = nativeDepth && nativeDepth.compareFunction != null;
  uniforms.tShadow.value = comparison ? emptyTexture : nativeDepth || light.shadow.map.texture;
  uniforms.tShadowCompare.value = comparison ? nativeDepth : emptyShadowTexture;
  uniforms.uShadowEncoding.value = comparison ? 2 : nativeDepth ? 1 : 0;
  uniforms.uShadowReversed.value = nativeDepth?.compareFunction === THREE.GreaterEqualCompare ? 1 : 0;
  uniforms.uShadowMatrix.value.copy(light.shadow.matrix);
  uniforms.uShadowTexel.value.set(1 / light.shadow.map.width, 1 / light.shadow.map.height);
  uniforms.uShadowBias.value = finite(light.shadow.bias);
}

export const PROJECTOR_SHADOW_GLSL = /* glsl */`
  float shadowVisibility(vec3 p) {
    vec4 q = uShadowMatrix * vec4(p, 1.0);
    vec3 s = q.xyz / max(q.w, 0.000001);
    if (q.w <= 0.0 || s.z < 0.0 || s.z > 1.0 || any(lessThan(s.xy, vec2(0.0)))
      || any(greaterThan(s.xy, vec2(1.0)))) return 1.0;
    float compare = s.z + uShadowBias;
    float lit = 0.0;
    for (int k = 0; k < 4; k++) {
      vec2 o = vec2(float(k - (k / 2) * 2), float(k / 2)) - 0.5;
      vec2 uv = s.xy + o * uShadowTexel;
      if (uShadowEncoding > 1.5) lit += textureLod(tShadowCompare, vec3(uv, compare), 0.0);
      else {
        vec4 texel = textureLod(tShadow, uv, 0.0);
        float depth = uShadowEncoding > 0.5 ? texel.r : unpackRGBAToDepth(texel);
        lit += mix(step(compare, depth), step(depth, compare), uShadowReversed);
      }
    }
    return lit * 0.25;
  }
`;
