// The Wreck Cathedral is solid in Ceres. Cryo has two separated halves and a
// working Forge between them. Build the cut hull against the actual wall faces.
// In particular, never fit a complete derelict across the flying aisle.
import * as THREE from 'three';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { BOW_LENS_FALLOFF } from '../localLightShader.js';
import { RIB_TENTHS, RIB_FACES } from './convoyRib.generated.js';
import { hangBlackSun } from './cryoBlackSun.js';

const SKIN = 'assets/background/cryo-treatment-bay.webp';
const WALL = [0.003, 0.506, 0.997, 0.996];
const WALK = [0.003, 0.005, 0.997, 0.492];
const DUCT = [0.009, 0.651, 0.287, 0.99];
const STEEL = [0.298, 0.208, 0.982, 0.46];
const SKIRT = [0.338, 0.224, 0.997, 0.394];
const POD = [0.401, 0.517, 0.606, 0.954];
const GRATE = [0.01, 0.455, 0.992, 0.492];
const SILL = [0.005, 0.376, 0.993, 0.489];
const DECK = -32;
const SOUTH = 1, NORTH = -1;

export function cathedralHull(piece) {
  const structure = piece.toys?.[0]?.spaceStructure;
  return structure === 'cathedral' || structure === 'cathedral-wall';
}

// color.x is painted value, .y is lamp output (negative for the emergency
// circuit), .z selects the roof cutaway. Shafts use the same program and
// a second, additive draw. All dimensions are in the split hull's frame.
function batch(uvScale = 1) {
  const xyz = [], color = [], uv = [], index = [];
  return {
    vertex(x, y, z, u, v, value, glow, roof) {
      xyz.push(x, y, z);
      color.push(value, glow, roof);
      uv.push(u * uvScale, v);
    },
    get offset() { return xyz.length / 3; },
    index,
    finish() {
      const mesh = new THREE.BufferGeometry();
      mesh.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
      mesh.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      mesh.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      mesh.setIndex(index);
      mesh.computeVertexNormals();
      mesh.computeBoundingSphere();
      return mesh;
    },
  };
}

