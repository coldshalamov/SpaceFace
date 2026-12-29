// Reactive matter on the live entity graph.
// Family laws stay in src/matter/reactive/step.js. Adhesive spray, bridge, and sever
// live in src/matter/reactive/adhesive.js. This system copies entity kinematics in,
// then writes impulses, debris, collider revisions, and attachment.targetId back out
// through the public physics and massline seams. It does not integrate positions.

import { queryTagged, queryVersion, registerEntityTag, tagVersionKey } from '../core/entityQuery.js';
import { makeEntity } from '../core/entity.js';
import {
  hasPendingAnchoredPhysicsImpulse,
  prepareExternalPhysicsImpulse,
  queuePhysicsImpulse,
  syncDerivedPhysicsMass,
} from '../core/physicsAuthority.js';
import { DEFAULT_MASSLINE_DEF } from '../core/constraints/masslineController.js';
import { REACTIVE_DT } from '../data/reactiveMatter/budgets.js';
import { getCombatKernel } from '../combat/kernel.js';
import { liveSpringOptions } from '../combat/attachments.js';
import { noteAttachmentRosterChanged } from '../combat/runtime.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';
import { reactiveHabitatFor } from '../data/reactiveMatter/habitats.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { ADHESIVE, ADHESIVE_LINES } from '../data/reactiveMatter/adhesive.js';
import { modelById } from '../data/reactiveMatter/models.js';
import { refreshAdhesiveCoat, stepAdhesive } from '../matter/reactive/adhesive.js';
import { restoreMagneticPulls, stepReactiveMatter } from '../matter/reactive/step.js';
import { balanceFracture, inheritFractureCredit, reserveFracture } from './hullFracture.js';
import { entityLocalPointToWorld } from '../combat/geometry.js';
import { removeCargo } from './cargo.js';
import {
  addHitch,
  addMachine,
  createReactiveWorld,
  spawnReactiveBody,
  saveReactiveWorld,
  loadReactiveWorld,
} from '../matter/reactive/world.js';

const REEL_SPEED = DEFAULT_MASSLINE_DEF.reelInSpeed;
const REST_MIN = DEFAULT_MASSLINE_DEF.minLength;
const REST_MAX = DEFAULT_MASSLINE_DEF.maxLength;
const THRUST_ACCEL = 40;
// Shared empty for the no-cue publish — the field is only ever assigned, never pushed into.
const EMPTY_CUES = Object.freeze([]);

function clamp(value, lo, hi) {
  if (value < lo) return lo;
  if (value > hi) return hi;
  return value;
}

function tapeAt(segments, tick) {
  const tape = { thrust: 0, heading: 0, reel: 0, brake: 0, cut: false };
  const rows = segments || [];
  for (let i = 0; i < rows.length; i++) {
    const seg = rows[i];
    if (tick < seg.from || tick >= seg.to) continue;
    if (seg.thrust != null) tape.thrust = seg.thrust;
    if (seg.heading != null) tape.heading = seg.heading;
    if (seg.reel != null) tape.reel = seg.reel;
    if (seg.brake != null) tape.brake = seg.brake;
    if (seg.cut) tape.cut = true;
  }
  return tape;
}

function attachmentMap(state) {
  const combat = state.combat || (state.combat = {});
  if (!combat.attachments) combat.attachments = { byId: {} };
  if (!combat.attachments.byId) combat.attachments.byId = {};
  return combat.attachments.byId;
}

function copyImpact(payload) {
  if (!payload) return null;
  const normal = payload.normal || {};
  return {
    aId: payload.aId,
    bId: payload.bId,
    nx: Number.isFinite(normal.x) ? normal.x : 0,
    nz: Number.isFinite(normal.z) ? normal.z : 0,
    closingSpeed: Number.isFinite(payload.preSolveClosingSpeed) ? payload.preSolveClosingSpeed : 0,
    tick: payload.tick,
  };
}

function ensureWorld(state) {
  if (!state.reactiveMatterWorld) {
    state.reactiveMatterWorld = createReactiveWorld({ seed: state.meta?.seed || state.seed || 1, tick: state.tick | 0 });
  }
  return state.reactiveMatterWorld;
}

// A shard's stable material key survives a sector change. Its numeric entity ID does
// not. Rebuild only when material membership changes, in the original list order.
const MATERIAL_TAG = registerEntityTag('reactiveMatter', e => !!(e?.data?.reactiveMatter || e?.data?.reactiveMachine));
const MATERIAL_VERSION = tagVersionKey(MATERIAL_TAG);
class LiveMaterials {
  rows = [];
  byKey = new Map();

