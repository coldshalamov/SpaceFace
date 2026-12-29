// What a piece of strange cargo wants, seen before anyone lets go (sim: systems/strangeCargo.js).
//   heartstone  warm hairs all combed one way, toward the gate it is after, with light running along them
//   seed        pale roots: long and curling when it is slow, tucked in when it is fast, spread and gripping
//               once it has taken hold
//   drum        a dark tin that fizzes; let go, it is the brightest thing in the sky for four seconds
// One program and one shared strip of strands; each body is one draw. Reads state only.
import * as THREE from 'three';
import { STRANGE_KINDS, heartstoneHome } from '../../data/strangeCargo.js';
import { presentedAnchorXZ } from '../presentedAnchor.js';

const STRANDS = 18, STEPS = 10, KIND = { heartstone: 0, seed: 1, drum: 2 };
const at = { x: 0, z: 0 };
let geometry = null;

/** Every strand is a ribbon of STEPS quads; strand -1 is a flat disc for the glow under the body. */
function strands() {
  if (geometry) return geometry;
  const pos = [], idx = [];
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pos.push(-1, x, y);
  idx.push(0, 2, 1, 1, 2, 3);
  for (let i = 0; i < STRANDS; i++) {
    const v0 = pos.length / 3;
    for (let j = 0; j <= STEPS; j++) pos.push(i, j / STEPS, -1, i, j / STEPS, 1);
    for (let j = 0; j < STEPS; j++) { const a = v0 + j * 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  }
  geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); // strand, along, across
  geometry.setIndex(idx);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  geometry.dispose = () => {};
  return geometry;
}

