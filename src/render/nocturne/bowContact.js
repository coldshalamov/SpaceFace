// Reuse the depth that the fog already needs. Trace only the illuminated
// part of a visible wreck, and only if a true projector map is unavailable.
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { REFLECTOR_PROFILE } from '../localLightShader.js';

export function projectBow(uniforms, camera, viewProjection) {
  const dst = uniforms.uProjectedLamp.value;
  dst.w = 0;
  if (uniforms.uWreck.value.w < 0 || uniforms.uShadowLight.value >= 0
      || !camera.isPerspectiveCamera || !uniforms.uLightCount.value
      || uniforms.uLightShape.value[0].x !== LOOK_HEADLIGHT.range) return;
  const p = uniforms.uLightPosition.value[0];
  if (p.w !== 1) return;
  dst.copy(p).applyMatrix4(viewProjection);
  if (dst.w < 1) { dst.w = 0; return; }
  const inv = 1/dst.w;
  dst.set(.5+.5*dst.x*inv,.5+.5*dst.y*inv,.5+.5*dst.z*inv,inv);
  uniforms.uDepthFactor.value = -.5*camera.projectionMatrix.elements[14];
}

export const BOW_CONTACT = /* glsl */`
  uniform vec4 uProjectedLamp;
  uniform float uDepthFactor;
  float bowOcclusion(vec3 surface, float depth, float viewZ, float jitter) {
    vec3 delta = uLightPosition[0].xyz-surface;
    float d2 = dot(delta,delta);
    float range = uLightShape[0].x;
    if (d2 >= range*range || d2 < 36.) return 0.;
    vec3 axis = -uLightDirection[0].xyz;
    float forward = dot(delta,axis);
    if (forward < .89*sqrt(d2)) return 0.;
    vec3 across = vec3(axis.z,0.,-axis.x);
    vec2 sfOptic = vec2(dot(delta,across),-dot(delta,cross(axis,across)))/forward;
    ${REFLECTOR_PROFILE}
    float power = min(1.,sfLens*1.4)*(1.-smoothstep(.23,1.,d2/(range*range)));
    if (power < .04) return 0.;
    vec3 start = vec3(vUv,depth);
    float cover = 0.;
    // A short ray biased towards the receiver picks up a handrail or a
    // passing rock. Hardware depth and reciprocal view Z are both affine
    // in screen space. Reject distant foreground silhouettes and the pilot.
    for (int i=0;i<8;i++) {
      float s = (float(i)+.68+.36*jitter)/9.;
      float t = s*s;
      vec3 probe = mix(start,uProjectedLamp.xyz,t);
      if (any(lessThan(probe.xy,vec2(.001))) || any(greaterThan(probe.xy,vec2(.999)))) break;
      float actual = textureLod(tDepth,probe.xy*uDepthScale,0.).r;
      float gap = max(0.,probe.z-actual);
      float z = 1./mix(1./max(1.,viewZ),uProjectedLamp.w,t);
      float thickness = gap*z*z/max(.0001,uDepthFactor+gap*z);
      float hit = smoothstep(.34+.002*z,1.3+.003*z,thickness)
        * (1.-smoothstep(11.,23.,thickness));
      cover = max(cover,hit*(1.-.7*t));
    }
    return power*cover;
  }
`;
