// v27 -> v28: Triad Mount is gone (fh2-feel-swarm-curve-09b); the trait rigs are
// Adventure-only station stock now and the M triad row was deleted — Twin Mount rank 2
// is the same two extra bolts, so a saved Adventure fitting of the triad swaps to the
// twin rig (whose attackTraitRank: 2 carries the power), fitted or held as a spare.
// Current saves can no longer hold the triad at all; this only guards envelopes
// written before the swap. Pure + idempotent.
export function migrateV27ToV28(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const swapFittings = (list) => {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) {
      if (list[i] === 'mod_triad_mount') list[i] = 'mod_twin_mount';
    }
  };
  const player = data.player;
  if (player && typeof player === 'object' && Array.isArray(player.ownedShips)) {
    for (const ship of player.ownedShips) {
      if (ship && typeof ship === 'object') swapFittings(ship.fittings);
    }
    if (Array.isArray(player.moduleInventory)) {
      for (const item of player.moduleInventory) {
        if (item && typeof item === 'object' && item.defId === 'mod_triad_mount') {
          item.defId = 'mod_twin_mount';
        }
      }
    }
  }
  const entity = data.entities && data.entities.player;
  if (entity && typeof entity === 'object' && entity.data && typeof entity.data === 'object') {
    swapFittings(entity.data.fittings);
  }
}
