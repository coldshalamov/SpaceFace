import * as THREE from 'three';
import { POOL_CAPS } from '../../core/poolCaps.js';
import { recentBoltRetirements, RETIRED_BOLT_CELLS, RETIRED_BOLT_SECONDS } from '../../combat/projectileRetirements.js';
import {
  IMPACT_KIND,
  SURFACE_ROLE,
  WeaponDischargePool,
} from '../forceLanguage/weaponDischargePool.js';
import { resolveVfxAccessibilityProfile } from '../vfxAccessibility.js';
import { EnergyBoltPool, boltRankWidthScale } from './energyBoltPool.js';
import { boltInk, createPlayerWakeReader } from './flightInk.js';
import { swarmRankTotal } from '../../data/swarmRanks.js';
import { fittedMuzzlePose } from './clearedSocket.js';
import { HeavyImpactVfx } from './heavyImpactVfx.js';
import { WeaponRibbonPool } from './ribbonPool.js';
import { DistortionField, DISTORTION_MODE, POWER_LENS_MAX_PIXELS } from './distortionField.js';
import { WeaponLightPool } from './weaponLights.js';
import { HullScorchPool, heatForWeaponVariant, metalScarForVariant, CONTACT_MARK_KINDS, onVisiblePlate } from './contactMarks.js';
import { createScarHistory, noteHullScorchStrike, resetScarHistory, SCAR_HISTORY_AFTER_HITS } from './scarHistory.js';
import { resolveScarSkid, scarSkidSize } from './scarDirection.js';
import { findScarSeat, reinforceScarSeat } from './scarSeats.js';
import { closestPlateHit } from './plateContact.js';
import { weaponEffectSeed } from './energyBoltPool.js';
import { planPlayerShieldSplash, planPlayerSurfaceSplash } from './playerSurfaceSplash.js';
import { gpuParticlePoolForScene } from '../vfx/gpuParticlePool.js';
import { isVfxBudgetActive } from '../vfx/vfxBudget.js';
import { addShieldContact, ageShieldContacts, clearShieldContacts, shieldContactsActiveCount } from './shieldContacts.js';
import { entityIndexMarked, entityIndexVersion } from '../../core/entityIndexRead.js';
import {
  shouldDrawTableVfx,
  tableLookAtDelta,
  tableVfxDrawWuFromState,
  projectileOnReadableFrame,
} from '../tabletopPolicy.js';
import {
  FLIGHT_MODE,
  WEAPON_SOCKET_NAME,
  boltHueFamily,
  flightColorsForEntity,
  recipeUsesSweptMuzzle,
  recipeUsesRibbonWake,
  resolveWeaponRecipe, weaponDrawRecipe,
} from './recipes.js';
import { FIELD_KINDS, FIELD_MAX_ACTIVE } from '../../data/fields.js';
import { fieldEmitterHeight } from '../forceLanguage/fieldEmitterHeight.js';
import { boltHeadCap, boltPixelFloor, boltWorldWidth, worldSizeForPixels } from './pixelFloor.js';
import { readOwnedExceptionalSpeed } from '../velocityLanguage.js';
import { worldNowFor } from '../worldFrame.js';
import { seekerTellHuntsPlayer, seekerTellOfProjectile } from '../seekerTell.js';
import { finiteOr } from '../../core/math.js';

export function projectileRecipe(entity) {
  if (entity.data?.weaponId) return resolveWeaponRecipe(entity.data.weaponId, entity.data);
  if (entity.weaponDrawKey) return weaponDrawRecipe(entity.weaponDrawKey);
  return entity.visualRecipe ?? resolveWeaponRecipe(undefined, entity.data);
}

const _color = new THREE.Color();
const _tint = new THREE.Color();
const _local = { x: 0, z: 0 };
const _headCap = { length: 0, width: 0 };
const _ribbonWorld = { x: 0, z: 0 };
const _ribbonLookAt = { x: 0, z: 0 };
const _offset = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _invQuat = new THREE.Quaternion();
const _worldQuat = new THREE.Quaternion();
const _receiverCentre = new THREE.Vector3();
const _scarRay = new THREE.Raycaster();
const _scarHits = [];
const _seatPoint = new THREE.Vector3();
const _seatNormal = new THREE.Vector3();

// Query only at a new strike, never in the retained pose loop. The collision
// circle can be well outside a swept wing. Clip the seat along the measured
// inward normal to the first opaque triangle on this side of the receiver.
function clipScarSeat(anchor, point, nx, nz, ny = 0, spatial = false) {
  // Transform-only anchors can carry a pose but have no drawable plate.
  if (!anchor.isMesh && !anchor.children.length) return anchor;
  const vertical = !(Math.hypot(nx, nz) > 1e-6);
  if (vertical && !ny) return false;
  anchor.getWorldPosition(_receiverCentre);
  _scarRay.ray.direction.set(-nx, vertical || spatial ? -ny : 0, -nz).normalize();
  _scarRay.ray.origin.copy(point);
  _scarRay.far = _receiverCentre.sub(point).dot(_scarRay.ray.direction);
  if (!(_scarRay.far > 0)) return false;
  // An inset physics surface may already be inside the visible plating.
  _scarRay.ray.origin.addScaledVector(_scarRay.ray.direction, -_scarRay.far);
  _scarRay.far *= 2;
  _scarHits.length = 0;
  anchor.updateWorldMatrix(true, true);
  const probe = part => {
    if (!part.isMesh || part.isInstancedMesh || part.material?.depthWrite === false
        || part.material?.visible === false) return;
    if (!closestPlateHit(part, _scarRay, _scarHits)) part.raycast(_scarRay, _scarHits);
  };
  anchor.traverseVisible(probe);
  // Batching hides the source mesh, but its triangles still carry the rock's pose.
  const body = anchor.userData.asteroidInstanceBody;
  if (body && !body.visible && onVisiblePlate(body, anchor)) probe(body);
  let nearest = null;
  for (const hit of _scarHits) if (!nearest || hit.distance < nearest.distance) nearest = hit;
  if (nearest) point.copy(nearest.point);
  _scarHits.length = 0;
  return nearest?.object ?? null;
}

// Bank and pitch live on the hull child; the root only carries yaw. A mark stored on the
// root slides off the plate as soon as the ship leans. LOD and refit replace that child.
function markAnchor(mesh) {
  const hull = mesh && mesh.userData && mesh.userData.hull;
  if (!hull || hull.isObject3D !== true) return mesh;
  let node = hull;
  while (node) {
    if (node === mesh) return hull;
    node = node.parent;
  }
  return mesh;
}
const NEAR_MISS_RADIUS = 10;
const FULL_LOD_DISTANCE = 240;
// Energy-bolt streak time is fixed by the recipe's authored length. The packet rows do not
// carry launch speed, so the common ballistic reference keeps presentation independent of
// display cadence; the current velocity supplies direction and actual streak length.
const PROJECTILE_STREAK_REFERENCE_SPEED = 320;
// A bolt's swept streak reaches back over the distance travelled since the last drawn frame plus
// this short tail, so consecutive frames overlap and a fast round reads as one line, never dots.
const BOLT_SWEEP_TAIL = 1.25;
// The longest frame a sweep covers (the camera's own step clamp): a hitch draws a long line once,
// never a streak across the arena.
const BOLT_SWEEP_MAX_STEP_S = 1 / 15;

// Impact point-light voice by weapon dialect: [peak, distance]. Heavy ordnance seats
// itself with a harder, wider beat across the target hull and nearby crags; light
// skirmish weapons stay small so dense exchanges do not wash the scene out.
const HIT_LIGHT_BY_VARIANT = Object.freeze({
  'thermal-bolt': Object.freeze([3.0, 16]),
  'concussion-slug': Object.freeze([3.6, 18]),
  'siege-lance': Object.freeze([4.2, 20]),
  torpedo: Object.freeze([3.4, 16]),
  missile: Object.freeze([3.0, 16]),
  railgun: Object.freeze([2.6, 14]),
  autocannon: Object.freeze([2.0, 12]),
  flak: Object.freeze([1.6, 10]),
  'pulse-bolt': Object.freeze([1.8, 12]),
  disruptor: Object.freeze([2.0, 12]),
  'continuous-beam': Object.freeze([1.6, 12]),
  'incinerator-beam': Object.freeze([2.6, 15]),
  'vector-mine': Object.freeze([2.6, 14]),
  filament: Object.freeze([1.7, 12]),
  'field-ring': Object.freeze([2.8, 16]),
  'filament-latch': Object.freeze([2.2, 13]),
  'well-collar': Object.freeze([2.0, 14]),
  wedge: Object.freeze([2.9, 17]),
  'sticky-charge': Object.freeze([2.6, 15]),
  'primer-arc': Object.freeze([2.3, 14]),
  'cooker-seam': Object.freeze([2.8, 16]),
  'driver-slug': Object.freeze([2.5, 15]),
  'ricochet-disc': Object.freeze([2.1, 13]),
  'return-glaive': Object.freeze([2.2, 13]),
  'singularity-mortar': Object.freeze([3.4, 17]),
  'debris-orbit': Object.freeze([2.4, 14]),
  'flame-fan': Object.freeze([2.3, 13]),
  'bank-stream': Object.freeze([1.7, 11]),
  'tumbler-bolt': Object.freeze([2.6, 15]),
});

// Heavy dialects outrank skirmish fire for the 2-slot weapon light pool.
const HEAVY_LIGHT_VARIANTS = Object.freeze(new Set([
  'thermal-bolt',
  'concussion-slug',
  'siege-lance',
  'torpedo',
  'missile',
  'railgun',
]));

function hitLightForVariant(variant) {
  return HIT_LIGHT_BY_VARIANT[variant] || HIT_LIGHT_BY_VARIANT.autocannon;
}

// The live well footprint controls size; the lens edge is bounded in output pixels through
// both existing compositor routes. These calibration exports retain their public names.
export const WELL_DISTORTION_CAPACITY = FIELD_MAX_ACTIVE;
export const WELL_DISTORTION_REF_GPU_STRENGTH = 1;
export const WELL_DISTORTION_GPU_STRENGTH_MAX = 1;
export const WELL_DISTORTION_CAPTURE_WIDTH_PX = 1280;
export const DISTORTION_ENCODED_OFFSET_SCALE = POWER_LENS_MAX_PIXELS / WELL_DISTORTION_CAPTURE_WIDTH_PX;

export function wellDistortionGpuStrength(radius, strength) {
  return Number(radius) > 0 && Number(strength) > 0 ? 1 : 0;
}

export function wellDistortionPeakPx1280(radius, strength) {
  return wellDistortionGpuStrength(radius, strength) * POWER_LENS_MAX_PIXELS;
}

function reducedMotionProfile(profile) {
  const id = profile && profile.id;
  return id === 'reduced-motion' || id === 'reduced-motion-and-flash';
}

// The small active list also carries lanes, cones and repulsors. Entries
// can change in place, so the wake check and the writer share this filter.
function lensEligible(rec) {
  return rec?.kind === FIELD_KINDS.WELL && (rec.radius ?? rec.distortionRadius) > 0
    && (rec.distortionStrength ?? rec.strength ?? 1) > 0;
}

function hexColor(hex, target) {
  target.set(hex || '#ffffff');
  return target;
}

function interpolate(prev, curr, alpha, key) {
  const a = Number.isFinite(alpha) ? alpha : 1;
  const c = curr && Number.isFinite(curr[key]) ? curr[key] : 0;
  const p = prev && Number.isFinite(prev[key]) ? prev[key] : c;
  return p + (c - p) * a;
}

