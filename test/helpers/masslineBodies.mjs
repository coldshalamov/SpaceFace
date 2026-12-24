import { makeEntity } from '../../src/core/entity.js';

export const DT = 1 / 60;

export function fakeAttachments(state) {
  const byId = new Map();
  let next = 1;
  const cutCalls = [];
  const rebindCalls = [];
  return {
    cutCalls,
    rebindCalls,
    create(spec) {
      const owner = state.entities.get(spec.ownerId);
      const target = state.entities.get(spec.targetId);
      if (!owner || !target) return { ok: false, reason: 'endpoint_missing' };
      const attachment = {
        id: `att_${next++}`,
        defId: spec.defId,
        ownerId: spec.ownerId,
        targetId: spec.targetId,
        controllerId: spec.controllerId,
        controlMode: spec.controlMode,
        state: 'active',
        restLength: Math.hypot(target.pos.x - owner.pos.x, target.pos.z - owner.pos.z),
        lastTension: 0,
        lastImpulse: 0,
        nearBreakWarned: false,
      };
      byId.set(attachment.id, attachment);
      return { ok: true, attachment };
    },
    get(id) { return byId.get(id) || null; },
    cut(id, actorId, reason) {
      const attachment = byId.get(id);
      cutCalls.push({ id, actorId, reason });
      if (!attachment || attachment.state !== 'active') return { ok: false, reason: 'attachment_missing' };
      attachment.state = 'broken';
      attachment.breakReason = reason;
      return { ok: true, attachment };
    },
    rebind(id, actorId, spec) {
      const attachment = byId.get(id);
      rebindCalls.push({ id, actorId, spec });
      if (!attachment || attachment.state !== 'active') return { ok: false, reason: 'attachment_missing' };
      if (attachment.controllerId !== actorId) return { ok: false, reason: 'not_attachment_owner' };
      const owner = state.entities.get(spec.ownerId);
      const target = state.entities.get(spec.targetId);
      if (!owner || !target) return { ok: false, reason: 'endpoint_missing' };
      attachment.ownerId = spec.ownerId;
      attachment.targetId = spec.targetId;
      attachment.controllerId = spec.controllerId;
      attachment.controlMode = spec.controlMode;
      attachment.restLength = Math.hypot(spec.targetWorld.x - spec.sourceWorld.x, spec.targetWorld.z - spec.sourceWorld.z);
      return { ok: true, attachment };
    },
    activeCount() { return [...byId.values()].filter((attachment) => attachment.state === 'active').length; },
  };
}

export function makeBody(spec) {
  const entity = makeEntity({
    alive: true,
    collides: spec.collides !== false,
    mass: spec.mass || 40,
    hull: 100,
    hullMax: 100,
    rot: spec.rot || 0,
    thrust: spec.thrust || 0,
    ...spec,
  });
  entity.id = spec.id;
  return entity;
}

export function immediateBus() {
  const listeners = new Map();
  return {
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type)?.delete(fn);
    },
    emit(type, payload) {
      for (const fn of listeners.get(type) || []) fn(payload);
    },
  };
}
