// Resolve the same hull, engine and hardpoint placements for preloading and live assembly.
import {
  WHOLE_SHIP_FILE_BY_DEF_ID, WHOLE_SHIP_FILE_BY_HOSTILE_ID, WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
  WASP_FACTION_KIT_BY_FACTION, RIG_FACTION_KIT_BY_FACTION, DRIFTER_FACTION_KIT_BY_FACTION,
  MULE_FACTION_KIT_BY_FACTION, KESTREL_FACTION_KIT_BY_FACTION,
} from '../data/wholeShipVisualIdentity.js';
import * as THREE from 'three';
import { SHIP_BY_ID } from '../data/ships.js';
import { modelTruthMountFractions } from '../data/modelTruth.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { MODULE_BY_ID } from '../data/modules.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { hash32 } from '../core/rng.js';

const ENGINE_FILE_BY_DEF_ID = Object.freeze({
  ship_kestrel: 'engines/engine_ion_small.glb',
  ship_drifter: 'engines/engine_ion_small.glb',
  ship_ranger: 'engines/engine_ion_small.glb',
  ship_pelican: 'engines/engine_ion_twin.glb',
  ship_ironback: 'engines/engine_ion_twin.glb',
  ship_wasp: 'engines/engine_vector.glb',
  ship_hornet: 'engines/engine_vector.glb',
  ship_mule: 'engines/engine_industrial.glb',
  ship_atlas: 'engines/engine_industrial.glb',
  ship_hawser: 'engines/engine_industrial.glb',
  ship_bastion: 'engines/engine_plasma_ring.glb',
  ship_warden: 'engines/engine_plasma_ring.glb',
  ship_colossus: 'engines/engine_plasma_ring.glb',
  ship_leviathan: 'engines/engine_plasma_ring.glb',
  // The saucer's drive glow lives in its rim light chain (design/FLYING_SAUCER_DESIGN.md);
  // the resonator pod is the nearest gravimetric visual for the slot.
  ship_saucer: 'engines/engine_resonator.glb',
});

const ENGINE_FILE_BY_DRIVE_ID = Object.freeze({
  drive_reaction_s: 'engines/engine_vector.glb',
  drive_reaction_m: 'engines/engine_ion_small.glb',
  drive_reaction_l: 'engines/engine_ion_twin.glb',
  drive_gravimetric_s: 'engines/engine_resonator.glb',
  drive_inertialess_s: 'engines/engine_resonator.glb',
  drive_pulse_plate_m: 'engines/engine_vector.glb',
  drive_torch_l: 'engines/engine_plasma_ring.glb',
  drive_field_sail_m: 'engines/engine_resonator.glb',
});

