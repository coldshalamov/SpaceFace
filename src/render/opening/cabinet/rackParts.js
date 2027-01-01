// Cabinet steel. Load once inside morning, share the material and dispose the kit on exit.
import * as T from 'three';

const base = './assets/opening/cabinet/';

export async function rackSteel(underTubes, escape = false) {
  const loader = new T.TextureLoader();
  const [map, normalMap, orm, scale, grime] = await Promise.all(
    ['mill', 'relief', 'orm', 'scale', 'grime'].map(name => loader.loadAsync(base + name + '.webp')));
  map.colorSpace = T.SRGBColorSpace;
  for (const t of [scale, grime]) t.wrapS = t.wrapT = T.RepeatWrapping;
  map.anisotropy = normalMap.anisotropy = grime.anisotropy = 4;
  const material = new T.MeshStandardMaterial({
    map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm,
    roughness: 1, metalness: 1,
  });
  // U includes the casting number in steps of 128. Keep derivatives continuous
  // across the repeat for both the mip choice and Three's tangent frame.
  material.defines = { ...material.defines, CABINET_TRIMS: 1 };
  function trimShader(shader) {

    // Age belongs to the thing, in metres on the thing, so it falls and turns with it; each one of a batch has its own.
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      varying vec3 ageAt, ageN; flat varying vec2 ageOf;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      ageAt = position; ageN = normal; ageOf = vec2(0.);
      #ifdef USE_INSTANCING
        ageOf = fract(float(gl_InstanceID)*vec2(.754877,.569840));
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform sampler2D millScale, grime;
      varying vec3 ageAt, ageN; flat varying vec2 ageOf;
      vec4 cabinetRoll(sampler2D sheet, vec2 p) {
        float t = min(7.,floor(p.x / 128.));
        vec2 origin = vec2(mod(t,2.)*.5, .75-floor(t*.5)*.25);
        vec2 span = vec2(.49,.245);
        return textureGrad(sheet, origin + vec2(.005,.0025) + fract(p)*span,
          dFdx(p)*span, dFdy(p)*span);
      }`);
    if (this.defines.CABINET_DISTANT) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 base = cabinetRoll(map, vMapUv).rgb;
        float high = smoothstep(.6,.95,normalize(ageN).y);
        base = mix(base * (.79 + high*.19), vec3(.135,.100,.066), high*.22);
        if (vMapUv.x >= 1024.) base = vec3(1.,.89,.72) * (vMapUv.x < 1152. ? .91 : .008);
        diffuseColor.rgb *= base;`);
      return;
    }
    shader.uniforms.millScale = { value: scale };
    shader.uniforms.grime = { value: grime };
    for (const key of ['map_fragment', 'aomap_fragment', 'roughnessmap_fragment',
      'metalnessmap_fragment', 'normal_fragment_maps']) {
      // Occlusion, roughness and metalness live in one sheet: read it once.
      let source = T.ShaderChunk[key].replace(/texture2D\( (?:aoMap|roughnessMap|metalnessMap), \w+ \)/, 'orm')
        .replaceAll('texture2D(', 'cabinetRoll(');
      if (key === 'map_fragment') source += `
        vec4 orm = cabinetRoll(roughnessMap, vMapUv);
        // Past this nobody can see grain, and the chip reads half as much.
        bool close = vViewPosition.z < 42.;
        if (vMapUv.x >= 1024.) diffuseColor.rgb = vec3(1.,.89,.72) * (vMapUv.x < 1152. ? .91 : .008);
        float kind = floor(vMapUv.x/128.), steel = kind < 8. && kind != 3. && kind != 4. ? 1. : 0., old = kind < 8. ? 1. : 0.;
        vec3 an = normalize(ageN), aw = abs(an);
        vec2 face = aw.y > .7 ? ageAt.xz : aw.x > aw.z ? ageAt.zy : ageAt.xy;
        vec2 f1 = face/16., f2 = mat2(.8,.6,-.6,.8)*face/5.3;
        vec2 f1x = dFdx(f1), f1y = dFdy(f1), f2x = dFdx(f2), f2y = dFdy(f2);
        vec3 g1 = textureGrad(grime, f1 + ageOf, f1x, f1y).rgb, g2 = vec3(.45);
        if (close) g2 = mix(g2, textureGrad(grime, f2 + ageOf.yx, f2x, f2y).rgb, smoothstep(42.,30.,vViewPosition.z));
        float wall = 1. - smoothstep(.5,.8,aw.y), water = wall*smoothstep(.55,1.,g1.g*.7 + g1.r*.3);
        float soot = old*min(.93, .8*smoothstep(.2,1.,g1.r*.65 + g2.r*.35) + .45*water + .5*smoothstep(.3,.9,-an.y));
        float rust = steel*smoothstep(.56,.95, g1.b*.5 + g2.b*.32 + .18*g1.g*wall)*(kind == 1. || kind == 5. ? .45 : 1.);
        // A tight bend, bare where it is rubbed: only on a real bevel, and only from close enough to see one.
        float bend = length(fwidth(normalize(vNormal)))/max(length(fwidth(vViewPosition)), 1e-4);
        float worn = steel*smoothstep(14.,55.,bend)*smoothstep(.25,.65,g2.g)*(1. - smoothstep(.02,.07,length(fwidth(ageAt))));
        float dust = old*smoothstep(.6,.95,an.y)*(.14 + .26*smoothstep(.1,1.,g1.r*.55 + g2.r*.45));
        rust *= 1. - worn; soot *= 1. - .8*worn;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.050,.022,.013), vec3(.155,.062,.026), g2.r*g2.r), rust*.8);
        diffuseColor.rgb *= 1. - .78*soot;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.135,.100,.066), dust);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.40,.38,.35), worn*.8);`;
      if (escape && key === 'map_fragment') source += `
        // Pour lines and the recessed ties stay with the casting as it rolls.
        float slab = kind == 4. ? 1. : 0.;
        vec2 form = ageAt.xy + vec2(.18,.33);
        float lift = fract(form.y / 1.4 + .009*g2.g);
        float joint = 1.-smoothstep(.005,.022,min(lift,1.-lift));
        vec2 tie = (fract(form/vec2(1.6,1.4))-.5)*vec2(1.6,1.4);
        float bore = 1.-smoothstep(.043,.065,length(tie));
        float bevel = 1.-smoothstep(.0,.023,abs(length(tie)-.066));
        float closeForm = slab * smoothstep(.8,.96,aw.z) * (1.-smoothstep(.055,.16,length(fwidth(form))));
        diffuseColor.rgb *= 1. + closeForm*(.065*lift-.34*joint-.86*bore+bevel*tie.y*5.);`;
      if (key === 'metalnessmap_fragment') source += `
        if (vMapUv.x >= 1024.) metalnessFactor = 0.;
        metalnessFactor = mix(metalnessFactor*(1. - .9*rust)*(1. - dust)*(1. - .5*soot), 1., worn);`;
      if (key === 'roughnessmap_fragment') source += `
        vec2 grain = vMapUv*vec2(8.,4.), grainX = dFdx(grain), grainY = dFdy(grain);
        vec3 tooth = vec3(0.);
        if (close) tooth = (textureGrad(millScale, grain, grainX, grainY).rgb - .5)*smoothstep(42.,30.,vViewPosition.z);
        roughnessFactor = clamp(mix((vMapUv.x >= 1024. ? .71 : roughnessFactor) + tooth.z + .3*rust + .22*soot + .3*dust - .12*water*(1. - rust), .30, worn), .18, .97);`;
      if (escape && key === 'roughnessmap_fragment') source += `
        roughnessFactor = mix(roughnessFactor,.91,slab);`;
      if (key === 'normal_fragment_maps') source = source.replace('mapN.xy *=', 'mapN.xy += tooth.xy; mapN.xy *=');
      if (escape && key === 'normal_fragment_maps') source = source.replace('mapN.xy *=',
        'mapN.xy *= 1.-.88*slab; mapN.xy += closeForm*bevel*tie*5.; mapN.xy *=');
      shader.fragmentShader = shader.fragmentShader.replace('#include <' + key + '>', source);
    }
  }
  function tubes(target) {
    target.onBeforeCompile = trimShader;
    underTubes(target);
  }
  tubes(material);
  let distant;
  if (!escape) {
    distant = new T.MeshStandardMaterial({ map, roughness: .76, metalness: .32 });
    distant.defines = { ...distant.defines, CABINET_DISTANT: 1 };
    tubes(distant);
    distant.customProgramCacheKey = () => 'tare-tubes-distant';
  }
  if (escape) material.customProgramCacheKey = () => 'tare-tubes-escape';
  const cache = new Map();
  async function load(name) {
    const response = await fetch(base + name + '.bin');
    if (!response.ok) throw new Error(`Cabinet ${name} HTTP ${response.status}`);
    const buffer = new T.InterleavedBuffer(new Float32Array(await response.arrayBuffer()), 8);
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('normal', new T.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute('uv', new T.InterleavedBufferAttribute(buffer, 2, 6));
    return { geometry, material };
  }
  return {
    distant,
    part(name) {
      if (!cache.has(name)) cache.set(name, load(name));
      return cache.get(name);
    },
    async dispose() {
      for (const part of await Promise.allSettled(cache.values())) part.value?.geometry.dispose();
      cache.clear();
      distant?.dispose();
      for (const resource of [material, map, normalMap, orm, scale, grime]) resource.dispose();
    },
  };
}

