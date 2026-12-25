// Shared deterministic attack readers used by presentation and simulation.
import { compileAttackSpec, normalizeModifierStacks } from './attackSpec.js';
import { ATTACK_TRAIT_BY_ID } from '../data/attackTraits.js';
import { defById } from '../data/fittings.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_TRAITS, swarmRankAttackStacks } from '../data/swarmRanks.js';
import { adventureFittedAttackStacks, effectivePilotRank } from '../data/pilotAdventure.js';


/** The shared compiler. Tests assert this is the same function combat uses. */
export const SHARED_ATTACK_COMPILER = compileAttackSpec;

export function isSurvivalRunLive(run) {
  return !!(run && typeof run === 'object' && run.kind === 'survival' && run.phase && run.phase !== 'inactive');
}

function pushTrait(bag, id, rank) {
  if (typeof id !== 'string' || !id.startsWith('mod_')) return;
  if (!ATTACK_TRAIT_BY_ID[id]) return;
  const n = Number.isInteger(rank) && rank > 0 ? rank : 1;
  bag.push([id, n]);
}

function traitsFromDef(def, bag) {
  if (!def || !Array.isArray(def.attackTraits)) return;
  for (const entry of def.attackTraits) {
    if (typeof entry === 'string') pushTrait(bag, entry, 1);
    else if (Array.isArray(entry)) pushTrait(bag, entry[0], entry[1]);
    else if (entry && typeof entry === 'object') {
      pushTrait(bag, entry.id || entry.traitId, entry.rank);
    }
  }
}


/**
 * Trait stacks from a long-lived fit. Never reads state.run.
 */
export function attackModifiersFromFit(entity, weapon) {
  const bag = fittedTraits(entity, weapon);
  return bag.length ? normalizeModifierStacks(bag).stacks : bag;
}

function fittedTraits(entity, weapon) {
  const bag = [];
  const weaponId = weapon && (weapon.id || weapon.defId);
  let anyFit = false, weaponFitted = false;
  const fittings = entity && entity.data && Array.isArray(entity.data.fittings)
    ? entity.data.fittings
    : (Array.isArray(entity && entity.fittings) ? entity.fittings : null);
  for (let i = 0; fittings && i < fittings.length; i++) {
    const id = fittings[i];
    if (typeof id !== 'string' || !id) continue;
    anyFit = true;
    if (id === weaponId) weaponFitted = true;
    const def = defById(id);
    if (ATTACK_TRAIT_BY_ID[id]) {
      const rank = def && Number.isInteger(def.attackTraitRank) ? def.attackTraitRank : 1;
      pushTrait(bag, id, rank);
      continue;
    }
    traitsFromDef(def, bag);
  }
  if (typeof weaponId === 'string' && !weaponFitted) {
    traitsFromDef(WEAPON_BY_ID.get(weaponId) || (weapon && weapon.attackTraits ? weapon : null), bag);
  } else if (!weaponId && weapon && Array.isArray(weapon.attackTraits) && !anyFit) {
    traitsFromDef(weapon, bag);
  }
  return bag;
}

const PRIMITIVE_BY_TRAIT = new Map(Object.entries(SWARM_RANK_TRAITS).map(([id, trait]) => [trait, id]));

/** Quote the particular slot being replaced, including every other fitted rig.
 * Run only at the counter. Reuse the compiler's stack reader to include aliases
 * like Twin Mount I and to remove exactly the occupant being traded out. */
export function adventureRigQuote(pilot, fittings, slot, def) {
  if (def?.slotType !== 'utility' || !Number.isInteger(slot) || slot < 0) return null;
  const trait = PRIMITIVE_BY_TRAIT.has(def.id) ? def.id : def.attackTraits?.[0];
  const id = PRIMITIVE_BY_TRAIT.get(trait);
  if (!id) return null;
  const readRank = fit => {
    const stack = attackModifiersFromFit({ fittings: fit }).find(([key]) => key === trait);
    return effectivePilotRank(pilot, id, stack?.[1] || 0);
  };
  const proposed = fittings.slice();
  proposed[slot] = def.id;
  const before = readRank(fittings);
  const after = readRank(proposed);
  const text = after <= before ? 'No rank gain'
    : id === SWARM_RANK_SHOT_ID ? `Shots ${before + 1} → ${after + 1}`
      : `Rank ${before} → ${after}`;
  return { before, after, text };
}

/**
 * Adventure: fitted equipment plus the pilot's fitted primitive ranks (fh2-feel-swarm-curve-27 —
 * the same ranked traits Swarm drafts per run, bought and fitted for good). Fitted ranks are the
 * pilot's own skills and ride every hull; a hull rig's rank lives only in the ship's fittings, so
 * stripping the rig removes its ranks. Both sources add through the shared trait caps.
 * Survival: fitted equipment plus the run draft note, so a ship you brought keeps its identity;
 * the Adventure fitted record never leaks into a Swarm run's pilot.
 */
export function collectAttackModifiers(state, entity, weapon) {
  // All contributions are positive ranks with a per-trait ceiling. Apply
  // that ceiling and the stable trait order once to the complete stack.
  const bag = fittedTraits(entity, weapon);
  const player = entity && state && entity.id === state.playerId;
  const swarm = isSurvivalRunLive(state?.run);
  if (swarm && Array.isArray(state.run.modifiers)) {
    for (const modifier of state.run.modifiers) bag.push(modifier);
  }
  if (player) {
    const ranked = swarm ? swarmRankAttackStacks(state.run) : adventureFittedAttackStacks(state.player?.pilot);
    for (const stack of ranked) bag.push(stack);
  }
  return bag.length ? normalizeModifierStacks(bag).stacks : bag;
}

export function compileFittedAttackSpec(state, entity, weaponId) {
  const weapon = typeof weaponId === 'string' ? WEAPON_BY_ID.get(weaponId) : weaponId;
  const modifiers = collectAttackModifiers(state, entity, weapon);
  return SHARED_ATTACK_COMPILER({ weapon: weapon || weaponId, modifiers });
}

export function causalKindsFromSpec(spec) {
  const kinds = [];
  if (!spec || typeof spec !== 'object') return kinds;
  const root = spec.emitter && spec.emitter.rootCount > 1;
  const bank = spec.trajectory && spec.trajectory.bounces > 0;
  const chain = spec.propagation && spec.propagation.chain && spec.propagation.chain.count > 0;
  const split = spec.propagation && spec.propagation.split && spec.propagation.split.count > 0;
  const pierce = spec.propagation && spec.propagation.pierce > 0;
  const orbit = spec.propagation && spec.propagation.orbit && spec.propagation.orbit.count > 0;
  const payload = Array.isArray(spec.payload) ? spec.payload : [];
  let status = false;
  for (let i = 0; i < payload.length; i++) {
    if (payload[i] && payload[i].kind === 'status') status = true;
  }
  if (root) kinds.push('VOLLEY');
  if (bank) kinds.push('BANK');
  if (chain) kinds.push('CHAIN');
  if (split) kinds.push('SPLIT');
  if (pierce) kinds.push('PIERCE');
  if (orbit) kinds.push('ORBIT');
  if (status) kinds.push('STATUS');
  if (kinds.length === 0) kinds.push('DIRECT');
  return kinds;
}

