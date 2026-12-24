// Dock prompts and the mission writer quote the same terms. No mission runtime dependencies.
import { releasableContractUnits, sellableCargoQuantity } from '../systems/cargoReservations.js';

export const CONTRACT_47A_B0_TAG = 'campaign47a:b0:recovery';
export const CONTRACT_47A_B1_TAG = 'campaign47a:b1:honest_work';

export function isMutationRecovery(m) {
  const tag = m && m.mutationTag;
  return tag === 'salvage' || tag === 'recovery' || tag === 'cooked';
}

export function mutationPartialSettlement(have, need, rewardCr) {
  const needQty = Math.max(1, Math.floor(Number(need) || 1));
  const haveQty = Math.max(0, Math.floor(Number(have) || 0));
  const deliverQty = Math.min(haveQty, needQty);
  if (deliverQty <= 0) return null;
  const partial = deliverQty < needQty;
  return {
    deliverQty,
    partial,
    payCr: Math.max(0, Math.round((Number(rewardCr) || 0) * deliverQty / needQty)),
  };
}

/**
 * NXB-028: a damaged/short freight delivery settles on the contract's recorded terms — the
 * accepted reward divided by the contracted units — never a live market price. Only units that
 * are actually deliverable count: loose cargo is limited by `sellableCargoQuantity` (sealed
 * siblings are not spendable), a sealed manifest by `releasableContractUnits` (only this
 * contract's own reservation). Returns null when nothing aboard can settle, so the caller keeps
 * the ordinary "not carrying" path.
 */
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