  sync(state) {
    const version = queryVersion(state, MATERIAL_VERSION);
    if (version >= 0 && version === this.version && state.entityIndex === this.index) return this;
    this.version = version;
    this.index = state.entityIndex;
    this.byKey.clear();
    for (const entity of queryTagged(state, MATERIAL_TAG, this.rows)) {
      this.add(entity);
    }
    return this;
  }

  add(entity) {
    const key = entity.data.reactiveMatter?.key ?? entity.data.reactiveMachine?.key ?? entity.id;
    const prior = this.byKey.get(key);
    if (!prior || prior.alive === false) this.byKey.set(key, entity);
  }

  get(state, id) {
    const direct = state.entities.get(id);
    if (direct) return direct;
    const entity = this.byKey.get(id);
    return entity && entity.alive !== false && state.entities.get(entity.id) === entity ? entity : null;
  }
}

function materialSpec(state, spec, helpers) {
  const model = modelById(spec.modelId);
  const anchored = spec.anchored === true || model?.anchored === true;
  return {
    id: spec.id,
    type: anchored ? (helpers ? 'fx' : 'station')
      : (spec.isPlayer || spec.role === 'ship' || spec.role === 'traffic' ? 'ship' : (helpers ? 'payload' : 'asteroid')),
    alive: true,
    occupantGeneration: 1,
    isPlayer: spec.isPlayer === true,
    pos: { x: spec.x || 0, y: 0, z: spec.z || 0 },
    vel: { x: spec.vx || 0, y: 0, z: spec.vz || 0 },
    radius: spec.radius,
    mass: spec.mass,
    collides: spec.collides !== false,
    physicsBody: anchored ? {
      shape: 'ball', radius: spec.radius, mass: spec.mass, dynamic: false,
    } : {
      shape: 'ball', radius: spec.radius, mass: spec.mass, dynamic: true, ccd: true,
    },
    data: {
      persistenceOwner: 'reactiveMatter',
      isLandmark: anchored,
      landmarkId: spec.key ?? spec.id,
      homeSectorId: state.world?.currentSectorId || null,
      placeId: spec.placeId || null,
      scanLabel: spec.scanLabel || `${spec.modelId.replace(/_/g, ' ')} · towable material`,
      authoredPayloadAssetId: !anchored ? 'pod_cargo_container' : null,
      reactiveMatter: {
        key: spec.key ?? spec.id,
        modelId: spec.modelId,
        parentId: spec.parentId || null,
        runtime: spec.runtime === true,
        anchored,
        role: spec.role || model?.role || 'cargo',
      },
    },
  };
}

function spawnLiveEntity(state, spec, helpers = null) {
  if (state.entities.has(spec.id)) return state.entities.get(spec.id);
  const entitySpec = materialSpec(state, spec, helpers);
  if (helpers?.spawnEntity) {
    if (entitySpec.id == null) delete entitySpec.id;
    return helpers.spawnEntity(entitySpec);
  }
  const entity = makeEntity(entitySpec, state.transforms);
  state.entities.set(entity.id, entity);
  state.entityList.push(entity);
  return entity;
}

function syncBodies(world, list, includeMachines = false) {
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (includeMachines && entity?.data?.reactiveMachine) syncMachine(world, entity, entity.data.reactiveMachine);
    const stamp = entity?.data?.reactiveMatter;
    if (!stamp || entity.alive === false) continue;
    const key = stamp.key ?? entity.id;
    const existing = world.bodies.get(key);
    if (!existing) {
      spawnReactiveBody(world, {
        id: key,
        modelId: stamp.modelId,
        x: entity.pos.x,
        z: entity.pos.z,
        vx: entity.vel.x,
        vz: entity.vel.z,
        mass: entity.mass,
        radius: entity.radius,
        runtime: stamp.runtime === true,
        anchored: stamp.anchored === true,
        isPlayer: entity.isPlayer === true,
        role: stamp.role,
        phase: stamp.phase,
        parentId: stamp.parentId,
        heat: entity.heat || 0,
      });
      continue;
    }
    existing.x = entity.pos.x;
    existing.z = entity.pos.z;
    if (!existing.anchored && existing.phase !== 'fractured') {
      existing.vx = entity.vel.x;
      existing.vz = entity.vel.z;
    }
  }
}

function syncMachine(world, entity, machine) {
  const existing = world.machines.get(machine.key ?? entity.id);
  if (!existing) {
    addMachine(world, {
      id: machine.key ?? entity.id,
      bodyId: machine.key ?? entity.id,
      x: entity.pos.x,
      z: entity.pos.z,
      strength: machine.strength,
      fieldRadius: machine.fieldRadius,
      polarity: machine.polarity,
      anchored: true,
      flipEvery: machine.flipEvery || 0,
      enabled: machine.enabled !== false,
    });
  } else {
    existing.x = entity.pos.x;
    existing.z = entity.pos.z;
  }
}

