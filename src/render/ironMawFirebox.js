import * as THREE from 'three';
import { ironMawArmorOpen, liveSwarmIronMaw, readIronMawMouth } from '../combat/capitalBossGeometry.js';
import { capitalDrawClock, capitalDrawSample } from '../runtime/capitalDrawClocks.js';
import { IRON_MAW } from '../data/encounters/capital-boss/iron-maw.js';
import { createSceneLight } from './nocturne/bridge.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { motionReducedFromSettings, resolveVfxAccessibilityProfile } from './vfxAccessibility.js';

// The same jaw also loads every shot: over the score's own warning it cracks open and the firebox
// stokes behind it, well short of the open mouth. Firing slams it. A countered shot drops it slack
// and cold. A new act spreads the mandibles once, port then starboard, with one light crossing the
// bow, and gives way at once to a live attack or an open mouth.
// W-2 2026-12-06: the Iron Maw's jaw is its authored body (tools/blender/forge/ships/iron_maw.py): two mandible
// pivots, a throat material, a throat socket. This file is the one driver for it. Open, the mandibles yaw outward
// 24 degrees and the throat metal runs white-orange under one warm light on the shared pool; shut (and in the
// Adventure capital fight, which has no mouth) the body is exactly as authored, dark. No card, no ring, no
// runtime-built mesh: the lip of the mouth is the hull's own geometry, lit by the throat.
const FIRE_IN_S = 0.2;
const FIRE_OUT_S = 0.4;
const JAW_OPEN_S = 0.35;
const JAW_CLOSE_S = 0.5;
const JAW_OPEN_RAD = (24 * Math.PI) / 180;
const EMISSIVE_BASE = 3.0;
const EMISSIVE_FEED = 6.0;
const LIGHT_ABOVE_FLOOR_WU = 6;
const LIGHT_BASE_INTENSITY = 8;
const LIGHT_FEED_INTENSITY = 14;
const FEED_FLARE_S = 0.4;
const FEED_JAW_HOLD_S = 0.5;
const LIGHT_RANGE_OF_RADIUS = 2.5;
const THROAT_LIGHT_ID = 'iron-maw-throat';
const LOAD_JAW_RAD = (6 * Math.PI) / 180;
const LOAD_EMISSIVE = 1.1;
const LOAD_LIGHT_INTENSITY = 4;
const LOAD_SLAM_S = 0.12;
const SLACK_JAW_RAD = (11 * Math.PI) / 180;
const SLACK_S = 0.7;
const ACT_JAW_RAD = (14 * Math.PI) / 180;
const ACT_EMISSIVE = 2;
const ACT_LIGHT_INTENSITY = 9;
const ACT_ACCENT_S = 0.6;
const BEATS = new Map(IRON_MAW.score.beats.map((beat) => [beat.id, beat]));

// Node and material names as the published package carries them (the Forge exporter upper-cases motion ids).
const MANDIBLE_L = 'MOTION_MANDIBLE_L';
const MANDIBLE_R = 'MOTION_MANDIBLE_R';
const THROAT_MESH = 'MAW_THROAT';
const THROAT_MATERIAL = 'Material_Emissive_Throat';
const THROAT_SOCKET = 'SOCKET_Maw_Throat';

const _mouth = {};
const _v = new THREE.Vector3();
const _Y = new THREE.Vector3(0, 1, 0);
const _turn = new THREE.Quaternion();
const _HOT = new THREE.Color(0xffb878);

export function ironMawFirePulse(timeS) {
  return 0.9 + 0.1 * Math.sin(timeS * Math.PI * 12);
}

export function ironMawFireFade(alpha, active, dt) {
  const step = dt / (active ? FIRE_IN_S : FIRE_OUT_S);
  const next = alpha + (active ? step : -step);
  return next >= 0.999999999999 ? 1 : next <= 1e-12 ? 0 : next;
}