// Keep rows in the incoming draw order. A stable slot needs no map operation.
// Move a displaced survivor to the incoming row's old slot (or append it for
// a birth). Only retired rows remain above the live prefix after the walk.
function seatProjectile(sample, index, id) {
  const rows = sample.rows;
  const displaced = rows[index];
  if (displaced && displaced.id === id) return displaced;
  let row = sample.byId.get(id);
  if (!row) {
    row = sample.spare.pop() || {};
    row.id = id;
    row.index = rows.length;
    sample.byId.set(id, row);
  }
  if (displaced) {
    rows[row.index] = displaced;
    displaced.index = row.index;
  }
  rows[index] = row;
  row.index = index;
  return row;
}

// Snapshot only budget retirements actually in the preceding published instance
// buffer. beginFrame recycles it before we know which lives remain on screen.
const FADE_STRIDE = 12;
const fadeIdentity = { id: 0, occupantGeneration: 0 };
function collectRetiredBolts(presenter, book) {
  const { bolts, projectileSample } = presenter;
  let n = 0;
  const now = worldNowFor(presenter.state);
  for (let i = book.start; i < book.end; i += 3) {
    const age = now - book.rows[i + 2];
    if (age >= RETIRED_BOLT_SECONDS) continue;
    const id = book.rows[i], life = book.rows[i + 1];
    const row = projectileSample.byId.get(id);
    if (!row?.onFrame || row.terminal || row.life !== life) continue;
    fadeIdentity.id = id;
    fadeIdentity.occupantGeneration = life;
    const slot = bolts._presentedBodyIndex(fadeIdentity);
    if (slot < 0) continue;
    const dest = presenter._boltFades ??= new Float64Array(RETIRED_BOLT_CELLS / 3 * FADE_STRIDE);
    const local = presenter.toLocalXZ(row.x, row.z, _local);
    dest[n++] = id; dest[n++] = life;
    dest[n++] = local.x + (bolts.pos.getX(slot) - row.lx);
    dest[n++] = bolts.pos.getY(slot);
    dest[n++] = local.z + (bolts.pos.getZ(slot) - row.lz);
    dest[n++] = bolts.size.getY(slot) / .42;
    dest[n++] = Math.max(bolts.size.getX(slot), bolts.size.getY(slot));
    dest[n++] = Math.atan2(bolts.axis.getZ(slot), bolts.axis.getX(slot));
    dest[n++] = bolts.axis.getY(slot);
    dest[n++] = bolts.sheath.getX(slot); dest[n++] = bolts.sheath.getY(slot); dest[n++] = bolts.sheath.getZ(slot);
  }
  return n;
}

function fadeRetiredBolts(presenter, n, profile) {
  const pool = gpuParticlePoolForScene(presenter.scene);
  if (!pool) return;
  const data = presenter._boltFades;
  for (let i = 0; i < n; i += FADE_STRIDE) {
    if (presenter.projectileSample.byId.get(data[i])?.life === data[i + 1]) continue;
    const size = data[i + 5];
    // Stationary, cosmetic only. Never evict a stronger tell or replay a late birth.
    pool.spawnStreak(data[i + 2], data[i + 3], data[i + 4], 0, 0, RETIRED_BOLT_SECONDS,
      size, data[i + 6] / size, data[i + 7], data[i + 9], data[i + 10], data[i + 11],
      .55 * (profile?.flashOpacityScale ?? 1), .3, 0, data[i + 8], false);
  }
}

