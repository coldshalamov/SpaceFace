import { entityLocalPointToWorld } from '../combat/geometry.js';
import { modelTruthRow, modelTruthRowForEntity } from '../data/modelTruth.js';
import { fittedSocketLocal, ropeEndFromRow, socketByName } from '../data/modelTruthMounts.js';
import { RENDER_GROUP_OVERFLOW } from '../core/renderTable.js';
import {
  COMBAT_DRAW_ACQUISITION_CAPACITY, COMBAT_DRAW_ATTACHMENT as A, COMBAT_DRAW_ROW as ROW,
} from './combatDrawPacket.js';
import { finite } from '../core/math.js';
import { isRowId, lightGrabOf } from '../core/battle/lightGrab.js';
import { CRUCIBLE_RUPTURE, firePotDamage, isFirePot } from '../data/redBarrel.js';
import { hullPull } from '../data/ropeSpring.js';

const COMMITTED_LINE = 1;
const LEGACY_LINE = 2;
const REMOTE = 1;
const REELING = 2;
const HAS_LOAD = 4;
const BOLUS = 64;
const FRESH = 128;
const CRUCIBLE = 256, CRACKED = 512;
const FRESH_TICKS = 12;
const PHASES = [null, 'slack', 'capture', 'loaded', 'overload'];

// The joint and the visible fitting have different jobs. Never move the joint to
// draw the cable. Both the table writer and the in-process presenter use this fit.
const towMounts = new WeakMap();
// The pilot's Rope comes out of the winch the hull is modelled with: its
// SOCKET_Tether_Massline. The Hitch has no such socket, only the capstan on its
// aft deck (render/ships/hitchTowRig.js), so name the middle of that drum.
// Only the drawn end lives here. The constraint stays at the centre of mass.
const MODELLED_WINCH = { ship_kestrel: [-6, 2.95, 0] };
export function winchMouth(row, body) {
  const at = MODELLED_WINCH[row?.id] || socketByName(row, 'SOCKET_Tether_Massline')?.position;
  if (at) return fittedSocketLocal(row, body, at);
  if (row?.bounds && row.forwardAxis === '+X') {
    // Where the hull packages put the socket when a model names none.
    const { min, center: [cx, cy, cz] } = row.bounds;
    return fittedSocketLocal(row, body, [cx + (min[0] - cx) * .45, cy, cz]);
  }
  const radius = body.radius > 0 ? body.radius : 6;
  return { x: radius * -.18, y: radius * .14, z: 0 };
}

const winchMouths = new WeakMap();
export function visualLineMount(body, local, pilotEnd = false) {
  if (pilotEnd) {
    const row = modelTruthRowForEntity(body);
    let cached = winchMouths.get(body);
    if (!cached || cached.row !== row || cached.radius !== body.radius) {
      cached = { row, radius: body.radius, mount: winchMouth(row, body) };
      winchMouths.set(body, cached);
    }
    return cached.mount;
  }
  if (!local?.x && !local?.z) {
    // A centre-of-mass joint avoids steering a tow. Draw from its authored
    // socket (or measured aft hardpoint), in hull space before presentation.
    // A salvaged ship can carry only its former hull ID. Its collision
    // sphere can extend far outside the beam of the wreck. Keep a centre
    // joint on the solver, but draw the line to the surviving fairlead.
    const hull = body.type === 'wreck' && (body.data?.shipId || body.data?.wreckOf);
    const row = modelTruthRowForEntity(body)
      || (typeof hull === 'string' && modelTruthRow(hull));
    if (!row) return local;
    let cached = towMounts.get(body);
    if (cached?.row !== row || cached.radius !== body.radius) {
      const mount = ropeEndFromRow(row, { radius: body.radius, data: body.data });
      cached = { row, radius: body.radius, mount };
      towMounts.set(body, cached);
    }
    return cached.mount || local;
  }
  if (body.type === 'asteroid' && local && Math.hypot(local.x, local.z) > body.radius) {
    // Procedural rock bounds are already in WU at the census radius. The generic
    // socketless hardpoint fit can apply drawScale a second time. Undo just that
    // fit, preserving the actual bite angle and every ordinary surface latch.
    const row = modelTruthRowForEntity(body);
    if (row?.family === 'rock' && row.drawScale > 1 && row.gameplay?.entityRadius > 0) {
      const scale = body.radius / row.gameplay.entityRadius;
      const minX = row.bounds.min[0] * scale;
      if (Math.abs(local.x - minX * row.drawScale) < 1e-4) {
        return { x: minX, z: local.z / row.drawScale };
      }
    }
  }
  return local;
}

