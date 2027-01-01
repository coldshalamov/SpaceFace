// Lagrange's core as a well you look down: space falls away in a funnel to a small dead star, and what
// was lost in the yard goes round it far below the flight plane.
//
// Two draws. `space-arena-well` is everything that glows: the dust on the funnel, the throat at flight
// height, the star, the wake of a load on its way round, and the star's shove. `space-arena-wrecks` is every rock and wreck
// in one buffer. Both move in the vertex shader from one clock, so a frame writes a few uniforms.
//
// The funnel leans along the chase camera's fixed line of sight. Over the throat you look straight down it
// at the star, and from anywhere else in the room the star stands on the side the pull comes from.
//
// The star is its own gauge: it grows and goes from cold blue to furnace pink as it is fed, and the throat, the
// dust and the room's light go with it.
//
// Presentation only. Nothing here is higher than WRECK_CEILING_Y, except the throat, which does swallow.

import * as THREE from 'three';
import { LAGRANGE_RIDE_RADIUS, LAGRANGE_STAR, lagrangeRidePath, lagrangeStarThroat } from '../../systems/lagrangeCrucible.js';
import { publishDynamicPrefix } from '../dynamicBufferRanges.js';

const TAU = Math.PI * 2;
export const WELL_RIM_WU = 1500;
export const WELL_FLOOR_WU = 30;
export const WELL_DEPTH_WU = 2000;
const RIM_DEPTH_WU = 380;
/** Nothing opaque reaches higher: what you see down there is well under every hull. */
export const WRECK_CEILING_Y = -70;
/** cot(60 degrees): the camera looks along +z and down (tabletopPolicy). */
const LEAN = 0.577;
const MOUTH_WU = 270;
const STAR_GLOW_WU = 330;
const WAKE_STEPS = 40;
const SWALLOW_S = 0.7;
const SWALLOW_POOL = 6;
const KIND = Object.freeze({ dust: 0, mouth: 1, star: 2, wake: 3, shove: 4 });

/**
 * Height of the wall at distance `r` from the axis. A wide bowl, not a pipe: from the launch pocket the
 * whole slope between you and the star has to stay in the picture.
 */
export function wellFloorAt(r) {
  return -(RIM_DEPTH_WU + (WELL_DEPTH_WU - RIM_DEPTH_WU) * (1 - Math.min(1, r / WELL_RIM_WU)) ** 1.4);
}

