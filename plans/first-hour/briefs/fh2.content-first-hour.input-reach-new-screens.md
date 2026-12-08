# fh2-content-first-hour-input-reach-new-screens: Every new first-hour surface works on keyboard, controller and touch

- **Player gets:** The run-2 card, the Kiln wager, the hand break, the Run Over build panel and the episode board card can each be reached and confirmed without a mouse, and read at phone size.
- **Feel / skill / environment:** Feel: nothing is mouse-only. Skill: none. Environment: none.
- **Design call:** AGENTS.md law: input stays reachable by keyboard, mouse, controller and touch. For each surface list its actions and give each a focus order, a confirm key, a back key and a touch target of at least 44 px: run-2 card (Threat row, skip), wager card (take, decline), Run Over (Again, build panel, door), hand break (the three cards 1/2/3 and click/tap), episode board card (select row, accept). One shared focus-order helper is used if one exists in `src/ui/focus*`; none is created if it does.
- **Build:**
  1. Write a node test that mounts each surface's model and asserts a complete focus order and a confirm path with no pointer.
  2. Fix any surface that fails with the smallest hunk in its own file.
  3. Walk the five screens with `ui-bench --walk` at desktop and phone.
- **Files:** `src/ui/screens/crucible.js`, `src/ui/station/screens/contracts.js`, `src/ui/orrery/crucible-resultsLayouts.js`, `test/first-hour-input-reach.test.mjs`. **Lane:** screens
- **Deletes:** none.
- **Done means on:** the five surfaces on the ordinary route.
- **Check:** `node --test test/first-hour-input-reach.test.mjs`; `node scripts/ui-bench.mjs --shot=crucible-results --walk`; `--shot=station-contracts --walk --phone`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-press-play, fh2-content-first-hour-kiln-wager-and-run-over-line, fh2-content-first-hour-run-over-build-and-again, fh2-content-first-hour-episode-board-card
- **Wave:** 4
