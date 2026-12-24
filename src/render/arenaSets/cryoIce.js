// Black ice below the flight lane. All marks live in room space, independent of the
// floating origin. The surface and the convoy each cost one draw.
import * as THREE from 'three';
import { CRYO_HALF_X, CRYO_HALF_Z } from '../../data/cryoLevel.js';

export const ICE_CEILING_Y = -70;
const TAU = 2 * Math.PI;
const FADE_PER_S = 20; // a fresh score takes about 13 s to go: longer than the throw that made it
const FADE_BANDS = 8;

function sequence(seed) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
}

// One tile. R is the sun-facing lip, G the fractured wall, B fine bubbles and
// scratches, A the local grain. Rasterize once, including branches over the seam.
function pressureMap() {
  const n = 1024, rand = sequence(807);
  const data = new Uint8Array(n * n * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = rand() * 255;
  function split(x, z, X, Z, strength) {
    const dx = X - x, dz = Z - z, len = Math.hypot(dx, dz);
    if (len > 7) {
      const t = 0.39 + rand() * 0.22, bend = (rand() - 0.5) * 0.17;
      const a = x + dx * t - dz * bend, b = z + dz * t + dx * bend;
      split(x, z, a, b, strength);
      split(a, b, X, Z, strength);
      if (len > 45 && rand() < 0.36 && strength > 0.14) {
        const side = rand() < 0.5 ? -0.38 : 0.38;
        split(a, b, a + dx * 0.28 - dz * side, b + dz * 0.28 + dx * side, strength * 0.38);
      }
      return;
    }
    const light = 0.14 + 0.86 * Math.abs(dx * 0.64 - dz * 0.77) / len;
    const shine = Math.min(1, strength * light * (0.55 + 0.55 * rand()));
    for (let j = Math.floor(z) - 9; j <= z + 9; j++) {
      for (let i = Math.floor(x) - 9; i <= x + 9; i++) {
        const t = Math.min(1, Math.max(0, ((i - x) * dx + (j - z) * dz) / (len * len)));
        const u = i - x - dx * t, v = j - z - dz * t;
        const k = ((i & 1023) + (j & 1023) * n) * 4;
        const d = Math.sqrt(u * u + v * v);
        if (d < 1.25) data[k] = Math.max(data[k], 228 * shine * (1.25 - d) * (u + v < 0 ? 0.42 : 0.86));
        if (d < 3) data[k + 1] = Math.max(data[k + 1], 78 * strength * (3 - d));
      }
    }
  }
  // Two major faults frame the gap over the broken keel.
  split(0, 860, 298, 411, 0.95);
  split(298, 411, 223, 0, 0.79);
  split(298, 411, 223, 1024, 0.34);
  split(298, 411, 570, 232, 0.37);
  split(665, 643, 1024, 860, 1.08);
  split(665, 643, 754, 0, 0.91);
  split(665, 643, 223, 1024, 0.72);
  split(665, 643, 754, 1024, 0.53);
  for (let i = 0; i < 48; i++) {
    const x = rand() * n, z = rand() * n;
    split(x, z, x + 280 * rand(), z - 160 * rand(), 0.03 + rand() * 0.09);
  }
  for (let i = 0; i < 390; i++) {
    const x = rand() * n, z = rand() * n, r = 1 + rand() ** 5 * 3;
    for (let j = -5; j <= 5; j++) for (let k = -5; k <= 5; k++) {
      const d = Math.abs(Math.sqrt(j*j + k*k) - r);
      if (d < 0.8) data[(((x+j)&1023) + ((z+k)&1023)*n)*4+2] = (0.8-d) * (j+k > 0 ? 182 : 36);
    }
  }
  const map = new THREE.DataTexture(data, n, n);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

// Broken pressure vessel with an exposed set of toothed collars. Bake the same
// unit box through each plate's transform directly into the final indexed mesh.
function convoyGeometry() {
  const rand = sequence(421), box = new THREE.BoxGeometry();
  const positions = [], normals = [], colors = [], indices = [];
  const p = new THREE.Vector3(), dimensions = new THREE.Vector3(), m = new THREE.Matrix4(), ship = new THREE.Matrix4();
  const rot = new THREE.Quaternion(), angles = new THREE.Euler();
  function plate(x, y, z, w, h, d, albedo, roll = 0, pitch = 0) {
    rot.setFromEuler(angles.set(roll, 0, pitch));
    m.compose(p.set(x, y, z), rot, dimensions.set(w, h, d)).premultiply(ship);
    const base = positions.length / 3;
    for (let i = 0; i < box.attributes.position.count; i++) {
      p.fromBufferAttribute(box.attributes.position, i).applyMatrix4(m);
      positions.push(p.x, p.y, p.z);
      p.fromBufferAttribute(box.attributes.normal, i).transformDirection(m);
      normals.push(p.x, p.y, p.z);
      colors.push(albedo, albedo, albedo);
    }
    for (let i = 0; i < box.index.count; i++) indices.push(base + box.index.getX(i));
  }
  function freighter(x, y, z, yaw, size, engine = false) {
    ship.makeRotationY(yaw).scale(p.setScalar(size)).setPosition(x, y, z);
    plate(15, -29, 0, 318, 9, 24, 0.34);
    for (const side of [-1, 1]) {
      plate(28, 3, side * 38, 237, 10, 7, 0.24);
      plate(30, 9, side * 39, 240, 1, 3, 0.9);
      for (let i = 0; i < 11; i++) {
        if (rand() < 0.24) continue;
        plate(-77 + i * 22, 8, side * 45, 21, 4, 12, 0.26 + rand() * 0.36, side * 0.18);
        plate(-85 + i * 22, 11, side * 43, 1.8, 1.3, 2, 1);
      }
    }
    for (let bay = 0; bay < 12; bay++) {
      const heavy = bay === 7 || bay === 10 || bay === 11;
      const radius = heavy ? 40 : bay < 2 ? 30 : 36;
      const u = bay * 24 - 98;
      for (let k = 0; k < 24; k++) {
        const angle = k * TAU / 24, c = Math.cos(angle), s = Math.sin(angle);
        if (!heavy && c > 0.48 && (bay < 4 || bay === 8)) continue;
        plate(u, radius*c, radius*s, heavy ? 8 : 2.6, heavy ? 4 : 2, radius * 0.27, 0.42 + rand() * 0.44, angle);
        if (heavy) {
          plate(u + 4, radius*c, radius*s, 0.9, 5, 11, 1.9, angle);
          if (k % 2 === 0) plate(u, 36*c, 36*s, 7, 6, 5, 0.72, angle);
        }
        if (bay < 11 && (c < 0.28 || bay >= 9) && rand() > 0.19) {
          plate(u + 12, c*(radius-2), s*(radius-2), 22.8, 1, radius*0.25, 0.12 + rand()*0.34, angle);
        }
      }
    }
    plate(-118, 0, 0, 52, 28, 48, 0.2);
    plate(-125, 19, 0, 18, 14, 60, 0.43);
    plate(-121, 27, 0, 5, 2, 54, 0.82);
    plate(-124, 40, 0, 3, 34, 3, 0.75);
    plate(-122, 44, 0, 2, 2, 37, 0.95);
    plate(-107, 28, 0, 2, 44, 2, 0.5, 0, 0.82);
    for (let i = 0; i < (engine ? 3 : 6); i++) {
      for (const side of [-1, 1]) {
        if (side < 0 && rand() < 0.46) continue;
        const u = -169 - i * 37, v = i * 1.8, w = side * (10 + rand()*4);
        plate(u, v, w, 32, 12, 15, 0.28 + rand()*0.2);
        for (let k = -3; k <= 3; k++) plate(u + k*5, v, w, 1, 13, 16, k%3 ? 0.18 : 0.72);
      }
    }
    if (engine) plate(-264, 7, 11, 2.0, 2.5, 2.5, -1);
  }
  freighter(-823, -148, 574, 0.54, 1, true);
  freighter(2, -183, 76, 0.65, 1.45);
  freighter(-535, -205, -275, 1.36, 1.05);
  freighter(724, -158, 242, 0.92, 0.82);
  freighter(1200, -241, -500, 0.64, 1.64);
  freighter(-1320, -252, -640, 0.78, 1.35);
  box.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(indices);
  return g;
}

// One byte per texel, max-composited so the swarm can't paint the shelf white.
// Track previous positions by numeric entity slot. A collision or a reused id
// drops a segment instead of joining two different bodies across the room.
function frostHistory(center) {
  const width = CRYO_HALF_X / 2, height = CRYO_HALF_Z / 2, pixels = new Uint8Array(width * height);
  const map = new THREE.DataTexture(pixels, width, height, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const tracks = Array.from({ length: 2048 }, () => ({ id: null, generation: 0, x: 0, z: 0, frame: -1, load: 0 }));
  let frame = 0, elapsed = 0, remaining = 0, band = 0, owed = 0, fade = 0;
  const bandSize = pixels.length / FADE_BANDS;
  function stroke(x, z, X, Z, level, end = level) {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(X-x), Math.abs(Z-z)) / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = (x + (X-x)*t + CRYO_HALF_X) / 4 - 0.5;
      const v = (z + (Z-z)*t + CRYO_HALF_Z) / 4 - 0.5;
      const a = Math.round(u), b = Math.round(v);
      if (a < 1 || a >= width-1 || b < 1 || b >= height-1) continue;
      for (let j = b-1; j <= b+1; j++) for (let k = a-1; k <= a+1; k++) {
        const index = k + j * width;
        const falloff = Math.max(0, 1 - 0.46 * ((u-k)*(u-k) + (v-j)*(v-j)));
        pixels[index] = Math.max(pixels[index], (level + (end-level)*t) * falloff * (0.55 + falloff * 0.45));
      }
    }
    remaining = 255 + 2 * FADE_PER_S; // the band it lands in may have just been faded
  }
  return {
    map,
    release(body) {
      if (!body?.pos) return;
      const slot = tracks[body.id & 2047];
      slot.id = body.id;
      slot.generation = body.occupantGeneration;
      slot.x = body.pos.x - center.x;
      slot.z = body.pos.z - center.z;
      slot.frame = frame;
      slot.load = 8;
    },
    shatter({ pos, count }) {
      if (!pos || !(count >= 0)) return;
      const x = pos.x - center.x, z = pos.z - center.z;
      if (!Number.isFinite(x + z)) return;
      const turn = x * 0.1 + z * 0.3;
      for (let i = 0; i < 12; i++) {
        const a = turn + i * TAU/12 + 0.17*Math.sin(i*71);
        const r = 39 + 27*Math.cos(i*23 + turn);
        const u = x + Math.cos(a)*r, v = z + Math.sin(a)*r;
        stroke(x, z, u, v, 255, 122);
        stroke(u, v, u + Math.cos(a+0.34)*r*0.46, v + Math.sin(a+0.34)*r*0.46, 133, 12);
        if (i%2) stroke(u, v, u + Math.cos(a-0.72)*19, v + Math.sin(a-0.72)*19, 112, 0);
      }
      map.needsUpdate = true;
    },
    advance(dt, rows, reduced) {
      elapsed += dt;
      if (elapsed < 1/24) return;
      if (remaining > 0) {
        // Fade one band of the map a step. The whole map at once cost 2 to 3.5 ms in one frame.
        if (band === 0) { fade = Math.round(owed * FADE_PER_S); owed = 0; }
        owed += elapsed;
        for (let i = band * bandSize, end = i + bandSize; i < end; i++) {
          if (pixels[i]) pixels[i] = Math.max(0, pixels[i] - fade);
        }
        band = (band + 1) % FADE_BANDS;
        if (band === 0) remaining -= fade;
        map.needsUpdate = true;
      }
      for (let i = 0; i < rows?.length; i++) {
        const body = rows[i];
        if (!body?.pos || body.alive === false) continue;
        const slot = tracks[body.id & 2047];
        const known = slot.frame === frame && slot.id === body.id && slot.generation === body.occupantGeneration;
        if (!known) slot.load = 0;
        if (!slot.load && body.type !== 'ship' && body.type !== 'drone' && body.type !== 'freighter') continue;
        const x = body.pos.x - center.x, z = body.pos.z - center.z;
        if (known) {
          const d = (x-slot.x)**2 + (z-slot.z)**2;
          if (d > (elapsed*24)**2 && d < 320*320) {
            stroke(slot.x, slot.z, x, z, slot.load ? 255 : reduced ? 23 : body._isPlayer ? 64 : 33);
            map.needsUpdate = true;
          }
        }
        slot.x = x;
        slot.z = z;
        slot.frame = frame + 1;
        slot.id = body.id;
        slot.generation = body.occupantGeneration;
        slot.load = Math.max(0, slot.load - elapsed);
      }
      elapsed = 0;
      frame++;
    },
  };
}

function convoyMaterial(map) {
  return new THREE.ShaderMaterial({
    // The shared flight effect strips Three's vertexColors define. Declare
    // the mesh attribute here so the standalone and combined programs agree.
    name: 'SF_Cryo_Convoy', fog: false, toneMapped: false,
    uniforms: { uPressure: { value: map }, uFloorY: { value: ICE_CEILING_Y } },
    vertexShader: /* glsl */`
      attribute vec3 color;
      uniform float uFloorY;
      varying vec3 vRoom;
      varying vec3 vSteel;
      void main() {
        vRoom = position;
        vec3 key = normalize(vec3(0.70, 0.42, 0.58));
        float lit = max(0.0, dot(normal, key));
        float depth = exp((position.y - uFloorY + 20.0) * 0.008);
        vSteel = vec3(0.28, 0.63, 0.46) * color.r * depth * (0.015 + lit * lit * 2.6);
        if (color.r < 0.0) vSteel = vec3(5.2, 0.92, 0.05);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPressure;
      varying vec3 vRoom;
      varying vec3 vSteel;
      void main() {
        vec2 p = vRoom.xz + vec2(0.71, -0.8) * vRoom.y;
        float grain = texture2D(uPressure, p / 420.0).a;
        gl_FragColor = vec4(vSteel * (0.17 + grain * 1.84), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function iceMaterial(pressure, frost, level) {
  const island = site => new THREE.Vector3(site?.x, site?.z, site?.warmRadius);
  return new THREE.ShaderMaterial({
    name: 'SF_Cryo_Ice', fog: false, toneMapped: false, transparent: true, depthWrite: false,
    uniforms: {
      uPressure: { value: pressure }, uFrost: { value: frost },
      uFloorY: { value: ICE_CEILING_Y }, uFrostGain: { value: 1 }, uDepth: { value: 1 },
      uLiner: { value: island(level?.islands.liner) },
      uReactor: { value: island(level?.islands.reactor) },
      uCathedral: { value: island(level?.islands.cathedral) },
    },
    vertexShader: /* glsl */`
      varying vec2 vShelf;
      varying vec3 vRay;
      void main() {
        vShelf = position.xz;
        vRay = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uPressure, uFrost;
      uniform vec3 uLiner, uReactor, uCathedral;
      uniform float uFrostGain, uDepth, uFloorY;
      varying vec2 vShelf;
      varying vec3 vRay;
      float shore(vec3 island, vec2 p) { return length(p - island.xy) - island.z; }
      void main() {
        vec2 uv = (vShelf - vec2(-811.0, 546.0)) / 706.0 + 0.5;
        vec2 parallax = (vRay.xz / max(-vRay.y, 1.0)) * (0.007 * uDepth);
        vec4 glass = texture2D(uPressure, uv);
        vec4 middle = texture2D(uPressure, uv + parallax);
        vec4 deep = texture2D(uPressure, uv + parallax * 2.6);
        vec4 grit = texture2D(uPressure, uv.yx * 2.73);
        // Project the flight plane onto the shelf: scars meet their bodies even
        // at the far corners of the camera, at any zoom.
        vec2 p = vShelf - vRay.xz * (-uFloorY / max(-vRay.y, 1.0));
        vec2 f = p / vec2(${CRYO_HALF_X * 2}.0, ${CRYO_HALF_Z * 2}.0) + 0.5;
        float frost = texture2D(uFrost, f).r;
        float edge = min(shore(uCathedral,p), min(shore(uReactor,p), shore(uLiner,p)));
        float wet = 1.0 - smoothstep(-46.0, 4.0, edge + (deep.a - 0.5)*17.0);
        float grain = 0.38 + grit.a * 0.75 + glass.a * 0.49;
        float lip = glass.r * glass.r * (1.4 + glass.a) + grit.r * 0.038;
        float wall = glass.g + middle.g * 0.34 + deep.g * 0.14;
        vec3 ice = vec3(0.0011,0.0041,0.0036) * grain;
        ice += vec3(0.005,0.016,0.013) * (wall * grain + glass.b);
        ice += vec3(0.48,0.67,0.62) * lip * (1.0 - wet*0.75);
        ice += vec3(0.014,0.006,0.001) * wet * (0.16 + wall);
        // Pale frost, with a bright cut down the middle while the score is fresh.
        ice += (vec3(0.21,0.31,0.32) * frost * frost * grain + vec3(0.42,0.56,0.55) * pow(frost, 9.0)) * uFrostGain;
        // The cold star is low on one side: its light rakes the shelf and catches in the cracks.
        float glare = max(0.0, dot(normalize(vRay * vec3(1.0, -1.0, 1.0)), vec3(0.70, 0.42, 0.58)));
        ice += vec3(0.034,0.058,0.055) * pow(glare, 14.0) * (0.24 * grain * grain + wall * 4.0 + lip * 6.0) * (1.0 - wet*0.6);
        vec2 fault = abs(fract(vShelf.yy * vec2(0.003, 0.014)) - 0.5);
        float shelf = vShelf.x + 2004.0 + dot(fault, vec2(224.0, 46.0)) + 10.0*wall + 4.0*grain;
        ice += vec3(0.014,0.046,0.041) * grain * (1.0 - smoothstep(0.0, 14.0, abs(shelf)));
        float opacity = smoothstep(-4.0, 1.0, shelf);
        gl_FragColor = vec4(ice, opacity * 0.94);
        #include <colorspace_fragment>
      }`,
  });
}

export function mountCryoIce(ctx, level, center) {
  const pressure = ctx.own(pressureMap());
  const frost = frostHistory(center);
  ctx.own(frost.map);
  const hulls = new THREE.Mesh(ctx.own(convoyGeometry()), ctx.own(convoyMaterial(pressure)));
  hulls.name = 'cryo-convoy';
  const material = ctx.own(iceMaterial(pressure, frost.map, level));
  const sheet = new THREE.Mesh(ctx.own(new THREE.PlaneGeometry(6000, 5000).rotateX(-Math.PI/2)), material);
  sheet.position.y = ICE_CEILING_Y;
  sheet.name = 'cryo-ice';
  sheet.renderOrder = -100;
  ctx.root.add(hulls, sheet);
  return {
    release: frost.release,
    shatter: frost.shatter,
    frame(dt, options) {
      material.uniforms.uFrostGain.value = options.flashReduce ? 0.6 : 1;
      material.uniforms.uDepth.value = options.motionReduce ? 0.4 : 1;
      frost.advance(dt, options.entities, options.motionReduce);
    },
  };
}

export function addCryoIcePrecompile(add) {
  const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const box = new THREE.BoxGeometry();
  box.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72), 3));
  add('SF_Precompile_CryoConvoy', box, convoyMaterial(tex));
  add('SF_Precompile_CryoIce', new THREE.PlaneGeometry(), iceMaterial(tex, tex));
}
