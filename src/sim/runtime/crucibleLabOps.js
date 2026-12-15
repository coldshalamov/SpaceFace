// Lane-neutral Combat Lab control operations.
//
// These run on the real simulation owners (actions/combat kernel, tetherGameplay, spawnBudget)
// and therefore execute sim-side under the worker lane through the `labControl` RPC. The page
// only applies the page-owned pieces (timeEffects, debug bus intents, simStep, lane spawns).

import { getCombatKernel } from '../../combat/kernel.js';
import { isAttachable } from '../../systems/tetherGameplay.js';
import { laneRemoveEntity } from '../../core/simLaneCommands.js';

export const LAB_BUDGET_OWNER_PREFIX = 'combat-lab:';
export const CLEAR_HARD_MAX = 40;
export const TOY_BUDGET_OWNER = LAB_BUDGET_OWNER_PREFIX + 'toy';
export const TETHER_DEF_ID = 'tether_standard';
export const TOY_REACH = 390;

export function getPlayerEntity(ctx) {
  const state = ctx && ctx.state;
  if (!state || state.playerId == null || !state.entities || typeof state.entities.get !== 'function') {
    return null;
  }
  const entity = state.entities.get(state.playerId);
  return entity || null;
}

export function spawnBudgetApi(ctx) {
  const budget = ctx && ctx.helpers && ctx.helpers.spawnBudget;
  return budget && typeof budget.ownerForEntity === 'function' ? budget : null;
}

export function listEntities(state) {
  if (!state) return [];
  if (state.entities && typeof state.entities.values === 'function') {
    return [...state.entities.values()];
  }
  return Array.isArray(state.entityList) ? state.entityList : [];
}

export function isLabBudgetOwner(owner) {
  return typeof owner === 'string' && owner.startsWith(LAB_BUDGET_OWNER_PREFIX);
}

export function hasCombatLabBudgetOwner(ctx) {
  const budget = spawnBudgetApi(ctx);
  if (!budget) return false;
  for (const entity of listEntities(ctx.state)) {
    const owner = budget.ownerForEntity(entity && entity.id);
    if (isLabBudgetOwner(owner)) return true;
  }
  return false;
}

export function isLiveCombatLab(ctx) {
  const run = ctx && ctx.state && ctx.state.run;
  if (run && (run.kind === 'lab' || run.kind === 'sandbox')) return true;
  if (ctx && ctx.state && (ctx.state.sandbox || ctx.state.mode === 'flight')) return true;
  return hasCombatLabBudgetOwner(ctx);
}

export function isLiveLabSession(ctx) {
  const run = ctx && ctx.state && ctx.state.run;
  // A scored Crucible run is live flight — never the lab, whatever sandbox/mode flags say.
  if (run && run.kind === 'survival' && run.phase !== 'inactive') return false;
  if (run && (run.kind === 'lab' || run.kind === 'sandbox') && run.phase !== 'inactive') return true;
  if (ctx && ctx.state && (ctx.state.sandbox || ctx.state.mode === 'flight')) return true;
  return !!(run && run.kind === 'lab' && run.phase !== 'inactive');
}

export function physicsToySession(ctx) {
  const state = ctx && ctx.state;
  if (!state) return false;
  if (state.sandbox) return true;
  const run = state.run;
  return !!(run && (run.kind === 'lab' || run.kind === 'sandbox') && run.phase !== 'inactive');
}

function kernelFor(ctx) {
  const registry = ctx && ctx.registry;
  const actions = registry && typeof registry.get === 'function' ? registry.get('actions') : null;
  if (actions && actions.kernel) return actions.kernel;
  const combat = registry && typeof registry.get === 'function' ? registry.get('combat') : null;
  if (combat && combat.kernel) return combat.kernel;
  return getCombatKernel(ctx);
}

function nearestToyBody(ctx, player) {
  let best = null;
  let bestDistance = Infinity;
  for (const entity of listEntities(ctx.state)) {
    if (!isAttachable(entity, player.id, ctx.state)) continue;
    if (entity.type === 'station') continue;
    const distance = Math.hypot(entity.pos.x - player.pos.x, entity.pos.z - player.pos.z);
    const reach = TOY_REACH + Math.max(0, Number(entity.radius) || 0);
    if (distance > reach) continue;
    if (distance < bestDistance
      || (distance === bestDistance && String(entity.id) < String(best.id))) {
      best = entity;
      bestDistance = distance;
    }
  }
  return best;
}

function playerAttachment(attachments, playerId) {
  if (!attachments || typeof attachments.listForEntity !== 'function') return null;
  const owned = attachments.listForEntity(playerId, true) || [];
  for (const attachment of owned) {
    if (attachment && attachment.ownerId === playerId && attachment.state === 'active') return attachment;
  }
  return null;
}

