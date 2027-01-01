// Shared deterministic attack readers used by presentation and simulation.
import { compileAttackSpec, normalizeModifierStacks } from './attackSpec.js';
import { ATTACK_TRAIT_BY_ID } from '../data/attackTraits.js';
import { defById } from '../data/fittings.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { SWARM_RANK_PIERCE_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_TRAITS, swarmRankAttackStacks } from '../data/swarmRanks.js';
import { adventureFittedAttackStacks, effectivePilotRank } from '../data/pilotAdventure.js';
import { adventureSalvoRank } from './adventureSalvo.js';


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
  return weaponStacks(fittedTraits(entity, weapon), weapon);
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
 * like Twin Mount I and to remove exactly the occupant being traded out.
 * `mounts` are the guns that fit would carry. `before` and `after` stay ranks whatever the guns:
 * they decide the sale, the slot and an episode's pay. `dormant` marks a rank no gun there can fire. */
export function adventureRigQuote(pilot, fittings, slot, def, mounts = null) {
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
  const dormant = after > before && !!DORMANT_TEXT[id] && gunsIdle(proposed, mounts, id);
  const text = after <= before ? 'No rank gain'
    : dormant ? DORMANT_TEXT[id]
      : id === SWARM_RANK_SHOT_ID ? `Shots ${before + 1} → ${after + 1}`
        : `Rank ${before} → ${after}`;
  return { before, after, text, dormant };
}

// Thrown ships and rocks carry fitted Pierce without any gun (thrownCarrySnapshot).
const DORMANT_TEXT = {
  [SWARM_RANK_SHOT_ID]: 'No fitted gun can add shots yet',
  [SWARM_RANK_PIERCE_ID]: 'No fitted gun can pierce yet, but throws can',
};

// Without the real mounts, a fit that names no gun is unknown. So is one holding a part this
// build does not have. Neither is called idle.
function gunsIdle(fittings, mounts, id) {
  if (fittings.some(item => item && !defById(item))) return false;
  const guns = mounts || fittings.filter(item => WEAPON_BY_ID.has(item)).map(defId => ({ defId }));
  return (!!mounts || guns.length > 0) && !guns.some(mount => mountUsesRank(mount, id));
}

const SHOT_TRAIT = SWARM_RANK_TRAITS[SWARM_RANK_SHOT_ID];
const PIERCE_TRAIT = SWARM_RANK_TRAITS[SWARM_RANK_PIERCE_ID];

/** A gun that defines its own volley keeps that count and spread on every fit. */
export function fixedVolley(weapon) {
  const volley = weapon?.volley;
  return Number.isInteger(volley?.count) && volley.count > 1 ? volley : null;
}

const usesById = { [SWARM_RANK_SHOT_ID]: new Map(), [SWARM_RANK_PIERCE_ID]: new Map() };

/**
 * Can this mount fire an extra Shot or Pierce rank? The flight HUD, the kill reward and the rig
 * counter all ask here. Beams, cones, mines and emergent hardware fire no compiled bolt. A fixed
 * fan never adds one, but each bolt can pierce. Swarm deals its cards by the same rule.
 */
export function mountUsesRank(mount, id) {
  const shot = id === SWARM_RANK_SHOT_ID;
  const def = mount && WEAPON_BY_ID.get(mount.defId);
  if (!def || def.emergentPrimitive || (mount.continuous ?? def.continuous)
      || (mount.tracking || def.tracking) === 'deploy' || def.coneHalfAngleDeg > 0
      || (shot && fixedVolley(def))) return false;
  let uses = usesById[id].get(def.id);
  if (uses === undefined) {
    const { spec } = compileAttackSpec({ weapon: def, modifiers: [[SWARM_RANK_TRAITS[id], 1]] });
    uses = shot ? spec?.emitter.rootCount > 1 : spec?.propagation.pierce > 0;
    usesById[id].set(def.id, uses);
  }
  return uses;
}

function weaponStacks(bag, weapon) {
  if (!bag.length) return bag;
  const stacks = normalizeModifierStacks(bag).stacks;
  // A fixed fan gains no bolt from Shot, whether fitted, trained, drafted or lent.
  // Remove the whole trait before compilation, including its lanes and extra budget.
  if (fixedVolley(weapon)) {
    const shot = stacks.findIndex(([id]) => id === SHOT_TRAIT);
    if (shot >= 0) stacks.splice(shot, 1);
  }
  return stacks;
}

/** Ranks of one primitive the pilot keeps: hull rigs and trained ranks, without any 90 second reward. */
export function adventureFixedRank(state, entity, id) {
  const rig = attackModifiersFromFit(entity).find(([trait]) => trait === SWARM_RANK_TRAITS[id]);
  return effectivePilotRank(state.player?.pilot, id, rig?.[1] || 0);
}

/**
 * Adventure: fitted equipment plus the pilot's fitted primitive ranks (fh2-feel-swarm-curve-27 —
 * the same ranked traits Swarm drafts per run, bought and fitted for good). Fitted ranks are the
 * pilot's own skills and ride every hull; a hull rig's rank lives only in the ship's fittings, so
 * stripping the rig removes its ranks. A kill's 90 second Shot or Pierce rank (adventureSalvo) adds to them.
 * Every source adds through the shared trait caps.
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
    // Asked in a run too: the read is zero there and drops what the pilot flew in with.
    const salvo = adventureSalvoRank(state, entity);
    if (salvo) bag.push([SHOT_TRAIT, salvo]);
    // Pierce is lent to guns. A read without one is a thrown hull or a picture kept past the loan.
    const pierce = weapon ? adventureSalvoRank(state, entity, SWARM_RANK_PIERCE_ID) : 0;
    if (pierce) bag.push([PIERCE_TRAIT, pierce]);
  }
  return weaponStacks(bag, weapon);
}

export function compileFittedAttackSpec(state, entity, weaponId) {
  const weapon = typeof weaponId === 'string' ? WEAPON_BY_ID.get(weaponId) : weaponId;
  const modifiers = collectAttackModifiers(state, entity, weapon);
  return SHARED_ATTACK_COMPILER({ weapon: weapon || weaponId, modifiers });
}

export { causalKindsFromSpec } from './attackKinds.js';

