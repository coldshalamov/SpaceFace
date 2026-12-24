// Presented socket table (FND:FX-8).
//
// Once per presented frame, after the renderer has posed entity views, one table row is built
// for every live ship/drone. Emitters (plume, RCS, trails, engine-feel puffs, damage venting,
// engine wash, seeker tells, projectile trails) read that row instead of scanning ships and
// re-resolving sockets, profiles, drives or faction colours themselves.
//
// Rows belong to a single occupant and are recycled on retirement. Resolve
// socket poses on their first use, so a distant sleeping hull costs no queries.

import { indexedShipLikeScan, indexedShipLikeOrEntitiesScan } from '../../world/livingWorldViews.js';
import { getEngineProfileBase } from '../vfxProfiles.js';
import { isCeresWorkfleetPropulsion } from '../ceresWorkfleetVisuals.js';
import { TABLE_TRAIL_TIER } from '../tabletopPolicy.js';
import { resolvePropulsionProfile } from '../../core/flight/propulsionCatalog.js';
import { projectHullSocket } from '../instanceLayer/poseOffsets.js';
import {
  BODY_SOCKET_ROLES,
  LEGACY_RCS_SOCKET_KEY,
} from '../thruster/bodySockets.js';

const PLUME_SOCKET_CAPACITY = 4;
const COLD_DRIVE = Object.freeze({ drive: 0, throttle: 0, speed: 0, boost: 0, reverse: 0, retroOnly: false });
const RCS_ROLE_KEYS = Object.freeze([
  BODY_SOCKET_ROLES.RCS_BOW_PORT,
  BODY_SOCKET_ROLES.RCS_BOW_STARBOARD,
  BODY_SOCKET_ROLES.RCS_STERN_PORT,
  BODY_SOCKET_ROLES.RCS_STERN_STARBOARD,
  BODY_SOCKET_ROLES.RETRO_PORT,
  BODY_SOCKET_ROLES.RETRO_STARBOARD,
]);

function newPose(addAxes = true) {
  const pose = { present: false, x: 0, y: 0, z: 0 };
  if (addAxes) { pose.ax = 1; pose.ay = 0; pose.az = 0; }
  return pose;
}

