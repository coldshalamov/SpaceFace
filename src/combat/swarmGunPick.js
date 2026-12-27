// A rank belongs to the run. Its immediate benefit depends on the current
// hardpoints, including their native traits. Shared by the dealer and card face.
import { compileFittedAttackSpec } from './adventureAttackReaders.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import {
  SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID,
  pilotRankIn, swarmRankCapFor,
} from '../data/swarmRanks.js';

export function handFittings(state) {
  const player = state?.player;
  const hulls = player?.ownedShips;
  const fit = (hulls?.[player.activeShipIndex] || hulls?.[0])?.fittings;
  if (!Array.isArray(fit)) return null;
  return fit.some(item => item?.defId) ? fit.map(item => item?.defId ?? item) : fit;
}

// Read only on a deal or refit. Unknown loadouts leave the hand unchanged.
// Never write through to the live pilot or reuse its cached attack stacks
// for the proposed rank.
export function swarmGunPick(state, run, id) {
  const shot = id === SWARM_RANK_SHOT_ID;
  const bounce = id === SWARM_RANK_BOUNCE_ID;
  if (!shot && !bounce && id !== SWARM_RANK_PIERCE_ID) return null;
  const fittings = handFittings(state);
  if (!fittings?.length || run?.kind !== 'survival' || run.ruleset !== 'swarm') return null;
  const ship = { id: state.playerId, fittings };
  const current = { playerId: state.playerId, run };
  const pilot = { ...run.pilot, nodes: [...(run.pilot?.nodes || []), id] };
  const next = { playerId: state.playerId, run: { ...run, pilot } };
  const count = spec => shot ? spec?.emitter.rootCount : bounce ? spec?.trajectory.bounces : spec?.propagation.pierce;
  let result = null;
  for (const item of fittings) {
    const gun = WEAPON_BY_ID.get(item);
    if (!gun) continue;
    result ??= { active: false, compatible: false };
    // The cone replaces projectile emission. Armory fans override root count
    // but their individual bolts can still bank and pierce.
    if (gun.coneHalfAngleDeg > 0 || gun.debrisOrbit || (shot && gun.volley?.count > 1)) continue;
    const after = compileFittedAttackSpec(next, ship, gun).spec;
    if (!(count(after) > (shot ? 1 : 0))) continue;
    const before = compileFittedAttackSpec(current, ship, gun).spec;
    const from = count(before), to = count(after);
    const steer = bounce && !!after.trajectory.afterBounceSteer && !before.trajectory.afterBounceSteer;
    // The terminal burst is granted by the third card, not by a gun's native pierce.
    const burst = id === SWARM_RANK_PIERCE_ID && pilotRankIn(pilot, id) === swarmRankCapFor(id);
    result = { active: to > from || steer || burst, compatible: true, from, to, steer, burst };
    if (result.active) break; // One useful hardpoint is enough.
  }
  return result;
}