function ensureHitchBody(world, entity) {
  if (!entity || entity.alive === false) return;
  const key = entity.data?.reactiveMatter?.key ?? entity.id;
  if (world.bodies.has(key)) return;
  const body = spawnReactiveBody(world, { id: key, modelId: 'hauler', role: 'observer',
    x: entity.pos.x, z: entity.pos.z, mass: entity.mass, radius: entity.radius, isPlayer: entity.isPlayer });
  if (body) { body.mass = entity.mass; body.radius = entity.radius; }
}

function syncHitches(world, state) {
  const byId = attachmentMap(state);
  for (const id in byId) {
    if (!Object.hasOwn(byId, id)) continue;
    const attachment = byId[id];
    if (!attachment) continue;
    const owner = state.entities.get(attachment.ownerId);
    const target = state.entities.get(attachment.targetId);
    ensureHitchBody(world, owner);
    ensureHitchBody(world, target);
    const lug = target && attachment.targetAnchorLocal && entityLocalPointToWorld(target, attachment.targetAnchorLocal);
    let hitch = world.hitches.get(id);
    if (!hitch) {
      hitch = addHitch(world, {
        id,
        ownerId: owner?.data?.reactiveMatter?.key ?? attachment.ownerId,
        targetId: target?.data?.reactiveMatter?.key ?? attachment.targetId,
        rest: attachment.restLength,
        lugLocalX: attachment.lugLocalX || 0,
        lugLocalZ: attachment.lugLocalZ || 0,
        alive: attachment.state !== 'cut' && attachment.state !== 'broken',
      });
    }
    if (!hitch) continue;
    if (lug) {
      hitch.lugLocalX = lug.x - target.pos.x;
      hitch.lugLocalZ = lug.z - target.pos.z;
    }
    hitch.rest = attachment.restLength;
    if (attachment.state === 'cut' || attachment.state === 'broken') hitch.alive = false;
  }
}

function syncFields(world, fieldsPort) {
  const list = fieldsPort?.kernelList?.() || fieldsPort?.list?.() || [];
  // Material fields are scratch. The save snapshot copies them row by row.
  const fields = world.fields || (world.fields = []);
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    const field = list[i];
    const thermal = field && field.thermal;
    if (!thermal || thermal.kind !== 'burn') continue;
    const row = fields[count++] ||= {};
    row.id = field.id;
    row.kind = 'thermal';
    row.x = field.center ? field.center.x : 0;
    row.z = field.center ? field.center.z : 0;
    row.radius = field.radius;
    row.heatPerSec = thermal.heatPerSecond || 0;
  }
  fields.length = count;
}

function applyDemo(state, world, dt, owner) {
  const demo = state.reactiveMatterDemo;
  if (!demo) return;
  const tape = tapeAt(demo.tape, world.tick);
  const player = state.entities.get('player');
  if (player && player.mass > 0 && tape.thrust > 0) {
    const j = player.mass * THRUST_ACCEL * tape.thrust * dt;
    queuePhysicsImpulse(player, {
      x: Math.cos(tape.heading) * j,
      y: 0,
      z: Math.sin(tape.heading) * j,
    }, { motionIntent: 'player_maneuver', source: 'reactiveMatter', tick: world.tick, dt });
  }
  if (player && player.mass > 0 && tape.brake > 0) {
    const keep = Math.exp(-3 * tape.brake * dt);
    const scale = 1 - keep;
    queuePhysicsImpulse(player, {
      x: -player.vel.x * player.mass * scale,
      y: 0,
      z: -player.vel.z * player.mass * scale,
    }, { motionIntent: 'player_maneuver', source: 'reactiveMatter', tick: world.tick, dt });
  }
  const byId = attachmentMap(state);
  for (const hitch of world.hitches.values()) {
    if (tape.cut && hitch.alive && hitch.ownerId === 'player') {
      hitch.alive = false;
      hitch.broken = 'cut';
      const attachment = byId[hitch.id];
      if (attachment && attachment.state !== 'cut') {
        attachment.state = 'cut';
        noteAttachmentRosterChanged(state.combat.attachments);
      }
      owner?.cutAttachment?.({ attachmentId: hitch.id, reason: 'cut', tick: world.tick });
    }
    if (tape.reel && hitch.alive && hitch.ownerId === 'player') {
      hitch.rest = clamp(hitch.rest - tape.reel * REEL_SPEED * dt, REST_MIN, REST_MAX);
      const attachment = byId[hitch.id];
      if (attachment) attachment.restLength = hitch.rest;
      owner?.setAttachmentReel?.({ attachmentId: hitch.id, restLength: hitch.rest });
    }
  }
}