function adoptTether(ctx) {
  const registry = ctx && ctx.registry;
  const system = registry && typeof registry.get === 'function' ? registry.get('tetherGameplay') : null;
  if (!system || typeof system.update !== 'function') return false;
  const state = ctx.state;
  if (!state || state.mode !== 'flight') return false;
  system.update(1 / 60, state);
  return true;
}

export function applyLabClearEnemies(ctx) {
  const budget = spawnBudgetApi(ctx);
  const helpers = ctx && ctx.helpers;
  if (!budget || !helpers || typeof helpers.removeEntity !== 'function') return false;
  const playerId = ctx.state && ctx.state.playerId;
  const targets = [];
  for (const entity of listEntities(ctx.state)) {
    if (!entity || entity.id === playerId) continue;
    if (entity.type === 'station') continue;
    if (!isLabBudgetOwner(budget.ownerForEntity(entity.id))) continue;
    targets.push(entity);
  }
  targets.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const cap = Math.min(targets.length, CLEAR_HARD_MAX);
  let removed = 0;
  let released = 0;
  for (let i = 0; i < cap; i++) {
    const id = targets[i].id;
    // Lane command under worker; direct helper call under SIM_LANE=main.
    if (!laneRemoveEntity(id)) helpers.removeEntity(id);
    removed += 1;
    if (typeof budget.releaseEntity === 'function') {
      released += budget.releaseEntity(id) | 0;
    }
  }
  return { kind: 'clearEnemies', removed, released };
}

export function applyLabLatch(ctx) {
  if (!physicsToySession(ctx)) return false;
  const player = getPlayerEntity(ctx);
  if (!player || !player.pos || player.alive === false) return false;
  let kernel = null;
  try { kernel = kernelFor(ctx); } catch { return false; }
  const attachments = kernel && kernel.attachments;
  if (!attachments || typeof attachments.create !== 'function') return false;
  const existing = playerAttachment(attachments, player.id);
  if (existing) {
    adoptTether(ctx);
    return { kind: 'latch', targetId: existing.targetId, attachmentId: existing.id, already: true };
  }
  const target = nearestToyBody(ctx, player);
  if (!target) return false;
  const created = attachments.create({
    defId: TETHER_DEF_ID,
    ownerId: player.id,
    targetId: target.id,
    sourceWorld: { x: player.pos.x, y: 0, z: player.pos.z },
    targetWorld: { x: target.pos.x, y: 0, z: target.pos.z },
  });
  if (!created || !created.ok || !created.attachment) {
    return { kind: 'latch', attached: false, reason: 'rope' };
  }
  adoptTether(ctx);
  return { kind: 'latch', targetId: target.id, attachmentId: created.attachment.id };
}

export function applyLabThrow(ctx) {
  if (!physicsToySession(ctx)) return false;
  const state = ctx.state;
  const tether = state && state.player && state.player.tether;
  if (!tether || !tether.active || tether.targetId == null) return false;
  const registry = ctx && ctx.registry;
  const system = registry && typeof registry.get === 'function' ? registry.get('tetherGameplay') : null;
  if (!system || typeof system.letGo !== 'function' || state.mode !== 'flight') return false;
  const payloadId = tether.targetId;
  return system.letGo(state) ? { kind: 'throw', released: true, payloadId } : { kind: 'throw', released: false };
}

export function cutPlayerLine(ctx) {
  const player = getPlayerEntity(ctx);
  if (!player) return 0;
  let kernel = null;
  try { kernel = kernelFor(ctx); } catch { return 0; }
  const attachments = kernel && kernel.attachments;
  if (!attachments || typeof attachments.cut !== 'function') return 0;
  const owned = typeof attachments.listForEntity === 'function'
    ? (attachments.listForEntity(player.id, true) || [])
    : [];
  let cut = 0;
  for (const attachment of owned) {
    if (!attachment || attachment.ownerId !== player.id || attachment.state !== 'active') continue;
    const result = attachments.cut(attachment.id, player.id, 'tether_cut');
    if (result && result.ok) cut += 1;
  }
  if (cut > 0) adoptTether(ctx);
  return cut;
}

export function applyLabResetRoomOps(ctx) {
  if (!physicsToySession(ctx)) return false;
  const cleared = applyLabClearEnemies(ctx);
  const cut = cutPlayerLine(ctx);
  return {
    kind: 'resetRoom',
    removed: cleared && cleared.removed ? cleared.removed : 0,
    cut,
    scale: 1,
  };
}

// Worker-side entry point for the `labControl` RPC. Runs on the real sim owners.
export function applyLabControlRpc(ctx, request) {
  if (!getPlayerEntity(ctx) || !isLiveCombatLab(ctx)) return false;
  if (!request || request.ok === false || typeof request.kind !== 'string') return false;
  switch (request.kind) {
    case 'clearEnemies': return applyLabClearEnemies(ctx);
    case 'latch': return applyLabLatch(ctx);
    case 'throw': return applyLabThrow(ctx);
    case 'resetRoom': return applyLabResetRoomOps(ctx);
    default: return false;
  }
}
