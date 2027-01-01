// What six months in a hole do to a machine nobody will replace. In metres on the machine, so it turns with it:
// faded paint, dust on its back, soot blown back from the bit, runs under every seam, bare steel where it is rubbed.
import * as T from 'three';

let grime = null;
export function wearDown(material) {
  if (!grime) {
    grime = new T.TextureLoader().load('./assets/opening/cabinet/grime.webp');
    grime.wrapS = grime.wrapT = T.RepeatWrapping;
    grime.anisotropy = 4;
  }
  const painted = { value: /Hull|Warning|Armor/.test(material.name) ? 1 : 0 };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { grime: { value: grime }, painted });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 wornAt, wornN; flat varying vec2 wornOf;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      wornAt = position; wornN = normal; wornOf = vec2(.37,.61);
      #ifdef USE_INSTANCING_COLOR
        wornOf = fract(vec2(37.,71.)*instanceColor.r/max(instanceColor.b, .001));
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D grime; uniform float painted;
      varying vec3 wornAt, wornN; flat varying vec2 wornOf;
      float wornRust, wornBare, wornSoot, wornDust;`).replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 n = normalize(wornN), w = abs(n);
        vec2 face = w.y > .7 ? wornAt.xz : w.x > w.z ? wornAt.zy : wornAt.xy;
        vec2 a = face/3.1, b = mat2(.8,.6,-.6,.8)*face/1.05;
        vec3 g1 = textureGrad(grime, a + wornOf, dFdx(a), dFdy(a)).rgb, g2 = textureGrad(grime, b + wornOf.yx, dFdx(b), dFdy(b)).rgb;
        float wall = 1. - smoothstep(.5,.8,w.y), water = wall*smoothstep(.5,1.,g1.g);
        float bend = length(fwidth(normalize(vNormal)))/max(length(fwidth(vViewPosition)), 1e-4);
        wornBare = smoothstep(10.,45.,bend)*smoothstep(.3,.62,g2.g)*(1. - smoothstep(.012,.05,length(fwidth(wornAt))));
        wornBare = max(wornBare, smoothstep(.80,.86,g2.b*.6 + g1.b*.4)*painted);
        wornRust = painted*smoothstep(.62,.84,g2.b*.6 + g1.b*.4)*(1. - wornBare);
        // The bit is in front. It blows everything back along the machine.
        wornSoot = clamp(.75*smoothstep(.3,1.,g1.r*.6 + g2.r*.4) + .42*smoothstep(1.2,3.3,wornAt.x)*(.4 + g2.r) + .4*water + .45*smoothstep(.2,.9,-n.y), 0., .9)*(1. - .7*wornBare);
        wornDust = smoothstep(.45,.9,n.y)*(.16 + .34*smoothstep(.15,.95,g1.r*.5 + g2.b*.5))*(1. - wornBare);
        float grey = dot(diffuseColor.rgb, vec3(.3,.59,.11));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(grey)*vec3(1.08,1.,.9), painted*(.14 + .22*g1.b));
        diffuseColor.rgb *= 1. - .74*wornSoot;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.105,.044,.022), wornRust*.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.155,.122,.086), wornDust);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33,.32,.30), wornBare*.85);
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(mix(roughnessFactor + painted*.24 + .3*wornSoot + .3*wornDust + .25*wornRust, .38, wornBare), .3, .98);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor*(1. - .6*wornSoot)*(1. - wornDust)*(1. - wornRust), .9, wornBare);`);
  };
  material.customProgramCacheKey = () => 'worn-machine';
  return material;
}
export const freeWear = () => { if (grime) grime.dispose(); };
