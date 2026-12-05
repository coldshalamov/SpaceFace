// Read-only delivery settlement math shared by mission attention and presentation surfaces.
import { releasableContractUnits, sellableCargoQuantity } from '../systems/cargo.js';

export const CONTRACT_47A_B0_TAG = 'campaign47a:b0:recovery';
export const CONTRACT_47A_B1_TAG = 'campaign47a:b1:honest_work';

/** INF-066: salvage-family mutation tags — the only missions with a recovery leg. */
export function isMutationRecovery(m) {
  const tag = m && m.mutationTag;
  return tag === 'salvage' || tag === 'recovery' || tag === 'cooked';
}

/** True when every tagged bounty target is gone before the objective is met. */
export function bountyTargetLost(m, killedId, isGone) {
  if (!m || m.status !== 'active' || m.type !== 'bounty_hunt') return false;
  if (m.storyTag) return false;
  const ids = Array.isArray(m.targetEntityIds) ? m.targetEntityIds : [];
  if (!ids.includes(killedId)) return false;
  if ((m.objectiveProgress || 0) >= Math.max(1, m.objectiveTarget || 1)) return false;
  const gone = typeof isGone === 'function' ? isGone : () => true;
  return ids.every((id) => id === killedId || gone(id));
}

export function mutationPartialSettlement(have, need, rewardCr) {
  const needQty = Math.max(1, Math.floor(Number(need) || 1));
  const haveQty = Math.max(0, Math.floor(Number(have) || 0));
  const deliverQty = Math.min(haveQty, needQty);
  if (deliverQty <= 0) return null;
  return {
    deliverQty,
    partial: deliverQty < needQty,
    payCr: Math.max(0, Math.round((Number(rewardCr) || 0) * deliverQty / needQty)),
  };
}

export function partialDeliverySettlement(m, state) {
  if (!m || m.status !== 'active' || m.type !== 'cargo_delivery' || !m.params || !m.params.cmdtyId) return null;
  if (m.storyTag === CONTRACT_47A_B0_TAG || m.storyTag === CONTRACT_47A_B1_TAG
    || m.storyTag === 'campaign47a:b1:alloy_run') return null;
  const tracked = m.preloadedCargo === true;
  const need = tracked
    ? Math.max(0, Math.floor(Number(m.params.sealedRemaining != null ? m.params.sealedRemaining : m.params.qty) || 0))
    : Math.max(1, Math.floor(Number(m.params.qty) || 1));
  if (need <= 0) return null;
  const have = tracked
    ? Math.max(0, Math.floor(Number(releasableContractUnits(state, m)) || 0))
    : Math.max(0, Math.floor(Number(sellableCargoQuantity(state, m.params.cmdtyId)) || 0));
  const deliverQty = Math.min(have, need);
  if (deliverQty <= 0 || deliverQty >= need) return null;
  return {
    needQty: need,
    deliverQty,
    shortfallUnits: need - deliverQty,
    payCr: Math.max(0, Math.round((Number(m.reward_cr) || 0) * deliverQty / need)),
    tracked,
  };
}