export function tetherVisualRadius(entity) {
  if (entity?.packetLineEndpoint) return entity.lineRadius;
  const data = entity?.data ?? {};
  const explicit = Number(data.masslineRadius);
  const station = entity?.type === 'station';
  if (Number.isFinite(explicit) && explicit > 0) return Math.max(station ? 24 : 3.5, explicit);
  const candidates = station
    ? [data.visualRadius, data.stationRadius, data.placeRadius, data.dockRadius, entity.radius]
    : [data.visualRadius, data.dockRadius, data.stationRadius, data.placeRadius, entity?.radius];
  for (const value of candidates) {
    const radius = Number(value);
    if (Number.isFinite(radius) && radius > 0) return station ? Math.max(24, radius * 0.62) : Math.max(3.5, radius);
  }
  return station ? 24 : 4;
}

/** Spare line between the two ends of the physics joint, never between the drawn fittings. */
export function lineSlack(source, target, joint, restLength) {
  const a = entityLocalPointToWorld(source, joint?.sourceAnchorLocal);
  const b = entityLocalPointToWorld(target, joint?.targetAnchorLocal);
  return Math.max(0, finite(restLength) - Math.hypot(b.x - a.x, b.z - a.z));
}

/** How hard the line hauls the pilot's hull, WU/s^2. A bridle between two other ships hauls no pilot. */
export function linePull(source, joint, remote) {
  return remote ? 0 : hullPull(source, joint?.lastTension);
}

/** Caught within the last few ticks. A line restored from a save, or first seen late, is not. */
export function lineIsFresh(state, joint) {
  const age = state.tick - joint?.createdTick;
  return age >= 0 && age <= FRESH_TICKS;
}

