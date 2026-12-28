// The Wreck Cathedral is solid in Ceres. Cryo has two separated halves and a
// working Forge between them. Build the cut hull against the actual wall faces.
// In particular, never fit a complete derelict across the flying aisle.
import * as THREE from 'three';
import { emptyLightField, mountWreckLighting } from '../nocturne/wreckLightField.js';
import { WRECK_LIGHT_LAYOUTS } from '../nocturne/wreckLightLayout.js';
import { TUBE_SHADOW, tubeUniforms } from '../nocturne/tubeOcclusion.js';
import { bindProjectorShadow, emptyComparisonMap, PROJECTOR_SHADOW_GLSL } from '../nocturne/projectorShadow.js';
import { LOOK_HEADLIGHT } from '../../data/lookMoods.js';
import { BOW_VIEW_PROFILE } from '../localLightShader.js';
import { RIB_TENTHS, RIB_FACES } from './convoyRib.generated.js';
import { growColony, attend, COLONY_LIGHT } from './cryoBloom.js';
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

// color.x is paint, y is lamp output, z controls the roof cutaway.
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

export function buildHull(level) {
  const steel = batch(.5);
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
  // Physical fixtures. Their beams are integrated against the opaque depth.
  function lamp(x, side) {
    const z = side * (opening - 50);
    block(x, 54, z, 32, 3.6, 11, SILL, 1.28, 0, 0, 0, 1);
    for (let i = -1; i <= 1; i += 2) {
      block(x + 12 * i, 61, z + side * 19, 1.6, 2, 49, STEEL, 1.4, -side * 0.32, 0, 0, 1);
      block(x, 52, z + i * 2.2, 27, 1.7, 1.15, GRATE, 1, 0, 0, 5.5, 1);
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
  let eye;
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
      const recess = ruptured ? 8 : 5.5;
      block(x, -12, z + side * (wall.hz + recess), bay - 0.06, 49, 2 * (wall.hz - recess), DUCT, 0.7);
      if (!ruptured) {
        block(x, 28, mid, bay - 1, 76, 60, j % 3 === 1 ? DUCT : WALL, 1.36);
        block(x, 67.2, mid, bay - 1, 5, 64, SILL, 1.8);
        block(x, 39, z + side * 7, bay - 3, 2, 9, GRATE, 1.62);
      } else {
        eye = growColony(steel,x,side,opening,DECK) ?? eye;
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
      if (ruptured) {
        // The bulkhead rolled back. Sheared ends and iron only at the
        // jamb, leaving the two sets of teeth against a dark recess.
        for (const end of [-1,1]) {
          block(x+end*(bay/2-5),-3,z+side*6,9.5,18,11,SILL,1.25,0,end*-.16);
        }
        block(x,-10,z+side*15,bay-.02,52,3,side<0 ? DUCT : WALK,.38);
        block(x,DECK-11,z-side*17,bay-.23,4,63,DUCT,.53);
        for (let n=0;n<7;n++) {
          const sill = Math.sin(7.4*n);
          block(x-32+n*10.8,DECK-6+sill*2,z-side*23,2.1,3.2,48,SILL,.62,.23*sill,.08*sill);
        }
      } else {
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
          block(u, 31, z + side*4.5, 6.2, 0.58, 2.1, GRATE, 1, 0, 0, 1.8);
        }
      }
      // Recessed maneuvering lights lead to the live Forge.
      const heat = (j === 2 || j === 3);
      block(ruptured ? x+37 : x, -4.2, z + side * 0.98, heat ? 17 : 4, 0.78, 1, GRATE, 1, 0, 0, heat ? -3.5 : 1.8);
      for (let k = 0; k < 2; k++) {
        if (ruptured && k === 1) continue;
        const cut = x + (k - 0.5) * bay * (ruptured ? .86 : .5);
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
  return { steel: steel.finish(), eye };
}

// One opaque draw. Weathered steel borrows its surface gradient from the
// actual paint. Reflected tubes retain their length at a grazing angle.
function bayMaterial(map, lamp, field, depth) {
  const layout = WRECK_LIGHT_LAYOUTS.infirmary;
  return new THREE.ShaderMaterial({
    name: 'SF_Cryo_Cathedral',
    toneMapped: false, fog: false,
    uniforms: {
      uBaySkin: { value: map }, uClock: { value: 0 },
      uBowSource: { value: lamp?.position ?? new THREE.Vector3() },
      uBowTarget: { value: lamp?.target?.position ?? new THREE.Vector3(1,0,0) },
      uBowGain: { value: 0 }, uInstinct: { value: new THREE.Vector4(0,0,0,0) },
      uReflex: { value: new THREE.Vector2() },
      tShadow:{ value:map }, tShadowCompare:{ value:depth }, uShadowMatrix:{ value:new THREE.Matrix4() },
      uShadowTexel:{ value:new THREE.Vector2(1,1) }, uShadowBias:{ value:0 },
      uShadowEncoding:{ value:-1 }, uShadowReversed:{ value:0 },
      uWreckLight: { value: field.texture }, uCircuit: { value: field.gain },
      ...(field.volume?.shade ?? tubeUniforms()),
      uInfirmaryHalf: { value: new THREE.Vector3(...layout.half) },
      uInfirmaryCenter: { value: new THREE.Vector3(...layout.center) },
    },
    vertexShader: /* glsl */`
      attribute vec3 color;
      uniform vec2 uReflex;
      varying vec3 vBay, vEye, vFace;
      varying vec4 vSkin;
      void main() {
        vBay = position;
        vSkin = vec4(uv,color.xy);
        // The living socket recoils into the wall. Fold the spur tips
        // over the eye first, then draw the long roots back under the
        // sill. Never move the empty moult, the steel or the cornea.
        vec3 bent = normal;
        if (color.y > -7. && color.y < -6. && position.z < 0.) {
          vec2 radial = position.xy - vec2(-130.,5.);
          float joint = 1.-smoothstep(12.,29.,length(radial));
          float pull = joint * uReflex.x;
          float root = (1.-smoothstep(-30.,-12.,position.y))*uReflex.y;
          vBay.xy -= radial*(.31*pull+.076*root);
          vBay.z -= 1.78*pull + 3.6*root;
          bent.xy += radial * (.029*pull*bent.z);
        }
        vec4 eye = modelViewMatrix * vec4(vBay,1.0);
        vEye = eye.xyz;
        vFace = normalMatrix * bent;
        gl_Position = projectionMatrix * eye;
        if (color.z > 0.5 && abs(viewMatrix[1][2]) > 0.64) gl_Position = vec4(2.,0.,0.,1.);
      }`,
    fragmentShader: /* glsl */`
      #include <packing>
      uniform sampler2D tShadow;
      uniform highp sampler2DShadow tShadowCompare;
      uniform mat4 uShadowMatrix;
      uniform vec2 uShadowTexel;
      uniform float uShadowBias, uShadowEncoding, uShadowReversed;
      ${PROJECTOR_SHADOW_GLSL}
      uniform sampler2D uBaySkin;
      uniform highp sampler3D uWreckLight;
      uniform vec3 uInfirmaryCenter, uInfirmaryHalf;
      uniform vec4 uCircuit;
      ${TUBE_SHADOW}
      uniform float uClock, uBowGain;
      uniform vec3 uBowSource, uBowTarget;
      varying vec3 vBay, vEye, vFace;
      varying vec4 vSkin;

      // Cut the roof away for the overhead view, never the illumination.
      // Both surfaces share the projector and depth map. Reject the back
      // of a rib, out-of-range steel and cone misses before the lens math.
      float bayLamp(vec3 n, vec3 face, out vec3 l) {
        l = vec3(0.);
        if (uBowGain <= 0.) return 0.;
        vec3 sfLensRay = (viewMatrix*vec4(uBowSource,1.)).xyz-vEye;
        float d2 = dot(sfLensRay,sfLensRay);
        if (d2 < 1. || d2 >= ${(LOOK_HEADLIGHT.range**2).toFixed(1)} || dot(face,sfLensRay) <= 0.) return 0.;
        vec3 sfLensAxis = normalize(mat3(viewMatrix)*(uBowSource-uBowTarget));
        float sfLensDepth = dot(sfLensRay,sfLensAxis);
        float inv = inversesqrt(d2);
        float cone = smoothstep(${Math.cos(LOOK_HEADLIGHT.angle).toFixed(7)},
          ${Math.cos(LOOK_HEADLIGHT.angle*(1-LOOK_HEADLIGHT.penumbra)).toFixed(7)},sfLensDepth*inv);
        if (cone <= 0.) return 0.;
        ${BOW_VIEW_PROFILE}
        l = sfLensRay * inv;
        float reach = smoothstep(1.,17.,sfLensDepth)*(1.-smoothstep(70.,${LOOK_HEADLIGHT.range.toFixed(1)},d2*inv));
        float falloff = reach * cone * sfLens * uBowGain/(.53+.0025*sfLensDepth);
        if (falloff > .002 && uShadowEncoding > -.5) {
          vec3 hit = cameraPosition + (vEye+n*.27)*mat3(viewMatrix);
          falloff *= mix(.045,1.,shadowVisibility(hit));
        }
        return falloff;
      }
      ${COLONY_LIGHT}
      vec3 hammeredFace(vec3 n, float h) {
        vec3 dx = dFdx(vEye), dy = dFdy(vEye);
        vec3 across = cross(dy,n), along = cross(n,dx);
        float area = dot(dx,across);
        vec3 dh = across*dFdx(h) + along*dFdy(h);
        return normalize(max(.00001,abs(area))*n - sign(area)*dh);
      }
      float tube(vec2 delta, float rough) {
        vec2 d = max(abs(delta)-vec2(12.,1.4),vec2(0.));
        d /= vec2(17.,9.)*rough;
        return 1./(1.+dot(d,d));
      }
      void main() {
        vec3 p = vBay;
        if (vSkin.w > -8. && vSkin.w <= -6.) {
          gl_FragColor=vec4(colonyPaint(),1.);
          #include <colorspace_fragment>
          return;
        }
        vec3 texel = texture2D(uBaySkin,vSkin.xy).rgb;
        float steel = dot(texel,vec3(.27,.59,.14));
        float distanceToEye = length(vEye);
        vec3 eye = -vEye / max(.01,distanceToEye);
        vec3 n = normalize(vFace);
        vec3 face = hammeredFace(n, sqrt(max(steel,.001))*.33);
        vec3 worldFace = face*mat3(viewMatrix);
        vec3 cold = vec3(.61,.88,1.02);
        float rim = 1.-clamp(dot(face,eye),0.,1.);
        float grazing = rim*rim*rim;
        float patrol = uCircuit.y;
        float live = p.x < -85. && p.z > 0. ? patrol : 1.;
        float up = dot(n,viewMatrix[1].xyz);
        // Sample a few centimetres beyond a half-voxel on the visible
        // side. This keeps the dark back of a bulkhead from bleeding in.
        vec3 atlasUv = (p - uInfirmaryCenter + 2.1*(n*mat3(viewMatrix))) / uInfirmaryHalf;
        vec4 field = texture(uWreckLight,atlasUv*.5+.5);
        vec3 irradiance = 8.*field.rgb*field.rgb*uCircuit.rgb;
        float hullShade = sfHull.w > 0. ? tubeShadow(p-uInfirmaryCenter) : 0.;
        irradiance *= 1.-.95*hullShade;
        float sky = mix(.25,field.a,uCircuit.a);
        float daylight = max(0.,dot(worldFace,vec3(.586,.750,-.308)));
        vec3 light = vec3(.041,.092,.13)*(.82+.38*up) +
          sky*vec3(.40,.72,.91)*(.16 + daylight*1.95);
        float lifted = .22+.78*clamp(worldFace.y*.84+.21,0.,1.);
        vec3 tubes = vec3(.78,1.02,1.16)*irradiance.r+vec3(.47,.95,.79)*irradiance.g;
        light += 2.95*tubes*lifted;
        light += vec3(1.8,.157,.063)*irradiance.b*(.36+.64*lifted);
        // Dim route lights survive a missing bake and keep the side
        // galleries identifiable when a pilot has switched off the lamp.
        float rail = 1.-smoothstep(0.,41.,length(vec2(abs(p.z)-110.,p.y-11.)));
        light += cold*(.49*rail+.15*(1.-uCircuit.a));
        float spores=.72+.28*sin(1.33*uClock+p.x*.08);
        float breach=1.-smoothstep(12.,71.,length(vec3(abs(p.x)-130.,p.y+18.,abs(p.z)-86.)));
        if (p.x*p.z>0.) {
          float reflected = p.x<0. ? .36 + .92*uInstinct.z : .22;
          light += vec3(.31,.18,1.34)*spores*breach*reflected;
          light += vec3(.06,.88,1.12)*uInstinct.x*(1.-smoothstep(9.,48.,length(p-vec3(-130.,5.,-110.))));
        }
        float lift=1.-smoothstep(12.,88.,length(p-vec3(19.,61.,0.)));
        light += vec3(1.22,.106,.023)*lift*lift*uCircuit.z;
        vec3 hatch=(p-vec3(-174.,13.,109.))/vec3(38.,53.,60.);
        light += vec3(.6,.8,.94)*(1.-smoothstep(.1,1.,dot(hatch,hatch)));
        float warmth=1.-smoothstep(6.,87.,length(p));
        light += vec3(1.05,.27,.034)*warmth;

        vec3 specular=cold*(.021+.067*sky+.025*daylight)*rim*rim;
        if(up>.62 && p.y<34.) {
          vec3 specRay=reflect(-eye,face)*mat3(viewMatrix);
          vec2 q=p.xz+specRay.xz*(51.-p.y)/max(.08,specRay.y);
          float k=.64+1.5*(1.-smoothstep(.018,.42,steel));
          float reflected = tube(q-vec2(-216.67,-60.),k)+patrol*tube(q-vec2(-130.,60.),k)
            + tube(q-vec2(43.33,-60.),k)+tube(q-vec2(216.67,60.),k);
          specular += cold*(.11+.45*grazing)*reflected*smoothstep(.05,.29,specRay.y)*(1.-.85*hullShade);
        }
        vec3 l;
        float falloff = bayLamp(n,face,l);
        if(falloff > 0.) {
          float contact=dot(face,l)*falloff;
          light+=vec3(1.8,2.29,2.55)*contact;
          float halfN=max(0.,dot(face,normalize(eye+l)));
          specular+=cold*(.12+.56*grazing)*contact*pow(halfN,26.);
        }
        vec3 paint=texel*light*vSkin.z+specular*smoothstep(.006,.12,steel);
        if(vSkin.w<=-8.) {
          paint+=vec3(2.1,.058,.014)*uCircuit.z*(-vSkin.w-8.);
        } else paint+=vec3(1.,.26,.035)*max(0.,-vSkin.w)+cold*live*max(0.,vSkin.w);
        gl_FragColor=vec4(paint,1.);
        #include <colorspace_fragment>
      }`,
  });
}

export function mountCryoCathedral(ctx, level, nocturne) {
  const lamp = nocturne?.playerHeadlight;
  const neutral = ctx.own(new THREE.DataTexture(new Uint8Array([24,30,34,255]),1,1));
  neutral.needsUpdate = true;
  const { steel, eye } = buildHull(level);
  const island = level.islands.cathedral;
  const field = ctx.own(mountWreckLighting(nocturne?.content,'infirmary',ctx.root,island));
  const depth = ctx.own(emptyComparisonMap());
  const metal = ctx.own(bayMaterial(neutral,lamp,field,depth));
  const mesh = new THREE.Mesh(ctx.own(steel),metal);
  // Bind after the shadow pass, including the first frame and after a
  // resolution change. A switched-off light cannot retain a stale map.
  mesh.receiveShadow = true;
  mesh.onBeforeRender = () => {
    const u = metal.uniforms;
    u.uBowGain.value=(lamp?.intensity || 0) / LOOK_HEADLIGHT.intensity;
    if (lamp?.castShadow && lamp.shadow.intensity > 0 && lamp.shadow.map?.texture && u.uBowGain.value>0) {
      bindProjectorShadow(u,lamp,neutral,depth);
    } else {
      u.uShadowEncoding.value=-1;
      u.tShadow.value=neutral;
      u.tShadowCompare.value=depth;
    }
  };
  mesh.name = metal.name;
  mesh.position.set(island.x,0,island.z);
  ctx.root.add(mesh);
  eye.add(mesh.position);
  ctx.addFrame((dt,tick)=>{
    const reduced = tick.flashReduce || tick.motionReduce;
    if (!reduced) metal.uniforms.uClock.value+=dt;
    attend(metal.uniforms.uInstinct.value,lamp,ctx.root.position,eye,dt,reduced);
    const signal = metal.uniforms.uInstinct.value;
    // The fast aperture outruns the slow nerve wave only on a new
    // exposure. Keep a steady, light-sensitive pupil for reduced motion.
    metal.uniforms.uReflex.value.set(reduced ? 0 : Math.max(0, signal.x-signal.z)*1.7,
      reduced ? 0 : signal.z);
    metal.uniforms.uBowGain.value=(lamp?.intensity || 0) / LOOK_HEADLIGHT.intensity;
    if (!nocturne?.content) field.present(dt,null,tick.flashReduce || tick.motionReduce,false);
    mesh.castShadow = !!(lamp?.castShadow && lamp.shadow.intensity>0 && lamp.intensity>0);
  });
  return Promise.all([field.ready,ctx.loadSurface(SKIN,4).then(map=>{
    if(map) metal.uniforms.uBaySkin.value=map;
  })]);
}

export function addCryoCathedralPrecompile(add) {
  const box = new THREE.BoxGeometry();
  box.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(72),3));
  const field={ texture:emptyLightField(), gain:new THREE.Vector4(1,1,1,0) };
  add('SF_Precompile_CryoCathedral',box,bayMaterial(new THREE.DataTexture(),null,field,emptyComparisonMap()));
}
