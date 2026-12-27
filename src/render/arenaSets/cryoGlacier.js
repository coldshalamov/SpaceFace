// A pressure ridge fractures into tilted beds, not a single round snowball.
// Keep the ice line unbroken through flight height. All sixteen formations
// share geometry storage, one material, and the existing shelf fracture sheet.
import * as THREE from 'three';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { BOW_LENS_FALLOFF } from '../localLightShader.js';

export function isGlacier(piece) {
  return piece.prop?.file === 'place_rock_ice_monolith' && piece.toys?.[0]?.spaceStructure === 'rim';
}

export function pressureRidges(pieces) {
  const xyz = [], paint = [], faces = [];
  for (const piece of pieces) {
    if (!isGlacier(piece)) continue;
    const { x, z, fit, yaw, y, height } = piece.prop;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const nose = Math.min(fit*.53, piece.toys[0].radius*.95);
    let seed = (Math.imul(x|0,73856093) ^ Math.imul(z|0,19349663)) >>> 0;
    const rand = () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const rake = (rand() - .5)*.67;
    const tint = rand();
    function vertex(u,v,h,lip,vein) {
      const k = Math.max(1,Math.hypot(u,v));
      xyz.push(x+nose*(u*c+v*s)/k, y+height*h, z+nose*(v*c-u*s)/k);
      paint.push(h,lip,vein);
      return xyz.length/3-1;
    }
    function calve(u,v,ru,rv,lean,reach,count,full) {
      const phase = rand()*.92;
      const grain = Array.from({length:count},(_,i)=>{
        const a = phase+Math.PI*2*(i+rand()*.25)/count;
        return [Math.cos(a)*(.79+.21*rand()),Math.sin(a)*(.82+.18*rand()),rand()];
      });
      const vein = tint*.67+.33*rand();
      const slope = rand()*.26+.07;
      // A bright lip and a darker, nearly plumb face beneath the snow.
      // On the outer splinters the same fracture plane steps down sharply.
      const sections = full
        ? [[0,.71],[.23,1],[.53,.94],[.78,.70],[.9,.64],[1,.49]]
        : [[.025,.66],[.28,.99],[.81,.82],[1,.47]];
      const start = xyz.length/3;
      for (let j=0;j<sections.length;j++) {
        const [t,size] = sections[j];
        const base = xyz.length/3;
        for (let i=0;i<count;i++) {
          const [a,b,r] = grain[i];
          const cut = 1-slope*(.58+a*.43)-.057*r;
          const f = size*(.965+.057*rand());
          vertex(u + ru*a*f + lean*t + .07*ru*b*t,
            v + rv*b*f - .14*t*rv + .09*r*rv, reach*t*cut, t, vein);
          if (j===0) continue;
          const low = base-count;
          const next=(i+1)%count;
          faces.push(low+i,base+i,low+next,low+next,base+i,base+next);
        }
      }
      const end=xyz.length/3-count;
      const peak=vertex(u+lean-ru*.31,v-rv*.06,reach*(1-.19*slope),1,vein);
      for(let i=0;i<count;i++) faces.push(peak,end+(i+1)%count,end+i);
      for(let i=1;i<count-1;i++) faces.push(start,start+i,start+i+1);
    }
    // The spine is continuous through the impact zone. Irregular pressure
    // planes and subsidiary teeth throw a different silhouette at each turn.
    calve(0,0,1,.96,rake*.55,.87,11,true);
    const tallSide = rand()>.5 ? 1 : -1;
    for(let i=-2;i<=2;i++) {
      const u = i*.324;
      calve(u,-.13+.36*rand(),.23+.13*rand(),.57+rand()*.22,
        rake+(rand()-.5)*.17, i===tallSide ? 1.05 : .58+.41*rand(),6,false);
    }
    for(let i=0;i<8;i++) {
      const a = (i+rand()*.21)*.785398;
      const u = Math.cos(a), v = Math.sin(a);
      calve(.75*u,.74*v,.17+.1*rand(),.19+rand()*.16,rake*.26+.056*u,
        .4+.36*rand(),5,false);
    }
  }
  if (!faces.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(paint,3));
  geometry.setIndex(faces);
  geometry.computeBoundingSphere();
  return geometry;
}