/** The jaw's own 0..1 opening: 0.35 s open, 0.5 s close, driven by the same open signal as the fire. */
export function ironMawJawFade(jaw, active, dt) {
  const step = dt / (active ? JAW_OPEN_S : JAW_CLOSE_S);
  const next = jaw + (active ? step : -step);
  return next >= 0.999999999999 ? 1 : next <= 1e-12 ? 0 : next;
}

/** Mandible yaw for an opening in 0..1, eased. Positive swings the port mandible outward. */
export function ironMawJawAngle(jaw) {
  return JAW_OPEN_RAD * jaw * jaw * (3 - 2 * jaw);
}

/** How loaded the live shot is, 0..1, over the score's actual warning. 0 unless a shot is being warned. */
export function ironMawShotLoad(fight, clock = fight?.clock) {
  const cast = fight && !fight.suspended && fight.phase === 'tell' ? fight.cast : null;
  const beat = cast && BEATS.get(cast.beatId);
  return beat ? Math.max(0, Math.min(1, (clock - cast.startedAt) / beat.tellTicks)) : 0;
}

/** A countered shot's slack jaw, 1 at the counter and gone in 0.7 s of the fight's own clock. */
export function ironMawSlack(fight, clock = fight?.clock) {
  const recovery = fight && !fight.suspended && fight.phase === 'recovery' ? fight.recovery : null;
  if (!recovery || recovery.cancelled !== true) return 0;
  const age = (clock - recovery.startedAt) / 60;
  return age >= 0 && age < SLACK_S ? 1 - age / SLACK_S : 0;
}

/** One half of the act change: up and back down inside its own share of the accent. */
function actSpread(t, from, to) {
  return t > from && t < to ? Math.sin(((t - from) / (to - from)) * Math.PI) : 0;
}

/** Start the accent only when a fight already on screen reaches a later act. */
function noteAct(fx, fight) {
  const act = Number.isInteger(fight?.actIndex) ? fight.actIndex : -1;
  if (fx.fightId === fight?.fightId && fx.act >= 0 && act > fx.act) fx.accent = ACT_ACCENT_S;
  else if (fx.fightId !== fight?.fightId || act < fx.act) fx.accent = 0;
  fx.fightId = fight?.fightId;
  fx.act = act;
}

function ironMawFeedAgeS(simTime, mawFedAt) {
  return Number.isFinite(simTime) && Number.isFinite(mawFedAt) ? simTime - mawFedAt : NaN;
}

/** Feed flare envelope 0..1 as a pure function of simTime - mawFedAt: 1 at the feed, gone by 0.4 s. */
export function ironMawFeedFlare(simTime, mawFedAt) {
  const age = ironMawFeedAgeS(simTime, mawFedAt);
  return age >= 0 && age < FEED_FLARE_S ? 1 - age / FEED_FLARE_S : 0;
}

/** A fresh feed holds the jaw open 0.5 s past the mouth's own close. */
export function ironMawFeedJawHold(simTime, mawFedAt) {
  const age = ironMawFeedAgeS(simTime, mawFedAt);
  return age >= 0 && age < FEED_JAW_HOLD_S;
}

const scan = { rig: null };
function visit(o) {
  const rig = scan.rig;
  const name = o.name;
  if (name === MANDIBLE_L) rig.mandL = o;
  else if (name === MANDIBLE_R) rig.mandR = o;
  else if (name === THROAT_SOCKET) rig.socket = o;
  if (!o.isMesh || !o.material) return;
  const mat = o.material;
  if (Array.isArray(mat)) return;
  const authored = mat.userData && mat.userData.spacefaceAuthoredMaterialName;
  if (name.indexOf(THROAT_MESH) >= 0 || mat.name === THROAT_MATERIAL || authored === THROAT_MATERIAL) rig.throatMeshes.push(o);
}

function attached(node, root) {
  for (let n = node; n; n = n.parent) if (n === root) return true;
  return false;
}

function newRig(root) {
  return { root, mandL: null, mandR: null, socket: null, throatMeshes: [], clones: [], restL: null, restR: null, ready: false };
}

