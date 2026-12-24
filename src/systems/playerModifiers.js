// Swarm Forge and Tap upkeep. swarmElites calls maintainSwarmPlayerMods each tick
// to apply hull, mass, boost, spool, weapon and Hot Core changes. A refit replaces
// the base for subsequent multipliers. Ledger reads live in runModifierReads,
// and playerDriveModifiers registers the shared cockpit and simulation scaler.
export { PILOT_HUMMINGBIRD_MULT, swarmModFireRateScale } from './playerDriveModifiers.js';
import { swarmPlayerMods, swarmForgeRecord } from './runModifierReads.js';
export {
  swarmPlayerMods, swarmTapAvailable, swarmTapCount, swarmTapsSoldOut, swarmOwnedTapMods,
  swarmForgeRecord, swarmReelRateScale, swarmFieldRadiusScale, swarmFieldCooldownScale,
  swarmMineMagnetRange, swarmRamTakenScale, swarmRamDealtScale, swarmMagnetPickupBonus,
} from './runModifierReads.js';
import { liveSwarmRun } from '../core/runState.js';
import { buildSlotList } from '../data/rigShelves.js';
import { SHIPS } from '../data/ships.js';
import { WEAPONS } from '../data/weapons.js';
import { SWARM_FORGE_DMG_MULT, SWARM_FORGE_IMPULSE_MULT } from '../data/swarmMods.js';
import { syncDerivedPhysicsMass } from '../core/physicsAuthority.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import { pilotHas, activePilotRecord } from '../data/pilotTree.js';
import { SWARM_RANK_MAX, SWARM_RANK_KNOCK_ID, SWARM_RANK_KNOCK_PER_RANK, SWARM_RANK_PLATING_ID, SWARM_PLATING_HEAVY_RANK, pilotRankIn, swarmRunRank } from '../data/swarmRanks.js';
import { adventureFittedRank } from '../data/pilotAdventure.js';

const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));
const WEAPON_BY_ID = new Map(WEAPONS.map((def) => [def.id, def]));

// The one Swarm run gate lives in runState; re-exported for existing importers.
export { liveSwarmRun };


/**
 * "The gun you hold" — the primary mount: the lowest-index weapon fitting on the
 * active hull, the same slot the floor's own fit order treats as primary.
 */
export function swarmHeldWeaponDefId(state) {
  const player = state && state.player;
  const owned = player && Array.isArray(player.ownedShips)
    ? player.ownedShips[(player.activeShipIndex) || 0] : null;
  const shipDef = owned && SHIP_BY_ID.get(owned.defId);
  const index = swarmPrimaryWeaponIndex(owned, shipDef);
  return index >= 0 ? owned.fittings[index] : null;
}

/**
 * THE one definition of the primary gun: the lowest-index weapon slot that carries a
 * catalogue weapon. `accepts(slot)` narrows it to mounts a particular gun can take - the
 * floor's purchase replaces the occupied primary it can mount, and the Forge reads the
 * same lowest-index rule unnarrowed. Returns -1 when no weapon slot is occupied.
 */
export function swarmPrimaryWeaponIndex(owned, shipDef, accepts = null) {
  if (!owned || !shipDef || !Array.isArray(owned.fittings)) return -1;
  for (const slot of buildSlotList(shipDef)) {
    if (!slot || slot.type !== 'weapon') continue;
    const id = owned.fittings[slot.index];
    if (!id || !WEAPON_BY_ID.has(id)) continue;
    if (typeof accepts === 'function' && !accepts(slot)) continue;
    return slot.index;
  }
  return -1;
}

/** Forge damage scale for one shot: ×1.4 when this exact defId carries the receipt. */
export function swarmWeaponDamageScale(state, entity, defId) {
  if (!entity || entity.id !== state.playerId) return 1;
  return swarmForgeRecord(state, defId) ? SWARM_FORGE_DMG_MULT : 1;
}

