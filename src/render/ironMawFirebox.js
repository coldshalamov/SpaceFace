import * as THREE from 'three';
import { liveSwarmIronMaw, readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { createSceneLight } from './nocturne/bridge.js';

// W-2 2026-12-06: the open jaw is a furnace mouth cut into the Maw's bow plus one warm light on the
// shared pool. It is a depth-tested body parented under the boss's own visual root: no card, no sprite,
// no ring, no draw-order lift. The mouth's edge is the bow's own hull, lit by the furnace.
const FIRE_IN_S = 0.2;
const FIRE_OUT_S = 0.4;
const FURNACE_WIDTH_OF_RADIUS = 0.9;   // diameter, in mouth radii
const FURNACE_LENGTH_OF_RADIUS = 0.8;  // back from the near edge into the bow
const FURNACE_DEPTH_OF_RADIUS = 0.2;   // how far the trough walls stand above its floor
const RIM_ABOVE_DECK_WU = 0.3;         // the floor lies this far over the bow's top deck, so nothing z-fights
const BOW_OVERHANG_WU = 1;            // a nose that overhangs the mouth's near edge by up to this much still counts
const EMISSIVE_BASE = 3.0;
const LIGHT_ABOVE_RIM_WU = 6;
const LIGHT_BASE_INTENSITY = 8;
const LIGHT_RANGE_OF_RADIUS = 2.5;
const MESH_RECOUNT_S = 0.5;
const THROAT_LIGHT_ID = 'iron-maw-throat';
const FURNACE_NAME = 'IronMawFurnace';

const _mouth = {};
const _local = { x: 0, z: 0 };
const _v = new THREE.Vector3();
const _rel = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _HOT = new THREE.Color(0xfff1c8);
const _WARM = new THREE.Color(0xff6a1a);
const _mix = new THREE.Color();

export function ironMawFirePulse(timeS) {
  return 0.9 + 0.1 * Math.sin(timeS * Math.PI * 12);
}

export function ironMawFireFade(alpha, active, dt) {
  const step = dt / (active ? FIRE_IN_S : FIRE_OUT_S);
  const next = alpha + (active ? step : -step);
  return next >= 0.999999999999 ? 1 : next <= 1e-12 ? 0 : next;
}

/**
 * A half-cylinder trough, open at the top and at the front. Local frame: +x forward, y up, z across.
 * x runs from -length (back wall) to 0 (the open front edge); y from 0 (floor) to depth (rim).
 * Vertex colour is the emissive map: white-yellow deep at the back wall, deep orange at the rim and front.
 */
export function buildFurnaceGeometry(width, length, depth) {
  const nPhi = 14;
  const nX = 4;
  const half = width * 0.5;
  const rows = nPhi + 1;
  const count = (nX + 1) * rows + rows + 1;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const index = [];
  let v = 0;
  const put = (x, y, z, hot) => {
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    _mix.copy(_WARM).lerp(_HOT, Math.max(0, Math.min(1, hot)));
    col[v * 3] = _mix.r; col[v * 3 + 1] = _mix.g; col[v * 3 + 2] = _mix.b;
    return v++;
  };
  for (let i = 0; i <= nX; i++) {
    const back = i / nX;
    for (let j = 0; j <= nPhi; j++) {
      const phi = (j / nPhi) * Math.PI;
      const y = depth * (1 - Math.sin(phi));
      put(-length * back, y, -half * Math.cos(phi), back * back * 0.75 + (1 - y / depth) * 0.25);
    }
  }
  for (let i = 0; i < nX; i++) {
    for (let j = 0; j < nPhi; j++) {
      const a = i * rows + j; const b = a + 1; const c = a + rows; const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  // The back wall: a fan from the top-centre of the back edge, all white-yellow.
  const wallStart = v;
  for (let j = 0; j <= nPhi; j++) {
    const phi = (j / nPhi) * Math.PI;
    put(-length, depth * (1 - Math.sin(phi)), -half * Math.cos(phi), 1);
  }
  const hub = put(-length, depth, 0, 1);
  for (let j = 0; j < nPhi; j++) index.push(hub, wallStart + j, wallStart + j + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function buildMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: 0x1a0d08,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.85,
    metalness: 0.2,
    vertexColors: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  });
  // The vertex colour gradient is the emissive map: the fire is hot at the deep back wall, orange at the rim.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor;\n#endif',
    );
  };
  material.customProgramCacheKey = () => 'sf-iron-maw-furnace';
  return material;
}

function buildFirebox(scene) {
  const spec = IRON_MAW.swarmMouth;
  const width = spec.radius * FURNACE_WIDTH_OF_RADIUS;
  const length = spec.radius * FURNACE_LENGTH_OF_RADIUS;
  const depth = spec.radius * FURNACE_DEPTH_OF_RADIUS;
  const furnace = new THREE.Mesh(buildFurnaceGeometry(width, length, depth), buildMaterial());
  furnace.name = FURNACE_NAME;
  furnace.visible = false;
  furnace.castShadow = false;
  furnace.receiveShadow = false;
  furnace.frustumCulled = false;
  const light = createSceneLight(scene, THROAT_LIGHT_ID, 'point', {
    color: 0xff8a3a, range: spec.radius * LIGHT_RANGE_OF_RADIUS, decay: 2, priority: 3,
  });
  light.intensity = 0;
  return {
    furnace, light, length, width, depth, alpha: 0, time: 0,
    root: null, deckY: 0, meshCount: -1, recountAge: 0,
  };
}

let _meshTally = 0;
const _tally = (o) => { if (o.isMesh && o.name !== FURNACE_NAME) _meshTally++; };
function countMeshes(root) {
  _meshTally = 0;
  root.traverse(_tally);
  return _meshTally;
}