/** Find the jaw nodes once per root; clone the throat material once so its glow is this body's own. */
function bindRig(rig) {
  scan.rig = rig;
  rig.mandL = rig.mandR = rig.socket = null;
  rig.throatMeshes.length = 0;
  rig.root.traverse(visit);
  scan.rig = null;
  if (!rig.mandL || !rig.mandR || !rig.socket || rig.throatMeshes.length === 0) return false;
  rig.restL = rig.mandL.quaternion.clone();
  rig.restR = rig.mandR.quaternion.clone();
  const seen = new Map();
  for (const mesh of rig.throatMeshes) {
    let clone = seen.get(mesh.material);
    if (!clone) {
      clone = cloneMaterialPreservingShaderHooks(mesh.material);
      clone.emissive.copy(_HOT);
      clone.emissiveIntensity = 0;
      seen.set(mesh.material, clone);
      rig.clones.push(clone);
    }
    mesh.material = clone;
  }
  rig.ready = true;
  return true;
}

function releaseRig(rig) {
  if (!rig) return;
  for (const clone of rig.clones) clone.dispose();
  rig.clones.length = 0;
  rig.ready = false;
}

function buildFirebox(scene) {
  const spec = IRON_MAW.swarmMouth;
  const light = createSceneLight(scene, THROAT_LIGHT_ID, 'point', {
    color: 0xff8a3a, range: spec.radius * LIGHT_RANGE_OF_RADIUS, decay: 2, priority: 3,
  });
  light.intensity = 0;
  return { light, alpha: 0, jaw: 0, time: 0, load: 0, accent: 0, act: -1, fightId: undefined, root: null, rig: null };
}

function detach(fx) {
  releaseRig(fx.rig);
  fx.rig = null;
  fx.root = null;
  fx.light.intensity = 0;
}

/**
 * Drive the live Swarm Iron Maw's authored jaw: mandible yaw from the jaw opening, throat glow from the fire fade,
 * one pool light at the throat socket. A missing node, an unloaded model or no boss root draws nothing and puts
 * the light out. Steady frames allocate nothing.
 */