export function strangeCargoMaterial() {
  return new THREE.ShaderMaterial({
    name: 'SF_StrangeCargo',
    uniforms: {
      uKind: { value: 0 }, uClock: { value: 0 }, uR: { value: 9 }, uDir: { value: new THREE.Vector2(1, 0) },
      uAmt: { value: 0 }, uLit: { value: 0 }, uGrip: { value: 0 }, uCalm: { value: 0 },
    },
    vertexShader: `
      uniform float uKind, uClock, uR, uAmt, uLit, uGrip, uCalm; uniform vec2 uDir;
      varying vec2 vP; varying float vI, vT, vH, vDisc;
      float h1(float n) { return fract(sin(n * 91.7 + 3.1) * 43758.5453); }
      vec2 turn(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
      vec2 strand(float i, float t) {
        float h = h1(i), g = h1(i + 40.0);
        if (uKind < .5) {                                   // combed toward home
          float side = (h - .5) * 5.2;
          vec2 d = turn(uDir, side * (1.0 - .9 * t));
          float len = uR * (2.0 + 3.4 * g) * (.62 + .5 * uAmt);
          return turn(uDir, side) * uR * .8 + uDir * len * t + turn(uDir, 1.571) * sin(t * 5.0 - uClock * 3.0 + h * 6.3) * uR * .10 * t;
        }
        if (uKind < 1.5) {                                  // roots
          float round = i * 2.39996;
          vec2 free = turn(-uDir, (h - .5) * mix(5.6, 1.1, uAmt));
          vec2 d = mix(free, vec2(cos(round), sin(round)), uGrip);
          float len = uR * mix(mix(2.6 + 1.7 * g, .7, uAmt), 2.9 + 1.5 * g, uGrip);
          float curl = (sin(t * 4.2 - uClock * 1.5 + h * 6.3) * .9 + (g - .5) * 1.8) * t * mix(1.0, .35, max(uGrip, uAmt));
          return d * uR * .6 + turn(d, curl) * len * t;
        }
        float tick = mix(floor(uClock * 15.0 + h * 9.0), i, uCalm);   // sparks, then a flare
        float a = h1(i * 7.0 + tick) * 6.2832, lon = h1(i + tick * 3.0);
        vec2 d = vec2(cos(a), sin(a));
        return d * uR * mix(.75, .2, uLit) + d * uR * mix(.35 + .85 * lon, 3.0 + 6.5 * lon, uLit) * t;
      }
      void main() {
        vI = position.x; vT = position.y; vP = position.yz; vDisc = position.x < 0.0 ? 1.0 : 0.0; vH = h1(position.x + 9.0);
        vec3 p;
        if (vDisc > .5) {
          float r = uR * (uKind < .5 ? 1.9 : uKind < 1.5 ? 2.3 : mix(1.7, 11.0, uLit));
          p = vec3(position.y * r, uKind < .5 ? uR * 1.2 : -1.0, position.z * r);
        } else {
          vec2 a = strand(position.x, position.y), b = strand(position.x, position.y + .02);
          vec2 n = normalize(vec2(a.y - b.y, b.x - a.x) + 1e-5);
          float w = uR * (uKind < .5 ? .13 : uKind < 1.5 ? .17 : mix(.07, .30, uLit)) * (1.15 - position.y);
          p = vec3(a.x + n.x * w * position.z, 4.0 + 5.0 * (1.0 - position.y), a.y + n.y * w * position.z);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uKind, uClock, uAmt, uLit, uGrip, uCalm;
      varying vec2 vP; varying float vI, vT, vH, vDisc;
      void main() {
        vec3 c = uKind < .5 ? vec3(1.0, .20, .30) : uKind < 1.5 ? vec3(.50, .74, .30) : vec3(1.0, .55, .14);
        float a;
        if (vDisc > .5) {
          float r = length(vP); if (r > 1.0) discard;
          float breath = .8 + .2 * sin(uClock * 2.6);
          a = pow(1.0 - r, uKind < 1.5 ? 2.2 : mix(2.2, 5.0, uLit)) * (uKind < .5 ? .75 * breath : uKind < 1.5 ? .16 + .3 * uGrip : .22 + mix(.62, .4, uCalm) * uLit);
          if (uKind > 1.5) c = mix(c, vec3(1.0, .93, .78), uLit * (1.0 - smoothstep(.0, .75, r)));
        } else {
          float edge = 1.0 - vP.y * vP.y, fade = pow(1.0 - vT, uKind < 1.5 && uKind > .5 ? .5 : 1.1);
          if (uKind < .5) {
            float run = fract(vT * .9 - uClock * 1.1 + vH), light = smoothstep(.72, 1.0, run);
            a = edge * fade * (.34 + .66 * light); c = mix(c, vec3(1.0, .72, .50), light);
          } else if (uKind < 1.5) {
            a = edge * fade * mix(.5, .8, uGrip); c = mix(c, vec3(.92, .90, .66), .55 * (1.0 - vT));
          } else {
            a = edge * fade * mix(.8, 1.0, uLit) * mix(1.0, .6, uCalm); c = mix(c, vec3(1.0, .95, .85), max(uLit, 1.0 - vT) * .8);
          }
        }
        gl_FragColor = vec4(c * 1.25, min(a, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    toneMapped: false, fog: false,
  });
}

/** For the loading table. */
export function createStrangeCargoPrecompileMesh() {
  const mesh = new THREE.Mesh(strands(), strangeCargoMaterial());
  mesh.frustumCulled = false;
  return mesh;
}

/** Once per drawn frame, from the renderer's world pass. Nothing near means one short array read. */
export function updateStrangeCargoLook(host, simNow, dt, a11y) {
  const state = host?.state, ids = state?.player?.strange?.bodies;
  const looks = host._strangeLooks;
  if (!host?.scene || (!ids?.length && !looks?.size)) return;
  const all = looks || (host._strangeLooks = new Map());
  const calm = !!(a11y?.reducedFlash || a11y?.reducedMotion), origin = host._frameMembrane?.origin;
  for (const id of ids || []) {
    const e = state.entities?.get?.(id), kind = e?.alive !== false && e?.data?.strangeKind;
    if (!kind || !(kind in KIND)) continue;
    let look = all.get(id);
    if (!look) {
      const mesh = createStrangeCargoPrecompileMesh();
      mesh.name = 'strange-cargo-look';
      mesh.renderOrder = 3;
      mesh.material.uniforms.uKind.value = KIND[kind];
      mesh.material.uniforms.uR.value = STRANGE_KINDS[kind].radius;
      look = { mesh, amt: 0, lit: 0, grip: 0 };
      all.set(id, look);
      host.scene.add(mesh);
    }
    look.seen = simNow;
    presentedAnchorXZ(e, 1, at, -1, state);
    look.mesh.position.set(at.x - (origin?.x || 0), 0, at.z - (origin?.z || 0));
    const u = look.mesh.material.uniforms, ease = 1 - Math.exp(-(Number(dt) || 0) * 7);
    const vx = Number(e.vel?.x) || 0, vz = Number(e.vel?.z) || 0, speed = Math.hypot(vx, vz);
    let dx = vx, dz = vz, amt = Math.min(1, speed / 110);
    if (kind === 'heartstone') {
      const home = heartstoneHome(state.world?.currentSectorId);
      if (home) { dx = home.x - e.pos.x; dz = home.z - e.pos.z; }
      amt = state.player.tether?.active && state.player.tether.targetId === id ? 1 : 0.35;
    }
    const d = Math.hypot(dx, dz);
    if (d > 2) {
      const dir = u.uDir.value, k = kind === 'heartstone' ? 1 : ease;
      dir.set(dir.x + (dx / d - dir.x) * k, dir.y + (dz / d - dir.y) * k).normalize();
    }
    look.amt += (amt - look.amt) * ease;
    look.lit += ((e.data.strangeLit === true ? 1 : 0) - look.lit) * Math.min(1, ease * 3);
    look.grip += ((e.data.strangeRooted === true ? 1 : 0) - look.grip) * ease;
    u.uClock.value = a11y?.reducedMotion ? 0 : simNow % 3600;
    u.uAmt.value = look.amt; u.uLit.value = look.lit; u.uGrip.value = look.grip; u.uCalm.value = calm ? 1 : 0;
  }
  for (const [id, look] of all) {
    if (look.seen === simNow) continue;
    look.mesh.removeFromParent();
    look.mesh.material.dispose();
    all.delete(id);
  }
}
