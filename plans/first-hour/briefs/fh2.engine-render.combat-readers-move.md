# fh2-engine-render-combat-readers-move: The picture draws beams, tether lines and bolts from the table

- **Player gets:** Ropes and beams are drawn from the same frame as the bodies they join.
- **Feel / skill / environment:** Feel: one coherent frame. Skill: none. Environment: none.
- **Design call:**
- Moves every render reader of `committedCombatFrame`, `combatDrawPacket` and `combatPicturePublisher` onto the table groups of the feed job. Readers include the beam, tether and projectile draw code under `src/render/weapons/`, `masslinePresentation.js` and `src/runtime/projectileDrawFrames.js`. Find all with `git grep -n -E "committedCombatFrame|combatDrawPacket|combatPicturePublisher" -- src`.
- **Build:**
1. One reader per family moves; its test moves with it.
2. Delete the importer lines.
- **Files:** src/render/masslinePresentation.js, src/runtime/projectileDrawFrames.js, src/runtime/combatBeamFrames.js, src/runtime/combatLineFrames.js, src/render/weapons/presenter.js, src/render/renderer.js. **Lane:** render
- **Deletes:** The renderer's reads of the committed combat frame.
- **Done means on:** Same visuals, one feed.
- **Check:** `node --test test/massline-presentation.test.mjs`; `node scripts/engine/world-stills.mjs` with a rope in frame.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-feed-combat-groups, fh2-engine-render-presented-reader
- **Wave:** 1
