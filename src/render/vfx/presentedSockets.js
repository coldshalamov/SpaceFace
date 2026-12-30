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
import { readPresentedPose } from '../presentedFrameRecord.js';
import {
  BODY_SOCKET_ROLES,
  LEGACY_RCS_SOCKET_KEY,
} from '../thruster/bodySockets.js';
import { resolveHullThrusterLayout } from '../thruster/thrusterAllocator.js';
import { globalShipMicroMotion } from '../shipMicroMotion.js';
import { modelTruthRowForEntity, modelTruthSkinPolygon } from '../../data/modelTruth.js';

const PLUME_SOCKET_CAPACITY = 4;
const SEATED = 0.85;
const COLD_DRIVE = Object.freeze({ drive: 0, throttle: 0, speed: 0, boost: 0, reverse: 0, retroOnly: false });
const RCS_ROLE_KEYS = Object.freeze([
  BODY_SOCKET_ROLES.RCS_BOW_PORT,
  BODY_SOCKET_ROLES.RCS_BOW_STARBOARD,
  BODY_SOCKET_ROLES.RCS_STERN_PORT,
  BODY_SOCKET_ROLES.RCS_STERN_STARBOARD,
  BODY_SOCKET_ROLES.RETRO_PORT,
  BODY_SOCKET_ROLES.RETRO_STARBOARD,
]);

function newPose() {
  return { present: false, x: 0, y: 0, z: 0, ax: 1, ay: 0, az: 0 };
}

const presentedRow = {
  // Resolve only when a fitted nozzle needs the drawn body instead of a mounted socket.
  get fittedBody() {
    const body = this._fittedBody ??= { x: 0, y: 0, z: 0, rot: 0 };
    if (body.seen !== this.seen) {
      readPresentedPose(this.entity, this.host.state, body);
      body.seen = this.seen;
    }
    return body;
  },
  liftOverDeck(seat, height) {
    const { entity } = this;
    const tilt = entity.presentation?.tumble || entity;
    const local = fittedMotion(entity);
    const yaw = this.fittedBody.rot;
    // Difference cancels the local loft already included in the seated origin.
    projectHullSocket(corner, 0, 0, yaw, tilt, local);
    projectHullSocket(reach, 0, 0, yaw, tilt, local, height);
    seat.x += reach.x - corner.x;
    seat.y += reach.y - corner.y;
    seat.z += reach.z - corner.z;
  },
  get plume() {
    return this.plumeFrame === this.seen ? this._plume : this.refreshPlume();
  },
  refreshPlume() {
    this._plume ??= { count: 0, poses: [], local: { x: 0, z: 0 } };
    readPlumeSockets(this.host, this, this.entity);
    this.plumeFrame = this.seen;
    return this._plume;
  },
  get wake() {
    if (this.wakeFrame !== this.seen) {
      this._wake ??= newPose();
      readWakeSocket(this.host, this, this.entity);
      this.wakeFrame = this.seen;
    }
    return this._wake;
  },
  // RCS and brake writers ask only for the roles that actually fire.
  controlPose(role) {
    const controls = this._rcs ??= {};
    const pose = controls[role] ??= newPose();
    if (pose.seen !== this.seen) {
      readControlSocket(this, role, pose);
      pose.seen = this.seen;
    }
    return pose;
  },
  get rcs() {
    for (const role of RCS_ROLE_KEYS) this.controlPose(role);
    return this._rcs;
  },
};

function newDriveScratch() {
  return {
    actuators: undefined,
    actuatorScratch: { main: 0, reverse: 0, lateral: 0, yaw: 0 },
    pull: { active: false, pullX: 0, pullZ: 0, strength: 0, source: 'none' },
    fightingPull: false, drive: 0, throttle: 0, speed: 0, speedDrive: 0, boost: 0,
    cruise: 0, reverse: 0, retroOnly: false, brake: 0, simTime: 0, hullFrac: 1,
    paceStretch: 1, trailScale: 1, dashFired: false, stutter: 0,
  };
}

function newRow(host) {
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
    driveScratch: null,
    workfleet: false,
    look: null,
    profileId: 'engine_ion_small',
    engineHex: '#88AAFF',
    activity: false,
    trailWork: false,
    damaged: false,
    _plume: null, _wake: null, _rcs: null, _rcsOrigin: null, _rcsAxis: null,
    damage: [],
  };
}

