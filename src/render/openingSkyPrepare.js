// HITCH-HUNT-2: name the session's likely first sky so the space background can build its star
// field at the title, in idle time, instead of inside the launch press.
//
// The first sector entry of a session is the only one that builds a star field from a sector
// (spaceBackground.onSectorEnter's initial branch); it cost 149 ms of a 386 ms freeze on the
// "Launch round 1" press. The Swarm door lands in the Foundry arena, whose sector is lit through
// the Foundry look; Adventure's opening sees the same home sector with its own look. Both are
// offered. Anything else (another arena, a Continue elsewhere) builds at entry exactly as before.
import { SECTORS } from '../data/sectors.js';
import { resolveSectorVisualProfile } from '../data/sectorVisualProfiles.js';
import { FOUNDRY_ARENA_ID, survivalArenaById } from '../data/survivalArenaCatalog.js';
import { foundryLookProfile } from './look.js';

export function prepareOpeningSkyFields(spaceBg) {
  if (!spaceBg || typeof spaceBg.prepareSectorStars !== 'function') return 0;
  const arena = survivalArenaById(FOUNDRY_ARENA_ID);
  const sectorId = arena && arena.sectorId;
  const sector = sectorId ? SECTORS.find((s) => s.id === sectorId) : null;
  if (!sector) return 0;
  const home = resolveSectorVisualProfile(sector);
  let offered = 0;
  if (spaceBg.prepareSectorStars(sector.id, foundryLookProfile(home))) offered += 1;
  if (spaceBg.prepareSectorStars(sector.id, home)) offered += 1;
  return offered;
}