// +Z out. Glass belongs at (0, 2.65, .25). Use the three far batches beyond 25 m.
export function cellFront(steel, variant = 0, far = false) {
  return steel.part(far ? 'cellFar' + variant : variant ? 'cell' + variant : 'cell');
}

async function assembly(steel, names) {
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await steel.part(name)])));
}

// Place all parts at the trolley centre (home.x + .65, 0, rowZ).
// Cage includes its +4 offset. Skip it on the last trolley. Keep the director's luminous core.
export function suspension(steel) {
  return assembly(steel, ['rail', 'rack', 'jawL', 'jawR', 'hose', 'cage']);
}

// Local transform for each moving batch. Pass 0 for closed and 1 for released.
const jawStock = [[1,1], [.94,1.32], [1.08,.82], [1.02,1.15]];
export function releaseMatrix(out, part, release, bay = 0) {
  const t = T.MathUtils.smoothstep(release, 0, 1);
  const hose = part === 'hose';
  const side = part === 'jawL' ? -1 : 1;
  const x = hose ? .33 : side, y = hose ? 4.58 : 4.54, z = hose ? -.31 : 0;
  if (hose) out.makeRotationX(1.14 * t);
  else out.makeRotationZ(side * .68 * t);
  const e = out.elements;
  if (!hose) {
    // Replacement arms vary in reach and web thickness, but keep the original pin.
    const [reach, depth] = jawStock[(bay * 3 + (side < 0 && bay % 5 === 2 ? 1 : 0)) % 4];
    e[0] *= reach;
    e[1] *= reach;
    e[10] *= depth;
  }
  return out.setPosition(x - e[0]*x - e[4]*y - e[8]*z,
    y - e[1]*x - e[5]*y - e[9]*z, z - e[2]*x - e[6]*y - e[10]*z);
}

