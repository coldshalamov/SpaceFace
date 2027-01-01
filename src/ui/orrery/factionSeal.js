// Shared by the station wheel and the dossier without importing the wheel.
import { runtimeAssetUrl } from '../../core/runtimeAssetUrl.js';

const CREST_ROOT = runtimeAssetUrl('assets/ui/generated/crests/', import.meta.url);
export function crestUrl(factionId) {
  const id = String(factionId || '').replace(/^faction[_-]/, '');
  return id ? `${CREST_ROOT}faction_${id}.webp` : '';
}

// The selected seal and every link belong to the same power, even away from home.
const SEALS = new Set('mts dmc reach quiet vael free choir helix understory fulfillment archive pitborn verge_layers'.split(' '));
export function factionSealUrl(factionId) {
  const id = String(factionId || '').replace(/^faction[_-]/, '');
  if (id === 'scn') return runtimeAssetUrl('assets/ui/kit/solar-authority.svg', import.meta.url);
  if (SEALS.has(id)) return runtimeAssetUrl(`assets/ui/kit/seals/${id}.svg`, import.meta.url);
  return crestUrl(factionId);
}