function queuePair(state, live, world, impulse, dt) {
  const body = live.get(state, impulse.bodyId);
  const other = impulse.otherId != null ? live.get(state, impulse.otherId) : null;
  const anchor = impulse.anchorId != null ? live.get(state, impulse.anchorId) : null;
  let jx = impulse.jx;
  let jz = impulse.jz;
  const player = body?.isPlayer ? body : (other?.isPlayer ? other : null);
  if (player && impulse.externalEffect) {
    const sign = body?.isPlayer ? 1 : -1;
    const scaled = prepareExternalPhysicsImpulse(player, { x: jx * sign, y: 0, z: jz * sign }, {
      externalEffect: true,
      tick: world.tick,
      dt,
      continuous: impulse.continuous === true,
    });
    if (!scaled) return;
    const raw = Math.hypot(jx, jz);
    const got = Math.hypot(scaled.x, scaled.z);
    const scale = raw > 1e-8 ? got / raw : 0;
    jx *= scale;
    jz *= scale;
    if (impulse.storeId && impulse.storeJ > 0) {
      const store = world.bodies.get(impulse.storeId);
      if (store) store.stored = Math.max(0, store.stored - impulse.storeJ * (1 - scale));
    }
    queuePhysicsImpulse(player, { x: scaled.x, y: 0, z: scaled.z }, {
      externalProtected: true,
      source: 'reactiveMatter',
    });
    const partner = body?.isPlayer ? (other || anchor) : body;
    if (partner && partner !== player) {
      queuePhysicsImpulse(partner, { x: -scaled.x, y: 0, z: -scaled.z }, {
        externalProtected: true,
        source: 'reactiveMatter',
      });
    }
    return;
  }
  if (body) {
    queuePhysicsImpulse(body, { x: jx, y: 0, z: jz }, { source: 'reactiveMatter', externalProtected: true });
  }
  if (other && other !== body) {
    queuePhysicsImpulse(other, { x: -jx, y: 0, z: -jz }, { source: 'reactiveMatter', externalProtected: true });
  } else if (anchor && anchor !== body) {
    queuePhysicsImpulse(anchor, { x: -jx, y: 0, z: -jz }, { source: 'reactiveMatter', externalProtected: true });
  }
}

function commitBodies(state, live, world) {
  for (const body of world.bodies.values()) {
    const entity = live.get(state, body.id);
    if (!entity?.data?.reactiveMatter) continue;
    const stamp = entity.data.reactiveMatter;
    stamp.phase = body.phase;
    stamp.parentId = body.parentId;
    entity.heat = body.heat;
    if (body.phase === 'fractured') {
      entity.radius = 0;
      entity.mass = 0;
      entity.collides = false;
      entity.physicsBody = false;
      continue;
    }
    if (body.mass > 0 && (entity.mass !== body.mass || entity.radius !== body.radius)) {
      entity.mass = body.mass;
      entity.radius = body.radius;
      if (entity.physicsBody && entity.physicsBody !== false) {
        syncDerivedPhysicsMass(entity, body.mass, entity.physicsBody.inertiaY, body.radius);
      }
    }
  }
}

function ensureCounterpart(world, entity) {
  if (!entity?.pos || entity.alive === false) return null;
  const key = entity.data?.reactiveMatter?.key ?? entity.id;
  let body = world.bodies.get(key);
  if (!body) body = spawnReactiveBody(world, { id: key, modelId: 'hauler', role: 'observer',
    x: entity.pos.x, z: entity.pos.z, isPlayer: entity.isPlayer });
  if (body && !entity.data?.reactiveMatter) {
    body.x = entity.pos.x;
    body.z = entity.pos.z;
    body.vx = entity.vel?.x || 0;
    body.vz = entity.vel?.z || 0;
    body.mass = Math.max(0.25, entity.mass || 1);
    body.radius = entity.radius || 1;
    body.anchored = entity.physicsBody?.dynamic === false;
    body.isPlayer = entity.isPlayer === true;
  }
  return key;
}

