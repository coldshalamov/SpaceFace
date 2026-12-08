# fh2-look-world-arena-rock-themes: The rocks you throw belong to the room: slag in the Foundry, scorched metal at Lagrange, ice at Cryo

- **Player gets:** Heavy slag lumps with hot cracks in the Foundry, dark scorched metal at Lagrange, glassy ice boulders at Cryo. You can name the arena from a single rock.
- **Feel / skill / environment:** Feel: themed mass objects (R26). Skill: families carry different weights and tells, so a master picks the right one. Environment: rocks are the main weapon and look like the room.
- **Design call:**
  - Advisor call 2: "Rocks: themed per arena after the show." Corrected carrier: the factory does not know arenas. Swarm pebbles are place props whose body family comes from the sim's rock body table (`ROCK_BODIES` in `src/runtime/representativeCombatActors.js` line about 169, ids like `rock_junk_pebble`, placeId `place_<id>`), and the debris layout's `bodyIds` list in `src/data/swarmArenaLadder.js` (lines about 112 to 114: silicate, ice, metallic_ore, junk). The theme is therefore DATA: an arena id to `bodyIds` table, picked where the ladder layout is read for the arena.
  - Table (confirmed present in `assets/ships/release/release_manifest.json`: slag, reef_metal, ice, crystal and junk each have boulder, monolith and pebble): foundry: `rock_slag_pebble`, `rock_junk_pebble` (boulders and monoliths from slag); lagrange_crucible: `rock_reef_metal_pebble`, `rock_crystal_pebble`; cryo_drift: `rock_ice_pebble`, `rock_silicate_pebble`. The builder drops any id missing from `ROCK_BODIES` (and says so) rather than adding bodies. Sim body kind, collider and mass stay as each body row defines; the point is the family look.
  - Adventure is untouched. Slag keeps its warm crack emissive from the existing family map; no glow billboard.
  - This changes which body ids spawn in Swarm, so Swarm replays move: name them; the lead re-records. Adventure replays stay exact.
- **Build:**
  1. `src/data/swarmArenaLadder.js`: add `ARENA_ROCK_BODY_IDS` keyed by arena id and a `rockBodyIdsFor(arenaId, tier)` that the layout reader uses in place of the shared `bodyIds` for Swarm arenas.
  2. `test/arena-rock-themes.test.mjs` (new): every Swarm arena id has a row; every id exists in `ROCK_BODIES` and its GLB is in the manifest; Adventure layout unchanged.
  3. Run `npm run -s check:sim`; list the moved replays in the report.
- **Files:** `src/data/swarmArenaLadder.js`, `src/runtime/representativeCombatActors.js` (read; touch only if a body row must be added), `test/arena-rock-themes.test.mjs` (new). **Lane:** sim
- **Deletes:** The single shared Swarm `bodyIds` list as the Swarm default.
- **Done means on:** Every Swarm round.
- **Check:** Own-tree `node --test test/arena-rock-themes.test.mjs`; `npm run -s check:sim`.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
