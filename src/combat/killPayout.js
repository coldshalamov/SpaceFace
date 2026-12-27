// Only the wallet owners confirm a kill payout. This small snapshot can travel to the
// display even when the victim has already been swept or its entity id has been reused.
import { killRewardRecipeFor } from '../data/killRewards.js';

export function killRewardOrigin(victim, pos = victim?.pos, count = 1, tier = null) {
  if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return null;
  const vel = victim?.vel;
  const drift = { x: Number.isFinite(vel?.x) ? vel.x : 0, z: Number.isFinite(vel?.z) ? vel.z : 0 };
  if (Number.isFinite(vel?.y) && vel.y !== 0) drift.y = vel.y;
  return {
    victimId: victim?.id ?? null,
    pos: { x: pos.x, y: Number.isFinite(pos.y) ? pos.y : 0, z: pos.z },
    vel: drift,
    tier: tier ?? killRewardRecipeFor(victim).tier,
    count,
  };
}

export function confirmKillReward(bus, playerId, origin, wallet, credits, xp = 0) {
  if (!origin || playerId == null || !(credits > 0 || xp > 0)) return;
  bus.emit('combat:rewardPaid', { ...origin, playerId, wallet, credits, xp });
}
