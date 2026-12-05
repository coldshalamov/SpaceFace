import * as THREE from 'three';
import { readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { FOUNDRY_DECK_Y } from './arenaSets/foundrySet.js';

const FIRE_IN_S = 0.2;
const FIRE_OUT_S = 0.4;
const GROUND_LENGTH_WU = 150;
const GROUND_WIDTH_WU = 90;
const GROUND_LEAD_WU = 55;
// The hot core glows in the open jaw at the height the bow flies (the flight plane). Draw order, not
// depth, layers it: boss hull, then the fire, then the player's ship. A depth-tested core is hidden by
// the Maw's own hull (it stands above the flight plane at the mouth); a core drawn over everything
// swallows a fighter that flies into the jaw.
const CORE_FLIGHT_Y = 0;
// Opaque-pass draw order: the scene's opaque bodies (the Maw's hull among them) are at 0.
const CORE_RENDER_ORDER = 1;
const PLAYER_OVER_FIRE_ORDER = 2;
// The player's ship can swap meshes under the same root (LOD, a late hull load), so the lift re-runs.
const PLAYER_LIFT_REFRESH_S = 0.5;
const _isTransparent = (material) => (Array.isArray(material)
  ? material.some((m) => m && m.transparent)
  : !!(material && material.transparent));
const _mouth = {};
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
    // In the opaque pass, so render order can seat it between the boss hull and the player's ship.
    transparent: false,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    // Additive fire vanishes over the lamp-lit cream deck, so the jaw core alpha-blends. An opaque-pass
    // material ignores NormalBlending (and three.js would force its alpha to 1), so the blend is explicit.
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  core.name = 'IronMawFireboxCore';
  core.visible = false;
  core.renderOrder = CORE_RENDER_ORDER;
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
  return { core, ground, alpha: 0, time: 0, liftedPlayerRoot: null, liftAge: 0 };
}

/**
 * Draw the player's opaque ship meshes after the jaw fire. Only object render order changes (no
 * material edit, so nothing recompiles); depth testing still applies to the ship as before.
 */
function liftPlayerOverFire(owner, fx, step) {
  const meshes = owner._meshes;
  const root = meshes && typeof meshes.get === 'function' && owner.state.playerId != null
    ? meshes.get(owner.state.playerId) : null;
  if (!root || typeof root.traverse !== 'function') return;
  fx.liftAge += step;
  if (fx.liftedPlayerRoot === root && fx.liftAge < PLAYER_LIFT_REFRESH_S) return;
  fx.liftedPlayerRoot = root;
  fx.liftAge = 0;
  root.traverse((m) => {
    if (m.isMesh && !_isTransparent(m.material) && m.renderOrder < PLAYER_OVER_FIRE_ORDER) {
      m.renderOrder = PLAYER_OVER_FIRE_ORDER;
    }
  });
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
  liftPlayerOverFire(owner, fx, step);

  const membrane = owner._frameMembrane;
  if (membrane && typeof membrane.toLocal === 'function') membrane.toLocal(mouth, _local);
  else { _local.x = mouth.x; _local.z = mouth.z; }
  const pulse = ironMawFirePulse(fx.time);
  const radius = mouth.radius * 0.9 * pulse;
  fx.core.position.set(_local.x + mouth.forwardX * 6, CORE_FLIGHT_Y, _local.z + mouth.forwardZ * 6);
  fx.core.scale.set(radius * 2, radius * 2, 1);
  fx.core.material.opacity = 0.88 * fx.alpha;

  const gx = _local.x + mouth.forwardX * GROUND_LEAD_WU;
  const gz = _local.z + mouth.forwardZ * GROUND_LEAD_WU;
  fx.ground.position.set(gx, FOUNDRY_DECK_Y + 0.18, gz);
  fx.ground.rotation.y = -Math.atan2(mouth.forwardZ, mouth.forwardX);
  fx.ground.material.opacity = 0.65 * fx.alpha;
  return true;
}