/**
 * The boss model's deck height under the furnace, in the root's local frame: the highest opaque vertex inside
 * the furnace's footprint (x from `front - length` to the bow, |z| within half its width). Measuring the whole
 * footprint, not only the bow tip, keeps the trough on top of the hull where the deck rises behind the tip;
 * measured at the tip alone it was buried inside the hull and invisible from the gameplay camera (W-2
 * 2026-12-06). Nothing else is taken from the model. Null while no geometry exists.
 */
function measureDeckY(root, front, length, halfWidth) {
  root.updateWorldMatrix(true, true);
  _inv.copy(root.matrixWorld).invert();
  let bowMax = -Infinity;
  let anyMax = -Infinity;
  const lo = front - length;
  const hi = front + BOW_OVERHANG_WU;
  const halfZ = halfWidth;
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.name === FURNACE_NAME) return;
    const attr = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
    if (!attr) return;
    const m = o.material;
    if (Array.isArray(m) ? m.some((x) => x && x.transparent) : (m && m.transparent)) return;
    _rel.multiplyMatrices(_inv, o.matrixWorld);
    for (let i = 0; i < attr.count; i++) {
      _v.fromBufferAttribute(attr, i).applyMatrix4(_rel);
      if (_v.y > anyMax) anyMax = _v.y;
      if (_v.x >= lo && _v.x <= hi && Math.abs(_v.z) <= halfZ && _v.y > bowMax) bowMax = _v.y;
    }
  });
  if (Number.isFinite(bowMax)) return bowMax;
  return Number.isFinite(anyMax) ? anyMax : null;
}

function detach(fx) {
  fx.furnace.visible = false;
  if (fx.furnace.parent) fx.furnace.removeFromParent();
  fx.root = null;
  fx.light.intensity = 0;
}

/**
 * The Iron Maw's open intake is a furnace mouth in the bow: a depth-tested trough parented under the boss's
 * visual root (so it moves and turns with the hull) and one warm light on the shared pool. A closed jaw leaves
 * a dark hatch in the bow. No card, no ring, no draw-order tricks; only the glow and the light change.
 */
export function updateIronMawFirebox(owner, dt = 0.016) {
  if (!owner || !owner.scene || !owner.state) return false;
  const spec = IRON_MAW.swarmMouth;
  const fight = liveSwarmIronMaw(owner.state);
  if (!fight && !owner._ironMawFirebox) return false;
  const fx = owner._ironMawFirebox || (owner._ironMawFirebox = buildFirebox(owner.scene));
  const boss = fight ? owner.state.entities.get(fight.bossId) : null;
  const meshes = owner._meshes;
  const root = boss && boss.alive !== false && meshes && typeof meshes.get === 'function' ? meshes.get(boss.id) : null;
  if (!root || typeof root.traverse !== 'function') { detach(fx); return false; }

  const mouth = readIronMawMouth(owner.state, _mouth);
  // A paused or held world keeps the fire as it was: it neither fades nor pulses on a zero step.
  const active = !!(mouth && (owner.state.mode === 'flight' || owner.state.mode === 'paused'));
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  fx.time += step;
  fx.alpha = ironMawFireFade(fx.alpha, active, step);

  // Deck height: once per root, measured again only if the model's mesh set changes under it (a late hull load).
  fx.recountAge += step;
  if (fx.root !== root) {
    fx.root = root; fx.meshCount = -1; fx.recountAge = MESH_RECOUNT_S;
  }
  // An unmeasured deck (the hull had not loaded at the last look) is checked on every call, not on the game-time
  // timer: a held or posed world advances no game time, and the furnace must not wait on it. The count of an
  // empty root is a few nodes. Once measured, the 0.5 s recount only watches for a late hull load.
  if (fx.recountAge >= MESH_RECOUNT_S || fx.meshCount < 0) {
    fx.recountAge = 0;
    const n = countMeshes(root);
    if (n !== fx.meshCount) {
      fx.meshCount = n;
      const deck = measureDeckY(root, spec.centerAhead - spec.radius, fx.length, fx.width * 0.5);
      if (deck == null) { fx.furnace.visible = false; fx.light.intensity = 0; fx.meshCount = -1; return false; }
      fx.deckY = deck;
    }
  }
  if (fx.meshCount < 0) { fx.furnace.visible = false; fx.light.intensity = 0; return false; }
  if (fx.furnace.parent !== root) root.add(fx.furnace);
  fx.furnace.visible = true;
  // The front edge sits on the mouth's near edge (centre - radius = the hull radius), in the boss frame.
  fx.furnace.position.set(spec.centerAhead - spec.radius, fx.deckY + RIM_ABOVE_DECK_WU, 0);

  const pulse = ironMawFirePulse(fx.time);
  fx.furnace.material.emissiveIntensity = EMISSIVE_BASE * fx.alpha * (active ? pulse : 1);
  if (fx.alpha <= 0.001 || !mouth) { fx.light.intensity = 0; return false; }

  const membrane = owner._frameMembrane;
  if (membrane && typeof membrane.toLocal === 'function') membrane.toLocal(mouth, _local);
  else { _local.x = mouth.x; _local.z = mouth.z; }
  // The furnace centre lies radius + length / 2 behind the mouth centre along the heading.
  const back = mouth.radius + fx.length * 0.5;
  fx.light.position.set(
    _local.x - mouth.forwardX * back,
    root.position.y + fx.deckY + RIM_ABOVE_DECK_WU + fx.depth + LIGHT_ABOVE_RIM_WU,
    _local.z - mouth.forwardZ * back,
  );
  fx.light.intensity = LIGHT_BASE_INTENSITY * fx.alpha * pulse;
  return true;
}
