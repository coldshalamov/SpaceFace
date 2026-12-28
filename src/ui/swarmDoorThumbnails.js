import { runtimeAssetUrl } from '../core/runtimeAssetUrl.js';

// Built from the same photographs by tools/art/build_swarm_door_thumbs.mjs.
// Exact filenames matter: a fitted gun variant must never show a stock gun.
export const SWARM_DOOR_THUMBS = Object.freeze({
  'ship_kestrel.hero.webp': 'assets/ui/generated/swarm-door/ship_kestrel.webp',
  'ship_mule.hero.webp': 'assets/ui/generated/swarm-door/ship_mule.webp',
  'ship_wasp.hero.webp': 'assets/ui/generated/swarm-door/ship_wasp.webp',
  'ship_hornet.hero.webp': 'assets/ui/generated/swarm-door/ship_hornet.webp',
  'ship_drifter.hero.webp': 'assets/ui/generated/swarm-door/ship_drifter.webp',
  'ship_hawser.hero.webp': 'assets/ui/generated/swarm-door/ship_hawser.webp',
  'ship_ironback.hero.webp': 'assets/ui/generated/swarm-door/ship_ironback.webp',
  'ship_atlas.hero.webp': 'assets/ui/generated/swarm-door/ship_atlas.webp',
  'ship_pelican.hero.webp': 'assets/ui/generated/swarm-door/ship_pelican.webp',
  'ship_ranger.hero.webp': 'assets/ui/generated/swarm-door/ship_ranger.webp',
  'ship_saucer.hero.webp': 'assets/ui/generated/swarm-door/ship_saucer.webp',
  'tile.arena.ricochet-foundry.png': 'assets/ui/generated/swarm-door/ricochet-foundry.webp',
  'tile.arena.lagrange-crucible.png': 'assets/ui/generated/swarm-door/lagrange-crucible.webp',
  'tile.arena.cryo-drift.png': 'assets/ui/generated/swarm-door/cryo-drift.webp',
  'tile.mode.daily.png': 'assets/ui/generated/swarm-door/daily.webp',
  'tile.mode.weekly.png': 'assets/ui/generated/swarm-door/weekly.webp',
  'tile.mode.ghost.png': 'assets/ui/generated/swarm-door/ghost.webp',
});

// The rack contains 16:9 film inside at most 86 CSS px of height. Arena
// windows are 40x24 and mode icons are 28px (48px on the fallback door).
// Leave headroom for the kit scale and let srcset follow display/zoom changes.
const rack = { width: 384, original: 2400, sizes: '(max-width: 999px) 120px, (max-height: 599px) 120px, clamp(96px, 14vh, 160px)' };
const arena = { width: 192, original: 640, sizes: '48px' };
const mode = { width: 160, original: 320, sizes: '56px' };
export function doorThumbSize(file) {
  return file.startsWith('ship_') ? rack : file.startsWith('tile.arena.') ? arena : mode;
}

export function setDoorThumbnail(img, src) {
  if (!src || img.src === src) return;
  const file = src.slice(src.lastIndexOf('/') + 1);
  const thumb = SWARM_DOOR_THUMBS[file];
  // Hidden behind the first visit, More, compact layouts or a disclosure.
  img.loading = 'lazy';
  img.decoding = 'async';
  if (thumb) {
    const { width, original, sizes } = doorThumbSize(file);
    img.sizes = sizes;
    img.srcset = `${runtimeAssetUrl(thumb, import.meta.url)} ${width}w, ${src} ${original}w`;
  }
  img.src = src;
  if (!thumb && img.srcset) img.removeAttribute('srcset');
}
