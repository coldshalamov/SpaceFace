// The counter and comms read the commodity on the same trade refusal.
// A missing id keeps the legacy freight response.
export function supplyRackName(commodityId) {
  if (commodityId === 'cmdty_munitions') return 'Magazine';
  if (commodityId === 'cmdty_impulse_charge') return 'Impulse rack';
  return null;
}