export function createPresentedSockets() {
  const byId = new Map();
  const rows = [];
  const spare = [];
  const table = {
    frame: -1,
    rows,
    count: 0,
    byId, spare,
    anyThrusting: false,
    anyTrailWork: false,
    anyPlayerShip: false,
    damagedHulls: [],
    fleetRows: [], ribbonRows: [], trailRows: [], skippedTrails: 0,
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
      table.fleetRows.length = table.ribbonRows.length = table.trailRows.length = 0;
      table.skippedTrails = 0;
      table.damageRows.length = 0;
      table.damageCount = 0;
      for (const row of byId.values()) {
        row.alive = false;
        row.look = null;
      }
      byId.clear();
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
  const local = row._plume.local;
  for (let i = 0; i < count; i++) {
    const out = row._plume.poses[i] ??= newPose();
    out.bellRadiusWU = authored?.[i]?.userData?.bellRadiusWU || 0;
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
      const body = row.fittedBody;
      projectHullSocket(out, 1, 0, body.rot, source.presentation?.tumble || source);
      const back = (source.radius || 4) * 0.85;
      const gx = body.x - out.x * back;
      const gz = body.z - out.z * back;
      localXZ(host, gx, gz, local);
      out.ax = out.x;
      out.ay = out.y;
      out.az = out.z;
      out.x = local.x;
      out.y = body.y - out.ay * back;
      out.z = local.z;
    }
  }
  return count;
}