// Long axis +X. Place with rotation.y = -Math.PI/2 for a Z run and a cabin facing -X.
export function crossingGirder(steel) {
  return assembly(steel, ['crossing', 'cabin']);
}

// Faces -X, centred on slot.position. The slit is centred at local y=.5, z=0.
export function drawer613(steel, far = false) {
  return steel.part(far ? 'drawerFar' : 'drawer');
}

// Only needed on the way out. Ranges cover complete, closed castings. The sleeping
// mesh and the individual pieces use identical vertices and one material.
// For attached steel put the pivot back before applying the parent's transform.
// Once free, draw directly at the body's position. Caller owns the new geometries.
export async function brokenSteel(steel, name) {
  const [{ geometry, material }, response] = await Promise.all([
    steel.part(name), fetch(base + name + '.json'),
  ]);
  if (!response.ok) throw new Error(`Missing fracture table for ${name}`);
  const pieces = {};
  for (const [key, [start, count, x, y, z]] of Object.entries(await response.json())) {
    const g = new T.BufferGeometry();
    const stock = geometry.attributes.position.data.array.subarray(start * 8, (start + count) * 8);
    const socket = sockets[name + '.' + key] ?? sockets[key === 'whole' ? name : key];
    let data;
    if (socket) {
      const tip = (await steel.part('torn')).geometry.attributes.position.data.array;
      data = new Float32Array(stock.length + tip.length);
      data.set(stock);
      data.set(tip, stock.length);
      for (let j = stock.length; j < data.length; j += 8) {
        for (let a = 0; a < 3; a++) data[j+a] = socket[a] + data[j+a] * socket[3];
      }
    } else data = stock.slice();
    const buffer = new T.InterleavedBuffer(data, 8);
    for (const [attr, source] of Object.entries(geometry.attributes)) {
      g.setAttribute(attr, new T.InterleavedBufferAttribute(buffer, source.itemSize, source.offset));
    }
    const pivot = new T.Vector3(x, y, z);
    g.translate(-x, -y, -z);
    pieces[key] = { geometry: g, material, pivot, stockCount: count };
  }
  return pieces;
}

// Exposed only on release. Location of the ripped fixing in the parent casting and its width.
const sockets = {
  'rail.whole': [-3.71, 5.58, 0, .36], 'drawer.door': [-.86, 2.38, 2.72, .35],
  frame: [-5.43, 4.82, 1.16, .32], door: [5, 3.99, .83, .25],
  grating: [5.44, -.18, 1.49, .38], rail: [2.52, 1.12, 4.08, .15],
  pipe: [-3.85, 5.87, 1.42, .28], rack: [0, 5.36, .57, .31],
  jawL: [-1, 4.72, 0, .33], jawR: [1, 4.72, 0, .33],
  cage: [2.2, 4.67, 0, .16], hose: [.33, 4.53, -.31, .13],
  cabin: [1, 1.66, 1.45, .32], ladder: [-2.2, 3.79, 1.27, .13],
  length0: [-11.71, 1.36, .94, .47], length1: [11.57, 1.36, .94, .44],
  length2: [11.71, 1.36, .94, .47], tray: [-.12, -2.23, 2.74, .23],
  knee0: [26, -10.5, 2.86, 1.6], knee1: [26, 21.5, 2.86, 1.6],
};

// One 44 m leaf with its closing edge at x=0. Mirror the left mesh with scale.x=-1.
// In the 126 m shaft stack three courses on each side at -47, -3 and 41.
export function gateLeaf(steel) {
  return steel.part('gate');
}

// +Z faces the reader. The wheel turns around local X through the case origin.
export function berthMeter(steel) {
  return assembly(steel, ['meter', 'units', 'meterFar']);
}

export function meterAngle(seconds) {
  const click = Math.max(0, seconds) / 1.7;
  const tooth = Math.floor(click);
  return -(tooth % 10 + T.MathUtils.smoothstep(click - tooth, .925, 1)) * Math.PI / 5;
}