function buildHull(level) {
  const steel = batch(.5), shafts = batch();
  const hull = level.setpieces.find(p => p.toys[0]?.spaceStructure === 'cathedral');
  const plate = level.setpieces.find(p => p.toys[0]?.spaceStructure === 'cathedral-wall');
  const wall = hull.toys[0].levelBox;
  const span = wall.hx;
  const opening = Math.abs(hull.toys[0].pos.z - hull.prop.z) - wall.hz;
  const support = plate.toys[0].levelBox;
  const box = new THREE.BoxGeometry();
  const point = new THREE.Vector3(), size = new THREE.Vector3(), orientation = new THREE.Euler();
  const quaternion = new THREE.Quaternion(), model = new THREE.Matrix4();
  function block(x, y, z, w, h, d, tile = STEEL, value = 1, roll = 0, tilt = 0, glow = 0, roof = 0) {
    quaternion.setFromEuler(orientation.set(roll, 0, tilt));
    model.compose(point.set(x, y, z), quaternion, size.set(w, h, d));
    const first = steel.offset;
    const [u, v, U, V] = tile;
    for (let i = 0; i < box.attributes.position.count; i++) {
      point.fromBufferAttribute(box.attributes.position, i).applyMatrix4(model);
      steel.vertex(point.x, point.y, point.z,
        u + (U - u) * box.attributes.uv.getX(i), v + (V - v) * box.attributes.uv.getY(i), value, glow, roof);
    }
    for (const j of box.index.array) steel.index.push(first + j);
  }
  // Deep perforated webs turned up and out by the break. Strong and
  // repeated in profile, irregular where the old roof has torn through.
  function arch(x, side, row, reach, rake) {
    const start = steel.offset;
    for (let i = 0; i < RIB_TENTHS.length; i += 3) {
      const h = RIB_TENTHS[i + 1] / 10 + 34;
      const w = -RIB_TENTHS[i + 2] / 10;
      const tip = Math.max(0, h / 72);
      const X = x - side * RIB_TENTHS[i] * 0.22 + tip * tip * rake;
      const Y = 15 + h * reach;
      const Z = side * (opening + 0.86 * w - Math.max(0, h - 37) * 2.73);
      steel.vertex(X, Y, Z, 0.011 + w * 0.023, 0.132 + h * 0.0049, row % 3 ? 1.15 : 1.8, 0, 1);
    }
    for (const j of RIB_FACES) steel.index.push(start + j);
  }
  // Fixed light geometry leans into the passage. Two crossing soft sheets
  // put the scatter in space even when viewed across a broken bulkhead.
  function lamp(x, side) {
    const z = side * (opening - 50);
    block(x, 54, z, 32, 3.6, 11, SILL, 1.28, 0, 0, 0, 1);
    for (let i = -1; i <= 1; i += 2) {
      block(x + 12 * i, 61, z + side * 19, 1.6, 2, 49, STEEL, 1.4, -side * 0.32, 0, 0, 1);
      block(x, 52, z + i * 2.2, 27, 1.7, 1.15, GRATE, 1, 0, 0, 5.5, 1);
    }
    for (let axis = 0; axis < 2; ++axis) {
      const b = shafts.offset;
      for (const y of [0, 1]) for (const s of [-1, 1]) {
        const width = s * (axis ? 22 + y * 46 : 9 + y * 47);
        shafts.vertex(x + width * axis, 51 - y * 86, z + (1 - axis) * width - y * side * 29,
          0.5 + s * 0.5, y, -1, 0, 1);
      }
      shafts.index.push(b,b+1,b+2, b+1,b+3,b+2, b,b+2,b+1, b+1,b+2,b+3);
    }
  }
  // Loose cabling between the paired stringers. Small sectional tubes are
  // indexed into the steel, including the ends torn free at the breach.
  function cable(x, y, z, run, drop, sag, width, side) {
    const start = steel.offset;
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      const dy = drop + 4 * sag * (2*t - 1);
      const inv = 1 / Math.hypot(run, dy);
      for (let j = 0; j < 5; j++) {
        const w = width * Math.sin(2 * Math.PI * j / 5);
        steel.vertex(x + run * t - dy * w * inv, y + drop*t - 4*sag*t*(1-t) + run*w*inv,
          z + width * Math.cos(2 * Math.PI * j / 5) - side * 8*t*(1-t),
          0.29 + t*0.34, 0.29 + 0.025*j, 0.62, 0, 1);
        if (i === 0) continue;
        const a = start + (i-1)*5 + j, b = start + (i-1)*5 + (j+1)%5;
        steel.index.push(a, a+5, b, b, a+5, b+5);
      }
    }
  }
  // Uneven growth inside two open bays. The foot is black against the
  // decking. Only the broken facets of the fine ends give off light.
  function spines(x, side) {
    for (let n = 0; n < 21; n++) {
      const start = steel.offset;
      const h = 6 + 12 * (0.5 + 0.5 * Math.sin(n * 1.6));
      const dx = Math.sin(n * 8.3) * 12;
      const z = side * (86 + 14 * Math.cos(n * 2.2));
      const u = x + 24 * Math.sin(n * 5.1);
      for (let i = 0; i < 3; ++i) {
        const t = i * 0.5, width = 2.3 - 2.23*t;
        for (let j = 0; j < 4; j++) {
          steel.vertex(u + dx*t*t + width*Math.cos(j*Math.PI/2), DECK - 3 + h*t,
            z - side * (12*t*t + width*Math.sin(j*Math.PI/2)), t, 0.1*j, 0.18, -6 - t*t, 0);
          if (!i) continue;
          const a = start + (i-1)*4 + j, b = start + (i-1)*4 + (j+1)%4;
          if (side > 0) steel.index.push(a,b,a+4,b,b+4,a+4);
          else steel.index.push(a,a+4,b,b,a+4,b+4);
        }
      }
    }
  }
  // A flanged receiver overlaps the drill's lower tip at y=-15. The base
  // stays below the ship and leaves a dark shadow in the deck grating.
  block(0, DECK + 1, 0, 38, 2, 38, DUCT, 0.42);
  block(0, DECK + 4.5, 0, 24, 6, 24, SILL, 0.63);
  const socket = [[-25, 10], [-23, 8.8], [-22, 5.5], [-17, 4.5], [-15, 5.6],
    [-14, 5.6], [-13, 4.6], [-13, 2.1], [-16, 1.3]];
  for (let j = 1; j < socket.length; ++j) {
    const start = steel.offset;
    for (let i = 0; i <= 16; ++i) {
      const a = i * Math.PI / 8;
      for (const k of [j-1, j]) {
        const [y, r] = socket[k];
        steel.vertex(Math.cos(a)*r, y, Math.sin(a)*r, 0.006 + i*0.061, 0.46 + (k-j)*0.04,
          j === 3 ? 1.5 : 0.78, j === 5 ? -2.3 : 0, 0);
      }
      const n = start + i * 2;
      if (i) steel.index.push(n-2, n-1, n, n-1, n+1, n);
    }
  }
  for (const direction of [NORTH, SOUTH]) for (const edge of [NORTH, SOUTH]) {
    block(14*direction, DECK+6, 14*edge, 3.2, 9, 3.2, DUCT, 1.1, 0, direction * 0.36);
    block(12*direction, DECK+10.5, 14*edge, 2.7, 0.65, 2.7, GRATE, 1, 0, 0, -1.4);
    // The amber approach lamps are suspended from the remains of the
    // pressure doors. Nothing along these spars reaches the flying aisle.
    block(268*direction, 37, 94*edge, 88, 3.5, 6, SILL, 1.25, 0, 0, 0, 1);
    block(297*direction, 37, 87*edge, 28, 2.1, 16, GRATE, 1.1, 0, 0, 0, 1);
    block(265*direction, 46, 100*edge, 82, 2.7, 5, STEEL, 1.2, 0, -direction * 0.28, 0, 1);
    // Split frame at the mouth. The lower rails plunge into the frozen shelf.
    const x = direction * (span - 14);
    const z = edge * (opening + 17);
    block(x, -11, z, 24, 132, 32, WALL, 0.93);
    block(x + direction * 12, -18, z, 4, 112, 19, POD, 1.24);
    block(x, -50, edge * 87, 32, 51, 49, DUCT, 0.6, -edge * 0.62);
    block(x, -46, edge * 31, 28, 23, 64, SILL, 0.62);
    block(x + direction * 9, -40, edge * 45, 34, 4, 88, GRATE, 1.29);
    for (let i = 0; i < 5; i++) {
      block(x + direction * 14, -28 - i * 5, edge * 111, 2.2, 1.2, 27, DUCT, 1.44);
    }
  }
  // Cold vapour at the two openings. Single-sided sheets face inwards,
  // attenuating the far rim in chase. Their ends fall away at the crossing.
  for (const side of [NORTH, SOUTH]) {
    const b = shafts.offset;
    for (const y of [0, 1]) for (const s of [-1, 1]) {
      shafts.vertex(side*(span+12), -32 + y*170, side*s*opening, 0.5+s*0.5, y, -2, 0, 1);
    }
    shafts.index.push(b,b+1,b+2, b+1,b+3,b+2);
  }
  // A single stained drain. Other plates take a clean cut of the same
  // steel. A whole starboard bay is gone, showing the ice beneath it.
  const bay = span / 3;
  const depth = opening * 0.5;
  for (const side of [NORTH, SOUTH]) {
    const z = side * opening;
    block(0, -10, z + side * (support.hz + wall.hz), 2 * support.hx, 31, 2 * (support.hz - wall.hz), WALL, 1.15);
    block(0, 7.6, z + side * (support.hz + wall.hz), support.hx * 2, 4.6, 2 * (support.hz - wall.hz), SKIRT, 1.8);
    for (let j = 0; j < 6; j++) {
      const x = (j - 2.5) * bay;
      const ruptured = side === NORTH ? j === 1 : j === 4;
      const weight = 0.76 + 0.24 * Math.cos(x * 0.078 + side);
      const mid = z + side * 40;
      block(x, -12, z + side * (wall.hz + 5.5), bay - 0.06, 49, 2 * wall.hz - 11, DUCT, 0.7);
      if (!ruptured) {
        block(x, 28, mid, bay - 1, 76, 60, j % 3 === 1 ? DUCT : WALL, 1.36);
        block(x, 67.2, mid, bay - 1, 5, 64, SILL, 1.8);
        block(x, 39, z + side * 7, bay - 3, 2, 9, GRATE, 1.62);
      } else {
        spines(x, side);
        cable(x-58, 66, z - side*4, 114, -9, 21, 1.35, side);
        cable(x-58, 67, z - side*6, 114, -8, 22, 0.42, side);
        cable(x-39, 57, z - side*7, 16, -34, 7, 0.63, side);
        block(x - 17, 18, mid, 45, 77, 47, DUCT, 1.01, side * 0.20, 0.15);
        for (let shard = 0; shard < 8; ++shard) {
          const tip = 23 + 39 * Math.cos(shard * 1.76);
          block(x + 10 + shard * 3.4, 26, z + side * (15 + shard * 3.9), 1.3, 71 + tip, 2.2, STEEL, 1.1,
            side * (0.23 + shard * 0.02), Math.sin(shard * 0.83) * 0.23);
        }
      }
      block(x, -23, z + side * 6, bay - 1, 26, 11, GRATE, 1.1);
      block(x, -7, z + side * 2.76, bay - 0.6, 5.5, 5.5, SILL, 1.5);
      block(x, -1, z + side * 5.2, bay - 0.3, 5, 10.4, SILL, 1.37);
      block(x, 2, z + side * 6.05, bay - 1, 2.4, 8, GRATE, 1.33);
      if (j % 3 !== 0) {
        const u = x + side * 6;
        block(u, 17, z + side * 6.1, 13.4, 26, 8, POD, 1.7);
        for (const band of [-1, 1]) {
          block(u, 17 + band*11, z + side*5.6, 15.6, 1.2, 9.9, SILL, 1.9);
          block(u + band*7, 17, z + side*3, 1.6, 21, 4, DUCT, 1.3);
        }
        block(u, 31, z + side*4.5, 6.2, 0.58, 2.1, GRATE, 1, 0, 0, ruptured ? 0 : 1.8);
      }
      // Recessed maneuvering lights lead to the live Forge.
      const heat = (j === 2 || j === 3);
      block(x, -4.2, z + side * 0.98, heat ? 17 : 4, 0.78, 1, GRATE, 1, 0, 0, heat ? -3.5 : 1.8);
      for (let k = 0; k < 2; k++) {
        if (ruptured && k === 1) continue;
        const cut = x + (k - 0.5) * bay * 0.5;
        block(cut, 19, z + side * 6, 5.4, 91 * weight, 10.9, DUCT, 1.2);
        block(cut, 1, z + side * 0.65, 6, 24, 1.2, STEEL, 1.9);
        arch(cut, side, j + k, (ruptured ? 0.65 : 1.36) + 0.11 * Math.sin(cut), ruptured ? -42 : 6 * Math.sin(cut));
      }
      const stained = side === SOUTH && j === 2;
      for (let k = 0; k < 2; ++k) {
        if (ruptured && k === 1) continue;
        const tile = stained && !k ? WALK : (k ? SKIRT : STEEL);
        block(x, DECK - 3, side * (k + 0.5) * depth, bay - 0.68, 6, depth - 0.65, tile, 0.88);
      }
      block(x, DECK + 0.5, side * 65, bay - 0.6, 2, 8, GRATE, 0.83);
      block(x, DECK + 0.6, side * 74, bay - 0.6, 2.4, 4, SILL, 1.5);
      if (j === (side > 0 ? 1 : 0) || j === (side > 0 ? 5 : 3)) lamp(x, side);
    }
  }
  hangBlackSun(steel, block, span, opening, DECK);
  box.dispose();
  return { steel: steel.finish(), shafts: shafts.finish() };
}