/** Knockback scale for one hit: tap knockback × forge ×1.35, player only. */
export function swarmWeaponImpulseScale(state, entity, defId) {
  if (!entity || entity.id !== state.playerId) return 1;
  const mods = swarmPlayerMods(state);
  const forge = mods.forged.get(defId) ? SWARM_FORGE_IMPULSE_MULT : 1;
  // bruiser_cue_sight — the kick-gun's hits land harder on rock: the second bounce the sight
  // previews is the throw the hit starts.
  const cueSight = pilotHas(state, 'bruiser_cue_sight') ? 1.15 : 1;
  // Knockback ranks (Swarm level-up hand; Adventure's fitted ranks count the same since
  // curve-27 moved bruiser_heavy_slugs onto knockback rank 1): each rank adds a fixed share.
  const pilot = activePilotRecord(state);
  const knockRank = Math.min(SWARM_RANK_MAX,
    pilotRankIn(pilot, SWARM_RANK_KNOCK_ID) + adventureFittedRank(pilot, SWARM_RANK_KNOCK_ID));
  const ranked = knockRank > 0 ? 1 + knockRank * SWARM_RANK_KNOCK_PER_RANK : 1;
  return mods.knockMult * forge * cueSight * ranked;
}

/** bruiser_cue_sight — the aim line draws one bounce further. */
export function pilotCueSightBounces(state) {
  return pilotHas(state, 'bruiser_cue_sight') ? 2 : 1;
}


/** Pierce rank a forged slug carries into the attack spec (Wrecking Ball = 2). */
export function swarmWeaponPierceRank(state, entity, defId) {
  if (!entity || entity.id !== state.playerId) return 0;
  const rec = swarmForgeRecord(state, defId);
  return Math.max(rec ? rec.pierce : 0, pilotPierceRank(state));
}

// Orbital Saw grants pierce while the Line holds. Gold Thread needs a lethal
// contact, which only the bolt's settled damage receipt can decide.
export const PILOT_ORBITAL_SAW_PIERCE = 8;
function pilotPierceRank(state) {
  return state.player?.tether?.active && pilotHas(state, 'evolution_orbital_saw') ? PILOT_ORBITAL_SAW_PIERCE : 0;
}


// ---- upkeep ------------------------------------------------------------------

/**
 * One scalar maintained against a captured base: the first read is truth, the
 * multiplier re-writes against it, and a value moved by a foreign writer (a refit
 * republish, the passive stack's own add) is re-adopted as the new base.
 */
function maintainScalar(rec, read, write, mult) {
  const current = read();
  if (!Number.isFinite(current)) return;
  const expected = rec.base * rec.mult;
  if (Math.abs(current - expected) > Math.max(1e-6, Math.abs(expected) * 1e-9)) {
    rec.base = current;
    rec.mult = 1;
  }
  if (rec.mult !== mult) {
    rec.mult = mult;
    write(rec.base * mult);
  }
}

/**
 * The ONE seam for an additive max-hull contribution (the plated-hull passive stack) on a
 * hull that may carry the Glass Cannon multiplier. `delta` is an authored, unmodified
 * amount: it joins the captured base and the live max moves by delta x the multiplier
 * already applied, so upkeep never re-reads the sum as a fresh unmodified base and
 * halves it a second time. `floorBase` keeps the unmodified base from sinking under a
 * floor on a removal. Returns the live max-hull change.
 */
export function addSwarmHullMaxBonus(player, delta, floorBase = 0) {
  if (!player || !Number.isFinite(player.hullMax) || !Number.isFinite(delta)) return 0;
  const before = player.hullMax;
  const marks = player.data && player.data.swarmMods;
  const rec = marks && marks.hullMax;
  if (!rec || !Number.isFinite(rec.base) || !Number.isFinite(rec.mult)) {
    player.hullMax = Math.max(floorBase, before + delta);
    return player.hullMax - before;
  }
  const expected = rec.base * rec.mult;
  if (Math.abs(before - expected) > Math.max(1e-6, Math.abs(expected) * 1e-9)) {
    rec.base = before; // a foreign rewrite: adopt it, exactly as the upkeep does
    rec.mult = 1;
  }
  rec.base = Math.max(floorBase, rec.base + delta);
  player.hullMax = rec.base * rec.mult;
  return player.hullMax - before;
}

function playerEntity(state) {
  const id = state && state.playerId;
  if (id == null || !state.entities || typeof state.entities.get !== 'function') return null;
  const entity = state.entities.get(id);
  return entity && entity.alive !== false ? entity : null;
}

/**
 * Per-tick upkeep for the stateful copies mods bend: hullMax, mass + physicsBody,
 * the boost envelope, the derived tether/ram stamps, the forged names on the live
 * weapon runtimes, and the Hot Core self-burn. Called from swarmElites' update —
 * the slot that already maintains the plated-hull passive on the same entity.
 */