// The material law proposes all siblings while it can still roll the split
// back. Only the batch settlement changes the live collider or its custody.
function publishSplit(system, parent, children, shellMass = 0, shellRadius = 0) {
  const { state, _live: live, helpers } = system;
  const source = parent && live.get(state, parent.id);
  if (parent && !source) return false;
  const admission = reserveFracture(state, children.length, { removals: source && !shellMass ? 1 : 0 });
  if (!admission) return false;
  const lab = helpers.reactiveMatterLab || !helpers.spawnEntity;
  const specs = children.map(body => {
    const spec = materialSpec(state, { ...body, id: lab ? body.id : undefined, key: body.id,
      runtime: true, anchored: false }, lab ? null : helpers);
    spec.data.reactiveMatter.phase = body.phase;
    return spec;
  });
  let shell;
  if (source) {
    // A volatile canister keeps a spent shell at its centre. Include it in
    // the inertia solve, but only the new debris needs fresh body slots.
    if (shellMass) {
      shell = { pos: { ...source.pos }, vel: source.vel, mass: shellMass, radius: shellRadius };
      specs.push(shell);
    }
    balanceFracture(source, specs);
    if (shell) specs.pop();
  }
  // The headless material lab owns a string-keyed entity graph.
  const host = lab ? {
    spawnEntityBatch(rows, settle) {
      const group = rows.map(row => makeEntity(row, state.transforms));
      for (const e of group) { state.entities.set(e.id, e); state.entityList.push(e); }
      settle(group);
      return group;
    },
  } : helpers;
  return !!admission.commit(host, specs, group => {
    for (let i = 0; i < group.length; i++) {
      const e = group[i];
      live.add(e);
      children[i].vx = e.vel.x;
      children[i].vz = e.vel.z;
    }
    if (!source) return;
    inheritFractureCredit(state, source, group);
    source.data.reactiveMatter.phase = shell ? 'spent' : 'fractured';
    source.mass = shellMass;
    source.radius = shellRadius;
    if (shell) {
      source.angVel = shell.angVel;
      syncDerivedPhysicsMass(source, shellMass, shell.physicsBody.inertiaY, shellRadius);
    } else {
      source.collides = false;
      source.physicsBody = false;
    }
  });
}

function commitRetargets(state, live, world, result, owner, attachments) {
  const byId = attachmentMap(state);
  for (let i = 0; i < result.retargets.length; i++) {
    const retarget = result.retargets[i];
    const attachment = byId[retarget.hitchId];
    const hitch = world.hitches.get(retarget.hitchId);
    const next = live.get(state, retarget.toId);
    if (attachments && attachment && next) {
      const rebound = attachments.rebind(attachment.id, attachment.ownerId, {
        targetId: next.id, targetAnchorLocal: { x: hitch?.lugLocalX || 0, y: 0, z: hitch?.lugLocalZ || 0 },
        restLength: attachment.restLength,
      });
      if (!rebound.ok) attachments.breakAttachment(attachment, 'fracture', attachment.ownerId);
      continue;
    }
    if (attachment) {
      attachment.targetId = next?.id ?? retarget.toId;
      attachment.lugLocalX = hitch ? hitch.lugLocalX : 0;
      attachment.lugLocalZ = hitch ? hitch.lugLocalZ : 0;
      if (attachment.state !== 'active') {
        attachment.state = 'active';
        noteAttachmentRosterChanged(state.combat.attachments);
      }
    }
    if (owner?.cutAttachment && owner?.createAttachment && attachment) {
      owner.syncFromEntities?.(state.entityList);
      owner.cutAttachment({ attachmentId: attachment.id, reason: 'retarget', tick: world.tick });
      const ship = state.entities.get(attachment.ownerId);
      if (next && ship) {
        const def = ATTACHMENT_DEFS.find((row) => row.id === attachment.defId)
          || ATTACHMENT_DEFS.find((row) => row.id === 'attachment_massline');
        owner.createAttachment({
          attachmentId: attachment.id,
          defId: def.id,
          ownerId: attachment.ownerId,
          targetId: next.id,
          sourceWorld: ship.pos,
          targetWorld: next.pos,
          targetAnchorLocal: { x: attachment.lugLocalX || 0, y: 0, z: attachment.lugLocalZ || 0 },
          restLength: attachment.restLength,
          spring: liveSpringOptions(def, attachment.tetherPolicy, ship),
          tick: world.tick,
        });
      }
    }
  }
  for (let i = 0; i < result.towClears.length; i++) {
    const clear = result.towClears[i];
    const attachment = byId[clear.hitchId];
    if (attachment && attachment.state !== 'broken') {
      attachment.state = 'broken';
      noteAttachmentRosterChanged(state.combat.attachments);
    }
    owner?.cutAttachment?.({ attachmentId: clear.hitchId, reason: 'fracture', tick: world.tick });
  }
}

function adhesivePair(state, a, b) {
  const aPlayer = !!(a && (a.isPlayer === true || a.id === state.playerId));
  const bPlayer = !!(b && (b.isPlayer === true || b.id === state.playerId));
  if (aPlayer && !bPlayer) return { player: a, target: b };
  if (bPlayer && !aPlayer) return { player: b, target: a };
  return null;
}

// Both the bus and the physics receipts can carry this contact. Keep the
// first copy for this tick and direction without concatenating entity IDs.
function firstImpact(seen, row) {
  let byA = seen.get(row.tick);
  if (!byA) seen.set(row.tick, byA = new Map());
  let targets = byA.get(row.aId);
  if (!targets) byA.set(row.aId, targets = new Set());
  if (targets.has(row.bId)) return false;
  targets.add(row.bId);
  return true;
}

