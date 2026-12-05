import * as THREE from 'three';
import { readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { FOUNDRY_DECK_Y } from './arenaSets/foundrySet.js';

const FIRE_IN_S = 0.2;
const FIRE_OUT_S = 0.4;
const GROUND_LENGTH_WU = 150;
const GROUND_WIDTH_WU = 90;
const GROUND_LEAD_WU = 55;
// The hot core belongs under the player's flight plane, not on top of it. The Maw's
// measured hull top can pull it lower, but it never rides at y=0 where it covers the ship.
const CORE_FALLBACK_Y = -0.05;
const CORE_ABOVE_HULL_WU = 0.22;
const CORE_BELOW_FLIGHT_Y = -0.05;
const _mouth = {};
const _bounds = new THREE.Box3();
const _local = { x: 0, z: 0 };

function radialTexture(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(64, 64, 2, 64, 64, 63);
  gradient.addColorStop(0, inner);
  gradient.addColorStop(0.2, inner);
  gradient.addColorStop(0.48, outer);
  gradient.addColorStop(0.76, 'rgba(255,64,8,0.34)');
  gradient.addColorStop(1, 'rgba(255,80,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function ironMawFirePulse(timeS) {
  return 0.9 + 0.1 * Math.sin(timeS * Math.PI * 12);
}

export function ironMawFireFade(alpha, active, dt) {
  const step = dt / (active ? FIRE_IN_S : FIRE_OUT_S);
  const next = alpha + (active ? step : -step);
  return next >= 0.999999999999 ? 1 : next <= 1e-12 ? 0 : next;
}

function buildFirebox(scene) {
  const coreTexture = radialTexture('rgba(255,226,170,1)', 'rgba(255,140,40,0.55)');
  const groundTexture = radialTexture('rgba(255,190,95,0.8)', 'rgba(255,110,25,0.28)');
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: coreTexture,
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
    // Additive fire vanishes over the lamp-lit cream deck; the jaw core alpha-blends instead.
    blending: THREE.NormalBlending,
  }));
  core.name = 'IronMawFireboxCore';
  core.visible = false;
  core.renderOrder = 8;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_LENGTH_WU, GROUND_WIDTH_WU).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: groundTexture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  ground.name = 'IronMawFireboxGround';
  ground.visible = false;
  ground.renderOrder = 3;
  scene.add(ground);
  scene.add(core);
  return { core, ground, alpha: 0, time: 0, hullTopBossId: null, hullTopY: null };
}

export function ironMawCoreHeight(hullTopY) {
  return Number.isFinite(hullTopY)
    ? Math.min(hullTopY + CORE_ABOVE_HULL_WU, CORE_BELOW_FLIGHT_Y)
    : CORE_FALLBACK_Y;
}

function meshHasOpaqueHullSurface(mesh) {
  if (!mesh || mesh.visible === false || !mesh.material) return false;
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials.some((mat) => mat && mat.transparent !== true && mat.opacity !== 0 && mat.depthWrite !== false);
}

function horizontalDistanceSqXZ(box, x, z) {
  const dx = x < box.min.x ? box.min.x - x : x > box.max.x ? x - box.max.x : 0;
  const dz = z < box.min.z ? box.min.z - z : z > box.max.z ? z - box.max.z : 0;
  return dx * dx + dz * dz;
}

function measureMawHullTop(owner, fx, boss, x, z, radius) {
  if (!boss || fx.hullTopBossId === boss.id) return fx.hullTopY;
  const root = owner._meshes && typeof owner._meshes.get === 'function'
    ? owner._meshes.get(boss.id)
    : null;
  fx.hullTopBossId = boss.id;
  fx.hullTopY = null;
  if (!root || !root.isObject3D) return fx.hullTopY;
  root.updateWorldMatrix(true, true);
  const reach = Math.max(1, Number(radius) || 1);
  let top = -Infinity;
  root.traverse((mesh) => {
    if (!mesh.isMesh || !meshHasOpaqueHullSurface(mesh)) return;
    _bounds.setFromObject(mesh);
    if (!Number.isFinite(_bounds.max.y)) return;
    if (horizontalDistanceSqXZ(_bounds, x, z) <= reach * reach) top = Math.max(top, _bounds.max.y);
  });
  if (top > -Infinity) fx.hullTopY = top;
  return fx.hullTopY;
}

/**
 * The Iron Maw's open intake is a physical firebox: one hot core glowing in the jaw and
 * one warm reflection thrown ahead on the Foundry deck. Both objects are persistent; open/close
 * only moves them and changes opacity. No scene light and no per-frame allocation.
 */
export function updateIronMawFirebox(owner, dt = 0.016) {
  if (!owner || !owner.scene || !owner.state) return false;
  const fx = owner._ironMawFirebox || (owner._ironMawFirebox = buildFirebox(owner.scene));
  const mouth = readIronMawMouth(owner.state, _mouth);
  // A paused or held world keeps the fire as it was: it neither fades nor pulses on a zero step.
  const active = !!(mouth && (owner.state.mode === 'flight' || owner.state.mode === 'paused'));
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  fx.time += step;
  fx.alpha = ironMawFireFade(fx.alpha, active, step);
  const visible = fx.alpha > 0.001;
  fx.core.visible = visible;
  fx.ground.visible = visible;
  if (!visible) return false;
  if (!active || !mouth) return true;

  const membrane = owner._frameMembrane;
  if (membrane && typeof membrane.toLocal === 'function') membrane.toLocal(mouth, _local);
  else { _local.x = mouth.x; _local.z = mouth.z; }
  const pulse = ironMawFirePulse(fx.time);
  const radius = mouth.radius * 0.9 * pulse;
  fx.core.position.set(_local.x + mouth.forwardX * 6,
    ironMawCoreHeight(measureMawHullTop(owner, fx, mouth.boss,
      _local.x + mouth.forwardX * 6, _local.z + mouth.forwardZ * 6, mouth.radius)),
    _local.z + mouth.forwardZ * 6);
  fx.core.scale.set(radius * 2, radius * 2, 1);
  fx.core.material.opacity = 0.88 * fx.alpha;

  const gx = _local.x + mouth.forwardX * GROUND_LEAD_WU;
  const gz = _local.z + mouth.forwardZ * GROUND_LEAD_WU;
  fx.ground.position.set(gx, FOUNDRY_DECK_Y + 0.18, gz);
  fx.ground.rotation.y = -Math.atan2(mouth.forwardZ, mouth.forwardX);
  fx.ground.material.opacity = 0.65 * fx.alpha;
  return true;
}
