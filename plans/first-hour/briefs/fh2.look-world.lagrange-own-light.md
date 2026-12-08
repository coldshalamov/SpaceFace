# fh2-look-world-lagrange-own-light: Lagrange Rift is lit by its own core: scorched rim light, hot shelf, cold void

- **Player gets:** In the Rift the only warm light in the dark comes from the core: hulls and rocks facing it glow orange along one edge, the far side is blue-black, and the scorched shelf reads hot. You know where the hazard is by how everything is lit.
- **Feel / skill / environment:** Feel: a megastructure feeding on a rift, lonely lights piercing darkness (LOOK.md). Skill: rim light on every body points at the core, so a master reads the pull direction from the lighting alone. Environment: the core is the landmark, hazard and key light at once.
- **Design call:**
  - Advisor call 2: open-space arenas keep their own law and look; "judge each place by its own identity". Lagrange identity: open zero-g space, one real landmark that is the hazard (call 1 rooms). No deck, no hall.
  - Add a `lagrange_core` mood to `LOOK_MOODS` in `lookMoods.js`: key light is a single warm orange (0xff8a3d) at the core position, intensity set so the core-facing side of a hull reaches 1.6 times the base key, ambient fill cold blue (0x1a2a4a) at 0.12, rim 0.9 in the core colour; backdrop tint cold, no nebula.
  - The key direction is a small uniform pair on the existing rig with one setter, `setLookKeyTarget(x, z | null)` in `look.js` (no branch in the frame loop): `updateLook(frameDt)` already runs per frame and computes the direction from the hull-side camera centre to that target when the setter has a value. The Lagrange set calls the setter at mount with the core position from `LAGRANGE_SPACE_LEVEL` and clears it at unmount.
  - Mapping, explicit: Swarm space arenas are keyed by level id (`lagrange_crucible`, `cryo_drift` in `src/data/swarmSpaceLevels.js`). Follow the Foundry pattern, `foundryLookProfile(profile)` in `look.js` (a profile copy carrying `look: 'foundry'`): add `arenaLookProfile(profile, arenaId)` that returns `{ ...profile, look: 'lagrange_core' }` for `lagrange_crucible` (and `cryo_graveyard` for `cryo_drift`), and call it at the same renderer site that calls `foundryLookProfile`. The data file edited is `src/data/lookMoods.js` (mood rows) only.
- **Build:**
  1. Add the mood and the arena mapping; read the Foundry mood (`foundry`) as the example of a place-owned mood.
  2. Add `setLookKeyTarget` and `arenaLookProfile` in `look.js`; call them from `lagrangeSet.js` mount and the renderer's profile site.
  3. Add `test/look-lagrange-core.test.mjs`: the mood resolves for the Lagrange arena, the key points from the hull toward the core for three camera positions, no change for other arenas.
  4. Shoot the single `lagrange-start` still (stage from `fh2-look-world-place-stills`); open it; core-facing edges warm, far side cold. No second still.
- **Files:** `src/data/lookMoods.js`, `src/render/look.js`, `src/render/renderer.js` (the one profile-site hunk), `src/render/arenaSets/lagrangeSet.js`, `test/look-lagrange-core.test.mjs` (new). Read only: `src/data/lagrangeLevel.js`, `src/render/arenaSets/spaceArenaKit.js`. **Lane:** render
- **Deletes:** The generic mood Lagrange falls back to today.
- **Done means on:** Every Lagrange Swarm round.
- **Check:** Own-tree `node --test test/look-lagrange-core.test.mjs`; one still opened by eye. Presentation only; replays must not move.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-lagrange-core-read, fh2-look-world-place-stills
- **Wave:** 2