export function fillCommittedLine(state, columns, rowCount) {
  const remoteLine = state.player?.remoteMassline;
  const remote = remoteLine?.active && remoteLine.sourceId != null && remoteLine.targetId != null;
  const tether = remote ? remoteLine : state.player?.tether;
  if (!tether?.active) return 0;
  const { attachments, attachmentCapacity, rows } = columns;
  if (!attachmentCapacity) return 1;
  attachments.fill(0, 0, A.STRIDE);
  const attachment = state.combat?.attachments?.byId?.[tether.attachmentId];
  // A retired player joint must commit an empty row. Falling through to
  // legacy mode here would let an older structural mirror draw it again.
  if (!remote && tether.attachmentId != null && !attachment) return 0;
  if (attachment && (attachment.state !== 'active' || attachment.targetId !== tether.targetId
    || attachment.ownerId !== (remote ? tether.sourceId : state.playerId))) return 0;
  const id = typeof attachment?.id === 'string' && /^att_\d{6,}$/.test(attachment.id)
    ? Number(attachment.id.slice(4)) : 0;
  const source = state.entities.get(attachment?.ownerId);
  const target = state.entities.get(attachment?.targetId);
  if (!Number.isSafeInteger(id) || id <= 0
    || !Number.isSafeInteger(attachment.ownerGeneration) || attachment.ownerGeneration <= 0
    || !Number.isSafeInteger(attachment.targetGeneration) || attachment.targetGeneration <= 0) {
    // Twin/secondary or pre-generation attachments keep their authored presentation adapter.
    attachments[A.ID] = 1;
    attachments[A.KIND] = LEGACY_LINE;
    return 1;
  }
  if (source?.alive !== true || target?.alive !== true
    || source.occupantGeneration !== attachment.ownerGeneration || target.occupantGeneration !== attachment.targetGeneration) return 0;
  const sourceMount = visualLineMount(source, attachment.sourceAnchorLocal, !remote);
  const targetMount = visualLineMount(target, attachment.targetAnchorLocal);
  const sourceAnchor = entityLocalPointToWorld(source, sourceMount);
  const targetAnchor = entityLocalPointToWorld(target, targetMount);
  attachments[A.ID] = id;
  attachments[A.KIND] = COMMITTED_LINE;
  attachments[A.SOURCE_ID] = source.id;
  attachments[A.SOURCE_GENERATION] = attachment.ownerGeneration;
  attachments[A.TARGET_ID] = target.id;
  attachments[A.TARGET_GENERATION] = attachment.targetGeneration;
  attachments[A.AX] = sourceAnchor.x;
  attachments[A.AY] = finite(source.pos.y) + finite(sourceMount?.y);
  attachments[A.AZ] = sourceAnchor.z;
  attachments[A.BX] = targetAnchor.x;
  attachments[A.BY] = finite(target.pos.y) + finite(targetMount?.y);
  attachments[A.BZ] = targetAnchor.z;
  const phase = Math.max(0, PHASES.indexOf(tether.phase));
  const fire = !remote && isFirePot(target);
  attachments[A.FLAGS] = (remote ? REMOTE : 0) | (tether.reeling ? REELING : 0)
    | (Number.isFinite(tether.load) ? HAS_LOAD : 0)
    | (target.data?.bolus?.role === 'uvula' ? BOLUS : 0) | (phase << 3)
    | (lineIsFresh(state, attachment) ? FRESH : 0)
    | (fire ? CRUCIBLE : 0) | (fire && firePotDamage(target) >= CRUCIBLE_RUPTURE.primeDamage ? CRACKED : 0);
  attachments[A.REST_LENGTH] = finite(tether.restLength);
  attachments[A.STRAIN] = finite(tether.strain);
  attachments[A.LOAD] = finite(tether.load);
  attachments[A.REEL_STRENGTH] = finite(tether.reelStrength);
  attachments[A.STRAIN_GLOW] = finite(tether.strainGlow);
  attachments[A.SOURCE_X] = source.pos.x;
  attachments[A.SOURCE_Y] = finite(source.pos.y);
  attachments[A.SOURCE_Z] = source.pos.z;
  attachments[A.SOURCE_ROT] = finite(source.rot);
  attachments[A.SOURCE_VX] = finite(source.vel?.x);
  attachments[A.SOURCE_VZ] = finite(source.vel?.z);
  attachments[A.SOURCE_RADIUS] = finite(source.radius);
  attachments[A.SOURCE_LINE_RADIUS] = tetherVisualRadius(source);
  attachments[A.TARGET_X] = target.pos.x;
  attachments[A.TARGET_Y] = finite(target.pos.y);
  attachments[A.TARGET_Z] = target.pos.z;
  attachments[A.TARGET_ROT] = finite(target.rot);
  attachments[A.TARGET_LINE_RADIUS] = tetherVisualRadius(target);
  attachments[A.SLACK] = lineSlack(source, target, attachment, tether.restLength);
  attachments[A.TARGET_VX] = finite(target.vel?.x);
  attachments[A.TARGET_VZ] = finite(target.vel?.z);
  attachments[A.PULL] = linePull(source, attachment, remote);
  for (let index = 0; index < rowCount; index++) {
    const at = index * ROW.STRIDE;
    const endpoint = rows[at + ROW.ID];
    if (endpoint === source.id || endpoint === target.id) rows[at + ROW.ATTACHMENT_COUNT] = 1;
  }
  return 1;
}