function newPlumePose() {
  return { x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
}

const presentedRow = {
  get plume() {
    if (this.plumeFrame !== this.seen) {
      readPlumeSockets(this.host, this, this.entity);
      this.plumeFrame = this.seen;
    }
    return this._plume;
  },
  get wake() {
    if (this.wakeFrame !== this.seen) {
      readWakeSocket(this.host, this, this.entity);
      this.wakeFrame = this.seen;
    }
    return this._wake;
  },
  get rcs() {
    if (this.rcsFrame !== this.seen) {
      readRcsSockets(this.host, this, this.entity);
      this.rcsFrame = this.seen;
    }
    return this._rcs;
  },
};

function newRow(host) {
  const rcsPoses = {};
  for (let i = 0; i < RCS_ROLE_KEYS.length; i++) {
    const pose = newPose();
    pose.retroIris = undefined;
    rcsPoses[RCS_ROLE_KEYS[i]] = pose;
  }
  return {
    __proto__: presentedRow, host,
    id: null,
    life: 0,
    entity: null,
    alive: false,
    player: false,
    x: 0,
    z: 0,
    rot: 0,
    radius: 0,
    throttle: 0,
    driveValue: 0,
    trailTier: null,
    propulsionVisible: undefined,
    drive: null,
    driveScratch: {
      pull: { active: false, pullX: 0, pullZ: 0, strength: 0, source: 'none' },
      fightingPull: false, drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
      cruise: 0, reverse: 0, retroOnly: false, brake: 0, simTime: 0, hullFrac: 1,
      paceStretch: 1, trailScale: 1, dashFired: false,
    },
    look: null,
    profileId: 'engine_ion_small',
    engineHex: '#88AAFF',
    activity: false,
    trailWork: false,
    damaged: false,
    _plume: {
      count: 0,
      poses: Array.from({ length: PLUME_SOCKET_CAPACITY }, newPlumePose),
      view: [],
    },
    _wake: newPose(),
    _rcs: rcsPoses,
    damage: [],
    _localScratch: { x: 0, z: 0 },
    _rcsOrigin: [0, 0, 0],
    _rcsAxis: [1, 0, 0],
  };
}

export function createPresentedSockets() {
  const byId = new Map();
  const rows = [];
  const spare = [];
  const table = {
    frame: -1,
    memberEpoch: 0,
    rows,
    count: 0,
    byId, spare,
    anyThrusting: false,
    anyTrailWork: false,
    anyPlayerShip: false,
    damagedHulls: [],
    damageRows: [],
    damageCount: 0,
    builds: 0,
    rowFor(id) { return byId.get(id) || null; },
    clear() {
      rows.length = 0;
      table.count = 0;
      table.anyThrusting = false;
      table.anyTrailWork = false;
      table.anyPlayerShip = false;
      table.damagedHulls.length = 0;
      table.damageRows.length = 0;
      table.damageCount = 0;
      for (const row of byId.values()) {
        row.alive = false;
        row.look = null;
      }
      byId.clear();
      table.memberEpoch++;
    },
  };
  return table;
}

function localXZ(host, x, z, out) {
  if (typeof host._toLocalXZ === 'function') return host._toLocalXZ(x, z, out);
  out.x = Number.isFinite(x) ? x : 0;
  out.z = Number.isFinite(z) ? z : 0;
  return out;
}

function resolveLook(host, entity, life, state, row) {
  const userData = host._entityMeshMeta?.(entity.id);
  const defId = entity && entity.data && typeof entity.data.defId === 'string' ? entity.data.defId : null;
  const assetState = userData && userData.authoredAssetState != null ? userData.authoredAssetState : null;
  const compositionId = userData && userData.authoredCompositionId != null ? userData.authoredCompositionId : null;
  let look = row.look;
  if (look && (look.life !== life || look.entity !== entity
    || look.team !== entity.team || look.faction !== entity.factionId || look.defId !== defId || look.assetState !== assetState || look.compositionId !== compositionId)) {
    look = null;
  }
  if (!look) {
    const profileId = lookupProfileId(host, entity);
    const factionRgb = { r: 0.533, g: 0.667, b: 1.0, warmth: 0 };
    if (typeof host._factionThrusterRgbInto === 'function') {
      host._factionThrusterRgbInto(entity, factionRgb);
    }
    const engineHex = typeof host._engineColor === 'function'
      ? host._engineColor(entity)
      : (typeof host._factionEngineColor === 'function' ? host._factionEngineColor(entity) : '#88AAFF');
    look = {
      entity,
      life,
      defId, team: entity.team, faction: entity.factionId,
      assetState,
      compositionId,
      profileId,
      profile: getEngineProfileBase(profileId),
      propulsion: resolvePropulsionProfile(entity, state),
      factionRgb,
      engineHex,
    };
  }
  row.look = look;
  row.profileId = look.profileId;
  row.engineHex = look.engineHex;
  return look;
}

function lookupProfileId(host, entity) {
  if (typeof host._engineProfileIdFor === 'function') return host._engineProfileIdFor(entity);
  return 'engine_ion_small';
}

function readPlumeSockets(host, row, entity) {
  let source = entity;
  if (row.player && typeof host._representativeForRow === 'function') {
    source = host._representativeForRow(entity) || entity;
  }
  const viaBodyQuery = row.player ? !(source && source.view && source.view.root) : true;
  const queried = viaBodyQuery && typeof host._queryBodySockets === 'function'
    ? host._queryBodySockets(source, BODY_SOCKET_ROLES.PLUME) : null;
  const authored = queried || (typeof host._trailSocketObjects === 'function'
    ? host._trailSocketObjects(source) : []);
  const view = queried ? null : (source && source.view);
  const count = Math.min(PLUME_SOCKET_CAPACITY, Math.max(1, authored ? authored.length : 0));
  row._plume.count = count;
  const viewList = row._plume.view;
  viewList.length = count;
  const local = row._localScratch;
  for (let i = 0; i < count; i++) {
    const out = row._plume.poses[i];
    viewList[i] = out;
    let pose = null;
    if (authored && authored[i] && typeof host._trailSocketPoseFromObject === 'function') {
      pose = host._trailSocketPoseFromObject(authored[i], view);
    } else if (i === 0) {
      pose = typeof host._trailSocketWorldPose === 'function'
        ? host._trailSocketWorldPose(source, viaBodyQuery)
        : null;
    }
    if (pose) {
      host._swingToBurn?.(entity, pose);
      localXZ(host, pose.x, pose.z, local);
      out.x = local.x;
      out.y = pose.y;
      out.z = local.z;
      // Shader extends along -axis. Authored socket forward is exhaust direction.
      out.ax = -pose.forwardX;
      out.ay = -pose.forwardY;
      out.az = -pose.forwardZ;
    } else {
      projectHullSocket(out, 1, 0, source.rot || 0, source.presentation?.tumble || source);
      const back = (source.radius || 4) * 0.85;
      const gx = (source.pos?.x || 0) - out.x * back;
      const gz = (source.pos?.z || 0) - out.z * back;
      localXZ(host, gx, gz, local);
      out.ax = out.x;
      out.ay = out.y;
      out.az = out.z;
      out.x = local.x;
      out.y = -out.ay * back;
      out.z = local.z;
    }
  }
  return count;
}

function readWakeSocket(host, row, entity) {
  const wake = row._wake;
  const pose = typeof host._wakeTrailSocketWorldPose === 'function'
    ? host._wakeTrailSocketWorldPose(entity) : null;
  if (!pose) {
    wake.present = false;
    return;
  }
  host._swingToBurn?.(entity, pose);
  wake.present = true;
  wake.x = pose.x;
  wake.y = pose.y;
  wake.z = pose.z;
  wake.forwardX = pose.forwardX;
  wake.forwardY = pose.forwardY;
  wake.forwardZ = pose.forwardZ;
  wake.angle = pose.angle;
}

function readRcsSockets(host, row, entity) {
  let legacyCache = null;
  let legacyRead = false;
  const origin = row._rcsOrigin;
  const axis = row._rcsAxis;
  for (let i = 0; i < RCS_ROLE_KEYS.length; i++) {
    const role = RCS_ROLE_KEYS[i];
    const pose = row._rcs[role];
    // An empty reply is authoritative. Only an unavailable query can
    // fall back to a mesh (instanced hulls need not own one).
    const list = host._queryBodySockets?.(entity, role);
    let socket = list?.[0] ?? null;
    if (list == null) {
      if (!legacyRead) {
        legacyRead = true;
        legacyCache = typeof host._rcsSocketObjects === 'function' ? host._rcsSocketObjects(entity) : null;
      }
      const key = LEGACY_RCS_SOCKET_KEY[role];
      socket = (key && legacyCache && legacyCache[key]) || null;
    }
    pose.present = false;
    if (!socket) continue;
    const view = socket.isBodySocketPose === true ? null : (entity && entity.view);
    if (role === 'retro-port' || role === 'retro-starboard') {
      if (typeof host._writeRetroSocketPose !== 'function') continue;
      pose.present = !!host._writeRetroSocketPose(socket, pose, view);
    } else {
      if (typeof host._writeRcsSocketPose !== 'function') continue;
      if (host._writeRcsSocketPose(socket, origin, axis, view)) {
        pose.present = true;
        pose.x = origin[0]; pose.y = origin[1]; pose.z = origin[2];
        pose.ax = axis[0]; pose.ay = axis[1]; pose.az = axis[2];
      }
    }
  }
}

/**
 * Rebuild the presented socket table once for the current presented frame.
 * Returns the table; `table.rows` is the dense live-ship list for this frame.
 */
export function buildPresentedSockets(table, host, state, dt = 0) {
  if (!table || !host || !state) return table;
  table.builds++;
  table.frame = host._vfxFrameSeq || 0;
  table.anyThrusting = false;
  table.anyTrailWork = false;
  table.anyPlayerShip = false;
  const rows = table.rows;
  const buildSerial = table.builds;
  let membershipChanged = false;
  const context = host._inVfxFrame && host._trailContextScratch ? host._trailContext() : null;
  let count = 0, damaged = 0;

  const list = state.entityList ? indexedShipLikeScan(state) : indexedShipLikeOrEntitiesScan(state);
  for (const e of list) {
    if (!e || e.alive === false || (e.type !== 'ship' && e.type !== 'drone')) continue;
    const id = e.id != null ? e.id : null;
    if (id == null) continue;
    const life = e.occupantGeneration ?? 0;
    // Reuse the ordered prefix when membership is stable. The map remains
    // authoritative for a displaced row, a birth or a reordering.
    let row = rows[count];
    if (row?.id !== id) row = table.byId.get(id);
    if (!row) {
      row = table.spare.pop() || newRow(host);
      row.id = id;
      table.byId.set(id, row);
      membershipChanged = true;
    }
    if (row.entity !== e || row.life !== life) {
      row.entity = e;
      row.life = life;
      row.look = null;
      membershipChanged = true;
    }
    if (row.alive === false) membershipChanged = true;
    row.alive = true;
    row.seen = buildSerial;
    row.damage.length = 0;
    row.player = e.id === state.playerId;
    row.x = e.pos && Number.isFinite(e.pos.x) ? e.pos.x : 0;
    row.z = e.pos && Number.isFinite(e.pos.z) ? e.pos.z : 0;
    row.rot = Number.isFinite(e.rot) ? e.rot : 0;
    row.radius = Number.isFinite(e.radius) ? e.radius : 0;
    rows[count++] = row;
    row.damaged = !!(e.hullMax && Number.isFinite(e.hull) && e.hull < e.hullMax);
    if (row.damaged) table.damagedHulls[damaged++] = row;
    row.propulsionVisible = undefined;
    row.trailTier = context ? host._trailTierFor(e, context) : null;
    // Keep the damage and lifetime row even when there is no propulsion
    // consumer. A mounted off-table hull can still cast engine wash. A
    // pending dash must be consumed in the same order as a normal frame.
    if (row.trailTier === TABLE_TRAIL_TIER.SKIP && !e.mesh && !host._plumeDashPending) {
      row.drive = COLD_DRIVE;
      row.throttle = row.driveValue = 0;
      row.activity = row.trailWork = false;
      row.propulsionVisible = false;
      row.look = row.profileId = row.engineHex = null;
      continue;
    }
    const drive = host._engineDriveFor(e, row.driveScratch);
    row.drive = drive;
    row.driveValue = drive.drive || 0;
    row.throttle = drive.throttle || 0;
    resolveLook(host, e, life, state, row);

    // Energy/plume relevance: one shared membership decision for the frame instead of each
    // emitter re-deriving drive/actuator/input state from every candidate.
    let activity = drive.drive > 0.03 || drive.boost > 0 || drive.speedDrive > 0.15
      || drive.brake > 0.1 || drive.reverse > 0.001 || drive.throttle > 0.03 || drive.retroOnly;
    if (row.player) {
      const input = state.input;
      if (input) {
        if (Number.isFinite(input.turnIntent) && Math.abs(input.turnIntent) > 0.2) activity = true;
        if (Number.isFinite(input.moveZ) && input.moveZ > 0.05) activity = true;
      }
      if (e.flags && e.flags.boosting) activity = true;
    }
    if (!activity) {
      const actuators = typeof host._actuatorsFor === 'function' ? host._actuatorsFor(e) : null;
      if (actuators && (Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001 || (actuators.reverse || 0) > 0.001)
        || (actuators && (actuators.main || 0) > 0.03)) activity = true;
    }
    row.activity = activity;
    const braking = !!(drive.retroOnly || (drive.reverse || 0) > 0.05);
    row.trailWork = drive.drive >= 0.055 || braking
      || (row.damaged && e.hullMax > 0 && Number.isFinite(e.hull));
    if (!table.anyThrusting && activity && !isCeresWorkfleetPropulsion(e)) table.anyThrusting = true;
    table.anyTrailWork = table.anyTrailWork || row.trailWork;
    if (row.player) table.anyPlayerShip = true;
  }
  table.count = rows.length = count;
  table.damagedHulls.length = damaged;

  // The map contains the union of the previous and current unique ids.
  // Only a retirement can leave it larger than the dense live prefix.
  if (table.byId.size > count) {
    for (const row of table.byId.values()) {
      if (row.seen === buildSerial) continue;
      row.alive = false;
      row.entity = null;
      row.look = null;
      row.damage.length = 0;
      table.byId.delete(row.id);
      table.spare.push(row);
      membershipChanged = true;
    }
  }
  if (membershipChanged) table.memberEpoch++;

  if (typeof host._collectPresentedDamageSockets === 'function') {
    host._collectPresentedDamageSockets(table, dt);
  } else {
    table.damageRows.length = 0;
    table.damageCount = 0;
  }
  return table;
}
