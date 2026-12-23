// PQ-133.11 — Adventure migration seam.
//
// One game path: the only AttackSpec compiler is src/combat/attackSpec.js. This module collects
// fitted trait ids and hands them to that compiler. It never drafts, never scores, never writes
// run.modifiers onto a ship, and it ignores the run envelope unless a live Survival run is on.

export { SHARED_ATTACK_COMPILER, isSurvivalRunLive, attackModifiersFromFit, collectAttackModifiers, compileFittedAttackSpec, causalKindsFromSpec } from '../combat/adventureAttackReaders.js';
import {
  CAUSAL_CHANNEL,
  addResolvedToDistribution,
  emptyCausalDistribution,
  resolvePayload,
} from '../combat/attackPayload.js';
import { ADVENTURE_TRAIT_MAP } from '../data/adventureTraitMap.js';
import { ADVENTURE_LIVE_ARENA_IDS } from '../data/adventureArenaSites.js';
import { ADVENTURE_ROLE_DOCTRINE_BY_ROLE } from '../data/adventureDoctrines.js';
import { ADVENTURE_COMBAT_LAB_SHORTCUT_BY_ID } from '../data/adventureCombatLab.js';

export function fitFingerprint(fittings) {
  const list = Array.isArray(fittings) ? fittings : [];
  const out = [];
  for (let i = 0; i < list.length; i++) out.push(list[i] == null ? '' : String(list[i]));
  return out.join('|');
}

export function snapshotShipIdentity(entity) {
  const data = entity && entity.data ? entity.data : entity;
  const fittings = data && Array.isArray(data.fittings) ? data.fittings.slice() : [];
  return Object.freeze({
    defId: data && data.defId ? data.defId : null,
    fingerprint: fitFingerprint(fittings),
    fittings: Object.freeze(fittings),
  });
}

export function shipIdentityUnchanged(before, after) {
  if (!before || !after) return false;
  return before.fingerprint === after.fingerprint && before.defId === after.defId;
}

export function causalDistributionForSpec(spec, contacts) {
  const dist = emptyCausalDistribution();
  const list = Array.isArray(contacts) && contacts.length
    ? contacts
    : [{ generation: 0, hasBounced: false }];
  for (let i = 0; i < list.length; i++) {
    addResolvedToDistribution(dist, resolvePayload(spec, list[i]));
  }
  return dist;
}

/**
 * Physical reward: world credits from bounty, plus a causal receipt. Never a run score.
 */
export function physicalRewardForKill(input = {}) {
  const bounty = Number.isFinite(input.bountyCr) ? Math.max(0, Math.round(input.bountyCr)) : 0;
  const tags = Array.isArray(input.causalTags) ? input.causalTags.slice() : [];
  return Object.freeze({
    credits: bounty,
    runScore: 0,
    wave: null,
    causalTags: Object.freeze(tags),
  });
}

export function doctrineForWaveRole(role) {
  return ADVENTURE_ROLE_DOCTRINE_BY_ROLE[role] || null;
}

export function developerShortcut(id) {
  const row = ADVENTURE_COMBAT_LAB_SHORTCUT_BY_ID[id];
  if (!row || row.developerOnly !== true) return null;
  return row;
}

export function mappingTable() {
  return ADVENTURE_TRAIT_MAP.map((row) => ({
    crucible: row.traitId,
    adventure: row.fittedId,
    form: row.form,
    acquired: row.acquisition.slice(),
  }));
}

export { ADVENTURE_LIVE_ARENA_IDS, CAUSAL_CHANNEL };
