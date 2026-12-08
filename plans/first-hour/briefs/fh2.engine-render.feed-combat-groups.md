# fh2-engine-render-feed-combat-groups: Beams, tether lines, vitals and projectiles ride the one render table

- **Player gets:** A rope, a beam and a bolt are drawn from the same moment as the ships they connect, so they never lag or split from their ends.
- **Feel / skill / environment:** Feel: one coherent frame. Skill: rope work reads true. Environment: none.
- **Design call:**
- Absorbs `engine.wire-fill-combat-groups` and the render half of `committedCombatFrame`/`combatDrawPacket`. Fill the reserved RTB2 groups: vitals (hull, shield, throttle, boost, reverse), beams, tether polylines, projectile groups. Publication only; the step does not change.
- Critic 11 of rebuild.E: two clocks split a rope between a fence-clocked ship and a feed-clocked rock. All of these groups are therefore published into the same table and slot as the poses.
- **Build:**
1. `renderTable.js`: define the four groups with versioned layouts and capacity.
2. `wholeSimBrowserWorker.js` `writeRenderTable`: write them from the same journal the committed combat frame reads today.
3. Add readers (`readBeams`, `readTether`, `readVitals`) next to `presented()`.
4. Tests: worker_threads torture test asserts the table is consistent under overflow (a group that overflows says so and falls to a counted drop, never torn).
- **Files:** src/core/renderTable.js, src/core/wholeSimBrowserWorker.js, src/runtime/combatDrawPacket.js, src/runtime/committedCombatFrame.js, test/render-table-combat-groups.test.mjs (new). **Lane:** sim
- **Deletes:** Nothing yet; the second publication is deleted in `fh2-engine-render-worker-single-publish`.
- **Done means on:** Written every step.
- **Check:** `node --test test/render-table-combat-groups.test.mjs`; `npm run -s check:sim` exact; lock 17 of 17.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
