// Only the Ceres hull samples its baked light during the PBR pass.
// No sampler, transform, or extra fetch in open space or on a ship.
import { Vector2, Vector3, Vector4 } from 'three';
import { TUBE_SHADOW, tubeUniforms } from './tubeOcclusion.js';

const uniforms = {
  ...tubeUniforms(),
  sfRelay:{value:new Vector3()},
  sfEvacuation:{value:new Vector2()},
  sfVaultLight:{value:null},
  sfVaultCenter:{value:new Vector3()},
  sfVaultHalf:{value:new Vector3(1,1,1)},
  sfVaultGain:{value:new Vector4(0,0,0,0)},
};

export function bindVigilField(field) {
  uniforms.sfVaultLight.value = field.texture;
  uniforms.sfRelay.value = field.relay;
  uniforms.sfEvacuation.value = field.evacuation;
  uniforms.sfVaultCenter.value = field.volume.center;
  uniforms.sfVaultHalf.value = field.volume.radii;
  uniforms.sfVaultGain.value = field.gain;
  for (const name of ['sfTube','sfHull','sfKeel']) uniforms[name].value = field.volume.shade[name].value;
}

export function releaseVigilField(field) {
  if (uniforms.sfVaultLight.value !== field.texture) return;
  uniforms.sfVaultLight.value = null;
  uniforms.sfRelay.value.set(0,0,0);
  uniforms.sfEvacuation.value.set(-90,-90);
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
      uniform vec2 sfEvacuation;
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
        // Two walkways at z=-82 and +4. Matching drag marks swerve into
        // the missing centre panel below the bloodied warning sign.
        float pixel = max(.05, length(fwidth(p.xz)));
        if (abs(p.y+40.) < 1.36 && worldN.y > .46) {
          float lane = abs(p.z+39.)-43.;
          float station = p.x < 0. ? -p.x-42. : p.x-20.;
          float edge = 1.-smoothstep(.34,1.36,abs(p.y+40.));
          float wear = 1.-smoothstep(.4,1.9,pixel);
          if (station > 0. && abs(lane)<15.5) {
            float x = mod(station+10.,18.)-9.;
            float tooth = abs(x+.82*abs(lane)-1.6);
            float arrow = (1.-smoothstep(.96,1.12+pixel,tooth))
              * (1.-smoothstep(4.,4.3+pixel,abs(lane)));
            float pigment = edge * arrow * (.39 + .34*wear);
            sfSurfaceLight += vec3(.61,.46,.205)*pigment*(.086+1.65*local);
            if (p.x < -42. && p.z > -18.) {
              float drag = lane + 12.*(1.-smoothstep(0.,68.,station));
              float gouge = abs(abs(drag)-2.42);
              float scrape = (1.-smoothstep(.085,.35+pixel,gouge)) * wear
                * (1.-smoothstep(76.,105.,station)) * edge;
              sfSurfaceLight *= 1.-.78*scrape;
              sfSurfaceLight += vec3(.64,.79,.88)*scrape*(.14+local*2.4);
            }
            // The route was painted before the hull broke. Power returns
            // from the rupture outwards, then the clock sends one pulse
            // per revolution down the surviving pair of escape lanes.
            if (sfRelay.x > .5) {
              float live = smoothstep(-12.,6.,sfEvacuation.y-station);
              float travel = 1.-smoothstep(0.,43.,abs(station-sfEvacuation.x));
              float strip = 1.-smoothstep(.3,.65+pixel,abs(lane+13.5));
              float stop = 1.-smoothstep(4.,5.+pixel,abs(x));
              float signal = (arrow*.62+strip*stop) * (.29+1.67*travel);
              sfSurfaceLight += vec3(.093,.81,.69)*edge*live*(signal+.018*travel);
            }
          }
        }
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
