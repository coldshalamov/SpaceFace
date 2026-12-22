// FND-SIM-BOSS-FIELDS — one generic owner for boss pushes and for a thrown body
// knocking the boss itself. No boss writes its own field: a beat may carry
// `field: { kind, shape, ... }` and an act may carry `knock: { minSpeed, dv, ticks }`;
// both are optional, so every existing score is unchanged until authored data uses them.
//
// The fight record carries the live state, resolved once when it starts so the step never
// re-reads the catalog and a save restores it whole: `record.field` is the beat's field spec
// plus `{ beatId, until, heading }` (startCapitalBossField, when the beat fires);
// `record.knockSpec` is the live act's knock spec (enterCapitalBossAct, on every act change);
// `record.knock = { dirX, dirZ, until, dv }` is an armed knock (onCapitalBossKnock). All plain
// JSON, so restoreCapitalBossFight's whole-record copy carries them through a save untouched.

import { queryNearbyEntities } from '../core/spatialQuery.js';
import { queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { wrapAngle } from './capitalBossGeometry.js';
import { readPlayerAssistChain } from './impulseKernel.js';

// LOOSE_DRAG_TYPES of swarmBossTricks.js without pickup, plus ships (the pilot feels
// the field at pilotScale; escort hulls feel it whole while light enough).
const FIELD_BODY_TYPES = new Set([
  'asteroid', 'wreck', 'debris', 'payload', 'container', 'mine', 'ship',
]);
const MAX_FIELD_BODIES = 24;
const nearbyScratch = [];
const fieldCandidates = [];

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

function physicsMass(body) {
  const direct = Number(body && body.mass);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const spec = Number(body && body.physicsBody && body.physicsBody.mass);
  return Number.isFinite(spec) && spec > 0 ? spec : 0;
}

function stepField(record, boss, state) {
  const running = record.field;
  if (!running) return;
  if (!(record.clock < running.until)) {
    delete record.field;
    return;
  }
  if (!boss.pos || !Number.isFinite(boss.pos.x) || !Number.isFinite(boss.pos.z)) return;
  const spec = running;
  const kind = spec && spec.kind;
  const shape = spec && spec.shape;
  const radius = spec && Number(spec.radius);
  const accel = spec && Number(spec.accel);
  if ((kind !== 'pull' && kind !== 'push') || (shape !== 'cone' && shape !== 'ring')
      || !(radius > 0) || !(accel > 0)) {
    delete record.field;
    return;
  }
  if (shape === 'cone' && !Number.isFinite(Number(spec.halfAngle))) {
    delete record.field;
    return;
  }
  const inner = Number.isFinite(Number(spec.inner)) && Number(spec.inner) > 0 ? Number(spec.inner) : 0;
  const maxMass = Number.isFinite(Number(spec.maxMass)) && Number(spec.maxMass) > 0
    ? Number(spec.maxMass) : Infinity;
  const pilotScale = Number.isFinite(Number(spec.pilotScale))
    ? Math.min(1, Math.max(0, Number(spec.pilotScale))) : 1;
  const heading = finite(running.heading, finite(boss.rot, 0));
  const mouthAhead = finite(spec.mouthAhead, 0);
  const bossHeading = Number.isFinite(boss.rot) ? boss.rot : heading;
  const target = spec.toward === 'mouth'
    ? { x: boss.pos.x + Math.cos(bossHeading) * mouthAhead, z: boss.pos.z + Math.sin(bossHeading) * mouthAhead }
    : { x: boss.pos.x, z: boss.pos.z };

  fieldCandidates.length = 0;
  for (const body of queryNearbyEntities(state, boss.pos, radius, nearbyScratch)) {
    if (!body || body === boss || body.id === boss.id || body.alive === false || !body.pos) continue;
    if (!FIELD_BODY_TYPES.has(body.type)) continue;
    const mass = physicsMass(body);
    if (!(mass > 0) || mass > maxMass) continue;
    const dx = body.pos.x - boss.pos.x;
    const dz = body.pos.z - boss.pos.z;
    const distance = Math.hypot(dx, dz);
    if (!(distance <= radius)) continue;
    if (shape === 'ring') {
      if (distance < inner) continue;
    } else if (Math.abs(wrapAngle(Math.atan2(dz, dx) - heading)) > Number(spec.halfAngle)) {
      continue;
    }
    fieldCandidates.push({ body, mass, distance });
  }
  fieldCandidates.sort((a, b) => a.distance - b.distance);
  const sign = kind === 'pull' ? 1 : -1;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const count = Math.min(fieldCandidates.length, MAX_FIELD_BODIES);
  for (let i = 0; i < count; i++) {
    const { body, mass } = fieldCandidates[i];
    const tx = target.x - body.pos.x;
    const tz = target.z - body.pos.z;
    const targetDistance = Math.hypot(tx, tz);
    if (!(targetDistance > 1e-6)) continue;
    const isPilot = body.id === state.playerId;
    const scale = (isPilot ? pilotScale : 1) * (mass * accel / 60);
    if (!(scale > 0)) continue;
    const ux = (tx / targetDistance) * sign;
    const uz = (tz / targetDistance) * sign;
    // A body the pilot is throwing keeps the pilot's provenance: the kernel holds one
    // record per body, and a boss-stamped push would replace the throw credit.
    const evidence = readPlayerAssistChain(body, state, { observeOnly: true })
      ? null
      : { actorId: boss.id, tag: 'boss_field', appliedTick: tick };
    queuePhysicsImpulse(body, { x: ux * scale, z: uz * scale }, evidence);
  }
  fieldCandidates.length = 0;
}

function stepKnock(record, boss, state) {
  const knock = record.knock;
  if (!knock) return;
  if (!(record.clock < knock.until)) {
    delete record.knock;
    return;
  }
  if (!boss.vel || !Number.isFinite(boss.vel.x) || !Number.isFinite(boss.vel.z)) return;
  const dv = Number.isFinite(Number(knock.dv)) && Number(knock.dv) > 0
    ? Number(knock.dv) : null;
  if (dv === null) {
    delete record.knock;
    return;
  }
  const along = boss.vel.x * knock.dirX + boss.vel.z * knock.dirZ;
  if (!(along < dv)) return;
  const mass = physicsMass(boss);
  if (!(mass > 0)) return;
  const impulse = mass * (dv - along);
  queuePhysicsImpulse(boss, { x: knock.dirX * impulse, z: knock.dirZ * impulse }, {
    actorId: boss.id, tag: 'boss_knock',
    appliedTick: Number.isInteger(state.tick) ? state.tick : 0,
  });
}

/**
 * A beat fired: when it carries `field`, open the push for field.ticks of fight clock,
 * aimed along the attack's heading. The resolved spec rides on the record.
 */
export function startCapitalBossField(record, beat, heading) {
  const field = beat && beat.field;
  if (!record || !field) return false;
  const ticks = Number(field.ticks);
  if (!(ticks > 0)) return false;
  record.field = { ...field, beatId: beat.id, until: record.clock + ticks, heading: finite(heading, 0) };
  return true;
}

/**
 * The fight entered a new act: a field or knock armed in the old act ends, and the
 * new act's `knock` spec (if any) becomes the live one.
 */
export function enterCapitalBossAct(record, act) {
  if (!record) return;
  delete record.field;
  delete record.knock;
  if (act && act.knock) record.knockSpec = { ...act.knock };
  else delete record.knockSpec;
}

/**
 * Advance the running boss field and knock for one fight tick. Call once per tick
 * after the score step. A suspended fight holds still; a finished fight drops the
 * field, the knock and the knock spec outright (boss may be null then).
 */
export function stepCapitalBossField(record, boss, state) {
  if (!record) return;
  if (record.terminal) {
    delete record.field;
    delete record.knock;
    delete record.knockSpec;
    return;
  }
  if (!boss || !state || record.suspended) return;
  stepField(record, boss, state);
  stepKnock(record, boss, state);
}

/**
 * A thrown body striking the boss: when the live act carries `knock` and the impact
 * is the pilot's throw (live assist chain) at or above minSpeed, the boss is knocked
 * along the body's velocity until it carries dv along that line. A newer knock
 * replaces an older one. Returns true when a knock was armed.
 */
export function onCapitalBossKnock(record, boss, body, impact, state) {
  if (!record || !boss || !body || !impact || !state) return false;
  if (record.terminal || record.suspended || boss.alive === false || body.alive === false) return false;
  if (body === boss || body.id === boss.id) return false;
  if (Number.isInteger(impact.tick) && Number.isInteger(state.tick) && impact.tick !== state.tick) {
    return false;
  }
  const spec = record.knockSpec;
  const minSpeed = spec && Number(spec.minSpeed);
  const dv = spec && Number(spec.dv);
  const ticks = spec && Number(spec.ticks);
  if (!spec || !(minSpeed >= 0) || !(dv > 0) || !(ticks > 0)) return false;
  if (!(Number(impact.preSolveClosingSpeed) >= minSpeed)) return false;
  if (impact.backend === 'rapier-dynamic') {
    const bossIsA = record.bossId === impact.aId || boss.id === impact.aId;
    if (boss.occupantGeneration !== (bossIsA ? impact.aGeneration : impact.bGeneration)
        || body.occupantGeneration !== (bossIsA ? impact.bGeneration : impact.aGeneration)) {
      return false;
    }
  }
  if (!readPlayerAssistChain(body, state, { observeOnly: true })) return false;
  if (!body.vel || !Number.isFinite(body.vel.x) || !Number.isFinite(body.vel.z)) return false;
  const speed = Math.hypot(body.vel.x, body.vel.z);
  if (!(speed > 0)) return false;
  record.knock = {
    dirX: body.vel.x / speed, dirZ: body.vel.z / speed,
    until: record.clock + ticks, dv,
  };
  return true;
}