function adhesiveOrder(a, b) {
  return a.order < b.order ? -1 : a.order > b.order ? 1 : 0;
}

// A gentle contact while polymers are aboard is the spray. A hard strike, a
// distant contact, or an empty hold leaves the hull bare — a miss is not a status.
function commitAdhesive(state, world, deposits, dt) {
  if (!deposits.length) return stepAdhesive(world, dt);
  const notices = [];
  const rows = deposits.sort(adhesiveOrder);
  const seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const target = row.target;
    const player = row.player;
    if (!target || target.alive === false || !target.data?.reactiveMatter || !player?.pos || !target.pos) continue;
    const key = target.data.reactiveMatter.key ?? target.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const body = world.bodies.get(key);
    if (!body || body.phase === 'fractured') continue;
    const dist = Math.hypot(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const reach = (player.radius || 1) + (target.radius || 1) + ADHESIVE.sprayReach;
    const closing = Number.isFinite(row.closing) ? row.closing : Infinity;
    if (dist > reach || closing < 0 || closing > ADHESIVE.depositClosingMax) continue;
    const bag = world.adhesive;
    const existing = bag && bag.coatings.get(key);
    if (existing && existing.integrity >= 0.999) continue;
    const count = bag ? bag.coatings.size : 0;
    if (!existing && count >= ADHESIVE.maxCoatings) continue;
    if (!state.player || !state.player.cargo) continue;
    const removed = removeCargo(state, ADHESIVE.polymerId, ADHESIVE.polymerCost);
    if (!(removed > 0)) continue;
    refreshAdhesiveCoat(world, key);
    notices.push({ text: ADHESIVE_LINES.sprayTook, kind: 'info' });
  }
  const stepped = stepAdhesive(world, dt);
  return { notices: notices.concat(stepped.notices), impulses: stepped.impulses };
}