export class WeaponVfxPresenter {
  constructor(options = {}) {
    this.scene = options.scene || null;
    this.state = options.state || null;
    this.helpers = options.helpers || {};
    this.toLocalXZ = typeof options.toLocalXZ === 'function'
      ? options.toLocalXZ
      : (x, z, out) => {
        const target = out || _local;
        target.x = x;
        target.z = z;
        return target;
      };
    this.bolts = new EnergyBoltPool(this.scene);
    this.discharges = new WeaponDischargePool(this.scene);
    this.heavyImpacts = new HeavyImpactVfx(this.scene);
    this._motorMeshes = new WeakSet();
    // One resolver for the whole weapon-surface pool: source slots follow the firing socket,
    // impact slots re-lift their retained target-local contact each frame.
    this._dischargePoseResolver = (slot) => this._resolveSurfacePose(slot);
    this._dischargeLocal = { x: 0, z: 0 };
    this._dischargePose = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
    this._impactPoseScratch = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0, targetId: null, attached: false, slant: 0 };
    this.ribbons = new WeaponRibbonPool(this.scene);
    this.distortion = new DistortionField({ world: this.scene });
    this.wellDistortion = new DistortionField({ capacity: WELL_DISTORTION_CAPACITY });
    this.wellDistortion.mesh.name = 'SF_WellDistortion';
    this.wellDistortion.scene.name = 'SF_WellDistortionScene';
    this.distortionProducers = [this.distortion, this.wellDistortion];
    this.lights = new WeaponLightPool(this.scene);
    this.scorches = new HullScorchPool(this.scene);
    // Sustained-fire accounting: hulls under sustained fire keep their last marks (scarHistory.js).
    this._scarHistory = createScarHistory();
    this._socketScratch = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
    this._muzzleScratch = { x: 0, y: 0, z: 0, rot: 0 };
    this._targetScratch = { x: 0, y: 0, z: 0, nx: 1, ny: 0, nz: 0, attached: false, boundKey: null };
    this._targetWorldScratch = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0, nx: 1, ny: 0, nz: 0 };
    this._surfacePoseScratch = { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
    this._scorchPoseScratch = { x: 0, y: 0, z: 0, nx: 1, ny: 0, nz: 0, surfaceX: 0, surfaceY: 0, surfaceZ: 0, surfaceRadius: 0, skidX: 0, skidY: 0, skidZ: 0 };
    this._scarSkid = { skidX: 0, skidY: 0, skidZ: 0, stretch: 1, grazing: 0 };
    this._lastPlayerSurfaceSplashAt = -Infinity;
    this._nearMissPlayerLocal = { x: 0, z: 0 };
    this._lightCullWorld = { x: 0, z: 0 };
    this._lightCullLook = { x: 0, z: 0 };
    this._wellLocal = { x: 0, z: 0 };
    this._prevLocal = { x: 0, z: 0 };
    this._flightColors = { core: '#ffffff', sheath: '#ffffff' };
    this._playerWake = createPlayerWakeReader();
    this._boltSpec = {
      entityId: -1, occupantGeneration: null, x: 0, y: 0, z: 0, prevX: 0, prevY: 0, prevZ: 0,
      ax: 1, ay: 0, az: 0, length: 0, width: 0, intensity: 0, variant: 0,
      coreR: 1, coreG: 1, coreB: 1, sheathR: 1, sheathG: 1, sheathB: 1, minPixels: 0,
      headCapLength: 0, headCapWidth: 0, playerOwned: false,
    };
    this._ribbonSpec = {
      entityId: -1, x: 0, y: 0, z: 0, width: 0, colorHead: '#ffffff', colorTail: '#ffffff', linger: 0,
      profile: 0,
    };
    this._nearMissSpec = { x: 0, y: 0.4, z: 0, radius: 5.5, strength: 0, life: 0.08 };
    this._flashScratch = { life: 0, size0: 0, size1: 0, opacity0: 0, opacity1: 0, r: 1, g: 1, b: 1, pxw: 0 };
    // Camera the surfaces are judged from: a hairline strip that is 1 px at the chase camera is
    // not an effect. Events stamp `pxw` (world units per screen pixel at the event) so the shared
    // discharge pool can keep every muzzle and contact strip at a readable on-screen thickness.
    this._pxCamera = null;
    this._pxViewportHeight = 1000;
    this._scorchAnchors = new WeakMap();
    this._scorchPoseCallback = (slot) => this._resolveScorchPose(slot, this.scorches.updateSerial);
    this._graph = null;
    this._disposed = false;
    this._nearMissAcc = 0;
    // Once the last lens retires, skip slot clears and distortion uploads
    // until the field list changes or one of its entries becomes visible.
    this._wellDistortionQuietEmpty = false;
    this._wellDistortionQuietActiveLen = -1;
    this._wellDistortionQuietActiveRef = null;
    // Quiet settled flight: even with per-pool early-outs, update() still paid
    // ageShieldContacts + a11y + setCamera/depth + empty syncBolts + nearMiss
    // cadence + N pool.update calls every tick. Composite latch after first
    // all-quiet observe; wake on pool live / bolts /
    // shields / fields.active / entityIndexVersion / projectiles. Soft-GPU
    // fps not claimed. Picture unchanged.
    this._presenterQuietEmpty = false;
    this._presenterQuietIndexVersion = -1;
    this._presenterQuietFieldsRef = null;
    this._presenterQuietFieldsLen = -1;
    // Frame projectile sample (FND:FX-8): _syncBolts is the frame's one projectile walk. Every live
    // projectile gets a reused row with its interpolated position, recipe and ribbon visibility;
    // trail and seeker-tell emitters read this instead of scanning candidate lanes themselves.
    this.projectileSample = {
      frame: 0,
      version: 0,
      count: 0,
      rows: [],
      spare: [],
      byId: new Map(),
      bodies: options.projectileBodies,
      trails: [],
      pursuingPlayer: [],
      otherSeekers: [],
    };
  }

  attachGraph(graph) {
    if (this._graph === (graph || null)) return;
    if (this._graph && this._graph !== graph) this._detachGraph(this._graph);
    this._graph = graph || null;
    if (!graph) return;
    // Well refraction and weapon haze share the active compositor's one distortion target.
    // Both the default bloom wrapper and optional render graph expose this producer contract.
    if (typeof graph.attachDistortionProducers === 'function') {
      graph.attachDistortionProducers(this.distortionProducers);
    } else if (typeof graph.attachDistortionField === 'function') {
      graph.attachDistortionField(this.distortion);
    }
  }

  _detachGraph(graph) {
    if (!graph) return;
    if (typeof graph.attachDistortionProducers === 'function') {
      graph.attachDistortionProducers(null);
    }
    if (typeof graph.attachDistortionField === 'function') {
      graph.attachDistortionField(null);
    }
  }

  handleFire(payload, origin, angle, profile, useLiveSocket = true, recipe = resolveWeaponRecipe(payload?.weaponId, payload)) {
    if (!recipeUsesSweptMuzzle(recipe)) return false;
    const ownerId = payload && payload.ownerId;
    if (payload?.deploy) useLiveSocket = false;
    // A split battery has one real aperture per occupied slot. Keep the
    // round's aim vector and capture the posed tip in the existing mount
    // attachment path, which follows the hull for the entire ignition.
    const generation = payload?.ownerGeneration ?? null;
    const tip = ownerId != null && ownerId === this.state?.playerId && !payload.deploy && !payload.twinThermal
      && Number.isInteger(payload.hardpointIdx)
      && (generation == null || this._mesh(ownerId)?.userData?.presentationOccupantGeneration === generation)
      && fittedMuzzlePose(this.state, this.helpers, ownerId, payload.hardpointIdx,
        payload.muzzleFraction, this._muzzleScratch);
    // A missing fitted model must not replace a cleared shot with the generic nose.
    if (tip || (payload?.muzzleFraction ?? 1) < 1) useLiveSocket = false;
    const pose = this._socketPose(useLiveSocket ? ownerId : null, tip || origin, angle);
    if (tip) pose.y = finiteOr(tip.y, pose.y);
    const muzzle = recipe.muzzle;
    // Cone damage is instantaneous along the accepted aim. Freeze this
    // emission at the drawn port so a later hull turn cannot sweep it.
    let coneRange = recipe.coneRange;
    if (coneRange) {
      const mounts = this.state?.entities?.get(ownerId)?.data?.weapons;
      for (let i = 0; i < (mounts?.length ?? 0); i++) {
        const mount = mounts[i];
        if (mount.slotIndex === payload.hardpointIdx && mount.defId === payload.weaponId) {
          coneRange = mount.range ?? coneRange;
          break;
        }
      }
      pose.ax = Math.cos(angle); pose.ay = 0; pose.az = Math.sin(angle);
      useLiveSocket = false;
    }
    // Muzzle flare by rank (fh2-feel-swarm-curve-08): the player's own flare grows with the
    // run's total held ranks, on the same +10%/rank cap as bolt width; hostile muzzles keep theirs.
    const rankScale = ownerId != null && ownerId === this.state?.playerId
      ? boltRankWidthScale(this._rankTotal()) : 1;
    const flash = this._flashSpec(muzzle.life, muzzle.width * rankScale, muzzle.height * rankScale, 1.35);
    flash.pxw = this._pixelWorldAt(pose.x, pose.y, pose.z);
    // A hostile gun's tongue, light and sparks burn the colour of the bolt it throws: a red shot must
    // not leave a pale blue flash on the hull. Your guns, and flame cones, keep their authored colours.
    const owner = ownerId != null ? this.state?.entities?.get(ownerId) : null;
    const hostile = !coneRange && boltHueFamily(owner?.team) === 'warm';
    if (hostile) {
      flightColorsForEntity(recipe, owner, this._flightColors);
      hexColor(this._flightColors.sheath, _tint).lerp(hexColor(this._flightColors.core, _color), 0.7);
    }
    const tint = hostile ? _tint : null;
    // Muzzle and bore are one ignition beat in the source geometry; there is no second
    // stacked card. A missing/dead socket still yields a pose, so the source cannot vanish.
    // A mount displaced from the generic nose socket must stay on that mount
    // through the whole ignition. Keep its offset in the hull's own coordinates.
    const mount = !coneRange && !payload?.deploy && !useLiveSocket && (generation == null
      || this._mesh(ownerId)?.userData?.presentationOccupantGeneration === generation)
      ? this._captureAnchorLocal(ownerId, pose.x, pose.y, pose.z, pose.ax, pose.ay, pose.az)
      : null;
    this.discharges.spawn(recipe, pose, ownerId, flash,
      ownerId === this.state?.playerId ? 1 : 0.45,
      generation, payload?.beamKey ?? payload?.hardpointIdx ?? null, useLiveSocket, mount, coneRange, tint);
    const a11y = this._a11y();
    // Haze bends whatever is behind it, and it stays where the shot was. Around a small enemy that is
    // the enemy's own hull, so only your guns and the heavy ones heat the air.
    const heavy = HEAVY_LIGHT_VARIANTS.has(recipe.variant);
    if (muzzle.haze > 0 && (!hostile || heavy) && !reducedMotionProfile(a11y)) {
      this.distortion.spawn({
        x: pose.x, y: pose.y, z: pose.z,
        radius: 3.2 + muzzle.haze * 2,
        strength: muzzle.haze,
        life: 0.1,
      });
    }
    const playerId = this.state && this.state.playerId;
    // A muzzle is the source, not the hero event. Keep the two-slot weapon pool able to
    // seat the contact that follows; a player contact outranks their own muzzle.
    let priority = ownerId === playerId ? 0.72 : 0.35;
    if (heavy) priority = Math.min(0.84, priority + 0.12);
    if (muzzle.lightPeak > 0 && a11y.eventLightPeakScale > 0
      && !this._lightCulled(origin && origin.x, origin && origin.z, priority)) {
      this.lights.spawn({
        x: pose.x, y: pose.y, z: pose.z,
        color: hostile ? this._flightColors.sheath : muzzle.lightColor,
        intensity: muzzle.lightPeak * a11y.eventLightPeakScale,
        distance: muzzle.lightDistance,
        life: Math.max(0.08, muzzle.life),
        priority,
      });
    }
    if (pose) {
      gpuParticlePoolForScene(this.scene)?.fragments?.spawnMuzzle(
        pose.x, pose.y, pose.z,
        pose.ax, pose.ay, pose.az,
        recipe.flight.boltVariant,
        !!recipe.muzzle.casings,
        tint, owner?.vel,
      );
    }
    return true;
  }

  handleHit(payload, hitShield, fan = null) {
    const recipe = resolveWeaponRecipe(payload && payload.weaponId, payload);
    const pos = payload && payload.pos;
    if (!pos) return false;
    const world = this.toLocalXZ(pos.x, pos.z, _local);
    const nx = finiteOr(payload.normal && Number(payload.normal.x), 1);
    const nz = finiteOr(payload.normal && Number(payload.normal.z), 0);
    const ax = finiteOr(payload.approach && Number(payload.approach.x), -nx);
    const az = finiteOr(payload.approach && Number(payload.approach.z), -nz);
    const y = finiteOr(pos.y, .35);
    const ny = finiteOr(payload.normal?.y, .08), ay = finiteOr(payload.approach?.y, 0);
    const a11y = this._a11y();
    hexColor(hitShield ? '#5fd0ff' : recipe.muzzle.coreColor, _color);
    const skid = resolveScarSkid(nx, ny, nz, ax, ay, az, this._scarSkid ||= {});
    const plate = hitShield ? null : this._captureTargetLocal(payload.targetId, world.x, y, world.z,
      nx, ny, nz, skid.skidX, skid.skidY, skid.skidZ, null, !!payload.normal?.y);
    const seated = plate?.attached;
    if (fan && seated) {
      fan.x = pos.x + (plate.sceneX - world.x);
      fan.y = plate.sceneY;
      fan.z = pos.z + (plate.sceneZ - world.z);
      fan.onPlate = !!plate.part && !!recipe.hull.scorch;
    }
    const targetEntity = this.state?.entities?.get?.(payload.targetId);
    if (seated && payload.targetId === this.state?.playerId && payload.damage > 0
        && (payload.targetGeneration == null || payload.targetGeneration === targetEntity?.occupantGeneration)) {
      markAnchor(this._mesh(payload.targetId))?.userData?.scoreHullBreach?.(plate);
    }
    if (hitShield && recipe.shield.contact) {
      const splash = planPlayerShieldSplash(payload, targetEntity, { x: nx, z: nz }, { x: ax, z: az });
      if (splash) addShieldContact(payload.targetId, nx, 0.12, nz, 1, splash);
      if (recipe.shield.haze > 0 && !reducedMotionProfile(a11y)) {
        this.distortion.spawn({
          x: world.x, y, z: world.z,
          radius: 4.5,
          strength: recipe.shield.haze,
          life: 0.14,
        });
      }
    } else if (!hitShield && recipe.hull.surface) {
      const captured = seated ? plate : this._captureAnchorLocal(
        payload.targetId,
        world.x + nx * 0.4,
        y,
        world.z + nz * 0.4,
        nx, ny, nz,
      );
      const body = this.state?.entities?.get?.(payload.targetId);
      const handled = this.heavyImpacts.spawn(recipe.variant, captured, payload,
        Math.max(1, Number(body?.radius) || Number(payload.targetRadius) || 8),
        Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : this.heavyImpacts.time);
      if (!handled) {
        const impact = this._flashSpec(0.16, 1.9, 3.3, 1.15);
        this._spawnImpactSurface(captured, IMPACT_KIND.HULL, recipe, impact, nx, nz, ax, az, payload.targetId);
      }
    }
    // Player-priority world answer, not another full-screen particle overlay. Actual hit
    // receipts name the receiver; the existing 32-mark instanced mesh owns all new splashes.
    const heroRock = payload.ownerId != null && payload.ownerId === this.state?.playerId
      && targetEntity?.type === 'asteroid';
    let activeSurfaceSplashes = 0;
    if (heroRock) {
      for (const s of this.scorches.slots) if (s.alive && s.surfaceSplash) activeSurfaceSplashes++;
    }
    const now = Number.isFinite(worldNowFor(this.state)) ? worldNowFor(this.state) : 0;
    const splashPlan = heroRock ? planPlayerSurfaceSplash({
      ownerId: payload.ownerId, playerId: this.state?.playerId,
      targetType: targetEntity?.type, targetAlive: targetEntity?.alive !== false,
      attached: !!this._mesh(payload.targetId), hitShield: !!hitShield,
      visible: !this._lightCulled(pos.x, pos.z, 0.4),
      variant: recipe.variant, quality: this.state?.settings?.video?.particleQuality,
      now, lastAt: this._lastPlayerSurfaceSplashAt, active: activeSurfaceSplashes,
      targetRadius: targetEntity?.radius,
    }) : null;
    // One small piece escaping a player hit survives the light. Shield
    // interception, stale occupants and area damage never punch out metal.
    if (!hitShield && recipe.variant === 'autocannon' && payload.ownerId != null
        && payload.ownerId === this.state?.playerId && targetEntity?.alive !== false
        && (seated || heroRock) && (heroRock || targetEntity?.type === 'ship')
        && (payload.targetGeneration == null || payload.targetGeneration === targetEntity?.occupantGeneration)
        && (payload.damage == null || payload.damage > 0) && !payload.splash
        && !reducedMotionProfile(a11y) && !this._lightCulled(pos.x, pos.z, .4)
        && (this._lastChip == null || now < this._lastChip || now - this._lastChip >= .085)) {
      const count = gpuParticlePoolForScene(this.scene)?.fragments?.spawnStrikeChip?.(
        seated ? plate.sceneX : world.x, seated ? plate.sceneY : y, seated ? plate.sceneZ : world.z,
        nx, ny, nz, ax, ay, az, targetEntity, pos, payload.projectileId ?? this.state.tick);
      if (count) this._lastChip = now;
    }
    if (splashPlan && seated) {
      const captured = plate;
      const slot = this.scorches.spawn({
        targetId: payload.targetId, localX: captured.x, localY: captured.y, localZ: captured.z,
        nx: captured.nx, ny: captured.ny, nz: captured.nz,
        attached: captured.attached, boundKey: captured.boundKey,
        part: captured.part, surfaceSplash: true, markKind: splashPlan.markKind,
        width: splashPlan.width, height: splashPlan.width * 0.82,
        life: splashPlan.life, heat: 1, opacity: Math.min(1, a11y.flashOpacityScale ?? 1),
        seed: weaponEffectSeed(String(payload.projectileId ?? (String(payload.ownerId)+':'+String(payload.targetId)+':'+Math.floor(now*1000)))),
        r: _color.r, g: _color.g, b: _color.b,
      });
      if (slot >= 0) this._lastPlayerSurfaceSplashAt = now;
    }
    if (seated && recipe.hull.scorch && !splashPlan) {
      // SCAR SKID — the lasting mark carries the incoming shot's bearing: a grazing hit smears
      // downrange, a head-on strike stays round. Resolved from the same normal + approach truth
      // the discharge fan slants with, stored hull-local, zeroed to the legacy mark on failure.
      const scorch = this._flashSpec(recipe.hull.scorchLife, 1.8, 1.15, 1);
      const heat = heatForWeaponVariant(recipe.variant) * a11y.flashOpacityScale;
      const metal = metalScarForVariant(recipe.variant);
      const skidSize = scarSkidSize(scorch.size0, scorch.size1, skid.stretch, this._scarSkidSize ||= {});
      const captured = plate;
      // SCAR SEATS — a strike landing inside an existing kept seat is absorbed by that wound
      // instead of spawning another sibling mark: the seat widens a step, reheats under the
      // fresh hit, and creeps along the fire path. An absorbed strike never spawns and never
      // touches the history book, so the kept-slot accounting stays exact.
      const seatIndex = captured.attached ? findScarSeat(
        this.scorches.slots,
        payload.targetId,
        captured.boundKey,
        captured.x, captured.y, captured.z,
      ) : -1;
      if (seatIndex >= 0 && this.scorches.slots[seatIndex].part === captured.part) {
        this.scorches.slots[seatIndex].heat0 = heat;
        reinforceScarSeat(this.scorches.slots[seatIndex], captured.x, captured.y, captured.z);
        const seat = this.scorches.slots[seatIndex];
        seat.heatLife = metal.heatLife;
        seat.metalProfile = metal.profile;
        seat.fracture = Math.min(1, seat.fracture + metal.fracture);
      } else if (captured.attached) {
        // SCAR HISTORY — a hull under sustained fire keeps its last marks: once the book counts
        // SCAR_HISTORY_AFTER_HITS bare-hull strikes, this and later hits cool to charcoal and
        // stay target-bound for the fight (the pool's persistent path: evict-transient-first,
        // fade floor, retained across dispose), instead of every hull reading brand-new after
        // ~5 s. Skipped for absorbed strikes so the kept-slot accounting stays exact.
        const history = noteHullScorchStrike(
          this._scarHistory,
          payload.targetId,
          now,
          (grant) => {
            const s = this.scorches.slots[grant.slot];
            return !!s && s.alive === 1 && s.targetId === payload.targetId
              && s.boundKey === captured.boundKey;
          },
          captured.boundKey,
        );
        const spawned = this.scorches.spawn({
          targetId: payload.targetId,
          localX: captured.x,
          localY: captured.y,
          localZ: captured.z,
          nx: captured.nx,
          ny: captured.ny,
          nz: captured.nz,
          attached: captured.attached === true,
          boundKey: captured.boundKey,
          part: captured.part, width: skidSize.width,
          height: skidSize.height,
          skidX: captured.skidX,
          skidY: captured.skidY,
          skidZ: captured.skidZ,
          stretch: skid.stretch,
          life: history.persistent ? history.life : scorch.life,
          opacity: scorch.opacity0,
          heat, metal,
          persistent: history.persistent === true,
          r: _color.r,
          g: _color.g,
          b: _color.b,
        });
        if (spawned >= 0 && history.grantRef) history.grantRef.slot = spawned;
      }
    }
    // The settled damage receipt already lights the struck flank on craft.
    const craft = targetEntity?.type === 'ship' || targetEntity?.type === 'drone' || targetEntity?.type === 'freighter';
    if (a11y.eventLightPeakScale > 0 && !(craft && payload.contactRead?.hasSplit)) {
      const hitLight = hitLightForVariant(recipe.variant);
      const playerId = this.state && this.state.playerId;
      const playerCaused = payload.ownerId != null && payload.ownerId === playerId;
      let hitPriority = payload.targetId === playerId ? 0.95 : (playerCaused ? 0.88 : 0.40);
      if (!playerCaused && HEAVY_LIGHT_VARIANTS.has(recipe.variant)) {
        hitPriority = Math.min(0.82, hitPriority + 0.20);
      }
      if (!this._lightCulled(pos.x, pos.z, hitPriority)) {
        this.lights.spawn({
          x: world.x, y, z: world.z,
          color: hitShield ? '#5fd0ff' : recipe.muzzle.lightColor,
          intensity: hitLight[0] * (hitShield ? 1.2 : 1.28) * a11y.eventLightPeakScale,
          distance: hitLight[1] * 1.12,
          life: 0.14,
          priority: hitPriority,
        });
      }
    }
    if (hitShield) gpuParticlePoolForScene(this.scene)?.fragments?.spawnShieldImpact(world.x, y, world.z, nx, 0.1, nz);
    return true;
  }

  /**
   * Bounce flash (fh2-feel-swarm-curve-08): a bounced bolt survives, so this is not a damage
   * contact — one short impact-coloured fan at the surface point, oriented by the event normal,
   * through the same discharge pool that owns every muzzle/contact strip (no second pool, and
   * the additive budget stays the pool's bounded slots). The sim event spells the surface
   * normal {nx, ny} where ny is the z component (src/systems/weapons.js projectile:bounced).
   */
  handleBounce(payload) {
    if (this._disposed || !payload || !this.discharges) return false;
    const x = Number(payload.x), z = Number(payload.z);
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    let nx = Number(payload.nx), nz = Number(payload.ny);
    const nLen = Math.hypot(nx, nz);
    if (!(nLen > 1e-6)) { nx = 1; nz = 0; } else { nx /= nLen; nz /= nLen; }
    const recipe = resolveWeaponRecipe(payload && payload.weaponId, payload);
    const world = this.toLocalXZ(x, z, _local);
    const pose = this._impactPoseScratch;
    pose.x = world.x; pose.y = finiteOr(payload.y, 0) + .35; pose.z = world.z;
    pose.ax = nx; pose.ay = 0; pose.az = nz;
    pose.targetId = null; pose.attached = false;
    pose.approachX = NaN; pose.approachZ = NaN; pose.slant = 0;
    const flash = this._flashSpec(0.14, 1.7, 2.3, 1.15);
    flash.pxw = this._pixelWorldAt(pose.x, pose.y, pose.z);
    hexColor(recipe.muzzle.coreColor, _color);
    flash.r = _color.r; flash.g = _color.g; flash.b = _color.b;
    const priority = payload.ownerId != null && payload.ownerId === this.state?.playerId ? 0.72 : 0.4;
    return this.discharges.spawnImpact(pose, IMPACT_KIND.HULL, recipe.variant, flash, priority) !== false;
  }

  /** World units covered by one screen pixel at (x, y, z); 0 until a camera has been seen. */
  _pixelWorldAt(x, y, z) {
    const camera = this._pxCamera;
    const position = camera && camera.position;
    if (!position) return 0;
    const dx = position.x - x, dy = position.y - y, dz = position.z - z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(distance > 0)) return 0;
    return worldSizeForPixels(distance, 1, camera.fov, this._pxViewportHeight);
  }

  resetTransientMatter() {
    // Spatial transients belong to the departed world; durable hull scars remain target-bound.
    // Rebuild active field distortion from simulation on the next update instead of retaining
    // an old lens over reused scene coordinates. No simulation fields or damage history change.
    if (this.state?.render) this.state.render.projectilePressure = false;
    this.bolts.setDepthTexture(null);
    this.bolts.beginFrame();
    this._publishProjectileSample(0);
    this.projectileSample.bodies?.clear();
    this.bolts.commit();
    this.discharges.clear();
    this.heavyImpacts.clear();
    this.ribbons.clear();
    this.scorches.releaseTransient();
    this.scorches.update(0, this._scorchPoseCallback);
    this._worldSample = undefined;
    this.distortion.clear();
    this.wellDistortion.clear();
    this.lights.clear();
    clearShieldContacts();
    this._lastChip = null;
    // Pair particle reset with its clock so the first new-world emission is not erased by a
    // second rewind reset or aged by an old scene's elapsed time.
    this._lastPlayerSurfaceSplashAt = -Infinity;
    this._nearMissAcc = 0;
    this._wellDistortionQuietEmpty = false;
    this._wellDistortionQuietActiveLen = -1;
    this._wellDistortionQuietActiveRef = null;
    this._presenterQuietEmpty = false;
  }

  _publishProjectileSample(count, pursuing = 0, other = 0, trails = 0, incoming = 0) {
    if (this.state?.render) this.state.render.incomingBoltPressure = incoming;
    const sample = this.projectileSample;
    sample.trails.length = trails;
    sample.pursuingPlayer.length = pursuing;
    sample.otherSeekers.length = other;
    while (sample.rows.length > count) {
      const row = sample.rows.pop();
      sample.byId.delete(row.id);
      sample.bodies?.delete(row.id);
      row.entity = row.recipe = row.guidance = null;
      row.firerRadius = undefined;
      sample.spare.push(row);
    }
    sample.frame++;
    sample.version++;
    sample.count = count;
  }

  update(dt, context = {}) {
    this.state = context.state || this.state;
    this.helpers = context.helpers || this.helpers;
    if (typeof context.toLocalXZ === 'function') this.toLocalXZ = context.toLocalXZ;
    // The owner reads the shared exceptional scalar once per update and hands it down;
    // standalone presenters fall back to reading it themselves in _syncBolts.
    this._contextExceptionalSpeed = context.exceptionalSpeed;
    const now = this.state && worldNowFor(this.state);
    if (Number.isFinite(now)) {
      if (now < this._worldSample) this.resetTransientMatter();
      dt = Number.isFinite(this._worldSample) ? now - this._worldSample : 0;
      this._worldSample = now;
    }
    // A camera cut or target resize can happen before the next shot wakes the
    // pools. Keep its pixel floor and the depth binding on the displayed view.
    const camera = context.camera;
    const viewportHeight = context.viewportHeight || 1000;
    this._pxCamera = camera || this._pxCamera;
    this._pxViewportHeight = viewportHeight;
    this.bolts.setDepthTexture(context.depthTexture, context.depthWidth, context.depthHeight);
    // Composite quiet latch: skip residual when every weapon surface is idle.
    // Soft-GPU fps not claimed.
    if (this._presenterQuietEmpty && !context.heldShots?.length && !this._presenterQuietMaybeAwake()) {
      this._publishProjectileSample(0);
      return;
    }
    this._presenterQuietEmpty = false;
    const alpha = Number.isFinite(context.interpolationAlpha) ? context.interpolationAlpha : 1;
    const index = this.state && this.state.entityIndex;
    const entities = Array.isArray(this.state && this.state.weaponVfxProjectiles)
      ? this.state.weaponVfxProjectiles
      : (entityIndexMarked(index) && Array.isArray(index.projectiles))
      ? index.projectiles
      : ((this.state && this.state.entityList) || []);
    ageShieldContacts(dt);
    const accessibilityProfile = this._a11y();
    this.discharges.update(dt, this._dischargePoseResolver, accessibilityProfile);
    this.heavyImpacts.update(Number.isFinite(now) ? now
      : this.heavyImpacts.time + Math.max(0, dt), this._dischargePoseResolver, accessibilityProfile);
    this.bolts.setCamera(camera, viewportHeight);
    this._syncBolts(entities, alpha, camera, dt, accessibilityProfile, context.heldShots, context.tableDrawWu);
    this.scorches.update(dt, this._scorchPoseCallback);
    this._syncWellDistortion(accessibilityProfile);
    if (reducedMotionProfile(accessibilityProfile)) {
      if (this.distortion.hasLive) this.distortion.clear();
    } else this.distortion.update(dt, now);
    this.lights.update(dt);
    const vfxBudgetOn = isVfxBudgetActive(this.state);
    this.ribbons.setBudgetActive(vfxBudgetOn);
    this.ribbons.setCamera(camera, viewportHeight);
    this.ribbons.update(dt, camera && camera.position, accessibilityProfile);
    if (this._presenterAllQuiet()) this._presenterQuietLatch();
  }

  _presenterAllQuiet() {
    if (this.projectileSample.count > 0) return false;
    if (this.discharges.activeCount > 0) return false;
    if (this.scorches.live > 0 || (this.scorches.mesh && this.scorches.mesh.count > 0)) return false;
    if (this.distortion.live > 0 || (this.distortion.mesh && this.distortion.mesh.count > 0)) return false;
    if (this.lights.live > 0) return false;
    if (this.ribbons.live > 0) return false;
    // Post-export member: heavy impacts run on the same per-tick update; a live
    // effect or an unpublished retire (dirty) is not quiet.
    if (this.heavyImpacts && (this.heavyImpacts.live > 0 || this.heavyImpacts.dirty)) return false;
    if (!this.bolts._quietEmpty || this.bolts.live > 0) return false;
    if (this.wellDistortion.live > 0
      || (this.wellDistortion.mesh && this.wellDistortion.mesh.count > 0)) return false;
    if (shieldContactsActiveCount() > 0) return false;
    if (!this._wellDistortionQuietEmpty) return false;
    return true;
  }

  _presenterQuietLatch() {
    const active = this.state && this.state.fields && this.state.fields.active;
    this._presenterQuietEmpty = true;
    this._presenterQuietIndexVersion = entityIndexVersion(this.state);
    this._presenterQuietFieldsRef = active || null;
    this._presenterQuietFieldsLen = active ? active.length : 0;
  }

  // Cheap dirty wake while composite-latched. Pool live counters catch external
  // addShieldContact / well pushes; entityIndexVersion catches
  // projectile spawns. Soft-GPU fps not claimed.
  _presenterQuietMaybeAwake() {
    if (this.discharges.activeCount > 0) return true;
    if (this.scorches.live > 0) return true;
    if (this.distortion.live > 0) return true;
    if (this.lights.live > 0) return true;
    if (this.ribbons.live > 0) return true;
    if (this.heavyImpacts && (this.heavyImpacts.live > 0 || this.heavyImpacts.dirty)) return true;
    if (!this.bolts._quietEmpty || this.bolts.live > 0) return true;
    if (this.wellDistortion.live > 0) return true;
    if (shieldContactsActiveCount() > 0) return true;
    const version = entityIndexVersion(this.state);
    if (version !== this._presenterQuietIndexVersion) return true;
    const active = this.state?.fields?.active ?? null;
    const activeLen = active ? active.length : 0;
    if (active !== this._presenterQuietFieldsRef || activeLen !== this._presenterQuietFieldsLen) {
      return true;
    }
    if (activeLen && active.some(lensEligible) && !reducedMotionProfile(this._a11y())) return true;
    const index = this.state && this.state.entityIndex;
    // Match update's source precedence. Without either lane, an entity can
    // become a projectile in place without changing membership or list length.
    const published = this.state?.weaponVfxProjectiles;
    if (Array.isArray(published)) return published.length > 0;
    if (entityIndexMarked(index) && Array.isArray(index.projectiles)) return index.projectiles.length > 0;
    const list = this.state?.entityList;
    if (list) for (let i = 0; i < list.length; i++) {
      if (list[i]?.alive && list[i].type === 'projectile') return true;
    }
    return false;
  }

  _syncBolts(entities, alpha, camera, dt = 0, accessibilityProfile = this._a11y(), heldShots = null, tableDrawWu) {
    const retired = this.state?.boltRetirements ?? recentBoltRetirements(this.state);
    const fades = retired ? collectRetiredBolts(this, retired) : 0;
    // Rank width (fh2-feel-swarm-curve-08): one uniform, set from the live run record each
    // sync so the first shot after a rank-up already draws fatter. Hostile bolts ignore it.
    this.bolts.setTotalRanks(this._rankTotal());
    this.bolts.beginFrame(dt, accessibilityProfile);
    const camPos = camera && camera.position;
    const state = this.state;
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    const ribbonDrawWu = tableDrawWu ?? tableVfxDrawWuFromState(state);
    const budget = POOL_CAPS.bolts;
    const busyAt = budget.cap * budget.busyFraction;
    const crowded = entities.length > busyAt;
    let hostileCount = 0, incoming = 0;
    const clearance = Math.max(8, Number(player?.radius) || 10);
    const nearSq = (7 * clearance) ** 2;
    // Owned exceptional-speed scalar, shared per update: the player's own fire earns a
    // longer, wider connected wake (the same contract the trail-plan path applies).
    const exceptionalSpeed = this._contextExceptionalSpeed
      ?? ((state && state.settings && state.settings.video && state.settings.video.motionReduce)
        ? 0 : readOwnedExceptionalSpeed(state));
    const sweepStep = Number.isFinite(dt) && dt > 0 ? Math.min(dt, BOLT_SWEEP_MAX_STEP_S) : 0;
    this._nearMissAcc += dt;
    let checkNearMiss = this._nearMissAcc >= 0.05;
    if (checkNearMiss) {
      this._nearMissAcc = 0;
      checkNearMiss = !reducedMotionProfile(accessibilityProfile) && !!player?.pos;
    }
    const nearPlayer = checkNearMiss && this.toLocalXZ(player.pos.x, player.pos.z, this._nearMissPlayerLocal);
    const playerX = nearPlayer && nearPlayer.x, playerZ = nearPlayer && nearPlayer.z;
    const sample = this.projectileSample;
    let count = 0, pursuing = 0, other = 0, trails = 0;
    // Continue the terminal segment in the same bolt batch once the worker's
    // one-frame contact leaves it. A piercing round still in flight wins.
    const end = entities.length + (heldShots?.length || 0);
    for (let i = 0; i < end; i++) {
      const held = i >= entities.length;
      const entity = held ? heldShots[i - entities.length] : entities[i];
      if (held && entity.projectileId != null && this.bolts.byEntity.has(entity.projectileId)) continue;
      if (!entity || !entity.alive || entity.type !== 'projectile') continue;
      const hostile = !entity.terminal && entity.ownerId !== state?.playerId
        && (player?.team == null || entity.team !== player.team);
      if (crowded && hostile) hostileCount++;
      const recipe = projectileRecipe(entity);
      const prev = entity.prevPos || entity.pos;
      const committed = !!(entity.latestPos && (entity.weaponDrawKey || entity.visualRecipe));
      const currX = committed ? entity.pos.x : interpolate(prev, entity.pos, alpha, 'x');
      const currZ = committed ? entity.pos.z : interpolate(prev, entity.pos, alpha, 'z');
      const currLocal = this.toLocalXZ(currX, currZ, _local);
      const y = committed ? finiteOr(entity.pos.y, 0) : interpolate(prev, entity.pos, alpha, 'y');
      const from = entity.sweepFrom ?? (committed || entity.flags?.noInterp ? entity.pos : prev);
      const fromY = finiteOr(from.y, y);
      _ribbonWorld.x = currX;
      _ribbonWorld.z = currZ;
      const onFrame = projectileOnReadableFrame(
        state,
        _ribbonWorld,
        player && player.pos,
        ribbonDrawWu,
        _ribbonLookAt,
        from,
      );
      const hot = entity.hotStreak === true || entity.data?.hotStreak === true;
      const threaded = hot || entity.goldThread === true || entity.data?.goldThread === true;
      const ribbonWake = recipeUsesRibbonWake(recipe);
      const ribbon = !entity.terminal && (threaded || ribbonWake);
      const sampleRow = seatProjectile(sample, count++, entity.id);
      // Particle wakes alone need body history. Keep offscreen positions in
      // sequence, but never walk ribbon-only shots again in the trail pass.
      if (!ribbon && !ribbonWake && recipe.trail) sample.trails[trails++] = sampleRow;
      const generation = entity.occupantGeneration ?? 0;
      const worldEpoch = entity.worldEpoch ?? 0;
      // Core clears ownerId when the firing hull retires (null locally, 0 on the draw
      // wire). The round keeps its launch size. Only unstamped rows need owner identity
      // as a fallback for a recycled projectile whose presentation object was reused.
      const ownerChanged = entity.occupantGeneration == null && entity.ownerId != null && entity.ownerId !== 0
        && (sampleRow.ownerId !== entity.ownerId || sampleRow.ownerGeneration !== (entity.ownerGeneration ?? null));
      if (!sampleRow.entity || sampleRow.life !== generation || sampleRow.worldEpoch !== worldEpoch || ownerChanged
          || (entity.occupantGeneration == null && sampleRow.entity !== entity)) {
        this.ribbons.release(entity.id);
        if (sampleRow.entity) sample.bodies?.delete(entity.id);
        sampleRow.firerRadius = undefined;
        // Keep a volley already in flight in its original livery when a
        // new card lands. Specialist rounds retain their own cross-sections.
        sampleRow.wake = ribbonWake && player && entity.ownerId === player.id
          && (entity.ownerGeneration == null || entity.ownerGeneration === player.occupantGeneration)
          && (recipe.variant === 'pulse-bolt' || recipe.variant === 'autocannon' || recipe.variant === 'bank-stream')
          ? this._playerWake(state, player) : null;
      }
      // A killing shot changes to gold. A white-hot shot keeps its original filament.
      if (sampleRow.threaded !== threaded && sampleRow.threaded != null) this.ribbons.release(entity.id);
      sampleRow.threaded = threaded;
      sampleRow.entity = entity;
      sampleRow.life = generation;
      sampleRow.worldEpoch = worldEpoch;
      sampleRow.recipe = recipe;
      sampleRow.x = currX;
      sampleRow.y = y;
      sampleRow.z = currZ;
      sampleRow.lx = currLocal.x;
      sampleRow.lz = currLocal.z;
      sampleRow.onFrame = onFrame;
      sampleRow.terminal = !!entity.terminal;
      sampleRow.ribbon = ribbon;
      sampleRow.ribbonVisible = ribbon && onFrame;
      sampleRow.ownerId = entity.ownerId;
      sampleRow.ownerGeneration = entity.ownerGeneration ?? null;
      sampleRow.guidance = null;
      if (!entity.terminal && (entity.data?.kind === 'missile' || recipe.family === 'missile')) {
        // The committed draw row owns position, while the structural mirror
        // owns mutable guidance. Never attach another life to a held segment.
        const guide = state?.entities?.get?.(entity.id);
        if (guide?.alive && guide.type === 'projectile' && (guide === entity
            || (committed && entity.occupantGeneration != null && guide.occupantGeneration === generation
              && (guide.worldEpoch == null || guide.worldEpoch === worldEpoch)))
            && seekerTellOfProjectile(guide.data)) {
          sampleRow.guidance = guide;
          if (seekerTellHuntsPlayer(guide.data, state.playerId, player?.occupantGeneration)) {
            sample.pursuingPlayer[pursuing++] = sampleRow;
          } else sample.otherSeekers[other++] = sampleRow;
        }
      }
      // The first qualifying pass at 20 Hz gets the haze. Reuse this frame's
      // displayed head even when the worker already interpolated its sweep.
      if (checkNearMiss && !entity.terminal && entity.ownerId !== state.playerId && recipe.flight.mode !== FLIGHT_MODE.NONE) {
        const dx = currLocal.x - playerX, dy = y - (player.pos.y || 0), dz = currLocal.z - playerZ;
        const dist2 = dx * dx + dy * dy + dz * dz;
        if (dist2 < NEAR_MISS_RADIUS * NEAR_MISS_RADIUS && dist2 > 1.5 * 1.5) {
          this._nearMissSpec.x = currLocal.x;
          this._nearMissSpec.y = y + 0.4;
          this._nearMissSpec.z = currLocal.z;
          this._nearMissSpec.strength = 0.55 * (1 - Math.sqrt(dist2) / NEAR_MISS_RADIUS);
          this.distortion.spawn(this._nearMissSpec);
          checkNearMiss = false;
        }
      }
      if (entity.terminal && onFrame) {
        const slot = this.ribbons.byEntity.get(entity.id);
        if (slot != null && this.ribbons.occupantGenerations[slot] === generation
            && this.ribbons.worldEpochs[slot] === worldEpoch) {
          this.ribbons.pushHead(entity.id, currLocal.x, y, currLocal.z);
          this.ribbons.release(entity.id);
        }
      }
      let ink;
      if (ribbon) {
        if (onFrame) {
          this.ribbons.detachReleased(entity.id, generation, worldEpoch);
          if (!this.ribbons.byEntity.has(entity.id)) {
            ink = boltInk(recipe, entity.team, threaded, hot);
            const wake = !threaded && sampleRow.wake && boltHueFamily(entity.team) === 'cool' ? sampleRow.wake : null;
            const ribbon = this._ribbonSpec;
            ribbon.entityId = entity.id;
            ribbon.occupantGeneration = generation;
            ribbon.worldEpoch = worldEpoch;
            const start = this.toLocalXZ(from.x, from.z, this._prevLocal);
            ribbon.x = start.x; ribbon.y = fromY; ribbon.z = start.z;
            // Exceptional wake: same bounded amplification the trail plan applied —
            // length on the linger, brightness on the cross-section.
            const amplify = entity.ownerId === (state && state.playerId)
              ? exceptionalSpeed : 0;
            ribbon.width = threaded ? 0.82
              : recipe.flight.ribbonWidth * (wake?.width ?? 1) * Math.min(1.15, 1 + amplify * 0.15);
            ribbon.linger = threaded ? 0.16 : recipe.flight.ribbonLinger * Math.min(1.4, 1 + amplify * 0.4);
            // Authored wake cross-section. Without this the pool falls back to a width-derived
            // guess, which is right for ten of the twelve families but cannot tell a motor's
            // vapour sheet from a plasma braid, so missile and torpedo wakes read as plasma.
            ribbon.profile = ink.profile ?? wake?.profile ?? recipe.flight.ribbonProfile;
            ribbon.colorHead = wake?.head ?? ink.head;
            ribbon.colorTail = wake?.tail ?? ink.tail;
            this.ribbons.spawn(ribbon);
          }
          this.ribbons.pushHead(entity.id, currLocal.x, y, currLocal.z);
        } else {
          this.ribbons.release(entity.id);
        }
      }
      const motor = recipe.flight.motor === true;
      if (recipe.flight.mode !== FLIGHT_MODE.ENERGY_CARD && (!motor || entity.terminal)) continue;
      // A round keeps its launch size after the firer dies or its id recycles.
      if (sampleRow.firerRadius === undefined && entity.ownerId != null) {
        const firer = state?.entities?.get?.(entity.ownerId);
        if (firer && firer.alive !== false && firer.radius > 0
            && (entity.ownerGeneration == null || firer.occupantGeneration === entity.ownerGeneration)) {
          sampleRow.firerRadius = Number(firer.radius);
        }
      }
      if (!onFrame) continue;
      if (motor) {
        const root = this._mesh(entity.id);
        if (root && !this._motorMeshes.has(root)) {
          // The pooled motor replaces the legacy emissive capsules; body and warhead stay.
          const core = root.getObjectByName('ProjectileMissileExhaust');
          const sheath = root.getObjectByName('ProjectileMissileExhaustSheath');
          if (core) core.visible = false;
          if (sheath) sheath.visible = false;
          this._motorMeshes.add(root);
        }
      }
      const rawVx = entity.vel && Number(entity.vel.x);
      const rawVz = entity.vel && Number(entity.vel.z);
      let vx = Number.isFinite(rawVx) ? rawVx : 0;
      let vz = Number.isFinite(rawVz) ? rawVz : 0;
      let vy = finiteOr(entity.vel?.y, 0);
      let speed = vy ? Math.hypot(vx, vy, vz) : Math.hypot(vx, vz);
      if (speed < 1e-5) { vx = 1; vy = vz = 0; speed = 1; }
      ink ??= boltInk(recipe, entity.team, threaded, hot);
      const dist = camPos
        ? Math.hypot(camPos.x - currLocal.x, camPos.y - y, camPos.z - currLocal.z)
        : 80;
      const lodScale = dist > FULL_LOD_DISTANCE ? 0.92 : 1;
      const bolt = this._boltSpec;
      const ax = vx / speed;
      const ay = vy / speed;
      const az = vz / speed;
      // Use the displayed bolt pose. A distant barrage, a retiring sweep or
      // a shot travelling away should never punch a hole in the player's VFX.
      if (hostile && !held && player?.pos && incoming < 1 && boltHueFamily(entity.team) === 'warm') {
        const dx = player.pos.x - currX, dy = (player.pos.y || 0) - y, dz = player.pos.z - currZ;
        const distanceSq = dx * dx + dy * dy + dz * dz;
        const along = dx * ax + dy * ay + dz * az;
        if (distanceSq < nearSq && along > 0) {
          const missSq = Math.max(0, distanceSq - along * along);
          incoming = Math.max(incoming, (1 - distanceSq / nearSq) * Math.max(0, 1 - missSq / (9 * clearance * clearance)));
        }
      }
      const streakSeconds = Math.max(0, recipe.flight.dashLength * lodScale)
        / PROJECTILE_STREAK_REFERENCE_SPEED;
      let travelAtHead = Infinity;
      if (Number.isFinite(entity.travelDistance)) {
        const signedPastLatest = committed
          ? ((currX - entity.latestPos.x) * ax + (currZ - entity.latestPos.z) * az
            + (y - finiteOr(entity.latestPos.y, y)) * ay)
          : 0;
        travelAtHead = Math.max(0, entity.travelDistance + signedPastLatest);
      }
      const streakTime = speed * streakSeconds > 1e-5
        ? Math.min(streakSeconds, travelAtHead / speed)
        : 0;
      // The swept segment: the distance travelled since the last drawn frame plus a short tail,
      // never back past the muzzle. The simulation's own sweep (a terminal hit, a sweepFrom) wins
      // when it reaches further. The authored head streak rides separately in bolt.length.
      const sweptLen = Math.min(travelAtHead, speed * sweepStep * BOLT_SWEEP_TAIL);
      const sweepX = currX - from.x, sweepY = y - fromY, sweepZ = currZ - from.z;
      const sweep = entity.terminal || sweepX * sweepX + sweepY * sweepY + sweepZ * sweepZ > sweptLen * sweptLen;
      const tailLocal = this.toLocalXZ(sweep ? from.x : currX - ax * sweptLen,
        sweep ? from.z : currZ - az * sweptLen, this._prevLocal);
      bolt.entityId = entity.id;
      bolt.occupantGeneration = entity.occupantGeneration;
      bolt.x = currLocal.x; bolt.y = y; bolt.z = currLocal.z;
      bolt.prevX = tailLocal.x; bolt.prevY = sweep ? fromY : y - ay * sweptLen; bolt.prevZ = tailLocal.z;
      bolt.ax = ax; bolt.ay = ay; bolt.az = az;
      bolt.length = motor ? recipe.flight.dashLength * lodScale : speed * streakTime;
      const playerBolt = !motor && entity.ownerId === (this.state && this.state.playerId);
      // Folded shots (fh2-feel-swarm-curve-13): a row carrying folds draws fatter — +10% a
      // fold, capped at +50% — so a capped volley reads as heavier bolts, not missing ones.
      // Only folded player rows carry foldCount (the draw-frame row's fold column); every other row multiplies by 1.
      const foldBoost = 1 + Math.min(0.5, 0.1 * (entity.foldCount | 0));
      bolt.width = boltWorldWidth(recipe.flight.width, playerBolt) * foldBoost; bolt.intensity = recipe.flight.intensity;
      bolt.variant = recipe.flight.boltVariant;
      bolt.coreR = ink.core.r; bolt.coreG = ink.core.g; bolt.coreB = ink.core.b;
      bolt.sheathR = ink.sheath.r; bolt.sheathG = ink.sheath.g; bolt.sheathB = ink.sheath.b;
      bolt.minPixels = boltPixelFloor(recipe.flight.pixelFloor, playerBolt);
      boltHeadCap(recipe.flight, sampleRow.firerRadius, _headCap);
      bolt.headCapLength = _headCap.length;
      bolt.headCapWidth = _headCap.width;
      bolt.playerOwned = playerBolt;
      if (motor) {
        // No smear for a powered nozzle: the flame's front sits on the actual missile rear and
        // reaches back from there (the pool anchors a streak's front at its head).
        const rear = Math.max(.35, finiteOr(entity.radius, .7));
        bolt.x -= ax * rear; bolt.y -= ay * rear; bolt.z -= az * rear;
        bolt.prevX = bolt.x; bolt.prevY = bolt.y; bolt.prevZ = bolt.z;
      }
      this.bolts.writeBolt(bolt);
    }
    if (state?.render) state.render.projectilePressure = hostileCount > busyAt;
    this._publishProjectileSample(count, pursuing, other, trails, incoming);
    if (fades) fadeRetiredBolts(this, fades, accessibilityProfile);
    for (const entityId of this.ribbons.byEntity.keys()) {
      if (!sample.byId.get(entityId)?.ribbon) this.ribbons.release(entityId);
    }
    this.bolts.commit();
  }

  _syncWellDistortion(accessibilityProfile) {
    const field = this.wellDistortion;
    const active = this.state?.fields?.active ?? null;
    const activeLen = active ? active.length : 0;
    if (this._wellDistortionQuietEmpty
      && active === this._wellDistortionQuietActiveRef
      && activeLen === this._wellDistortionQuietActiveLen
      && field.live === 0
      && !(field.mesh && field.mesh.count > 0)
      && (!activeLen || !active.some(lensEligible) || reducedMotionProfile(accessibilityProfile ?? this._a11y()))) {
      return;
    }
    const slots = field.slots;
    let live = 0;
    const count = activeLen && !reducedMotionProfile(accessibilityProfile ?? this._a11y()) ? activeLen : 0;
    for (let i = 0; i < count && live < field.capacity; i++) {
      const rec = active[i];
      if (!lensEligible(rec)) continue;
      const radius = rec.radius ?? rec.distortionRadius;
      const strength = rec.distortionStrength ?? rec.strength ?? 1;
      const local = this.toLocalXZ(rec.center.x, rec.center.z, this._wellLocal);
      const s = slots[live++];
      s.alive = 1;
      s.x = local.x;
      s.y = fieldEmitterHeight(rec, this.state);
      s.z = local.z;
      s.radius = radius;
      s.strength = wellDistortionGpuStrength(radius, strength);
      s.mode = DISTORTION_MODE.LENS;
      s.maxPixels = POWER_LENS_MAX_PIXELS;
      s.life = Infinity;
      s.age = 0;
    }
    for (let i = live; i < field.capacity; i++) slots[i].alive = 0;
    // Keep DistortionField.live in sync — well slots are written here, not via spawn().
    field.live = live;
    // The well lens is re-synced from scratch each frame, so dt is 0; hand it the simulation clock
    // directly or its shader has no time at all. Reduced motion already zeroes every well above.
    field.update(0, this.state && worldNowFor(this.state));
    if (live === 0) {
      this._wellDistortionQuietEmpty = true;
      this._wellDistortionQuietActiveLen = activeLen;
      this._wellDistortionQuietActiveRef = active;
    } else {
      this._wellDistortionQuietEmpty = false;
    }
  }

  _socketPose(ownerId, origin, angle) {
    const pose = ownerId != null && this.helpers && this.helpers.socketWorldPose
      ? this.helpers.socketWorldPose(ownerId, WEAPON_SOCKET_NAME)
      : null;
    if (pose) {
      const local = this.toLocalXZ(pose.x, pose.z, _local);
      this._socketScratch.x = local.x;
      this._socketScratch.y = Number.isFinite(pose.y) ? pose.y : 0.4;
      this._socketScratch.z = local.z;
      this._socketScratch.ax = finiteOr(pose.forwardX, Math.cos(angle || 0));
      this._socketScratch.ay = finiteOr(pose.forwardY, 0);
      this._socketScratch.az = finiteOr(pose.forwardZ, Math.sin(angle || 0));
      return this._socketScratch;
    }
    const local = origin ? this.toLocalXZ(origin.x, origin.z, _local) : _local;
    this._socketScratch.x = local.x;
    this._socketScratch.y = finiteOr(origin?.y, 0.4);
    this._socketScratch.z = local.z;
    this._socketScratch.ax = Math.cos(angle || 0);
    this._socketScratch.ay = 0;
    this._socketScratch.az = Math.sin(angle || 0);
    return this._socketScratch;
  }

  _markBinding(mesh, targetId) {
    const key = mesh.userData?.sfStableEntityKey ?? mesh.userData?.presentationOccupantGeneration;
    if (key != null) return key;
    const live = this.state?.entities?.get?.(targetId);
    if (live?.occupantGeneration != null) return live.occupantGeneration;
    if (!live || mesh.userData?.sfBoundEntityId !== targetId) return mesh.uuid;
    // Legacy bodies can replace a mesh while the same actor is alive.
    // Name that lifetime without retaining a retired actor in the pools.
    const tokens = this._legacyMarks ||= new WeakMap();
    let token = tokens.get(live);
    if (!token) tokens.set(live, token = Symbol());
    return token;
  }

  _captureTargetLocal(targetId, x, y, z, nx, ny, nz, sx = 0, sy = 0, sz = 0, beam = null, spatial = false) {
    const mesh = this._mesh(targetId);
    if (!mesh) return this._captureAnchorLocal(targetId, x, y, z, nx, ny, nz);
    const anchor = markAnchor(mesh);
    const tick = beam?.simTick ?? beam?.tick;
    const cache = beam && Number.isSafeInteger(tick) ? (this._cutSeats ||= new Map()) : null;
    if (cache) {
      anchor.worldToLocal(_seatPoint.set(x, y, z));
      anchor.getWorldQuaternion(_worldQuat);
      _seatNormal.set(nx, ny, nz).applyQuaternion(_worldQuat.invert());
      const last = cache.get(beam.beamKey);
      if (last && last.anchor === anchor && last.targetId === targetId
        && last.life === beam.contactLife && last.boundKey === this._markBinding(mesh, targetId)
        && last.burst === beam.beamBurst && last.owner === beam.ownerId && last.source === beam.sourceLife
        && (tick === last.tick || tick === last.tick + 1)
        && last.point.distanceToSquared(_seatPoint) < 1e-12 && last.normal.distanceToSquared(_seatNormal) < 1e-12
        && last.part.geometry === last.geometry && onVisiblePlate(last.part, anchor)) {
        last.tick = tick;
        return last;
      }
    }
    const part = clipScarSeat(anchor, _offset.set(x, y, z), nx, nz, ny, spatial);
    if (!part) {
      return Object.assign(this._targetScratch, { attached: false, boundKey: null, part: null,
        x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, skidX: 0, skidY: 0, skidZ: 0, sceneX: 0, sceneY: 0, sceneZ: 0 });
    }
    const seat = this._captureAnchorLocal(targetId, _offset.x, _offset.y, _offset.z, nx, ny, nz, sx, sy, sz);
    // A transform-only receiver binds the mark but supplies no triangles to project.
    seat.part = part.isMesh ? part : null;
    if (cache && part.isMesh) {
      cache.delete(beam.beamKey);
      if (cache.size >= 32) cache.delete(cache.keys().next().value);
      cache.set(beam.beamKey, { ...seat, anchor, targetId, tick, geometry: part.geometry,
        life: beam.contactLife, burst: beam.beamBurst, owner: beam.ownerId, source: beam.sourceLife,
        point: _seatPoint.clone(), normal: _seatNormal.clone() });
    }
    return seat;
  }

  _captureAnchorLocal(targetId, worldX, worldY, worldZ, nx, ny, nz, skidX = 0, skidY = 0, skidZ = 0) {
    const mesh = targetId != null ? this._mesh(targetId) : null;
    const out = this._targetScratch;
    out.boundKey = null;
    out.part = null; out.sceneX = worldX; out.sceneY = worldY; out.sceneZ = worldZ;
    out.skidX = 0; out.skidY = 0; out.skidZ = 0;
    if (!mesh) {
      out.x = worldX; out.y = worldY; out.z = worldZ;
      out.nx = nx; out.ny = ny; out.nz = nz; out.attached = false;
      out.skidX = skidX; out.skidY = skidY; out.skidZ = skidZ;
      return out;
    }
    const anchor = markAnchor(mesh);
    _offset.set(worldX, worldY, worldZ);
    anchor.worldToLocal(_offset);
    anchor.getWorldQuaternion(_worldQuat);
    _invQuat.copy(_worldQuat).invert();
    _axis.set(nx, ny, nz).applyQuaternion(_invQuat);
    out.nx = _axis.x; out.ny = _axis.y; out.nz = _axis.z;
    if (skidX !== 0 || skidY !== 0 || skidZ !== 0) {
      // The skid is stored hull-local so it turns with the hull, exactly like the seat normal.
      _axis.set(skidX, skidY, skidZ).applyQuaternion(_invQuat);
      out.skidX = _axis.x; out.skidY = _axis.y; out.skidZ = _axis.z;
    }
    out.x = _offset.x; out.y = _offset.y; out.z = _offset.z;
    out.attached = true;
    out.boundKey = this._markBinding(mesh, targetId);
    return out;
  }

  /** Hull-local mark. A missing anchor returns null so the local offset is never drawn as a world card. */
  _worldFromTargetLocal(slot, mesh = this._mesh(slot.targetId), serial = 0) {
    if (!mesh) return null;
    const out = this._scorchPoseScratch;
    const anchor = markAnchor(mesh);
    // getWorldQuaternion also updates matrixWorld. All scars on this hull
    // share that transform within this synchronous pool update only.
    let rotation = _worldQuat;
    if (serial) {
      let cached = this._scorchAnchors.get(anchor);
      if (!cached) {
        cached = { serial: 0, rotation: new THREE.Quaternion() };
        this._scorchAnchors.set(anchor, cached);
      }
      if (cached.serial !== serial) {
        anchor.getWorldQuaternion(cached.rotation);
        cached.serial = serial;
      }
      rotation = cached.rotation;
    } else anchor.getWorldQuaternion(rotation);
    _offset.set(slot.localX, slot.localY, slot.localZ).applyMatrix4(anchor.matrixWorld);
    _axis.set(slot.nx, slot.ny, slot.nz).applyQuaternion(rotation);
    out.anchor = anchor;
    out.x = _offset.x; out.y = _offset.y; out.z = _offset.z;
    out.nx = _axis.x; out.ny = _axis.y; out.nz = _axis.z;
    if (slot.skidX !== 0 || slot.skidY !== 0 || slot.skidZ !== 0) {
      // The skid rides the hull: rotate it with the same quaternion as the seat normal
      // (inf-scar-skid) so a scarred hull turning away still shows the hit's true bearing.
      _axis.set(slot.skidX, slot.skidY, slot.skidZ).applyQuaternion(rotation);
      out.skidX = _axis.x; out.skidY = _axis.y; out.skidZ = _axis.z;
    } else {
      out.skidX = 0; out.skidY = 0; out.skidZ = 0;
    }
    return out;
  }

  _spawnImpactSurface(captured, kind, recipe, flash, nx, nz, apx, apz, targetId) {
    const pose = this._impactPoseScratch;
    pose.x = captured.x; pose.y = captured.y; pose.z = captured.z;
    pose.ax = captured.nx; pose.ay = captured.ny; pose.az = captured.nz;
    pose.targetId = targetId != null ? targetId : null;
    pose.attached = captured.attached === true;
    pose.approachX = apx;
    pose.approachZ = apz;
    // Signed lean of the incoming path around the outward normal: head-on hits keep a symmetric
    // fan, grazing hits smear it downrange. This is presentation, never a fabricated force axis.
    const into = apx * nx + apz * nz;
    const side = apx * nz - apz * nx;
    pose.slant = Math.atan2(side, Math.max(0.25, -into));
    flash.r = _color.r; flash.g = _color.g; flash.b = _color.b;
    // Retain the hull-local contact, but measure its pixel floor in the camera's scene space.
    const mesh = pose.attached ? this._mesh(targetId) : null;
    if (mesh) {
      _offset.set(pose.x, pose.y, pose.z);
      markAnchor(mesh).localToWorld(_offset);
      flash.pxw = this._pixelWorldAt(_offset.x, _offset.y, _offset.z);
    } else {
      flash.pxw = this._pixelWorldAt(pose.x, pose.y, pose.z);
    }
    const priority = targetId === (this.state && this.state.playerId) ? 0.9 : 0.4;
    this.discharges.spawnImpact(pose, kind, recipe.variant, flash, priority);
  }

  /** Source slots follow their firing socket; impact slots re-lift retained target-local hits. */
  _resolveSurfacePose(slot) {
    const cp = Math.cos(slot.pitch);
    const nx = cp * Math.cos(slot.angle);
    const ny = Math.sin(slot.pitch);
    const nz = cp * Math.sin(slot.angle);
    if (slot.role === SURFACE_ROLE.IMPACT || slot.useLiveSocket === false) {
      const out = this._surfacePoseScratch;
      const mesh = slot.targetId != null ? this._mesh(slot.targetId) : null;
      if (slot.attached && !mesh) return null;
      if (slot.attached && slot.ownerGeneration != null
        && mesh.userData?.presentationOccupantGeneration !== slot.ownerGeneration) return null;
      if (slot.attached && slot.guardBinding && this._foreignMarkBinding(mesh, slot)) return null;
      if (!mesh) {
        out.x = slot.x; out.y = slot.y; out.z = slot.z;
        out.ax = nx; out.ay = ny; out.az = nz;
        return out;
      }
      const anchor = markAnchor(mesh);
      anchor.getWorldQuaternion(_worldQuat);
      _offset.set(slot.x, slot.y, slot.z).applyMatrix4(anchor.matrixWorld);
      _axis.set(nx, ny, nz).applyQuaternion(_worldQuat);
      out.x = _offset.x; out.y = _offset.y; out.z = _offset.z;
      out.ax = _axis.x; out.ay = _axis.y; out.az = _axis.z;
      return out;
    }
    if (slot.ownerId == null) return null;
    const exactSocket = slot.ownerGeneration == null
      || this._mesh(slot.ownerId)?.userData?.presentationOccupantGeneration === slot.ownerGeneration;
    const socket = exactSocket && this.helpers && this.helpers.socketWorldPose
      ? this.helpers.socketWorldPose(slot.ownerId, WEAPON_SOCKET_NAME)
      : null;
    if (socket) {
      const local = this.toLocalXZ(socket.x, socket.z, this._dischargeLocal);
      const pose = this._dischargePose;
      pose.x = local.x; pose.y = finiteOr(socket.y, 0.4); pose.z = local.z;
      pose.ax = finiteOr(socket.forwardX, 1); pose.ay = finiteOr(socket.forwardY, 0);
      pose.az = finiteOr(socket.forwardZ, 0);
      return pose;
    }
    // Only the player's retained source may keep firing without a resolvable socket; a
    // dead/decorative owner is killed by the pool instead of sticking in mid-air.
    if (slot.ownerGeneration == null && slot.ownerId !== this.state?.playerId) return null;
    const out = this._surfacePoseScratch;
    out.x = slot.x; out.y = slot.y; out.z = slot.z;
    out.ax = nx; out.ay = ny; out.az = nz;
    return out;
  }

  _resolveScorchPose(slot, serial = 0) {
    if (!slot.attached || slot.targetId == null) {
      const out = this._scorchPoseScratch;
      out.anchor = null; out.surfaceRadius = 0;
      out.x = slot.localX; out.y = slot.localY; out.z = slot.localZ;
      out.nx = slot.nx; out.ny = slot.ny; out.nz = slot.nz;
      out.skidX = slot.skidX; out.skidY = slot.skidY; out.skidZ = slot.skidZ;
      return out;
    }
    const mesh = this._mesh(slot.targetId);
    const foreign = mesh ? this._foreignMarkBinding(mesh, slot) : false;
    if (!mesh || foreign) {
      // Transient flashes die with the ship or with a pooled identity change.
      // A persistent scar stays on the record and is not drawn on the foreign hull.
      const drop = !slot.persistent && (foreign || this._markEntityGone(slot.targetId));
      return drop ? false : null;
    }
    const pose = this._worldFromTargetLocal(slot, mesh, serial);
    pose.surfaceRadius = 0;
    if (slot.surfaceSplash) {
      const target = this.state?.entities?.get?.(slot.targetId);
      if (target?.type === 'asteroid' && Number.isFinite(target.radius) && target.radius > 0) {
        _receiverCentre.setFromMatrixPosition(mesh.matrixWorld);
        pose.surfaceX = _receiverCentre.x;
        pose.surfaceY = _receiverCentre.y;
        pose.surfaceZ = _receiverCentre.z;
        pose.surfaceRadius = target.radius;
      }
    }
    return pose;
  }

  _foreignMarkBinding(mesh, slot) {
    const data = mesh.userData;
    if (!data) return false;
    if (data.sfBoundEntityId != null && data.sfBoundEntityId !== slot.targetId) return true;
    if (slot.boundKey != null && this._markBinding(mesh, slot.targetId) !== slot.boundKey) return true;
    if (slot.cutLife != null) {
      const life = this.state?.entities?.get?.(slot.targetId)?.occupantGeneration;
      if (life != null && life !== slot.cutLife) return true;
      if (data.presentationOccupantGeneration != null && data.presentationOccupantGeneration !== slot.cutLife) return true;
    }
    return false;
  }

  _markEntityGone(targetId) {
    const entities = this.state && this.state.entities;
    if (!entities || typeof entities.get !== 'function') return false;
    const body = entities.get(targetId);
    return !body || body.alive === false;
  }

  _mesh(entityId) {
    const meshes = this.state && this.state.render && this.state.render.meshes;
    if (meshes && typeof meshes.get === 'function') return meshes.get(entityId);
    return null;
  }

  _a11y() {
    return resolveVfxAccessibilityProfile(this.state && this.state.settings);
  }

  /** Total held Swarm ranks in the presented run (0 outside a ranked run); read once per sync. */
  _rankTotal(state = this.state) {
    return swarmRankTotal(state && state.run);
  }

  // Early light cull: the 2-slot weapon pool is precious, so a light nobody can see is
  // never admitted. Player-involved beats always survive; everything else must sit inside
  // the live look-at envelope. Uncertain coordinates never cull.
  _lightCulled(worldX, worldZ, priority) {
    if (priority >= 0.9) return false;
    if (!Number.isFinite(worldX) || !Number.isFinite(worldZ)) return false;
    const state = this.state;
    const player = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId)
      : null;
    if (!player || !player.pos) return false;
    this._lightCullWorld.x = worldX;
    this._lightCullWorld.z = worldZ;
    const look = tableLookAtDelta(state, player.pos, this._lightCullWorld, this._lightCullLook);
    return !shouldDrawTableVfx(look.x, look.z, tableVfxDrawWuFromState(state));
  }

  // Mining carves a molten work-face into the rock. Coordinates are frame-local, matching
  // the presenter's internal contact space; the caller converts from galactic-global.
  stampMiningScar(targetId, localX, localY, localZ, nx, ny, nz, size = 1.7, heat = 1.0, markKind = 0, fracture = 0) {
    const captured = this._captureTargetLocal(
      targetId,
      Number.isFinite(localX) ? localX : 0,
      Number.isFinite(localY) ? localY : 0.3,
      Number.isFinite(localZ) ? localZ : 0,
      Number.isFinite(nx) ? nx : 0,
      Number.isFinite(ny) ? ny : 1,
      Number.isFinite(nz) ? nz : 0,
    );
    if (!captured.attached || !captured.part?.isMesh) return false;
    const scorch = this._flashSpec(6.0, size, size * 0.72, 1);
    // A gouge is a chip in the stone. Heat still rides the slot; the face itself is pale rock.
    hexColor(markKind === CONTACT_MARK_KINDS.gouge ? '#c8c0a8' : '#ff7a2a', _color);
    this.scorches.spawn({
      targetId: targetId != null ? targetId : null,
      localX: captured.x,
      localY: captured.y,
      localZ: captured.z,
      nx: captured.nx,
      ny: captured.ny,
      nz: captured.nz,
      attached: captured.attached === true,
      boundKey: captured.boundKey,
      part: captured.part, width: scorch.size0,
      height: scorch.size1,
      life: scorch.life,
      opacity: scorch.opacity0,
      heat,
      markKind,
      fracture,
      r: _color.r,
      g: _color.g,
      b: _color.b,
    });
    return true;
  }

  // Durable presentation of one gameplay scar. The short hit flash stays a separate slot.
  retainHullMark(targetId, worldX, worldY, worldZ, nx, ny, nz, scarId = null) {
    const captured = this._captureTargetLocal(
      targetId,
      Number.isFinite(worldX) ? worldX : 0,
      Number.isFinite(worldY) ? worldY : 0,
      Number.isFinite(worldZ) ? worldZ : 0,
      Number.isFinite(nx) ? nx : 0,
      Number.isFinite(ny) ? ny : 1,
      Number.isFinite(nz) ? nz : 0,
    );
    if (!captured.attached || !captured.part?.isMesh) return -1;
    return this.scorches.spawn({
      part: captured.part,
      targetId: targetId != null ? targetId : null,
      localX: captured.x,
      localY: captured.y,
      localZ: captured.z,
      nx: captured.nx,
      ny: captured.ny,
      nz: captured.nz,
      attached: captured.attached === true,
      boundKey: captured.boundKey,
      persistent: true,
      scarId,
      life: 4,
      width: 1.6,
      height: 1.1,
      opacity: 1,
      heat: 0.8,
    });
  }

  /** A body slammed into this hull: a burn on the struck plates, as wide as the blow was hard. */
  slamHull(targetId, worldX, worldZ, nx, nz, size, heat) {
    if (this._disposed) return -1;
    const at = this.toLocalXZ(worldX, worldZ, _local);
    const seat = this._captureTargetLocal(targetId, at.x, 0.35, at.z, nx, 0, nz);
    if (!seat.attached || !seat.part?.isMesh) return -1;
    if (targetId === this.state?.playerId) markAnchor(this._mesh(targetId))?.userData?.scoreHullBreach?.(seat);
    const slots = this.scorches.slots;
    const near = findScarSeat(slots, targetId, seat.boundKey, seat.x, seat.y, seat.z);
    if (near >= 0 && slots[near].part === seat.part) {
      slots[near].heat0 = Math.max(slots[near].heat0, heat);
      slots[near].width = Math.max(slots[near].width, size);
      slots[near].height = Math.max(slots[near].height, size * 0.7);
      reinforceScarSeat(slots[near], seat.x, seat.y, seat.z);
      return near;
    }
    const history = noteHullScorchStrike(this._scarHistory, targetId, worldNowFor(this.state), (grant) => {
      const s = slots[grant.slot];
      return !!s && s.alive === 1 && s.targetId === targetId && s.boundKey === seat.boundKey;
    }, seat.boundKey, SCAR_HISTORY_AFTER_HITS);
    const slot = this.scorches.spawn({
      targetId, localX: seat.x, localY: seat.y, localZ: seat.z, nx: seat.nx, ny: seat.ny, nz: seat.nz,
      attached: true, boundKey: seat.boundKey, part: seat.part, width: size, height: size * 0.7,
      life: history.life ?? 8, heatLife: 5, persistent: history.persistent, opacity: 1, heat, r: 1, g: 0.42, b: 0.12,
    });
    if (slot >= 0 && history.grantRef) history.grantRef.slot = slot;
    return slot;
  }

  releasePooledTransientMarks(entityId) {
    return this.scorches.releaseTransient(entityId);
  }

  _flashSpec(life, size0, size1, opacity) {
    const profile = this._a11y();
    const out = this._flashScratch;
    out.life = Math.max(Number(life) || 0, profile.flashMinLife);
    out.size0 = (Number(size0) || 0) * profile.flashSizeScale;
    out.size1 = (Number(size1) || 0) * profile.flashSizeScale;
    out.opacity0 = (Number(opacity) || 0) * profile.flashOpacityScale;
    out.opacity1 = out.opacity0;
    return out;
  }

  reproject(dx, dz) {
    const ox = Number(dx) || 0;
    const oz = Number(dz) || 0;
    if (!ox && !oz) return;
    this.discharges.reproject(ox, oz);
    this.heavyImpacts.reproject(ox, oz);
    for (const slot of this.scorches.slots) {
      if (!slot.alive) continue;
      if (slot.attached) continue;
      slot.localX += ox;
      slot.localZ += oz;
    }
    for (const slot of this.distortion.slots) {
      if (!slot.alive) continue;
      slot.x += ox;
      slot.z += oz;
    }
    for (const slot of this.wellDistortion.slots) {
      if (!slot.alive) continue;
      slot.x += ox;
      slot.z += oz;
    }
    this.lights.shiftOrigin(ox, oz);
    const ribbons = this.ribbons, hist = ribbons.hist, stride = ribbons.segments * 3;
    for (let slot = 0; slot < ribbons.capacity; slot++) {
      if (!ribbons.alive[slot]) continue;
      ribbons.dirty[slot] = 1;
      const end = (slot + 1) * stride;
      for (let i = slot * stride; i < end; i += 3) {
        hist[i] += ox;
        hist[i + 2] += oz;
      }
    }
  }

  getMeshes() {
    return [this.bolts.mesh, this.discharges.mesh, this.heavyImpacts.mesh, this.ribbons.mesh, this.scorches.mesh];
  }

  /** Stable presenter-owned roots for scene residency/isolation checks. */
  getOwnerRoots() {
    return [
      this.bolts.mesh,
      this.discharges.mesh,
      this.heavyImpacts.mesh,
      this.ribbons.mesh,
      this.scorches.mesh,
      this.distortion.scene,
      this.wellDistortion.scene,
      this.lights.group,
    ];
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._publishProjectileSample(0);
    this.projectileSample.bodies?.clear();
    this.projectileSample.spare.length = 0;
    this._wellDistortionQuietEmpty = false;
    this._wellDistortionQuietActiveLen = -1;
    this._wellDistortionQuietActiveRef = null;
    this._presenterQuietEmpty = false;
    this._presenterQuietIndexVersion = -1;
    this._presenterQuietFieldsRef = null;
    this._presenterQuietFieldsLen = -1;
    this._detachGraph(this._graph);
    this._graph = null;
    resetScarHistory(this._scarHistory);
    clearShieldContacts();
    this.bolts.dispose();
    this.discharges.dispose();
    this.heavyImpacts.dispose();
    this.ribbons.dispose();
    this.distortion.dispose();
    this.wellDistortion.dispose();
    this.lights.dispose();
    this._cutSeats?.clear();
    this.scorches.dispose();
  }
}

export function createWeaponVfxPresenter(options) {
  return new WeaponVfxPresenter(options);
}
