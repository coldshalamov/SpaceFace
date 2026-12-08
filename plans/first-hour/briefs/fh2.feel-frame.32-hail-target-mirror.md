# fh2-feel-frame-32-hail-target-mirror: The sim says who you are hailing, so the world can show it

- **Player gets:** Nothing visible alone; it lets the world mark and frame the ship you are talking to (job 33).
- **Feel / skill / environment:** Feel: one source of truth for the hail. Skill: none. Environment: none.
- **Design call:** The hail runs inside the scanner (src/systems/scanner.js holds _contactHail { requestId, targetId } and emits contactHail:clear). Render cannot read a private field. Call: the scanner writes state.player.hailTargetId (an entity id or null) whenever _contactHail is set or cleared, and the field joins the snapshot mirror list in src/core/simSnapshot.js; it is not saved (rebuilt null on load).
- **Build:**
  1. In scanner.js set state.player.hailTargetId where _contactHail is created and null where it is cleared (the lines near 1088, 1775, 1794, 1811).
  2. Add 'hailTargetId' to the mirrored player fields in src/core/simSnapshot.js.
  3. Test: request sets it, choice or cancel or TTL clears it, load starts null.
- **Files:** src/systems/scanner.js, src/core/simSnapshot.js, test/contact-hail-mirror.test.mjs (new). **Lane:** sim.
- **Deletes:** Nothing.
- **Done means on:** Every hail on the ordinary route.
- **Check:** node --test test/contact-hail-mirror.test.mjs through own-tree; npm run -s check:sim; node scripts/engine/behaviour-lock.mjs check (a mirror-only field must not move a replay).
- **Budget:** 30 minutes. **Seat:** lane.
- **Depends on:** none
- **Wave:** 2