export function createCommittedLineView() {
  const source = { alive: true, packetLineEndpoint: true, pos: {}, prevPos: {}, vel: {}, prevRot: 0 };
  const target = { alive: true, packetLineEndpoint: true, pos: {}, prevPos: {}, vel: {}, data: {} };
  const bolus = { role: 'uvula' };
  const line = { active: true, source, target, sourceAnchor: {}, targetAnchor: {} };
  const tableFrame = { epoch: 0, attachments: null, attachmentCount: 0 };
  let lastTick;
  // One bracket per endpoint: keep the previous sample of the SAME life (id + generation + world
  // epoch) so the socket blends prev->curr at the hulls' alpha instead of sitting a tick ahead of
  // the drawn hull. A membership change (new id, recycled generation, new world epoch) snaps:
  // prev becomes curr, so nothing blends toward the previous body or the origin.
  function advanceEndpoint(endpoint, id, generation, frame, x, y, z, rot) {
    const { epoch, tick } = frame;
    const sameLife = endpoint.id === id && endpoint.occupantGeneration === generation
      && endpoint.worldEpoch === epoch;
    if (!sameLife || lastTick == null || tick !== lastTick) {
      endpoint.prevPos.x = sameLife ? endpoint.pos.x : x;
      endpoint.prevPos.y = sameLife ? endpoint.pos.y : y;
      endpoint.prevPos.z = sameLife ? endpoint.pos.z : z;
      if (rot !== undefined) endpoint.prevRot = sameLife ? endpoint.rot : rot;
    }
    endpoint.id = id;
    endpoint.occupantGeneration = generation;
    endpoint.worldEpoch = epoch;
    endpoint.pos.x = x;
    endpoint.pos.y = y;
    endpoint.pos.z = z;
    if (rot !== undefined) endpoint.rot = rot;
  }
  return {
    managed: false,
    tether: null,
    cut: false,
    /**
     * Take one render-table slot's tether row (the poses' own tick). A dropped group is held.
     * `worldEpoch` is the combat actors' world epoch: the endpoints are matched to drawn bodies by it.
     */
    applyTable(slot, worldEpoch) {
      if (!slot || slot.valid !== true || (slot.groupOverflow & RENDER_GROUP_OVERFLOW.TETHER)) return false;
      tableFrame.epoch = worldEpoch;
      tableFrame.tick = slot.tick;
      tableFrame.attachments = slot.tether;
      tableFrame.attachmentCount = slot.tetherCount;
      this.apply(tableFrame);
      return true;
    },
    apply(frame) {
      const { attachments, attachmentCount } = frame;
      this.managed = attachmentCount === 0 || attachments[A.KIND] === COMMITTED_LINE;
      if (attachmentCount === 0 || !this.managed) {
        // Retain a committed cut across duplicate presents and later empty
        // turns. A prior world's cut cannot suppress a new world's latch.
        this.cut = this.managed && line.worldEpoch === frame.epoch && (!!this.tether || this.cut);
        this.tether = null;
        source.worldEpoch = target.worldEpoch = null;
        lastTick = undefined;
        return;
      }
      this.cut = false;
      const flags = attachments[A.FLAGS];
      const id = attachments[A.ID];
      if (line.id !== id) line.attachmentId = `att_${String(id).padStart(6, '0')}`;
      line.id = id;
      line.sourceId = attachments[A.SOURCE_ID];
      line.sourceGeneration = attachments[A.SOURCE_GENERATION];
      line.targetId = attachments[A.TARGET_ID];
      line.targetGeneration = attachments[A.TARGET_GENERATION];
      line.worldEpoch = frame.epoch;
      line.remote = Boolean(flags & REMOTE);
      line.reeling = Boolean(flags & REELING);
      line.fresh = Boolean(flags & FRESH);
      line.crucible = Boolean(flags & CRUCIBLE);
      line.cracked = Boolean(flags & CRACKED);
      line.phase = PHASES[(flags >> 3) & 7];
      line.restLength = attachments[A.REST_LENGTH];
      line.slack = attachments[A.SLACK];
      line.pull = attachments[A.PULL];
      line.strain = attachments[A.STRAIN];
      line.load = flags & HAS_LOAD ? attachments[A.LOAD] : undefined;
      line.reelStrength = attachments[A.REEL_STRENGTH];
      line.strainGlow = attachments[A.STRAIN_GLOW];
      line.sourceAnchor.x = attachments[A.AX];
      line.sourceAnchor.y = attachments[A.AY];
      line.sourceAnchor.z = attachments[A.AZ];
      line.targetAnchor.x = attachments[A.BX];
      line.targetAnchor.y = attachments[A.BY];
      line.targetAnchor.z = attachments[A.BZ];
      advanceEndpoint(source, line.sourceId, line.sourceGeneration, frame,
        attachments[A.SOURCE_X], attachments[A.SOURCE_Y], attachments[A.SOURCE_Z], attachments[A.SOURCE_ROT]);
      source.vel.x = attachments[A.SOURCE_VX];
      source.vel.z = attachments[A.SOURCE_VZ];
      source.radius = attachments[A.SOURCE_RADIUS];
      source.lineRadius = attachments[A.SOURCE_LINE_RADIUS];
      advanceEndpoint(target, line.targetId, line.targetGeneration, frame,
        attachments[A.TARGET_X], attachments[A.TARGET_Y], attachments[A.TARGET_Z], attachments[A.TARGET_ROT]);
      target.vel.x = attachments[A.TARGET_VX];
      target.vel.z = attachments[A.TARGET_VZ];
      target.lineRadius = attachments[A.TARGET_LINE_RADIUS];
      target.data.bolus = flags & BOLUS ? bolus : null;
      lastTick = frame.tick;
      this.tether = line;
    },
  };
}

