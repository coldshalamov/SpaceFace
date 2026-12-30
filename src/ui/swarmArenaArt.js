import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';
// High resolution arena art is shared by the picker, run review, and launch veil.
export const SWARM_ARENA_ART = Object.freeze({
  helios_core: 'assets/ui/kit/assets/tiles/tile.arena.ricochet-foundry@2x.webp',
  lagrange_crucible: 'assets/ui/kit/assets/tiles/tile.arena.lagrange-crucible@2x.webp',
  cryo_drift: 'assets/ui/kit/assets/tiles/tile.arena.cryo-drift@2x.webp',
});

export function swarmArenaArtUrl(arenaId) {
  const art = SWARM_ARENA_ART[arenaId];
  return art ? runtimeAssetUrl(art, import.meta.url) : null;
}

// Only Match setup shows a room. Its tall cover crop uses the full photograph.
// Leave the last one in view until its replacement is ready, even when someone
// orbits faster than a cold decode, or comes back to the same room mid-turn.
export function arenaPosterLayers(layers) {
  let front = 0;
  let requested = null;
  let turn = 0;
  return {
    show(src) {
      if (src === requested) return;
      requested = src;
      const ticket = ++turn;
      if (src === layers[front].src) {
        layers[front].classList.add('is-on');
        return;
      }
      const next = layers[1 - front];
      const reveal = () => {
        if (ticket !== turn) return;
        next.classList.add('is-on');
        layers[front].classList.remove('is-on');
        front = 1 - front;
      };
      next.src = src;
      if (!next.decode) { reveal(); return; }
      next.decode().then(reveal, () => {
        if (ticket !== turn) return;
        if (next.naturalWidth) { reveal(); return; }
        requested = null;
        layers[front].classList.remove('is-on');
      });
    },
    release() {
      ++turn;
      requested = null;
      for (const layer of layers) {
        layer.classList.remove('is-on');
        layer.removeAttribute('src');
      }
    },
  };
}