export function updateIronMawFirebox(owner, dt = 0.016) {
  if (!owner || !owner.scene || !owner.state) return false;
  const fight = liveSwarmIronMaw(owner.state);
  if (!fight && !owner._ironMawFirebox) return false;
  const fx = owner._ironMawFirebox || (owner._ironMawFirebox = buildFirebox(owner.scene));
  const boss = fight ? owner.state.entities.get(fight.bossId) : null;
  const meshes = owner._meshes;
  const root = boss && boss.alive !== false && meshes && typeof meshes.get === 'function' ? meshes.get(boss.id) : null;
  if (!root || typeof root.traverse !== 'function') { detach(fx); return false; }

  if (fx.root !== root) { releaseRig(fx.rig); fx.root = root; fx.rig = newRig(root); }
  let rig = fx.rig;
  // A late hull load (or a LOD swap that replaced the nodes) rebinds; until then nothing is drawn.
  if (rig.ready && !(attached(rig.mandL, root) && attached(rig.socket, root))) { releaseRig(rig); }
  if (!rig.ready && !bindRig(rig)) { fx.light.intensity = 0; return false; }

  const mouth = readIronMawMouth(owner.state, _mouth);
  // A paused or held world keeps the fire as it was: it neither fades nor pulses on a zero step.
  const live = owner.state.mode === 'flight' || owner.state.mode === 'paused';
  const active = !!(mouth && live);
  // A thrown body in the mouth stamps swarm.mawFedAt (capitalBossEncounters): the throat flares
  // white-orange over 0.4 s and the jaw holds open 0.5 s, both pure functions of simTime - mawFedAt.
  const sample = capitalDrawSample(owner.state, fight);
  const clock = capitalDrawClock(owner.state, fight, null, sample);
  const fedAt = sample ? sample.fedAt : owner.state.swarm?.mawFedAt;
  const simNow = sample ? sample.simTime : owner.state.simTime;
  const flare = ironMawFeedFlare(simNow, fedAt);
  const feedHold = live && ironMawFeedJawHold(simNow, fedAt);
  const jawActive = active || feedHold;
  const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
  fx.time += step;
  fx.alpha = ironMawFireFade(fx.alpha, jawActive, step);
  fx.jaw = ironMawJawFade(fx.jaw, jawActive, step);

  const settings = owner.state.settings;
  const still = motionReducedFromSettings(settings);
  const steady = resolveVfxAccessibilityProfile(settings).id.includes('flash');
  const warned = live ? ironMawShotLoad(fight, clock) : 0;
  fx.load = warned > 0 ? warned : Math.max(0, fx.load - step / LOAD_SLAM_S);
  const load = still ? Math.floor(fx.load * 3) / 3 : fx.load;
  const slack = live ? ironMawSlack(fight, clock) : 0;

  noteAct(fx, fight);
  if (fight.cast || jawActive || slack > 0) fx.accent = 0;
  const t = fx.accent > 0 ? 1 - fx.accent / ACT_ACCENT_S : 1;
  // Reduced motion holds one spread pose for the accent instead of sweeping across the bow.
  const spreadL = still ? (fx.accent > 0 ? 1 : 0) : actSpread(t, 0, 0.65);
  const spreadR = still ? spreadL : actSpread(t, 0.35, 1);
  const spread = Math.max(spreadL, spreadR);
  fx.accent = Math.max(0, fx.accent - step);

  const angle = Math.max(ironMawJawAngle(fx.jaw), LOAD_JAW_RAD * load,
    SLACK_JAW_RAD * (still ? Math.ceil(slack) : slack));
  rig.mandL.quaternion.copy(rig.restL).multiply(_turn.setFromAxisAngle(_Y, Math.max(angle, ACT_JAW_RAD * spreadL)));
  rig.mandR.quaternion.copy(rig.restR).multiply(_turn.setFromAxisAngle(_Y, -Math.max(angle, ACT_JAW_RAD * spreadR)));
  rig.mandL.updateMatrix();
  rig.mandR.updateMatrix();

  const pulse = steady || still ? 0.9 : ironMawFirePulse(fx.time);
  // The impact flash settles to hot metal until the battery closes.
  // Keep this on the throat itself so the floor light still dies away.
  const heat = active && ironMawArmorOpen(fight, clock) ? Math.max(0.5, flare) : flare;
  const openGlow = (EMISSIVE_BASE + (EMISSIVE_FEED - EMISSIVE_BASE) * heat) * fx.alpha * (jawActive ? pulse : 1);
  const accentScale = steady ? 0.45 : 1;
  const glow = Math.max(openGlow, LOAD_EMISSIVE * load * load, ACT_EMISSIVE * spread * accentScale);
  for (let i = 0; i < rig.clones.length; i++) rig.clones[i].emissiveIntensity = glow;

  const openLight = fx.alpha > 0.001 && (mouth || feedHold)
    ? (LIGHT_BASE_INTENSITY + (LIGHT_FEED_INTENSITY - LIGHT_BASE_INTENSITY) * flare) * fx.alpha * pulse : 0;
  const accentLight = ACT_LIGHT_INTENSITY * spread * accentScale;
  const intensity = Math.max(openLight, LOAD_LIGHT_INTENSITY * load * load, accentLight);
  if (!(intensity > 0.001)) { fx.light.intensity = 0; return false; }

  rig.socket.getWorldPosition(_v);
  // The act light crosses the bow from the port mandible to the starboard one.
  const across = accentLight > 0 && !still ? (t * 2 - 1) * boss.radius * 0.6 : 0;
  const rot = boss.rot || 0;
  fx.light.position.set(_v.x - Math.sin(rot) * across, _v.y + LIGHT_ABOVE_FLOOR_WU, _v.z + Math.cos(rot) * across);
  fx.light.intensity = intensity;
  return true;
}
