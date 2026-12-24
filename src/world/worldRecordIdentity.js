// Save-stable keys shared by simulation and presentation. Keep this independent of residency.
import { hash32 } from '../core/rng.js';

/** Durable entity kinds persisted under world.records. */
export const RECORD_KIND = Object.freeze({
  CONVOY: 'convoy',
  NPC: 'npc',
  MISSION_TARGET: 'mission_target',
  WRECK: 'wreck',
  AFTERMATH: 'aftermath',
});

/** Quantize global XZ for identity keys without floating noise. */
export function quantizeGlobal(n, quantum = 4) {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n / quantum) * quantum;
}

/**
 * Stable deterministic record id. Never depends on live entity ids.
 * @param {number|string} seed
 * @param {string} sectorId
 * @param {string} kind
 * @param {string|number} key
 */
export function stableRecordId(seed, sectorId, kind, key) {
  const h = hash32(seed >>> 0 || 1, 'wr', String(sectorId || ''), String(kind || ''), String(key || ''));
  return `wr_${kind || 'npc'}_${(h >>> 0).toString(16)}`;
}
