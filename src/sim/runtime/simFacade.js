// Page-side entity roster, staged projection and shared domain wire format.
import { NINTH_MOUTH_LIGHT_VITAL_KEYS, foldNinthMouthLightVitals } from './ceresNinthMouthMirror.js';
import { foldSwarmSpecialistPresentation } from '../../data/swarmSpecialistPresentation.js';
import { samePilotValue } from '../../data/pilotValue.js';
import { applyCharacterControls } from './characterPoseMirror.js';
import { foldLiveData } from './liveEntityData.js';
import { bindCeresCradlePublicLayout } from '../../core/ceresWorkfleetLayoutAdmission.js';
import { bindCeresWorkfleetPublicActuation } from '../../core/ceresWorkfleetActuation.js';
import { ANVIL_ORCHARD } from '../../data/anvilOrchard.js';
import { isOrchardPod } from '../../data/anvilOrchardIdentity.js';
import { orchardPodBodySpec } from '../../data/anvilOrchardBody.js';
import { LANTERN_WARD_VITAL_KEYS, lanternWardPresentationLife, lanternWardVitalValue } from './npcJobsMirror.js';
import { initializePresentationAdmission } from '../../core/presentationAdmission.js';
import { asteroidCellKey } from '../../world/fieldGridDisc.js';

import { finite } from '../../core/math.js';
import { applyRenderVitals, RENDER_FLAG, RENDER_ROW, RENDER_ROW_STRIDE } from '../../core/renderTable.js';
import { NOZZLE_UNIT, readNozzleCommand } from '../../core/flight/nozzleCommand.js';

const CREATURE_VISUAL_VITAL_KEYS = Object.freeze([
  'ecologyVisualLife', 'ecologyVisualSpeciesId', 'ecologyVisualDriveState',
  'ecologyVisualNurseryMode', 'ecologyVisualMembers',
  'machineVisualLife', 'machineVisualInterrogating', 'machineVisualAwakened',
  'machineVisualAwake', 'machineVisualScanning', 'machineVisualCollecting',
]);

// A delayed visual packet must not repaint a new occupant of the same ID.
function creatureVisualVitalsMatch(row, fields, life = row.occupantGeneration) {
  const validLife = Number.isSafeInteger(life) && life > 0;
  if (Object.hasOwn(fields, 'ecologyVisualLife')
      && (row.type !== 'fauna' || !validLife || fields.ecologyVisualLife !== life)) return false;
  if (Object.hasOwn(fields, 'machineVisualLife')
      && (row.type !== 'machine' || !validLife || fields.machineVisualLife !== life)) return false;
  return true;
}

// The wire carries scalars; HUD readers use the live entity's nested boost reservoir.
function foldBoostVitals(row, fields) {
  const burn = fields.boostBurn;
  if (fields.boostEnergy === undefined && fields.boostMax === undefined && !burn) return;
  if (!row.boost || typeof row.boost !== 'object') row.boost = {};
  if (fields.boostEnergy !== undefined) row.boost.energy = fields.boostEnergy;
  if (fields.boostMax !== undefined) row.boost.max = fields.boostMax;
  if (burn) {
    row.boost.burnDurS = burn.durS;
    row.boost.burnCdS = burn.cdS;
    row.boost._burnT = burn.t;
    row.boost._burnCdT = burn.cd;
    row.boost._burnDir = burn.dir;
  }
}

