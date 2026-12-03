// High resolution arena art is shared by the picker, run review, and launch veil.
export const SWARM_ARENA_ART = Object.freeze({
  helios_core: 'assets/ui/kit/assets/tiles/tile.arena.ricochet-foundry@2x.webp',
  lagrange_crucible: 'assets/ui/kit/assets/tiles/tile.arena.lagrange-crucible@2x.webp',
  cinder_sluice: 'assets/ui/kit/assets/tiles/tile.arena.cinder-sluice@2x.webp',
  cryo_drift: 'assets/ui/kit/assets/tiles/tile.arena.cryo-drift@2x.webp',
  storm_lattice: 'assets/ui/kit/assets/tiles/tile.arena.storm-lattice@2x.webp',
});

export function swarmArenaArtUrl(arenaId) {
  const art = SWARM_ARENA_ART[arenaId];
  return art ? new URL('../../' + art, import.meta.url).href : null;
}
