import * as T from 'three';
import { passage, concrete } from './haulLight.js';

// Keep the clear width even at the point of the dogleg. The rail curves inside it.
export const centre = z => 30 * Math.max(0, 1 - Math.abs(z + 745) / 85);
export const alcove = i => i % 4 === 1 && i < 48;
export const verge = i => i % 8 === 1 ? -1 : 1;

function cutFace(steel, rock, lamp) {
  return new T.ShaderMaterial({
    uniforms: {
      ...lamp.uniforms,
      rockColor: { value: rock.map }, rockHeight: { value: rock.normalMap }, rockWear: { value: rock.roughnessMap },
      mill: { value: steel.map }, relief: { value: steel.normalMap }, orm: { value: steel.roughnessMap },
    },
    vertexShader: `
      ${passage}
      varying vec3 tubeAt, face;
      varying vec2 roll;
      void main(){
        vec4 p = vec4(position,1.);
        vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix*p;
          n = mat3(instanceMatrix)*n;
        #endif
        tubeAt = (modelMatrix*p).xyz;
        face = normalize(mat3(modelMatrix)*n);
        roll = uv;
        #ifdef USE_INSTANCING
          // The replacement and two sprung arches are identified by their
          // permanent station along the line, independent of the culling window.
          float station = instanceMatrix[3].z;
          if (abs(position.x)>8. && abs(position.x)<25. && abs(position.z)<1.5) {
            float bow = max(0.,1.-abs(position.y-6.)*.12);
            if (station==-965. || station==-885. || station==-625.) tubeAt.x += bow*bow*1.16;
            if (station==-935.) {
              tubeAt.x += position.x*.068;
              tubeAt.y -= 1.33*smoothstep(5.,15.,position.y);
            }
          }
        #endif
        float x = abs(tubeAt.x-30.*max(0.,1.-abs(tubeAt.z+745.)/85.));
        float tile = floor(uv.x/128.);
        if ((tile==3. || tile==6.) && x>19.6 && x<20.56 && tubeAt.y>3.2 && tubeAt.y<7.18) {
          tubeAt.x += shake(tubeAt.z)*(.19*(7.18-tubeAt.y))*sin(8.*time+tubeAt.z*.21);
        }
        gl_Position = projectionMatrix*viewMatrix*vec4(tubeAt,1.);
      }`,
    fragmentShader: `
      ${passage}
      varying vec3 tubeAt, face;
      varying vec2 roll;
      uniform sampler2D mill, relief, orm, rockColor, rockHeight, rockWear;
      ${concrete}
      void main(){
      float tile = floor(roll.x/128.);
      vec2 span = vec2(.49,.245);
      vec2 st = vec2(.005+mod(tile,2.)*.5,.7525-floor(tile*.5)*.25) + fract(roll)*span;
      vec2 dx = dFdx(roll)*span, dy = dFdy(roll)*span;
      float dist = length(cameraPosition-tubeAt);
      bool stone = tile == 4.;
      bool floorSlab = stone && face.y>.95 && tubeAt.y < -3.4;
      vec2 p = stone ? fract(roll) : st;
      vec2 a = stone ? dx/span : dx, b = stone ? dy/span : dy;
      vec3 steel = stone ? textureGrad(rockColor,p,a,b).rgb : textureGrad(mill,p,a,b).rgb;
      if (stone) steel = vec3(.76,.82,.84)*dot(steel,vec3(.32,.5,.18));
      float boreX = tubeAt.x - 30.*max(0.,1.-abs(tubeAt.z+745.)/85.);
      vec3 n = normalize(face);
      float gloss = 12.;
      float occlusion = 1.;
      if (dist<40. && !floorSlab) {
        vec3 wear = stone ? textureGrad(rockWear,p,a,b).rgb : textureGrad(orm,p,a,b).rgb;
        vec3 tooth = (stone ? textureGrad(rockHeight,p,a,b).rgb : textureGrad(relief,p,a,b).rgb)*2.-1.;
        float detail = 1.-smoothstep(32.,40.,dist);
        gloss = mix(64.,4.,wear.g);
        occlusion = mix(1.,wear.r,detail);
        vec3 tangent = normalize(cross(face,abs(face.z)<.93?vec3(0,0,1):vec3(0,1,0)));
        n = normalize(face + (tangent*tooth.x+cross(face,tangent)*tooth.y)*(.69*detail));
      }
      vec3 eye = normalize(cameraPosition-tubeAt);
      vec2 footprint = max(vec2(.0008),fwidth(tubeAt.xz)*vec2(.031,.017));
      if (floorSlab && dist >= 40.) steel *= .44;
      if (floorSlab && dist < 40.) steel = mix(roadway(tubeAt,boreX,footprint,eye,steel),steel*.44, smoothstep(34.,40.,dist));
      if (tile==3. && tubeAt.y < -3.31 && boreX>12.) {
        float stripe = smoothstep(.43,.52,fract((tubeAt.z+tubeAt.x)*.43));
        steel = mix(steel*.46,vec3(.38,.22,.043),stripe*smoothstep(.035,.17,steel.r));
      }
      // Rail heads are burnished only along the wheel contact strip.
      if (tile==1. && tubeAt.y < -2.41 && tubeAt.y > -2.57 && n.y>.78) {
        float glint = pow(max(0.,dot(reflect(-eye,n),normalize(vec3(.13,.31,.93)))),18.);
        steel += vec3(.53,.39,.18)*engine.w*(1.-smoothstep(0.,114.,abs(engine.z-tubeAt.z)));
        steel = steel*.45+vec3(.37,.32,.24)*(.45+glint*3.);
      }
      if (tile==6. && tubeAt.y < -2.62) steel = vec3(.17,.049,.012)*(.6+steel.r);
      else if (tile==6.) {
        float section = mod(floor((tubeAt.z+1007.5)/5.),7.);
        if (section<4.) steel = dot(steel,vec3(.35,.45,.2))*vec3(.65,.75,.72);
        if (section==4.) steel *= vec3(1.2,1.7,.83);
      }
      if (!floorSlab && dist<40.) {
        float height = tubeAt.y;
        float side = abs(boreX);
        float grit = clamp(steel.r*1.8 + .26*n.y,0.,1.);
        float seam = abs(mod(tubeAt.z+2.5,5.)-2.5);
        float soot = smoothstep(6.8,8.2,height)*(1.-smoothstep(8.2,13.,height));
        float run = (1.-smoothstep(.1,.58,seam+.14*n.x))*(1.-smoothstep(5.,7.6,height));
        float blend = 1.-smoothstep(32.,40.,dist);
        if (stone) {
          float cut = abs(mod(tubeAt.z+.09*height,1.46)-.73);
          float drill = (1.-smoothstep(.03,.092,cut))*smoothstep(21.,23.,side)
            *smoothstep(.1,1.,height)*(1.-smoothstep(4.,6.,height));
          steel *= 1.-blend*(.49*drill+.31*run);
        } else if (side>18.) {
          float chipped = smoothstep(.36,.67,grit+.16*sin(height*5.+tubeAt.z));
          float rust = tile==6. ? chipped*.78 : .37*run+.46*(1.-smoothstep(-3.,-.7,height));
          steel = mix(steel,vec3(.19,.065,.018)*(.6+grit),blend*rust);
        }
        float streak = abs(abs(side-22.24)-.33+.024*sin(height*4.));
        float weep = (1.-smoothstep(.013,.109,streak))*smoothstep(2.,4.94,height)*step(height,4.95);
        steel = mix(steel,vec3(.16,.042,.009),weep*blend*run);
        steel *= 1.-blend*(.61*soot+.19*run);
        steel += blend*run*vec3(.047,.046,.038)*max(0.,n.y);
      }
      vec2 left = vec2(boreX+22., mod(tubeAt.z+1030.,80.)-40.);
      vec2 right = vec2(boreX-22., mod(tubeAt.z+990.,80.)-40.);
      float nearBulb = min(dot(left,left),dot(right,right));
      float falloff = (tubeAt.z < -965. ? 125. : 13.)/(6.+nearBulb+pow(abs(tubeAt.y-3.),2.));
      float crown = smoothstep(1.,17., tubeAt.y);
      float damp = 1. - .6*smoothstep(0.,1.,(-tubeAt.y-1.5)*.55);
      float shine = 0.;
      if (nearBulb<324. && dist<40. && !floorSlab) {
        vec3 bulb = normalize(vec3(-sign(boreX)*18.-boreX, 4.-tubeAt.y, 6.));
        shine = pow(max(0.,dot(reflect(-eye,n),bulb)),gloss);
      }
      vec3 grazing = normalize(vec3(-sign(boreX)*.32,.51,.93));
      float passage = .12+.63*max(0.,dot(n,grazing))*(.54+.46*cos(tubeAt.z*.6283));
      vec3 base = steel*occlusion*(1.15-.73*crown)*damp*passage*vec3(.72,.84,.94);
      vec3 sodium = vec3(1.,.46,.13)*(steel + .16*shine);
      vec3 light = base + sodium*falloff + vec3(.2,.22,.21)*pow(max(0.,dot(n,eye)),8.)*exp(-dist*.05);
      if (floorSlab) light = steel*(.75+.23*passage)+sodium*falloff*.4;
      if (dist<65. || (engine.w>0. && abs(tubeAt.z-engine.z)<150.)) light += spill(tubeAt,n,steel+.008);
      if (floorSlab) {
        vec2 under = (tubeAt.xz-pilot.xz+aim.xz*1.86)/vec2(2.7,3.6);
        light *= 1.-.78*exp(-dot(under,under));
      }
      gl_FragColor = vec4(light*exp(-.008*dist),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}

export function excavate(root, steel, rock, lamp) {
  const material = cutFace(steel, rock, lamp);
  const pos = [], uv = [], indices = [];
  const profile = [[24,-4],[24,0],[24,4],[24,7],[22,10],[19,13],[15,15],[10,16],[5,16.6],[0,17]];
  const noise = (i, j) => .5 + .5 * Math.sin(i * 731.96 + j * 19.21 + Math.sin(i * 31 + j) * 7);
  for (const side of [-1, 1]) {
    for (let row = 0; row <= 208; row++) {
      const z = -1005 + row * 2.5;
      for (let j = 0; j < profile.length; j++) {
        const [x, y] = profile[j];
        const edge = j === profile.length - 1;
        const r = noise(row, j * side);
        const zz = z + (edge || row % 4 === 0 || j < 4 ? 0 : r - .5);
        const xx = edge ? 0 : x + (r - .3) * (j < 4 ? 1.4 : 2.3);
        const yy = y + (edge ? noise(row, 0) : noise(row, j + 6 * side)) * 1.25;
        const k = pos.length / 3, a = k - profile.length;
        pos.push(centre(zz) + side * xx, yy, zz);
        uv.push(513 + row / 3, j * .93);
        if (!row || !j) continue;
        // The recess is a real cut in the wall. Keep a sill under the lantern.
        const i = Math.floor((row - 1) / 4);
        if (j <= 2 && alcove(i) && verge(i) === side && (row % 4 === 2 || row % 4 === 3)) continue;
        if (side > 0) indices.push(a - 1, k - 1, k, a - 1, k, a);
        else indices.push(a - 1, k, k - 1, a - 1, a, k);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  root.add(new T.Mesh(g, material));
  return material;
}
