// Only the Ceres hull samples its baked light during the PBR pass.
// No sampler, transform, or extra fetch in open space or on a ship.
import { Vector3, Vector4 } from 'three';
import { TUBE_SHADOW, tubeUniforms } from './tubeOcclusion.js';

const uniforms = {
  ...tubeUniforms(),
  sfRelay:{value:new Vector3()},
  sfVaultLight:{value:null},
  sfVaultCenter:{value:new Vector3()},
  sfVaultHalf:{value:new Vector3(1,1,1)},
  sfVaultGain:{value:new Vector4(0,0,0,0)},
};

export function bindVigilField(field) {
  uniforms.sfVaultLight.value = field.texture;
  uniforms.sfRelay.value = field.relay;
  uniforms.sfVaultCenter.value = field.volume.center;
  uniforms.sfVaultHalf.value = field.volume.radii;
  uniforms.sfVaultGain.value = field.gain;
  for (const name of ['sfTube','sfHull','sfKeel']) uniforms[name].value = field.volume.shade[name].value;
}

export function releaseVigilField(field) {
  if (uniforms.sfVaultLight.value !== field.texture) return;
  uniforms.sfVaultLight.value = null;
  uniforms.sfRelay.value.set(0,0,0);
  uniforms.sfVaultGain.value.set(0,0,0,0);
}

const START = 'float sfSurfaceY = max(';
export function addVigilReceiver(shader) {
  Object.assign(shader.uniforms,uniforms);
  shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>', `#include <common>
      uniform highp sampler3D sfVaultLight;
      ${TUBE_SHADOW}
      uniform vec3 sfVaultCenter, sfVaultHalf, sfRelay;
      uniform vec4 sfVaultGain;`)
    .replace(START,`
      if(sfVaultGain.w > .5) {
        vec3 worldN = mat3(sfNocturneViewToWorld) * normal;
        vec3 vaultP = (sfNocturneViewToWorld * vec4(-vViewPosition,1.)).xyz - sfVaultCenter;
        vec3 room = (vaultP + 2.22 * (mat3(sfNocturneViewToWorld) * nonPerturbedNormal)) / sfVaultHalf;
        vec3 edge = abs(room);
        float interior = 1.-smoothstep(.78,1.,max(edge.x,max(edge.y,edge.z)));
        vec4 lamp = texture(sfVaultLight,room*.5+.5);
        vec3 direct = lamp.rgb*lamp.rgb * sfVaultGain.rgb*interior;
        if (sfHull.w > 0.) direct *= 1.-.95*tubeShadow(vaultP);
        // The sky falls away behind buttresses. Spare the headlight, the
        // emergency strip, the moving ship's reflection and the muzzle flash.
        float arc = mix(.72, .22+.78*lamp.a, interior);
        vec3 bounce = vec3(.81,.87,.91)*arc;
        vec3 local = sfLocalIllumination + sfLocalPhysicalSpecular;
        sfSurfaceLight = max(vec3(0.),sfSurfaceLight-local)*bounce + local;
        vec3 p = vaultP + vec3(0.,8.,-36.);
        // Three independent signs. The short surviving light above one
        // corner falls across the lettering and dies on the rusty frame.
        if (abs(p.y) < 20. && abs(p.x) < 174.) {
          vec3 marker = p.x < -96. ? vec3(-139.,3.1,-124.1)
            : p.x < 0. ? vec3(-57.,2.,19.) : vec3(67.,4.,-97.);
          vec3 delta = p - marker;
          float scale = marker.z > 0. ? 1. : 1.31;
          delta /= scale;
          float plane = 1.-smoothstep(.1,4.,abs(delta.z));
          vec2 d = vec2(max(0.,abs(delta.x-(marker.z < 0. ? -6. : 6.))-5.),delta.y-4.9);
          float localLight = 1./(.83+dot(d,d)*.017);
          vec3 tint = mix(vec3(.76,.90,1.),vec3(1.,.78,.49),max(0.,-delta.y*.105));
          sfSurfaceLight += tint*diffuseColor.rgb*(3.15*localLight*plane);
        }
        // Only the alarm row and the clock change. Leave the amber
        // navigation windows lit along the outside of the hulk.
        if (sfRelay.x > .5 && totalEmissiveRadiance.r > .015) {
          vec3 dial = p-vec3(124.27,122.,-5.74);
          float red = totalEmissiveRadiance.r;
          if (abs(dial.x)<7. && dot(dial.yz,dial.yz)<452.) {
            float needle = smoothstep(.83,.99,dot(normalize(dial.yz),sfRelay.yz));
            sfSurfaceLight *= .18;
            totalEmissiveRadiance = red * (vec3(.015,.254,.37) + needle*vec3(.64,.84,.72));
          } else if (diffuseColor.r > 12.*diffuseColor.g) {
            sfSurfaceLight *= .12;
            totalEmissiveRadiance = red*vec3(.013,.18,.15);
          }
        }
        if (max(direct.x,max(direct.y,direct.z)) > .0002) {
          vec3 tubePos = p.x < -182. ? vec3(-254.,47.,-66.) : vec3(96.,36.,-96.);
          vec3 servicePos = p.x < 0. ? vec3(-187.,35.,17.) : vec3(214.,35.,17.);
          // Rays bend toward the closest point on a ten-metre emitter.
          tubePos.x += clamp(p.x-tubePos.x,-5.,5.);
          vec3 delta = (tubePos-p)*direct.x + (servicePos-p)*direct.y + (vec3(-59.,-3.,17.)-p)*direct.z;
          vec3 axis = delta * inversesqrt(max(1.e-7,dot(delta,delta)));
          vec3 power = vec3(.74,1.,1.06)*direct.x + vec3(.47,.89,.76)*direct.y
            + vec3(1.,.067,.017)*direct.z;
          float nf = max(0.,dot(axis,worldN));
          vec3 lampHalf = normalize(mat3(viewMatrix)*axis + geometryViewDir);
          float gloss = pow(max(0.,dot(normal,lampHalf)),mix(67.,14.,roughnessFactor));
          vec3 f0 = mix(vec3(.04), diffuseColor.rgb, metalnessFactor);
          sfSurfaceLight += power * (diffuseColor.rgb*(3.2+25.*nf)
            + f0*(gloss*nf*21. + sfGrazing*sfGrazing*1.3));
        }
      }
      `+START);
}