export const reactiveMatter = {
  name: 'reactiveMatter',

  init(ctx) {
    for (const off of this._off || []) if (typeof off === 'function') off();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this.ctx = ctx;
    this._live = new LiveMaterials();
    this._sceneSector = null;
    this.pending = [];
    this.cues = [];
    // Per-tick step scratch (the scratch-buffer idiom the other registered systems use):
    // contacts/deposits/seen are refilled every update, and stepInput is the reused options
    // object stepReactiveMatter reads synchronously.
    this._contacts = [];
    this._deposits = [];
    this._contactSeen = new Map();
    this._stepInput = { dt: 0, contacts: this._contacts,
      publishSplit: (parent, children, mass, radius) => publishSplit(this, parent, children, mass, radius) };
    this._off = [];
    if (ctx.bus && typeof ctx.bus.on === 'function') {
      this._off.push(ctx.bus.on('physics:impact', (payload) => {
        // Unrelated hull contacts must never evict a real fracture from the bounded queue.
        const entities = this.state.entities;
        if (!entities.get(payload?.aId)?.data?.reactiveMatter
            && !entities.get(payload?.bId)?.data?.reactiveMatter) return;
        const copy = copyImpact(payload);
        if (!copy) return;
        this.pending.push(copy);
        if (this.pending.length > 128) this.pending.shift();
      }));
      this._off.push(ctx.bus.on('sector:exit', () => this._clearLive()));
      this._off.push(ctx.bus.on('save:loaded', () => this._resumePulls()));
      this._off.push(ctx.bus.on('game:new', () => this.newGame()));
    }
  },

  newGame() {
    this._clearLive();
    this.cues = [];
    if (this.state) {
      // A fresh run owns new material identities and terminal reactions. Retained worker
      // boots call this canonical hook without replaying the main realm's game:new event.
      this.state.reactiveMatterWorld = null;
      this.state.reactiveMatterCues = [];
      this.state.reactiveMatterLast = null;
      this.state.reactiveMatterDemo = null;
    }
  },

  update(dt, state) {
    state = state || this.state;
    this.state = state;
    if (this.registry && !this.helpers.reactiveMatterLab && (state.physicsVenueSession || state.physicsVenue?.active || state.mode !== 'flight' || !(state.timeScale > 0)
      || state.entities.get(state.playerId)?.flags?.docked)) return null;
    this._place();
    const live = this._live.sync(state);
    const world = ensureWorld(state);
    const stepDt = dt > 0 ? dt : REACTIVE_DT;
    const owner = this.physicsPort || this.helpers.combatPhysics || this.registry?.physics || this.registry?.get?.('physics');
    if (this.helpers.reactiveMatterLab && owner && typeof owner.drainContactImpacts === 'function') {
      const receipts = owner.drainContactImpacts() || [];
      for (let i = 0; i < receipts.length; i++) {
        const copy = copyImpact(receipts[i]);
        if (copy) this.pending.push(copy);
      }
    }
    syncBodies(world, live.rows, true);
    syncHitches(world, state);
    syncFields(world, this.fieldsPort || this.registry?.fields || this.registry?.get?.('fields'));
    if (this.helpers.reactiveMatterLab) applyDemo(state, world, stepDt, owner);
    const player = state.entities.get(state.playerId);
    if (player) ensureCounterpart(world, player);
    const contacts = this._contacts, deposits = this._deposits, seen = this._contactSeen;
    contacts.length = 0; deposits.length = 0; seen.clear();
    const pending = this.pending, pendingCount = pending.length;
    for (let i = 0; i < pendingCount; i++) {
      const row = pending[i];
      const a = state.entities.get(row.aId), b = state.entities.get(row.bId);
      if (!a?.data?.reactiveMatter && !b?.data?.reactiveMatter) continue;
      if (pendingCount > 1 && !firstImpact(seen, row)) continue;
      // copyImpact already made this private to the material step.
      row.aId = ensureCounterpart(world, a);
      row.bId = ensureCounterpart(world, b);
      contacts.push(row);
      const pair = adhesivePair(state, a, b);
      if (pair) {
        pair.closing = row.closingSpeed;
        pair.order = String(pair.target?.data?.reactiveMatter?.key ?? pair.target?.id);
        deposits.push(pair);
      }
    }
    // splice(0) allocated a drained array every tick even with nothing pending; rows pushed
    // mid-drain (none today — the loop never emits) would stay queued via the fallback splice.
    if (pending.length === pendingCount) pending.length = 0;
    else pending.splice(0, pendingCount);
    const stepInput = this._stepInput;
    stepInput.dt = stepDt;
    const result = stepReactiveMatter(world, stepInput);
    const bag = world.adhesive;
    if (deposits.length || bag?.coatings.size || bag?.bridges.size) {
      const adhesive = commitAdhesive(state, world, deposits, result.dt);
      for (let i = 0; i < adhesive.impulses.length; i++) result.impulses.push(adhesive.impulses[i]);
      for (let i = 0; i < adhesive.notices.length; i++) {
        const notice = adhesive.notices[i];
        this.bus?.emit?.('toast', { text: notice.text, kind: notice.kind, ttl: 4 });
      }
    }
    for (let i = 0; i < result.impulses.length; i++) queuePair(state, live, world, result.impulses[i], result.dt);
    // A sector can have saved material bodies without any live material actors.
    // Split settlement adds all newborn shards to byKey before this write-back.
    if (live.byKey.size || contacts.length) commitBodies(state, live, world);
    if (result.retargets.length || result.towClears.length) {
      const attachments = result.retargets.length && this.registry ? getCombatKernel(this.ctx).attachments : null;
      commitRetargets(state, live, world, result, owner, attachments);
    }
    if (result.reaped?.length) for (const key of result.reaped) {
      const e = live.get(state, key);
      if (e?.data?.reactiveMatter?.runtime) this.helpers.removeEntity?.(e.id);
    }
    if (result.cues.length) {
      this.cues.push(...result.cues);
      if (this.cues.length > 64) this.cues.splice(0, this.cues.length - 64);
      state.reactiveMatterCues = result.cues;
      this.bus?.emit?.('reactiveMatter:cues', result.cues);
    } else {
      state.reactiveMatterCues = EMPTY_CUES;
    }
    state.reactiveMatterLast = result;
    this._lastPulls = result;
    return result;
  },

  _place() {
    const state = this.state, sectorId = state.world?.currentSectorId;
    if (this.helpers.reactiveMatterLab || !this.helpers.spawnEntity || !sectorId) return;
    const kind = state.run?.kind;
    if (kind && kind !== 'adventure' && kind !== 'campaign') return;
    if (this._sceneSector === sectorId) return;
    const habitat = reactiveHabitatFor(sectorId);
    if (!habitat) return;
    const live = this._live.sync(state);
    const world = ensureWorld(state);
    for (const row of habitat.bodies) {
      const key = `reactive:${sectorId}:${row.id}`;
      if (live.get(state, key)) continue;
      const saved = world.bodies.get(key);
      if (world.terminal.get(key) === 'fractured') continue;
      const p = sectorLocalToGlobalForSector({ x: habitat.x + row.x, z: habitat.z + row.z }, sectorId);
      const entity = installReactiveEntity(state, { ...row, key, x: saved?.x ?? p.x, z: saved?.z ?? p.z,
        vx: saved?.vx || 0, vz: saved?.vz || 0, mass: saved?.mass, radius: saved?.radius,
      }, this.helpers);
      live.add(entity);
      if (saved) { entity.data.reactiveMatter.phase = saved.phase; entity.heat = saved.heat; }
    }
    // Restore each family together. If this tick is full, retry only the
    // missing families next tick without duplicating already live siblings.
    const families = new Map();
    for (const body of world.bodies.values()) {
      if (!String(body.id).startsWith(`reactive:${sectorId}:`) || live.get(state, body.id)
          || (body.role !== 'shard' && body.role !== 'debris')) continue;
      if (!families.has(body.parentId)) families.set(body.parentId, []);
      families.get(body.parentId).push(body);
    }
    for (const children of families.values()) if (!publishSplit(this, null, children)) return;
    this._sceneSector = sectorId;
  },

  // The loaded roster exists before the first physics solve. Waiting for
  // update() here would put the sorter one physics step behind the crate.
  _resumePulls() {
    const state = this.state, world = state.reactiveMatterWorld;
    const pending = this._pendingPulls;
    if (!pending) return;
    this._pendingPulls = null;
    const live = this._live.sync(state);
    const resumed = [];
    for (const pull of pending.impulses) {
      const crane = live.get(state, pull.anchorId), cargo = live.get(state, pull.bodyId);
      if (!crane || crane.isPlayer || crane.data?.persistenceOwner !== 'reactiveMatter'
        || crane.data.reactiveMachine?.key !== pull.anchorId || !world.machines.get(pull.anchorId)?.anchored
        || !cargo || cargo.isPlayer || cargo.data?.persistenceOwner !== 'reactiveMatter'
        || cargo.data.reactiveMatter?.key !== pull.bodyId) continue;
      queuePair(state, live, world, pull, pending.dt);
      resumed.push(pull);
    }
    this._lastPulls = { dt: pending.dt, impulses: resumed };
  },

  _clearLive() {
    this._lastPulls = this._pendingPulls = null;
    const world = this.state?.reactiveMatterWorld;
    const rows = this._live.sync(this.state).rows;
    if (world) syncBodies(world, rows);
    for (const e of rows) {
      if (e.data?.persistenceOwner === 'reactiveMatter') this.helpers.removeEntity?.(e.id);
    }
    if (world) { world.machines.clear(); world.hitches.clear(); }
    this._live = new LiveMaterials();
    this.pending = []; this._sceneSector = null;
  },

  serialize() {
    const world = ensureWorld(this.state);
    const live = this._live.sync(this.state);
    syncBodies(world, live.rows);
    const saved = saveReactiveWorld(world);
    saved.bodies = saved.bodies.filter((body) => body.role !== 'observer');
    // Physics ran before the sorter. A save can fall between the matched
    // impulses being issued and both bodies consuming them on the next tick.
    const last = this._pendingPulls || this._lastPulls;
    const pairs = [];
    for (const { source, bodyId, anchorId } of last?.impulses || []) {
      if (source !== 'ferro' || typeof bodyId !== 'string' || typeof anchorId !== 'string') continue;
      const anchor = live.get(this.state, anchorId);
      if (this._pendingPulls || (anchor && hasPendingAnchoredPhysicsImpulse(anchor))) pairs.push({ bodyId, anchorId });
    }
    if (pairs.length) saved.pendingFerro = { dt: last.dt, pairs };
    return saved;
  },

  deserialize(data) {
    this._clearLive();
    this.state.reactiveMatterWorld = loadReactiveWorld(data);
    this._pendingPulls = restoreMagneticPulls(this.state.reactiveMatterWorld, data?.pendingFerro);
    this._sceneSector = null;
  },

  destroy() {
    for (const off of this._off || []) if (typeof off === 'function') off();
    this._off = [];
    this.pending = [];
  },
};

export function installReactiveEntity(state, spec, helpers = null) {
  const model = modelById(spec.modelId);
  const entity = spawnLiveEntity(state, {
    id: spec.id,
    key: spec.key,
    placeId: spec.placeId,
    scanLabel: spec.scanLabel,
    modelId: spec.modelId,
    x: spec.x || 0,
    z: spec.z || 0,
    vx: spec.vx || 0,
    vz: spec.vz || 0,
    mass: spec.mass || model.mass,
    radius: spec.radius || model.radius,
    isPlayer: spec.isPlayer === true,
    role: spec.role || model.role,
    anchored: spec.anchored === true || model.anchored === true,
    runtime: spec.runtime === true,
    parentId: spec.parentId || null,
  }, helpers);
  if (spec.reactiveMachine) entity.data.reactiveMachine = { ...spec.reactiveMachine, key: spec.key ?? entity.id };
  return entity;
}

export { REEL_SPEED, REST_MIN, REST_MAX };
