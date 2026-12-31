// A rank belongs to the run. Its immediate benefit depends on the current
// hardpoints, including their native traits. Shared by the dealer and card face.
import { compileFittedAttackSpec } from './adventureAttackReaders.js';
import { FLAME_RANK } from './statuses.js';
import { swarmForgeRecord } from '../systems/runModifierReads.js';
import { swarmForgeTraits } from '../data/swarmMods.js';
import { telekinesisFlameBurnTicksForRank } from '../data/telekinesis.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_FLAME_ID, SWARM_RANK_TRAITS,
  pilotRankIn, swarmRankCapFor,
} from '../data/swarmRanks.js';

export function handFittings(state) {
  const player = state?.player;
  const hulls = player?.ownedShips;
  const fit = (hulls?.[player.activeShipIndex] || hulls?.[0])?.fittings;
  if (!Array.isArray(fit)) return null;
  return fit.some(item => item?.defId) ? fit.map(item => item?.defId ?? item) : fit;
}

// The fire service adds these to this mount only, after collecting the
// ship's shared traits. Quote the same permanent bonus on both sides.
function withForge(state, run, gun, id) {
  if (!run.modifiers?.length || (id !== SWARM_RANK_BOUNCE_ID && id !== SWARM_RANK_PIERCE_ID)) return run;
  const forge = swarmForgeRecord({ run, tick: state.tick }, gun.id);
  if (!forge) return run;
  const rank = id === SWARM_RANK_PIERCE_ID ? forge.pierce : swarmForgeTraits(gun.id)?.extraBounces;
  return rank ? { ...run, modifiers: [...run.modifiers, [SWARM_RANK_TRAITS[id], rank]] } : run;
}

function burningStacks(spec) {
  return spec?.payload.find(p => p.kind === 'status' && p.statusId === 'status_burning')?.stacks || 0;
}

// Read only on a deal or refit. Unknown loadouts leave the hand unchanged.
// Never write through to the live pilot or reuse its cached attack stacks
// for the proposed rank.
export function swarmGunPick(state, run, id) {
  const shot = id === SWARM_RANK_SHOT_ID;
  const bounce = id === SWARM_RANK_BOUNCE_ID;
  const flame = id === SWARM_RANK_FLAME_ID;
  if (!shot && !bounce && !flame && id !== SWARM_RANK_PIERCE_ID) return null;
  const fittings = handFittings(state);
  if (!fittings?.length || run?.kind !== 'survival' || run.ruleset !== 'swarm') return null;
  const ship = { id: state.playerId, fittings };
  const pilot = { ...run.pilot, nodes: [...(run.pilot?.nodes || []), id] };
  const count = spec => shot ? spec?.emitter.rootCount : bounce ? spec?.trajectory.bounces
    : flame ? burningStacks(spec) : spec?.propagation.pierce;
  let ignites = false;
  let result = null;
  for (const item of fittings) {
    const gun = WEAPON_BY_ID.get(item);
    if (!gun) continue;
    result ??= { active: false, compatible: false };
    if (flame && gun.statuses?.some(status => status.id === 'status_burning')) ignites = true;
    // These fire paths bypass the projectile spec. A fixed fan still
    // emits bolts. Debris Orbit also fires its own gun alongside the ring.
    if (gun.coneHalfAngleDeg > 0 || gun.continuous || gun.emergentPrimitive || gun.tracking === 'deploy'
      || (shot && gun.volley?.count > 1)) continue;
    const current = { playerId: ship.id, run: withForge(state, run, gun, id) };
    const next = { playerId: ship.id, run: { ...current.run, pilot } };
    const after = compileFittedAttackSpec(next, ship, gun).spec;
    if (!(count(after) > (shot ? 1 : 0))) continue;
    const before = compileFittedAttackSpec(current, ship, gun).spec;
    const from = count(before), to = count(after);
    if (flame && from > 0) ignites = true;
    const steer = bounce && !!after.trajectory.afterBounceSteer && !before.trajectory.afterBounceSteer;
    // The terminal burst is granted by the third card, not by a gun's native pierce.
    const burst = id === SWARM_RANK_PIERCE_ID && pilotRankIn(pilot, id) === swarmRankCapFor(id);
    result = { active: to > from || steer || burst, compatible: true, from, to, steer, burst };
    if (result.active) break; // One useful hardpoint is enough.
  }
  if (flame && result) {
    const rank = pilotRankIn(pilot, id);
    // Fire from an Incinerator or Flamethrower can still gain spread and
    // trails. A dry beam can never buy those effects for its own hits.
    if (ignites && (rank === FLAME_RANK.spreadRank || rank === FLAME_RANK.trailRank)) {
      result.compatible = result.active = true;
    }
    const gripBefore = telekinesisFlameBurnTicksForRank(rank - 1);
    const gripAfter = telekinesisFlameBurnTicksForRank(rank);
    return { ...result, ignites, gripBefore, gripAfter, powerActive: gripAfter > gripBefore };
  }
  return result;
}