// Steel is in the cold return from the ice. The remaining working lamps
// throw oblique pools across the walkway. A sick ballast dims smoothly,
// and its light shaft, housing and reflection all lose power together.
function bayMaterial(map, lamp, scatter) {
  return new THREE.ShaderMaterial({
    name: scatter ? 'SF_Cryo_LampDust' : 'SF_Cryo_Cathedral',
    transparent: scatter, depthWrite: !scatter, toneMapped: false, fog: false,
    uniforms: {
      uBaySkin: { value: map },
      uClock: { value: 0 },
      uBowSource: { value: lamp?.position ?? new THREE.Vector3() },
      uBowTarget: { value: lamp?.target?.position ?? new THREE.Vector3(1, 0, 0) },
      uBowGain: { value: 0 },
    },
    vertexShader: /* glsl */`
      attribute vec3 color;
      varying vec4 vBay;
      varying vec4 vSkin;
      varying vec4 vEye;
      varying vec3 vFace;
      uniform float uClock;
      void main() {
        float phase = sin(uClock * 0.72 + 1.1);
        float fault = smoothstep(0.34, 0.99, phase);
        float ballast = 1.0 - fault * fault * 0.87;
        vBay = vec4(position, ballast);
        vSkin = vec4(uv, color.x, color.y);
        vEye = modelViewMatrix * vec4(position, 1.0);
        vFace = normalMatrix * normal;
        gl_Position = projectionMatrix * vEye;
        // Overhead sees a cross section through the cut stringers, while a
        // pilot looking along the aisle sees the vaulted ribs over the ship.
        if (color.z > 0.5 && abs(viewMatrix[1][2]) > 0.64) gl_Position = vec4(2.0, 0.0, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uBaySkin;
      uniform float uClock, uBowGain;
      uniform vec3 uBowSource, uBowTarget;
      varying vec4 vBay;
      varying vec4 vSkin;
      varying vec4 vEye;
      varying vec3 vFace;
      void main() {
        vec3 p = vBay.xyz;
        vec3 cold = vec3(0.5, 0.92, 1.0);
        float distanceToEye = length(vEye.xyz);
        float mist = (1.0 - smoothstep(0.25, 0.61, abs(viewMatrix[1][2])))
          * smoothstep(75.0, 630.0, distanceToEye);
        if (vSkin.z < -1.5) {
          float vapor = smoothstep(0.0,0.13,vSkin.y) * (1.0 - smoothstep(0.19,0.71,vSkin.y));
          float fade = smoothstep(32.0, 195.0, -vEye.z);
          gl_FragColor = vec4(vec3(0.009,0.029,0.043), 0.82 * vapor * fade);
        } else if (vSkin.z < 0.0) {
          float t = vSkin.y;
          float crossRay = abs(2.0 * vSkin.x - 1.0);
          float streak = 0.72 + 0.28 * sin(25.0 * vSkin.x + t + 0.22 * uClock);
          float edge = 1.0 - smoothstep(0.05, 1.0, crossRay);
          float f = 1.0 - smoothstep(0.0, 1.0, t);
          float live = p.x < -85.0 && p.z > 0.0 ? vBay.w : 1.0;
          float glow = edge * f * live * streak * (1.0 - mist) * smoothstep(3.0, 28.0, distanceToEye);
          gl_FragColor = vec4(cold * (0.26 + f * 0.97), 0.40 * glow);
        } else {
          vec3 texel = texture2D(uBaySkin, vSkin.xy).rgb;
          vec3 face = normalize(vFace);
          vec3 eye = -vEye.xyz / max(0.01, distanceToEye);
          float up = dot(face, viewMatrix[1].xyz);
          // The four hot zones are locked to the lamp housings. Smooth
          // analytic falloff keeps the dark seam between successive bays.
          vec2 lane = min(abs(p.xx - vec2(-130.0, -216.67)), abs(p.xx - vec2(216.67, 43.33)));
          float ballast = mix(vBay.w, 1.0, smoothstep(-48.0, 74.0, p.x));
          float live = p.z > 0.0 ? ballast : 1.0;
          vec2 dx = lane / 63.0;
          vec2 dz = (p.z + vec2(-1.0, 1.0) * (31.0 + (p.y + 32.0) * 0.35)) / 73.0;
          vec2 falloff = 1.0 - smoothstep(0.05, 1.0, dx*dx + dz*dz);
          float pool = dot(falloff, vec2(ballast, 1.0));
          float stall = live * (1.0 - smoothstep(0.0, 62.0, p.z > 0.0 ? lane.x : lane.y))
            * smoothstep(75.0, 115.0, abs(p.z));
          float rim = 1.0 - clamp(dot(face, eye), 0.0, 1.0);
          float raised = smoothstep(-23.0, 46.0, p.y);
          float frost = max(0.0, dot(face, mat3(viewMatrix) * vec3(0.64,0.55,-0.53)));
          vec3 light = vec3(0.14,0.28,0.37) * (0.47 + raised * 0.64 + frost * 1.4);
          light += cold * (pool * (0.42 + max(0.0, up) * 3.9) + stall * (1.04 + frost));
          light += vec3(1.54,0.43,0.072) * (1.0 - smoothstep(12.0, 113.0, length(p)));
          float spores = 0.72 + 0.28 * sin(1.33*uClock + p.x*0.08);
          float breach = 1.0 - smoothstep(12.0, 71.0, length(vec3(abs(p.x)-130.0, p.y+18.0, abs(p.z)-86.0)));
          if (p.x*p.z > 0.0) light += vec3(0.33,0.26,1.51) * spores * breach;
          float shine = 0.017 * rim * rim * (0.6 + frost + pool * 2.0);
          // Light from the seized hoist. A working tube over the door
          // catches the wet rust on just one tread instead of tinting the room.
          float eyelight = 0.83 + 0.17 * sin(.86*uClock);
          float lift = 1.0 - smoothstep(15.0, 92.0, length(p-vec3(19.,61.,0.)));
          light += vec3(1.21,.084,.039) * lift * lift * eyelight;
          vec3 hatch = (p - vec3(-174., 13., 109.)) / vec3(38., 53., 60.);
          light += vec3(.81,.94,1.) * (1.0 - smoothstep(.1, 1., dot(hatch,hatch)));
          if (uBowGain > 0.0 && abs(viewMatrix[1][2]) < 0.64) {
            vec3 sfLensRay = (viewMatrix * vec4(uBowSource,1.0)).xyz - vEye.xyz;
            vec3 sfLensAxis = normalize(mat3(viewMatrix) * (uBowSource - uBowTarget));
            ${BOW_LENS_FALLOFF}
            float reach = smoothstep(2.0,24.0,sfLensDepth) * (1.0 - smoothstep(46.0,${LOOK_HEADLIGHT.range.toFixed(1)},sfLensDepth));
            float spot = sfLens * reach * max(0.0,dot(face,sfLensRay)/max(1.0,sfLensDepth)) * uBowGain;
            light += vec3(3.0,4.3,4.8) * spot;
            shine += 0.085 * spot * rim * rim;
          }
          vec3 paint = texel * light * vSkin.z + cold * shine * smoothstep(0.018,0.15,texel.g);
          if (vSkin.w <= -8.0) {
            paint += vec3(2.1, .058, .014) * eyelight * (-vSkin.w - 8.);
          } else if (vSkin.w <= -6.0) {
            vec3 violet = mix(vec3(0.042,0.42,1.0), vec3(0.45,0.051,0.98), 0.52 + 0.46*sin(p.x*0.29));
            float tip = -vSkin.w - 6.0;
            paint = vec3(0.002,0.009,0.021) + violet * spores * (tip*tip*tip*3.8 + rim*rim*0.32);
          } else paint += vec3(1.0,0.26,0.035) * max(0.0,-vSkin.w) + cold * live * max(0.0,vSkin.w);
          gl_FragColor = vec4(mix(paint, vec3(0.011,0.04,0.055), mist * 0.81), 1.0);
        }
        #include <colorspace_fragment>
      }`,
  });
}

