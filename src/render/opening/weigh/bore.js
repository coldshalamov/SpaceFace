import * as T from 'three';

// Keep the clear width even at the point of the dogleg. The rail curves inside it.
export const centre = z => 30 * Math.max(0, 1 - Math.abs(z + 745) / 85);
export const alcove = i => i % 4 === 1 && i < 48;
export const verge = i => i % 8 === 1 ? -1 : 1;

function cutFace(steel, rock) {
  return new T.ShaderMaterial({
    uniforms: {
      rockColor: { value: rock.map }, rockHeight: { value: rock.normalMap }, rockWear: { value: rock.roughnessMap },
      mill: { value: steel.map }, relief: { value: steel.normalMap }, orm: { value: steel.roughnessMap },
    },
    vertexShader: `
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
        gl_Position = projectionMatrix*viewMatrix*vec4(tubeAt,1.);
      }`,
    fragmentShader: `
      varying vec3 tubeAt, face;
      varying vec2 roll;
      uniform sampler2D mill, relief, orm, rockColor, rockHeight, rockWear;
      void main(){
      float tile = floor(roll.x/128.);
      vec2 span = vec2(.49,.245);
      vec2 st = vec2(.005+mod(tile,2.)*.5,.7525-floor(tile*.5)*.25) + fract(roll)*span;
      vec2 dx = dFdx(roll)*span, dy = dFdy(roll)*span;
      vec3 steel = textureGrad(mill,st,dx,dy).rgb;
      vec3 wear = textureGrad(orm,st,dx,dy).rgb;
      vec3 tooth = textureGrad(relief,st,dx,dy).rgb*2.-1.;
      bool stone = tile == 4.;
      if (stone) {
        vec2 p = fract(roll);
        vec2 a = dFdx(roll), b = dFdy(roll);
        vec3 ore = textureGrad(rockColor,p,a,b).rgb;
        steel = vec3(.76,.82,.84)*dot(ore,vec3(.32,.5,.18));
        tooth = textureGrad(rockHeight,p,a,b).xyz*2.-1.;
        wear = textureGrad(rockWear,p,a,b).rgb;
      }
      vec3 tangent = normalize(cross(face,abs(face.z)<.93?vec3(0,0,1):vec3(0,1,0)));
      vec3 n = normalize(face + (tangent*tooth.x+cross(face,tangent)*tooth.y)*.69);
      vec3 eye = normalize(cameraPosition-tubeAt);
      float boreX = tubeAt.x - 30.*max(0.,1.-abs(tubeAt.z+745.)/85.);
      vec2 left = vec2(boreX+22., mod(tubeAt.z+1030.,80.)-40.);
      vec2 right = vec2(boreX-22., mod(tubeAt.z+990.,80.)-40.);
      float nearBulb = min(dot(left,left),dot(right,right));
      float falloff = 125./(6.+nearBulb+pow(abs(tubeAt.y-3.),2.));
      float crown = smoothstep(1.,17., tubeAt.y);
      float dist = length(cameraPosition-tubeAt);
      float damp = 1. - .6*smoothstep(0.,1.,(-tubeAt.y-1.5)*.55);
      vec3 bulb = normalize(vec3(-sign(boreX)*18.-boreX, 4.-tubeAt.y, 6.));
      float shine = pow(max(0.,dot(reflect(-eye,n),bulb)),mix(64.,4.,wear.g));
      vec3 grazing = normalize(vec3(-sign(boreX)*.32,.51,.93));
      float passage = .12+.63*max(0.,dot(n,grazing))*(.54+.46*cos(tubeAt.z*.6283));
      vec3 base = steel*wear.r*(1.15-.73*crown)*damp*passage*vec3(.72,.84,.94);
      vec3 sodium = vec3(1.,.46,.13)*(steel + .16*shine);
      vec3 light = base + sodium*falloff + vec3(.2,.22,.21)*pow(max(0.,dot(n,eye)),8.)*exp(-dist*.05);
      gl_FragColor = vec4(light*exp(-.008*dist),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
}

export function excavate(root, steel, rock) {
  const material = cutFace(steel, rock);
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
  const quarry = g.toNonIndexed();
  quarry.computeVertexNormals();
  root.add(new T.Mesh(quarry, material));
  g.dispose();
  return material;
}
