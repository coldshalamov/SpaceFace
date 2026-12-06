// Compatibility surface for existing consumers. New faction definitions live in
// one-file-per-faction modules under ./factions; keep FACTION_META byte-equivalent.
export {
  FACTION_KITS,
  FACTION_META,
  FACTION_BY_ID,
  FACTION_NAME_BY_ID,
  FACTION_SHORT_BY_ID,
  FACTION_PERSONALITY_BY_ID,
  FACTION_COLOR_BY_ID,
  LAWFUL_STATION_FACTIONS,
} from './factions/index.js';