// A tumble knocks out one drive. Use the same bell and pitched axis as the
// flame, including on asymmetric hulls. Only resolve sockets on an impact.
export function tumbleVentPose(host, body, side, out) {
  const row = host._presentedSockets?.rowFor(body.id);
  const plume = row?.alive && row.life === (body.occupantGeneration ?? 0) ? row.plume : null;
  if (plume?.count) {
    const pose = plume.poses[side === -1 ? 0 : plume.count - 1];
    out.x = pose.x;
    out.z = pose.z;
    if (host._frameMembrane) host._frameMembrane.toGlobal(out, out);
    out.y = pose.y;
    out.ax = pose.ax;
    out.ay = pose.ay;
    out.az = pose.az;
    return out;
  }
  // The impact can precede the first draw, or fall between two occupants.
  const ship = host.state.entities?.get(body.id);
  const attitude = ship?.occupantGeneration === body.occupantGeneration ? ship : null;
  projectHullSocket(out, 1, 0, body.rot || 0, attitude?.presentation?.tumble || attitude);
  const reach = Math.max(4, body.radius || 10) * .85;
  out.ax = out.x;
  out.ay = out.y;
  out.az = out.z;
  out.x = body.pos.x - reach * out.ax;
  out.y = body.pos.y - reach * out.ay + .12;
  out.z = body.pos.z - reach * out.az;
  return out;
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

const corner = {}, reach = {};

function fittedMotion(entity) {
  const motion = globalShipMicroMotion.peekRecord(entity.id);
  return motion && motion.generation === entity.occupantGeneration ? motion.localPose : null;
}

/** How far out the measured hull reaches at `x`, on the side of `z` (both in hull radii). */
function hullEdgeAt(entity, x, z) {
  const outline = modelTruthSkinPolygon(modelTruthRowForEntity(entity));
  let edge = 0;
  for (let i = 0, a = outline?.at(-1); i < (outline?.length || 0); a = outline[i++]) {
    const b = outline[i];
    if ((a.x > x) === (b.x > x)) continue;
    const at = a.z + (b.z - a.z) * (x - a.x) / (b.x - a.x);
    if (at * z > 0) edge = Math.max(edge, Math.abs(at));
  }
  return edge || Infinity;
}

// Most hulls carry no side nozzles of their own. Their fitted corners ride the drawn hull, at its height and
// in its bank: left on the flight plane, a jet burns in open air as soon as the ship climbs.
function seatFittedCorner(row, role, pose) {
  const { host, entity } = row;
  const jet = resolveHullThrusterLayout(entity).thrusters.find((t) => t.role === role);
  if (!jet || !entity.pos) return;
  const r = entity.radius || 6, tilt = entity.presentation?.tumble || entity;
  // The layout is a rough box. Where the plate is slimmer, the jet sits in the plate.
  const side = Math.sign(jet.z) * Math.min(Math.abs(jet.z), hullEdgeAt(entity, jet.x, jet.z) * SEATED);
  const body = row.fittedBody, local = fittedMotion(entity);
  projectHullSocket(corner, jet.x * r, side * r, body.rot, tilt, local, jet.y * r);
  projectHullSocket(reach, jet.x * r + jet.ex, side * r + jet.ez, body.rot, tilt, local, jet.y * r + jet.ey);
  // A brake socket names the push, a corner socket its exhaust.
  const sign = role === BODY_SOCKET_ROLES.RETRO_PORT || role === BODY_SOCKET_ROLES.RETRO_STARBOARD ? -1 : 1;
  pose.ax = (reach.x - corner.x) * sign; pose.ay = (reach.y - corner.y) * sign; pose.az = (reach.z - corner.z) * sign;
  localXZ(host, body.x + corner.x, body.z + corner.z, pose);
  pose.y = body.y + corner.y;
  pose.present = true;
}

function readControlSocket(row, role, pose) {
  const { host, entity } = row;
  // Empty is authoritative. Only unavailable queries fall back to a mesh.
  const list = host._queryBodySockets?.(entity, role);
  const socket = list == null ? host._rcsSocketObjects?.(entity)?.[LEGACY_RCS_SOCKET_KEY[role]] : list[0];
  pose.present = false;
  pose.mounted = !!socket;
  if (!socket) { seatFittedCorner(row, role, pose); return; }
  const view = socket.isBodySocketPose === true ? null : entity?.view;
  if (role === BODY_SOCKET_ROLES.RETRO_PORT || role === BODY_SOCKET_ROLES.RETRO_STARBOARD) {
    pose.present = !!host._writeRetroSocketPose?.(socket, pose, view);
    return;
  }
  const origin = row._rcsOrigin ??= [0, 0, 0];
  const axis = row._rcsAxis ??= [1, 0, 0];
  if (host._writeRcsSocketPose?.(socket, origin, axis, view)) {
    pose.present = true;
    pose.x = origin[0]; pose.y = origin[1]; pose.z = origin[2];
    pose.ax = axis[0]; pose.ay = axis[1]; pose.az = axis[2];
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
  const context = host._trailContextScratch ? host._trailContext() : null;
  let count = 0, damaged = 0, fleet = 0, ribbons = 0, trails = 0, skipped = 0;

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
    }
    if (row.entity !== e || row.life !== life) {
      row.entity = e;
      row.life = life;
      row.cornerWait = 0;
      row.look = null;
    }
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
    row.trailTier = context ? host._trailTierFor(e, context) : TABLE_TRAIL_TIER.NORMAL;
    // Preserve encounter order, including releases before a later strip can
    // take the slot. Even a docked or off-table large hull may owe a release.
    const flying = e.alive && !e.flags?.docked;
    const inRange = row.trailTier !== TABLE_TRAIL_TIER.SKIP;
    if (e.alive && (row.player || row.radius >= 22)) table.ribbonRows[ribbons++] = row;
    if (flying && !inRange) skipped++;
    // Keep the damage and lifetime row even when there is no propulsion
    // consumer. A mounted off-table hull can still cast engine wash. A
    // pending dash must be consumed in the same order as a normal frame.
    if (!inRange && !e.mesh && !host._plumeDashPending) {
      row.workfleet = false;
      row.drive = COLD_DRIVE;
      row.throttle = row.driveValue = 0;
      row.activity = row.trailWork = false;
      row.propulsionVisible = false;
      row.look = row.profileId = row.engineHex = null;
      continue;
    }
    row.workfleet = isCeresWorkfleetPropulsion(e);
    if (flying && inRange && e.type === 'ship' && !row.workfleet) table.fleetRows[fleet++] = row;
    row.driveScratch ??= newDriveScratch();
    const drive = host._engineDriveFor(e, row.driveScratch, row.workfleet);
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
      const actuators = drive.actuators === undefined ? host._actuatorsFor?.(e) : drive.actuators;
      if (actuators && (Math.abs(actuators.lateral || 0) > 0.001
        || Math.abs(actuators.yaw || 0) > 0.001 || (actuators.reverse || 0) > 0.001)
        || (actuators && (actuators.main || 0) > 0.03)) activity = true;
    }
    row.activity = activity;
    const braking = !!(drive.retroOnly || (drive.reverse || 0) > 0.05);
    row.trailWork = drive.drive >= 0.055 || braking
      || (row.damaged && e.hullMax > 0 && Number.isFinite(e.hull));
    if (flying && inRange && row.trailWork) table.trailRows[trails++] = row;
    if (activity && !row.workfleet) table.anyThrusting = true;
    table.anyTrailWork = table.anyTrailWork || row.trailWork;
    if (row.player) table.anyPlayerShip = true;
  }
  table.count = rows.length = count;
  table.damagedHulls.length = damaged;
  table.trailRows.length = trails;
  table.fleetRows.length = fleet;
  table.ribbonRows.length = ribbons;
  table.skippedTrails = skipped;

  // The map contains the union of the previous and current unique ids.
  // Only a retirement can leave it larger than the dense live prefix.
  if (table.byId.size > count) {
    for (const row of table.byId.values()) {
      if (row.seen === buildSerial) continue;
      row.alive = false;
      row.entity = null;
      row.cornerPool = null;
      row.look = null;
      row.damage.length = 0;
      table.byId.delete(row.id);
      table.spare.push(row);
    }
  }

  if (typeof host._collectPresentedDamageSockets === 'function') {
    host._collectPresentedDamageSockets(table, dt);
  } else {
    table.damageRows.length = 0;
    table.damageCount = 0;
  }
  return table;
}