function normalizePartUrl(url) {
  const path = String(url || '');
  const end = path.search(/[?#]/);
  const file = end < 0 ? path : path.slice(0, end);
  return file.includes('\\') ? file.replaceAll('\\', '/') : file;
}

// A passive part earns a socket at 15% of the hull's budget. Modules with a
// player action always show. Engines change the nacelle glow instead.
const VISIBLE_MODULE_BUDGET_FRACTION = 0.15;

const VERB_MODULE_MOD_KEYS = new Set([
  'masslineHeadId', 'towFlail', 'tetherReelRateMult', 'tetherSpoolMult',
  'hullBurst', 'ramDamageDealtMult', 'swingDrive', 'boostTopSpeedPct', 'phaseBlink', 'heroManeuver',
  'droneBay', 'jumpDriveTier', 'countermeasure', 'pointDefense', 'repulsionTrap',
  'impulseChargeCapacity', 'cloakBaseRadius', 'heatLure', 'captureSurvivalMult',
  'lootMagnetRange', 'magnetRange', 'scannerRadiusMult',
]);

export function moduleGrantsVerb(def) {
  if (!def) return false;
  if (def.slotType === 'mining') return true;
  const mods = def.mods || {};
  for (const key of Object.keys(mods)) if (VERB_MODULE_MOD_KEYS.has(key)) return true;
  return false;
}

const MODULE_FIT_PART_BY_SLOT = Object.freeze({
  shield:   { file: 'greebles/greeble_antennas.glb', sockets: [['SOCKET_Utility_Dorsal', [0.04, 0.40, 0.08]]], targetLength: 0.26 },
  cargo:    { file: 'pods/pod_cargo_container.glb',  sockets: [['SOCKET_Cargo_Ventral', [-0.08, -0.36, 0.12]]], targetLength: 0.34 },
  mining:   { file: 'greebles/greeble_pipes.glb',    sockets: [['SOCKET_Mining_Front', [0.70, -0.12, 0.16]]], targetLength: 0.30 },
  utility:  { file: 'pods/pod_utility.glb',          sockets: [['SOCKET_Utility_Dorsal', [-0.16, 0.40, -0.10]]], targetLength: 0.26 },
  thruster: { file: 'greebles/greeble_rcs.glb',      sockets: [['SOCKET_RCS_Port', [-0.30, 0.04, -0.44]], ['SOCKET_RCS_Starboard', [-0.30, 0.04, 0.44]]], targetLength: 0.22 },
});

/** One loadout description for preloading, assembly and drive lighting. */
export function visibleFittingsForEntity(entity) {
  const data = entity && entity.data || {};
  const fittings = Array.isArray(data.fittings) ? data.fittings : [];
  const shipDef = SHIP_BY_ID.get(data.defId) || null;
  const outfitSpace = Number(shipDef && shipDef.outfitSpace);
  const threshold = Number.isFinite(outfitSpace) && outfitSpace > 0
    ? VISIBLE_MODULE_BUDGET_FRACTION * outfitSpace - 1e-9
    : Infinity;
  const modules = [];
  let driveGlow = null;
  const fittedWeaponIds = [];
  for (const fittedId of fittings) {
    if (!fittedId) continue;
    const id = String(fittedId);
    const weapon = WEAPON_BY_ID.get(id);
    if (weapon) { fittedWeaponIds.push(weapon.id); continue; }
    const def = MODULE_BY_ID.get(id);
    if (!def) continue;
    if (def.slotType === 'engine') {
      if (!driveGlow && def.visuals && def.visuals.glow) driveGlow = def.visuals.glow;
      continue;
    }
    const spec = MODULE_FIT_PART_BY_SLOT[def.slotType];
    if (!spec) continue;
    const verb = moduleGrantsVerb(def);
    if (!verb && (Number(def.mass) || 0) < threshold) continue;
    modules.push({
      id: def.id,
      slotType: def.slotType,
      verb,
      file: (def.visuals && def.visuals.part) || spec.file,
      sockets: spec.sockets.map(([name, anchor]) => ({ name, anchor })),
      targetLength: spec.targetLength,
    });
  }
  return { modules, driveGlow, fittedWeaponIds };
}

// Whole-ship hulls are normalized along +X.
const WHOLE_SHIP_HULL_TARGET_LENGTH = 1.72;
const NOSE_CLEARANCE = 0.02;

/** Hull-local +X of the authored nose: the hull part is scaled so its +X extent spans 1.72. */
function hullNoseX(hullRecord) {
  const bounds = hullRecord && hullRecord.bounds;
  if (!bounds || !Array.isArray(bounds.max) || !Array.isArray(bounds.size) || !(bounds.size[0] > 0)) return null;
  return bounds.max[0] * (WHOLE_SHIP_HULL_TARGET_LENGTH / bounds.size[0]);
}

/**
 * Fitted hardware rides inside the body's plan outline: a gun or module whose tip passes the nose
 * reads as a box stuck on the front of the ship. Slide the mount aft until its +X tip sits just
 * behind the nose. Pure placement arithmetic, applied before the part is instanced.
 */
export function keepPlacementBehindNose(placement, record, hullRecord) {
  const noseX = hullNoseX(hullRecord);
  const bounds = record && record.bounds;
  if (noseX == null || !placement || !Array.isArray(placement.position) || !bounds
    || !Array.isArray(bounds.max) || !Array.isArray(bounds.size) || !(bounds.size[0] > 0)) return false;
  if (placement.quaternion) return false;
  if (Array.isArray(placement.rotation) && placement.rotation.some((v) => Math.abs(Number(v) || 0) > 1e-6)) return false;
  const scale = (Number(placement.targetLength) || 0) / bounds.size[0];
  const tipX = placement.position[0] + bounds.max[0] * scale;
  const limit = noseX - NOSE_CLEARANCE;
  if (!(tipX > limit)) return false;
  placement.position = [placement.position[0] - (tipX - limit), placement.position[1], placement.position[2]];
  return true;
}

/**
 * Forge hulls model their own guns, drills and pods as part of the design. Generic kit parts bolted
 * onto their sockets read as boxes stuck to a finished ship, so those bodies opt out of bolt-ons.
 */
export function hullIntegratesHardpoints(hullRecord) {
  const meta = hullRecord && (hullRecord.metadata || (hullRecord.blueprint && hullRecord.blueprint.metadata));
  return !!(meta && (meta.integratedHardpoints === true || meta.surfaceGeometryRemaster === 'forge-v1'));
}

const AUTHORED_JOB_SOCKETS = Object.freeze([
  [/mining|drill|extract/i, 'SOCKET_Mining_Front'],
]);

/** Sockets whose job the production body already models (by authored primitive name). */
export function authoredHullJobs(hullRecord) {
  const jobs = new Set();
  if (!hullRecord) return jobs;
  // This is a semantic name query, not a geometry build. Whole-ship package records
  // can outlive the CPU arrays of their cached GLB geometries, so deriving these names
  // through compositionPrimitives would clone/merge retired buffers just to inspect them.
  for (const primitive of hullRecord.primitives || []) {
    const name = String(primitive && primitive.name || '');
    for (const [pattern, socket] of AUTHORED_JOB_SOCKETS) if (pattern.test(name)) jobs.add(socket);
  }
  return jobs;
}

/** Resolve a standard/authored fit socket to a placement position in normalized hull space. */
function hullLocalPositionForSocket(hull, socketName, bound = null) {
  const socket = bound || hull?.getObjectByName?.(socketName);
  if (!socket) return null;
  const local = hull.worldToLocal(socket.getWorldPosition(new THREE.Vector3()));
  return [local.x, local.y, local.z];
}

// Some Forge sockets came from an envelope fraction, not the modelled
// deck/nozzle. These are GLB-local positions measured on LOD0. Index by
// actual body (including faction paint), never the underlying combat chassis.
// Both instance paths bind these inside their existing socket loop.
const airframeFits = new Map();
function registerAirframeFit(files, fit, kits = null) {
  for (const file of files) airframeFits.set(file, fit);
  if (kits) for (const { file } of Object.values(kits)) airframeFits.set(file, fit);
}
registerAirframeFit([WHOLE_SHIP_FILE_BY_DEF_ID.ship_kestrel],
  { deck: 1.85, muzzle: [13.4, 1.33, 0] }, KESTREL_FACTION_KIT_BY_FACTION);
registerAirframeFit([WHOLE_SHIP_FILE_BY_DEF_ID.ship_wasp, WHOLE_SHIP_FILE_BY_HOSTILE_ID.quiet_ghost],
  { deck: 1.12, outboard: [-10.76, 0, 4.3], wakeX: -9.68, twin: true }, WASP_FACTION_KIT_BY_FACTION);
registerAirframeFit([WHOLE_SHIP_FILE_BY_DEF_ID.ship_mule], { deck: 1.16, outboard: [-6.2, 0.42, 2.25] });
registerAirframeFit([], { deck: 1.08, outboard: [-5.71, -0.35, 2.25] }, MULE_FACTION_KIT_BY_FACTION);
registerAirframeFit([WHOLE_SHIP_FILE_BY_DEF_ID.ship_drifter],
  { deck: 1.28, outboard: [-9.06, 0.05, 2.15], wakeX: -8.38 }, DRIFTER_FACTION_KIT_BY_FACTION);
registerAirframeFit([WHOLE_SHIP_FILE_BY_DEF_ID.ship_hornet, WHOLE_SHIP_FILE_BY_HOSTILE_ID.patrol_lawman,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID.customs_cutter], { deck: 0.69 });
registerAirframeFit([WHOLE_SHIP_FILE_BY_HOSTILE_ID.mine_layer_jackal],
  { deck: 0.56, outboard: [-7.66, 0.1, 2.8], twin: true });
registerAirframeFit([WHOLE_SHIP_FILE_BY_HOSTILE_ID.bruiser_brawler],
  { deck: 2.1, outboard: [-10.96, 0.3, 1.2], twin: true });
registerAirframeFit([WHOLE_SHIP_FILE_BY_HOSTILE_ID.reaver_pirate],
  { outboard: [-8.76, 0.1, 0.85], twin: true }, RIG_FACTION_KIT_BY_FACTION);
registerAirframeFit([WHOLE_SHIP_FILE_BY_HOSTILE_ID.corsair_raider],
  { outboard: [-8.76, 0.1, 0.715], twin: true });
registerAirframeFit([WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE.express], { reverseSides: true });

function airframeFit(record, placement) {
  if (placement.label !== 'Hull') return null;
  const file = normalizePartUrl(record.url).replace(/^.*\/parts\//, '').replace(/_lod[12]\.glb$/, '.glb');
  return airframeFits.get(file);
}

function alignAirframeSocket(object, fit) {
  const { name, position } = object;
  if (fit.deck != null && name === 'SOCKET_Utility_Dorsal') position.y = fit.deck;
  else if (fit.muzzle && name === 'SOCKET_Weapon_Front') position.fromArray(fit.muzzle);
  else if (fit.reverseSides && /^SOCKET_(Trail|RCS)_(Port|Starboard)$/.test(name)) {
    position.z = Math.abs(position.z) * (name.endsWith('_Port') ? -1 : 1);
  } else if (fit.outboard && (name === 'SOCKET_Trail_Port' || name === 'SOCKET_Trail_Starboard')) {
    position.fromArray(fit.outboard);
    if (name === 'SOCKET_Trail_Port') position.z *= -1;
    if (fit.twin) object.userData.driveNozzle = true;
  } else if (fit.twin && name === 'SOCKET_Engine_Main') {
    // Keep the central guidance point for the single ribbon. Plasma belongs
    // on the two engine bells, not in the empty space between them.
    object.userData.driveNozzle = false;
    return;
  } else if (fit.wakeX && name === 'SOCKET_Trail_Main') position.x = fit.wakeX;
  else return;
  object.updateMatrix();
}

function moduleRecord(mod, records, seed) {
  return recordForFile(records, mod.file) || hashedRecord(records, seed, `module:${mod.id}`);
}

// A preload needs one file per module, even when it mounts on two sockets.
// Integrated hulls already include their passive hardware.
export function fittedModuleFiles(entity, pods, greebles, seed, integrated) {
  const files = { pod: [], greeble: [] };
  for (const mod of visibleFittingsForEntity(entity).modules) {
    if (integrated && !mod.verb) continue;
    const pod = String(mod.file).startsWith('pods/');
    const record = moduleRecord(mod, pod ? pods : greebles, seed);
    if (record) (pod ? files.pod : files.greeble).push(record.url);
  }
  return files;
}

function fittedModuleMounts(modules, podRecords, greebleRecords, seed) {
  const mounts = [];
  if (!modules.length) return mounts;
  const socketUse = new Map();
  for (const mod of modules) {
    const records = String(mod.file).startsWith('pods/') ? podRecords : greebleRecords;
    const record = moduleRecord(mod, records, seed);
    for (const socket of mod.sockets) {
      const ordinal = socketUse.get(socket.name) || 0;
      socketUse.set(socket.name, ordinal + 1);
      mounts.push({
        record,
        verb: mod.verb === true,
        file: mod.file,
        socket: socket.name,
        ordinal,
        placement: {
          position: socket.anchor.slice(),
          targetLength: mod.targetLength,
          label: `Module_${mod.id}_${socket.name}`,
        },
      });
    }
  }
  return mounts;
}

/** Clone-on-write glow tint: drive core/plume materials may be shared cache entries, so the
 *  fitted drive's color lands on a per-ship clone tracked in mutableMaterials for disposal. */
function applyFittedDriveGlow(bindings, mutableMaterials, glowHex) {
  const tint = new THREE.Color(glowHex);
  const meshes = [...(bindings.driveCores || []), ...(bindings.drivePlumes || [])];
  for (const mesh of meshes) {
    if (!mesh || !mesh.material) continue;
    const source = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const tinted = source.map((material, index) => {
      if (!material || !material.isMaterial) return material;
      const finish = material.userData?.spacefaceDriveFinish;
      if (finish === 'hardware') return material;
      let owned = material;
      if (!material.userData || material.userData.spacefaceDriveGlowTint !== true) {
        owned = cloneMaterialPreservingShaderHooks(material);
        owned.userData = { ...(material.userData || {}), spacefaceDriveGlowTint: true };
        if (finish === 'solid-emitter' && material.emissive) {
          owned.userData.spacefaceDriveEmission = Math.max(material.emissive.r, material.emissive.g, material.emissive.b);
        }
        mutableMaterials.set(`driveGlow|${mesh.name || 'mesh'}|${index}|${mutableMaterials.size}`, owned);
      }
      if (owned.color && finish !== 'solid-emitter') owned.color.copy(tint);
      if (owned.emissive) owned.emissive.copy(tint).multiplyScalar(owned.userData.spacefaceDriveEmission ?? 1);
      owned.needsUpdate = true;
      return owned;
    });
    mesh.material = Array.isArray(mesh.material) ? tinted : tinted[0];
  }
}

function authoredWeaponMounts(entity, shipDef, records, seed, options = {}) {
  const data = entity.data || {};
  const runtimeWeapons = Array.isArray(data.weapons) ? data.weapons : [];
  // The fire event keeps the physical socket number. Runtime weapons are compact,
  // whereas fittings (including the refit preview) already include the empty sockets.
  const fitted = Array.isArray(data.fittings) ? data.fittings : [];
  const bySlot = [];
  for (let i = 0; i < runtimeWeapons.length; i++) {
    const weapon = runtimeWeapons[i];
    const index = weapon?.slotIndex ?? i;
    if (weapon && Number.isInteger(index) && index >= 0 && index < 6) bySlot[index] = weapon;
  }
  let span = bySlot.length;
  for (let i = 0; i < Math.min(6, fitted.length); i++) {
    if (WEAPON_BY_ID.has(fitted[i])) span = Math.max(span, i + 1);
  }
  const hardpoints = modelTruthMountFractions(shipDef && shipDef.id, 'SOCKET_Weapon_');
  const slotEntries = shipSlotEntries(shipDef, 'weapon');
  // Unspecified modular designs still receive their seeded dressing.
  const count = options.fittedOnly ? span : Math.min(6, Math.max(span, hardpoints.length, slotEntries.length));
  const mounts = [];
  for (let i = 0; i < count; i++) {
    const runtime = bySlot[i];
    const defId = runtime?.defId || (WEAPON_BY_ID.has(fitted[i]) ? fitted[i] : null);
    if (span && !defId && !runtime) continue;
    const slot = slotEntries[i];
    const hardpoint = hardpoints[i] || defaultHardpoint(i, count);
    const wdef = WEAPON_BY_ID.get(defId) || null;
    const facing = runtime?.facing || hardpoint.facing || slotFacing(slot) || 'front';
    const size = runtime?.size || (wdef && wdef.size) || hardpoint.size || slotSize(slot) || 'S';
    const record = weaponRecordFor(records, wdef, facing, size, seed, i);
    mounts.push({
      slotIndex: i,
      record,
      placement: {
        position: hardpoint.pos || defaultHardpoint(i, count).pos,
        rotation: [0, yawForFacing(facing), 0],
        targetLength: weaponTargetLength(size, wdef),
        label: `Weapon_${i}_${facing}`,
      },
    });
  }
  return mounts;
}

function authoredPodMounts(entity, shipDef, records, seed) {
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const cargoSlots = shipSlotEntries(shipDef, 'cargo').length;
  const utilitySlots = shipSlotEntries(shipDef, 'utility').length;
  const mounts = [];

  if (cargoSlots >= 2 || role.includes('freighter') || role.includes('miner')) {
    const file = role.includes('miner') ? 'pods/pod_utility.glb' : 'pods/pod_cargo_container.glb';
    const record = recordForFile(records, file) || hashedRecord(records, seed, 'pod:cargo');
    mounts.push({
      record,
      damageRole: 'secondary',
      placement: {
        position: [-0.16, role.includes('miner') ? 0.34 : -0.24, cargoSlots >= 3 ? 0.34 : -0.34],
        targetLength: role.includes('miner') ? 0.30 : 0.38,
        label: 'Pod_CargoUtility',
      },
    });
  }

  if (utilitySlots > 0 && !role.includes('capital')) {
    const record = recordForFile(records, 'pods/pod_utility.glb') || hashedRecord(records, seed, 'pod:utility');
    mounts.push({
      record,
      damageRole: 'secondary',
      placement: {
        position: [-0.04, 0.36, role.includes('fighter') || role.includes('interceptor') ? -0.26 : 0],
        targetLength: role.includes('fighter') || role.includes('interceptor') ? 0.24 : 0.30,
        label: 'Pod_Utility',
      },
    });
  }

  if (role === 'starter' || role === 'multirole' || entity.team === 1) {
    const record = recordForFile(records, 'pods/pod_repair_patch.glb') || hashedRecord(records, seed, 'pod:repair');
    mounts.push({
      record,
      damageRole: 'armor',
      placement: {
        position: [0.10, 0.22, -0.43],
        rotation: [0, 0, -0.03],
        targetLength: 0.25,
        label: 'Pod_RepairPatch',
      },
    });
  }

  return mounts.slice(0, 3);
}

function authoredGearMount(entity, shipDef, records, seed) {
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const heavy = (entity.radius || 0) >= 18 || role.includes('freighter') || role.includes('miner') || role.includes('capital');
  const file = heavy ? 'gear/skid_quad.glb' : 'gear/skid_trio.glb';
  return {
    record: recordForFile(records, file) || hashedRecord(records, seed, 'gear'),
    placement: {
      position: [-0.12, -0.39, 0],
      targetLength: heavy ? 0.42 : 0.34,
      label: heavy ? 'Gear_QuadSkid' : 'Gear_TrioSkid',
    },
  };
}

function authoredGreebleMounts(entity, shipDef, records, seed) {
  if (entity.factionId === 'faction_vael') return [];
  const role = String(shipDef && shipDef.role || '').toLowerCase();
  const hints = (shipDef && shipDef.visuals && shipDef.visuals.tiers && shipDef.visuals.tiers[0] && shipDef.visuals.tiers[0].hints) || {};
  const density = Number.isFinite(hints.greeble) ? hints.greeble : 0.55;
  const files = role.includes('miner') || role.includes('freighter')
    ? ['greebles/greeble_pipes.glb', 'greebles/greeble_armor_plates.glb', 'greebles/greeble_vents.glb']
    : role.includes('fighter') || role.includes('interceptor')
      ? ['greebles/greeble_nav_lights.glb', 'greebles/greeble_rcs.glb', 'greebles/greeble_vents.glb']
      : ['greebles/greeble_hatches.glb', 'greebles/greeble_antennas.glb', 'greebles/greeble_armor_plates.glb'];
  const max = density > 0.75 ? 3 : 2;
  const placements = [
    { position: [0.16, 0.30, 0.30], rotation: [0, 0, 0.02], targetLength: 0.16, label: 'Greeble_DorsalA' },
    { position: [-0.24, 0.27, -0.30], rotation: [0, 0, -0.02], targetLength: 0.15, label: 'Greeble_DorsalB' },
    { position: [-0.38, 0.14, 0.42], rotation: [0, 0, 0.04], targetLength: 0.14, label: 'Greeble_ServiceC' },
  ];
  const mounts = [];
  for (let i = 0; i < Math.min(max, files.length); i++) {
    mounts.push({
      record: recordForFile(records, files[i]) || hashedRecord(records, seed, `greeble:${i}`),
      placement: placements[i],
    });
  }
  return mounts;
}

function shipSlotEntries(shipDef, slot) {
  const entries = shipDef && shipDef.slots && shipDef.slots[slot];
  return Array.isArray(entries) ? entries : [];
}

function slotSize(entry) {
  if (typeof entry === 'string') return entry;
  return entry && entry.size;
}

function slotFacing(entry) {
  return entry && typeof entry === 'object' ? entry.facing : null;
}

function defaultHardpoint(index, count) {
  if (count <= 1) return { pos: [0.68, 0.08, 0], facing: 'front', size: 'S' };
  const side = index % 2 === 0 ? -1 : 1;
  const row = Math.floor(index / 2);
  return { pos: [0.64 - row * 0.12, 0.08, side * (0.16 + row * 0.10)], facing: 'front', size: 'S' };
}

function yawForFacing(facing) {
  switch (facing) {
    case 'rear': return Math.PI;
    case 'left': return Math.PI / 2;
    case 'right': return -Math.PI / 2;
    default: return 0;
  }
}

function weaponTargetLength(size, wdef) {
  if (wdef && String(wdef.id || '').includes('lance')) return 0.48;
  if (size === 'L') return 0.44;
  if (size === 'M') return 0.34;
  return 0.24;
}

function engineRecordFor(records, entity, seed) {
  const defId = entity.data && entity.data.defId;
  const shipDef = SHIP_BY_ID.get(defId);
  const driveId = shipDef && shipDef.driveId;
  let file = ENGINE_FILE_BY_DEF_ID[defId] || ENGINE_FILE_BY_DRIVE_ID[driveId] || null;
  if (!file) {
    const role = String(shipDef && shipDef.role || '').toLowerCase();
    if (role.includes('miner') || role.includes('freighter')) file = 'engines/engine_industrial.glb';
    else if (role.includes('interceptor') || role.includes('fighter')) file = 'engines/engine_vector.glb';
    else if (role.includes('capital') || role.includes('gunship') || role.includes('corvette')) file = 'engines/engine_plasma_ring.glb';
    else file = 'engines/engine_ion_small.glb';
  }
  return recordForFile(records, file) || hashedRecord(records, seed, 'engine');
}

function weaponRecordFor(records, wdef, facing, size, seed, index) {
  // A named salvage variant inherits its base weapon's physical family. Its unique ID may
  // contain no family word at all (e.g. Ironsong), but its baseId is authoritative.
  const id = String(wdef && (wdef.baseId || wdef.id) || '').toLowerCase();
  const tracking = String(wdef && wdef.tracking || '').toLowerCase();
  let file = 'weapons/weapon_pulse_cannon.glb';
  if (facing === 'turret' || tracking === 'auto_turret') file = 'weapons/weapon_turret_dual.glb';
  else if (size === 'L' || id.includes('lance') || id.includes('beam')) file = 'weapons/weapon_lance.glb';
  else if (id.includes('rail')) file = 'weapons/weapon_railgun.glb';
  else if (id.includes('autocannon') || id.includes('gatling')) file = 'weapons/weapon_gatling.glb';
  else if (id.includes('torpedo') || id.includes('missile') || id.includes('plasma')) file = 'weapons/weapon_heavy_cannon.glb';
  return recordForFile(records, file) || hashedRecord(records, seed, `weapon:${index}`);
}

function recordForFile(records, file) {
  return (records || []).find((record) => String(record && record.url || '').endsWith(file)) || null;
}

function hashedRecord(records, seed, key) {
  if (!records || !records.length) return null;
  return records[((seed ^ hashString(key)) >>> 0) % records.length];
}

function hashString(value) {
  return hash32(String(value));
}

export {
  normalizePartUrl, hullLocalPositionForSocket, airframeFit, alignAirframeSocket,
  fittedModuleMounts, applyFittedDriveGlow, authoredWeaponMounts, authoredPodMounts,
  authoredGearMount, authoredGreebleMounts, engineRecordFor, recordForFile, hashString,
};