export function mountCryoCathedral(ctx, level, lamp) {
  const neutral = ctx.own(new THREE.DataTexture(new Uint8Array([24, 30, 34, 255]), 1, 1));
  neutral.needsUpdate = true;
  const { steel, shafts } = buildHull(level);
  const metal = ctx.own(bayMaterial(neutral, lamp, false));
  const dust = ctx.own(bayMaterial(neutral, lamp, true));
  const island = level.islands.cathedral;
  for (const [geometry, material] of [[steel, metal], [shafts, dust]]) {
    const mesh = new THREE.Mesh(ctx.own(geometry), material);
    mesh.name = material.name;
    mesh.position.set(island.x, 0, island.z);
    ctx.root.add(mesh);
  }
  ctx.addFrame((dt, tick) => {
    if (!tick.flashReduce && !tick.motionReduce) metal.uniforms.uClock.value += dt;
    dust.uniforms.uClock.value = metal.uniforms.uClock.value;
    metal.uniforms.uBowGain.value = (lamp?.intensity || 0) / LOOK_HEADLIGHT.intensity;
  });
  return ctx.loadSurface(SKIN, 4).then(map => {
    if (map) dust.uniforms.uBaySkin.value = metal.uniforms.uBaySkin.value = map;
  });
}

export function addCryoCathedralPrecompile(add) {
  const box = new THREE.BoxGeometry();
  box.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72), 3));
  add('SF_Precompile_CryoCathedral', box, bayMaterial(new THREE.DataTexture(), null, false));
}