function seededUnit(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- the dust sheet ---------------------------------------------------------------------------------

/** Tiling noise. Red is fine streaks lying along v, green is broad banks. */
function dustPixels(size) {
  const rand = seededUnit(0x1a62a9);
  const layer = (nx, ny) => {
    const grid = Float32Array.from({ length: nx * ny }, rand);
    return (u, v) => {
      const x = u * nx, y = v * ny, x0 = Math.floor(x), y0 = Math.floor(y);
      const fx = x - x0, fy = y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const at = (i, j) => grid[((y0 + j) % ny) * nx + ((x0 + i) % nx)];
      return (at(0, 0) * (1 - sx) + at(1, 0) * sx) * (1 - sy) + (at(0, 1) * (1 - sx) + at(1, 1) * sx) * sy;
    };
  };
  const bankA = layer(5, 3), bankB = layer(11, 7), streakA = layer(38, 5), streakB = layer(90, 9), fine = layer(160, 22);
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const bank = bankA(u, v) * 0.65 + bankB(u, v) * 0.35;
      const streak = (streakA(u, v) * 0.5 + streakB(u, v) * 0.32 + fine(u, v) * 0.18) ** 2 * 1.9;
      const i = (y * size + x) * 4;
      out[i] = Math.min(255, streak * 255);
      out[i + 1] = Math.min(255, bank * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}

function dustTexture(size) {
  const texture = new THREE.DataTexture(dustPixels(size), size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

// --- the well: dust, throat, star and wake in one additive draw --------------------------------------

const WELL_VERT = /* glsl */`
uniform float uClock;
uniform vec4 uRide;   // angle, how far round (radians), way round, strength
uniform vec2 uPath;   // how far out it was let go, how far off the path it is
uniform vec3 uStar;   // how full, how far into its swell, how far out its shove is (over its reach; 0 is none)
attribute vec4 aWell; // kind, and three numbers that kind reads
varying vec4 vWell;
void main() {
  vec3 p = position;
  vWell = aWell;
  if (aWell.x > 3.5) {
    p *= step(0.001, uStar.z);
  } else if (aWell.x > 2.5) {
    // The wake lies on the path the load has come (lagrangeRidePath), back to where it was let go.
    float behind = min(aWell.y * 1.25 + 0.03, uRide.y);
    float a = uRide.x - uRide.z * behind;
    // Which side is which turns over with the way round, so the strip always faces up.
    float inner = min(uPath.x, ${LAGRANGE_RIDE_RADIUS.toFixed(1)});
    float r = inner + (uPath.x - inner) * pow(abs(cos((uRide.y - behind) * 0.5)), 16.0) + uPath.y * (1.0 - aWell.y);
    r -= aWell.z * uRide.z * (1.5 + 7.0 * (1.0 - aWell.y)) * step(0.001, uRide.w);
    p = vec3(cos(a) * r, 0.0, sin(a) * r);
  } else if (aWell.x > 0.5 && aWell.x < 1.5) {
    // A steady turn at flight height, the same way round as the wrecks.
    float a = uClock * 0.5;
    p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
  } else if (aWell.x > 1.5) {
    p = STAR_AT + (p - STAR_AT) * (1.0 + 2.3 * uStar.x + 1.7 * uStar.y * uStar.y);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`.replaceAll('STAR_AT', `vec3(0.0, ${(-WELL_DEPTH_WU + 60).toFixed(1)}, ${((WELL_DEPTH_WU - 60) * LEAN).toFixed(1)})`);

const WELL_FRAG = /* glsl */`
uniform sampler2D uDust;
uniform float uClock;
uniform float uThroat;
uniform float uFlare;
uniform vec4 uRide;
uniform vec3 uStar;
varying vec4 vWell;
void main() {
  vec3 col;
  // Cold blue, then white, then furnace pink when one more piece will do it.
  vec3 heat = mix(mix(vec3(0.30, 0.52, 1.0), vec3(1.0, 0.80, 0.52), smoothstep(0.12, 0.62, uStar.x)),
    vec3(1.0, 0.22, 0.30), smoothstep(0.66, 0.95, uStar.x));
  if (vWell.x < 0.5) {
    // y: turns round the axis, z: ln(r), w: r
    float r = vWell.w;
    float spiral = vWell.y + vWell.z * 0.42;
    float fall = vWell.z * 0.55 + uClock * 0.012;
    vec4 near = texture2D(uDust, vec2(spiral * 3.0 + uClock * 0.0035, fall));
    vec4 far = texture2D(uDust, vec2(spiral * 1.0 + uClock * 0.0021, fall * 0.6 + 0.37));
    float bank = smoothstep(0.44, 0.80, far.g * 0.75 + near.g * 0.25);
    float streak = near.r * near.r * (0.22 + 1.5 * bank) + far.r * 0.30 * bank;
    // Quiet where the round opens, thickest in the band a throw can ride, dark again before the star.
    float reach = (1.0 - smoothstep(620.0, 1480.0, r));
    float lane = (1.0 - smoothstep(700.0, 860.0, r)) * smoothstep(250.0, 400.0, r);
    float deep = smoothstep(34.0, 230.0, r);
    float light = (streak * (0.17 + 0.36 * lane) + bank * 0.03) * reach * mix(0.16, 1.0, deep);
    col = mix(vec3(0.045, 0.105, 0.24), vec3(0.50, 0.68, 1.0), clamp(light * 1.5, 0.0, 1.0)) * light;
    // The star lights the last of the wall.
    float lit = 150.0 + 900.0 * uStar.x;
    col += heat * (0.5 + 0.3 * uStar.y) * pow(1.0 - smoothstep(30.0, lit, r), 2.0) * (0.35 * (1.0 - uStar.x) + streak);
  } else if (vWell.x < 1.5) {
    // The throat at flight height. y, z: position over the mouth's radius
    float r = length(vWell.yz);
    if (r >= 1.0) discard;
    float a = atan(vWell.z, vWell.y);
    float arms = texture2D(uDust, vec2(a / 6.2831853 * 2.0 + log(max(r, 0.05)) * 0.9, r * 0.8)).r;
    float lip = smoothstep(uThroat * 0.80, uThroat, r) * (1.0 - smoothstep(uThroat, uThroat * 1.55, r));
    float skirt = smoothstep(uThroat * 0.86, uThroat * 1.05, r) * pow(1.0 - r, 2.2);
    float loud = 1.0 + uStar.x * 0.7 + uStar.y * 1.2;
    col = (mix(heat, vec3(1.0), 0.45) * lip * arms * (0.25 + arms) * 0.42 + heat * 0.62 * skirt * arms * 0.40) * loud;
  } else if (vWell.x < 2.5) {
    // y, z: position over the glow's radius
    float r = length(vWell.yz);
    if (r >= 1.0) discard;
    float disc = 1.0 - smoothstep(0.085, 0.105, r);
    float halo = pow(1.0 - r, 5.0);
    col = mix(heat, vec3(1.0), 0.82 - 0.35 * uStar.x) * disc * (3.2 + uFlare * 3.0 + uStar.y * 2.0)
      + heat * halo * (0.85 + uFlare * 1.6 + uStar.x * 0.6 + uStar.y * 1.4);
  } else if (vWell.x > 3.5) {
    // The shove, at flight height: dust torn outward, its front as ragged as the dust is. y, z over its reach.
    float r = length(vWell.yz);
    if (r >= 1.0) discard;
    float a = atan(vWell.z, vWell.y) / 6.2831853;
    float torn = texture2D(uDust, vec2(a * 3.0, 0.31)).g * 0.7 + texture2D(uDust, vec2(a * 2.0, 0.77)).r * 0.3;
    float behind = uStar.z * (0.72 + 0.5 * torn) - r;
    float front = smoothstep(0.0, 0.035, behind) * exp(-behind * 13.0);
    float streaks = texture2D(uDust, vec2(a * 4.0, r * 0.5 - uStar.z * 0.8)).r;
    float spent = 1.0 - smoothstep(0.55, 1.0, max(uStar.z, r));
    col = mix(vec3(1.0, 0.16, 0.40), vec3(1.0, 0.90, 0.78), front * streaks) * front * (0.05 + streaks * 1.25) * spent * uFlare;
  } else {
    // y: how far behind, z: across
    float across = 1.0 - vWell.z * vWell.z;
    float tail = (1.0 - vWell.y) * (1.0 - vWell.y) * smoothstep(0.0, 0.07, vWell.y) * 0.55;
    float grain = texture2D(uDust, vec2(vWell.z * 0.12 + 0.4, vWell.y * 0.8 + uClock * 0.7)).r;
    col = mix(vec3(0.20, 0.44, 1.0), vec3(0.88, 0.95, 1.0), across * tail)
      * across * tail * (0.45 + grain * 1.3) * uRide.w;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

function wellMaterial(texture) {
  return new THREE.ShaderMaterial({
    name: 'SF_Lagrange_Well',
    vertexShader: WELL_VERT,
    fragmentShader: WELL_FRAG,
    uniforms: {
      uDust: { value: texture },
      uClock: { value: 0 },
      uThroat: { value: lagrangeStarThroat(0) / MOUTH_WU },
      uFlare: { value: 0 },
      uRide: { value: new THREE.Vector4(0, 0, 1, 0) },
      uPath: { value: new THREE.Vector2(500, 0) },
      uStar: { value: new THREE.Vector3() },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
}

function wellGeometry() {
  const position = [], well = [], index = [];
  const grid = (columns, rows, vertex) => {
    const base = position.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) vertex(i / columns, j / rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < columns; i++) {
        const a = base + j * (columns + 1) + i, c = a + columns + 1;
        index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  };
  // The wall, evenly spaced in ln(r), its inner face up: the side turned away from the camera is not drawn.
  const top = Math.log(WELL_RIM_WU), bottom = Math.log(WELL_FLOOR_WU);
  grid(96, 44, (u, v) => {
    const ln = top + (bottom - top) * v, r = Math.exp(ln), y = wellFloorAt(r);
    position.push(Math.cos(u * TAU) * r, y, Math.sin(u * TAU) * r - y * LEAN);
    well.push(KIND.dust, u, ln, r);
  });
  // Flat, facing up. Wound like the wall, so x runs backwards.
  const quad = (kind, radius, y, z, tilt) => grid(1, 1, (u, v) => {
    const x = 1 - u * 2, w = 1 - v * 2;
    position.push(x * radius, y + w * radius * tilt, z + w * radius * (tilt ? LEAN * 1.5 : 1));
    well.push(kind, x, w, 0);
  });
  quad(KIND.mouth, MOUTH_WU, 0, 0, 0);
  quad(KIND.shove, LAGRANGE_STAR.reach, -12, 0, 0);
  // The star faces the camera, a little clear of the end of the wall.
  quad(KIND.star, STAR_GLOW_WU, -WELL_DEPTH_WU + 60, (WELL_DEPTH_WU - 60) * LEAN, 0.5);
  grid(1, WAKE_STEPS, (u, v) => { position.push(0, 0, 0); well.push(KIND.wake, v, u * 2 - 1, 0); });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aWell', new THREE.Float32BufferAttribute(well, 4));
  geometry.setIndex(index);
  return geometry;
}

// --- what goes round in it ---------------------------------------------------------------------------

const WRECK_VERT = /* glsl */`
uniform float uClock;
// The shared radiance pass has 16 attribute slots. Use the existing UV pair
// for angular speed and funnel lean, leaving one slot for both rooms' hull paint.
attribute vec3 color;
varying vec3 vRoom;
varying vec3 vNormalRoom;
varying vec3 vPaint;
varying vec3 vGrain;
void main() {
  float a = uClock * uv.x;
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec3 p = position, n = normal;
  p.xz = turn * p.xz;
  n.xz = turn * n.xz;
  p.z += uv.y;
  vRoom = p;
  vNormalRoom = n;
  vPaint = color;
  vGrain = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const WRECK_FRAG = /* glsl */`
uniform sampler2D uDust;
uniform vec3 uStar;
uniform vec3 uEye;
varying vec3 vRoom;
varying vec3 vNormalRoom;
varying vec3 vPaint;
varying vec3 vGrain;
void main() {
  vec3 n = normalize(vNormalRoom);
  vec3 star = normalize(uStar - vRoom);
  vec3 eye = normalize(uEye - vRoom);
  float wear = texture2D(uDust, vec2(vGrain.x + vGrain.y, vGrain.z - vGrain.y) * 0.021).g;
  float facing = dot(n, star);
  // One hard light: lit or not, and a razor edge where a face is about to turn from it.
  float lit = smoothstep(0.02, 0.30, facing);
  float edge = pow(1.0 - abs(dot(n, eye)), 4.0) * smoothstep(-0.35, 0.30, facing);
  vec3 col = vPaint * (0.55 + wear * 0.9) * (lit * vec3(0.80, 0.92, 1.12) * 0.62 + vec3(0.030, 0.042, 0.075));
  // Deeper is dimmer and bluer, so nothing down here passes for a thing at your height: a dark shape
  // against the dust, and the star's light along one side of it.
  float haze = 1.0 - exp(vRoom.y / 430.0);
  col = mix(col, vec3(0.004, 0.009, 0.021) * (0.6 + wear * 1.1), haze * 0.90);
  col += vec3(0.30, 0.50, 0.90) * edge * 0.20;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

function wreckMaterial(texture) {
  return new THREE.ShaderMaterial({
    name: 'SF_Lagrange_Wrecks',
    vertexShader: WRECK_VERT,
    fragmentShader: WRECK_FRAG,
    uniforms: {
      uDust: { value: texture },
      uClock: { value: 0 },
      uStar: { value: new THREE.Vector3(0, -WELL_DEPTH_WU, WELL_DEPTH_WU * LEAN) },
      uEye: { value: new THREE.Vector3(0, 1000, -577) },
    },
    toneMapped: false,
    fog: false,
  });
}

const STEEL = 0x59616b, DARK = 0x2c323a, PAINT = 0xa85a1c, BONE = 0x9a9d9c, STONE = 0x6f6a63;

/** Bodies as lists of [geometry, colour], each about its own middle with its length along x. */
function wreckBodies(rand) {
  const box = (x, y, z, w, h, d, hex, yaw = 0, roll = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(roll);
    g.rotateY(yaw);
    g.translate(x, y, z);
    return [g, hex];
  };
  const rock = () => {
    const g = new THREE.IcosahedronGeometry(1, 1), p = g.getAttribute('position'), seen = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!seen.has(key)) seen.set(key, 0.68 + rand() * 0.5);
      const s = seen.get(key);
      p.setXYZ(i, p.getX(i) * s * 1.25, p.getY(i) * s * 0.8, p.getZ(i) * s);
    }
    return [[g, STONE]];
  };
  // A bent plate: strips on a shallow curve, some torn short, with a painted band and two stiffeners.
  const plate = variant => {
    const parts = [];
    for (let i = 0; i < 7; i++) {
      const a = (i - 3) * 0.13, d = 13 - (i === 0 || i === 6 ? 5 + rand() * 4 : rand() * 3);
      const z = (13 - d) * (rand() - 0.5);
      if (variant === 2 && i === 0) continue;
      const strip = box(0, 0, z, 3.56, 0.9, d, i === 2 || i === 4 ? PAINT : STEEL);
      // Shear the torn ends in alternating directions, leaving the
      // folded strips planar along their seams.
      const p = strip[0].attributes.position;
      for (let v = 0; v < p.count; v++) {
        const skew = (i + variant) % 2 ? .53 : -.39;
        p.setZ(v, p.getZ(v) + p.getX(v) * (p.getZ(v) > z ? skew : -.21));
      }
      strip[0].rotateZ(-a).translate(Math.sin(a) * 26, Math.cos(a) * 26 - 26, 0);
      parts.push(strip);
    }
    // Two broad spring clips conform to the torn shell. Some have come
    // loose at one end, exposing the line of old yard paint beneath.
    for (const side of [-1, 1]) {
      const z = side * 3.6;
      const clip = box(0, 0, z, 10, 1.3, 1.5, DARK);
      clip[0].rotateZ(-side * .18).translate(side * 4.5, .48, 0);
      parts.push(clip);
      if (variant === 3 || side === -1 && variant === 1) continue;
      parts.push(box(-side * 2.8, .85, z, 6.4, 1.2, 1.5, DARK));
    }
    return parts;
  };
  const crate = variant => {
    const hex = rand() < 0.55 ? PAINT : rand() < 0.5 ? STEEL : BONE;
    // Pressure cases have flat faces and clipped shoulders. A dark
    // swage secures each end. Leave the inside of each band uncapped.
    const sleeve = (x, width, radius, tint, open = true) => {
      const lo = x - width / 2, hi = x + width / 2;
      const r = radius * .92, bevel = radius * .49;
      const rim = [[r, bevel], [bevel, r], [-bevel, r], [-r, bevel],
        [-r, -bevel], [-bevel, -r], [bevel, -r], [r, -bevel]];
      const position = [], indices = [];
      for (let i = 0; i < 8; i++) {
        const j = 4 * i, a = rim[i], b = rim[(i + 1) % 8];
        position.push(lo, ...a, lo, ...b, hi, ...b, hi, ...a);
        indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
      }
      if (!open) {
        for (const point of rim) position.push(lo, ...point);
        for (const point of rim) position.push(hi, ...point);
        for (let i = 1; i < 7; i++) indices.push(32, 33 + i, 32 + i, 40, 40 + i, 41 + i);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(position.length, 3));
      g.setIndex(indices);
      return [g, tint];
    };
    const parts = [sleeve(0, 16, 3.57, hex, false)];
    for (const side of [-1, 1]) parts.push(sleeve(side * 6.9, 1.12, 3.69, DARK));
    if (variant === 0) {
      for (const side of [-1, 1]) parts.push(box(0, 2.7, side * 2.09, 14.7, 1.35, 1.12, BONE));
      parts.push(sleeve(0, 2.1, 3.92, DARK), box(0, 3.64, 0, 1.56, .22, 1.9, PAINT));
    } else if (variant === 1) {
      parts.push(box(1, 3.1, 0, 12, 1.4, 6.4, STEEL, .34), box(-3, 3.9, 0, 1.7, 1.9, 8, DARK));
    } else if (variant === 2) {
      for (const x of [-4.6, 4.6]) parts.push(sleeve(x, 1.13, 3.69, BONE));
      parts.push(box(0, 3.29, 0, 5.6, .48, 2.47, DARK), box(-1.62, 3.54, 0, .66, .16, 1.74, BONE));
    } else if (variant === 3) {
      parts.push(sleeve(-2, 1.8, 3.71, STEEL), sleeve(8.8, 2.4, 1.84, DARK, false));
    } else {
      for (const side of [-1, 1]) parts.push(box(0, 1.94, side * 2.9, 10, 1.67, 1.58, DARK));
      parts.push(sleeve(3.4, 1.5, 3.89, BONE));
    }
    return parts;
  };
  // Most of a toothed wheel.
  const gear = () => {
    const parts = [], teeth = 20, gone = 6 + Math.floor(rand() * 5);
    for (let i = 0; i < teeth - gone; i++) {
      const a = i / teeth * TAU;
      parts.push(box(Math.cos(a) * 40, 0, Math.sin(a) * 40, 7, 6, 13.2, STEEL, -a), box(Math.cos(a) * 46, 0, Math.sin(a) * 46, 6, 5, 5.4, BONE, -a));
      if (i % 4 === 1) parts.push(box(Math.cos(a) * 22, 0, Math.sin(a) * 22, 30, 3.4, 4, DARK, -a));
    }
    // The axle went down separately. The star shows through its keyway.
    for (const side of [-1, 1]) {
      parts.push(box(side * 7, 0, 0, 4, 8, 18, DARK), box(0, 0, side * 7, 10, 8, 4, STEEL));
    }
    return parts;
  };
  // A freighter broken open: hoops along a keel, skin left on some of the bays, containers still aboard.
  const hulk = variant => {
    const parts = [box(0, -11, 0, 132, 4, 6, DARK)], bays = 11;
    for (let bay = 0; bay < bays; bay++) {
      const x = (bay - (bays - 1) / 2) * 12, skinned = bay < 4 || (bay > 6 && bay < 9);
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * TAU + TAU / 16, y = Math.sin(a) * 12, z = Math.cos(a) * 14;
        if (!skinned && y > 8) continue;
        // On the second train the far ribs have peeled away from the
        // keel. Keep the earlier random skin sequence for the entire well.
        if (variant && !skinned && bay >= 9 && z > 3 && y > -8) continue;
        parts.push(box(x, y, z, 1.8, 2, 11.4, DARK, 0, Math.atan2(-Math.cos(a) * 12, -Math.sin(a) * 14)));
        if (skinned && rand() < 0.86) {
          parts.push(box(x + 6, y * 0.97, z * 0.97, 10.6, 0.9, 10.6, bay % 4 === 1 ? PAINT : bay % 4 === 2 ? BONE : STEEL, 0,
            Math.atan2(-Math.cos(a) * 12, -Math.sin(a) * 14)));
        }
      }
    }
    parts.push(box(-70, 0, 0, 13, 17, 21, STEEL), box(-79, 4, 0, 6, 8, 12, DARK),
      box(8, -5, 2, 14, 7, 8, PAINT, 0.2), box(23, -6, -2, 12, 6, 7, STEEL, -0.3));
    if (variant) {
      parts.push(box(-70, 9, 0, 8, 6, 39, STEEL, 0, .21),
        box(-70, 11, -16, 18, 7, 5, PAINT), box(-70, 6, 16, 12, 6, 5, BONE));
    }
    return parts;
  };
  return { rock, plate, crate, gear, hulk };
}

/** Where everything in the well starts: `[body, radius, angle, size, turn]`, strung out along three long arcs. */
function wreckPlaces(rand) {
  const places = [];
  const string = (body, count, from, to, near, far, size, spread, turned) => {
    for (let i = 0; i < count; i++) {
      const t = (i + rand() * 0.7) / count;
      places.push([body, near + (far - near) * t + (rand() - 0.5) * spread, from + (to - from) * t,
        size * (0.65 + rand() * 0.8), turned ? (rand() - 0.5) * TAU : (rand() - 0.5) * 0.4]);
    }
  };
  // The big shapes, placed one at a time: a yard gear and three broken freighters stand under the launch
  // pocket, and the rest come round later.
  places.push(
    ['gear', 1010, -0.18, 3.0, 0.3], ['hulk', 1230, -0.24, 2.2, 0.9], ['hulk', 900, -0.16, 2.3, -0.2],
    ['hulk', 1000, 0.46, 2.8, 0.15], ['gear', 760, 1.5, 3.4, 0], ['hulk', 900, 2.2, 3.0, 0.2],
    ['gear', 980, 3.1, 4.0, 0], ['hulk', 700, 3.7, 2.4, -0.2], ['hulk', 1080, 4.6, 3.2, 0.1], ['gear', 860, 5.2, 3.2, 0],
  );
  // Angle 0 is east of the core, where the round opens, and the wrecks go clockwise on the screen from there.
  // All of it is far bigger than what you can throw, so none of it is worth a Rope. Stone and plate gather
  // round the far side, clear of the launch pocket, where the throwable ones lie.
  string('crate', 16, -0.35, 0.95, 1230, 640, 2.8, 34, false);
  string('crate', 13, 2.4, 4.4, 900, 480, 2.8, 34, false);
  string('plate', 9, 0.9, 5.7, 820, 440, 3.6, 120, true);
  string('rock', 8, 0.7, 5.5, 820, 470, 42, 140, true);
  return places;
}

const VARIANTS = Object.freeze({ rock: 6, plate: 4, crate: 5, gear: 2, hulk: 2 });
const REACH = Object.freeze({ rock: 1.6, plate: 14, crate: 14, gear: 30, hulk: 26 });

// The plates are bent and turned before their face normals are measured.
// Preserve that exact flat shading. Reuse a corner only when every triangle
// which names it got the same result, never averaging across a crease.
function flatWreckPart(part) {
  const flat = part.index ? part.toNonIndexed() : part;
  flat.computeVertexNormals();
  if (!part.index) return flat;
  const order = part.index.array;
  const faces = flat.attributes.normal, normals = part.attributes.normal;
  for (let i = 0; i < order.length; i++) normals.copyAt(order[i], faces, i);
  for (let i = 0; i < order.length; i++) {
    const v = order[i];
    if (normals.getX(v) !== faces.getX(i) || normals.getY(v) !== faces.getY(i) || normals.getZ(v) !== faces.getZ(i)) {
      part.dispose();
      return flat;
    }
  }
  flat.dispose();
  return part;
}

/** Resolve the faces once per variant, before stamping it around the well. */
function bakeBody(parts) {
  const pieces = parts.map(([part]) => flatWreckPart(part));
  const length = pieces.reduce((sum, g) => sum + g.attributes.position.array.length, 0);
  const corners = pieces.reduce((sum, g) => sum + (g.index?.count ?? g.attributes.position.count), 0);
  const body = {
    position: new Float32Array(length), normal: new Float32Array(length),
    paint: new Float32Array(length), index: new Uint32Array(corners),
  };
  const colour = new THREE.Color();
  let to = 0, corner = 0;
  for (let j = 0; j < pieces.length; j++) {
    const g = pieces[j], position = g.attributes.position.array, normal = g.attributes.normal.array;
    colour.setHex(parts[j][1]);
    const order = g.index?.array;
    const count = order?.length ?? position.length / 3;
    for (let i = 0; i < count; i++) body.index[corner++] = to / 3 + (order ? order[i] : i);
    body.position.set(position, to);
    body.normal.set(normal, to);
    for (let i = 0; i < position.length; i += 3) colour.toArray(body.paint, to + i);
    to += position.length;
    g.dispose();
  }
  return body;
}

/** Every body in one buffer, placed round the axis as if the funnel stood upright; the shader leans it. */
export function lagrangeWreckGeometry() {
  const rand = seededUnit(0x51f15e);
  const make = wreckBodies(rand);
  const bodies = {};
  for (const name of Object.keys(VARIANTS)) bodies[name] = Array.from({ length: VARIANTS[name] }, (_, variant) => bakeBody(make[name](variant)));
  const pose = new THREE.Matrix4(), at = new THREE.Vector3(), size = new THREE.Vector3();
  const turn = new THREE.Quaternion(), euler = new THREE.Euler();
  const seats = wreckPlaces(rand).map(([name, r, angle, scale, yaw], i) => {
    const reach = scale * REACH[name];
    const y = Math.min(WRECK_CEILING_Y - reach, wellFloorAt(r) + 12 + reach + rand() ** 2 * 190);
    // Length along the way round, banked into the well.
    turn.setFromEuler(euler.set((rand() - 0.5) * 0.7, -angle - Math.PI / 2 + yaw, (rand() - 0.5) * 0.35, 'YXZ'));
    pose.compose(at.set(Math.cos(angle) * r, y, Math.sin(angle) * r), turn, size.setScalar(scale));
    return { body: bodies[name][i % VARIANTS[name]], m: pose.toArray(), scale, tone: 0.75 + rand() * 0.5, rate: 0.032 * (500 / r) ** 1.5, lean: -y * LEAN };
  });
  const count = seats.reduce((sum, seat) => sum + seat.body.position.length / 3, 0);
  const corners = seats.reduce((sum, seat) => sum + seat.body.index.length, 0);
  const Index = count > 65535 ? Uint32Array : Uint16Array;
  const order = new Index(corners);
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3);
  const paint = new Float32Array(count * 3), move = new Float32Array(count * 2);
  let v = 0, corner = 0;
  for (const { body, m, scale, tone, rate, lean } of seats) {
    const { position: p, normal: n, paint: c } = body;
    for (let i = 0; i < body.index.length; i++) order[corner++] = v + body.index[i];
    for (let i = 0; i < p.length; i += 3, v++) {
      for (let k = 0; k < 3; k++) {
        position[v * 3 + k] = m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k];
        normal[v * 3 + k] = (m[k] * n[i] + m[4 + k] * n[i + 1] + m[8 + k] * n[i + 2]) / scale;
        paint[v * 3 + k] = c[i + k] * tone;
      }
      move[v * 2] = rate;
      move[v * 2 + 1] = lean;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(order, 1));
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(paint, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(move, 2));
  return geometry;
}

// --- down the throat ---------------------------------------------------------------------------------

function fallingMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0xb9dcff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    toneMapped: false, fog: false,
  });
}

/**
 * Mount the well at `opts.x`, `opts.z`. `swallow` sends a stand-in for a lost hull down to the star.
 * `ride` lays a wake behind a load the core has hold of, read from the live body each frame.
 */
export function mountLagrangeWell(ctx, opts) {
  const group = new THREE.Group();
  group.name = 'space-arena-singularity';
  group.position.set(opts.x, 0, opts.z);
  const dust = ctx.own(dustTexture(256));
  const well = ctx.own(wellMaterial(dust));
  const wreck = ctx.own(wreckMaterial(dust));
  const wrecks = new THREE.Mesh(ctx.own(lagrangeWreckGeometry()), wreck);
  wrecks.name = 'space-arena-wrecks';
  const funnel = new THREE.Mesh(ctx.own(wellGeometry()), well);
  funnel.name = 'space-arena-well';
  funnel.renderOrder = 2;
  const falling = new THREE.InstancedMesh(ctx.own(new THREE.BoxGeometry(1, 0.5, 0.7)), ctx.own(fallingMaterial()), SWALLOW_POOL);
  falling.name = 'space-arena-swallowed';
  falling.renderOrder = 3;
  falling.count = 0;
  falling.visible = false;
  for (const mesh of [wrecks, funnel, falling]) {
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  ctx.root.add(group);

  const drops = Array.from({ length: SWALLOW_POOL }, () => ({ t: Infinity, x: 0, z: 0, scale: 0 }));
  const pose = new THREE.Object3D();
  let nextDrop = 0, flare = 0, rider = null, flash = 0;
  const wake = well.uniforms.uRide.value, path = well.uniforms.uPath.value, star = well.uniforms.uStar.value;

  const swallow = ({ x, z, scale } = {}) => {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const drop = drops[nextDrop];
    nextDrop = (nextDrop + 1) % SWALLOW_POOL;
    Object.assign(drop, { t: 0, x, z, scale: Math.max(8, Math.min(140, Number.isFinite(scale) ? scale : 30)) });
    falling.visible = true;
    return true;
  };

  const stepDrops = (dt, motionReduce, flashReduce) => {
    // Keep the circular pool's order while submitting only the hulls still falling.
    let live = 0;
    for (let i = 0; i < SWALLOW_POOL; i++) {
      const drop = drops[i];
      const before = drop.t;
      drop.t += dt;
      const u = Math.min(1, drop.t / SWALLOW_S), fall = u * u * (WELL_DEPTH_WU - 60);
      if (u < 1) {
        const side = (1 - u) ** 2;
        pose.position.set(drop.x * side, -fall, drop.z * side + fall * LEAN);
        pose.lookAt(group.position.x, -WELL_DEPTH_WU, group.position.z + WELL_DEPTH_WU * LEAN);
        const stretch = motionReduce ? 1 : 1 + u * 5;
        pose.scale.set(drop.scale * 0.7, drop.scale * 0.5, drop.scale * stretch);
        pose.updateMatrix();
        falling.setMatrixAt(live++, pose.matrix);
      } else if (before < SWALLOW_S && !flashReduce) flare = 1;
    }
    falling.count = live;
    falling.visible = live > 0;
    if (live && falling.boundingSphere) falling.computeBoundingSphere();
    publishDynamicPrefix(falling.instanceMatrix, live);
  };

  const stepWake = (dt, center) => {
    flash = Math.max(0, flash - dt * 2.5);
    if (rider) {
      const x = rider.pos.x - center.x - opts.x, z = rider.pos.z - center.z - opts.z;
      const angle = Math.atan2(z, x), step = Math.atan2(Math.sin(angle - wake.x), Math.cos(angle - wake.x)) * wake.z;
      const off = Math.hypot(x, z) - lagrangeRidePath(path.x, wake.y + step);
      // Dead, turned back, or knocked off the path: the wake goes out where it lies.
      if (rider.alive === false || step < -0.02 || Math.abs(off) > 90 || wake.y + step >= TAU) rider = null;
      else { wake.x = angle; wake.y += step; path.y = off; }
    }
    wake.w += ((rider ? 1 : 0) - wake.w) * Math.min(1, dt * 6);
    if (wake.w < 0.004) wake.w = 0;
  };

  // It grows into each meal rather than jumping, and beats faster the fuller it is.
  let beat = 0;
  const stepStar = (dt, fill, swell, calm, flashReduce) => {
    star.x += (fill - star.x) * Math.min(1, dt * (fill < star.x ? 9 : 3));
    star.y = Math.max(0, swell);
    if (star.z > 0) star.z = star.z >= 1.25 ? 0 : star.z + dt * LAGRANGE_STAR.frontSpeed / LAGRANGE_STAR.reach;
    beat += dt * (1 + 5 * star.x);
    const throb = calm ? 0 : Math.max(0, Math.sin(beat)) ** 6 * star.x * 0.35;
    well.uniforms.uThroat.value = lagrangeStarThroat(star.x) / MOUTH_WU;
    well.uniforms.uFlare.value = star.z > 0 ? (flashReduce ? 0.4 : 1.2) * (1.25 - star.z) : flare + flash * 0.4 + throb;
  };

  ctx.addFrame((dt, { motionReduce = false, flashReduce = false, center, starFill = 0, starSwell = -1 } = {}) => {
    const step = dt * (motionReduce ? 0.25 : 1);
    well.uniforms.uClock.value += step;
    wreck.uniforms.uClock.value += step;
    flare = Math.max(0, flare - dt * 2);
    stepStar(dt, starFill, starSwell, motionReduce || flashReduce, flashReduce);
    if (falling.visible) stepDrops(dt, motionReduce, flashReduce);
    if (rider || wake.w > 0 || flash > 0) stepWake(dt, center);
  });

  return {
    group, swallow,
    /** The core has hold of this live body, let go `from` out and going round `way`. */
    ride(body, { from, way }, center) {
      if (!body?.pos) return;
      rider = body;
      path.set(from, 0);
      wake.set(Math.atan2(body.pos.z - center.z - opts.z, body.pos.x - center.x - opts.x), 0, way, 0);
    },
    /** How full it looks, for the room's light. */
    glow: () => star.x + Math.max(0, star.y) * 1.2,
    /** It has let go of everything. */
    burst() { star.z = 0.02; },
    /** It has been thrown on. */
    slung() { flash = 1; },
  };
}

/** Both programs and the falling hull, for the loading table. */
export function addLagrangeWellPrecompile(add) {
  const dust = dustTexture(4);
  const wreck = new THREE.BoxGeometry(1, 1, 1);
  const count = wreck.getAttribute('position').count;
  wreck.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  wreck.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  const well = new THREE.PlaneGeometry(1, 1);
  well.setAttribute('aWell', new THREE.BufferAttribute(new Float32Array(16), 4));
  add('SF_Precompile_LagrangeWell', well, wellMaterial(dust));
  add('SF_Precompile_LagrangeWrecks', wreck, wreckMaterial(dust));
  add('SF_Precompile_LagrangeSwallowed', new THREE.BoxGeometry(1, 0.5, 0.7), fallingMaterial(), { instanced: true });
}