const NO_ACQUISITION = Object.freeze({});
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

// The battle table starts at slot and generation zero. A string is valid
// only as a complete handle for this same 24-bit life (battle/table.blood).
function acquisitionLife(id, generation) {
  if (positiveId(id)) return positiveId(generation);
  if (!isRowId(id) || !Number.isSafeInteger(generation) || generation < 0 || generation > 0xffffff) return false;
  const row = /^light:(0|[1-9]\d*):(0|[1-9]\d*)$/.exec(id);
  return !!row && Number.isSafeInteger(Number(row[1])) && Number(row[2]) === generation;
}

function acquisitionEntry(entry) {
  return entry && acquisitionLife(entry.targetId, entry.occupantGeneration)
    && typeof entry.targetLabel === 'string' && typeof entry.targetType === 'string'
    && typeof entry.status === 'string';
}

function acquisitionReceipt(receipt) {
  return receipt && receipt.schemaVersion === 1 && typeof receipt.id === 'string'
    && Number.isSafeInteger(receipt.publishedTick) && receipt.publishedTick >= 0
    && Number.isFinite(receipt.publishedAt) && Number.isFinite(receipt.validUntil)
    && receipt.publishedAt <= receipt.validUntil
    && (receipt.selected === null || acquisitionEntry(receipt.selected))
    && Array.isArray(receipt.alternatives) && receipt.alternatives.length <= 3
    && receipt.alternatives.every(acquisitionEntry);
}

function acquisitionCovers(receipt, tick, simTime) {
  return receipt.publishedTick <= tick && receipt.publishedAt <= simTime && simTime <= receipt.validUntil;
}