// Work flags change after spawn; keep the machine data object held by visuals.
function foldMachineVitals(row, fields) {
  if (fields.machineRepairing === undefined && fields.machineWorking === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  if (!row.data.machine || typeof row.data.machine !== 'object') row.data.machine = {};
  if (fields.machineRepairing !== undefined) row.data.machine.repairing = fields.machineRepairing;
  if (fields.machineWorking !== undefined) row.data.machine.working = fields.machineWorking;
}

function foldMachineVisualVitals(row, fields) {
  if (fields.machineVisualLife === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  if (!row.data.machine || typeof row.data.machine !== 'object') row.data.machine = {};
  const machine = row.data.machine;
  if (Object.hasOwn(fields, 'machineVisualInterrogating')) machine.interrogating = fields.machineVisualInterrogating === true;
  if (Object.hasOwn(fields, 'machineVisualAwakened')) machine.awakened = fields.machineVisualAwakened === true;
  if (Object.hasOwn(fields, 'machineVisualAwake')) machine.awake = fields.machineVisualAwake === true;
  if (Object.hasOwn(fields, 'machineVisualScanning')) machine.visualScanWinding = fields.machineVisualScanning === true;
  if (Object.hasOwn(fields, 'machineVisualCollecting')) machine.visualCollecting = fields.machineVisualCollecting === true;
}

// Mines arm after their spawn; the halo counts the authoritative nested flag.
function foldMineVitals(row, fields) {
  if (fields.mineArmed === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  row.data.armed = fields.mineArmed;
}

// Reject an old occupant's phase even if a recycled entity id is still in flight.
function foldRiderTell(row, fields, life = row.occupantGeneration) {
  const tell = fields.swarmRideTell;
  if (!Number.isSafeInteger(tell) || tell === 0 || Math.abs(tell) !== life) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  row.data.swarmRideTellLife = life;
  row.data.swarmRideActive = tell > 0;
}

// Story props change scanner text as work progresses after their spawn; the scanned flag flips
// on the same path and gates wreck identity concealment on the read model.
function foldScanLabel(row, fields) {
  if (typeof fields.dataBellhopTuned === 'boolean' && row.type === 'debris' && row.data?.bellhopCrystal === true) {
    row.data.bellhopTuned = fields.dataBellhopTuned;
  }
  if (row.type === 'beacon' && row.data?.passageShift) {
    if (fields.dataShiftPickup !== undefined) row.data.passagePickupId = fields.dataShiftPickup;
    if (fields.dataShiftLife !== undefined) row.data.passagePickupLife = fields.dataShiftLife;
    if (fields.dataShiftDeck !== undefined) row.data.passageDeck = fields.dataShiftDeck;
    if (fields.dataShiftPace !== undefined) row.data.passagePace = fields.dataShiftPace;
    if (fields.dataShiftHint !== undefined) row.data.vaultHint = fields.dataShiftHint;
    if (fields.dataFunnelHint !== undefined) row.data.funnelHint = fields.dataFunnelHint;
  }
  if (fields.dataLampsUntil !== undefined) {
    if (!row.data || typeof row.data !== 'object') row.data = {};
    row.data.lampsFlashing = fields.dataLampsUntil > 0;
    row.data.lampFlashUntil = fields.dataLampsUntil;
  }
  if (fields.dataScanLabel === undefined && fields.dataScanned === undefined && fields.dataBeaconExpireAt === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  if (fields.dataScanLabel !== undefined) row.data.scanLabel = fields.dataScanLabel;
  if (fields.dataScanned !== undefined) row.data.scanned = fields.dataScanned;
  if (fields.dataBeaconExpireAt !== undefined) row.data.expireAt = fields.dataBeaconExpireAt;
}

function foldRuckusVisualPose(row, fields, life = row.occupantGeneration) {
  const frame = fields.ruckusVisualPose;
  if (!Number.isSafeInteger(frame?.life) || frame.life !== life || frame.part !== row.data?.ruckusPart) return;
  const pose = row.data.ruckusPose ?? (row.data.ruckusPose = {});
  pose.phase = frame.phase;
  pose.bond = frame.bond;
  pose.charge = frame.charge;
  pose.speed = frame.speed;
  pose.pulseAt = frame.pulseAt;
  pose.held = frame.held;
  pose.waiting = frame.waiting;
  pose.countdown = frame.fuseSegments / 3;
  pose.workerClock = true;
}

// Copy-only blink facts land where the presentation already reads them:
// row._phaseBlink (aim preview) and row.phaseBlink (explicit public name).
function foldPhaseBlink(row, fields) {
  if (!Object.hasOwn(fields, 'phaseBlink')) return;
  const pb = fields.phaseBlink;
  if (!pb || typeof pb !== 'object') {
    delete row._phaseBlink;
    delete row.phaseBlink;
    return;
  }
  const num = (v) => (Number.isFinite(v) ? v : 0);
  const next = {
    aiming: pb.aiming === true,
    active: pb.active === true,
    charge: num(pb.charge),
    dist: num(pb.dist),
    x: num(pb.x),
    z: num(pb.z),
    rot: num(pb.rot),
    readyAt: num(pb.readyAt),
  };
  row._phaseBlink = next;
  row.phaseBlink = next;
}

// Revelation changes labels and the sail's silhouette after its spawn.
function foldEcologyVitals(row, fields) {
  if (fields.ecologyDisguised === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  row.data.name = fields.ecologyName;
  row.data.scanLabel = fields.ecologyScanLabel;
  row.data.scannerSignalKind = fields.ecologySignalKind;
  if (!row.data.ecology || typeof row.data.ecology !== 'object') row.data.ecology = {};
  row.data.ecology.disguised = fields.ecologyDisguised;
}

function foldFaunaVisualVitals(row, fields) {
  if (fields.ecologyVisualLife === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  if (!row.data.ecology || typeof row.data.ecology !== 'object') row.data.ecology = {};
  const ecology = row.data.ecology;
  if (Object.hasOwn(fields, 'ecologyVisualSpeciesId')) ecology.speciesId = fields.ecologyVisualSpeciesId;
  if (Object.hasOwn(fields, 'ecologyVisualDriveState')) ecology.driveState = fields.ecologyVisualDriveState;
  if (Object.hasOwn(fields, 'ecologyVisualNurseryMode')) ecology.nurseryMode = fields.ecologyVisualNurseryMode;
  if (Object.hasOwn(fields, 'ecologyVisualMembers')) ecology.visibleMembers = fields.ecologyVisualMembers;
}

// Decode only changed history, keeping scar arrays stable when other vitals change.
function foldNemesisHullVitals(row, fields) {
  if (fields.nemesisLivingHullJson === undefined || fields.nemesisLivingHullJson === row.nemesisLivingHullJson) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  row.data.livingHull = fields.nemesisLivingHullJson === null ? null : JSON.parse(fields.nemesisLivingHullJson);
}

// Traffic writes the memorial sightseer's flee onto data.ai after spawn.
// The spawn clone would keep the old loiter state; this scalar refreshes it.
function foldAiState(row, fields) {
  if (fields.aiFsm === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  if (!row.data.ai || typeof row.data.ai !== 'object') row.data.ai = {};
  row.data.ai.fsm = fields.aiFsm;
  row.data.ai.state = fields.aiFsm;
}

function seekerVitalsMatch(row, fields, generation = row.occupantGeneration) {
  return !Object.hasOwn(fields, 'seekerSourceGeneration')
    || row.type === 'projectile' && generation != null && fields.seekerSourceGeneration === generation;
}

function foldSeekerVitals(row, fields, generation = row.occupantGeneration) {
  if (!Object.hasOwn(fields, 'seekerSourceGeneration') || !seekerVitalsMatch(row, fields, generation)) return;
  const data = row.data || (row.data = {});
  data.targetId = fields.seekerTargetId ?? null;
  data.targetGeneration = fields.seekerTargetGeneration ?? null;
  data.turnRate = Number.isFinite(fields.seekerTurnRate) ? fields.seekerTurnRate : 0;
  data.diverted = fields.seekerDiverted === true;
  data.returned = fields.seekerReturned === true;
  data.guidanceBroken = fields.seekerGuidanceBroken === true;
}

function foldPallasSeamVitals(row, fields) {
  if (fields.pallasSeamCutting === undefined && fields.pallasSeamStandbyTick === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  const data = row.data;
  if (typeof fields.pallasSeamCutting === 'boolean') data.minerShiftActive = fields.pallasSeamCutting;
  if (fields.pallasSeamStandbyTick === null || Number.isSafeInteger(fields.pallasSeamStandbyTick)) {
    data.pallasSeamStandbyTick = fields.pallasSeamStandbyTick;
  }
}

function foldHeliosCuttingVitals(row, fields, life = row.occupantGeneration) {
  if (fields.heliosCuttingActive === undefined) return;
  // Spawn vitals arrive as a flat bag; retain only the resolved entity data facts.
  for (const key of ['heliosCuttingActive', 'heliosCuttingLife', 'heliosCuttingJobId',
    'heliosCuttingRecordId', 'heliosCuttingSlotId']) delete row[key];
  const data = row.data, record = fields.heliosCuttingRecordId, slot = fields.heliosCuttingSlotId;
  const jobId = fields.heliosCuttingJobId;
  if (!Number.isSafeInteger(life) || life < 1 || fields.heliosCuttingLife !== life
    || row.type !== 'ship' || typeof record !== 'string' || !record || data?.worldRecordId !== record
    || jobId !== `job:${record}` || (data.jobId != null && data.jobId !== jobId)
    || !['helios_seam_miner', 'helios_starter_cutter'].includes(slot)
    || (data.activityActorSlotId != null && data.activityActorSlotId !== slot)
    || (fields.heliosCuttingActive !== null && typeof fields.heliosCuttingActive !== 'boolean')) return;
  // A resident traffic hull can be commissioned after SPAWN has already crossed
  // the bridge. Only this same record/life's canonical Helios job may fill that gap.
  data.jobId = jobId;
  data.activityActorSlotId = slot;
  if (typeof fields.heliosCuttingActive === 'boolean') data.minerShiftActive = fields.heliosCuttingActive;
  else delete data.minerShiftActive;
}

// The visuals retain this data object. Update it from the authoritative work phase, including
// explicit cleared flags, and reject a delayed update for a prior occupant or another record.
function foldLanternWardVitals(row, fields, life = row.occupantGeneration) {
  if (fields.lanternWardLife !== life || !Number.isSafeInteger(life) || life < 1
    || fields.lanternWardRecordId !== row.data?.worldRecordId
    || lanternWardPresentationLife({ type: row.type, data: row.data, occupantGeneration: life }) == null) return;
  const data = row.data;
  const projected = { worldRecordId: data.worldRecordId };
  for (const key of LANTERN_WARD_VITAL_KEYS) {
    if (!Object.hasOwn(fields, key)) return;
    if (key !== 'lanternWardLife' && key !== 'lanternWardRecordId'
      && key !== 'lanternWardCustodyHolder' && key !== 'lanternWardCargoHolderId') projected[key] = fields[key];
  }
  projected.lanternWardCustody = { holder: fields.lanternWardCustodyHolder };
  projected.cargoManifest = { custody: { holderId: fields.lanternWardCargoHolderId } };
  const candidate = { data: projected };
  for (const key of LANTERN_WARD_VITAL_KEYS) {
    if (lanternWardVitalValue(candidate, key, life) !== fields[key]) return;
  }
  for (const key of LANTERN_WARD_VITAL_KEYS) {
    if (key !== 'lanternWardLife' && key !== 'lanternWardRecordId'
      && key !== 'lanternWardCustodyHolder' && key !== 'lanternWardCargoHolderId') data[key] = fields[key];
  }
  if (fields.lanternWardCustodyHolder != null) {
    // The mirror describes custody; native attachment receipts remain private to the worker.
    data.lanternWardCustody = { holder: fields.lanternWardCustodyHolder,
      ...(data.lanternWardSerial ? { serial: data.lanternWardSerial } : {}) };
  } else delete data.lanternWardCustody;
  if (data.cargoManifest) data.cargoManifest.custody = { holderId: fields.lanternWardCargoHolderId };
}

// Retain one small presentation object per deployment so VFX can follow later replies.
function foldCountermeasureVitals(row, fields) {
  if (fields.cmEffectId === undefined) return;
  if (!row.data || typeof row.data !== 'object') row.data = {};
  const cm = row.data.cm || (row.data.cm = {});
  cm.effectT = fields.cmEffectT;
  if (fields.cmEffectId === null) { cm.effect = null; return; }
  if (cm.effect?.presentationId !== fields.cmEffectId) {
    cm.effect = { presentationId: fields.cmEffectId, cfg: { kind: fields.cmEffectKind } };
  }
  cm.effect.originX = fields.cmEffectX;
  cm.effect.originZ = fields.cmEffectZ;
}

// Which leaves of each main-side root exist only because a run's mirror put them there. A run that ends
// takes them with it: a leaf its successor never made (the deed record, a lazily opened ledger) has no
// delete on the wire, because the successor's differ never knew it.
const mirrorMade = new WeakMap(); // state -> Map(root -> Set(leaf))

/** Call before the mirror writes `state[root][leaf]`. Leaves main already holds stay main's. */
export function noteMirrorLeaf(state, root, leaf) {
  const target = state[root];
  if (target != null && typeof target === 'object' && Object.hasOwn(target, leaf)) return;
  let byRoot = mirrorMade.get(state);
  if (!byRoot) mirrorMade.set(state, byRoot = new Map());
  let made = byRoot.get(root);
  if (!made) byRoot.set(root, made = new Set());
  made.add(leaf);
}

// One private mirror per candidate. Only the synchronous install touches
// the page. Dotted leaf updates retain their main-owned siblings.
// LIFE-35B: capture(state) snapshots exactly the slots install() writes so a
// publish that throws — or an attempt aborted after the finalize-boundary
// install — restores the previous generation's mirror coherently: whole roots
// by pointer, leaf roots per leaf, entities/entityList by pointer. The
// candidate's private model is never mutated by capture/restore.
export function stageRunProjection() {
  const model = createReadModel();
  const touched = new Set();
  const roots = new Map();
  const roster = [];
  let installed = false;
  return {
    model,
    get installed() { return installed; },
    stageDomains(updates, accept = null) {
      if (installed) throw new Error('Run projection already installed');
      for (const update of updates) {
        if (!Array.isArray(update?.segs) || !update.segs.length) continue;
        const segs = domainPathSegments(update.segs);
        const root = segs[0];
        if (accept && !accept(root, update)) continue;
        touched.clear();
        applyDomainPathUpdate(model.domains, update, touched, segs);
        if (segs.length === 1) roots.set(root, null);
        else if (roots.get(root) !== null) {
          if (!roots.has(root)) roots.set(root, new Set());
          roots.get(root).add(segs[1]);
        }
      }
    },
    install(state) {
      if (installed) return false;
      installed = true;
      for (const [root, made] of mirrorMade.get(state) || []) {
        if (roots.get(root) === null || state[root] == null) continue;
        for (const leaf of made) delete state[root][leaf];
      }
      for (const [root, leaves] of roots) {
        const value = model.domains.get(root);
        if (!leaves) state[root] = value;
        else {
          const target = state[root] ??= {};
          for (const leaf of leaves) {
            if (Object.hasOwn(value ?? {}, leaf)) {
              noteMirrorLeaf(state, root, leaf);
              target[leaf] = value[leaf];
            } else delete target[leaf];
          }
        }
      }
      state.entities = model.entities;
      for (const row of model.entities.values()) roster.push(row);
      state.entityList = roster;
      return true;
    },
    // Snapshot the live slots install() is about to write. Call before install.
    capture(state) {
      const saved = [];
      const written = new Map(roots);
      for (const [root, made] of mirrorMade.get(state) || []) if (!written.has(root)) written.set(root, new Set(made));
      for (const [root, leaves] of written) {
        if (!leaves) {
          saved.push({ root, whole: true, had: Object.hasOwn(state, root), value: state[root] });
        } else {
          const target = state[root];
          // Union with the target's current keys (IMPORTANT-3): a leaf first
          // touched by a live fold AFTER the finalize-boundary install must
          // roll back too, not just the leaves staged before install.
          const leafNames = new Set(leaves);
          if (target != null && (typeof target === 'object' || typeof target === 'function')) {
            for (const key of Object.keys(target)) leafNames.add(key);
          }
          saved.push({
            root, whole: false,
            had: Object.hasOwn(state, root),
            hadTarget: target != null && (typeof target === 'object' || typeof target === 'function'),
            leaves: [...leafNames].map(leaf => ({
              leaf,
              had: target != null && Object.hasOwn(Object(target), leaf),
              value: target?.[leaf],
            })),
          });
        }
      }
      return {
        saved,
        entities: state.entities, hadEntities: Object.hasOwn(state, 'entities'),
        entityList: state.entityList, hadEntityList: Object.hasOwn(state, 'entityList'),
      };
    },
    // Undo an install (or a partially completed one) back to the capture.
    // Leaves the projection uninstalled so a kept candidate could re-install.
    restore(state, snapshot) {
      if (!snapshot) return false;
      for (const entry of snapshot.saved) {
        if (entry.whole) {
          if (entry.had) state[entry.root] = entry.value;
          else delete state[entry.root];
        } else if (!entry.hadTarget) {
          if (!entry.had) delete state[entry.root];
        } else {
          const target = state[entry.root];
          if (target != null && (typeof target === 'object' || typeof target === 'function')) {
            for (const { leaf, had, value } of entry.leaves) {
              if (had) target[leaf] = value;
              else delete target[leaf];
            }
          }
        }
      }
      if (snapshot.hadEntities) state.entities = snapshot.entities;
      else delete state.entities;
      if (snapshot.hadEntityList) state.entityList = snapshot.entityList;
      else delete state.entityList;
      roster.length = 0;
      installed = false;
      return true;
    },
  };
}

export function createReadModel() {
  return {
    entities: new Map(),   // entityId -> projected entity row (journal-covered)
    rosterVersion: 0,      // bumped on every entities set/delete so the lane can skip list rebuilds
    weaponVfxProjectiles: new Map(), // visual-factory-skipped shots, for the weapon presenter only
    weaponVfxVersion: 0,   // bumped on vfx row add/remove and alive flips (list membership only)
    weaponVfxGeneration: 0, // monotonic per-snapshot stamp carried on each vfx row (no per-snapshot Set)
    aux: new Map(),        // rowId -> aux row (far | rock | dressing)
    auxCells: new Map(),   // numeric cellKey -> Set(rowId)
    auxVersion: 0,
    meshKey: { walkX: NaN, walkZ: NaN, walkRadius: NaN, auxVersion: -1 },
    meshScratch: [],
    domains: new Map(),    // domain key -> mirror facade (stage 4; mutate-in-place)
  };
}

const snapshotStamp = Symbol('weaponVfxSnapshot');

export function applyWeaponVfxProjectiles(readModel, projectileInfos, simTime = 0) {
  readModel.weaponVfxTime = finite(simTime);
  // Missing rows retire on a full snapshot. Skip even that sweep when all
  // ids survived. Repeated ids in one packet must count only once.
  const generation = ++readModel.weaponVfxGeneration;
  const projectiles = readModel.weaponVfxProjectiles;
  let seenCount = 0, version = readModel.weaponVfxVersion;
  for (const info of projectileInfos || []) {
    if (!info || !Number.isSafeInteger(info.entityId)) continue;
    const id = info.entityId;
    let row = projectiles.get(id);
    if (!row) {
      row = { id, type: 'projectile', pos: {}, prevPos: {}, vel: {}, data: {}, [snapshotStamp]: 0 };
      projectiles.set(id, row);
      version++;
    }
    if (row[snapshotStamp] !== generation) {
      row[snapshotStamp] = generation;
      seenCount++;
    }
    const alive = info.alive !== false;
    if (row.alive !== alive) {
      // The presented list filters on this flag — a flip is a membership change
      // even though the map itself is untouched.
      row.alive = alive;
      version++;
    }
    row.team = Number.isFinite(info.team) ? info.team : 0;
    row.ownerId = Number.isSafeInteger(info.ownerId) ? info.ownerId : null;
    row.pos.x = row.replyX = finite(info.x);
    row.pos.y = row.replyY = finite(info.y);
    row.pos.z = row.replyZ = finite(info.z);
    row.prevPos.x = finite(info.prevX, row.pos.x);
    row.prevPos.y = finite(info.prevY, row.pos.y);
    row.prevPos.z = finite(info.prevZ, row.pos.z);
    row.vel.x = finite(info.vx);
    row.vel.y = finite(info.vy);
    row.vel.z = finite(info.vz);
    row.rot = finite(info.rot);
    row.radius = finite(info.radius);
    row.data.weaponId = typeof info.weaponId === 'string' ? info.weaponId : null;
  }
  if (seenCount !== projectiles.size) {
    for (const row of projectiles.values()) {
      if (row[snapshotStamp] === generation) continue;
      projectiles.delete(row.id);
      version++;
    }
  }
  readModel.weaponVfxVersion = version;
}

const dressingSourceIdentities = new WeakMap();

export function applySpawnInfos(readModel, spawnInfos, state = null, worldGeneration = null, notePoseChanged = null, copy = canonicalClone) {
  for (const info of spawnInfos || []) {
    if (!info || !Number.isSafeInteger(info.entityId)) continue;
    const row = {
      id: info.entityId,
      type: info.type,
      alive: info.alive !== false,
      team: info.team,
      factionId: info.factionId,
      pos: { x: info.x || 0, y: finite(info.y, 0), z: info.z || 0 },
      prevPos: null,
      vel: { x: finite(info.vx, 0), z: finite(info.vz, 0) },
      rot: finite(info.rot, 0),
      radius: info.radius || 0,
      isPlayer: info.isPlayer === true,
      farResident: info.farResident === true,
      fieldResident: info.fieldResident === true,
      ...(info.dressingResident === true ? { dressingResident: true } : {}),
      _noMesh: info.noMesh === true,
      sectorId: info.sectorId || null,
      flags: info.flags || {},
      // R12 aim tag: the worker's physics-body truth for who moves on the rope (src/core/flight/lineRelation.js).
      ...(info.fixedBody === true ? { fixedBody: true } : {}),
      ...(Number.isFinite(info.bodyMassT) && info.bodyMassT > 0 ? { bodyMassT: info.bodyMassT } : {}),
      data: info.data && typeof info.data === 'object'
        ? copy(info.data)
        : {
          callsign: info.callsign,
          name: info.name,
          trafficRole: info.trafficRole,
          role: info.role,
        },
      activity: { presentationTier: info.presentationTier || 0 },
    };
    // The authored frame body is presentation identity, never a native owner or motor.
    if (info.physicsBody) row.physicsBody = copy(info.physicsBody);
    // Stage-8 vitals: per-entity scalar fields the renderer/UI read off the live
    // entity (hull, shield, fuel, and friends). Shipped on spawn and refreshed by
    // the vitals diff channel; absent fields stay undefined rather than 0.
    if (info.vitals && typeof info.vitals === 'object'
        && creatureVisualVitalsMatch(row, info.vitals, info.occupantGeneration)) {
      applyVitalFields(row, copy(info.vitals), null, worldGeneration, null, info.occupantGeneration);
    }
    // A re-delivered spawn (init replay, rebuild) must not mint a fresh row
    // object: the render realm holds entity refs across the hop (admission
    // jobs capture admissionEntity at enqueue and stamp presentationAdmission
    // onto it at commit). Replacing the object strands the live row while a
    // dead twin collects the stamp — entity identity is the map slot, the way
    // entityList swap semantics preserve row identity on the main lane.
    const existing = readModel.entities.get(info.entityId);
    const life = Number.isSafeInteger(info.occupantGeneration) ? info.occupantGeneration : null;
    const wasDressing = existing?.dressingResident === true;
    const isDressing = info.dressingResident === true;
    const dressingIdentity = isDressing && Number.isSafeInteger(info.dressingSourceIdentity)
      && info.dressingSourceIdentity > 0 ? info.dressingSourceIdentity : null;
    const newOccupant = existing && (
      (Object.hasOwn(info, 'occupantGeneration') && (existing.occupantGeneration ?? null) !== life)
      || wasDressing !== isDressing
      || (isDressing && (dressingSourceIdentities.get(existing) !== dressingIdentity
        || existing.sectorId !== row.sectorId))
    );
    if (newOccupant) existing.alive = false; // Captured admissions now lose their old owner.
    const target = existing && typeof existing === 'object' && !newOccupant ? existing : row;
    if (existing && newOccupant) bindCeresWorkfleetPublicActuation(existing, state, null, worldGeneration);
    if (life != null) Object.defineProperty(target, 'occupantGeneration', {
      value: life, writable: true, configurable: true, enumerable: false,
    });
    if (isDressing) dressingSourceIdentities.set(target, dressingIdentity);
    if (target === existing) {
      delete row.prevPos;
      // A renderer-owned failure latch stays with this occupant across a journal rebuild.
      // A new occupant takes its own transported value through the other branch.
      if (existing._noMeshByRenderer === true) row._noMesh = true;
      Object.assign(existing, row);
      // A stamped admission verdict outranks the fresh spawn's 'pending' —
      // presentationAdmission isn't a mirrored field, so the render realm
      // owns whatever is already there once it exists.
      if (existing.presentationAdmission == null) initializePresentationAdmission(existing);
    } else {
      // The row is the worker lane's spawnEntity product — same authored-
      // presentation contract: admit-required rows start 'pending' so the
      // render realm's admit path (boundaryLiveEntity resolves this same
      // map) can stamp them 'ready' exactly as on the main lane.
      initializePresentationAdmission(row);
      readModel.entities.set(info.entityId, row);
      readModel.rosterVersion++;
    }
    if (state && Object.hasOwn(info, 'ceresCradleReceipt')) {
      bindCeresCradlePublicLayout(target, state, info.ceresCradleReceipt, worldGeneration);
    }
    if (target.data?.ceresWorkfleetRole === 'breaker' || target.data?.ceresWorkfleetRole === 'cutterHead') {
      bindCeresWorkfleetPublicActuation(target, state, null, worldGeneration);
    }
    if (notePoseChanged) notePoseChanged(target, info);
  }
}

// A world lifetime change invalidates public physics receipts immediately.
export function revokeCeresCradleReceipts(readModel, state) {
  if (!state) return;
  for (const entity of readModel.entities.values()) {
    if (entity.data?.ceresWorkfleetRole === 'cradle') bindCeresCradlePublicLayout(entity, state, null, null);
    if (entity.data?.ceresWorkfleetRole === 'breaker' || entity.data?.ceresWorkfleetRole === 'cutterHead') {
      bindCeresWorkfleetPublicActuation(entity, state, null, null);
    }
  }
}

/**
 * Stage-8: update facade pose from a drained journal transform record — pos,
 * prevPos, and the yaw/bank/pitch rotation tuple. The journal IS the pose truth
 * the presentation lane consumes, so the facade answers the same values.
 */
export function applyFacadePose(readModel, entityId, pose, knownRow = null) {
  const row = knownRow || (readModel && readModel.entities.get(entityId));
  if (!row || !pose || typeof pose !== 'object') return;
  if (!row.prevPos) row.prevPos = { x: row.pos.x, y: row.pos.y, z: row.pos.z };
  if (Number.isFinite(pose.x)) { row.prevPos.x = row.pos.x; row.pos.x = pose.x; }
  if (Number.isFinite(pose.y)) { row.prevPos.y = row.pos.y; row.pos.y = pose.y; }
  if (Number.isFinite(pose.z)) { row.prevPos.z = row.pos.z; row.pos.z = pose.z; }
  if (Number.isFinite(pose.rot)) row.rot = pose.rot;
  if (Number.isFinite(pose.prevX)) row.prevPos.x = pose.prevX;
  if (Number.isFinite(pose.prevY)) row.prevPos.y = pose.prevY;
  if (Number.isFinite(pose.prevZ)) row.prevPos.z = pose.prevZ;
  if (Number.isFinite(pose.prevRot)) row.prevRot = pose.prevRot;
  if (Number.isFinite(pose.bank)) {
    row.prevBank = Number.isFinite(pose.prevBank) ? pose.prevBank : row.bank;
    row.bank = pose.bank;
  }
  if (Number.isFinite(pose.pitch)) {
    row.prevPitch = Number.isFinite(pose.prevPitch) ? pose.prevPitch : row.pitch;
    row.pitch = pose.pitch;
  }
}

/**
 * Apply one accepted render-table row to a displayed facade row. A full row uses
 * applyRenderVitals as the authority for exact vitals and vertical velocity before the hot
 * pose/motion/throttle fields. A short pose-only row applies just its pose fields and never
 * interprets the missing vitals columns. Partial fields stay absent.
 */
export function applyRenderTableRow(row, rows, o, stride = RENDER_ROW_STRIDE) {
  if (!row || !row.pos || row.alive === false || !rows) return false;
  if (stride <= RENDER_ROW.QW || o < 0 || o + stride > rows.length) return false;
  const fullRow = stride >= RENDER_ROW_STRIDE;
  if (fullRow) {
    if (!applyRenderVitals(row, rows, o)) return false;
    if (row.type === 'ship') {
      // A facade built at the berth can outlive undocking. The pilot's
      // coasting trail needs the dock bit from the same row as velocity.
      if (row.isPlayer) {
        const docked = !!(rows[o + RENDER_ROW.FLAGS] & RENDER_FLAG.DOCKED);
        if (!!row.flags?.docked !== docked) (row.flags ??= {}).docked = docked;
      }
      const word = Math.floor(rows[o + RENDER_ROW.VITALS] / NOZZLE_UNIT);
      row._nozzleControl = readNozzleCommand(word, rows[o + RENDER_ROW.REVERSE], row._nozzleControl);
    }
    if (row.vel) row.vel.y = rows[o + RENDER_ROW.VY];
  } else if (row.id !== rows[o + RENDER_ROW.ID]
      || (row.occupantGeneration ?? 0) !== rows[o + RENDER_ROW.OCCUPANT]) {
    return false;
  }
  applyFacadeHotFields(row,
    rows[o + RENDER_ROW.X], rows[o + RENDER_ROW.Y], rows[o + RENDER_ROW.Z],
    rows[o + RENDER_ROW.ROT], rows[o + RENDER_ROW.BANK], rows[o + RENDER_ROW.PITCH],
    rows[o + RENDER_ROW.VX], rows[o + RENDER_ROW.VZ], rows[o + RENDER_ROW.ANG],
    fullRow ? rows[o + RENDER_ROW.THROTTLE] : undefined,
    fullRow ? rows[o + RENDER_ROW.BOOST] : undefined);
  return true;
}

/**
 * Fold the pose, motion and commanded throttle fields of a row into a facade row. Pose
 * (pos, rot, bank, pitch) keeps motion history in prevPos/prevRot. vel and angVel are copied when
 * the row already carries them (or the value is non-zero), so a body the vitals never described
 * does not grow new fields. Exact vitals belong to applyRenderVitals. Returns true when anything
 * changed.
 */
function applyFacadeHotFields(row, x, y, z, rot, bank, pitch, vx, vz, angVel, throttle, boost) {
  if (!row || !row.pos) return false;
  let changed = false;
  if (!row.prevPos) row.prevPos = { x: row.pos.x, y: row.pos.y, z: row.pos.z };
  if (row.pos.x !== x || row.pos.y !== y || row.pos.z !== z) {
    row.prevPos.x = row.pos.x; row.prevPos.y = row.pos.y; row.prevPos.z = row.pos.z;
    row.pos.x = x; row.pos.y = y; row.pos.z = z;
    changed = true;
  }
  if (row.rot !== rot) { row.prevRot = row.rot; row.rot = rot; changed = true; }
  if (row.bank !== bank) { row.prevBank = row.bank; row.bank = bank; changed = true; }
  if (row.pitch !== pitch) { row.prevPitch = row.pitch; row.pitch = pitch; changed = true; }
  const vel = row.vel;
  if (vel && typeof vel === 'object') {
    if (vel.x !== vx) { vel.x = vx; changed = true; }
    if (vel.z !== vz) { vel.z = vz; changed = true; }
  }
  if (row.angVel !== angVel && !(row.angVel === undefined && angVel === 0)) { row.angVel = angVel; changed = true; }
  // Commanded throttle off the render-table row: the facade carries no _flightFrame, so
  // this is the plume resolver's only throttle truth for a worker-fed ship. Written only
  // when the table supplied one; a caller without the column leaves the row untouched.
  if (Number.isFinite(throttle) && row.presentationThrottle !== throttle) {
    row.presentationThrottle = throttle;
    changed = true;
  }
  // A held key can outlive the capacitor. Send the achieved burn and its
  // falling edge to the camera, engine and cockpit with the same pose.
  if ((boost === 1 || boost === 0) && (row.flags?.boosting === true) !== (boost === 1)) {
    (row.flags ??= {}).boosting = boost === 1;
    changed = true;
  }
  return changed;
}

/**
 * Stage-8: apply the vitals diff channel — [entityId, fields] pairs replacing
 * named scalar fields on the facade row (null entity ids / unknown facades skip).
 */
// Low bits: 0 = plain scalar assigned onto the row; 1 = fold-family key that
// is also assigned; 2 = fold-only key (never assigned); 4 = mirrored pose
// scalar. Pose and fold-only are independent flags: the mask checks them
// with &, never identity. Bits above them name the one fold family a key
// arms, so a patch gates the fold helpers to the families it carries.
const VITAL_KEY_KIND = new Map();
const VITAL_POSE = 4;
const VITAL_FOLD_BOOST = 1 << 3;
const VITAL_FOLD_MACHINE = 1 << 4;
const VITAL_FOLD_MINE = 1 << 5;
const VITAL_FOLD_SWARM_RIDER = 1 << 6;
const VITAL_FOLD_DATA_SCAN = 1 << 7;
const VITAL_FOLD_RUCKUS = 1 << 8;
const VITAL_FOLD_ECOLOGY = 1 << 9;
const VITAL_FOLD_CM = 1 << 10;
const VITAL_FOLD_AI = 1 << 11;
const VITAL_FOLD_SEEKER = 1 << 12;
const VITAL_FOLD_PALLAS = 1 << 13;
const VITAL_FOLD_HELIOS = 1 << 14;
const VITAL_FOLD_LANTERN = 1 << 15;
const VITAL_FOLD_NINTH = 1 << 16;
const VITAL_FOLD_ORCHARD_POD = 1 << 17;
const VITAL_FOLD_CERES_CRADLE = 1 << 18;
const VITAL_FOLD_VELOCITY = 1 << 19;
// Fold-only visual helpers get their own bits: the assign+fold sibling keys
// (machineWorking, ecologyDisguised) must not arm them into reading their
// guard fields (machineVisualLife, ecologyVisualLife) off a patch that
// never carried those keys. Same for the two swarm tells and ceres receipts.
const VITAL_FOLD_MACHINE_VISUAL = 1 << 20;
const VITAL_FOLD_ECOLOGY_VISUAL = 1 << 21;
const VITAL_FOLD_SWARM_SPECIALIST = 1 << 22;
const VITAL_FOLD_CERES_WORKFLEET = 1 << 23;
const VITAL_FOLD_PHASE_BLINK = 1 << 24;
const VITAL_FOLD_FRONTIER = 1 << 25;
const VITAL_FOLD_SWITCHYARD = 1 << 26;
const VITAL_FOLD_CHARACTER = 1 << 27;
const VITAL_FOLD_LIVE = 1 << 28;
const VITAL_FOLD_ALL = VITAL_FOLD_CHARACTER | VITAL_FOLD_LIVE | VITAL_FOLD_BOOST | VITAL_FOLD_MACHINE | VITAL_FOLD_MINE | VITAL_FOLD_SWARM_RIDER
  | VITAL_FOLD_DATA_SCAN | VITAL_FOLD_RUCKUS | VITAL_FOLD_ECOLOGY | VITAL_FOLD_CM | VITAL_FOLD_AI
  | VITAL_FOLD_SEEKER | VITAL_FOLD_PALLAS | VITAL_FOLD_HELIOS | VITAL_FOLD_LANTERN | VITAL_FOLD_NINTH
  | VITAL_FOLD_ORCHARD_POD | VITAL_FOLD_CERES_CRADLE | VITAL_FOLD_VELOCITY
  | VITAL_FOLD_MACHINE_VISUAL | VITAL_FOLD_ECOLOGY_VISUAL | VITAL_FOLD_SWARM_SPECIALIST
  | VITAL_FOLD_CERES_WORKFLEET | VITAL_FOLD_PHASE_BLINK | VITAL_FOLD_FRONTIER | VITAL_FOLD_SWITCHYARD;
const VITAL_FOLD_ONLY = new Set(['ceresCradlePublic', 'ceresWorkfleetPublic', 'orchardPodPublic', 'ruckusVisualPose', 'phaseBlink',
  'characterControls', 'dataShiftPickup', 'dataShiftLife', 'dataShiftDeck', 'dataShiftPace', 'dataShiftHint', 'dataFunnelHint',
  'dataBellhopTuned', 'dataLampsUntil',
  'frontierLife', 'frontierRaised', 'frontierSnapped', 'frontierDx', 'frontierDz',
  'switchyardLife', 'switchyardDerailed',
  'heliosCuttingActive', 'heliosCuttingLife', 'heliosCuttingJobId', 'heliosCuttingRecordId',
  'heliosCuttingSlotId', ...NINTH_MOUTH_LIGHT_VITAL_KEYS, ...CREATURE_VISUAL_VITAL_KEYS]);
const LANTERN_WARD_VITAL_SET = new Set(LANTERN_WARD_VITAL_KEYS);
// Nemesis keys keep plain-assigned scalars and no post-loop family: their
// decode already ran before the key loop. Lantern-ward keys are fold-only
// through their set below, so unknown lanternWard* names stay plain scalars.
// Single-helper families keep their prefix; helpers with independent key
// sets (machine work, swarm tells, orchard pod, ceres receipts) classify
// their exact keys in classifyVitalKey instead — a prefix would also arm
// them off sibling keys (and, for 'machine', off machinery* names).
const VITAL_FOLD_PREFIXES = [
  ['boost', VITAL_FOLD_BOOST],
  ['mine', VITAL_FOLD_MINE],
  ['data', VITAL_FOLD_DATA_SCAN],
  ['ecology', VITAL_FOLD_ECOLOGY],
  ['cm', VITAL_FOLD_CM],
  ['aiFsm', VITAL_FOLD_AI],
  ['seeker', VITAL_FOLD_SEEKER],
  ['pallas', VITAL_FOLD_PALLAS],
];
const VITAL_POSE_KEYS = new Set([
  'alive', 'occupantGeneration', 'pos', 'prevPos', 'vel', 'rot', 'prevRot', 'bank', 'pitch', 'angVel',
]);
function classifyVitalKey(key) {
  if (key.startsWith('.')) return 2 | VITAL_FOLD_LIVE;
  if (VITAL_POSE_KEYS.has(key)) return VITAL_POSE;
  if (LANTERN_WARD_VITAL_SET.has(key)) return 2 | VITAL_FOLD_LANTERN;
  if (VITAL_FOLD_ONLY.has(key)) {
    // Membership above vetted the exact key; the prefix only picks its family.
    if (key.startsWith('frontier')) return 2 | VITAL_FOLD_FRONTIER;
    if (key.startsWith('switchyard')) return 2 | VITAL_FOLD_SWITCHYARD;
    if (key.startsWith('data')) return 2 | VITAL_FOLD_DATA_SCAN;
    if (key === 'ruckusVisualPose') return 2 | VITAL_FOLD_RUCKUS;
    if (key === 'characterControls') return 2 | VITAL_FOLD_CHARACTER;
    if (key === 'phaseBlink') return 2 | VITAL_FOLD_PHASE_BLINK;
    if (key === 'orchardPodPublic') return 2 | VITAL_FOLD_ORCHARD_POD;
    if (key === 'ceresCradlePublic') return 2 | VITAL_FOLD_CERES_CRADLE;
    if (key === 'ceresWorkfleetPublic') return 2 | VITAL_FOLD_CERES_WORKFLEET;
    if (key.startsWith('heliosCutting')) return 2 | VITAL_FOLD_HELIOS;
    if (key.startsWith('ninthMouthLight')) return 2 | VITAL_FOLD_NINTH;
    if (key.startsWith('machineVisual')) return 2 | VITAL_FOLD_MACHINE_VISUAL;
    if (key.startsWith('ecologyVisual')) return 2 | VITAL_FOLD_ECOLOGY_VISUAL;
    // Unreachable today; arming every family keeps a future fold-only key
    // on the old run-all-guards semantics instead of silently never folding.
    return 2 | VITAL_FOLD_ALL;
  }
  if (key === 'vx' || key === 'vz') return 1 | VITAL_FOLD_VELOCITY;
  if (key === 'machineRepairing' || key === 'machineWorking') return 1 | VITAL_FOLD_MACHINE;
  if (key === 'swarmSpecialistFrame') return 1 | VITAL_FOLD_SWARM_SPECIALIST;
  if (key === 'swarmRideTell') return 1 | VITAL_FOLD_SWARM_RIDER;
  for (let i = 0; i < VITAL_FOLD_PREFIXES.length; i++) {
    if (key.startsWith(VITAL_FOLD_PREFIXES[i][0])) return 1 | VITAL_FOLD_PREFIXES[i][1];
  }
  return 0;
}

export function applyEntityVitals(readModel, vitals, state = null, worldGeneration = null, notePoseChanged = null) {
  if (!Array.isArray(vitals) || !vitals.length) return;
  for (const entry of vitals) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const id = entry[0];
    const fields = entry[1];
    if (!Number.isSafeInteger(id) || !fields || typeof fields !== 'object') continue;
    const row = readModel.entities.get(id);
    if (!row) continue;
    if (!seekerVitalsMatch(row, fields)) continue;
    if (!creatureVisualVitalsMatch(row, fields)) continue;
    applyVitalFields(row, fields, state, worldGeneration, notePoseChanged);
  }
}

// Spawns and later deltas use the same key dispatch, including the per-life
// presentation fields that must never be left as properties on the row.
function applyVitalFields(row, fields, state, worldGeneration, notePoseChanged, life = row.occupantGeneration) {
  // One key pass: plain scalars (hull, shield, pose...) assign directly; the
  // cached kind of each present key ORs its fold family into foldMask, so
  // the fold chain below runs only the families this patch carries.
  // Nemesis decode compares against the row's previous JSON, so it runs before assignment.
  if (fields.nemesisLivingHullJson !== undefined) foldNemesisHullVitals(row, fields);
  let foldMask = 0;
  let poseChanged = false;
  for (const key in fields) {
    let kind = VITAL_KEY_KIND.get(key);
    if (kind === undefined) {
      kind = classifyVitalKey(key);
      VITAL_KEY_KIND.set(key, kind);
    }
    if ((kind & 3) !== 0) {
      foldMask |= kind & VITAL_FOLD_ALL;
      if ((kind & 3) === 2) continue;
    }
    const v = fields[key];
    if (notePoseChanged && !poseChanged && (kind & VITAL_POSE) && !Object.is(row[key], v)) {
      poseChanged = true;
    }
    if (v === undefined) delete row[key];
    else row[key] = v;
  }
  if (!foldMask) {
    if (poseChanged) notePoseChanged(row);
    return;
  }
  if (foldMask & VITAL_FOLD_LIVE) {
    for (const key in fields) if (key.startsWith('.')) foldLiveData(row, key, fields[key]);
  }
  if (foldMask & VITAL_FOLD_BOOST) foldBoostVitals(row, fields);
  if (foldMask & VITAL_FOLD_FRONTIER) foldFrontierVitals(row, fields, life);
  if (foldMask & VITAL_FOLD_SWITCHYARD && fields.switchyardLife === life
      && row.data?.payloadType === 'switchyard_freight' && typeof row.data.switchyardCarId === 'string') {
    if (fields.switchyardDerailed === null) delete row.data.switchyardDerailed;
    else if (typeof fields.switchyardDerailed === 'boolean') row.data.switchyardDerailed = fields.switchyardDerailed;
  }
  if (foldMask & VITAL_FOLD_MACHINE) foldMachineVitals(row, fields);
  if (foldMask & VITAL_FOLD_MACHINE_VISUAL) foldMachineVisualVitals(row, fields);
  if (foldMask & VITAL_FOLD_MINE) foldMineVitals(row, fields);
  if (foldMask & VITAL_FOLD_SWARM_SPECIALIST) foldSwarmSpecialistPresentation(row, fields);
  if (foldMask & VITAL_FOLD_SWARM_RIDER) foldRiderTell(row, fields, life);
  if (foldMask & VITAL_FOLD_DATA_SCAN) foldScanLabel(row, fields);
  if (foldMask & VITAL_FOLD_RUCKUS) foldRuckusVisualPose(row, fields, life);
  if (foldMask & VITAL_FOLD_CHARACTER) applyCharacterControls(row, fields.characterControls, life);
  if (foldMask & VITAL_FOLD_PHASE_BLINK) foldPhaseBlink(row, fields);
  if (foldMask & VITAL_FOLD_ECOLOGY) foldEcologyVitals(row, fields);
  if (foldMask & VITAL_FOLD_ECOLOGY_VISUAL) foldFaunaVisualVitals(row, fields);
  if (foldMask & VITAL_FOLD_CM) foldCountermeasureVitals(row, fields);
  if (foldMask & VITAL_FOLD_AI) foldAiState(row, fields);
  if (foldMask & VITAL_FOLD_SEEKER) foldSeekerVitals(row, fields, life);
  if (foldMask & VITAL_FOLD_PALLAS) foldPallasSeamVitals(row, fields);
  if (foldMask & VITAL_FOLD_HELIOS) foldHeliosCuttingVitals(row, fields, life);
  if (foldMask & VITAL_FOLD_LANTERN) foldLanternWardVitals(row, fields, life);
  if (foldMask & VITAL_FOLD_NINTH) foldNinthMouthLightVitals(row, fields, life);
  if (foldMask & VITAL_FOLD_ORCHARD_POD) foldOrchardPodVitals(row, fields);
  if ((foldMask & VITAL_FOLD_CERES_CRADLE) && state && Object.hasOwn(fields, 'ceresCradlePublic')) {
    const update = fields.ceresCradlePublic;
    if (update && Object.hasOwn(update, 'layout') && row.data) {
      row.data.ceresWorkfleetCradleLayout = update.layout;
      if (row.data.itinerary?.ceresWorkfleet) row.data.itinerary.ceresWorkfleet.cradleLayout = update.itineraryLayout;
    }
    bindCeresCradlePublicLayout(row, state, update?.receipt ?? null, worldGeneration);
  }
  if ((foldMask & VITAL_FOLD_CERES_WORKFLEET) && state && fields.ceresWorkfleetPublic && Object.hasOwn(fields.ceresWorkfleetPublic, 'playerOwned') && row.data) {
    const update = fields.ceresWorkfleetPublic;
    row.playerOwned = update.playerOwned === true;
    row.data.playerOwned = update.dataPlayerOwned === true;
    row.data.controlLease = update.controlled === true;
    row.data.disabled = update.disabled === true;
  }
  // Vitals ship velocity as flat vx/vz while presentation readers (HUD speed
  // tape, playable checks) consume the nested `vel` vector the live entity
  // carries — refold so both views stay coherent.
  if ((foldMask & VITAL_FOLD_VELOCITY) && (fields.vx !== undefined || fields.vz !== undefined)) {
    if (notePoseChanged && !poseChanged) {
      poseChanged = !row.vel || typeof row.vel !== 'object'
        || (fields.vx !== undefined && !Object.is(row.vel.x, fields.vx))
        || (fields.vz !== undefined && !Object.is(row.vel.z, fields.vz));
    }
    if (!row.vel || typeof row.vel !== 'object') row.vel = { x: 0, y: 0, z: 0 };
    if (fields.vx !== undefined) row.vel.x = fields.vx;
    if (fields.vz !== undefined) row.vel.z = fields.vz;
  }
  if (poseChanged) notePoseChanged(row);
}

function foldFrontierVitals(row, fields, life) {
  if (fields.frontierLife !== life) return;
  const data = row.data;
  if (data?.homesteadFrame === true && typeof fields.frontierRaised === 'boolean') {
    data.homestead = fields.frontierRaised;
  } else if (typeof data?.homesteadModule === 'string' && typeof fields.frontierSnapped === 'boolean') {
    data.snapped = fields.frontierSnapped;
    const { frontierDx: dx, frontierDz: dz } = fields;
    data.slotOffset = Number.isFinite(dx) && Number.isFinite(dz) ? { dx, dz } : null;
  }
}

// Reconstitute only the canonical public body and three bounded pod facts. This is
// presentation data: no native lease, motor, body handle, or simulation writer crosses.
function foldOrchardPodVitals(row, fields) {
  if (typeof fields.orchardPodPublic !== 'string' || fields.orchardPodPublic.length > 256
    || !isOrchardPod(row)) return;
  let value;
  try { value = JSON.parse(fields.orchardPodPublic); } catch { return; }
  if (!Array.isArray(value) || value.length !== 6) return;
  const [life, lotId, dynamic, revision, tetherable, amount] = value;
  if (!Number.isSafeInteger(life) || life < 1 || life !== row.occupantGeneration
    || lotId !== row.data.worldRecordId || typeof dynamic !== 'boolean'
    || !Number.isSafeInteger(revision) || revision < 1 || revision < row.physicsBody.revision
    || (revision === row.physicsBody.revision && dynamic !== row.physicsBody.dynamic)
    || typeof tetherable !== 'boolean' || tetherable !== dynamic
    || !Number.isSafeInteger(amount) || amount < 1 || amount > ANVIL_ORCHARD.unitsPerPod) return;
  if (revision !== row.physicsBody.revision || dynamic !== row.physicsBody.dynamic) {
    row.physicsBody = orchardPodBodySpec({ dynamic, revision });
  }
  row.data.masslineTetherable = tetherable;
  row.data.amount = amount;
}

// Current-tick workfleet samples bind only after the caller applies the same
// packet's domains, entity vitals and simulation clock.
export function applyCeresWorkfleetActuation(readModel, vitals, state, worldGeneration) {
  if (!state || !Array.isArray(vitals)) return;
  for (const entry of vitals) {
    if (!Array.isArray(entry) || !entry[1] || !Object.hasOwn(entry[1], 'ceresWorkfleetPublic')) continue;
    const entity = readModel.entities.get(entry[0]);
    if (entity) bindCeresWorkfleetPublicActuation(entity, state, entry[1].ceresWorkfleetPublic?.receipt ?? null, worldGeneration);
  }
}

// Journal DESTROY == state.entities.delete (fired at removal, inside the same
// tick sweep, before the collect probe). Delete keeps `entities.has` parity with
// the live far-row check (`state.entities.has(rec.id)`).
export function applyDestroyIds(readModel, ids, state = null) {
  for (const id of ids || []) {
    if (!Number.isSafeInteger(id)) continue;
    const row = readModel.entities.get(id);
    if (row) {
      if (state && row.data?.ceresWorkfleetRole === 'cradle') bindCeresCradlePublicLayout(row, state, null, null);
      bindCeresWorkfleetPublicActuation(row, state, null, null);
      row.alive = false;
    }
    if (readModel.entities.delete(id)) readModel.rosterVersion++;
  }
}

export function applyAuxUpserts(readModel, upserts) {
  if (!Array.isArray(upserts) || !upserts.length) return;
  for (const u of upserts) {
    if (!u || !Number.isSafeInteger(u.id)) continue;
    const cell = asteroidCellKey(finite(u.x), finite(u.z));
    const prev = readModel.aux.get(u.id);
    if (prev && prev.cell !== cell) {
      const bucket = readModel.auxCells.get(prev.cell);
      if (bucket) {
        bucket.delete(u.id);
        if (bucket.size === 0) readModel.auxCells.delete(prev.cell);
      }
    }
    const row = {
      id: u.id,
      kind: u.kind,
      type: u.type,
      alive: u.alive !== false,
      pos: { x: finite(u.x), z: finite(u.z) },
      vel: { x: finite(u.vx), z: finite(u.vz) },
      rot: finite(u.rot),
      radius: finite(u.radius),
      lastExactT: Number.isFinite(u.lastExactT) ? u.lastExactT : null,
      liveEntityId: u.liveEntityId == null ? null : u.liveEntityId,
      _noMesh: u.noMesh === true,
      sectorId: u.sectorId || null,
      cell,
    };
    // A journaled dressing entity also has a stable renderer facade. Its ordinary
    // transform journal does not tick table rows; the bounded aux delta owns this pose.
    const facade = u.kind === 'dressing' && readModel.entities.get(u.id);
    if (facade?.dressingResident && facade.data?.passageArm && facade.sectorId === u.sectorId
        && facade.pos.x === u.x && facade.pos.z === u.z && Number.isFinite(u.rot)) facade.rot = u.rot;
    const pose = u.warmFreighterPose;
    if (facade?.data?.warmFreighterHostMarkerId && pose
        && [pose.height, pose.bank, pose.pitch, pose.localYaw].every(Number.isFinite)) {
      facade.pos.x = finite(u.x); facade.pos.z = finite(u.z); facade.rot = finite(u.rot);
      const dest = facade.data.warmFreighterVisualPose || (facade.data.warmFreighterVisualPose = {});
      dest.height = pose.height; dest.bank = pose.bank; dest.pitch = pose.pitch; dest.localYaw = pose.localYaw;
    }
    if (!prev) {
      let bucket = readModel.auxCells.get(cell);
      if (!bucket) {
        bucket = new Set();
        readModel.auxCells.set(cell, bucket);
      }
      bucket.add(u.id);
    } else if (prev.cell !== cell) {
      let bucket = readModel.auxCells.get(cell);
      if (!bucket) {
        bucket = new Set();
        readModel.auxCells.set(cell, bucket);
      }
      bucket.add(u.id);
    }
    readModel.aux.set(u.id, row);
    readModel.auxVersion++;
  }
}

export function applyAuxRemovals(readModel, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (const id of ids) {
    const prev = readModel.aux.get(id);
    if (!prev) continue;
    const facade = prev.kind === 'dressing' && readModel.entities.get(id);
    if (facade?.data?.warmFreighterHostMarkerId) {
      facade.alive = false;
      if (readModel.entities.delete(id)) readModel.rosterVersion++;
    }
    const bucket = readModel.auxCells.get(prev.cell);
    if (bucket) {
      bucket.delete(id);
      if (bucket.size === 0) readModel.auxCells.delete(prev.cell);
    }
    readModel.aux.delete(id);
    readModel.auxVersion++;
  }
}


// ---------------------------------------------------------------------------
// S1 Phase-B stage 4 — domain mirrors (read model v2).
//
// The render+UI lane reads sim-owned state keys beyond the journal-covered
// presentation set. After the flip those reads must hit main-side facades, so
// the worker ships canonical snapshots of every mirrored key whenever its
// canonical signature changes. Facades are mutated in place on the main side —
// consumers hold references across ticks, identity is the contract.
//
// Mirrored key set (stage-4 census; UI+render reads merged). Top-level state
// keys plus the non-aux world.* subkeys. NOT mirrored, deliberately:
//   entities/entityList/entityIndex (v1 read model), world.asteroidField /
//   farActors / dressing (aux channel), settings (command envelopes),
//   render/ui/meshes/camera/perfRuntime/assets/pools/diagnostics/stats/slots
//   (render-local — they move WITH the render lane), bus (event bridge),
//   rng (worker-only — a main-side draw would fork the stream), timeScale /
//   flight / scenario / traffic / claims / crafting / careers /
//   conflicts / aiEncounter / interventions (outside the census set).
// ---------------------------------------------------------------------------

// Stage-6 narrowed census (item C): mirror only what the render/UI lane
// provably reads. Whole roots carry dynamic consumers (player.cargo, economy.*,
// missions.active, factions[id].rep, combat.attachments, bare `state.onboarding`
// object reads, meta.seed/playtimeS, run.kind/ruleset, input.* live controls,
// fuel.current/max, aceMemory[id], cursor on the asteroid screen, sandbox,
// mode/simTime/tick/playerId/ruleset scalars). Dotted keys mirror just the
// consumed subtree — resolveDomainValue walks every segment.
//
// Dropped vs the stage-4 set: world.sectorId and world.currentSector (dead
// keys — neither ever exists on gameState), and the untouched halves of the
// narrowed roots (sectorSim.* minus .field, npcJobs.* minus .byId,
// factionPresence.* minus .boarding, automation internals, drill internals,
// save internals, world.records internals besides .byId).
export const DOMAIN_MIRROR_KEYS = Object.freeze([
  // whole-root mirrors
  'mode', 'simTime', 'tick', 'playerId', 'ruleset',
  'player', 'missions', 'nav', 'economy', 'story', 'factions', 'combat',
  'input', 'fuel', 'aceMemory', 'sandbox', 'onboarding', 'meta', 'run',
  'cursor',
  'spawnBudget.used', 'spawnBudget.max',
  // Bounded live pod facts only: the leaf projector excludes other planet authority.
  'planet.ships', 'planet.orchardForecast',
  'ilexGreenhousePublic',
  'spectrumPublic',
  'survivalDraftPublic', 'survivalResultsPublic', 'careers',
  // Current score-backed fights feed the main-side warning and boss readouts.
  'capitalBossEncounters',
  'swarm',
  'physicsVenueSession', 'world.wreckCourtRulings',
  // Home/worksite labels and offers join native bodies through the ordinary entity journal.
  'salvageTender', 'salvageTenderOffer', 'salvageOutfits', 'rigWorkshop',
  'counterweightCircuitOffer', 'counterweightCircuitView', 'counterweightCircuitGhost',
  'breakwaterSpurOffer', 'breakwaterSpurView',
  'cinderglassJobView', 'cinderglassJobToken', 'cinderglassJobPresentationReady',
  // PORT-PRO-FIVE: SWITCHBACK's active raid/train mirror reaches the presenting thread.
  'convoyRaid',
  // TOWJAW's bounded fight view carries the live warning geometry and captions to
  // the main-thread overlay when the sim runs in its worker lane.
  'towjawView',
  // BLACKBOX RUNS: the worker computes the bounded HUD projection; the main-thread
  // facade returns it from derelictExpedition.presentation() without re-deriving it.
  'derelictExpeditionView',
  // GLASSWAKE: the bounded storm view (fronts, pockets, custody, cues) drives the
  // renderer's four pooled drawables on the presenting lane.
  'stormChaseView',
  // KINETIC CATALYSTS: the bounded public view (armed relays, capture orbits, echo
  // charges, links) drives the renderer's swept-surface batch on the presenting lane.
  'kineticCatalystsPublic',
  // Direction and three gate counts. No crew, bodies, record or clock.
  'passageLampView',
  'replay.latestPoseSample', 'mercyServicePublic', 'wreckCourtPublic',
  // leaf-path mirrors (root stays on the facade; only the subtree ships)
  'flightRuntime.angularIntent',
  // Boomerang Run's phase/readiness is authored in the worker; the Crucible HUD
  // consumes this small plain-data projection without mirroring flightRuntime.
  'heroManeuverReadModel',
  'lossLedger.impound',
  'sectorSim.field', 'npcJobs.byId', 'npcJobs.revision', 'factionPresence.boarding',
  'automation.meta', 'automation.traders', 'automation.fleet', 'automation.outposts',
  // The site map, machinery HUD and cargo transfer UI read these authoritative
  // records; presentation-owned siblings remain local to the main realm.
  'sites.byId', 'sites.order', 'sites.worldById', 'sites.worldOrder', 'sites.anvilOrchard', 'automation.drones',
  'drill',
  'save.currentSlot',
  // Stage-E facade coverage: the claims facade's read view needs the whole root
  // (galaxyMap reads state.claims.stationGrowth directly, not just bodies), and
  // the industry screen reads state.crafting.queues.
  'claims', 'crafting',
  'world.currentSectorId', 'world.sectors', 'world.discovery',
  'world.frameOrigin', 'world.frameOriginSeq', 'world.frontierRumors',
  'world.scanPings', 'world.activeSector', 'world.records.byId',
  'world.vestaOreCache', 'world.pallasHiddenCache',
  'world.counterweightCircuit.discovered',
  // Filed local evidence and original-recorder custody feed the existing Ceres host.
  // The presentation projection excludes live body poses and the owner's other internals.
  'world.lastShift',
  // Bounded paired-passage receipt for main-side Pallas Hail, not the traffic owner graph.
  'traffic.pallasWorkLoop',
  // The existing survey ledger caps this sector at24 plain records; no global history mirror.
  'npcJobs.surveyMarks.sector_pallas_drift',
  // Fold-authored ui.* fields the worker owns but main still reads: docked gates
  // presentationFreeze/uiStage/doDock re-entry, and the soak probe reads the
  // facade's ui.docked. Without these mirrors the fold write never reaches main.
  'ui.docked', 'ui.dockedStationId', 'ui.objectSelection',
  // Sim-authored the same way: acceptMission tracks state.ui.trackedMissionId
  // and the HUD tracker, galaxy map and comms read it on the facade.
  'ui.trackedMissionId',
  // acceptMission also pushes missions.active — facade readers (Mission Log,
  // HUD tracked panel, contracts Accepted section) need it inside the accept
  // beat, not the whole-root missions leaf's next cold-leaf window.
  'missions.active', 'missions.completed', 'missions.failed',
  // machineGate/machine-route standing for the main-side computeRoute facade
  // (routePlanner reads machineAccess + machineProtocol only).
  'world.alienEcology',
  // Native store status settles Continue and is read synchronously by save event listeners.
  // Keep the sector epoch after event replay's temporary emit-time shim ends.
  // Appending preserves existing domain slots and their staggered cadences.
  'world.enterSerial',
  // The simulation owns Line acquisition; the main HUD needs its current bounded preview.
  'masslineAcquisition',
  'massline2', 'fields', 'gyreSnare', 'travelLanes',
  // Station contacts read the bounded incident book, never the wreck/sector graph.
  // Append new roots so existing domain slots keep their deterministic cadence.
  'aftermathWrecks.causes',
  // Line class and live strain are simulation-owned; the HUD and recovery appraisal need them.
  'lineProgression',
  // Small player-facing facts; preserve the other planet and factionPresence subtrees.
  'planet.active', 'planet.siteId', 'planet.player',
  'factionPresence.servicesByStation', 'economyContracts.massScale.slips',
  'stationServices', 'planet.center',
  // The case board is authored by the simulation and shared by station and Codex readers.
  'shipLedger.board',
  'dockingPresentation',
  // Hail and the Ward's contact readers need a bounded account of the actual work history.
  'npcJobs.lanternWard',
  // The winching prompt deck reads the published offer and the finite lift's phase.
  'npcJobs.ceresWorkfleet.phase',
  'ceresWinchingOffer',
  'ceresNinthMouthOffer',
  // Fixed eight-original receipt/conversation record for the station and chart. No live poses.
  'npcJobs.ceresNinthMouth',
  // Held drift-bomb preview and the power rail share the selected loaded rack and its timers.
  // The worker retains stock, fitting authority, and active ordnance ownership.
  'bombs.selectedId', 'bombs.bombChosen', 'bombs.rack.cells', 'bombs.cooldownUntil', 'bombs.cooldowns',
  // The belt-wide record (raid pressure and the last raid, doctrines unlocked, charters held,
  // belt weather). Without it the belt view read a fresh blank one every frame: raids always
  // at zero, a bought doctrine shown as never bought. Appended so existing slots keep their cadence.
  'sites.empire',
  // The station desk needs the current fine and work progress, not the incident ledger.
  'lawSecurity.fineOffer', 'lawSecurity.customsWeir',
  // Who runs the berth you are docked at, and the fences' ledger behind the bar's fence.
  'factionPresence.desk',
  'encounterDirector.stats.fences',
  // Which bodies are still the pilot's throw: the tail behind them and the size of their hits.
  'thrownCarryBodies',
  // The spool and transit drive the travel sky, controls and interdiction bearing in worker flight.
  'jump',
  // Only live weapon pictures and the pilot's current lock timing, never pool internals.
  'emergent', 'massSeed', 'hullBurst',
  // The pilot's heat in Vesta's corona, for the band pill.
  'world.stageKillers.corona',
  // How worked each belt is: the bar sells no rumour of a seam the pilot has already dug, and the
  // ending desk counts worked fields.
  'fieldDepletion.fields',
  // The rich seam on a rock: the target panel names its bonus and the miner's hail offers help with it.
  'fieldDepletion.opportunities',
]);

export const DOMAIN_COLD_BYTES = 4 * 1024;
export const DOMAIN_COLD_TICKS = 60;

// worker realm; the facade probe/checker consumes it in the main realm. Both
// realms must install the SAME profile before the first diff pass or the probe
// path sets diverge — the runner ships it on the init directive so the two
// realms can't drift. The station profile keeps the stage-6 shape and adds
// only the bounded live-market projection.
//   expandPaths: [{segs, depth}] — prefix expansion overrides (was the frozen
//     DOMAIN_EXPAND_PATHS knob; a matching prefix raises expand depth).
//   leafViews: [{segs, leafSegs, drop, project, deferFirstSign, firstSignTicks,
//     minCadenceTicks}] — leaf projections: at a leaf path of length leafSegs
//     matching prefix segs, sign/ship the projected leaf; `drop` removes named
//     keys from one object and `project` selects a named bounded projection.
//   combatTraceProjection: when true, replace combat.trace with the bounded
//     player-impact receipt used by the pause screen; false retains the full
//     trace for diagnostics.
//     deferFirstSign spreads
//     first-signs onto a slot schedule (firstSignTicks ticks — defaults to the
//     root cadence, DOMAIN_COLD_TICKS flattens a mass-mint hardest).
//     minCadenceTicks is an explicit lower bound between ordinary re-signs;
//     it does not delay the first mint or structural deletion.
//   staggerCold: defaults true; explicit false restores the aligned
//     DOMAIN_COLD_OFFSET burst for historical diagnostic comparisons.
let domainConfigRevision = 0;
const activeDomainConfig = {
  expandPaths: [], leafViews: [], staggerCold: true, combatTraceProjection: false,
};

export function createDomainMirroringProfile(name = 'station') {
  const profile = String(name || 'station');
  if (profile === 'station') return {
    // Keep the production station-level shape (economy.markets.<station> is
    // still one leaf) while removing only the per-listing chart cache. The
    // worker's authoritative market/history objects are never changed.
    leafViews: [{
      segs: ['economy', 'markets'], leafSegs: 3,
      project: 'marketLive', minCadenceTicks: DOMAIN_COLD_TICKS,
    }],
    staggerCold: true,
    combatTraceProjection: true,
  };
  if (profile !== 'commodity' && profile !== 'commodity-nohist') {
    throw new RangeError(`unknown domain mirror profile: ${profile}`);
  }
  return {
    expandPaths: [
      { segs: ['economy', 'markets'], depth: 3 },
      { segs: ['economy', 'cycles'], depth: 3 },
    ],
    leafViews: [
      {
        segs: ['economy', 'markets'], leafSegs: 4,
        drop: profile === 'commodity-nohist' ? ['history'] : [],
        deferFirstSign: true, firstSignTicks: 60,
      },
      {
        segs: ['economy', 'cycles'], leafSegs: 4,
        drop: [], deferFirstSign: true, firstSignTicks: 60,
      },
    ],
    staggerCold: true,
    combatTraceProjection: true,
  };
}

export function configureDomainMirroring(config = {}) {
  domainConfigRevision++;
  activeDomainConfig.expandPaths = Array.isArray(config.expandPaths) ? config.expandPaths : [];
  activeDomainConfig.leafViews = Array.isArray(config.leafViews) ? config.leafViews : [];
  activeDomainConfig.staggerCold = config.staggerCold !== false;
  activeDomainConfig.combatTraceProjection = config.combatTraceProjection === true;
}

// One dispatch for expansion, signatures and spawn copies. Most objects are
// plain records, so they never traverse every built-in prototype chain.
// Custom classes still serialize as their own enumerable fields.
function domainContainerKind(value) {
  if (Array.isArray(value)) return 'array';
  if (ArrayBuffer.isView(value)) return 'view';
  const proto = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) return 'record';
  if (value instanceof Map) return 'map';
  if (value instanceof Set) return 'set';
  if (value instanceof Date) return 'date';
  if (value instanceof RegExp) return 'regexp';
  return value instanceof ArrayBuffer ? 'buffer' : 'record';
}

function isCanonicalObject(v) {
  return v !== null && typeof v === 'object' && domainContainerKind(v) === 'record';
}


// --- canonical clone --------------------------------------------------------
//
// Transport-safe deep copy with the same traversal as the signature: functions
// and other opaque leaves become `undefined`, class instances become plain
// objects of their own enumerable fields, cycles/shared refs are preserved as
// shared references (structured clone carries the graph verbatim).

function cloneDomainValue(value, seen) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'number' || t === 'string' || t === 'boolean' || t === 'bigint') {
    return value;
  }
  if (t !== 'object') return undefined;
  let out = seen.get(value);
  if (out !== undefined) return out;
  const kind = domainContainerKind(value);
  if (kind === 'record') return cloneRecordFields(value, seen);
  if (kind === 'array') {
    out = new Array(value.length);
    seen.set(value, out);
    for (let i = 0; i < value.length; i++) {
      out[i] = cloneDomainValue(value[i], seen);
    }
    return out;
  }
  if (kind === 'map') {
    out = new Map();
    seen.set(value, out);
    for (const [k, v] of value) {
      out.set(cloneDomainValue(k, seen), cloneDomainValue(v, seen));
    }
    return out;
  }
  if (kind === 'set') {
    out = new Set();
    seen.set(value, out);
    for (const item of value) out.add(cloneDomainValue(item, seen));
    return out;
  }
  if (kind === 'date') {
    out = new Date(value.getTime());
    seen.set(value, out);
    return out;
  }
  if (kind === 'regexp') {
    out = new RegExp(value.source, value.flags);
    seen.set(value, out);
    return out;
  }
  if (kind === 'view') {
    out = value instanceof DataView
      ? new DataView(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))
      : value.slice();
    seen.set(value, out);
    return out;
  }
  out = value.slice(0); // ArrayBuffer
  seen.set(value, out);
  return out;
}

function cloneRecordFields(value, seen) {
  const out = {};
  seen.set(value, out);
  for (const k of Object.keys(value)) {
    let field;
    try {
      field = value[k];
    } catch (_) {
      field = undefined;
    }
    out[k] = cloneDomainValue(field, seen);
  }
  return out;
}

// Canonical transport clone. `scratch` is a caller-retained object holding
// {seen}; the returned graph is structured-clone safe (no functions, no live
// class instances — everything below is plain data).
export function canonicalClone(value, scratch) {
  const ctx = scratch || {};
  const seen = ctx.seen || (ctx.seen = new Map());
  seen.clear();
  return cloneDomainValue(value, seen);
}

// --- mutate-in-place merge --------------------------------------------------
//
// Deep-assign a shipped canonical value into the stored facade. Same-kind
// containers are edited in place so facade identity survives across updates;
// anything else (primitive, kind change, first ship) replaces.
//
// `touched` tracks facade objects already mutated by THIS update application:
// when the same facade node is reached a second time (facade graph has sharing
// the shipped graph does not — or vice versa), merging again would alias the
// second path onto the first. The second visit replaces instead, which can
// break sharing but never corrupts content (content-based signatures make
// sharing topology invisible to the probe).

function isContainer(value) {
  return value !== null && typeof value === 'object';
}

// The rank and weapon readers use these immutable leaves as revision keys.
const PILOT_BUILD = Object.freeze({ __proto__: null, nodes: true, fitted: true });
const RUN_BUILD = Object.freeze({ __proto__: null, pilot: PILOT_BUILD, modifiers: true });
const PLAYER_BUILD = Object.freeze({ __proto__: null, pilot: PILOT_BUILD });

export function deepAssignInPlace(target, source, touched, build) {
  if (Object.is(target, source)) return target;
  if (!isContainer(target) || !isContainer(source)) return source;
  if (touched) {
    if (touched.has(target)) return source;
    touched.add(target);
  }
  if (build === true) return samePilotValue(target, source) ? target : source;
  if (Array.isArray(source)) {
    if (!Array.isArray(target)) return source;
    for (let i = 0; i < source.length; i++) {
      target[i] = deepAssignInPlace(target[i], source[i], touched);
    }
    target.length = source.length;
    return target;
  }
  if (source instanceof Map) {
    if (!(target instanceof Map)) return source;
    for (const k of target.keys()) {
      if (!source.has(k)) target.delete(k);
    }
    for (const [k, v] of source) {
      target.set(k, deepAssignInPlace(target.get(k), v, touched));
    }
    return target;
  }
  if (source instanceof Set) {
    if (!(target instanceof Set)) return source;
    target.clear();
    for (const item of source) target.add(item);
    return target;
  }
  if (source instanceof Date) {
    if (!(target instanceof Date)) return source;
    target.setTime(source.getTime());
    return target;
  }
  if (ArrayBuffer.isView(source) || source instanceof ArrayBuffer) {
    if (target.constructor === source.constructor
        && target.length === source.length
        && typeof target.set === 'function') {
      target.set(source);
      return target;
    }
    return source;
  }
  if (Array.isArray(target) || target instanceof Map || target instanceof Set
      || target instanceof Date || ArrayBuffer.isView(target)
      || target instanceof ArrayBuffer) {
    return source; // container kind changed — replacement is the only merge
  }
  for (const k in target) {
    if (Object.hasOwn(target, k) && !Object.hasOwn(source, k)) delete target[k];
  }
  for (const k in source) {
    if (Object.hasOwn(source, k)) {
      target[k] = deepAssignInPlace(target[k], source[k], touched, build && build[k]);
    }
  }
  return target;
}

// Only split a single dotted wire key. Expanded paths may contain literal
// dots in a station or contract ID. Cache only the fixed schema.
const dottedPaths = new Map();
for (const key of DOMAIN_MIRROR_KEYS) {
  if (key.includes('.')) dottedPaths.set(key, Object.freeze(key.split('.')));
}

export function domainPathSegments(segs) {
  const key = segs.length === 1 && segs[0];
  return typeof key === 'string' && key.includes('.') ? dottedPaths.get(key) ?? key.split('.') : segs;
}

// Both the staged Map and the live page own a root. Preserve it while
// merging nested fields. Only a whole-root replacement can change its kind.
export function mergeDomainRoot(value, segs, update, touched) {
  let build = segs[0] === 'run' ? RUN_BUILD : segs[0] === 'player' ? PLAYER_BUILD : undefined;
  if (segs.length === 1) return update.del ? undefined : deepAssignInPlace(value, update.v, touched, build);
  if (!isCanonicalObject(value)) {
    if (update.del) return value;
    value = {};
  }
  let node = value;
  for (let i = 1; i < segs.length - 1; i++) {
    const key = segs[i];
    let next = node[key];
    build = build && build[key];
    if (!isCanonicalObject(next)) {
      if (update.del) return value;
      node[key] = next = {};
    } else if (build === true) {
      // A finer-grained profile can publish an individual fitted rank.
      const rank = segs[i + 1];
      const present = Object.hasOwn(next, rank);
      if (update.del ? !present : present && samePilotValue(next[rank], update.v)) return value;
      node[key] = next = { ...next };
      build = undefined;
    }
    node = next;
  }
  const last = segs[segs.length - 1];
  if (update.del) {
    delete node[last];
  } else if (update.removed) {
    // Combat deltas preserve the identities of every surviving row.
    const rows = node[last] ??= {};
    for (const id of update.removed) delete rows[id];
    for (const id in update.v) {
      if (Object.hasOwn(update.v, id)) rows[id] = deepAssignInPlace(rows[id], update.v[id], touched);
    }
  } else {
    node[last] = deepAssignInPlace(node[last], update.v, touched, build && build[last]);
  }
  return value;
}

export function applyDomainPathUpdate(domains, u, touched, segs = u?.segs) {
  if (!Array.isArray(segs) || !segs.length) return;
  const root = segs[0];
  if (u.del && segs.length === 1) {
    domains.delete(root);
    return;
  }
  const value = domains.get(root);
  const merged = mergeDomainRoot(value, segs, u, touched);
  if (segs.length === 1 || merged !== value) domains.set(root, merged);
}

// Facade accessor — the post-flip stand-in for `state.<key>` /
// `state.world.<sub>` reads. Undefined before the first ship (or when the live
// value itself is opaque/undefined).
export function readModelDomain(readModel, key) {
  return readModel && readModel.domains ? readModel.domains.get(key) : undefined;
}

export {
  domainConfigRevision, activeDomainConfig, domainContainerKind, isCanonicalObject,
  cloneDomainValue,
};