export function maintainSwarmPlayerMods(state, helpers, dt) {
  const run = liveSwarmRun(state);
  const player = playerEntity(state);
  if (!run || !player || !player.data) return;
  const mods = swarmPlayerMods(state);
  const marks = player.data.swarmMods || (player.data.swarmMods = {});

  // glass_cannon — max hull ×0.5. hull clamps inside the new max, never heals.
  const hullRec = marks.hullMax || (marks.hullMax = { base: player.hullMax, mult: 1 });
  maintainScalar(hullRec,
    () => player.hullMax,
    (v) => {
      player.hullMax = Math.max(1, v);
      player.hull = Math.min(Number.isFinite(player.hull) ? player.hull : player.hullMax, player.hullMax);
    },
    mods.hullMaxMult);

  // ballast/stripped — mass rides the canonical writer so physicsBody.mass,
  // inertia and the flat field move together. OVH-01c1 juggernaut_ballast folds the
  // pick's +30 % into the same multiplier: a plain run reads mods.massMult * 1
  // bit-identically, and with the node both the hull mass and the physics body
  // (what collisions and the rope read) grow together.
  // Swarm's Plating carries the same weight from its second rank.
  const pilotMassMult = pilotHas(state, 'juggernaut_ballast')
    || swarmRunRank(state.run, SWARM_RANK_PLATING_ID) >= SWARM_PLATING_HEAVY_RANK ? 1.3 : 1;
  const massMult = mods.massMult * pilotMassMult;
  const massRec = marks.mass || (marks.mass = { base: player.mass, mult: 1 });
  maintainScalar(massRec,
    () => player.mass,
    (v) => { player.mass = v; },
    massMult);
  const body = player.physicsBody;
  if (body && typeof body === 'object' && Number.isFinite(body.mass)) {
    // Inertia is mass×shape: the same multiplier bends both through the one writer.
    let rec = marks.body;
    if (!rec) rec = marks.body = { base: body.mass, iBase: body.inertiaY, mult: 1 };
    const expected = rec.base * rec.mult;
    if (Math.abs(body.mass - expected) > Math.max(1e-6, Math.abs(expected) * 1e-9)) {
      rec.base = body.mass;
      rec.iBase = body.inertiaY;
      rec.mult = 1;
    }
    if (rec.mult !== massMult) {
      rec.mult = massMult;
      syncDerivedPhysicsMass(player, rec.base * rec.mult,
        Number.isFinite(rec.iBase) ? rec.iBase * rec.mult : undefined, body.radius);
    }
  }

  // bumper_rails — ram dealt ×N is the body's own impactDamageScale (what a
  // striker pays for touching this hull); ram taken rides a derived stamp the
  // damage router reads on collision packets only.
  if (body && typeof body === 'object') {
    const scaleRec = marks.impactScale || (marks.impactScale = {
      base: Number.isFinite(body.impactDamageScale) ? body.impactDamageScale : 1, mult: 1,
    });
    maintainScalar(scaleRec,
      () => Number.isFinite(body.impactDamageScale) ? body.impactDamageScale : 1,
      (v) => { body.impactDamageScale = v; if (Number.isFinite(body.revision)) body.revision += 1; },
      mods.ramDealtMult);
  }
  // Read-site stamps ride the marks bag, never entity.data.derived — ships.js
  // freezes that descriptor. attachments.js folds tetherLenMult into the fitted
  // spool rating; damage.js folds ramDamageTakenMult into collision-family hits.
  marks.ramDamageTakenMult = mods.ramTakenMult;
  marks.tetherLenMult = mods.tetherLenMult;

  // hot_core — the burner's envelope is a runtime copy; duration and drain scale
  // on it directly, and at boosted top speed the core burns 2 hull/s.
  const boost = player.boost;
  if (boost && typeof boost === 'object') {
    const durRec = marks.burnDur || (marks.burnDur = { base: boost.burnDurS, mult: 1 });
    maintainScalar(durRec, () => boost.burnDurS, (v) => { boost.burnDurS = v; }, mods.boostDurMult);
    const drainRec = marks.burnDrain || (marks.burnDrain = { base: boost.drainRate, mult: 1 });
    maintainScalar(drainRec, () => boost.drainRate, (v) => { boost.drainRate = v; }, mods.boostDrainMult);
  }

  // The forged form reads on the live runtimes: name and a forgeForm marker for
  // HUD/probes. The ledger stays canonical; this is the same stamp reapplied
  // after any refit republishes the weapon list.
  const weapons = Array.isArray(player.weapons) ? player.weapons : [];
  for (const w of weapons) {
    const rec = w && mods.forged.get(w.defId);
    if (!rec) continue;
    if (w.name !== rec.form) w.name = rec.form;
    if (w.forgeForm !== rec.form) w.forgeForm = rec.form;
  }

  // OVH-01c1 juggernaut_thick_skin — after 4 s without taking damage the armour layer
  // regrows at 4 % of max per second (the hull when the ship has no armour layer).
  // lastDamageT is the damage router's own stamp, so any accepted hit restarts the wait.
  // Armour has no repair route in the combat kernel — the swarm-mods upkeep is the stateful
  // player-scalar owner, same pattern as the shield/hullMax stamps above. Hull regen routes
  // through repairCombatHulls in whole-point chunks so combat stays the hull writer.
  if (pilotHas(state, 'juggernaut_thick_skin')) {
    const lastHit = Number.isFinite(player.lastDamageT) ? player.lastDamageT : -Infinity;
    const now = Number.isFinite(state.simTime) ? state.simTime : 0;
    const armorMax = Math.max(0, Number(player.armorMax) || 0);
    if (now - lastHit >= 4 && dt > 0) {
      if (armorMax > 0) {
        const armor = Number.isFinite(player.armorHp) ? player.armorHp : armorMax;
        if (armor < armorMax) {
          player.armorHp = Math.min(armorMax, armor + 0.04 * armorMax * dt);
        }
      } else {
        marks.thickSkinCarry = (Number.isFinite(marks.thickSkinCarry) ? marks.thickSkinCarry : 0)
          + 0.04 * Math.max(0, Number(player.hullMax) || 0) * dt;
        const chunk = Math.floor(marks.thickSkinCarry);
        const repair = chunk >= 1 && helpers && typeof helpers.repairCombatHulls === 'function'
          ? helpers.repairCombatHulls([{ entityId: player.id, amount: chunk }], 'juggernaut_thick_skin')
          : null;
        if (repair && repair.ok === true) marks.thickSkinCarry -= chunk;
      }
    } else marks.thickSkinCarry = 0;
  } else if (marks.thickSkinCarry) marks.thickSkinCarry = 0;

  // hot_core take: boosting at the boosted ceiling burns hull through the
  // ordinary damage route — accumulated so the router hears whole points.
  if (mods.hotCoreBurnPerS > 0 && boost) {
    marks.hotCoreCarry = Number.isFinite(marks.hotCoreCarry) ? marks.hotCoreCarry : 0;
    // The flight owner's own resource-gated flag: true while the ship is sustaining boost,
    // with or without a fitted afterburner window.
    const burning = !!(player.flags && player.flags.boosting === true);
    const speed = Math.hypot(
      Number(player.vel && player.vel.x) || 0, Number(player.vel && player.vel.z) || 0);
    let cap = 0;
    if (burning) {
      const profile = resolvePropulsionProfile(player, state);
      cap = (Number.isFinite(profile && profile.combatSpeed) ? profile.combatSpeed : 0)
        * (Number.isFinite(profile && profile.boostSpeedMult) ? profile.boostSpeedMult : 1)
        * (1 + (Number.isFinite(boost.topSpeedPct) ? boost.topSpeedPct : 0));
    }
    if (burning && cap > 0 && speed >= cap * 0.98) {
      marks.hotCoreCarry += mods.hotCoreBurnPerS * Math.max(0, Number(dt) || 0);
    } else if (!burning) {
      marks.hotCoreCarry = 0;
    }
    const burn = Math.floor(marks.hotCoreCarry);
    if (burn >= 1) {
      marks.hotCoreCarry -= burn;
      const route = helpers && typeof helpers.routeCombatDamage === 'function'
        ? helpers.routeCombatDamage.bind(helpers) : null;
      if (route) {
        const packet = scalarHitToDamagePacket({
          damage: burn,
          damageType: 'thermal',
          subsystemShare: 0, // the burn lands on the hull, never diverted into a component
          pos: player.pos ? { x: player.pos.x, z: player.pos.z } : null,
          source: { kind: 'swarm_tap_hot_core', chargeId: 'hot_core' },
        });
        // Structural hull loss (combat/damage.js): the amount IS the hull removed, so shields,
        // armor and difficulty scaling cannot absorb the stated trade.
        packet.shieldBypass = 1;
        packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true, structuralHull: true };
        route({
          attackerId: player.id,
          targetId: player.id,
          packet,
          origin: { kind: 'swarm_tap_hot_core', id: player.id },
        });
      }
    }
  }
}
