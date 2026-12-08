# fh2-look-world-arena-rock-themes-preload: Themed rocks are ready before the round, so none pops in

- **Player gets:** The slag, scorched-metal and ice rocks are on screen from the first frame of each arena; no rock appears as a grey lump first.
- **Feel / skill / environment:** Feel: the room is complete at the reveal. Skill: none. Environment: the throwable mass is there at once.
- **Design call:**
  - One call per arena: each arena's stage set adds its themed pebble and boulder place ids (from `ARENA_ROCK_BODY_IDS`, read, not copied) to its existing precompile group (`createSpaceArenaPrecompileGroup` for Lagrange and Cryo, the Foundry preload for the hall). No new preload system.
- **Build:**
  1. Import the arena's themed ids and add them to the group in `spaceStageSet.js` and `foundrySet.js` (one hunk each).
  2. `test/arena-rock-themes.test.mjs`: the precompile group of each arena contains its themed place ids.
- **Files:** `src/render/arenaSets/spaceStageSet.js`, `src/render/arenaSets/foundrySet.js` (preload hunk), `test/arena-rock-themes.test.mjs`. **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every Swarm round.
- **Check:** Own-tree `node --test test/arena-rock-themes.test.mjs test/foundry-render-set.test.mjs`.
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** fh2-look-world-arena-rock-themes
- **Wave:** 2