/** Acquisition is optional. Invalid, oversized or expired receipts publish no mark. */
export function createCombatLineAcquisitionWriter() {
  const encoder = new TextEncoder();
  const encoded = new Uint8Array(COMBAT_DRAW_ACQUISITION_CAPACITY);
  let previous = null;
  let revision = 0;
  let sourceId = 0;
  let sourceGeneration = 0;
  let counts = NO_ACQUISITION;

  function fill(state, columns) {
    const receipt = state.masslineAcquisition ?? null;
    const source = state.entities?.get(state.playerId);
    if (previous !== receipt) {
      previous = receipt;
      sourceId = source?.id;
      sourceGeneration = source?.occupantGeneration;
      counts = NO_ACQUISITION;
      if (acquisitionReceipt(receipt) && positiveId(sourceGeneration)) {
        const serialized = JSON.stringify(receipt);
        const { read, written } = encoder.encodeInto(serialized, encoded);
        if (read === serialized.length) counts = {
          acquisitionLength: written, acquisitionRevision: ++revision, acquisitionSourceGeneration: sourceGeneration,
        };
      }
    }
    if (!counts.acquisitionLength || !source || source.alive === false
      || source.id !== sourceId || source.occupantGeneration !== sourceGeneration
      || !acquisitionCovers(receipt, state.tick, state.simTime)) return NO_ACQUISITION;
    if (receipt.selected) {
      const id = receipt.selected.targetId;
      const target = isRowId(id) ? lightGrabOf(state)?.record(id) : state.entities.get(id);
      if (!target || target.alive === false || target.occupantGeneration !== receipt.selected.occupantGeneration) {
        return NO_ACQUISITION;
      }
    }
    columns.acquisition.set(encoded.subarray(0, counts.acquisitionLength));
    return counts;
  }

  return function fillCombatLineAcquisition(state, columns) {
    try {
      return fill(state, columns);
    } catch {
      // Even a malformed receipt with throwing fields cannot reject actor rows.
      counts = NO_ACQUISITION;
      return NO_ACQUISITION;
    }
  };
}

/** Decode once per revision. Keep changes, including clears, until the picture reaches them. */
export function createCombatLineAcquisitionView() {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const marks = new Array(32).fill(null);
  const starts = new Float64Array(marks.length);
  let count = 0;
  let next = 0;
  let admission = null;
  let lifecycle = null;
  let playerId = 0;
  let epoch = 0;
  let sequence = 0;
  let revision = 0;
  let decoded = null;
  let current = null;

  function clear() {
    admission = null;
    lifecycle = null;
    playerId = count = next = 0;
    marks.fill(null);
    epoch = sequence = revision = 0;
    decoded = current = null;
  }

  function remember(simTime, mark) {
    if (mark !== current) {
      starts[next] = simTime;
      marks[next] = mark;
      next = (next + 1) % marks.length;
      if (count < marks.length) count++;
      current = mark;
    }
    return current;
  }

  function at(simTime) {
    for (let i = 1; i <= count; i++) {
      const index = (next + marks.length - i) % marks.length;
      if (starts[index] > simTime) continue;
      const mark = marks[index];
      return mark && simTime <= mark.validUntil ? mark : null;
    }
    return null;
  }

  function apply(frame, expectedAdmissionGeneration) {
    if (admission !== expectedAdmissionGeneration) {
      clear();
      admission = expectedAdmissionGeneration;
    }
    if (!frame || frame.admissionGeneration !== admission || frame.epoch < epoch
      || (frame.epoch === epoch && frame.sequence <= sequence)) return current;
    if (frame.epoch !== epoch || frame.lifecycleGeneration !== lifecycle || frame.playerId !== playerId) {
      clear();
      admission = expectedAdmissionGeneration;
      lifecycle = frame.lifecycleGeneration;
      playerId = frame.playerId;
    }
    epoch = frame.epoch;
    sequence = frame.sequence;
    if (!frame.acquisitionBytes || !positiveId(frame.acquisitionRevision)
      || !positiveId(frame.playerId) || !positiveId(frame.acquisitionSourceGeneration)) {
      decoded = null;
      revision = 0;
      return remember(frame.simTime, null);
    }
    if (revision !== frame.acquisitionRevision || (decoded
      && (decoded.sourceId !== frame.playerId || decoded.sourceGeneration !== frame.acquisitionSourceGeneration))) {
      revision = frame.acquisitionRevision;
      decoded = null;
      try {
        const receipt = JSON.parse(decoder.decode(frame.acquisitionBytes));
        if (acquisitionReceipt(receipt)) decoded = {
          ...receipt, sourceId: frame.playerId, sourceGeneration: frame.acquisitionSourceGeneration,
          worldEpoch: epoch, admissionGeneration: admission,
        };
      } catch { /* Invalid auxiliary bytes never reject the complete actor sample. */ }
    }
    return remember(frame.simTime, decoded && acquisitionCovers(decoded, frame.coverageTick, frame.simTime) ? decoded : null);
  }

  return { apply, at, clear };
}