export function glacierMaterial(map,lamp) {
  return new THREE.ShaderMaterial({
    name:'SF_Cryo_PressureRidge', fog:false, toneMapped:false,
    uniforms:{
      uPressure:{value:map}, uFossil:{value:map}, uBowGain:{value:0},
      uBowSource:{value:lamp?.position ?? new THREE.Vector3()},
      uBowTarget:{value:lamp?.target?.position ?? new THREE.Vector3(1,0,0)},
    },
    vertexShader: /* glsl */`
      attribute vec3 color;
      varying vec3 vP, vCut, vEye;
      void main() {
        vP = position;
        vCut = color;
        vec4 eye = modelViewMatrix*vec4(position,1.);
        vEye = eye.xyz;
        gl_Position = projectionMatrix*eye;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPressure, uFossil;
      uniform vec3 uBowSource,uBowTarget;
      uniform float uBowGain;
      varying vec3 vP, vCut, vEye;
      void main() {
        float range = max(1.,length(vEye));
        vec3 N = normalize(cross(dFdx(vP),dFdy(vP)));
        vec3 V = (-vEye/range)*mat3(viewMatrix);
        vec3 L = vec3(.702,.412,.581);
        // Dominant-face projection keeps the compacted frost in vertical
        // bands. Use its slope for the tiny sparkling facets along a cut.
        vec2 plane = abs(N.x)>abs(N.z) ? vP.zy : vP.xy;
        if(abs(N.y)>.72) plane=vP.xz;
        vec2 block = mat2(.99,.12,-.12,.99)*plane / 143.;
        vec3 saltIce = texture2D(uFossil,block,.42).rgb;
        float chips = clamp((saltIce.g-.022)*6.1,0.,1.);
        vec3 dx = dFdx(vP), dy = dFdy(vP);
        vec3 across = cross(dy,N), up = cross(N,dx);
        float area = max(.000001,dot(dx,across));
        // Tiny bubbles can throw a glint. Only the larger shear planes bend
        // the buried fracture. Cap the slope even at point-blank range.
        vec3 shear = N;
        vec3 slope = .095*(across*dFdx(chips)+up*dFdy(chips))/area;
        N = normalize(shear-slope*inversesqrt(1.+18.*dot(slope,slope)));
        float facing = clamp(dot(N,V),0.,1.);
        float exposed = max(0.,dot(N,L));
        float rim = pow(1.-facing,3.);
        // Looking through the surface separates the fault from the frost.
        vec3 through = refract(-V,shear,.762);
        vec2 slip = (through.xz+through.y*.17)*(4.+14.*vCut.z);
        vec2 uv = (vP.xz + vec2(.37,-.95)*vP.y)*.00383;
        vec4 shell = texture2D(uPressure,uv);
        vec4 inside = texture2D(uPressure,uv.yx*.84+slip*.0038);
        vec4 grain = texture2D(uPressure,uv*4.6);
        vec3 trapped = texture2D(uFossil,block*.618+slip*.009+vec2(.5,.41)).rgb;
        float snow = smoothstep(.55,.96,N.y+.14*shell.a) * (.52+.48*vCut.y);
        float fracture = min(1.,shell.r+.33*shell.g + grain.r*.58);
        float cut = vCut.y + .065*shell.a;
        float salt = smoothstep(.8,1.08,cut)*(.11+grain.a*.22);
        float thin = smoothstep(.27,.99,cut)*(.32+.7*vCut.z);
        float base = smoothstep(-91.,9.,vP.y);
        float depth = smoothstep(.08,.9,vCut.x);
        float ribs = vP.y*.064 + .023*vP.z-.011*vP.x+ .59*inside.a;
        float layer = .72+.28*sin(ribs+.75*sin(ribs*3.35));
        float veins = (inside.g + inside.r*1.5 + shell.b)*(.19+.76*thin);
        vec3 blue = mix(vec3(.009,.058,.095),vec3(.014,.18,.21),vCut.z);
        vec3 col = blue*(.068+depth*.52+exposed*.56)*layer*(.51+shell.a);
        col += vec3(.024,.22,.35)*(veins+thin*thin*.57+salt);
        col += vec3(.66,.91,.97) * (snow*(.043+.59*exposed)*(.44+grain.a)
          + fracture*(.06+.72*exposed+.36*rim) + rim*(.024+.16*thin));
        float frost = .57+chips*1.11;
        col *= frost;
        col += saltIce*(.10+.68*thin+.49*exposed+.3*rim) + trapped*(.085+.62*thin)*layer;
        vec3 h = normalize(L+V);
        col += vec3(.74,.89,1.)*pow(max(0.,dot(h,N)),46.)*(.21+.48*grain.a);
        if (uBowGain>0. && range<${(LOOK_HEADLIGHT.range+200).toFixed(1)}) {
          vec3 sfLensRay=(viewMatrix*vec4(uBowSource,1.)).xyz-vEye;
          vec3 sfLensAxis=normalize(mat3(viewMatrix)*(uBowSource-uBowTarget));
          ${BOW_LENS_FALLOFF}
          float light = uBowGain * sfLens * smoothstep(1.,19.,sfLensDepth) *
            (1.-smoothstep(46.,${LOOK_HEADLIGHT.range.toFixed(1)},sfLensDepth));
          float front = max(0.,dot(normalize(sfLensRay),mat3(viewMatrix)*N));
          vec3 normalLight = normalize(sfLensRay)*mat3(viewMatrix);
          float glint = pow(max(0.,dot(N,normalize(normalLight+V))),23.);
          col += light*(vec3(.07,.17,.27)*veins + (.34*trapped+saltIce*1.33)*(.29+1.11*front)
            + vec3(.64,.84,.92)*(front*(fracture*.55+.15*snow)+glint*.38));
        }
        vec3 dust = vec3(.007,.025,.037);
        float bank = (1.-smoothstep(-69.,34.,vP.y+shell.a*32.))*smoothstep(110.,920.,range);
        col = mix(col*(.34+.66*base),dust,bank*.64);
        col = mix(col,dust,.46*smoothstep(1300.,3300.,range));
        gl_FragColor = vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  });
}
